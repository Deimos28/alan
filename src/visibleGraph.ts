// ---------------------------------------------------------------------------
// Visible graph — the explicit value between visibility and Cytoscape.
//
//   canonical graph + app state + computed styles
//        │  buildVisibleGraph        (this file — pure, no Cytoscape types)
//        ▼
//   VisibleGraph                     exactly what should be on the canvas
//        │  diffVisibleGraphs        (this file — pure)
//        ▼
//   VisibleGraphDelta                what changed since the last render
//        │  renderer.ts              (the only Cytoscape writer)
//        ▼
//   Cytoscape
//
// Cytoscape holds the visible graph and nothing else. Hidden nodes, hidden
// canonical edges, positions of hidden nodes, the membership of lifted
// edges, selection and collapse state all stay in the canonical layer.
//
// `computeVisibility` remains the semantic reference for what is hidden,
// culled and lifted. This module only turns its answer into elements.
//
// The delta type is the seam for a future engine: anything that can produce
// a VisibleGraphDelta can drive the renderer without building whole states.
// No such engine exists here.
// ---------------------------------------------------------------------------

import type { Graph, AppState, BudaNode } from "./graph";
import { computeVisibility } from "./visibility";
import { DEFAULT_NODE_FILL, PALETTE, PALETTE_BY_HEX } from "./styling";
import type { CachedStyle, ColourToken } from "./styling";
import { mostDistinctPair } from "./colourDistance";
import { exceedsOverviewBudget } from "./initialCollapse";
import { PACK, packTree } from "./packLayout";

export interface Point {
  x: number;
  y: number;
}

export interface VisibleNode {
  id: string;
  label: string;
  /** Nearest visible parent, or null for a top-level node. */
  parent: string | null;
  /** True when the node has children in the canonical graph, visible or
   *  not. A container that is not a compound — collapsed, or with every
   *  child hidden — is drawn as a padded box so it still reads as a
   *  container rather than a leaf. */
  container: boolean;
  /** True when at least one child is visible. Cytoscape sizes and places a
   *  compound from its children, so `position` and `size` are null. */
  compound: boolean;
  /** Model position. Null for compounds. */
  position: Point | null;
  /** Resolved fill colour (rule, override or the default). */
  colour: string;
  /** Rule-driven size, or null for the stylesheet default. Null for compounds. */
  size: { width: number; height: number } | null;
  selected: boolean;
  /** Tree-hover highlight. */
  hovered: boolean;
}

export interface VisibleEdge {
  /** Canonical edge id, `lifted:<id>`, or `lifted:<id>:stripe`. */
  id: string;
  /** Endpoints, both visible nodes. Undirected: the order is incidental. */
  a: string;
  b: string;
  /** Dashed "abstraction over hidden content" edge. */
  lifted: boolean;
  /** Line colour, or null for the stylesheet default. */
  colour: string | null;
  /** Line width in px, or null for the stylesheet default. */
  width: number | null;
  /** `⚠ N` badge on a heterogeneous lifted edge; null otherwise. */
  label: string | null;
  /** The canonical edges this element stands for. A canonical edge stands
   *  for itself. Never stored in Cytoscape. */
  members: readonly string[];
  selected: boolean;
}

export interface VisibleGraph {
  /** Parents before children. */
  nodes: VisibleNode[];
  edges: VisibleEdge[];
  /** Where the positions come from.
   *
   *  "free": each node's stored position (Graph), which the user arranges.
   *
   *  "packed": a nested grid computed from what is visible (packLayout.ts).
   *  Stored positions are not used, so moving a node has no meaning and
   *  the renderer does not let nodes be grabbed. */
  layout: "free" | "packed";
}

export const EMPTY_VISIBLE_GRAPH: VisibleGraph = { nodes: [], edges: [], layout: "free" };

/**
 * Whether a graph is laid out by the app instead of by the user.
 *
 * The same line as the overview (initialCollapse.ts): a graph too large to
 * show expanded is also too large to arrange by hand, and its imported
 * positions are meaningless. Below the line nothing changes — positions
 * are stored, dragged and saved as before.
 *
 * A function of the canonical graph alone, so the mode cannot drift from
 * the data: it needs no flag in the store or in a saved session.
 */
export function usesPackedLayout(graph: Graph): boolean {
  return exceedsOverviewBudget(graph);
}

// ---------------------------------------------------------------------------
// Deltas
//
// The renderer keeps the visible graph it last applied and, on the next
// render, applies only the difference. The difference is a value of its
// own so that something other than a whole-state comparison could supply
// it one day: an upsert carries the complete new element, a removal just
// the id. A delta does not have to be minimal — the renderer compares each
// upsert with what it holds and writes only the attributes that differ.
// ---------------------------------------------------------------------------

