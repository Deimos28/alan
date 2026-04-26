// ---------------------------------------------------------------------------
// Canonical Graph — the single source of truth.
// All mutations go through this module. Cytoscape never owns data.
// ---------------------------------------------------------------------------

import { emptyViewRuleSets, type ViewRuleSets, type ManualOverrides } from "./styling";

export interface BudaNode {
  id: string;
  label: string;
  parent: string | null; // null = root node
  sourceRowId: string | null; // stable raw-data row identity for leaf-derived nodes
  position: { x: number; y: number };
  annotation: boolean; // true = user-created, not derived from source data
}

/**
 * Edges in ALAN are undirected. We store each edge as a pair of node IDs
 * named `a` and `b`; the order is incidental (it reflects creation order,
 * usually source-first from CSV import or click order in the UI), and no
 * downstream code is allowed to attach semantic meaning to a-vs-b.
 *
 * The names match the predicate language: edge predicates reference the two
 * endpoints as `a.foo` and `b.foo`, evaluated symmetrically as `f(a,b) ∨
 * f(b,a)` so authors don't need to think about which one is which.
 *
 * Cytoscape's API requires `source`/`target`. The renderer is the single
 * translation point that maps `(edge.a, edge.b)` → `{source, target}` when
 * adding edges to the cy instance. No other file uses those names.
 */
export interface BudaEdge {
  id: string;
  a: string; // node id
  b: string; // node id
}

export interface Graph {
  nodes: BudaNode[];
  edges: BudaEdge[];
  nextId: number;
}

// ---------------------------------------------------------------------------
// AppState — ephemeral UI state, separate from graph data.
// ---------------------------------------------------------------------------

export interface AppState {
  collapsed: Set<string>; // node ids that are currently collapsed
  selected: Set<string>;  // node ids / edge ids that are selected
  hoveredId: string | null;
}

// ---------------------------------------------------------------------------
// View — a named combination of projection, layout, collapsed state, and
// viewport. Multiple views can coexist against the same raw data source.
// ---------------------------------------------------------------------------

export interface View {
  id: string;
  name: string;
  /** Hierarchy column names that build the graph. */
  projection: string[];
  /** Node positions and edge structure — independently laid out per view. */
  graph: Graph;
  /** Collapsed-node snapshot restored when switching back to this view. */
  savedCollapsed: Set<string>;
  /** Cytoscape viewport snapshot restored when switching back to this view. */
  viewport: { x: number; y: number; zoom: number };
  /** Rule sets controlling computed visual styles for this view. */
  ruleSets: ViewRuleSets;
  /** Per-element manual overrides applied after rule evaluation. */
  manualOverrides: ManualOverrides;
}

export function createView(name: string, projection: string[], graph: Graph): View {
  return {
    id: crypto.randomUUID(),
    name,
    projection,
    graph,
    savedCollapsed: new Set(),
    viewport: { x: 0, y: 0, zoom: 1 },
    ruleSets: emptyViewRuleSets(),
    manualOverrides: {},
  };
}

// ---------------------------------------------------------------------------
// Graph factory
// ---------------------------------------------------------------------------

export function emptyGraph(): Graph {
  return { nodes: [], edges: [], nextId: 1 };
}

export function defaultAppState(): AppState {
  return { collapsed: new Set(), selected: new Set(), hoveredId: null };
}

// ---------------------------------------------------------------------------
// Graph operations — pure functions that return a new Graph.
// ---------------------------------------------------------------------------

/** No-op kept for test compatibility — nextId now lives in Graph state. */
export function _resetIdCounter(nextId = 1): void {
  void nextId;
}

/**
 * Returns true if `candidateAncestor` is a strict ancestor of `nodeId`
 * (i.e. appears somewhere in the parent chain above `nodeId`).
 */
export function isAncestorOf(graph: Graph, candidateAncestor: string, nodeId: string): boolean {
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  let current = nodeMap.get(nodeId)?.parent ?? null;
  while (current !== null) {
    if (current === candidateAncestor) return true;
    current = nodeMap.get(current)?.parent ?? null;
  }
  return false;
}

