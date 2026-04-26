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
// LiftedEdge — a virtual edge routed to visible proxies. Endpoints are
// named `a` and `b` to mirror the canonical BudaEdge: edges are undirected,
// the order is incidental.
// ---------------------------------------------------------------------------

export interface LiftedEdge {
  id: string;           // "lifted:<canonicalEdgeId>" (the first one that triggered this lifted edge)
  a: string;            // visible proxy of the canonical edge.a endpoint
  b: string;            // visible proxy of the canonical edge.b endpoint
  canonicalEdgeId: string; // the first canonical edge that triggered this lifted entry
  /**
   * Every canonical edge that would have lifted to this (a, b) pair. The
   * renderer uses this to compute homogeneous/heterogeneous style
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
  // The dedup key is undirected — edges are conceptually unordered, so
  // a→b and b→a from two different canonical edges should merge into one
  // lifted entry. (Today's pure-lift logic happened to never create both
  // orderings, so the directed dedup also worked; the undirected key is
  // correct in principle and lets stage 4b reuse the helper for the
  // canonical-vs-lifted dedup without surprises.)
  const groups = new Map<string, LiftedEdge>();
  for (const edge of edges) {
    const proxyA = getVisibleProxy(edge.a, nodeMap, hiddenIds);
    const proxyB = getVisibleProxy(edge.b, nodeMap, hiddenIds);
    const isLifted = proxyA !== edge.a || proxyB !== edge.b;
    if (!isLifted || proxyA === proxyB) continue;
    const key = pairKey(proxyA, proxyB);
    const existing = groups.get(key);
    if (existing) {
      existing.underlyingCanonicalIds.push(edge.id);
    } else {
      groups.set(key, {
        id: `lifted:${edge.id}`,
        a: proxyA,
        b: proxyB,
        canonicalEdgeId: edge.id,
        underlyingCanonicalIds: [edge.id],
      });
    }
  }
  return Array.from(groups.values());
}

/**
 * Undirected pair key for an edge or proxy pair. Sorts the two IDs so the
 * key is identical regardless of argument order — `pairKey(x, y) ===
 * pairKey(y, x)`. Use this anywhere two edges should be considered equal
 * if they connect the same two nodes irrespective of stored order.
 */
export function pairKey(p: string, q: string): string {
  return p < q ? `${p}↔${q}` : `${q}↔${p}`;
}

// ---------------------------------------------------------------------------
// Visual leaves — the foundation of the "Visual Leaves Only" rule.
//
// A node is a *visual leaf* when it is the most concrete representation of
// itself currently visible on the canvas:
//   - It has no children in the canonical graph (a true leaf), OR
//   - It has children but is collapsed, so its descendants are hidden and
//     the node itself stands in for them.
//
// Hidden nodes are never visual leaves.
//
// Edges only render between visual leaves. A canonical edge whose endpoint
// is an *expanded parent* (has children, not collapsed) creates the
// "compound graph hairball": the abstract parent-to-parent line competes
// visually with the granular child-to-child edges that already encode the
// same relationship at higher fidelity. Step 5 culls such edges.
// ---------------------------------------------------------------------------

export function computeVisualLeaves(
  nodes: BudaNode[],
  collapsed: Set<string>,
  hiddenIds: Set<string>,
): Set<string> {
  const hasChildren = new Set<string>();
  for (const n of nodes) if (n.parent !== null) hasChildren.add(n.parent);
  const out = new Set<string>();
  for (const n of nodes) {
    if (hiddenIds.has(n.id)) continue;
    if (!hasChildren.has(n.id)) out.add(n.id);   // true leaf
    else if (collapsed.has(n.id)) out.add(n.id); // collapsed parent
  }
  return out;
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
  const visualLeaves = computeVisualLeaves(graph.nodes, collapsed, hiddenIds);

  // Edge lifting only applies to collapse-hidden endpoints.
  // Edges ineligible for lifting (spec §4.2–4.4):
  //   - either endpoint is rule-hidden (node rule), OR
  //   - the edge itself is rule-hidden (edgeVisibility rule).
  // Such edges are REMOVED from the rendered output, not lifted through an
  // ancestor. This matches "hidden overrides collapsed" — if you explicitly
  // said an edge is hidden, a collapsed ancestor should not resurrect it.
  const eligibleForLift = graph.edges.filter(
    (e) =>
      !ruleHiddenNodeIds.has(e.a) &&
      !ruleHiddenNodeIds.has(e.b) &&
      !ruleHiddenEdgeIds.has(e.id),
  );
  let liftedEdges = computeLiftedEdges(eligibleForLift, nodeMap, collapseHidden);

  // -----------------------------------------------------------------------
  // Subtree lookups for the Step 5 shadow check below. Cheap to build once.
  // -----------------------------------------------------------------------
  const childrenByParent = new Map<string, string[]>();
  for (const n of graph.nodes) {
    if (n.parent !== null) {
      const arr = childrenByParent.get(n.parent) ?? [];
      arr.push(n.id);
      childrenByParent.set(n.parent, arr);
    }
  }
  const subtreeCache = new Map<string, Set<string>>();
  function subtreeOf(rootId: string): Set<string> {
    const cached = subtreeCache.get(rootId);
    if (cached) return cached;
    const out = new Set<string>([rootId]);
    const queue = [rootId];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const child of childrenByParent.get(cur) ?? []) {
        if (!out.has(child)) {
          out.add(child);
          queue.push(child);
        }
      }
    }
    subtreeCache.set(rootId, out);
    return out;
  }

  // -----------------------------------------------------------------------
  // Step 5 — canonical-edge cull.
  //
  // A canonical edge renders solid when both endpoints are visual leaves.
  // Otherwise an endpoint is either:
  //   (a) hidden under a collapsed ancestor — the edge gets lifted, so the
  //       canonical is suppressed in favour of the dashed lifted edge;
  //   (b) an expanded parent — we cull only if a *more granular* edge
  //       already encodes the same relation, i.e. a different edge between
  //       descendants of the two endpoints. With no shadow edge the
  //       canonical is the only signal of the relation, and culling
  //       it would just make the user's edge disappear (Stage 4b's
  //       hairball motivation only applies when there ARE descendant
  //       edges to read instead).
  // -----------------------------------------------------------------------
  const hiddenEdgeIds = new Set<string>();

  /** True iff some other canonical edge connects a descendant of `e.a`'s
   *  subtree to a descendant of `e.b`'s subtree (and vice versa for the
   *  undirected pair). The edge itself is excluded; an edge with the same
   *  endpoint pair (multigraph duplicate) is also not "more granular". */
  function hasShadow(e: BudaEdge): boolean {
    const subA = subtreeOf(e.a);
    const subB = subtreeOf(e.b);
    for (const other of graph.edges) {
      if (other.id === e.id) continue;
      const crossSub =
        (subA.has(other.a) && subB.has(other.b)) ||
        (subA.has(other.b) && subB.has(other.a));
      if (!crossSub) continue;
      const samePair =
        (other.a === e.a && other.b === e.b) ||
        (other.a === e.b && other.b === e.a);
      if (samePair) continue;
      return true;
    }
    return false;
  }

  for (const e of graph.edges) {
    if (ruleHiddenEdgeIds.has(e.id)) { hiddenEdgeIds.add(e.id); continue; }
    const aHidden = hiddenIds.has(e.a);
    const bHidden = hiddenIds.has(e.b);
    if (aHidden || bHidden) {
      // Lifting takes over via Step 6 / 7 below.
      hiddenEdgeIds.add(e.id);
      continue;
    }
    if (visualLeaves.has(e.a) && visualLeaves.has(e.b)) continue; // render solid
    // At least one endpoint is an expanded parent. Cull only if shadowed.
    if (hasShadow(e)) hiddenEdgeIds.add(e.id);
  }

  // -----------------------------------------------------------------------
  // Step 6 (post-lift) — drop lifted edges with an expanded-parent endpoint.
  // The lifted-edge analogue of the visual-leaves rule: a lifted edge that
  // would land on an expanded parent is just as much hairball noise as a
  // canonical edge would have been.
  // -----------------------------------------------------------------------
  liftedEdges = liftedEdges.filter(
    (le) => visualLeaves.has(le.a) && visualLeaves.has(le.b),
  );

  // -----------------------------------------------------------------------
  // Step 7 — Canonical-wins-as-dashed merge.
  // For each surviving canonical edge whose endpoints involve at least one
  // collapsed parent, the rendered visual should be the dashed lifted style
  // (signalling "abstraction over hidden content"). If a lifted edge already
  // exists at the same pairKey, absorb the canonical's id into its
  // underlyingCanonicalIds so the inspector reaches it; otherwise synthesise
  // a new lifted entry from the canonical. Either way the canonical's
  // direct render is suppressed.
  //
  // Skip when one endpoint is an expanded parent: a synthesised lifted there
  // would be filtered out by the same hairball rule Step 6 enforces, leaving
  // the user with no visible edge. We'd rather render the canonical solid
  // (the only signal of the relation at this level of abstraction).
  //
  // The leaf↔leaf case (no collapsed parent) skips this — the canonical
  // renders solid as before.
  // -----------------------------------------------------------------------
  const liftedByPair = new Map<string, LiftedEdge>();
  for (const le of liftedEdges) liftedByPair.set(pairKey(le.a, le.b), le);

  for (const e of graph.edges) {
    if (hiddenEdgeIds.has(e.id)) continue; // already culled by Step 5
    const aIsCollapsedParent = collapsed.has(e.a);
    const bIsCollapsedParent = collapsed.has(e.b);
    if (!aIsCollapsedParent && !bIsCollapsedParent) continue; // pure leaf↔leaf, render solid
    if (!visualLeaves.has(e.a) || !visualLeaves.has(e.b)) continue; // expanded-parent endpoint, render canonical solid

    const key = pairKey(e.a, e.b);
    const existing = liftedByPair.get(key);
    if (existing) {
      existing.underlyingCanonicalIds.push(e.id);
    } else {
      const synthesised: LiftedEdge = {
        id: `lifted:${e.id}`,
        a: e.a,
        b: e.b,
        canonicalEdgeId: e.id,
        underlyingCanonicalIds: [e.id],
      };
      liftedEdges.push(synthesised);
      liftedByPair.set(key, synthesised);
    }
    hiddenEdgeIds.add(e.id);
  }

  return { hiddenIds, liftedEdges, hiddenEdgeIds };
}
