// ---------------------------------------------------------------------------
// Style pipeline — Phase 3 + Phase 5.
//
// Implements Steps 1-4 of the render pipeline (spec §5):
//   Step 1 — clear RuntimeRenderState (orphaned-override GC happens here)
//   Step 2 — bottom-up aggregate rollup (via aggregate.ts)
//   Step 3 — layout (positions already in canonical graph; no-op here)
//   Step 4 — style evaluation: for each node and each edge, evaluate rule
//            sets and write computed styles to runtimeRenderState.
//
// Returns two sets of rule-hidden IDs (nodes and edges) so the renderer can
// merge them with collapse-hidden before the Step 5/6 edge cull + lift.
//
// Steps 5-7 (cull, lift, render) are performed by renderer.ts, which reads
// runtimeRenderState and receives the returned ruleHidden sets.
//
// Steps 1-4 depend on the graph, the rules, the overrides and the data —
// not on what is collapsed, selected or hovered. createStylePipelineMemo
// (bottom of this file) lets a caller skip them when none of those changed.
// ---------------------------------------------------------------------------

import type { Graph } from "./graph";
import type { ViewRuleSets, ManualOverrides, ColourToken, SizeToken, WidthToken } from "./styling";
import { PALETTE, SIZE_PX, WIDTH_PX, runtimeRenderState } from "./styling";
import type { RawRow } from "./projection";
import type { Schema } from "./expr/types";
import { computeRollup, buildNodeContext, buildEdgeContext } from "./aggregate";
import { evaluateRuleSet, evaluateEdgeRuleSet } from "./ruleEval";

// ---------------------------------------------------------------------------
// runStylePipeline
// ---------------------------------------------------------------------------

/** Per-rule statistics computed during evaluation, used by the Rules panel
 *  to surface "matches N", overridden-by-later-rule indicators, and rule-hover
 *  highlighting on the canvas. The element ids are nodes for node-property
 *  rules and edges for edge-property rules — the consumer disambiguates by
 *  looking up the rule's `property`. */
export interface RuleStats {
  /** Element ids whose predicate evaluated true for this rule (regardless
   *  of whether a later rule overrides the value). */
  matches: Map<string, Set<string>>;
  /** Element ids where this rule's value actually won the property cascade
   *  for that element — i.e. it fired and no later rule for the same
   *  property fired on the same element. Manual overrides are NOT folded in
   *  here; "wins" answers "did this rule have an effect" before the
   *  per-element override layer. */
  wins: Map<string, Set<string>>;
}

export interface PipelineResult {
  ruleHiddenNodeIds: Set<string>;
  ruleHiddenEdgeIds: Set<string>;
  ruleStats: RuleStats;
}

/** Counts the passes that have written runtimeRenderState. A memo compares
 *  it with the pass it remembers, so a result is never reused after some
 *  other caller has overwritten the cache. */
let passSerial = 0;

function emptyRuleStats(): RuleStats {
  return { matches: new Map(), wins: new Map() };
}

/** Walk a single property's per-element trace and accumulate matches +
 *  the last-firing rule's win on that element. Pure; testable. */
function recordTrace(
  stats: RuleStats,
  elementId: string,
  trace: { ruleId: string; fired: boolean }[],
): void {
  let lastFiredId: string | null = null;
  for (const entry of trace) {
    if (entry.fired) {
      const set = stats.matches.get(entry.ruleId) ?? new Set<string>();
      set.add(elementId);
      stats.matches.set(entry.ruleId, set);
      lastFiredId = entry.ruleId;
    }
  }
  if (lastFiredId !== null) {
    const set = stats.wins.get(lastFiredId) ?? new Set<string>();
    set.add(elementId);
    stats.wins.set(lastFiredId, set);
  }
}

