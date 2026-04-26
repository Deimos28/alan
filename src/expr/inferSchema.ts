// ---------------------------------------------------------------------------
// Column-type inferencer for InMemoryDataSource.
//
// Scans each column's values and applies the 95% threshold rule documented
// in DEVELOPPER.md §10 (Type system → Column type inference). Rules are
// tested in this order:
//   number → boolean → date → datetime → string
// The connected column is always inferred as string[].
// ---------------------------------------------------------------------------

import type { InMemoryDataSource } from '../projection.js';
import type { ExprType, InferredColumn, InferredSchema } from './types.js';

const THRESHOLD = 0.95;

// ISO 8601 date: exactly YYYY-MM-DD (4-2-2 digits).
const DATE_RE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;

// ISO 8601 datetime: requires the T separator and at least HH:MM.
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function looksLikeDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  // Validate the calendar date (e.g. reject 2024-02-30).
  const d = new Date(s + 'T00:00:00');
  return !isNaN(d.getTime());
}

function looksLikeDatetime(s: string): boolean {
  if (!DATETIME_RE.test(s)) return false;
  const d = new Date(s);
  return !isNaN(d.getTime());
}

function looksLikeNumber(s: string): boolean {
  if (s.trim() === '') return false;
  const n = Number(s);
  return !isNaN(n) && isFinite(n);
}

function looksLikeBoolean(s: string): boolean {
  const l = s.toLowerCase();
  return l === 'true' || l === 'false';
}

// Order matches §3.1: number → boolean → date → datetime.
const RULES: Array<{ type: ExprType; test: (s: string) => boolean }> = [
  { type: 'number',   test: looksLikeNumber   },
  { type: 'boolean',  test: looksLikeBoolean  },
  { type: 'date',     test: looksLikeDate     },
  { type: 'datetime', test: looksLikeDatetime },
];

function inferColumn(values: string[], isEdge: boolean): InferredColumn {
  if (isEdge) return { type: 'string[]', anomalies: [] };

  const nonEmpty = values.filter(v => v !== '');
  if (nonEmpty.length === 0) return { type: 'string', anomalies: [] };

  for (const { type, test } of RULES) {
    const matches = nonEmpty.filter(test);
    if (matches.length / nonEmpty.length >= THRESHOLD) {
      return { type, anomalies: nonEmpty.filter(v => !test(v)) };
    }
  }

  return { type: 'string', anomalies: [] };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function inferSchema(data: InMemoryDataSource): InferredSchema {
  const schema: InferredSchema = {};
  for (const col of data.allColumns) {
    const values = data.rows.map(row => row[col] ?? '');
    schema[col] = inferColumn(values, col === data.connectedCol);
  }
  // connectedCol may not appear in allColumns — ensure it is always present.
  if (!(data.connectedCol in schema)) {
    schema[data.connectedCol] = { type: 'string[]', anomalies: [] };
  }
  return schema;
}
