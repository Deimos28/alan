import { describe, it, expect, beforeEach } from "vitest";
import {
  emptyGraph,
  defaultAppState,
  addNode,
  addEdge,
  isAncestorOf,
  deleteElements,
  createParentNode,
  moveNode,
  reparentNode,
  renameNode,
  copyElements,
  pasteElements,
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

  it("does not add an edge from a child to its parent", () => {
    const { graph: g1, nodeId: parent } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: child } = addNode(g1, { x: 1, y: 1 }, parent);
    const { graph: g3, edgeId } = addEdge(g2, child, parent);
    expect(edgeId).toBeNull();
    expect(g3.edges).toHaveLength(0);
  });

  it("does not add an edge from a parent to its child", () => {
    const { graph: g1, nodeId: parent } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: child } = addNode(g1, { x: 1, y: 1 }, parent);
    const { graph: g3, edgeId } = addEdge(g2, parent, child);
    expect(edgeId).toBeNull();
    expect(g3.edges).toHaveLength(0);
  });

  it("does not add an edge between a grandchild and its grandparent", () => {
    const { graph: g1, nodeId: gp } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: parent } = addNode(g1, { x: 1, y: 1 }, gp);
    const { graph: g3, nodeId: child } = addNode(g2, { x: 2, y: 2 }, parent);
    const { graph: g4, edgeId } = addEdge(g3, child, gp);
    expect(edgeId).toBeNull();
    expect(g4.edges).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// isAncestorOf
// ---------------------------------------------------------------------------

describe("isAncestorOf", () => {
  it("returns true for a direct parent", () => {
    const { graph: g1, nodeId: parent } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: child } = addNode(g1, { x: 1, y: 1 }, parent);
    expect(isAncestorOf(g2, parent, child)).toBe(true);
  });

  it("returns true for a grandparent", () => {
    const { graph: g1, nodeId: gp } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: parent } = addNode(g1, { x: 1, y: 1 }, gp);
    const { graph: g3, nodeId: child } = addNode(g2, { x: 2, y: 2 }, parent);
    expect(isAncestorOf(g3, gp, child)).toBe(true);
  });

  it("returns false for unrelated nodes", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 });
    expect(isAncestorOf(g2, a, b)).toBe(false);
  });

  it("returns false when child and parent are swapped (descendant is not ancestor)", () => {
    const { graph: g1, nodeId: parent } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: child } = addNode(g1, { x: 1, y: 1 }, parent);
    expect(isAncestorOf(g2, child, parent)).toBe(false);
  });

  it("returns false for siblings", () => {
    const { graph: g1, nodeId: parent } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: a } = addNode(g1, { x: 1, y: 1 }, parent);
    const { graph: g3, nodeId: b } = addNode(g2, { x: 2, y: 2 }, parent);
    expect(isAncestorOf(g3, a, b)).toBe(false);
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
    const g4 = deleteElements(g3, new Set([edgeId!]));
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

// ---------------------------------------------------------------------------
// createParentNode
// ---------------------------------------------------------------------------

describe("createParentNode", () => {
  it("creates a new parent for the selected nodes", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    const { graph: g2, nodeId: b } = addNode(g1, { x: 10, y: 20 }, null, "B");

    const { graph: g3, parentId } = createParentNode(g2, new Set([a, b]));
    expect(parentId).not.toBeNull();

    const parent = g3.nodes.find((node) => node.id === parentId)!;
    expect(parent.parent).toBeNull();
    expect(g3.nodes.find((node) => node.id === a)?.parent).toBe(parentId);
    expect(g3.nodes.find((node) => node.id === b)?.parent).toBe(parentId);
  });

  it("refuses to group nodes with different parents", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    const { graph: g2, nodeId: root } = addNode(g1, { x: 50, y: 0 }, null, "Root");
    const { graph: g3, nodeId: child } = addNode(g2, { x: 60, y: 10 }, root, "Child");

    const result = createParentNode(g3, new Set([a, child]));
    expect(result.parentId).toBeNull();
    expect(result.graph).toBe(g3);
  });

  it("preserves a shared existing parent when grouping siblings", () => {
    const { graph: g1, nodeId: root } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "Root");
    const { graph: g2, nodeId: a } = addNode(g1, { x: 0, y: 0 }, root, "A");
    const { graph: g3, nodeId: b } = addNode(g2, { x: 10, y: 0 }, root, "B");

    const { graph: g4, parentId } = createParentNode(g3, new Set([a, b]));
    expect(g4.nodes.find((node) => node.id === parentId)?.parent).toBe(root);
  });

  it("ignores descendants of another selected node", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    const { graph: g2, nodeId: child } = addNode(g1, { x: 10, y: 10 }, a, "Child");
    const { graph: g3, nodeId: b } = addNode(g2, { x: 20, y: 20 }, null, "B");

    const { graph: g4, parentId } = createParentNode(g3, new Set([a, child, b]));
    expect(g4.nodes.find((node) => node.id === a)?.parent).toBe(parentId);
    expect(g4.nodes.find((node) => node.id === child)?.parent).toBe(a);
    expect(g4.nodes.find((node) => node.id === b)?.parent).toBe(parentId);
  });

  it("returns null when no selected ids match nodes", () => {
    const { graph: g1 } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    const result = createParentNode(g1, new Set(["ghost"]));
    expect(result.parentId).toBeNull();
    expect(result.graph).toBe(g1);
  });
});