export function runStylePipeline(
  graph: Graph,
  ruleSets: ViewRuleSets,
  manualOverrides: ManualOverrides,
  augRows: readonly RawRow[],
  schema: Schema,
  separator: string,
  /** Active projection — lets projection-column predicates (`a.level_1` etc.)
   * resolve against the tree hierarchy when a node has no backing row. Empty
   * / omitted = legacy row-only behaviour. */
  projection: readonly string[] = [],
): PipelineResult {
  // Step 1 — clear volatile cache (spec §5, Step 1).
  runtimeRenderState.clear();
  passSerial++;

  // Step 2 — aggregate rollup.
  const { rollup, sysVars } = computeRollup(graph, augRows, schema, separator);

  // Step 4 — style evaluation.
  const ruleHiddenNodeIds = new Set<string>();
  const ruleHiddenEdgeIds = new Set<string>();
  // Per-rule stats — populated alongside the per-element evaluations below
  // so we don't need a second O(rules × elements) pass to power the Rules
  // panel's match counts and hover highlighting.
  const ruleStats = emptyRuleStats();

  const nodeById = new Map(graph.nodes.map(n => [n.id, n]));

  // ---- Nodes ----
  for (const node of graph.nodes) {
    const ctx       = buildNodeContext(node, augRows, schema, separator, rollup, sysVars, projection, nodeById);
    const overrides = manualOverrides[node.id] ?? {};

    const colourResult = evaluateRuleSet(
      ruleSets.nodeColour     ?? [], "nodeColour",     ctx, overrides.nodeColour,
    );
    const sizeResult = evaluateRuleSet(
      ruleSets.nodeSize       ?? [], "nodeSize",       ctx, overrides.nodeSize,
    );
    const visResult = evaluateRuleSet(
      ruleSets.nodeVisibility ?? [], "nodeVisibility", ctx, overrides.nodeVisibility,
    );

    recordTrace(ruleStats, node.id, colourResult.trace);
    recordTrace(ruleStats, node.id, sizeResult.trace);
    recordTrace(ruleStats, node.id, visResult.trace);

    const colour = colourResult.value ? PALETTE[colourResult.value as ColourToken] : undefined;
    const size   = sizeResult.value   ? SIZE_PX[sizeResult.value   as SizeToken]   : undefined;
    const hidden = visResult.value === "hidden";

    runtimeRenderState.set(node.id, { colour, size, hidden });
    if (hidden) ruleHiddenNodeIds.add(node.id);
  }

  // ---- Edges (Phase 5) ----
  // Edge rules get a dual-endpoint context a./b. and are evaluated
  // symmetrically (f(a,b) OR f(b,a)). Intermediate endpoints are allowed
  // (e.g. an edge into a collapsed grouping node) — null data, real
  // aggregates and system vars.
  for (const edge of graph.edges) {
    const nodeA = nodeById.get(edge.a);
    const nodeB = nodeById.get(edge.b);
    // Defensive: if either endpoint is missing (stale graph state), the
    // edge can't be styled. Skip — the renderer will cull it anyway.
    if (!nodeA || !nodeB) continue;

    const ctxAB = buildEdgeContext(nodeA, nodeB, augRows, schema, separator, rollup, sysVars, projection, nodeById);
    const ctxBA = buildEdgeContext(nodeB, nodeA, augRows, schema, separator, rollup, sysVars, projection, nodeById);
    const overrides = manualOverrides[edge.id] ?? {};

    const colourResult = evaluateEdgeRuleSet(
      ruleSets.edgeColour     ?? [], "edgeColour",     ctxAB, ctxBA, overrides.edgeColour,
    );
    const widthResult = evaluateEdgeRuleSet(
      ruleSets.edgeWidth      ?? [], "edgeWidth",      ctxAB, ctxBA, overrides.edgeWidth,
    );
    const visResult = evaluateEdgeRuleSet(
      ruleSets.edgeVisibility ?? [], "edgeVisibility", ctxAB, ctxBA, overrides.edgeVisibility,
    );

    recordTrace(ruleStats, edge.id, colourResult.trace);
    recordTrace(ruleStats, edge.id, widthResult.trace);
    recordTrace(ruleStats, edge.id, visResult.trace);

    const colour = colourResult.value ? PALETTE[colourResult.value  as ColourToken] : undefined;
    const width  = widthResult.value  ? WIDTH_PX[widthResult.value  as WidthToken]  : undefined;
    const hidden = visResult.value === "hidden";

    runtimeRenderState.set(edge.id, { colour, width, hidden });
    if (hidden) ruleHiddenEdgeIds.add(edge.id);
  }

  return { ruleHiddenNodeIds, ruleHiddenEdgeIds, ruleStats };
}

// ---------------------------------------------------------------------------
// createStylePipelineMemo
// ---------------------------------------------------------------------------

/** Everything Steps 1-4 read. Collapse state, selection and hover are
 *  deliberately absent: aggregates and rule contexts are structural (spec
 *  §4), so a toggle, a click or a mouse move cannot change a computed
 *  style. */
export interface StylePipelineInputs {
  graph: Graph;
  ruleSets: ViewRuleSets;
  manualOverrides: ManualOverrides;
  augRows: readonly RawRow[];
  schema: Schema;
  separator: string;
  projection: readonly string[];
}

export interface MemoisedPipelineResult {
  result: PipelineResult;
  /** True when this call evaluated the rules; false when it returned the
   *  previous pass unchanged. A caller that mirrors the result into React
   *  state should only do so when this is true. */
  reran: boolean;
}

/** runStylePipeline that remembers its last pass.
 *
 *  The pipeline is the most expensive part of a render and grows faster
 *  than linearly with the canonical graph (2.7 s per call at 10k nodes,
 *  13.5 s at 30k — bench/RESULTS.md §8). It used to run on every expand,
 *  collapse, selection and hover although none of them is one of its
 *  inputs.
 *
 *  Inputs are compared by identity, which is sound because every one of
 *  them is immutable in this app: the store is edited through Immer and
 *  the derived data comes out of useMemo. An input mutated in place would
 *  be missed — that is the contract. The projection is the exception: it
 *  is a short list of column names, compared by content, so a caller that
 *  rebuilds an equal list does not lose the memo.
 *
 *  runtimeRenderState is a module-level singleton that every pass
 *  overwrites, so "my inputs did not change" is not enough: the cache must
 *  also still hold this memo's pass. passSerial checks exactly that. */
export function createStylePipelineMemo(): (inputs: StylePipelineInputs) => MemoisedPipelineResult {
  let last: { inputs: StylePipelineInputs; result: PipelineResult; serial: number } | null = null;

  return (inputs) => {
    if (last !== null && last.serial === passSerial && sameInputs(last.inputs, inputs)) {
      return { result: last.result, reran: false };
    }
    const result = runStylePipeline(
      inputs.graph,
      inputs.ruleSets,
      inputs.manualOverrides,
      inputs.augRows,
      inputs.schema,
      inputs.separator,
      inputs.projection,
    );
    last = { inputs, result, serial: passSerial };
    return { result, reran: true };
  };
}

function sameInputs(a: StylePipelineInputs, b: StylePipelineInputs): boolean {
  return a.graph === b.graph
    && a.ruleSets === b.ruleSets
    && a.manualOverrides === b.manualOverrides
    && a.augRows === b.augRows
    && a.schema === b.schema
    && a.separator === b.separator
    && sameStrings(a.projection, b.projection);
}

function sameStrings(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
