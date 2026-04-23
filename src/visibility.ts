// ---------------------------------------------------------------------------
// Visibility — pure functions for computing collapsed/hidden state and
// lifted edges. No Cytoscape dependency; fully testable in Node.js.
// ---------------------------------------------------------------------------

import type { Graph, BudaNode, BudaEdge } from "./graph";

// ---------------------------------------------------------------------------
// computeHiddenIds
//
// Returns the set of node IDs that should be hidden because a collapsed
// ancestor exists anywhere in their ancestry chain.
// ---------------------------------------------------------------------------

export function computeHiddenIds(
  nodes: BudaNode[],
  collapsed: Set<string>,
): Set<string> {
  const hidden = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of nodes) {
      if (hidden.has(node.id)) continue;
      if (
        node.parent !== null &&
        (collapsed.has(node.parent) || hidden.has(node.parent))
      ) {
        hidden.add(node.id);
        changed = true;
      }
    }
  }
  return hidden;
}

// ---------------------------------------------------------------------------
// getVisibleProxy
//
// Returns `nodeId` itself if it is visible, otherwise walks up the parent
// chain until a visible ancestor is found and returns that.
// ---------------------------------------------------------------------------

export function getVisibleProxy(
  nodeId: string,
  nodeMap: Map<string, BudaNode>,
  hiddenIds: Set<string>,
): string {
  let cur = nodeId;
  while (hiddenIds.has(cur)) {
    const parent = nodeMap.get(cur)?.parent;
    if (!parent) return cur;
    cur = parent;
  }
  return cur;
}

// ---------------------------------------------------------------------------
// LiftedEdge — a virtual edge routed to visible proxies.
// ---------------------------------------------------------------------------

export interface LiftedEdge {
  id: string;           // "lifted:<canonicalEdgeId>"
  source: string;       // visible proxy of the canonical source
  target: string;       // visible proxy of the canonical target
  canonicalEdgeId: string;
}

// ---------------------------------------------------------------------------
// computeLiftedEdges
//
// For every canonical edge whose source or target is hidden, produces a
// LiftedEdge routed to the visible collapsed ancestors. Edges where both
// proxies are the same node are dropped (self-loops after lifting).
// ---------------------------------------------------------------------------

export function computeLiftedEdges(
  edges: BudaEdge[],
  nodeMap: Map<string, BudaNode>,
  hiddenIds: Set<string>,
): LiftedEdge[] {
  const seen = new Set<string>();
  const result: LiftedEdge[] = [];
  for (const edge of edges) {
    const proxySrc = getVisibleProxy(edge.source, nodeMap, hiddenIds);
    const proxyTgt = getVisibleProxy(edge.target, nodeMap, hiddenIds);
    const isLifted = proxySrc !== edge.source || proxyTgt !== edge.target;
    if (!isLifted || proxySrc === proxyTgt) continue;
    const key = `${proxySrc}→${proxyTgt}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      id: `lifted:${edge.id}`,
      source: proxySrc,
      target: proxyTgt,
      canonicalEdgeId: edge.id,
    });
  }
  return result;
}

// ---------------------------------------------------------------------------
// computeVisibility — convenience wrapper returning everything at once.
// ---------------------------------------------------------------------------

export interface VisibilityResult {
  hiddenIds: Set<string>;
  liftedEdges: LiftedEdge[];
  /** IDs of canonical edges that should be hidden (one or both endpoints hidden). */
  hiddenEdgeIds: Set<string>;
}

export function computeVisibility(
  graph: Graph,
  collapsed: Set<string>,
  ruleHiddenIds: Set<string> = new Set(),
): VisibilityResult {
  // Collapse-hidden: descendants of collapsed nodes.
  const collapseHidden = computeHiddenIds(graph.nodes, collapsed);

  // All hidden for display: collapse-hidden ∪ rule-hidden (spec §4.1-4.2).
  const hiddenIds = new Set([...collapseHidden, ...ruleHiddenIds]);

  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));

  // Edge lifting only applies to collapse-hidden nodes.
  // Edges where either endpoint is rule-hidden are REMOVED, not lifted
  // (spec §4.2: "Hidden nodes do not participate in edge lifting").
  const eligibleForLift = graph.edges.filter(
    (e) => !ruleHiddenIds.has(e.source) && !ruleHiddenIds.has(e.target),
  );
  const liftedEdges = computeLiftedEdges(eligibleForLift, nodeMap, collapseHidden);

  // Canonical edge hidden if either endpoint is in the combined hidden set.
  const hiddenEdgeIds = new Set(
    graph.edges
      .filter((e) => hiddenIds.has(e.source) || hiddenIds.has(e.target))
      .map((e) => e.id),
  );

  return { hiddenIds, liftedEdges, hiddenEdgeIds };
}
