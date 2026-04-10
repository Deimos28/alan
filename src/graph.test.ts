import { describe, it, expect, beforeEach } from "vitest";
import {
  emptyGraph,
  defaultAppState,
  addNode,
  addEdge,
  deleteElements,
  moveNode,
  _resetIdCounter,
} from "./graph";

beforeEach(() => {
  _resetIdCounter();
});

// ---------------------------------------------------------------------------
// emptyGraph
// ---------------------------------------------------------------------------

describe("emptyGraph", () => {
  it("returns a graph with no nodes or edges", () => {
    const g = emptyGraph();
    expect(g.nodes).toHaveLength(0);
    expect(g.edges).toHaveLength(0);
  });

  it("returns a fresh object each call", () => {
    const a = emptyGraph();
    const b = emptyGraph();
    expect(a).not.toBe(b);
  });
});

// ---------------------------------------------------------------------------
// defaultAppState
// ---------------------------------------------------------------------------

describe("defaultAppState", () => {
  it("returns empty collapsed and selected sets", () => {
    const s = defaultAppState();
    expect(s.collapsed.size).toBe(0);
    expect(s.selected.size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// addNode
// ---------------------------------------------------------------------------

describe("addNode", () => {
  it("adds a node to an empty graph", () => {
    const { graph } = addNode(emptyGraph(), { x: 100, y: 200 });
    expect(graph.nodes).toHaveLength(1);
    expect(graph.edges).toHaveLength(0);
  });

  it("stores the correct position", () => {
    const { graph } = addNode(emptyGraph(), { x: 42, y: 99 });
    expect(graph.nodes[0].position).toEqual({ x: 42, y: 99 });
  });

  it("defaults parent to null (root node)", () => {
    const { graph } = addNode(emptyGraph(), { x: 0, y: 0 });
    expect(graph.nodes[0].parent).toBeNull();
  });

  it("accepts an explicit parent", () => {
    const { graph: g1, nodeId: parentId } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2 } = addNode(g1, { x: 10, y: 10 }, parentId);
    expect(g2.nodes[1].parent).toBe(parentId);
  });

  it("uses the provided label", () => {
    const { graph } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "My Label");
    expect(graph.nodes[0].label).toBe("My Label");
  });

  it("generates a default label when none is provided", () => {
    const { graph } = addNode(emptyGraph(), { x: 0, y: 0 });
    expect(graph.nodes[0].label).toMatch(/^Node n\d+$/);
  });

  it("sets the default color to grey", () => {
    const { graph } = addNode(emptyGraph(), { x: 0, y: 0 });
    expect(graph.nodes[0].color).toBe("#9ca3af");
  });

  it("marks the node as an annotation", () => {
    const { graph } = addNode(emptyGraph(), { x: 0, y: 0 });
    expect(graph.nodes[0].annotation).toBe(true);
  });

  it("returns the new node's id", () => {
    const { graph, nodeId } = addNode(emptyGraph(), { x: 0, y: 0 });
    expect(graph.nodes[0].id).toBe(nodeId);
  });

  it("does not mutate the input graph", () => {
    const original = emptyGraph();
    addNode(original, { x: 0, y: 0 });
    expect(original.nodes).toHaveLength(0);
  });

  it("preserves existing nodes", () => {
    const { graph: g1 } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2 } = addNode(g1, { x: 1, y: 1 });
    expect(g2.nodes).toHaveLength(2);
  });

  it("assigns unique ids across successive calls", () => {
    const { graph: g1, nodeId: id1 } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { nodeId: id2 } = addNode(g1, { x: 1, y: 1 });
    expect(id1).not.toBe(id2);
  });
});

// ---------------------------------------------------------------------------
// addEdge
// ---------------------------------------------------------------------------

describe("addEdge", () => {
  it("adds an edge between two nodes", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 });
    const { graph: g3 } = addEdge(g2, a, b);
    expect(g3.edges).toHaveLength(1);
    expect(g3.edges[0].source).toBe(a);
    expect(g3.edges[0].target).toBe(b);
  });

  it("returns the new edge's id", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 });
    const { graph: g3, edgeId } = addEdge(g2, a, b);
    expect(g3.edges[0].id).toBe(edgeId);
  });

  it("does not mutate the input graph", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 });
    addEdge(g2, a, b);
    expect(g2.edges).toHaveLength(0);
  });

  it("preserves existing edges", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 });
    const { graph: g3, nodeId: c } = addNode(g2, { x: 2, y: 2 });
    const { graph: g4 } = addEdge(g3, a, b);
    const { graph: g5 } = addEdge(g4, b, c);
    expect(g5.edges).toHaveLength(2);
  });

  it("preserves existing nodes", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 });
    const { graph: g3 } = addEdge(g2, a, b);
    expect(g3.nodes).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// deleteElements
