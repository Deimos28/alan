// ---------------------------------------------------------------------------
// Style pipeline — Phase 3.
//
// Implements Steps 1-4 of the render pipeline (spec §5):
//   Step 1 — clear RuntimeRenderState (orphaned-override GC happens here)
//   Step 2 — bottom-up aggregate rollup (via aggregate.ts)
//   Step 3 — layout (positions already in canonical graph; no-op here)
//   Step 4 — style evaluation: for each node, evaluate rule sets and write
//             computed colour / size / visibility to runtimeRenderState.
//
// Returns the set of node IDs that are rule-hidden (nodeVisibility = 'hidden')
// so the renderer can merge them with collapse-hidden before edge lifting.
//
// Steps 5-7 (cull, lift, render) are performed by renderer.ts, which reads
// runtimeRenderState and receives the returned ruleHiddenIds.
// ---------------------------------------------------------------------------

import type { Graph } from "./graph";
import type { ViewRuleSets, ManualOverrides, ColourToken, SizeToken } from "./styling";
import { PALETTE, SIZE_PX, runtimeRenderState } from "./styling";
import type { RawRow } from "./projection";
import type { Schema } from "./expr/types";
import { computeRollup, buildNodeContext } from "./aggregate";
import { evaluateRuleSet } from "./ruleEval";

// ---------------------------------------------------------------------------
// runStylePipeline
// ---------------------------------------------------------------------------

export function runStylePipeline(
  graph: Graph,
  ruleSets: ViewRuleSets,
  manualOverrides: ManualOverrides,
  augRows: readonly RawRow[],
  schema: Schema,
  separator: string,
): Set<string> {
  // Step 1 — clear volatile cache (spec §5, Step 1).
  runtimeRenderState.clear();

  // Step 2 — aggregate rollup.
  const { rollup, sysVars } = computeRollup(graph, augRows, schema, separator);

  // Step 4 — style evaluation.
  const ruleHiddenIds = new Set<string>();

  for (const node of graph.nodes) {
    const ctx       = buildNodeContext(node, augRows, schema, separator, rollup, sysVars);
    const overrides = manualOverrides[node.id] ?? {};

    const colourResult = evaluateRuleSet(
      ruleSets.nodeColour     ?? [],
      "nodeColour",
      ctx,
      overrides.nodeColour,
    );
    const sizeResult = evaluateRuleSet(
      ruleSets.nodeSize       ?? [],
      "nodeSize",
      ctx,
      overrides.nodeSize,
    );
    const visResult = evaluateRuleSet(
      ruleSets.nodeVisibility ?? [],
      "nodeVisibility",
      ctx,
      overrides.nodeVisibility,
    );

    const colour = colourResult.value
      ? PALETTE[colourResult.value as ColourToken]
      : undefined;

    const size = sizeResult.value
      ? SIZE_PX[sizeResult.value as SizeToken]
      : undefined;

    const hidden = visResult.value === "hidden";

    runtimeRenderState.set(node.id, { colour, size, hidden });

    if (hidden) ruleHiddenIds.add(node.id);
  }

  return ruleHiddenIds;
}
