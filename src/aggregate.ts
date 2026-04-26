// ---------------------------------------------------------------------------
// Aggregation engine — Phase 2.
//
// Implements bottom-up rollup over the canonical graph:
//   SUM, COUNT, AVG, MIN, MAX, MEDIAN per column per node
//   @is_leaf, @child_count, @descendant_count, @depth per node
//
// Usage pattern:
//   const { rollup, sysVars } = computeRollup(graph, rows, schema, separator);
//   const context = buildNodeContext(node, rows, schema, separator, rollup, sysVars);
//   // context is ready for evaluateRuleSet()
//
// Key design decisions:
//   - Leaf nodes (sourceRowId !== null) take their own row's values.
//   - Intermediate nodes (no row) roll up from children.
//   - All leaf numeric values are collected per subtree for exact MEDIAN.
//   - A console warning is emitted when a MEDIAN subtree exceeds 10 000 leaves
//     (the trigger for switching to t-digest in Phase 6 per spec section 9).
//   - COUNT counts non-null values of any type; SUM/AVG/MIN/MAX/MEDIAN are
//     numeric-only (non-numeric values are ignored, returning null if no
//     numeric values exist in the subtree).
// ---------------------------------------------------------------------------

import type { Graph, BudaNode } from "./graph";
import { RAW_ROW_ID_COL } from "./projection";
import type { RawRow } from "./projection";
import { coerceValue } from "./expr/eval";
import type { RuntimeValue } from "./expr/eval";
import type { Schema } from "./expr/types";
import type { EvaluationContext } from "./styling";

// ---------------------------------------------------------------------------
// Internal accumulator — one per (node, column) during rollup.
// ---------------------------------------------------------------------------

interface ColAccum {
  /** Non-null values of any type — used for COUNT. */
  anyCount: number;
  /** Numeric values in the subtree — source for SUM/AVG/MIN/MAX/MEDIAN. */
  numericValues: number[];
}

function emptyAccum(): ColAccum {
  return { anyCount: 0, numericValues: [] };
}

function mergeAccum(a: ColAccum, b: ColAccum): ColAccum {
  return {
    anyCount: a.anyCount + b.anyCount,
    numericValues: [...a.numericValues, ...b.numericValues],
  };
}

// ---------------------------------------------------------------------------
// Finalized per-column aggregates (what the context exposes).
// ---------------------------------------------------------------------------

export interface ColumnAggs {
  sum:    number | null;
  count:  number;
  avg:    number | null;
  min:    number | null;
  max:    number | null;
  median: number | null;
}

function finalise(accum: ColAccum): ColumnAggs {
  const { anyCount, numericValues } = accum;
  if (numericValues.length === 0) {
    return { sum: null, count: anyCount, avg: null, min: null, max: null, median: null };
  }

  if (numericValues.length > 10_000) {
    // Per spec §9 (Phase 2 MEDIAN decision): warn at this threshold.
    // eslint-disable-next-line no-console
    console.warn(
      `MEDIAN on large subtree (${numericValues.length} nodes) — consider switching to t-digest in Phase 6.`,
    );
  }

  const sum  = numericValues.reduce((s, v) => s + v, 0);
  const min  = Math.min(...numericValues);
  const max  = Math.max(...numericValues);
  const avg  = sum / numericValues.length;

  const sorted = [...numericValues].sort((a, b) => a - b);
  const mid    = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;

  return { sum, count: anyCount, avg, min, max, median };
}

// ---------------------------------------------------------------------------
// System variables per node.
// ---------------------------------------------------------------------------

export interface NodeSystemVars {
  "@is_leaf":          boolean;
  "@child_count":      number;
  "@descendant_count": number;
  "@depth":            number;
  /** The node's display label. Mostly used by the search box's
   *  expression mode (`LOWER(@label) LIKE '%alice%'`) but available to
   *  any predicate. Distinct from the projection column at the node's
   *  depth — those columns can be missing on annotation graphs whereas
   *  every node has a label. */
  "@label":            string;
}