export interface VisibleGraphDelta {
  nodes: {
    /** New or changed nodes, parents before children. */
    upsert: VisibleNode[];
    remove: string[];
  };
  edges: {
    upsert: VisibleEdge[];
    remove: string[];
  };
}

/** A visible graph indexed by element id. */
export interface VisibleIndex {
  nodes: ReadonlyMap<string, VisibleNode>;
  edges: ReadonlyMap<string, VisibleEdge>;
}

export function indexVisibleGraph(graph: VisibleGraph): VisibleIndex {
  return {
    nodes: new Map(graph.nodes.map((n) => [n.id, n])),
    edges: new Map(graph.edges.map((e) => [e.id, e])),
  };
}

function samePoint(p: Point | null, q: Point | null): boolean {
  return p === q || (p !== null && q !== null && p.x === q.x && p.y === q.y);
}

export function sameVisibleNode(p: VisibleNode, q: VisibleNode): boolean {
  return (
    p.label === q.label &&
    p.parent === q.parent &&
    p.container === q.container &&
    p.compound === q.compound &&
    p.colour === q.colour &&
    p.selected === q.selected &&
    p.hovered === q.hovered &&
    samePoint(p.position, q.position) &&
    (p.size === q.size ||
      (p.size !== null && q.size !== null && p.size.width === q.size.width && p.size.height === q.size.height))
  );
}

function sameMembers(p: readonly string[], q: readonly string[]): boolean {
  if (p === q) return true;
  if (p.length !== q.length) return false;
  for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return false;
  return true;
}

export function sameVisibleEdge(p: VisibleEdge, q: VisibleEdge): boolean {
  return (
    p.a === q.a &&
    p.b === q.b &&
    p.lifted === q.lifted &&
    p.colour === q.colour &&
    p.width === q.width &&
    p.label === q.label &&
    p.selected === q.selected &&
    sameMembers(p.members, q.members)
  );
}

/**
 * What has to change to turn `prev` into `next`. One pass over each
 * visible graph: cost is proportional to what is visible (plus the lifted
 * membership lists), never to what is hidden behind it.
 */
export function diffVisibleGraphs(prev: VisibleIndex, next: VisibleGraph): VisibleGraphDelta {
  const delta: VisibleGraphDelta = {
    nodes: { upsert: [], remove: [] },
    edges: { upsert: [], remove: [] },
  };

  const nodeIds = new Set<string>();
  for (const node of next.nodes) {
    nodeIds.add(node.id);
    const before = prev.nodes.get(node.id);
    if (!before || !sameVisibleNode(before, node)) delta.nodes.upsert.push(node);
  }
  for (const id of prev.nodes.keys()) if (!nodeIds.has(id)) delta.nodes.remove.push(id);

  const edgeIds = new Set<string>();
  for (const edge of next.edges) {
    edgeIds.add(edge.id);
    const before = prev.edges.get(edge.id);
    if (!before || !sameVisibleEdge(before, edge)) delta.edges.upsert.push(edge);
  }
  for (const id of prev.edges.keys()) if (!edgeIds.has(id)) delta.edges.remove.push(id);

  return delta;
}

export function isEmptyDelta(delta: VisibleGraphDelta): boolean {
  return (
    delta.nodes.upsert.length === 0 && delta.nodes.remove.length === 0 &&
    delta.edges.upsert.length === 0 && delta.edges.remove.length === 0
  );
}

// ---------------------------------------------------------------------------
// Per-graph index.
//
// Canonical graphs are immutable values, so everything derived from one
// alone (no collapse state, no styles) is computed once per Graph object
// and kept in a WeakMap. This is a memo of a pure function, not state: it
// is keyed by identity and dies with the graph.
// ---------------------------------------------------------------------------

interface GraphIndex {
  nodeById: Map<string, BudaNode>;
  childrenByParent: Map<string, string[]>;
  /** Display position of a container shown without children (lazy). */
  restingPosition: Map<string, Point>;
}

const indexCache = new WeakMap<Graph, GraphIndex>();

function indexOf(graph: Graph): GraphIndex {
  let index = indexCache.get(graph);
  if (!index) {
    const nodeById = new Map<string, BudaNode>();
    const childrenByParent = new Map<string, string[]>();
    for (const n of graph.nodes) nodeById.set(n.id, n);
    for (const n of graph.nodes) {
      if (n.parent === null) continue;
      const siblings = childrenByParent.get(n.parent);
      if (siblings) siblings.push(n.id);
      else childrenByParent.set(n.parent, [n.id]);
    }
    index = { nodeById, childrenByParent, restingPosition: new Map() };
    indexCache.set(graph, index);
  }
  return index;
}