// ---------------------------------------------------------------------------
// renameNode
// ---------------------------------------------------------------------------

describe("renameNode", () => {
  it("updates the label of the target node", () => {
    const { graph: g1, nodeId } = addNode(emptyGraph(), { x: 0, y: 0 });
    const g2 = renameNode(g1, nodeId, "New name");
    expect(g2.nodes[0].label).toBe("New name");
  });

  it("does not affect other nodes", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 });
    const g3 = renameNode(g2, a, "Renamed");
    expect(g3.nodes.find((n) => n.id === b)!.label).toMatch(/^Node /);
  });

  it("does not mutate the input graph", () => {
    const { graph: g1, nodeId } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "Original");
    renameNode(g1, nodeId, "Changed");
    expect(g1.nodes[0].label).toBe("Original");
  });
});

// ---------------------------------------------------------------------------
// reparentNode
// ---------------------------------------------------------------------------

describe("reparentNode", () => {
  it("sets a new parent", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 });
    const g3 = reparentNode(g2, b, a);
    expect(g3.nodes.find((n) => n.id === b)!.parent).toBe(a);
  });

  it("can reparent to null (make root)", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 }, a);
    const g3 = reparentNode(g2, b, null);
    expect(g3.nodes.find((n) => n.id === b)!.parent).toBeNull();
  });

  it("ignores reparent onto self", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const g2 = reparentNode(g1, a, a);
    expect(g2.nodes[0].parent).toBeNull();
  });

  it("ignores reparent onto a descendant (cycle prevention)", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 }, a);
    const g3 = reparentNode(g2, a, b);
    expect(g3.nodes.find((n) => n.id === a)!.parent).toBeNull();
  });

  it("does not mutate the input graph", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 });
    reparentNode(g2, b, a);
    expect(g2.nodes.find((n) => n.id === b)!.parent).toBeNull();
  });
});

  it("reparents multiple nodes to the same target in sequence", () => {
    // Simulates the multi-selection drag-to-reparent: loop over selected nodes
    // and call reparentNode for each one.
    const { graph: g1, nodeId: target } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: a } = addNode(g1, { x: 10, y: 0 });
    const { graph: g3, nodeId: b } = addNode(g2, { x: 20, y: 0 });
    const selected = [a, b];
    const result = selected.reduce((g, id) => reparentNode(g, id, target), g3);
    expect(result.nodes.find((n) => n.id === a)!.parent).toBe(target);
    expect(result.nodes.find((n) => n.id === b)!.parent).toBe(target);
  });

// ---------------------------------------------------------------------------
// copyElements
// ---------------------------------------------------------------------------