/**
 * Schema fragment describing the types of the built-in system variables.
 * Merge into the user-facing data schema before passing to typecheck(), so
 * predicates like `@is_leaf AND @depth > 0` validate without "Unknown column".
 */
export const SYSTEM_VARS_SCHEMA: Record<string, "boolean" | "number" | "string"> = {
  "@is_leaf":          "boolean",
  "@child_count":      "number",
  "@descendant_count": "number",
  "@depth":            "number",
  "@label":            "string",
};

/**
 * Given the data + system-vars schema for a node-rule predicate, produce the
 * equivalent schema usable to typecheck an edge-rule predicate. Every key is
 * additionally exposed as `a.<key>` and `b.<key>`. The bare keys stay in the
 * schema so that aggregate-call arguments (always bare, e.g. `a.SUM(calls)`
 * where `calls` is bare per eval.ts) still resolve.
 */
export function buildEdgeSchema(nodeSchema: Record<string, import('./expr/types').ExprType>): Record<string, import('./expr/types').ExprType> {
  const out: Record<string, import('./expr/types').ExprType> = { ...nodeSchema };
  for (const [k, v] of Object.entries(nodeSchema)) {
    out[`a.${k}`] = v;
    out[`b.${k}`] = v;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Public cache types.
// ---------------------------------------------------------------------------

/** nodeId → colName → ColumnAggs */
export type RollupCache = Map<string, Map<string, ColumnAggs>>;
/** nodeId → NodeSystemVars */
export type SysVarCache = Map<string, NodeSystemVars>;

// ---------------------------------------------------------------------------
// computeRollup
//
// Single-pass bottom-up traversal. Returns both the aggregate rollup cache
// and the system-variable cache so the caller can populate EvaluationContexts.
// ---------------------------------------------------------------------------

export function computeRollup(
  graph: Graph,
  augRows: readonly RawRow[],
  schema: Schema,
  separator: string,
): { rollup: RollupCache; sysVars: SysVarCache } {
  // --- Build lookup structures ---

  const rowById = new Map<string, RawRow>();
  for (const row of augRows) {
    const id = row[RAW_ROW_ID_COL] as string | undefined;
    if (id) rowById.set(id, row);
  }

  const childrenOf = new Map<string, string[]>();
  for (const node of graph.nodes) {
    if (node.parent !== null) {
      const siblings = childrenOf.get(node.parent) ?? [];
      siblings.push(node.id);
      childrenOf.set(node.parent, siblings);
    }
  }

  const nodeById = new Map<string, BudaNode>(graph.nodes.map(n => [n.id, n]));
  const columns  = Object.keys(schema);

  // --- Compute depths (root = 0) ---

  const depthOf = new Map<string, number>();
  function getDepth(id: string): number {
    if (depthOf.has(id)) return depthOf.get(id)!;
    const node = nodeById.get(id);
    const d    = node?.parent === null || node?.parent === undefined ? 0 : getDepth(node.parent) + 1;
    depthOf.set(id, d);
    return d;
  }
  for (const node of graph.nodes) getDepth(node.id);

  // --- Post-order traversal: children before parents ---

  const postOrder: string[] = [];
  const visited  = new Set<string>();

  function dfs(id: string): void {
    if (visited.has(id)) return;
    visited.add(id);
    for (const childId of (childrenOf.get(id) ?? [])) dfs(childId);
    postOrder.push(id);
  }

  for (const node of graph.nodes) {
    if (node.parent === null) dfs(node.id);
  }

  // --- Rollup pass ---

  // nodeId → colName → ColAccum
  const accumOf = new Map<string, Map<string, ColAccum>>();

  for (const id of postOrder) {
    const node    = nodeById.get(id)!;
    const children = childrenOf.get(id) ?? [];
    const isLeaf   = children.length === 0;
    const colMap   = new Map<string, ColAccum>();

    if (isLeaf && node.sourceRowId !== null) {
      // Leaf with a data row: initialise from the row's values.
      const row = rowById.get(node.sourceRowId);
      for (const col of columns) {
        const raw = row ? (row[col] as string | undefined) ?? "" : "";
        const val = coerceValue(raw, schema[col], separator);
        const accum = emptyAccum();
        if (val !== null && raw !== "") accum.anyCount = 1;
        if (typeof val === "number" && Number.isFinite(val)) {
          accum.numericValues = [val];
        }
        colMap.set(col, accum);
      }
    } else if (isLeaf) {
      // Annotation node (no row) or leaf with missing sourceRowId.
      for (const col of columns) colMap.set(col, emptyAccum());
    } else {
      // Intermediate node: merge children's accumulators.
      for (const col of columns) {
        let merged = emptyAccum();
        for (const childId of children) {
          const childAccum = accumOf.get(childId)?.get(col) ?? emptyAccum();
          merged = mergeAccum(merged, childAccum);
        }
        colMap.set(col, merged);
      }
    }

    accumOf.set(id, colMap);
  }

  // --- Build rollup cache (finalised) ---

  const rollup: RollupCache = new Map();
  for (const [id, colMap] of accumOf) {
    const aggs = new Map<string, ColumnAggs>();
    for (const [col, accum] of colMap) aggs.set(col, finalise(accum));
    rollup.set(id, aggs);
  }

  // --- System variables ---

  // descendant_count: total number of nodes in subtree (excluding self)
  const descCount = new Map<string, number>();
  // Process in post-order so children are already computed.
  for (const id of postOrder) {
    const children = childrenOf.get(id) ?? [];
    const total    = children.reduce(
      (sum, cid) => sum + 1 + (descCount.get(cid) ?? 0),
      0,
    );
    descCount.set(id, total);
  }

  const sysVars: SysVarCache = new Map();
  for (const node of graph.nodes) {
    const children = childrenOf.get(node.id) ?? [];
    sysVars.set(node.id, {
      "@is_leaf":          children.length === 0,
      "@child_count":      children.length,
      "@descendant_count": descCount.get(node.id) ?? 0,
      "@depth":            depthOf.get(node.id) ?? 0,
      "@label":            node.label,
    });
  }

  return { rollup, sysVars };
}

// ---------------------------------------------------------------------------
// buildNodeContext
//
// Assembles the flat EvaluationContext for one node, ready to be passed to
// evaluateRuleSet(). The caller must have already called computeRollup().
//
// Context keys:
//   plain column name   "owner", "calls"   (node's own row value — null if intermediate)
//   "@" prefix          "@is_leaf" etc.     (system variables)
//   "SUM(col)" etc.     aggregate lookups   (looked up by eval.ts's aggregate handler)
// ---------------------------------------------------------------------------

export function buildNodeContext(
  node: BudaNode,
  augRows: readonly RawRow[],
  schema: Schema,
  separator: string,
  rollup: RollupCache,
  sysVars: SysVarCache,
  /** Optional: the active projection. When provided together with
   * `nodeById`, projection-column lookups walk the tree hierarchy —
   * `level_1` for any node is the label of its depth-1 ancestor (or of
   * itself if the node is at depth 1). Without this, projection-column
   * values are only available on row-backed leaves, which breaks
   * manually-created graphs. */
  projection?: readonly string[],
  nodeById?: ReadonlyMap<string, BudaNode>,
): EvaluationContext {
  const ctx: EvaluationContext = {};

  // Own column values (null for intermediate nodes without a row).
  const row = node.sourceRowId
    ? augRows.find(r => r[RAW_ROW_ID_COL] === node.sourceRowId)
    : undefined;

  // Precompute ancestor-chain labels indexed by depth (1 = topmost). We
  // only need this if a projection was provided.
  const ancestorLabelByDepth: string[] = [];
  if (projection && projection.length > 0 && nodeById) {
    const chain: BudaNode[] = [];
    let cur: BudaNode | undefined = node;
    while (cur) {
      chain.push(cur);
      cur = cur.parent ? nodeById.get(cur.parent) : undefined;
    }
    // chain[0] = node itself, chain[last] = top-level ancestor (depth 1).
    for (let i = chain.length - 1; i >= 0; i--) {
      ancestorLabelByDepth.push(chain[i].label);
    }
  }

  for (const [col, type] of Object.entries(schema)) {
    const projIdx = projection ? projection.indexOf(col) : -1;
    if (projIdx >= 0) {
      // Projection column — derive from tree hierarchy so manually-created
      // nodes resolve the same way as row-backed ones.
      const label = ancestorLabelByDepth[projIdx];
      ctx[col] = label !== undefined ? coerceValue(label, type, separator) : null;
      continue;
    }
    const raw = row ? (row[col] as string | undefined) ?? "" : "";
    ctx[col] = row && raw !== "" ? coerceValue(raw, type, separator) : null;
  }

  // System variables.
  const sv = sysVars.get(node.id);
  if (sv) {
    ctx["@is_leaf"]          = sv["@is_leaf"];
    ctx["@child_count"]      = sv["@child_count"];
    ctx["@descendant_count"] = sv["@descendant_count"];
    ctx["@depth"]            = sv["@depth"];
    ctx["@label"]            = sv["@label"];
  }

  // Aggregate keys — consumed by eval.ts's aggregate handler.
  const aggs = rollup.get(node.id);
  if (aggs) {
    for (const [col, ag] of aggs) {
      ctx[`SUM(${col})`]    = ag.sum    as RuntimeValue;
      ctx[`COUNT(${col})`]  = ag.count  as RuntimeValue;
      ctx[`AVG(${col})`]    = ag.avg    as RuntimeValue;
      ctx[`MIN(${col})`]    = ag.min    as RuntimeValue;
      ctx[`MAX(${col})`]    = ag.max    as RuntimeValue;
      ctx[`MEDIAN(${col})`] = ag.median as RuntimeValue;
    }
  }

  return ctx;
}

// ---------------------------------------------------------------------------
// buildEdgeContext
//
// Assembles the flat dual-endpoint EvaluationContext used by edge-rule
// predicates (spec §2.4). The two endpoints are called `a` and `b` by
// convention; neither side carries a direction semantic.
//
// Every key that buildNodeContext produces for a single node is emitted here
// with an `a.` or `b.` prefix:
//     a.owner, b.owner                          — own column values
//     a.@is_leaf, b.@depth                      — system variables
//     a.SUM(calls), b.MEDIAN(loc), …            — aggregates
//
// Symmetric predicate evaluation (spec §2.4) is done by the caller (Phase 5
// commit 3) by invoking this builder twice with endpoints swapped, then
// OR-ing the two results with SQL 3VL semantics.
// ---------------------------------------------------------------------------

export function buildEdgeContext(
  nodeA: BudaNode,
  nodeB: BudaNode,
  augRows: readonly RawRow[],
  schema: Schema,
  separator: string,
  rollup: RollupCache,
  sysVars: SysVarCache,
  projection?: readonly string[],
  nodeById?: ReadonlyMap<string, BudaNode>,
): EvaluationContext {
  const ctxA = buildNodeContext(nodeA, augRows, schema, separator, rollup, sysVars, projection, nodeById);
  const ctxB = buildNodeContext(nodeB, augRows, schema, separator, rollup, sysVars, projection, nodeById);

  const ctx: EvaluationContext = {};
  for (const [k, v] of Object.entries(ctxA)) ctx[`a.${k}`] = v;
  for (const [k, v] of Object.entries(ctxB)) ctx[`b.${k}`] = v;
  return ctx;
}
