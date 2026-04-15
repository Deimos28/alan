import { describe, it, expect } from 'vitest';
import { inferSchema } from './inferSchema.js';
import type { InMemoryDataSource, RawRow } from '../projection.js';
import { RAW_ROW_ID_COL } from '../projection.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function ds(allColumns: string[], rows: Record<string, string>[], connectedCol = '__edge__'): InMemoryDataSource {
  const rawRows: RawRow[] = rows.map((r, i) => ({ ...r, [RAW_ROW_ID_COL]: String(i) }));
  return { kind: 'inmemory', allColumns, rows: rawRows, connectedCol, separator: ';' };
}

function col(values: string[], connectedCol = '__edge__', colName = 'v'): InMemoryDataSource {
  return ds([colName], values.map(v => ({ [colName]: v })), connectedCol);
}

// ---------------------------------------------------------------------------
// string inference (default)
// ---------------------------------------------------------------------------

describe('inferSchema — string', () => {
  it('infers string for a mixed bag', () => {
    const schema = inferSchema(col(['hello', 'world', '42']));
    expect(schema['v'].type).toBe('string');
    expect(schema['v'].anomalies).toEqual([]);
  });

  it('infers string for an empty column', () => {
    const schema = inferSchema(col([]));
    expect(schema['v'].type).toBe('string');
  });

  it('infers string when all cells are empty', () => {
    const schema = inferSchema(col(['', '', '']));
    expect(schema['v'].type).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// number inference
// ---------------------------------------------------------------------------

describe('inferSchema — number', () => {
  it('infers number when all values are numeric', () => {
    const schema = inferSchema(col(['1', '2', '3.14', '-7']));
    expect(schema['v'].type).toBe('number');
    expect(schema['v'].anomalies).toEqual([]);
  });

  it('infers number when >= 95% are numeric (threshold)', () => {
    // 19/20 = 95% exactly
    const values = Array.from({ length: 19 }, (_, i) => String(i)).concat(['N/A']);
    const schema = inferSchema(col(values));
    expect(schema['v'].type).toBe('number');
    expect(schema['v'].anomalies).toEqual(['N/A']);
  });

  it('falls back to string when < 95% are numeric', () => {
    // 18/20 = 90%
    const values = Array.from({ length: 18 }, (_, i) => String(i)).concat(['N/A', 'pending']);
    const schema = inferSchema(col(values));
    expect(schema['v'].type).toBe('string');
  });

  it('treats empty cells as non-values (not counted in denominator)', () => {
    // 3 numbers, 1 empty — denominator is 3, 100% numeric
    const schema = inferSchema(col(['1', '2', '3', '']));
    expect(schema['v'].type).toBe('number');
  });

  it('rejects NaN and Infinity strings', () => {
    const schema = inferSchema(col(['NaN', 'Infinity', '-Infinity']));
    expect(schema['v'].type).toBe('string');
  });
});

// ---------------------------------------------------------------------------
// boolean inference
// ---------------------------------------------------------------------------

describe('inferSchema — boolean', () => {
  it('infers boolean for true/false values', () => {
    const schema = inferSchema(col(['true', 'false', 'TRUE', 'False']));
    expect(schema['v'].type).toBe('boolean');
    expect(schema['v'].anomalies).toEqual([]);
  });

  it('booleans take priority over string after number fails', () => {
    // 19/20 = 95% — just at threshold; the one non-boolean ('maybe') prevents number inference
    const values: string[] = [];
    for (let i = 0; i < 19; i++) values.push(i % 2 === 0 ? 'true' : 'false');
    values.push('maybe');
    const schema = inferSchema(col(values));
    expect(schema['v'].type).toBe('boolean');
    expect(schema['v'].anomalies).toEqual(['maybe']);
  });
});

// ---------------------------------------------------------------------------
// date inference
// ---------------------------------------------------------------------------

describe('inferSchema — date', () => {
  it('infers date for YYYY-MM-DD values', () => {
    const schema = inferSchema(col(['2024-01-15', '2025-12-31', '2020-06-01']));
    expect(schema['v'].type).toBe('date');
  });

  it('does not infer date for YYYY-MM-DDTHH:MM values (those become datetime)', () => {
    const schema = inferSchema(col(['2024-01-15T09:30', '2025-12-31T00:00']));
    expect(schema['v'].type).toBe('datetime');
  });

  it('rejects invalid calendar dates like 2024-02-30', () => {
    // All invalid — should fall back to string
    const schema = inferSchema(col(['2024-02-30', '2024-13-01']));
    expect(schema['v'].type).toBe('string');
  });

  it('collects anomalies for mostly-date columns', () => {
    const values = Array.from({ length: 19 }, (_, i) => `2024-01-${String(i + 1).padStart(2, '0')}`).concat(['N/A']);
    const schema = inferSchema(col(values));
    expect(schema['v'].type).toBe('date');
    expect(schema['v'].anomalies).toEqual(['N/A']);
  });
});

// ---------------------------------------------------------------------------
// datetime inference
// ---------------------------------------------------------------------------

describe('inferSchema — datetime', () => {
  it('infers datetime for ISO 8601 datetime strings', () => {
    const schema = inferSchema(col(['2024-01-15T09:32:00', '2025-06-01T00:00:00Z']));
    expect(schema['v'].type).toBe('datetime');
  });

  it('infers datetime for partial ISO (YYYY-MM-DDTHH:MM)', () => {
    const schema = inferSchema(col(['2024-01-15T09:32', '2025-06-01T00:00']));
    expect(schema['v'].type).toBe('datetime');
  });
});

// ---------------------------------------------------------------------------
// string[] (edge column)
// ---------------------------------------------------------------------------

describe('inferSchema — string[]', () => {
  it('marks the connected column as string[] regardless of content', () => {
    const data = ds(['tags'], [{ tags: 'Alice;Bob' }, { tags: '42' }], 'tags');
    const schema = inferSchema(data);
    expect(schema['tags'].type).toBe('string[]');
    expect(schema['tags'].anomalies).toEqual([]);
  });

  it('connectedCol not in allColumns is still included', () => {
    const data = ds(['name'], [{ name: 'Alice' }], 'edges');
    const schema = inferSchema(data);
    expect(schema['edges'].type).toBe('string[]');
  });
});

// ---------------------------------------------------------------------------
// Multi-column sources
// ---------------------------------------------------------------------------

describe('inferSchema — multiple columns', () => {
  it('infers each column independently', () => {
    const data = ds(
      ['name', 'calls', 'active', 'date'],
      [
        { name: 'Alice', calls: '10', active: 'true',  date: '2024-01-01' },
        { name: 'Bob',   calls: '5',  active: 'false', date: '2024-06-15' },
      ],
    );
    const schema = inferSchema(data);
    expect(schema['name'].type).toBe('string');
    expect(schema['calls'].type).toBe('number');
    expect(schema['active'].type).toBe('boolean');
    expect(schema['date'].type).toBe('date');
  });
});
