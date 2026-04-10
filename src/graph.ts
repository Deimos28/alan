// ---------------------------------------------------------------------------
// Canonical Graph — the single source of truth.
// All mutations go through this module. Cytoscape never owns data.
// ---------------------------------------------------------------------------

export interface BudaNode {
  id: string;
  label: string;
  parent: string | null; // null = root node
  color: string;
  position: { x: number; y: number };
  annotation: boolean; // true = user-created, not derived from source data
}

export interface BudaEdge {
  id: string;
  source: string; // node id
  target: string; // node id
}

export interface Graph {
  nodes: BudaNode[];
  edges: BudaEdge[];
}

// ---------------------------------------------------------------------------
// AppState — ephemeral UI state, separate from graph data.
// ---------------------------------------------------------------------------

export interface AppState {
  collapsed: Set<string>; // node ids that are currently collapsed
  selected: Set<string>; // node ids / edge ids that are selected
}

// ---------------------------------------------------------------------------
// Graph factory
// ---------------------------------------------------------------------------

export function emptyGraph(): Graph {
  return { nodes: [], edges: [] };
}

export function defaultAppState(): AppState {
  return { collapsed: new Set(), selected: new Set() };
}

// ---------------------------------------------------------------------------
// Graph operations — pure functions that return a new Graph.
// ---------------------------------------------------------------------------

let _nextId = 1;
function newId(): string {
  return `n${_nextId++}`;
}

/** Reset the ID counter. Exposed for test isolation only. */
export function _resetIdCounter(value = 1): void {
  _nextId = value;
}

export function addEdge(
  graph: Graph,
  source: string,
  target: string,
): { graph: Graph; edgeId: string } {
  const id = newId();
  const edge: BudaEdge = { id, source, target };
  return {
    graph: { ...graph, edges: [...graph.edges, edge] },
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
      !removedNodeIds.has(e.source) &&
      !removedNodeIds.has(e.target)
  );

  return { nodes, edges };
}

export function moveNode(
  graph: Graph,
  nodeId: string,
  position: { x: number; y: number },
): Graph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) =>
      n.id === nodeId ? { ...n, position } : n
    ),
  };
}

export function addNode(
  graph: Graph,
  position: { x: number; y: number },
  parent: string | null = null,
  label?: string
): { graph: Graph; nodeId: string } {
  const id = newId();
  const node: BudaNode = {
    id,
    label: label ?? `Node ${id}`,
    parent,
    color: "#9ca3af", // grey-400 — default
    position,
    annotation: true,
  };
  return {
    graph: { ...graph, nodes: [...graph.nodes, node] },
    nodeId: id,
  };
}