/**
 * Where a node sits when it is drawn without children.
 *
 * A leaf sits at its own position. A container — collapsed, or with every
 * child hidden — sits at the centre of the bounding box of its descendant
 * leaves' positions. That is where Cytoscape draws the box while the
 * container is expanded, so collapsing shrinks it in place, and it makes
 * the position a function of canonical state alone: a container's own
 * `position` field is never used for display (it is not maintained while
 * the container is expanded).
 */
export function displayPosition(graph: Graph, nodeId: string): Point | null {
  const index = indexOf(graph);
  const node = index.nodeById.get(nodeId);
  if (!node) return null;
  if (!index.childrenByParent.has(nodeId)) return node.position;

  const cached = index.restingPosition.get(nodeId);
  if (cached) return cached;

  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const stack = [nodeId];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (seen.has(id)) continue; // defensive: a malformed parent cycle
    seen.add(id);
    const children = index.childrenByParent.get(id);
    if (children) {
      for (const c of children) stack.push(c);
    } else {
      const p = index.nodeById.get(id)!.position;
      if (p.x < x1) x1 = p.x;
      if (p.x > x2) x2 = p.x;
      if (p.y < y1) y1 = p.y;
      if (p.y > y2) y2 = p.y;
    }
  }
  const centre = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
  index.restingPosition.set(nodeId, centre);
  return centre;
}

/**
 * Write positions read from the canvas back into the canonical graph.
 *
 * `moved` maps node ids to the position each now has on the canvas. A leaf
 * takes the position. A container shown without children moves rigidly:
 * its whole subtree shifts by the distance the container moved from its
 * display position, so re-expanding it shows the subtree where the box was
 * put, with its internal arrangement intact.
 *
 * Returns the same Graph object when nothing moved.
 */
export function moveDisplayedNodes(graph: Graph, moved: ReadonlyMap<string, Point>): Graph {
  if (moved.size === 0) return graph;
  const index = indexOf(graph);
  const delta = new Map<string, Point>();
  for (const [id, pos] of moved) {
    const from = displayPosition(graph, id);
    if (!from) continue;
    const dx = pos.x - from.x, dy = pos.y - from.y;
    if (dx !== 0 || dy !== 0) delta.set(id, { x: dx, y: dy });
  }
  if (delta.size === 0) return graph;

  let changed = false;
  const nodes = graph.nodes.map((n) => {
    // The nearest moved ancestor-or-self decides.
    let cursor: BudaNode | undefined = n;
    let hops = 0;
    while (cursor && !moved.has(cursor.id) && hops++ < graph.nodes.length) {
      cursor = cursor.parent === null ? undefined : index.nodeById.get(cursor.parent);
    }
    const d = cursor ? delta.get(cursor.id) : undefined;
    if (!d) return n;
    changed = true;
    return { ...n, position: { x: n.position.x + d.x, y: n.position.y + d.y } };
  });
  return changed ? { ...graph, nodes } : graph;
}

// ---------------------------------------------------------------------------
// buildVisibleGraph
// ---------------------------------------------------------------------------