export function addEdge(
  graph: Graph,
  a: string,
  b: string,
): { graph: Graph; edgeId: string | null } {
  // Disallow edges between a node and any of its ancestors/descendants.
  if (isAncestorOf(graph, a, b) || isAncestorOf(graph, b, a)) {
    return { graph, edgeId: null };
  }
  const id = `n${graph.nextId}`;
  const edge: BudaEdge = { id, a, b };
  return {
    graph: { ...graph, nextId: graph.nextId + 1, edges: [...graph.edges, edge] },
    edgeId: id,
  };
}

/**
 * Delete all elements whose ids are in `selectedIds` (nodes or edges).
 * Deleting a node also deletes its entire descendant subtree and any edges
 * that touch any removed node.
 */
export function deleteElements(graph: Graph, selectedIds: Set<string>): Graph {
  const selectedNodeIds = new Set(
    graph.nodes.filter((n) => selectedIds.has(n.id)).map((n) => n.id)
  );

  // Expand to include all descendants.
  const removedNodeIds = new Set(selectedNodeIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of graph.nodes) {
      if (node.parent !== null && removedNodeIds.has(node.parent) && !removedNodeIds.has(node.id)) {
        removedNodeIds.add(node.id);
        changed = true;
      }
    }
  }

  const nodes = graph.nodes.filter((n) => !removedNodeIds.has(n.id));
  const edges = graph.edges.filter(
    (e) =>
      !selectedIds.has(e.id) &&
      !removedNodeIds.has(e.a) &&
      !removedNodeIds.has(e.b)
  );

  return { ...graph, nodes, edges };
}

/**
 * Change a node's parent. Guards against cycles (dropping onto self or a descendant).
 * Does not track sibling order — new parent is set, position in siblings is undefined.
 */
export function renameNode(graph: Graph, nodeId: string, label: string): Graph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) => n.id === nodeId ? { ...n, label } : n),
  };
}

export function reparentNode(
  graph: Graph,
  nodeId: string,
  newParentId: string | null,
): Graph {
  if (newParentId === nodeId) return graph;

  // Collect all descendants of nodeId to prevent cycles.
  const subtree = new Set([nodeId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of graph.nodes) {
      if (n.parent !== null && subtree.has(n.parent) && !subtree.has(n.id)) {
        subtree.add(n.id);
        changed = true;
      }
    }
  }
  if (newParentId !== null && subtree.has(newParentId)) return graph;

  return {
    ...graph,
    nodes: graph.nodes.map((n) =>
      n.id === nodeId ? { ...n, parent: newParentId } : n
    ),
  };
}

export function moveNode(
  graph: Graph,
  nodeId: string,
  position: { x: number; y: number },
): Graph {
  const movedNode = graph.nodes.find((n) => n.id === nodeId);
  if (!movedNode) return graph;
  const dx = position.x - movedNode.position.x;
  const dy = position.y - movedNode.position.y;

  // Collect all descendants so they move with the parent.
  const subtree = new Set([nodeId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of graph.nodes) {
      if (n.parent !== null && subtree.has(n.parent) && !subtree.has(n.id)) {
        subtree.add(n.id);
        changed = true;
      }
    }
  }

  return {
    ...graph,
    nodes: graph.nodes.map((n) =>
      subtree.has(n.id)
        ? { ...n, position: { x: n.position.x + dx, y: n.position.y + dy } }
        : n
    ),
  };
}

/**
 * Create a new parent node and reparent the selected top-level nodes under it.
 * Grouping is only valid when every selected top-level node already shares the
 * same parent. Descendants of another selected node are ignored because they
 * move with their selected ancestor.
 */