// ---------------------------------------------------------------------------

describe("deleteElements", () => {
  it("deletes a selected node", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const g2 = deleteElements(g1, new Set([a]));
    expect(g2.nodes).toHaveLength(0);
  });

  it("deletes a selected edge", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 });
    const { graph: g3, edgeId } = addEdge(g2, a, b);
    const g4 = deleteElements(g3, new Set([edgeId]));
    expect(g4.edges).toHaveLength(0);
    expect(g4.nodes).toHaveLength(2);
  });

  it("removes edges connected to a deleted node", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 });
    const { graph: g3 } = addEdge(g2, a, b);
    const g4 = deleteElements(g3, new Set([a]));
    expect(g4.edges).toHaveLength(0);
  });

  it("deletes descendant nodes when a parent is deleted", () => {
    const { graph: g1, nodeId: parent } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2 } = addNode(g1, { x: 1, y: 1 }, parent);
    const g3 = deleteElements(g2, new Set([parent]));
    expect(g3.nodes).toHaveLength(0);
  });

  it("removes edges connected to deleted descendants", () => {
    const { graph: g1, nodeId: parent } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: child } = addNode(g1, { x: 1, y: 1 }, parent);
    const { graph: g3, nodeId: other } = addNode(g2, { x: 2, y: 2 });
    const { graph: g4 } = addEdge(g3, child, other);
    const g5 = deleteElements(g4, new Set([parent]));
    expect(g5.nodes).toHaveLength(1);
    expect(g5.edges).toHaveLength(0);
  });

  it("does not mutate the input graph", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    deleteElements(g1, new Set([a]));
    expect(g1.nodes).toHaveLength(1);
  });

  it("leaves unselected nodes and edges untouched", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 });
    const { graph: g3 } = addEdge(g2, a, b);
    const g4 = deleteElements(g3, new Set([a]));
    expect(g4.nodes).toHaveLength(1);
    expect(g4.nodes[0].id).toBe(b);
  });

  it("is a no-op on an empty selection", () => {
    const { graph: g1 } = addNode(emptyGraph(), { x: 0, y: 0 });
    const g2 = deleteElements(g1, new Set());
    expect(g2.nodes).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// moveNode
// ---------------------------------------------------------------------------

describe("moveNode", () => {
  it("updates the position of the target node", () => {
    const { graph: g1, nodeId } = addNode(emptyGraph(), { x: 0, y: 0 });
    const g2 = moveNode(g1, nodeId, { x: 42, y: 99 });
    expect(g2.nodes[0].position).toEqual({ x: 42, y: 99 });
  });

  it("does not affect other nodes", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 10, y: 10 });
    const g3 = moveNode(g2, a, { x: 99, y: 99 });
    expect(g3.nodes.find((n) => n.id === b)!.position).toEqual({ x: 10, y: 10 });
  });

  it("does not mutate the input graph", () => {
    const { graph: g1, nodeId } = addNode(emptyGraph(), { x: 0, y: 0 });
    moveNode(g1, nodeId, { x: 99, y: 99 });
    expect(g1.nodes[0].position).toEqual({ x: 0, y: 0 });
  });
});
