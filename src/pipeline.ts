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

export interface PipelineResult {
  ruleHiddenNodeIds: Set<string>;
  ruleHiddenEdgeIds: Set<string>;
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
    const nodeA = nodeById.get(edge.source);
    const nodeB = nodeById.get(edge.target);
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

    const colour = colourResult.value ? PALETTE[colourResult.value  as ColourToken] : undefined;
    const width  = widthResult.value  ? WIDTH_PX[widthResult.value  as WidthToken]  : undefined;
    const hidden = visResult.value === "hidden";

    runtimeRenderState.set(edge.id, { colour, width, hidden });
    if (hidden) ruleHiddenEdgeIds.add(edge.id);
  }

  return { ruleHiddenNodeIds, ruleHiddenEdgeIds };
}
