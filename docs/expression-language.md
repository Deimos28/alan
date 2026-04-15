# ALAN Expression Language

**Status:** Design — not yet implemented
**Scope:** Derived columns and per-view formatting rules
**Last updated:** 2026-04-15

---

## Table of contents

1. [Motivation](#1-motivation)
2. [Alternatives considered](#2-alternatives-considered)
3. [Type system](#3-type-system)
4. [Grammar](#4-grammar)
5. [Functions and operators](#5-functions-and-operators)
6. [Type inference](#6-type-inference)
7. [Derived column dependency resolution](#7-derived-column-dependency-resolution)
8. [Examples](#8-examples)
9. [Implementation plan](#9-implementation-plan)
10. [Time-varying expressions](#10-time-varying-expressions)
11. [Performance](#11-performance)

---

## 1. Motivation

Two features require evaluating user-authored expressions against tabular row data:

- **Derived columns** — a new column whose value is computed from existing columns
  (`CONCAT(directory, '/', module)`, `SPLIT(tags, ';')`).
- **Formatting rules** — per-view expressions that control node colour, size, or
  visibility (`CASE WHEN calls > 5 THEN 'hot' ELSE 'cold' END`).

Both features need an expression language that:

- Uses SQL-flavoured syntax (familiar, debuggable, consistent between derived
  columns and formatting rules).
- Runs entirely in-browser with no server round-trip.
- Works inside a single self-contained HTML file (the primary distribution format).
- Gives precise, actionable error messages — not just "type error".
- Requires no type annotations from the user.

---

## 2. Alternatives considered

### 2.1 DuckDB WASM

The obvious first choice: real SQL, mature engine, handles large datasets, derived
columns are just `CREATE VIEW` expressions.

**Rejected because:**

- The `.wasm` binary is ~6 MB, which base64-encodes to ~8 MB inside a single HTML
  file. This destroys the single-file distribution model, which is a hard
  requirement for ALAN's use case (sending files over email/Slack, offline use).
- Code-splitting DuckDB avoids the size problem but adds deployment complexity
  (CDN dependency or a build artifact that is not a single file) and breaks
  offline use.
- ALAN's realistic dataset sizes (org charts, dependency graphs, supply-chain
  CSVs, module-level codebase analysis) top out at tens of thousands of rows.
  DuckDB's scale advantage never materialises in practice.
- The feature we actually need is an *expression evaluator*, not a query engine.
  DuckDB brings `SELECT`, `JOIN`, `GROUP BY`, window functions — none of which
  are used here. It is a large dependency solving a small problem.
- Verdict: revisit DuckDB only if ALAN needs to handle genuinely large datasets
  server-side, at which point the deployment model changes anyway and single-file
  is no longer the constraint.

### 2.2 AlaSQL

Pure-JS SQL engine (~200 KB minified), no WASM, runs in-browser. Supports real
SQL syntax including `CASE WHEN`, string functions, arithmetic.

**Rejected because:**

- Does not know about ALAN's separator convention (`"Alice;Bob"` → `string[]`);
  `string[]` would need to be a special-cased hack.
- Error messages are mediocre — no source positions, no suggestions.
- ~200 KB is not a meaningful cost, but it is 200 KB of capabilities we do not
  use (joins, aggregations, subqueries).
- A bespoke evaluator gives us exact source positions in errors, a first-class
  `string[]` type, date/datetime inference, and full test coverage of every
  operator — none of which AlaSQL provides out of the box.
- Verdict: AlaSQL is the right choice if we need to run *queries* against
  in-memory tables. For *expression evaluation* it is overkill.

### 2.3 jexl / expr-eval

Lightweight expression libraries (~8–15 KB). Clean syntax, good error messages,
extensible with custom functions.

**Rejected because:**

- Neither uses SQL syntax. The "same expression language everywhere" argument
  (derived columns, formatting rules, future SQL edge rules) requires a
  SQL-flavoured surface. Switching to a custom syntax loses that consistency and
  makes the tool harder to explain.

### 2.4 Roll a small evaluator (chosen)

A Pratt Parser + AST Evaluator + type inferencer purpose-built for SQL expressions
over flat row objects.

**Chosen because:**

- Exact source-position error messages.
- First-class `string[]` type matching the separator convention already in the
  data model.
- `date` and `datetime` types inferred from ISO 8601 column values.
- Type inference catches errors at definition time, not silently at evaluation time.
- Zero bundle cost — negligible impact on single-file size.
- The expression subset is small and stable. A Pratt Parser (Top-Down Operator Precedence) is simple to implement for mathematical/logical operators and well-covered by fast-check property tests.
- Full control over the function library.

---

## 3. Type system

The surface language has seven concrete runtime types. The type-checker
additionally models nullability and a small amount of polymorphism internally
(e.g. `IF(cond, T, T) → T`, `COALESCE(T, T, …) → T`) — these do not appear as
syntax in the user-facing language, but they are visible in error messages and
in the type annotations displayed in the schema panel.

| Type | Description | Example values |
|------|-------------|----------------|
| `string` | UTF-8 text | `"Alice"`, `""` |
| `number` | 64-bit float | `42`, `3.14`, `-0.5` |
| `boolean` | True or false | `true`, `false` |
| `date` | Calendar date, no time | `2024-01-15` |
| `datetime` | Date with time, local timezone | `2024-01-15T09:32:00` |
| `null` | Missing / empty cell | _(empty string in source CSV)_ |
| `string[]` | Ordered list of strings | `["Alice", "Bob"]` |

### 3.1 Column type inference

When data is loaded, each column's type is inferred by scanning all non-empty
values. The 95% threshold tolerates a small number of sentinel values (e.g.
`'N/A'`, `'pending'`) without falling back to `string` for the whole column.

| Rule | Inferred type |
|------|--------------|
| >= 95% of non-empty values parse as IEEE 754 numbers | `number` |
| >= 95% of non-empty values are `true` or `false` (case-insensitive) | `boolean` |
| >= 95% of non-empty values match `YYYY-MM-DD` exactly | `date` |
| >= 95% of non-empty values match ISO 8601 datetime | `datetime` |
| The column is the designated edge/connection column | `string[]` |
| Anything else | `string` |

Rules are tested in the order listed; the first match wins. A column with all
empty values is inferred as `string`.

When a column is inferred by threshold (i.e. some values did not match), the
schema panel shows a warning badge: *"3 values could not be parsed: 'N/A',
'pending'"*. These anomalous values are **normalised to `null`** at evaluation
time — they are no longer visible as strings. This is a deliberate, aggressive
choice: after inference, `'pending'` in a mostly-numeric column becomes `null`
in every expression that touches it. Users who need to distinguish "missing"
from "bad value" should override the column to `string` and handle the sentinel
values explicitly with `CASE WHEN`.

The user can override the inferred type if the threshold-based inference is
wrong, at which point all non-parseable values become `null` with no further
warning (they made the choice explicitly).

**Re-import behaviour.** The inferred type is locked at first load and stored
as a schema override if the user has changed it. When the same CSV is
re-imported (e.g. an updated version), inference runs from scratch on the new
data. Any explicit override stored in `buda.json` is re-applied after inference,
so user corrections survive re-import. If the column is absent in the new CSV,
the override is silently dropped.

### 3.2 Override

The inferred type is shown next to each column name in the schema panel as a
pill with a dropdown (e.g., `number v`). The user can override it in one click.
The override is stored in the data source definition and persists across saves.
Most users never touch this; it exists for the cases where inference is wrong
(e.g., a column of year numbers like `2019`, `2020` inferred as `number` when
the user wants `string`).

### 3.3 Nullability and three-valued logic

**Source of null.** The only source of `null` from raw data is an empty CSV
cell. Whitespace-only strings (e.g. `"  "`) are *not* coerced to `null` — they
are valid strings. To test for a missing or blank value, use:

col IS NULL OR TRIM(col) = ''

Every type is implicitly nullable. The language follows **SQL three-valued
logic** — not naive null-propagation. The difference matters for `AND` and `OR`:

| A | B | A AND B | A OR B |
|---|---|---------|--------|
| TRUE | TRUE | TRUE | TRUE |
| TRUE | FALSE | FALSE | TRUE |
| TRUE | NULL | NULL | TRUE |
| FALSE | TRUE | FALSE | TRUE |
| FALSE | FALSE | FALSE | FALSE |
| FALSE | NULL | **FALSE** | NULL |
| NULL | TRUE | NULL | **TRUE** |
| NULL | FALSE | **FALSE** | NULL |
| NULL | NULL | NULL | NULL |

`NOT NULL = NULL`. In a `CASE WHEN` or `IF` condition, `NULL` is treated as
non-matching (equivalent to `FALSE`), so execution falls through to the next
`WHEN` or the `ELSE`.

`IS NULL` and `IS NOT NULL` always return `boolean` and never propagate `null`
— they are the designated safe-inspection operators.

**Short-circuiting.** The following operators are short-circuiting:

- `AND`: if left is `FALSE`, right is skipped.
- `OR`: if left is `TRUE`, right is skipped.
- `CASE WHEN`: conditions are evaluated in order; stops at the first `TRUE`.
- `IF(cond, then, else)`: only the taken branch is evaluated.
- `COALESCE(a, b, …)`: stops at the first non-null argument.

This means `IF(x IS NOT NULL, LENGTH(x), 0)` is safe: `LENGTH(x)` is only
evaluated when `x` is non-null.

**No implicit coercion.** Mixed-type operations are type errors caught at
type-check time. There are no implicit conversions at runtime. JavaScript's
coercion behaviour never leaks into expression results.

**CAST and null-on-failure.** `CAST` returns `null` when the conversion fails
at runtime (e.g. `CAST('abc' AS NUMBER)` -> `null`). This interacts with
`COALESCE` usefully: `COALESCE(CAST(raw AS NUMBER), 0)` returns `0` for any
non-numeric cell. The evaluator tracks **parse failures separately from source
nulls**: a source null was an empty cell; a parse failure was a non-empty value
that could not be converted. After the initial evaluation pass, the evaluator
reports all parse failures per `CAST` call site: *"CAST(calls AS NUMBER) failed
for 12 rows (examples: 'N/A', 'pending')"*. This is a report, not a block.

**Numeric edge cases.** Division by zero, `NaN`, and `Infinity` all produce
`null`. The evaluator normalises these at the arithmetic layer before the result
propagates. No JavaScript special values (`Infinity`, `-Infinity`, `NaN`) are
ever observable in an expression result.

### 3.4 Booleans in derived columns

`boolean` is a valid derived column return type. A derived column like
`calls > 5` or `owner IS NULL` produces a boolean column that other expressions
can reference in conditions, and that can also be used in the hierarchy (creating
a true/false partition). The language has no restriction on where boolean columns
can appear — placement decisions are left to the column-role selector in the UI.

### 3.5 Array constraints and SPLIT semantics

`string[]` is intentionally restricted:

- Arrays **enter** the expression only via `SPLIT(str, sep)` or from a source
  column declared as `string[]`.
- Arrays are **consumed** by `ARRAY_CONTAINS`, `ARRAY_LENGTH`, `ARRAY_JOIN`,
  `FIRST`, `LAST`, and `NTH` (see section 5.5).
- A derived column may return `string[]` (e.g., `SPLIT(path, '/')`).
- No array literals (`['a', 'b']`), no indexing syntax (`arr[n]`), no nested
  arrays.

**On the absence of indexing syntax.** `arr[n]` is deliberately excluded to
keep the grammar simple. `NTH(arr, n)` is the intended substitute and is
**1-based** for SQL consistency (not 0-based like JavaScript). `FIRST` and
`LAST` cover the two most common cases without requiring the caller to know the
array length. This is a pragmatic simplification, not a permanent stance: if
use cases emerge that `NTH` handles awkwardly, `NTH(arr, ARRAY_LENGTH(arr) - 1)`
is the workaround for second-to-last, and a subscript syntax can be added to the
grammar later without breaking existing expressions.

**SPLIT semantics (precise).** `SPLIT(str, sep)`:

- `sep` must be a non-empty string; an empty separator is a runtime error -> `null`.
- No whitespace trimming of elements. `SPLIT('a ; b', ';')` = `['a ', ' b']`.
- Empty elements are preserved. `SPLIT('a;;b', ';')` = `['a', '', 'b']`.
- `SPLIT('', sep)` = `['']` (one empty-string element, not an empty array).
- If `str` is `null`, returns `null`.

**Array operator semantics:**

- `arr IS NULL` / `arr IS NOT NULL` — supported.
- `COALESCE(arr1, arr2)` — supported; returns first non-null array.
- `NULLIF(arr1, arr2)` — not supported (array equality undefined; type error).
- `arr = other_arr` — not supported (type error).
- Arithmetic on arrays — not supported (type error).

The rule of thumb: arrays support `IS NULL`, `COALESCE`, and the six array
functions. Everything else is a type error.

---

## 4. Grammar

EBNF notation. Terminals are in `'single quotes'`.

(* Top-level *)
expression      = or_expr ;

or_expr         = and_expr { 'OR' and_expr } ;
and_expr        = not_expr { 'AND' not_expr } ;
not_expr        = 'NOT' not_expr | comparison ;

comparison      = additive [ cmp_op additive ]
                | additive 'IS' 'NULL'
                | additive 'IS' 'NOT' 'NULL'
                | additive ['NOT'] 'LIKE' additive ;

cmp_op          = '=' | '!=' | '<>' | '<' | '>' | '<=' | '>=' ;

additive        = multiplicative { ('+' | '-' | '||') multiplicative } ;
multiplicative  = unary { ('*' | '/' | '%') unary } ;
unary           = '-' unary | primary ;

primary         = literal
                | column_ref
                | function_call
                | cast_expr
                | case_expr
                | '(' expression ')' ;

(* Bare identifier: [A-Za-z_][A-Za-z0-9_]* — must not match a keyword        *)
(* Quoted identifier: zero or more non-" chars or escaped "" between "..."     *)
column_ref      = identifier | '"' dquote_body '"' ;
dquote_body     = { non_dquote_char | '""' } ;
non_dquote_char = ? any Unicode character except '"' ? ;

literal         = string_literal | number_literal | boolean_literal | null_literal ;
string_literal  = "'" { char } "'" ;     (* embed literal ' as '' *)
number_literal  = ['-'] digit+ ['.' digit+] [('e'|'E') ['+' | '-'] digit+] ;
boolean_literal = 'TRUE' | 'FALSE' ;
null_literal    = 'NULL' ;

function_call   = identifier '(' [ expression { ',' expression } ] ')' ;

cast_expr       = 'CAST' '(' expression 'AS' type_name ')' ;
type_name       = 'TEXT' | 'NUMBER' | 'BOOLEAN' | 'DATE' | 'DATETIME' ;

(* Simple CASE desugars to searched CASE during parsing; AST has one CASE node *)
case_expr       = 'CASE' [ expression ] when_clause+ [ 'ELSE' expression ] 'END' ;
when_clause     = 'WHEN' expression 'THEN' expression ;

identifier      = [A-Za-z_] [A-Za-z0-9_]* ;
digit           = [0-9] ;

### Notes

- **Keywords** are case-insensitive. The lexer always classifies a token matching
  a keyword as a keyword, regardless of context. A column whose name is also a
  keyword (e.g. `date`, `null`, `case`) **must** be quoted: `"date"`, `"null"`.
- **Bare identifiers** are case-sensitive.
- **Quoted identifiers** support any UTF-8 header including spaces, hyphens,
  leading digits, and reserved words. A literal `"` inside is escaped as `""`.
  Examples: `"Lines of Code"`, `"team-name"`, `"2024_calls"`.
- `||` is string concatenation (equivalent to `CONCAT(a, b)`).
- `<>` is an alias for `!=`.
- `NOT LIKE` is a first-class operator (not `NOT (a LIKE b)`).
- Whitespace is ignored between tokens. Comments are not supported.
- **Simple CASE** (`CASE expr WHEN val THEN …`) desugars to searched CASE
  (`CASE WHEN expr = val THEN …`) during parsing.

---

## 5. Functions and operators

### 5.1 String

| Function / operator | Signature | Returns | Notes |
|--------------------|-----------|---------|-------|
| `\|\|` | `string \|\| string` | `string` | Infix concat |
| `CONCAT(a, b, …)` | `string, …` | `string` | Variadic |
| `UPPER(s)` | `string` | `string` | |
| `LOWER(s)` | `string` | `string` | |
| `TRIM(s)` | `string` | `string` | Leading and trailing whitespace |
| `LENGTH(s)` | `string` | `number` | Character count |
| `SUBSTR(s, start, len)` | `string, number, number` | `string` | 1-based; `len` optional |
| `REPLACE(s, from, to)` | `string, string, string` | `string` | All occurrences |
| `s LIKE pattern` | `string, string` | `boolean` | `%` = any sequence, `_` = any char |
| `s NOT LIKE pattern` | `string, string` | `boolean` | Equivalent to `NOT (s LIKE pattern)` |
| `SPLIT(s, sep)` | `string, string` | `string[]` | Only way to produce an array; see section 3.5 |

### 5.2 Numeric

| Function / operator | Signature | Returns |
|--------------------|-----------|---------|
| `+`, `-`, `*`, `/`, `%` | `number, number` | `number` |
| Unary `-` | `number` | `number` |
| `ABS(n)` | `number` | `number` |
| `ROUND(n[, places])` | `number[, number]` | `number` |
| `FLOOR(n)` | `number` | `number` |
| `CEIL(n)` | `number` | `number` |

### 5.3 Boolean and comparison

| Function / operator | Signature | Returns | Notes |
|--------------------|-----------|---------|-------|
| `AND`, `OR`, `NOT` | `boolean, boolean` | `boolean` | |
| `=`, `!=`, `<>`, `<`, `>`, `<=`, `>=` | comparable, comparable | `boolean` | |
| `IS NULL`, `IS NOT NULL` | any | `boolean` | |
| `IF(cond, then, else)` | `boolean, T, T` | `T` | Both branches must return the same type `T` |

### 5.4 Null handling

| Function | Signature | Returns | Notes |
|----------|-----------|---------|-------|
| `COALESCE(a, b, …)` | `T, T, …` | `T` | First non-null value; short-circuits |
| `NULLIF(a, b)` | `T, T` | `T or null` | Returns null if `a = b`, else `a` |

### 5.5 Array

`NTH`, `FIRST`, and `LAST` are all **1-based**. They return `null` rather than
throwing when the array is empty or the index is out of bounds.

| Function | Signature | Returns | Notes |
|----------|-----------|---------|-------|
| `ARRAY_LENGTH(arr)` | `string[]` | `number` | |
| `ARRAY_CONTAINS(arr, val)` | `string[], string` | `boolean` | |
| `ARRAY_JOIN(arr, sep)` | `string[], string` | `string` | |
| `FIRST(arr)` | `string[]` | `string` | Element at index 1; `null` if empty |
| `LAST(arr)` | `string[]` | `string` | Last element; `null` if empty |
| `NTH(arr, n)` | `string[], number` | `string` | 1-based; `null` if out of bounds |

### 5.6 Date and datetime

**Timezone model.** `TODAY()` and `NOW()` return values in the browser's local
timezone. Datetime values in CSV are interpreted and compared in the browser's
local timezone unless they carry an explicit `Z` or `+HH:MM` offset, in which
case the offset is honoured and the value is normalised to local time.

**DATEDIFF — precise definition.** `DATEDIFF(a, b)` returns the number of
calendar days between two dates:

1. Normalise both operands to calendar dates in local time (truncate time-of-day).
2. Subtract: `calendar_date(a) - calendar_date(b)`.
3. Return the signed integer result (positive when `a` is later).

This is a *calendar-day* difference, not an elapsed-duration difference.
`DATEDIFF('2026-04-15T23:59'::datetime, '2026-04-14T00:01'::datetime)` = `1`,
not `0`. This matches user intuition for staleness and recency checks.

**DATE_ADD — precise definition.** `DATE_ADD(d, n)` adds `n` whole calendar
days using the "same local clock time, next calendar day" interpretation for
`datetime` operands. Adding one day to `2026-03-28T02:00` produces
`2026-03-29T02:00`, not `2026-03-28T02:00 + 24h elapsed`. This is what users
expect in a data-analysis context.

**DATE_TRUNC — return type note.** Returns `date` for both `date` and `datetime`
inputs. This diverges from many SQL systems where truncating a timestamp returns
a timestamp-like type. The simplification is deliberate: in ALAN's context,
truncation is almost always used to strip the time component for day-level
comparison, so returning `date` is the more useful result.

| Function | Signature | Returns | Notes |
|----------|-----------|---------|-------|
| `TODAY()` | — | `date` | Current date, browser local timezone |
| `NOW()` | — | `datetime` | Current date-time, browser local timezone |
| `DATEDIFF(a, b)` | `date, date` or `datetime, datetime` | `number` | Calendar-day difference; see above |
| `DATE_ADD(d, n)` | `date or datetime, number` | same as `d` | Add `n` calendar days; same-local-time semantics |
| `DATE_TRUNC(dt, unit)` | `date or datetime, string` | `date` | `unit`: `'day'`, `'month'`, `'year'`; always returns `date` |
| `CAST(expr AS DATE)` | `string or datetime` | `date` | Parses ISO 8601 date |
| `CAST(expr AS DATETIME)` | `string or date` | `datetime` | Parses ISO 8601 datetime |

**Date <-> datetime comparisons.** Comparing a `date` to a `datetime` is
allowed. A `date` is implicitly coerced to `datetime` at local midnight
(00:00:00) for comparison operators only. `DATEDIFF` requires both arguments to
be the same type and is a type error if mixed: *"DATEDIFF expects both arguments
to be the same type — use CAST(… AS DATE) or CAST(… AS DATETIME) to align them."*

### 5.7 Formatting rule type contracts

Each formatting context expects a specific return type, enforced at authoring
time by the type-checker.

| Context | Expected type | Semantics |
|---------|--------------|-----------|
| Node colour | `string or null` | CSS colour string (`'#ef4444'`, `'red'`); `null` = use default |
| Node visibility | `boolean or null` | `false` = hidden; `true` or `null` = visible |
| Node size | `number or null` | Relative scale factor; `null` = default size |

A formatting expression returning the wrong type is a type error: *"This colour
rule returns number — expected string or null."*

### 5.8 Type conversion

| Cast | Behaviour |
|------|-----------|
| `CAST(n AS TEXT)` | Number or boolean to string representation |
| `CAST(s AS NUMBER)` | Parses string as number; `null` if unparseable |
| `CAST(s AS DATE)` | Parses ISO 8601 date string; `null` if unparseable |
| `CAST(s AS DATETIME)` | Parses ISO 8601 datetime string; `null` if unparseable |
| `CAST(s AS BOOLEAN)` | `'true'`/`'1'` -> true, `'false'`/`'0'` -> false, else `null` |

---

## 6. Type inference

### 6.1 Overview

Type checking happens in two passes over the parsed AST, triggered on every edit:

1. **Schema pass** — resolve column references to their effective types. Fail
   with *"Unknown column 'xyz'"* if a reference does not match any column name.

2. **Expression pass** — walk the AST bottom-up. Each node is assigned a type
   from its children and the function/operator signature. A mismatch is an error.

The resulting return type is displayed in the UI and used as the derived column's
type for downstream references.

### 6.2 Error message format

Errors carry a source span so the UI can underline the offending token:

calls + name
        ^^^^  'name' is a string — '+' expects two numbers.
              Did you mean: CONCAT(CAST(calls AS TEXT), name)?

CASE WHEN active THEN 1 ELSE 'none' END
                          ^^^^^^  branch returns string, but the THEN branch
                                  returns number. Use CAST(1 AS TEXT).

ARRAY_CONTAINS(manager, 'Alice')
               ^^^^^^^  'manager' is a string, not an array.
                        Use ARRAY_CONTAINS(SPLIT(manager, ';'), 'Alice').

DATEDIFF(TODAY(), last_commit)
                  ^^^^^^^^^^^  'last_commit' is a datetime — DATEDIFF expects
                               date x date or datetime x datetime. Use
                               DATEDIFF(CAST(TODAY() AS DATETIME), last_commit).

Suggestions are generated from a decision table keyed on (operator, actual type,
expected type).

### 6.3 Inference with errored upstream columns

If derived column A has a type error, any column B that references A sees A's
type as `unknown` and receives an error: *"column 'A' has a type error — fix it
first."* This prevents silent cascades.

During editing, the schema includes both saved derived columns and any draft
columns currently open in the editor:

- Forward references within a single editing session are valid.
- A draft column with no name has no schema entry and cannot be referenced.
- Cycles in the draft are reported immediately, before saving.

Draft columns are discarded on session end without saving.

---

## 7. Derived column dependency resolution

### 7.1 Algorithm

1. Parse every derived column's expression.
2. Collect column references; split into source references and derived references.
3. Build a directed graph: edge A -> B means "B depends on A".
4. Kahn's algorithm (BFS topological sort). If the sort does not consume all
   nodes, a cycle exists.
5. Type inference runs in topological order.
6. Evaluation runs in the same order at query time.

### 7.2 Cycle error

Circular dependency detected: 'full_path' -> 'short_name' -> 'full_path'
Remove one of these references to break the cycle.

The full cycle is always shown, not just the first repeated node.

---

## 8. Examples

### 8.1 Derived columns

**Construct a display path from hierarchy columns**
CONCAT(department, ' / ', team, ' / ', name)
-- or equivalently:
department || ' / ' || team || ' / ' || name

**Extract the last path segment (filename from a full path)**
LAST(SPLIT(file_path, '/'))

**Extract filename without extension**
FIRST(SPLIT(LAST(SPLIT(file_path, '/')), '.'))

**Second-to-last path segment (immediate parent directory)**
NTH(SPLIT(file_path, '/'), ARRAY_LENGTH(SPLIT(file_path, '/')) - 1)

**Classify a numeric metric**
CASE
  WHEN calls > 100 THEN 'high'
  WHEN calls > 10  THEN 'medium'
  ELSE                  'low'
END

**Age of last commit in days**
DATEDIFF(TODAY(), DATE_TRUNC(last_commit, 'day'))

**Nodes touched in the last 30 days (boolean derived column)**
last_commit > DATE_ADD(TODAY(), -30)

**Split a semicolon-delimited tag column**
SPLIT(tags, ';')

### 8.2 Formatting rules

**Highlight stale nodes**
CASE
  WHEN DATEDIFF(TODAY(), DATE_TRUNC(last_commit, 'day')) > 180 THEN '#ef4444'
  WHEN DATEDIFF(TODAY(), DATE_TRUNC(last_commit, 'day')) > 90  THEN '#f97316'
  ELSE NULL
END

**Colour by ownership (simple CASE)**
CASE owner
  WHEN 'platform'  THEN '#6366f1'
  WHEN 'product'   THEN '#10b981'
  ELSE                  '#9ca3af'
END

**Flag nodes with no owner**
IF(owner IS NULL OR TRIM(owner) = '', '#f59e0b', NULL)

---

## 9. Implementation plan

### Phase A — The AST and Evaluator (Unblocks UI)
**Goal:** Build the engine that executes the code first. By manually constructing AST objects in tests, the frontend team can immediately begin wiring up the "Derived Columns" and "Formatting Rules" UI while the parser is still being written.

1. Define AST node types in `src/expr/ast.ts` (`BinaryExpression`, `CallExpression`, etc.).
2. Write the recursive evaluator function in `src/expr/eval.ts`.
3. Wire three-valued logic, short-circuiting, `CASE WHEN`, and all built-in functions.
4. Implement CAST failure reporting: track parse failures separately from source nulls; report per CAST call site after the evaluation pass.
5. Unit tests: all functions, three-valued logic truth table, short-circuit behaviour, date arithmetic.
6. Property tests: evaluator agrees with TypeScript equivalents for arithmetic, string ops, and date arithmetic.

### Phase B — Lexer and Pratt Parser
**Goal:** Parse user text strings into the ASTs defined in Phase A.

7. Write the tokenizer/lexer in `src/expr/lexer.ts` (handle standard and `"double-quoted"` identifiers, strings, and operators).
8. Write a **Pratt Parser (Top-Down Operator Precedence)** in `src/expr/parser.ts`. This replaces the recursive descent approach for expressions, making precedence rules (`AND` before `OR`, `*` before `+`) vastly simpler to implement and maintain.
9. Unit tests: every grammar production, operator precedence, string escaping, quoted identifier escaping, error positions for malformed input.
10. Property tests (fast-check): generate chaotic strings to ensure the parser never crashes, and round-trip parse -> unparse -> re-parse produces an identical AST.

### Phase C — Type system and inferencer
**Goal:** Safely map arbitrary CSV string data to expression types.

11. Define `ExprType` and `Schema` in `src/expr/types.ts`.
12. Write column-type inference in `src/expr/inferSchema.ts` (implementing the 95% threshold rule for numeric fallback).
13. Write the expression type inferencer in `src/expr/typecheck.ts`.
14. Unit tests: every function signature, every type error case, suggestion generation, polymorphic functions (`IF`, `COALESCE`, `NULLIF`).

### Phase D — Derived column resolution

15. Write `src/expr/resolve.ts`: dependency graph construction, Kahn's topological sort, and cycle detection with full-cycle error messages.
16. Unit tests: linear chains, diamond dependencies, direct cycles, indirect cycles, draft columns with forward references.

### Phase E — UI integration

17. Schema panel: inferred type pill + override dropdown; warning badge for columns inferred via the 95% threshold rule.
18. Expression editor component: live type-checking feedback, error underlines. Reused for both Derived Columns and Formatting Rules.
19. Wire derived columns into `InMemoryDataSource` evaluation pipeline.

### Phase F — Save / load

20. Extend `.buda.zip` format:
    - `buda.json` gains a `schema` key (overrides only) and a `derivedColumns` array `[{ name, expression }]` in user-defined order. Topological sort is recomputed on load.
    - Views gain a `formattingRules` array `[{ context, expression }]`.
21. Update Zod schemas and migration logic in `loadSave.ts`.
22. Unit tests: round-trip save/load; re-import with changed data distributions.

### Sequencing notes

Phase A is pure TypeScript with no React dependency and immediately unblocks Phase E (UI). Phase E can be stubbed out with hardcoded ASTs while Phases B, C, and D are completed in parallel. Phase F can run alongside Phase E once the data model is stable after Phase D.

---

## 10. Time-varying expressions

Expressions calling `TODAY()` or `NOW()` produce different results on different
days. This is intentional.

- Expression results are never cached across sessions; the evaluator runs fresh
  on every load.
- A saved `.buda.zip` is a live view, not a frozen snapshot. Formatting rules
  using `TODAY()` reflect the current date when opened. The UI shows a note near
  any such rule: *"This rule uses the current date and will update each time the
  file is opened."*
- Within a single evaluation pass, `TODAY()` and `NOW()` are captured once and
  reused for all rows.

**Freshness model — explicit non-goal.** ALAN does not keep `TODAY()`/`NOW()`
perfectly live while the tab remains foregrounded. Results refresh on file open,
on data or expression changes, and when the tab returns to foreground after being
backgrounded. Concretely: the evaluator checks on every `visibilitychange` event
whether the date has changed since the last evaluation pass, and re-triggers if
so. A tab left open and visible overnight will remain stale until some other
trigger occurs. This tradeoff is intentional — polling adds complexity for
marginal benefit given ALAN's interactive, session-oriented usage pattern.

---

## 11. Performance

Expressions are evaluated per-row. For 50 000 rows and 10 derived columns that
is up to 500 000 evaluations per render. For the stated dataset sizes this is
not a problem; a few rules keep it that way:

- **Re-evaluate only on change.** Results are cached on the augmented row set.
  Re-evaluation triggers only when an expression definition or source data
  changes. Projection changes, view switches, and layout changes do not trigger.
- **TODAY()/NOW() evaluated once per pass**, not per row.
- **Formatting rules evaluated lazily** — only for visible nodes. Collapsed
  subtrees are not evaluated until expanded.
- No memoisation of individual row results is needed at this scale. Add only if
  profiling reveals a genuine bottleneck.