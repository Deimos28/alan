import { describe, it, expect } from 'vitest';
import { evaluateDerivedColumns } from './evalDerivedColumns';
import type { DerivedColumnDef } from './evalDerivedColumns';
import type { InMemoryDataSource } from '../projection';
import { withRowIds } from '../projection';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeRaw(rows: Record<string, string>[], extra?: Partial<InMemoryDataSource>): InMemoryDataSource {
  return {
    kind: 'inmemory',
    rows: withRowIds(rows),
    allColumns: Object.keys(rows[0] ?? {}).filter(k => k !== '__rowId'),
    connectedCol: 'connected',
    separator: ';',
    ...extra,
  };
}

function def(name: string, expression: string, id = name): DerivedColumnDef {
  return { id, name, expression };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('evaluateDerivedColumns', () => {
  it('returns rawData unchanged when no defs provided', () => {
    const raw = makeRaw([{ price: '10', qty: '3' }]);
    const result = evaluateDerivedColumns(raw, { price: 'number', qty: 'number' }, []);
    expect(result.augmentedData).toBe(raw);
    expect(result.errors.size).toBe(0);
  });

  it('computes a simple arithmetic derived column', () => {
    const raw = makeRaw([
      { price: '10', qty: '3' },
      { price: '5',  qty: '4' },
    ]);
    const schema = { price: 'number' as const, qty: 'number' as const };
    const { augmentedData, errors } = evaluateDerivedColumns(raw, schema, [
      def('total', 'price * qty'),
    ]);
    expect(errors.size).toBe(0);
    expect(augmentedData.allColumns).toContain('total');
    const totals = augmentedData.rows.map(r => r['total']);
    expect(totals).toEqual(['30', '20']);
  });

  it('computes a string derived column', () => {
    const raw = makeRaw([{ first: 'alice', last: 'smith' }]);
    const schema = { first: 'string' as const, last: 'string' as const };
    const { augmentedData, errors } = evaluateDerivedColumns(raw, schema, [
      def('full', 'UPPER(first) || \' \' || UPPER(last)'),
    ]);
    expect(errors.size).toBe(0);
    expect(augmentedData.rows[0]['full']).toBe('ALICE SMITH');
  });

  it('chains derived columns (later depends on earlier)', () => {
    const raw = makeRaw([{ x: '5' }]);
    const schema = { x: 'number' as const };
    const { augmentedData, errors } = evaluateDerivedColumns(raw, schema, [
      def('a', 'x + 1'),
      def('b', 'a * 2'),
    ]);
    expect(errors.size).toBe(0);
    expect(augmentedData.rows[0]['a']).toBe('6');
    expect(augmentedData.rows[0]['b']).toBe('12');
  });

  it('resolves forward references (b listed before a, b depends on a)', () => {
    const raw = makeRaw([{ x: '3' }]);
    const schema = { x: 'number' as const };
    const { augmentedData, errors } = evaluateDerivedColumns(raw, schema, [
      def('b', 'a + 10'),  // b references a, but a is listed after
      def('a', 'x * 2'),
    ]);
    expect(errors.size).toBe(0);
    expect(augmentedData.rows[0]['a']).toBe('6');
    expect(augmentedData.rows[0]['b']).toBe('16');
  });

  it('reports a parse error and leaves the column empty', () => {
    const raw = makeRaw([{ x: '1' }]);
    const schema = { x: 'number' as const };
    const { augmentedData, errors } = evaluateDerivedColumns(raw, schema, [
      def('bad', '1 + + 2'),
    ]);
    expect(errors.has('bad')).toBe(true);
    expect(augmentedData.rows[0]['bad']).toBe('');
  });

  it('reports an empty-expression error', () => {
    const raw = makeRaw([{ x: '1' }]);
    const { errors } = evaluateDerivedColumns(raw, { x: 'string' as const }, [
      def('empty', '   '),
    ]);
    expect(errors.has('empty')).toBe(true);
  });

  it('reports a type error (string + number)', () => {
    const raw = makeRaw([{ name: 'alice', score: '10' }]);
    const schema = { name: 'string' as const, score: 'number' as const };
    const { errors } = evaluateDerivedColumns(raw, schema, [
      def('bad', 'name + score'),
    ]);
    expect(errors.has('bad')).toBe(true);
  });

  it('reports an unknown column reference', () => {
    const raw = makeRaw([{ x: '1' }]);
    const { errors } = evaluateDerivedColumns(raw, { x: 'number' as const }, [
      def('c', 'ghost * 2'),
    ]);
    expect(errors.has('c')).toBe(true);
    expect(errors.get('c')).toContain('ghost');
  });

  it('reports a cycle error and leaves cycled columns empty', () => {
    const raw = makeRaw([{ x: '1' }]);
    const schema = { x: 'number' as const };
    const { errors } = evaluateDerivedColumns(raw, schema, [
      def('a', 'b + 1'),
      def('b', 'a + 1'),
    ]);
    // At least one of the cycle members must carry an error.
    expect(errors.has('a') || errors.has('b')).toBe(true);
  });

  it('does not block a valid column when another column has an error', () => {
    const raw = makeRaw([{ x: '4' }]);
    const schema = { x: 'number' as const };
    const { augmentedData, errors } = evaluateDerivedColumns(raw, schema, [
      def('bad', '1 + + 2'),
      def('good', 'x * 10'),
    ]);
    expect(errors.has('bad')).toBe(true);
    expect(errors.has('good')).toBe(false);
    expect(augmentedData.rows[0]['good']).toBe('40');
  });

  it('formats datetime values as ISO datetime string', () => {
    const raw = makeRaw([{ ts: '2024-06-01T14:30:00' }]);
    const schema = { ts: 'datetime' as const };
    const { augmentedData, errors } = evaluateDerivedColumns(raw, schema, [
      def('ts_copy', 'ts'),  // pass-through — evaluate returns RtDatetime
    ]);
    expect(errors.size).toBe(0);
    expect(augmentedData.rows[0]['ts_copy']).toBe('2024-06-01T14:30:00');
  });

  it('formats date values as YYYY-MM-DD', () => {
    const raw = makeRaw([{ d: '2024-03-15' }]);
    const schema = { d: 'date' as const };
    const { augmentedData, errors } = evaluateDerivedColumns(raw, schema, [
      def('next', 'DATE_ADD(d, 1)'),
    ]);
    expect(errors.size).toBe(0);
    expect(augmentedData.rows[0]['next']).toBe('2024-03-16');
  });

  it('formats boolean values as "true"/"false"', () => {
    const raw = makeRaw([{ score: '90' }, { score: '50' }]);
    const schema = { score: 'number' as const };
    const { augmentedData, errors } = evaluateDerivedColumns(raw, schema, [
      def('pass', 'score >= 60'),
    ]);
    expect(errors.size).toBe(0);
    expect(augmentedData.rows.map(r => r['pass'])).toEqual(['true', 'false']);
  });

  it('augmentedData.allColumns lists source columns then derived columns', () => {
    const raw = makeRaw([{ a: '1', b: '2' }]);
    const { augmentedData } = evaluateDerivedColumns(
      raw,
      { a: 'number' as const, b: 'number' as const },
      [def('c', 'a + b'), def('d', 'c * 2')],
    );
    expect(augmentedData.allColumns).toEqual(['a', 'b', 'c', 'd']);
  });
});
