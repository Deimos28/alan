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