export function createParentNode(
  graph: Graph,
  selectedIds: Set<string>,
): { graph: Graph; parentId: string | null } {
  const selectedNodes = graph.nodes.filter((node) => selectedIds.has(node.id));
  if (selectedNodes.length === 0) return { graph, parentId: null };

  const selectedNodeIds = new Set(selectedNodes.map((node) => node.id));
  const topLevelSelected = selectedNodes.filter((node) => {
    let ancestorId = node.parent;
    while (ancestorId !== null) {
      if (selectedNodeIds.has(ancestorId)) return false;
      ancestorId = graph.nodes.find((candidate) => candidate.id === ancestorId)?.parent ?? null;
    }
    return true;
  });
  if (topLevelSelected.length === 0) return { graph, parentId: null };

  const distinctParents = new Set(topLevelSelected.map((node) => node.parent));
  if (distinctParents.size !== 1) return { graph, parentId: null };
  const parent = topLevelSelected[0]?.parent ?? null;
  const avgX = topLevelSelected.reduce((sum, node) => sum + node.position.x, 0) / topLevelSelected.length;
  const avgY = topLevelSelected.reduce((sum, node) => sum + node.position.y, 0) / topLevelSelected.length;

  const added = addNode(graph, { x: avgX, y: avgY }, parent);
  const parentId = added.nodeId;
  const groupedGraph = topLevelSelected.reduce(
    (currentGraph, node) => reparentNode(currentGraph, node.id, parentId),
    added.graph,
  );

  return { graph: groupedGraph, parentId };
}

// ---------------------------------------------------------------------------
// Clipboard — ephemeral, never persisted.
// ---------------------------------------------------------------------------

export interface Clipboard {
  nodes: BudaNode[];
  edges: BudaEdge[]; // only edges with both endpoints inside the clipboard
}

const PASTE_OFFSET = 20; // px

/**
 * Capture the selected nodes, their entire subtrees (transitive descendants),
 * and any edges whose endpoints are both within the captured set.
 *
 * Subtree expansion mirrors `deleteElements`: cut (copy + delete) is now
 * symmetric — whatever delete would remove is exactly what copy captures.
 * Without this, cutting a parent loses its children on paste.
 */
export function copyElements(graph: Graph, selectedIds: Set<string>): Clipboard {
  const captured = new Set(
    graph.nodes.filter((n) => selectedIds.has(n.id)).map((n) => n.id),
  );
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of graph.nodes) {
      if (node.parent !== null && captured.has(node.parent) && !captured.has(node.id)) {
        captured.add(node.id);
        changed = true;
      }
    }
  }
  const nodes = graph.nodes.filter((n) => captured.has(n.id));
  const edges = graph.edges.filter(
    (e) => captured.has(e.a) && captured.has(e.b),
  );
  return { nodes, edges };
}

/**
 * Paste clipboard contents into the graph.
 * Each node and edge receives a fresh ID. Parent references that point to
 * another node in the clipboard are remapped; those pointing outside become null.
 * All positions are offset by PASTE_OFFSET.
 */
export function pasteElements(graph: Graph, clipboard: Clipboard): Graph {
  let nextId = graph.nextId;
  const idMap = new Map<string, string>();
  for (const node of clipboard.nodes) {
    idMap.set(node.id, `n${nextId++}`);
  }

  const newNodes: BudaNode[] = clipboard.nodes.map((n) => ({
    ...n,
    id: idMap.get(n.id)!,
    parent: n.parent !== null && idMap.has(n.parent) ? idMap.get(n.parent)! : null,
    position: { x: n.position.x + PASTE_OFFSET, y: n.position.y + PASTE_OFFSET },
  }));

  const newEdges: BudaEdge[] = clipboard.edges.map((e) => ({
    id: `n${nextId++}`,
    a: idMap.get(e.a)!,
    b: idMap.get(e.b)!,
  }));

  return {
    ...graph,
    nextId,
    nodes: [...graph.nodes, ...newNodes],
    edges: [...graph.edges, ...newEdges],
  };
}

export function addNode(
  graph: Graph,
  position: { x: number; y: number },
  parent: string | null = null,
  label?: string
): { graph: Graph; nodeId: string } {
  const id = `n${graph.nextId}`;
  const node: BudaNode = {
    id,
    label: label ?? `Node ${id}`,
    parent,
    sourceRowId: null,
    position,
    annotation: true,
  };
  return {
    graph: { ...graph, nextId: graph.nextId + 1, nodes: [...graph.nodes, node] },
    nodeId: id,
  };
}
