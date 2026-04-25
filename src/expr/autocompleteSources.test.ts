import { describe, it, expect } from 'vitest';
import {
  rankSuggestions,
  buildCompletionSource,
  FUNCTIONS,
  KEYWORDS,
  __test__,
  type EditorContext,
} from './autocompleteSources';
import type { Schema } from './types';
import { EditorState } from '@codemirror/state';
import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete';

const NODE_CTX: EditorContext = { kind: 'rule-predicate-node' };
const EDGE_CTX: EditorContext = { kind: 'rule-predicate-edge' };
const DERIVED_CTX: EditorContext = { kind: 'derived-column' };

const SCHEMA: Schema = { price: 'number', name: 'string', active: 'boolean' };

// ---------------------------------------------------------------------------
// rankSuggestions — pure-function tests
// ---------------------------------------------------------------------------

describe('rankSuggestions', () => {
  it('empty partial returns columns + functions + keywords, alphabetical', () => {
    const out = rankSuggestions('', SCHEMA, NODE_CTX);
    const labels = out.map(s => s.label);
    // every column, every function, every keyword is present
    for (const k of Object.keys(SCHEMA))   expect(labels).toContain(k);
    for (const f of FUNCTIONS)              expect(labels).toContain(f);
    for (const kw of KEYWORDS)              expect(labels).toContain(kw);
    // alphabetical
    const sorted = [...labels].sort((a, b) => a.localeCompare(b));
    expect(labels).toEqual(sorted);
  });

  it('prefix matches outrank contains matches', () => {
    // "ar" prefix-matches ARRAY_*, contains-matches CHAR? — no CHAR, but
    // does contain-match within other functions if any contain "ar".
    const out = rankSuggestions('ar', SCHEMA, NODE_CTX);
    const labels = out.map(s => s.label);
    // ARRAY_LENGTH starts with "AR", so it appears before any contains-only
    // match (e.g. NEAR-existence — none for now, but we still verify the
    // ordering of the prefix block).
    const arrayLenIdx = labels.indexOf('ARRAY_LENGTH');
    const arrayJoinIdx = labels.indexOf('ARRAY_JOIN');
    expect(arrayLenIdx).toBeGreaterThanOrEqual(0);
    expect(arrayJoinIdx).toBeGreaterThanOrEqual(0);
    // Alphabetical inside the prefix tier: ARRAY_CONTAINS < ARRAY_JOIN < ARRAY_LENGTH
    expect(labels.indexOf('ARRAY_CONTAINS')).toBeLessThan(arrayJoinIdx);
    expect(arrayJoinIdx).toBeLessThan(arrayLenIdx);
  });

  it('case-insensitive prefix matching', () => {
    const out = rankSuggestions('upp', SCHEMA, NODE_CTX);
    expect(out.map(s => s.label)).toContain('UPPER');
  });

  it('column names appear in suggestions', () => {
    const out = rankSuggestions('pr', SCHEMA, NODE_CTX);
    expect(out[0].label).toBe('price');
    expect(out[0].kind).toBe('column');
  });

  it('contains-match appears after prefix-match', () => {
    // Schema with a "score" column. Partial "or" is a prefix of OR (kw) and
    // a contains-match of "score" (column). Prefix should win.
    const schema: Schema = { score: 'number' };
    const out = rankSuggestions('or', schema, NODE_CTX).map(s => s.label);
    expect(out.indexOf('OR')).toBeLessThan(out.indexOf('score'));
  });

  it('non-matching suggestions are excluded', () => {
    const out = rankSuggestions('xyzzy', SCHEMA, NODE_CTX);
    expect(out).toEqual([]);
  });

  it('functions emit insertText with opening paren', () => {
    const out = rankSuggestions('SUM', SCHEMA, NODE_CTX);
    const sum = out.find(s => s.label === 'SUM');
    expect(sum).toBeDefined();
    expect(sum!.kind).toBe('function');
    expect(sum!.insertText).toBe('SUM(');
  });

  it('multi-word keywords are emitted as single suggestion entries', () => {
    const out = rankSuggestions('IS', SCHEMA, NODE_CTX);
    const labels = out.map(s => s.label);
    expect(labels).toContain('IS NULL');
    expect(labels).toContain('IS NOT NULL');
  });

  it('NOT LIKE is a single entry', () => {
    const out = rankSuggestions('NOT', SCHEMA, NODE_CTX);
    const labels = out.map(s => s.label);
    expect(labels).toContain('NOT LIKE');
    expect(labels).toContain('NOT');
  });

  it('returns the same suggestions across all Phase-1 contexts', () => {
    // Phase 1 deliberately treats every context the same.
    const node    = rankSuggestions('a', SCHEMA, NODE_CTX).map(s => s.label);
    const edge    = rankSuggestions('a', SCHEMA, EDGE_CTX).map(s => s.label);
    const derived = rankSuggestions('a', SCHEMA, DERIVED_CTX).map(s => s.label);
    expect(node).toEqual(edge);
    expect(node).toEqual(derived);
  });

  it('ordering is deterministic across calls', () => {
    const a = rankSuggestions('A', SCHEMA, NODE_CTX).map(s => s.label);
    const b = rankSuggestions('A', SCHEMA, NODE_CTX).map(s => s.label);
    expect(a).toEqual(b);
  });

  it('column whose name matches a keyword is de-duplicated', () => {
    const schema: Schema = { sum: 'number' }; // "sum" lowercased == "SUM"
    const out = rankSuggestions('sum', schema, NODE_CTX);
    const labels = out.map(s => s.label);
    // Only one "sum/SUM" entry survives — the column wins because columns
    // are listed first in candidatesFor().
    const matches = labels.filter(l => l.toLowerCase() === 'sum');
    expect(matches).toEqual(['sum']);
  });
});

