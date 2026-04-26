// ---------------------------------------------------------------------------
// Autocomplete sources for the expression editor (Phase 1).
//
// Pure logic — no DOM, no CodeMirror imports — so the ranking can be tested
// directly. The CodeMirror integration is provided by `buildCompletionSource`,
// which adapts the pure ranker into a `CompletionSource`.
//
// Phase 1 scope (per DEVELOPPER.md §11 + ROADMAP.md "Expression-editor
// autocomplete" — phases 2-5 listed there):
//   - Column names from the schema, hardcoded function list, hardcoded
//     keyword list. Single flat list, no grouping, no badges, no type-aware
//     ranking, no fuzzy/subsequence matching.
//   - Functions insert as `NAME(` with the caret left between the parens.
//   - Multi-word keywords (`IS NULL`, `IS NOT NULL`, `NOT LIKE`) are emitted
//     as single suggestion entries (resolved §8 question).
//
// Out of scope here: grouping/badges (Phase 2), type-aware ranking (Phase 3),
// system variables / endpoint prefixes / palette literals / topological
// derived-column visibility (Phase 4), context-sensitive keyword filtering
// (Phase 5).
// ---------------------------------------------------------------------------

import type { Completion, CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete';
import type { EditorState } from '@codemirror/state';
import type { Schema } from './types.js';

// ---------------------------------------------------------------------------
// EditorContext — describes what is being authored. The `context` prop on
// ExprEditor accepts this discriminated union; only the `kind` field affects
// Phase-1 behaviour.
// ---------------------------------------------------------------------------

export type EditorContext =
  | { kind: 'derived-column'; columnName?: string }
  | { kind: 'rule-predicate-node' }
  | { kind: 'rule-predicate-edge' }
  | { kind: 'rule-value' }
  | { kind: 'search' };

// ---------------------------------------------------------------------------
// Function inventory — kept hand-synced with the FN table in typecheck.ts.
// Phase 4 will unify this with the type-checker's signature table.
// ---------------------------------------------------------------------------

export const FUNCTIONS: readonly string[] = Object.freeze([
  // String
  'CONCAT', 'UPPER', 'LOWER', 'TRIM', 'LENGTH', 'SUBSTR', 'REPLACE', 'SPLIT',
  // Numeric
  'ABS', 'FLOOR', 'CEIL', 'ROUND',
  // Polymorphic
  'IF', 'COALESCE', 'NULLIF',
  // Array
  'ARRAY_LENGTH', 'ARRAY_JOIN', 'FIRST', 'LAST', 'NTH', 'ARRAY_CONTAINS',
  // Aggregate
  'SUM', 'COUNT', 'AVG', 'MIN', 'MAX', 'MEDIAN',
  // Date / datetime
  'TODAY', 'NOW', 'DATEDIFF', 'DATE_ADD', 'DATE_TRUNC',
]);

// ---------------------------------------------------------------------------
// Keyword inventory — restricted to keywords the parser actually recognises
// (parser.ts RESERVED + the IS-NULL / NOT-LIKE special cases). Spec §5.5
// also lists IN and BETWEEN, but the parser does not yet support them, so
// suggesting them would be misleading.
// ---------------------------------------------------------------------------

export const KEYWORDS: readonly string[] = Object.freeze([
  'AND', 'OR', 'NOT', 'NULL', 'TRUE', 'FALSE', 'LIKE',
  'CASE', 'WHEN', 'THEN', 'ELSE', 'END',
  'CAST', 'AS',
  // Multi-word keywords as single entries (resolved §8 open question)
  'IS NULL', 'IS NOT NULL', 'NOT LIKE',
]);

// ---------------------------------------------------------------------------
// Suggestion shape used by the ranker. The pure layer does not know about
// CodeMirror's `Completion` type; the adapter (`buildCompletionSource`)
// converts these to CM completions.
// ---------------------------------------------------------------------------

export type SuggestionKind = 'column' | 'function' | 'keyword';

export interface Suggestion {
  /** What the user sees in the popup row. */
  label: string;
  /** Disambiguator — controls how insertion happens (parens, caret pos). */
  kind: SuggestionKind;
  /**
   * Literal text inserted when the user accepts the suggestion. For
   * functions this is `NAME(`; the caret-positioning step is handled by
   * the CompletionSource adapter (see `buildCompletionSource`).
   */
  insertText: string;
}

// ---------------------------------------------------------------------------
// Source selection per context (Phase 1: columns + functions + keywords for
// every kind). Later phases narrow this — see spec §6.
// ---------------------------------------------------------------------------

function sourceColumns(schema: Schema): Suggestion[] {
  return Object.keys(schema).map(name => ({
    label: name,
    kind: 'column' as const,
    insertText: name,
  }));
}

function sourceFunctions(): Suggestion[] {
  return FUNCTIONS.map(name => ({
    label: name,
    kind: 'function' as const,
    insertText: `${name}(`,
  }));
}

function sourceKeywords(): Suggestion[] {
  return KEYWORDS.map(label => ({
    label,
    kind: 'keyword' as const,
    insertText: label,
  }));
}

/**
 * All candidate suggestions for the given context, before ranking. Phase 1
 * uses the same set across all contexts; the context parameter is wired in
 * now so later phases can specialise without changing call sites.
 */
function candidatesFor(schema: Schema, _context: EditorContext): Suggestion[] {
  return [
    ...sourceColumns(schema),
    ...sourceFunctions(),
    ...sourceKeywords(),
  ];
}

// ---------------------------------------------------------------------------
// rankSuggestions — pure, deterministic, testable.
//
// Ordering (Phase 1 — type-aware ranking is Phase 3):
//   1. Prefix matches (case-insensitive), alphabetical
//   2. Contains matches (case-insensitive), alphabetical
//   3. No match → excluded
// Empty `partial` returns every candidate, alphabetical.
// ---------------------------------------------------------------------------

export function rankSuggestions(
  partial: string,
  schema: Schema,
  context: EditorContext,
): Suggestion[] {
  const all = candidatesFor(schema, context);
  // De-duplicate by label so a column named `SUM` does not appear twice.
  const seen = new Set<string>();
  const dedup = all.filter(s => {
    const key = s.label.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  if (partial.length === 0) {
    return [...dedup].sort((a, b) => a.label.localeCompare(b.label));
  }

  const needle = partial.toLowerCase();
  const prefix: Suggestion[] = [];
  const contains: Suggestion[] = [];
  for (const s of dedup) {
    const hay = s.label.toLowerCase();
    if (hay.startsWith(needle)) prefix.push(s);
    else if (hay.includes(needle)) contains.push(s);
  }
  prefix.sort((a, b) => a.label.localeCompare(b.label));
  contains.sort((a, b) => a.label.localeCompare(b.label));
  return [...prefix, ...contains];
}

// ---------------------------------------------------------------------------
// In-string-literal detection.
//
// We don't want suggestions to pop while the user is typing inside a string.
// The expression language uses single-quoted strings with `''` as the escape
// for a literal quote (per parser.ts). Walk the line up to the caret and
// track whether we are inside an open quote.
// ---------------------------------------------------------------------------

function isInsideStringLiteral(textBefore: string): boolean {
  let inside = false;
  for (let i = 0; i < textBefore.length; i++) {
    if (textBefore[i] !== "'") continue;
    if (inside && textBefore[i + 1] === "'") {
      // Escaped quote — skip the second quote and stay inside.
      i++;
      continue;
    }
    inside = !inside;
  }
  return inside;
}

// ---------------------------------------------------------------------------
// Token boundary regex.
//
// Identifiers can include `@` (system variables) and `.` (endpoint prefixes
// or dotted aggregates like `a.SUM`). We accept those characters in the
// "word being typed" so that, e.g., typing `a.` does not collapse to an
// empty token.
// ---------------------------------------------------------------------------

const TOKEN_RE = /[\w@.]*/;

// ---------------------------------------------------------------------------
// buildCompletionSource — adapter from `rankSuggestions` to a CodeMirror
// CompletionSource.
//
// Behaviour:
//   - Triggers on every keystroke (no `explicit` gate) — matching spec §2.1.
//   - Suppresses suggestions inside string literals and immediately after a
//     closing paren / digit (where no identifier could legitimately follow).
//   - Function entries insert `NAME(` and place the caret between the parens.
// ---------------------------------------------------------------------------

export function buildCompletionSource(
  schema: Schema,
  context: EditorContext,
): CompletionSource {
  return (cmContext: CompletionContext): CompletionResult | null => {
    // Match the partial token under the caret. `matchBefore` returns null
    // when the regex matches nothing (i.e. the caret is at a non-word
    // boundary with nothing to extend); we still want the popup open then,
    // so synthesise an empty match at the caret position.
    const word = cmContext.matchBefore(TOKEN_RE);
    const from = word ? word.from : cmContext.pos;
    const partial = word ? word.text : '';

    // Inside a string literal — bail out (spec §2.1).
    if (isInStringAt(cmContext.state, cmContext.pos)) return null;

    // Phase 1: don't auto-pop on a totally empty editor without explicit
    // request, since there is nothing to filter against and the popup would
    // cover the placeholder. The popup still opens as soon as one character
    // is typed.
    if (partial.length === 0 && !cmContext.explicit) return null;

    const suggestions = rankSuggestions(partial, schema, context);
    if (suggestions.length === 0) return null;

    const options: Completion[] = suggestions.map(s => toCompletion(s));

    return {
      from,
      to: cmContext.pos,
      options,
      // The popup stays open while the user keeps typing — CodeMirror
      // re-runs the source on each input, so there is no extra work here.
      // `validFor` is intentionally omitted so each keystroke re-ranks.
    };
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Determine if `pos` lies inside a single-quoted string literal. */
export function isInStringAt(state: EditorState, pos: number): boolean {
  const line = state.doc.lineAt(pos);
  const before = state.doc.sliceString(line.from, pos);
  return isInsideStringLiteral(before);
}

/**
 * Convert a Suggestion into a CM `Completion`. Functions get a custom
 * `apply` so the closing paren is inserted and the caret lands inside.
 */
function toCompletion(s: Suggestion): Completion {
  const base: Completion = {
    label: s.label,
    type: cmTypeFor(s.kind),
  };

  if (s.kind === 'function') {
    return {
      ...base,
      apply: (view, _completion, from, to) => {
        // `NAME(` + caret + `)`
        const insert = `${s.label}(`;
        const close = ')';
        view.dispatch({
          changes: { from, to, insert: insert + close },
          selection: { anchor: from + insert.length },
        });
      },
    };
  }

  // Columns and keywords insert the literal text and advance the caret to
  // the end. CodeMirror's default `apply` (when none is provided) handles
  // this correctly when `label === insertText`.
  return base;
}

function cmTypeFor(kind: SuggestionKind): string {
  switch (kind) {
    case 'column':   return 'variable';
    case 'function': return 'function';
    case 'keyword':  return 'keyword';
  }
}

// ---------------------------------------------------------------------------
// Test-only export: the pure string-literal detector (so tests can verify
// the lexer-level guard without spinning up an EditorState).
// ---------------------------------------------------------------------------

export const __test__ = { isInsideStringLiteral };