export function buildVisibleGraph(
  graph: Graph,
  appState: AppState,
  ruleHiddenNodeIds: Set<string> = new Set(),
  ruleHiddenEdgeIds: Set<string> = new Set(),
  styles: ReadonlyMap<string, CachedStyle> = new Map(),
): VisibleGraph {
  const { hiddenIds, liftedEdges, hiddenEdgeIds } = computeVisibility(
    graph, appState.collapsed, ruleHiddenNodeIds, ruleHiddenEdgeIds,
  );
  const index = indexOf(graph);

  // A node is on the canvas when it is not hidden and no ancestor is. The
  // second half only matters for rule-hidden containers: their descendants
  // are not in `hiddenIds`, but a hidden box hides what is inside it.
  const shown = new Map<string, number>(); // id -> depth, for visible nodes
  const depthOf = (id: string): number => {
    const known = shown.get(id);
    if (known !== undefined) return known;
    const node = index.nodeById.get(id);
    let depth = -1;
    if (node && !hiddenIds.has(id)) {
      if (node.parent === null) depth = 0;
      else {
        shown.set(id, -1); // guards against a parent cycle
        const parentDepth = depthOf(node.parent);
        depth = parentDepth < 0 ? -1 : parentDepth + 1;
      }
    }
    shown.set(id, depth);
    return depth;
  };

  const visibleNodes: BudaNode[] = [];
  const hasVisibleChild = new Set<string>();
  for (const n of graph.nodes) {
    if (depthOf(n.id) < 0) continue;
    visibleNodes.push(n);
    if (n.parent !== null) hasVisibleChild.add(n.parent);
  }
  // Parents before children. Array.sort is stable, so siblings keep graph order.
  visibleNodes.sort((p, q) => shown.get(p.id)! - shown.get(q.id)!);

  const packed = usesPackedLayout(graph);
  const nodes: VisibleNode[] = visibleNodes.map((n) => {
    const compound = hasVisibleChild.has(n.id);
    const style = styles.get(n.id);
    return {
      id: n.id,
      label: n.label,
      parent: n.parent,
      container: index.childrenByParent.has(n.id),
      compound,
      // Packed positions are filled in below, once every box is known.
      position: compound || packed ? null : displayPosition(graph, n.id),
      colour: style?.colour ?? DEFAULT_NODE_FILL,
      size: compound ? null : style?.size ?? null,
      selected: appState.selected.has(n.id),
      hovered: appState.hoveredId === n.id,
    };
  });

  if (packed) {
    // Lay out what is on the canvas, and only that: a collapsed container
    // is one box whatever it hides, so the picture stays compact and
    // legible however large the graph behind it is. Cost: one sort per
    // open container, over visible nodes only.
    const at = packTree(nodes.map((n) => ({
      id: n.id,
      label: n.label,
      parent: n.parent,
      open: n.compound,
      size: n.compound ? null : boxSize(n),
    })));
    for (const n of nodes) {
      if (!n.compound) n.position = at.get(n.id) ?? displayPosition(graph, n.id);
    }
  }

  const isShown = (id: string): boolean => (shown.get(id) ?? -1) >= 0;
  const edges: VisibleEdge[] = [];

  for (const e of graph.edges) {
    if (hiddenEdgeIds.has(e.id) || !isShown(e.a) || !isShown(e.b)) continue;
    const style = styles.get(e.id);
    edges.push({
      id: e.id,
      a: e.a,
      b: e.b,
      lifted: false,
      colour: style?.colour ?? null,
      width: style?.width ?? null,
      label: null,
      members: [e.id],
      selected: appState.selected.has(e.id),
    });
  }

  for (const lifted of liftedEdges) {
    if (!isShown(lifted.a) || !isShown(lifted.b)) continue;

    // Style inheritance (spec §4.6). Collect the computed colour / width of
    // every underlying canonical edge.
    //   - All agree → the single lifted edge inherits that value.
    //   - Disagree → two parallel dashed "stripe" edges in the most
    //     perceptually distinct palette pair (CIEDE2000), with a "⚠ <count>"
    //     badge on the primary (spec §11.5).
    const colours = new Set<string>();
    const widths = new Set<number>();
    for (const id of lifted.underlyingCanonicalIds) {
      const s = styles.get(id);
      if (s?.colour !== undefined) colours.add(s.colour);
      if (s?.width !== undefined) widths.add(s.width);
    }
    const base = {
      a: lifted.a,
      b: lifted.b,
      lifted: true,
      members: lifted.underlyingCanonicalIds,
    };

    if (colours.size >= 2 || widths.size >= 2) {
      const tokens: ColourToken[] = [...colours]
        .map((hex) => PALETTE_BY_HEX[hex])
        .filter((t): t is ColourToken => t !== undefined);
      const [tokA, tokB] = tokens.length >= 2
        ? mostDistinctPair(tokens)
        : [tokens[0] ?? "grey", tokens[0] ?? "grey"];
      // Widths: primary = max, stripe = min.
      const widthArr = [...widths];
      const primaryWidth = widthArr.length ? Math.max(...widthArr) : null;
      const stripeWidth = widthArr.length ? Math.min(...widthArr) : null;
      const stripeId = `${lifted.id}:stripe`;
      edges.push({
        ...base,
        id: lifted.id,
        colour: PALETTE[tokA],
        width: primaryWidth,
        label: `⚠ ${lifted.underlyingCanonicalIds.length}`,
        selected: appState.selected.has(lifted.id),
      });
      // Cytoscape bundles parallel edges, so the two render as offset curves.
      edges.push({
        ...base,
        id: stripeId,
        colour: PALETTE[tokB],
        width: stripeWidth,
        label: null,
        selected: appState.selected.has(stripeId),
      });
    } else {
      edges.push({
        ...base,
        id: lifted.id,
        colour: colours.size === 1 ? [...colours][0] : null,
        width: widths.size === 1 ? [...widths][0] : null,
        label: null,
        selected: appState.selected.has(lifted.id),
      });
    }
  }

  return { nodes, edges, layout: packed ? "packed" : "free" };
}

/** Outer size of a node drawn without children, as the stylesheet draws
 *  it: a rule-driven size or the default, plus a compound's padding when
 *  it is a container. */
function boxSize(node: VisibleNode): { width: number; height: number } {
  const width = node.size?.width ?? PACK.leafWidth;
  const height = node.size?.height ?? PACK.leafHeight;
  return node.container
    ? { width: width + 2 * PACK.padding, height: height + 2 * PACK.padding }
    : { width, height };
}
