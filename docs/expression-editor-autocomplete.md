# Expression Editor Autocomplete

**Status:** Design — Pending implementation
**Scope:** Autocomplete support in the expression editor, for both derived
column expressions and rule predicates.
**Depends on:** `specs/rfc/expression-language.md` (AST, types, parser)
**Last updated:** 2026-04-20

---

## 1. Overview

The expression editor is used in three places:

1. **Derived column editor** — in the Data tab schema panel
2. **Rule predicate editor** — in the rule inspector (node and edge rules)
3. **Search box** — Phase 7, uses the same predicate model as rules

All three share the same `ExprEditor` component. This spec describes an
autocomplete layer added on top of that component. The autocomplete behaviour
is identical across all three contexts; only the suggestion sources differ
based on the context.

---

## 2. User Experience

### 2.1 Trigger

The suggestion popup appears **on every keystroke**. There is no trigger
character gate and no explicit keybinding to invoke it. If the user is typing
and a suggestion is possible, the popup is visible.

The popup hides when:

- The user presses Escape
- The user clicks outside the editor
- The cursor is in a position where no suggestion makes sense (e.g. inside a
  string literal, after a complete expression with no pending token)
- The filtered list is empty

### 2.2 Positioning

The popup appears directly beneath the current caret position, like a standard
IDE autocomplete. If there is insufficient vertical space, it flips above the
caret. The popup is always visually attached to the identifier being typed —
not to the editor as a whole.

### 2.3 Selection and insertion

- **Arrow keys** — move highlight up and down within the list
- **Enter** or **Tab** — insert the highlighted suggestion; the popup closes
- **Escape** — close the popup without inserting
- **Click** — insert the clicked suggestion

Insertion replaces the current partial identifier (the token being typed) with
the selected suggestion. For function suggestions, the inserted text includes
the opening parenthesis: selecting `SUM` inserts `SUM(` and leaves the caret
between the parentheses.

### 2.4 Documentation panel

When a suggestion is highlighted, a documentation panel appears to the right
of the list (or below, if width is constrained). It shows:

- **For columns:** the inferred or overridden type, and the column origin
  (source / derived)
- **For functions:** the full signature, a one-line description, and usage
  examples where available
- **For keywords:** a short usage example
- **For literals (palette tokens, size tokens, etc.):** the display name and
  a colour swatch / visual preview
- **For system variables:** the type and semantic meaning (from the spec)

Documentation content is static per suggestion, defined in the suggestion
registry (see Section 5).

---

## 3. Visual Design

### 3.1 Grouping

Suggestions are grouped by category in the dropdown. Groups appear in this
fixed order:

1. **Columns** (source columns, then derived columns — type inference or
   override determines ordering within)
2. **System variables** (`@is_leaf`, `@depth`, etc. — only in predicate
   contexts)
3. **Endpoint prefixes** (`a.`, `b.` — only in edge rule predicate contexts)
4. **Functions** (ordered alphabetically)
5. **Keywords** (`CASE`, `WHEN`, `AND`, `OR`, `NULL`, etc.)
6. **Literals** (palette tokens, size tokens, etc. — only in rule value
   contexts)

Group headers are rendered as non-interactive dividers between sections. If a
group has no matching suggestions for the current partial token, the group is
omitted entirely (including its header).

### 3.2 Badge and colour per category

Each suggestion row shows a small badge indicating its category. The badge is
a single capital letter in a coloured pill:

| Category          | Badge | Colour           |
|-------------------|-------|------------------|
| Column (source)   | `C`   | blue (`#3b82f6`) |
| Column (derived)  | `D`   | indigo (`#6366f1`) |
| System variable   | `V`   | violet (`#8b5cf6`) |
| Endpoint prefix   | `E`   | teal (`#14b8a6`) |
| Function          | `ƒ`   | green (`#22c55e`) |
| Keyword           | `K`   | grey (`#6b7280`) |
| Literal (palette) | —     | swatch of the colour itself |
| Literal (other)   | `L`   | slate (`#64748b`) |