describe("copyElements", () => {
  it("captures the selected nodes", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2 } = addNode(g1, { x: 1, y: 1 });
    const cb = copyElements(g2, new Set([a]));
    expect(cb.nodes).toHaveLength(1);
    expect(cb.nodes[0].id).toBe(a);
  });

  it("includes edges with both endpoints in the selection", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 });
    const { graph: g3 } = addEdge(g2, a, b);
    const cb = copyElements(g3, new Set([a, b]));
    expect(cb.edges).toHaveLength(1);
  });

  it("excludes edges that cross outside the selection", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 });
    const { graph: g3 } = addEdge(g2, a, b);
    const cb = copyElements(g3, new Set([a]));
    expect(cb.edges).toHaveLength(0);
  });

  it("does not mutate the graph", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    copyElements(g1, new Set([a]));
    expect(g1.nodes).toHaveLength(1);
  });

  it("captures descendants transitively (cut/paste preserves the subtree)", () => {
    // parent → child → grandchild; select parent only
    const { graph: g1, nodeId: parent } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: child } = addNode(g1, { x: 10, y: 10 }, parent);
    const { graph: g3, nodeId: grand } = addNode(g2, { x: 20, y: 20 }, child);

    const cb = copyElements(g3, new Set([parent]));
    const ids = cb.nodes.map(n => n.id).sort();
    expect(ids).toEqual([parent, child, grand].sort());
  });

  it("captures edges between descendants of the selected subtree", () => {
    // parent has two children with an edge between them; select parent only
    const { graph: g1, nodeId: parent } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: a } = addNode(g1, { x: 10, y: 10 }, parent);
    const { graph: g3, nodeId: b } = addNode(g2, { x: 20, y: 20 }, parent);
    const { graph: g4 } = addEdge(g3, a, b);

    const cb = copyElements(g4, new Set([parent]));
    expect(cb.edges).toHaveLength(1);
  });

  it("excludes edges that cross outside the selected subtree", () => {
    // parent → child, and child → outsider (not selected)
    const { graph: g1, nodeId: parent } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: child } = addNode(g1, { x: 10, y: 10 }, parent);
    const { graph: g3, nodeId: outsider } = addNode(g2, { x: 50, y: 50 });
    const { graph: g4 } = addEdge(g3, child, outsider);

    const cb = copyElements(g4, new Set([parent]));
    expect(cb.edges).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// pasteElements
// ---------------------------------------------------------------------------

describe("pasteElements", () => {
  it("adds pasted nodes to the graph", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const cb = copyElements(g1, new Set([a]));
    const g2 = pasteElements(g1, cb);
    expect(g2.nodes).toHaveLength(2);
  });

  it("assigns fresh ids to pasted nodes", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const cb = copyElements(g1, new Set([a]));
    const g2 = pasteElements(g1, cb);
    expect(g2.nodes[1].id).not.toBe(a);
  });

  it("offsets pasted node positions by 20px", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 10, y: 30 });
    const cb = copyElements(g1, new Set([a]));
    const g2 = pasteElements(g1, cb);
    expect(g2.nodes[1].position).toEqual({ x: 30, y: 50 });
  });

  it("remaps edge endpoints to the new node ids", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 1 });
    const { graph: g3 } = addEdge(g2, a, b);
    const cb = copyElements(g3, new Set([a, b]));
    const g4 = pasteElements(g3, cb);
    const pastedEdge = g4.edges[1];
    const pastedIds = new Set(g4.nodes.slice(2).map((n) => n.id));
    expect(pastedIds.has(pastedEdge.source)).toBe(true);
    expect(pastedIds.has(pastedEdge.target)).toBe(true);
  });

  it("remaps parent references within the clipboard", () => {
    const { graph: g1, nodeId: parent } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: child } = addNode(g1, { x: 1, y: 1 }, parent);
    const cb = copyElements(g2, new Set([parent, child]));
    const g3 = pasteElements(g2, cb);
    const pastedChild = g3.nodes[3];
    const pastedParent = g3.nodes[2];
    expect(pastedChild.parent).toBe(pastedParent.id);
  });

  it("cut/paste round-trip preserves a multi-level subtree", () => {
    // parent → child → grandchild. Select parent only (cut gesture) and paste.
    // The pasted subtree must have the same shape: 1 root, 1 mid, 1 leaf.
    const { graph: g1, nodeId: parent } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: child } = addNode(g1, { x: 10, y: 10 }, parent);
    const { graph: g3 } = addNode(g2, { x: 20, y: 20 }, child);

    const cb = copyElements(g3, new Set([parent]));
    const g4 = pasteElements(g3, cb);

    // Three new nodes appended after the original three.
    expect(g4.nodes).toHaveLength(6);
    const pasted = g4.nodes.slice(3);
    const pastedIds = new Set(pasted.map((n) => n.id));

    const pastedRoots = pasted.filter((n) => n.parent === null);
    expect(pastedRoots).toHaveLength(1);
    // Every non-root pasted node's parent is another pasted node.
    for (const n of pasted) {
      if (n.parent !== null) {
        expect(pastedIds.has(n.parent)).toBe(true);
      }
    }
    // Parent chain walks 3 levels deep.
    const pastedParent = pastedRoots[0];
    const pastedChild = pasted.find((n) => n.parent === pastedParent.id)!;
    const pastedGrand = pasted.find((n) => n.parent === pastedChild.id)!;
    expect(pastedGrand).toBeDefined();
  });

  it("sets parent to null when the parent is outside the clipboard", () => {
    const { graph: g1, nodeId: parent } = addNode(emptyGraph(), { x: 0, y: 0 });
    const { graph: g2, nodeId: child } = addNode(g1, { x: 1, y: 1 }, parent);
    // Only copy the child, not its parent.
    const cb = copyElements(g2, new Set([child]));
    const g3 = pasteElements(g2, cb);
    const pastedChild = g3.nodes[2];
    expect(pastedChild.parent).toBeNull();
  });

  it("does not mutate the input graph", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 });
    const cb = copyElements(g1, new Set([a]));
    pasteElements(g1, cb);
    expect(g1.nodes).toHaveLength(1);
  });
});