// ---------------------------------------------------------------------------
// buildCompletionSource — adapter tests
// ---------------------------------------------------------------------------

function mkContext(text: string, pos: number, explicit = false): CompletionContext {
  const state = EditorState.create({ doc: text });
  // Build a CompletionContext-shaped object. CodeMirror's CompletionContext
  // has more methods than we need (aborted, addEventListener, etc.), but
  // the `CompletionSource` we wrote only uses `matchBefore`, `state`, `pos`,
  // and `explicit`, so a minimal shim is enough for unit testing.
  return {
    state,
    pos,
    explicit,
    matchBefore(re: RegExp) {
      const line = state.doc.lineAt(pos);
      const before = state.doc.sliceString(line.from, pos);
      const m = before.match(new RegExp(re.source + '$'));
      if (!m) return null;
      return { from: pos - m[0].length, to: pos, text: m[0] };
    },
    // Unused stubs:
    aborted: false,
    tokenBefore: () => null,
  } as unknown as CompletionContext;
}

describe('buildCompletionSource', () => {
  it('returns null when caret is inside a string literal', () => {
    const src = buildCompletionSource(SCHEMA, NODE_CTX);
    const result = src(mkContext("name = 'pl", 10));
    expect(result).toBeNull();
  });

  it('returns null on empty editor without explicit trigger', () => {
    const src = buildCompletionSource(SCHEMA, NODE_CTX);
    const result = src(mkContext('', 0, /*explicit*/ false));
    expect(result).toBeNull();
  });

  it('returns suggestions when explicitly invoked on empty input', () => {
    const src = buildCompletionSource(SCHEMA, NODE_CTX);
    const result = src(mkContext('', 0, /*explicit*/ true)) as CompletionResult;
    expect(result).not.toBeNull();
    expect(result.options.length).toBeGreaterThan(0);
  });

  it('uses the partial token under the caret to filter', () => {
    const src = buildCompletionSource(SCHEMA, NODE_CTX);
    const result = src(mkContext('UPP', 3)) as CompletionResult;
    expect(result).not.toBeNull();
    expect(result.from).toBe(0);
    expect(result.to).toBe(3);
    const labels = result.options.map(o => o.label);
    expect(labels).toContain('UPPER');
  });

  it('emits an apply for function suggestions', () => {
    const src = buildCompletionSource(SCHEMA, NODE_CTX);
    const result = src(mkContext('SUM', 3)) as CompletionResult;
    const sum = result.options.find(o => o.label === 'SUM');
    expect(sum).toBeDefined();
    expect(typeof sum!.apply).toBe('function');
  });

  it('column suggestions have no custom apply (CM uses the default)', () => {
    const src = buildCompletionSource({ price: 'number' }, NODE_CTX);
    const result = src(mkContext('pr', 2)) as CompletionResult;
    const price = result.options.find(o => o.label === 'price');
    expect(price).toBeDefined();
    expect(price!.apply).toBeUndefined();
  });

  it('returns null when no candidates match', () => {
    const src = buildCompletionSource(SCHEMA, NODE_CTX);
    const result = src(mkContext('zzzzz', 5));
    expect(result).toBeNull();
  });

  it('treats `@` as part of the partial token (system-var typing)', () => {
    const src = buildCompletionSource(SCHEMA, NODE_CTX);
    // Even though Phase 1 doesn't add system vars yet, the lexer-level
    // boundary must include `@` so future phases work without rewiring.
    const result = src(mkContext('@', 1, /*explicit*/ true));
    // No `@is_leaf` in Phase 1 → no @ matches → null.
    expect(result).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// isInsideStringLiteral — pure helper, exposed via __test__
// ---------------------------------------------------------------------------

describe('isInsideStringLiteral', () => {
  const isInside = __test__.isInsideStringLiteral;

  it('false at start of input', () => {
    expect(isInside('')).toBe(false);
  });
  it('false outside any quote', () => {
    expect(isInside('owner = ')).toBe(false);
  });
  it('true inside an open quote', () => {
    expect(isInside("owner = 'plat")).toBe(true);
  });
  it('false after a closed quote', () => {
    expect(isInside("owner = 'platform'")).toBe(false);
  });
  it("'' inside a string is an escape, not a close-then-open", () => {
    // After consuming `'don''`, we are still inside the literal.
    expect(isInside("name = 'don''")).toBe(true);
  });
  it("'' inside followed by a real close becomes outside", () => {
    expect(isInside("name = 'don''t' ")).toBe(false);
  });
});
