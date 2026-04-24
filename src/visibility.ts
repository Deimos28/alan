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
  id: string;           // "lifted:<canonicalEdgeId>" (the first one that triggered this lifted edge)
  source: string;       // visible proxy of the canonical source
  target: string;       // visible proxy of the canonical target
  canonicalEdgeId: string; // the first canonical edge that triggered this lifted entry
  /**
   * Every canonical edge that would have lifted to this (source, target)
   * pair. The renderer uses this to compute homogeneous/heterogeneous style
   * inheritance per spec §4.6 by reading each underlying edge's computed
   * style from runtimeRenderState.
   */
  underlyingCanonicalIds: string[];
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
  // First pass: group every canonical edge that would lift by its
  // destination proxy pair. Edges that don't lift (both endpoints visible)
  // or collapse to a self-loop after lifting are dropped.
  const groups = new Map<string, LiftedEdge>();
  for (const edge of edges) {
    const proxySrc = getVisibleProxy(edge.source, nodeMap, hiddenIds);
    const proxyTgt = getVisibleProxy(edge.target, nodeMap, hiddenIds);
    const isLifted = proxySrc !== edge.source || proxyTgt !== edge.target;
    if (!isLifted || proxySrc === proxyTgt) continue;
    const key = `${proxySrc}→${proxyTgt}`;
    const existing = groups.get(key);
    if (existing) {
      existing.underlyingCanonicalIds.push(edge.id);
    } else {
      groups.set(key, {
        id: `lifted:${edge.id}`,
        source: proxySrc,
        target: proxyTgt,
        canonicalEdgeId: edge.id,
        underlyingCanonicalIds: [edge.id],
      });
    }
  }
  return Array.from(groups.values());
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
  ruleHiddenNodeIds: Set<string> = new Set(),
  ruleHiddenEdgeIds: Set<string> = new Set(),
): VisibilityResult {
  // Collapse-hidden: descendants of collapsed nodes.
  const collapseHidden = computeHiddenIds(graph.nodes, collapsed);

  // All hidden for display: collapse-hidden ∪ rule-hidden (spec §4.1-4.2).
  const hiddenIds = new Set([...collapseHidden, ...ruleHiddenNodeIds]);

  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));

  // Edge lifting only applies to collapse-hidden endpoints.
  // Edges ineligible for lifting (spec §4.2–4.4):
  //   - either endpoint is rule-hidden (node rule), OR
  //   - the edge itself is rule-hidden (edgeVisibility rule).
  // Such edges are REMOVED from the rendered output, not lifted through an
  // ancestor. This matches "hidden overrides collapsed" — if you explicitly
  // said an edge is hidden, a collapsed ancestor should not resurrect it.
  const eligibleForLift = graph.edges.filter(
    (e) =>
      !ruleHiddenNodeIds.has(e.source) &&
      !ruleHiddenNodeIds.has(e.target) &&
      !ruleHiddenEdgeIds.has(e.id),
  );
  const liftedEdges = computeLiftedEdges(eligibleForLift, nodeMap, collapseHidden);

  // Canonical edge hidden if either endpoint is in the combined hidden set,
  // OR the edge is itself rule-hidden by an edgeVisibility rule / override.
  const hiddenEdgeIds = new Set(
    graph.edges
      .filter(
        (e) =>
          hiddenIds.has(e.source) ||
          hiddenIds.has(e.target) ||
          ruleHiddenEdgeIds.has(e.id),
      )
      .map((e) => e.id),
  );

  return { hiddenIds, liftedEdges, hiddenEdgeIds };
}