The colour badge system lets users scan the dropdown visually and recognise
categories at a glance without reading text.

### 3.3 Row layout

```
[badge]  identifier                    type annotation
```

- Left: category badge (Section 3.2)
- Middle: the identifier text, with the matched portion bold and the
  unmatched portion regular weight
- Right: a light-weight type annotation (e.g. `: number`, `: string | null`,
  `→ boolean` for functions). Truncated if the container is narrow.

The currently highlighted row has a subtle background tint (e.g. `#eff6ff`).

---

## 4. Type-Aware Ranking

Suggestions are ranked by **match quality**, not filtered by type. A
suggestion that type-checks in the current context appears higher than one
that does not, but both are shown.

### 4.1 Context type inference

At the caret position, the editor computes an **expected type** based on the
surrounding AST:

- Inside `a + ▮` where `a` is numeric → expected: `number`
- Inside `CASE WHEN ▮` → expected: `boolean`
- Inside `UPPER(▮)` → expected: `string`
- Inside `a LIKE ▮` → expected: `string`
- Top level of a rule predicate → expected: `boolean`
- Top level of a colour rule value → expected: a palette token literal
- No surrounding context (e.g. start of expression) → expected: `any`

When the expected type is `any`, no type-based ranking is applied.

### 4.2 Ranking criteria

Within each group, suggestions are ordered by:

1. **Prefix match** — suggestions whose identifier starts with the partial
   token come first, ordered alphabetically
2. **Contains match** — suggestions whose identifier contains the partial
   token (case-insensitive) come next
3. **Type match bonus** — within each of the above, type-matching suggestions
   are promoted above non-matching ones

The effect: if the user types `a` inside a numeric context, `age` (number
column) appears above `address` (string column), even though both are prefix
matches.

### 4.3 Fuzzy matching

The partial token is matched against identifiers using a simple case-insensitive
subsequence match:

- `'sc'` matches `SUM_CALLS`, `schema`, `source_col`
- `'dt'` matches `DATEDIFF`, `DATE_TRUNC`
- `'sum'` matches `SUM`, `SUMMARY`, `sum_col`

A subsequence match is weaker than a prefix or contains match and is ordered
last. This helps the user find functions and columns when they remember the
name only roughly.

---

## 5. Suggestion Registry

Each category has a static or dynamic source of suggestions.

### 5.1 Columns

**Source:** `effectiveSchema` passed to the editor (base schema + resolved
derived columns up to the current editing position).

For derived column editing, only columns earlier in the topological order are
visible. This matches the existing `resolveDependencies` behaviour — attempting
to reference a later derived column must fail at save time, but it is also
absent from the autocomplete list to guide the user toward correct usage.

### 5.2 System variables

Always: `@is_leaf`, `@is_annotation`, `@child_count`, `@descendant_count`,
`@depth`.

**Visibility:**
- Rule predicates (node and edge): shown
- Derived column expressions: hidden (per spec §2.2, derived columns cannot
  reference system variables)
- Search box: shown

### 5.3 Endpoint prefixes

`a.` and `b.` — shown only in edge rule predicate contexts. When the user
selects `a.`, the dropdown immediately reopens with columns and system
variables scoped to that endpoint.

### 5.4 Functions

Defined in a static registry derived from the expression language spec. Each
entry contains:

```typescript
interface FunctionDef {
  name: string;
  signature: string;       // e.g. "SUM(column: number) -> number | null"
  returnType: ExprType;
  description: string;     // one-line summary
  examples?: string[];
}
```

The registry is the single source of truth for the type checker and the
autocomplete. No function appears in autocomplete unless it is in the
registry with a full signature.

### 5.5 Keywords

Static list: `CASE`, `WHEN`, `THEN`, `ELSE`, `END`, `AND`, `OR`, `NOT`,
`NULL`, `TRUE`, `FALSE`, `IS`, `IS NOT`, `LIKE`, `NOT LIKE`, `CAST`, `AS`,
`IN`, `BETWEEN`.

Context-sensitive filtering: `WHEN` / `THEN` / `ELSE` / `END` only appear when
the caret is inside an in-progress `CASE` expression. `AS` only appears after
`CAST(... `.

