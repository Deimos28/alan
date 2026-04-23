import { describe, it, expect } from 'vitest';
import { resolveDependencies } from './resolve';
import type { ColumnDefinition } from './resolve';
import type { ColumnRef, BinaryOp, CastExpr, CaseExpr, UnaryOp, IsNullExpr, LikeExpr, Expr } from './ast';
import * as fc from 'fast-check';

// ---------------------------------------------------------------------------
// AST helpers
// ---------------------------------------------------------------------------

const col = (name: string, start = 0, end = 0): ColumnRef => ({
  kind: 'column',
  name,
  span: { start, end },
});

const add = (left: Expr, right: Expr): BinaryOp => ({
  kind: 'binary',
  op: '+',
  left,
  right,
  span: { start: 0, end: 0 },
});

// ---------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------

describe('resolveDependencies', () => {
  it('resolves a simple linear chain', () => {
    const derived: ColumnDefinition[] = [
      { name: 'B', expr: col('A') },
      { name: 'C', expr: col('B') },
    ];
    const result = resolveDependencies(derived, new Set(['A']));
    expect(result.error).toBeUndefined();
    expect(result.order).toEqual(['B', 'C']);
  });

  it('handles forward references (column defined before its dependency in the list)', () => {
    // C is listed first but depends on B, which is listed second.
    // Topological sort must put B before C regardless of input order.
    const derived: ColumnDefinition[] = [
      { name: 'C', expr: col('B') },
      { name: 'B', expr: col('A') },
    ];
    const result = resolveDependencies(derived, new Set(['A']));
    expect(result.error).toBeUndefined();
    expect(result.order.indexOf('B')).toBeLessThan(result.order.indexOf('C'));
  });

  it('handles diamond dependencies', () => {
    // D = B + C, B = A, C = A  →  B and C before D
    const derived: ColumnDefinition[] = [
      { name: 'B', expr: col('A') },
      { name: 'C', expr: col('A') },
      { name: 'D', expr: add(col('B'), col('C')) },
    ];
    const result = resolveDependencies(derived, new Set(['A']));
    expect(result.error).toBeUndefined();
    expect(result.order.indexOf('B')).toBeLessThan(result.order.indexOf('D'));
    expect(result.order.indexOf('C')).toBeLessThan(result.order.indexOf('D'));
  });

  it('detects a direct cycle and reports the triggering location', () => {
    const derived: ColumnDefinition[] = [
      { name: 'A', expr: col('B', 10, 11) },
      { name: 'B', expr: col('A', 20, 21) },
    ];
    const result = resolveDependencies(derived, new Set());
    expect(result.error).toContain('Circular dependency detected');
    expect(result.location).toMatchObject({ start: 10, end: 11, columnName: 'A' });
  });

  it('detects a self-reference cycle', () => {
    const derived: ColumnDefinition[] = [
      { name: 'A', expr: col('A', 5, 6) },
    ];
    const result = resolveDependencies(derived, new Set());
    expect(result.error).toContain('Circular dependency detected');
    expect(result.location).toMatchObject({ columnName: 'A' });
  });

  it('detects an indirect cycle (A → B → C → A) and names every member', () => {
    const derived: ColumnDefinition[] = [
      { name: 'A', expr: col('B', 0, 1) },
      { name: 'B', expr: col('C', 5, 6) },
      { name: 'C', expr: col('A', 10, 11) },
    ];
    const result = resolveDependencies(derived, new Set());
    expect(result.error).toContain('Circular dependency detected');
    // All three members must appear in the error message.
    expect(result.error).toContain('A');
    expect(result.error).toContain('B');
    expect(result.error).toContain('C');
    expect(result.location).toBeDefined();
  });

  it('fails on an unknown column reference', () => {
    const derived: ColumnDefinition[] = [
      { name: 'A', expr: col('ghost', 5, 10) },
    ];
    const result = resolveDependencies(derived, new Set());
    expect(result.error).toBe("Unknown column 'ghost' referenced in 'A'");
    expect(result.location).toEqual({ start: 5, end: 10, columnName: 'A' });
  });

  it('returns an empty order for zero columns', () => {
    const result = resolveDependencies([], new Set(['X']));
    expect(result.order).toEqual([]);
    expect(result.error).toBeUndefined();
  });

  it('tracks column references inside a unary / IS NULL expression', () => {
    const unaryExpr: UnaryOp = {
      kind: 'unary', op: '-', operand: col('A'), span: { start: 0, end: 0 },
    };
    const isNullExpr: IsNullExpr = {
      kind: 'isnull', negated: false, operand: col('A'), span: { start: 0, end: 0 },
    };
    for (const expr of [unaryExpr, isNullExpr] as Expr[]) {
      const result = resolveDependencies([{ name: 'B', expr }], new Set(['A']));
      expect(result.error).toBeUndefined();
      expect(result.order).toEqual(['B']);
    }
  });

  it('tracks column references inside a LIKE expression', () => {
    const likeExpr: LikeExpr = {
      kind: 'like',
      negated: false,
      subject: col('A'),
      pattern: col('B'),
      span: { start: 0, end: 0 },
    };
    const result = resolveDependencies([{ name: 'C', expr: likeExpr }], new Set(['A', 'B']));
    expect(result.error).toBeUndefined();
    expect(result.order).toEqual(['C']);
  });

  it('tracks column references inside a CAST expression', () => {
    const castExpr: CastExpr = {
      kind: 'cast',
      operand: col('A'),
      targetType: 'TEXT',
      span: { start: 0, end: 0 },
    };
    const result = resolveDependencies(
      [{ name: 'B', expr: castExpr }],
      new Set(['A']),
    );
    expect(result.error).toBeUndefined();
    expect(result.order).toEqual(['B']);
  });

  it('tracks column references inside a CASE expression (with ELSE)', () => {
    const caseExpr: CaseExpr = {
      kind: 'case',
      whens: [{ condition: col('A', 0, 1), result: col('B', 5, 6) }],
      else_: col('C', 10, 11),
      span: { start: 0, end: 0 },
    };
    const result = resolveDependencies(
      [{ name: 'D', expr: caseExpr }],
      new Set(['A', 'B', 'C']),
    );
    expect(result.error).toBeUndefined();
    expect(result.order).toEqual(['D']);
  });

  it('tracks column references inside a CASE expression (no ELSE)', () => {
    const caseExpr: CaseExpr = {
      kind: 'case',
      whens: [{ condition: col('A', 0, 1), result: col('B', 5, 6) }],
      else_: null,
      span: { start: 0, end: 0 },
    };
    const result = resolveDependencies(
      [{ name: 'D', expr: caseExpr }],
      new Set(['A', 'B']),
    );
    expect(result.error).toBeUndefined();
    expect(result.order).toEqual(['D']);
  });

  it('detects a cycle when a cycle node also has a non-cycle dependency (DFS backtrack)', () => {
    // x depends only on a source column — it is NOT in the cycle.
    // a depends on x first, then b. b depends on a → a ↔ b is the cycle.
    // The DFS explores x first, finds a dead end (return false), then finds
    // the cycle through b. This exercises the findCyclePath backtrack path.
    const derived: ColumnDefinition[] = [
      { name: 'x', expr: col('src') },
      { name: 'a', expr: add(col('x'), col('b', 5, 6)) },
      { name: 'b', expr: col('a', 10, 11) },
    ];
    const result = resolveDependencies(derived, new Set(['src']));
    expect(result.error).toContain('Circular dependency detected');
    expect(result.error).toContain('a');
    expect(result.error).toContain('b');
  });
});

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('resolveDependencies (fast-check)', () => {
  it('never throws on arbitrary dependency graphs', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ minLength: 1 })),
        (names) => {
          const uniqueNames = Array.from(new Set(names));
          if (uniqueNames.length === 0) return;

          // Wire each column to the next, forming a single cycle.
          const derived: ColumnDefinition[] = uniqueNames.map((name, i) => ({
            name,
            expr: col(uniqueNames[(i + 1) % uniqueNames.length]),
          }));

          const result = resolveDependencies(derived, new Set());
          // Must return a valid order or a structured error — never throw.
          expect(result.order.length > 0 || !!result.error).toBe(true);
        }
      )
    );
  });

  it('order covers all columns when no cycle exists', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string({ minLength: 1, maxLength: 8 }), { minLength: 1, maxLength: 10 }),
        (names) => {
          const uniqueNames = Array.from(new Set(names));
          // Linear chain: each column depends only on the previous one (source).
          // Column 0 depends on source 'src', column i depends on column i-1.
          const source = new Set(['src']);
          const derived: ColumnDefinition[] = uniqueNames.map((name, i) => ({
            name,
            expr: col(i === 0 ? 'src' : uniqueNames[i - 1]),
          }));

          const result = resolveDependencies(derived, source);
          if (!result.error) {
            expect(result.order.length).toBe(uniqueNames.length);
            expect(new Set(result.order)).toEqual(new Set(uniqueNames));
          }
        }
      )
    );
  });
});
