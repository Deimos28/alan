// ---------------------------------------------------------------------------
// Derived-column evaluation pipeline.
//
// Steps:
//   1. Parse every expression.
//   2. Topological-sort via resolveDependencies (cycle / unknown-ref detection).
//   3. Type-check in evaluation order, extending the schema incrementally.
//   4. Evaluate each row: compute derived values, add them as extra columns.
//
// Errors (parse, type, cycle) are collected per-column name and returned in
// `errors`. Columns with errors produce empty-string cells; the rest are
// evaluated normally so a bad column does not block unrelated columns.
// ---------------------------------------------------------------------------

import type { Expr } from './ast.js';
import type { Schema } from './types.js';
import type { ColumnDefinition } from './resolve.js';
import type { RuntimeValue } from './eval.js';
import type { InMemoryDataSource, RawRow } from '../projection.js';
import { parse, ParseError } from './parser.js';
import { typecheck } from './typecheck.js';
import { resolveDependencies } from './resolve.js';
import { evaluate, coerceRow, makeClock, isRtDate, isRtDatetime } from './eval.js';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface DerivedColumnDef {
  /** Stable React key — never changes after creation. */
  id: string;
  /** Column name as it appears in the table. */
  name: string;
  /** Raw expression text entered by the user. */
  expression: string;
}

export interface EvalDerivedResult {
  /** rawData extended with one extra column per derived def (empty on error). */
  augmentedData: InMemoryDataSource;
  /** Per-column errors (parse / type / cycle / unknown-ref). Empty = all OK. */
  errors: Map<string, string>;
  /** Base schema extended with the types of successfully parsed derived cols. */
  effectiveSchema: Schema;
}

// ---------------------------------------------------------------------------
// RuntimeValue → display string
// ---------------------------------------------------------------------------

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function rtValueToString(v: RuntimeValue, separator = ';'): string {
  if (v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return Object.is(v, -0) ? '0' : String(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (Array.isArray(v)) return v.join(separator);
  if (isRtDate(v)) {
    const d = new Date(v.ms);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  if (isRtDatetime(v)) {
    const d = new Date(v.ms);
    return (
      `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` +
      `T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
    );
  }
  return String(v);
}

// ---------------------------------------------------------------------------
// Main function
// ---------------------------------------------------------------------------

export function evaluateDerivedColumns(
  rawData: InMemoryDataSource,
  baseSchema: Schema,
  defs: DerivedColumnDef[],
): EvalDerivedResult {
  const errors = new Map<string, string>();

  if (defs.length === 0) {
    return { augmentedData: rawData, errors, effectiveSchema: { ...baseSchema } };
  }

  // -----------------------------------------------------------------------
  // Step 1 — Parse
  // -----------------------------------------------------------------------
  const parsedExprs = new Map<string, Expr>();

  for (const def of defs) {
    if (!def.expression.trim()) {
      errors.set(def.name, 'Expression is empty');
      continue;
    }
    try {
      parsedExprs.set(def.name, parse(def.expression));
    } catch (e) {
      errors.set(def.name, e instanceof ParseError ? e.message : String(e));
    }
  }

  // -----------------------------------------------------------------------
  // Step 2 — Resolve evaluation order
  // -----------------------------------------------------------------------
  const columnDefs: ColumnDefinition[] = defs
    .filter(d => parsedExprs.has(d.name))
    .map(d => ({ name: d.name, expr: parsedExprs.get(d.name)! }));

  // Source names = every column already in the base schema + rawData columns.
  const sourceNames = new Set([
    ...Object.keys(baseSchema),
    ...rawData.allColumns,
    rawData.connectedCol,
  ]);

  let evalOrder: string[] = [];

  if (columnDefs.length > 0) {
    const resolved = resolveDependencies(columnDefs, sourceNames);
    if (resolved.error) {
      // Attribute the error to the column that triggered it (if known), or all.
      const target = resolved.location?.columnName;
      if (target) {
        errors.set(target, resolved.error);
      } else {
        for (const cd of columnDefs) errors.set(cd.name, resolved.error);
      }
      // Fall back to declaration order for columns not directly implicated.
      evalOrder = defs
        .map(d => d.name)
        .filter(n => parsedExprs.has(n) && !errors.has(n));
    } else {
      evalOrder = resolved.order;
    }
  }

  // -----------------------------------------------------------------------
  // Step 3 — Typecheck in evaluation order, extending the schema
  // -----------------------------------------------------------------------
  const effectiveSchema: Schema = { ...baseSchema };

  for (const name of evalOrder) {
    if (errors.has(name)) continue;
    const expr = parsedExprs.get(name)!;
    const result = typecheck(expr, effectiveSchema);
    if (result.errors.length > 0) {
      const first = result.errors[0];
      errors.set(
        name,
        first.suggestion ? `${first.message} · ${first.suggestion}` : first.message,
      );
    } else {
      effectiveSchema[name] = result.type;
    }
  }

  // -----------------------------------------------------------------------
  // Step 4 — Evaluate per row in topological order
  // -----------------------------------------------------------------------
  const clock = makeClock();
  const evalSet = new Set(evalOrder);

  const augmentedRows: RawRow[] = rawData.rows.map(row => {
    const env = coerceRow(row, baseSchema, rawData.separator);
    const augRow: Record<string, string> = { ...(row as Record<string, string>) };

    // Evaluate valid columns in dependency order so each result is available
    // in `env` when subsequent derived columns reference it.
    for (const name of evalOrder) {
      const expr = parsedExprs.get(name)!;
      try {
        const val = evaluate(expr, env, clock);
        env[name] = val;
        augRow[name] = rtValueToString(val, rawData.separator);
      } catch {
        augRow[name] = '';
      }
    }

    // Columns with errors produce empty cells.
    for (const def of defs) {
      if (!evalSet.has(def.name)) augRow[def.name] = '';
    }

    return augRow as RawRow;
  });

  return {
    augmentedData: {
      ...rawData,
      rows: augmentedRows,
      allColumns: [...rawData.allColumns, ...defs.map(d => d.name)],
    },
    errors,
    effectiveSchema,
  };
}