### 5.6 Literals

Only in rule **value** contexts (not predicate contexts):

- **Colour value context** — all 16 palette tokens, rendered as swatches
- **Size value context** — `xs`, `s`, `m`, `l`, `xl`
- **Width value context** — `hairline`, `thin`, `medium`, `thick`, `heavy`
- **Visibility value context** — `visible`, `hidden`

---

## 6. Context Configuration

The `ExprEditor` component accepts a `context` prop describing what kind of
expression is being authored. The context determines which suggestion sources
are active.

```typescript
type EditorContext =
  | { kind: 'derived-column'; columnName: string }
  | { kind: 'rule-predicate-node' }
  | { kind: 'rule-predicate-edge' }
  | { kind: 'rule-value'; property: TargetProperty }
  | { kind: 'search' };
```

Each context maps to a subset of the suggestion categories:

| Context                 | Columns | System vars | Endpoint | Functions | Keywords | Literals |
|-------------------------|---------|-------------|----------|-----------|----------|----------|
| derived-column          | ✓ (topo) | ✗           | ✗        | ✓         | ✓        | ✗        |
| rule-predicate-node     | ✓       | ✓           | ✗        | ✓         | ✓        | ✗        |
| rule-predicate-edge     | ✓ (with prefix) | ✓ (with prefix) | ✓ | ✓    | ✓        | ✗        |
| rule-value              | ✗       | ✗           | ✗        | ✗         | ✗        | ✓        |
| search                  | ✓       | ✓           | ✗        | ✓         | ✓        | ✗        |

In the `rule-predicate-edge` context, columns and system variables appear
under their endpoint prefix (e.g. `a.owner`, `b.SUM(calls)`). Plain names
are not suggested — the user must explicitly pick an endpoint first.

---

## 7. Implementation Plan

### Phase 1 — Minimum viable autocomplete

- Column names (source + derived) and function names
- Static keyword list, no context filtering
- No type ranking
- Basic popup UI with keyboard navigation
- Insertion on Enter / Tab
- No documentation panel
- Single category (no grouping)

**Exit criteria:** user can type part of a column or function name and select
it from a dropdown to complete the identifier.

### Phase 2 — Categorisation and badges

- Group suggestions by category
- Category badges with colour coding (Section 3.2)
- Documentation panel with type signatures

### Phase 3 — Type-aware ranking

- Compute expected type at caret position
- Promote type-matching suggestions within each group
- Subsequence fuzzy matching

### Phase 4 — Context-specific sources

- System variables in predicate contexts
- Endpoint prefixes in edge rule contexts
- Literal tokens in value contexts
- Topological ordering for derived column suggestions

### Phase 5 — Polish

- Examples in documentation panel
- Context-sensitive keyword filtering (`WHEN` after `CASE`, etc.)
- Colour swatches for palette literal suggestions

---

## 8. Open Questions

- Should `SUM(` automatically insert the closing `)`? Probably yes, with the
  caret placed between them and typing `)` a no-op when the closing paren is
  already present. This matches VS Code behaviour.
- Should multi-word phrases like `IS NULL` be suggested as a single entry, or
  as `IS` followed by `NULL`? Proposal: single entries (`IS NULL`, `IS NOT
  NULL`, `NOT LIKE`) for fluency.
- Should the popup stay open while the user types additional characters, or
  close and reopen? Proposal: stays open, filters in place, with the highlight
  resetting to the top match.

---

## 9. Testing Strategy

- **Pure-function tests** for the suggestion ranker: given a partial token, a
  context, and an effective schema, the ranker returns a deterministic list
  of suggestions in the documented order.
- **Integration tests** using `jsdom` and the existing `MockCy` pattern to
  verify keyboard navigation, insertion, and popup positioning.
- **Snapshot tests** for the documentation panel rendering.
- **Property-based test**: for any valid expression that type-checks, the
  ranker's top suggestion at the end of the expression must be a compatible
  continuation (e.g. a closing paren, an operator, or an identifier of
  compatible type).
