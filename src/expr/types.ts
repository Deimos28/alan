// ---------------------------------------------------------------------------
// Type system for the ALAN expression language.
// ---------------------------------------------------------------------------

import type { Span } from './ast.js';

// ---------------------------------------------------------------------------
// ExprType — the static type of an expression.
//
// 'null'    — the NULL literal; compatible with any other type.
// 'unknown' — an upstream column has a type error; prevents cascade errors.
// ---------------------------------------------------------------------------

export type ExprType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'string[]'
  | 'null'
  | 'unknown';

// ---------------------------------------------------------------------------
// Schema — maps column names to their effective type.
// Used by the type-checker to resolve column references.
// ---------------------------------------------------------------------------

export type Schema = Record<string, ExprType>;

// ---------------------------------------------------------------------------
// InferredSchema — richer version returned by inferSchema().
// 'anomalies' holds non-empty cell values that didn't match the inferred type
// (these are coerced to null at evaluation time).
// ---------------------------------------------------------------------------

export interface InferredColumn {
  type: ExprType;
  anomalies: string[];
}

export type InferredSchema = Record<string, InferredColumn>;

// Convenience: strip the anomaly info to produce a plain Schema.
export function toSchema(inferred: InferredSchema): Schema {
  const out: Schema = {};
  for (const [name, col] of Object.entries(inferred)) {
    out[name] = col.type;
  }
  return out;
}

// ---------------------------------------------------------------------------
// TypeCheckError — a single error emitted by the type-checker.
// 'suggestion' is an optional one-liner the UI can show alongside the error.
// ---------------------------------------------------------------------------

export interface TypeCheckError {
  message: string;
  span: Span;
  suggestion?: string;
}

// ---------------------------------------------------------------------------
// TypeCheckResult — what typecheck() returns.
// 'type' is always populated ('unknown' when a fatal error prevents inference).
// 'errors' is empty on success.
// ---------------------------------------------------------------------------

export interface TypeCheckResult {
  type: ExprType;
  errors: TypeCheckError[];
}
