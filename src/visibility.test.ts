import { describe, it, expect } from "vitest";
import { computeHiddenIds, getVisibleProxy, computeLiftedEdges, computeVisibility } from "./visibility";
import type { BudaNode, BudaEdge } from "./graph";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function node(id: string, parent: string | null = null): BudaNode {
  return { id, label: id, parent, sourceRowId: null, position: { x: 0, y: 0 }, annotation: true };
}

function edge(id: string, source: string, target: string): BudaEdge {
  return { id, source, target };
}

// ---------------------------------------------------------------------------
// computeHiddenIds
// ---------------------------------------------------------------------------

describe("computeHiddenIds", () => {
  it("returns empty set when nothing is collapsed", () => {
    const nodes = [node("a"), node("b", "a")];
    expect(computeHiddenIds(nodes, new Set()).size).toBe(0);
  });

  it("hides direct children of a collapsed node", () => {
    const nodes = [node("a"), node("b", "a"), node("c", "a")];
    const hidden = computeHiddenIds(nodes, new Set(["a"]));
    expect(hidden.has("b")).toBe(true);
    expect(hidden.has("c")).toBe(true);
  });

  it("hides grandchildren transitively", () => {
    const nodes = [node("a"), node("b", "a"), node("c", "b")];
    const hidden = computeHiddenIds(nodes, new Set(["a"]));
    expect(hidden.has("b")).toBe(true);
    expect(hidden.has("c")).toBe(true);
  });

  it("does not hide the collapsed node itself", () => {
    const nodes = [node("a"), node("b", "a")];
    const hidden = computeHiddenIds(nodes, new Set(["a"]));
    expect(hidden.has("a")).toBe(false);
  });

  it("does not hide unrelated nodes", () => {
    const nodes = [node("a"), node("b", "a"), node("x")];
    const hidden = computeHiddenIds(nodes, new Set(["a"]));
    expect(hidden.has("x")).toBe(false);
  });

  it("handles multiple independently collapsed subtrees", () => {
    const nodes = [node("a"), node("b", "a"), node("x"), node("y", "x")];
    const hidden = computeHiddenIds(nodes, new Set(["a", "x"]));
    expect(hidden.has("b")).toBe(true);
    expect(hidden.has("y")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// getVisibleProxy
// ---------------------------------------------------------------------------

describe("getVisibleProxy", () => {
  it("returns the node itself when it is visible", () => {
    const nodes = [node("a"), node("b", "a")];
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    expect(getVisibleProxy("b", nodeMap, new Set())).toBe("b");
  });

  it("returns the collapsed ancestor when the node is hidden", () => {
    const nodes = [node("a"), node("b", "a"), node("c", "b")];
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    // a is collapsed, b and c are hidden
    const hidden = new Set(["b", "c"]);
    expect(getVisibleProxy("c", nodeMap, hidden)).toBe("a");
  });

  it("returns the lowest visible ancestor when multiple levels hidden", () => {
    const nodes = [node("root"), node("a", "root"), node("b", "a"), node("c", "b")];
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    // root is collapsed → a, b, c all hidden
    const hidden = new Set(["a", "b", "c"]);
    expect(getVisibleProxy("c", nodeMap, hidden)).toBe("root");
  });
});

// ---------------------------------------------------------------------------
// computeLiftedEdges
// ---------------------------------------------------------------------------

describe("computeLiftedEdges", () => {
  it("returns no lifted edges when nothing is hidden", () => {
    const nodes = [node("a"), node("b")];
    const edges = [edge("e1", "a", "b")];
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    expect(computeLiftedEdges(edges, nodeMap, new Set())).toHaveLength(0);
  });

  it("lifts an edge when its source is hidden", () => {
    const nodes = [node("parent"), node("child", "parent"), node("other")];
    const edges = [edge("e1", "child", "other")];
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const hidden = new Set(["child"]);
    const lifted = computeLiftedEdges(edges, nodeMap, hidden);
    expect(lifted).toHaveLength(1);
    expect(lifted[0].source).toBe("parent");
    expect(lifted[0].target).toBe("other");
    expect(lifted[0].id).toBe("lifted:e1");
  });

  it("lifts an edge when its target is hidden", () => {
    const nodes = [node("a"), node("parent"), node("child", "parent")];
    const edges = [edge("e1", "a", "child")];
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const lifted = computeLiftedEdges(edges, nodeMap, new Set(["child"]));
    expect(lifted[0].target).toBe("parent");
  });

  it("drops a lifted edge when both proxies are the same node (self-loop)", () => {
    // Both source and target hidden under the same collapsed parent
    const nodes = [node("parent"), node("a", "parent"), node("b", "parent")];
    const edges = [edge("e1", "a", "b")];
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const hidden = new Set(["a", "b"]);
    const lifted = computeLiftedEdges(edges, nodeMap, hidden);
    expect(lifted).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// computeVisibility — integration
// ---------------------------------------------------------------------------

describe("computeVisibility", () => {
  it("hides nodes and suppresses their canonical edges", () => {
    const nodes = [node("a"), node("b", "a"), node("c")];
    const edges = [edge("e1", "b", "c")];
    const graph = { nodes, edges, nextId: 4 };
    const { hiddenIds, hiddenEdgeIds, liftedEdges } = computeVisibility(graph, new Set(["a"]));
    expect(hiddenIds.has("b")).toBe(true);
    expect(hiddenEdgeIds.has("e1")).toBe(true);
    expect(liftedEdges[0].source).toBe("a");
    expect(liftedEdges[0].target).toBe("c");
  });

  it("produces no lifted edges when both endpoints are visible", () => {
    const nodes = [node("a"), node("b")];
    const edges = [edge("e1", "a", "b")];
    const graph = { nodes, edges, nextId: 3 };
    const { liftedEdges } = computeVisibility(graph, new Set());
    expect(liftedEdges).toHaveLength(0);
  });

  it("deduplicates lifted edges that resolve to the same proxy pair", () => {
    // n8 (collapsed) has children n4 and n5; both connect to visible node c.
    // Both canonical edges lift to n8→c, so only one lifted edge should appear.
    const nodes = [node("n8"), node("n4", "n8"), node("n5", "n8"), node("c")];
    const edges = [edge("e1", "n4", "c"), edge("e2", "n5", "c")];
    const graph = { nodes, edges, nextId: 5 };
    const { liftedEdges } = computeVisibility(graph, new Set(["n8"]));
    expect(liftedEdges).toHaveLength(1);
    expect(liftedEdges[0].source).toBe("n8");
    expect(liftedEdges[0].target).toBe("c");
  });

  it("deduplicates when both endpoints are inside different collapsed ancestors that share the same visible proxy pair", () => {
    // p1 (collapsed) has child a; p2 (collapsed) has child b; two edges a→b and a→b (parallel).
    // Both lift to p1→p2 — only one lifted edge should appear.
    const nodes = [node("p1"), node("a", "p1"), node("p2"), node("b", "p2")];
    const edges = [edge("e1", "a", "b"), edge("e2", "a", "b")];
    const graph = { nodes, edges, nextId: 5 };
    const { liftedEdges } = computeVisibility(graph, new Set(["p1", "p2"]));
    expect(liftedEdges).toHaveLength(1);
    expect(liftedEdges[0].source).toBe("p1");
    expect(liftedEdges[0].target).toBe("p2");
  });
});

// ---------------------------------------------------------------------------
// computeVisibility — ruleHiddenIds (Phase 3)
// ---------------------------------------------------------------------------

describe("computeVisibility — ruleHiddenIds", () => {
  it("rule-hidden node is in hiddenIds", () => {
    const nodes = [node("a"), node("b")];
    const graph = { nodes, edges: [], nextId: 3 };
    const { hiddenIds } = computeVisibility(graph, new Set(), new Set(["a"]));
    expect(hiddenIds.has("a")).toBe(true);
    expect(hiddenIds.has("b")).toBe(false);
  });

  it("edge to rule-hidden node is in hiddenEdgeIds", () => {
    const nodes = [node("a"), node("b")];
    const edges = [edge("e1", "a", "b")];
    const graph = { nodes, edges, nextId: 3 };
    const { hiddenEdgeIds } = computeVisibility(graph, new Set(), new Set(["a"]));
    expect(hiddenEdgeIds.has("e1")).toBe(true);
  });

  it("rule-hidden endpoint does NOT produce a lifted edge (removed, not lifted)", () => {
    // parent has child b (rule-hidden); edge b→c should be removed, not lifted to parent
    const nodes = [node("parent"), node("b", "parent"), node("c")];
    const edges = [edge("e1", "b", "c")];
    const graph = { nodes, edges, nextId: 4 };
    const { liftedEdges } = computeVisibility(graph, new Set(), new Set(["b"]));
    expect(liftedEdges).toHaveLength(0);
  });

  it("collapse-hidden child still lifts when rule-hidden is a different node", () => {
    // parent collapsed → child is collapse-hidden; child→other should lift
    // unrelated node x is rule-hidden but does not affect this edge
    const nodes = [node("parent"), node("child", "parent"), node("other"), node("x")];
    const edges = [edge("e1", "child", "other")];
    const graph = { nodes, edges, nextId: 5 };
    const { liftedEdges } = computeVisibility(graph, new Set(["parent"]), new Set(["x"]));
    expect(liftedEdges).toHaveLength(1);
    expect(liftedEdges[0].source).toBe("parent");
    expect(liftedEdges[0].target).toBe("other");
  });

  it("collapse-hidden + rule-hidden on same node: edge is removed not lifted", () => {
    // parent collapsed → child is collapse-hidden; child is ALSO rule-hidden
    // The rule-hidden status means the edge should be removed, not lifted
    const nodes = [node("parent"), node("child", "parent"), node("other")];
    const edges = [edge("e1", "child", "other")];
    const graph = { nodes, edges, nextId: 4 };
    const { liftedEdges, hiddenEdgeIds } = computeVisibility(
      graph, new Set(["parent"]), new Set(["child"]),
    );
    expect(hiddenEdgeIds.has("e1")).toBe(true);
    expect(liftedEdges).toHaveLength(0);
  });

  it("rule-hidden + collapse-hidden are both included in hiddenIds", () => {
    // parent collapsed → child is collapse-hidden; x is rule-hidden
    const nodes = [node("parent"), node("child", "parent"), node("x")];
    const graph = { nodes, edges: [], nextId: 4 };
    const { hiddenIds } = computeVisibility(graph, new Set(["parent"]), new Set(["x"]));
    expect(hiddenIds.has("child")).toBe(true);  // collapse-hidden
    expect(hiddenIds.has("x")).toBe(true);      // rule-hidden
    expect(hiddenIds.has("parent")).toBe(false); // collapsed but still visible
  });
});

// ---------------------------------------------------------------------------
// computeVisibility — ruleHiddenEdgeIds (Phase 5)
// ---------------------------------------------------------------------------

describe("computeVisibility — ruleHiddenEdgeIds", () => {
  it("rule-hidden edge is in hiddenEdgeIds even when both endpoints are visible", () => {
    const nodes = [node("a"), node("b")];
    const edges = [edge("e1", "a", "b")];
    const graph = { nodes, edges, nextId: 3 };
    const { hiddenEdgeIds } = computeVisibility(
      graph, new Set(), new Set(), new Set(["e1"]),
    );
    expect(hiddenEdgeIds.has("e1")).toBe(true);
  });

  it("rule-hidden edge is NOT lifted through a collapsed ancestor", () => {
    // parent collapsed → child hidden; child→other edge would normally
    // lift to parent→other, but the edge is explicitly rule-hidden.
    const nodes = [node("parent"), node("child", "parent"), node("other")];
    const edges = [edge("e1", "child", "other")];
    const graph = { nodes, edges, nextId: 4 };
    const { liftedEdges } = computeVisibility(
      graph, new Set(["parent"]), new Set(), new Set(["e1"]),
    );
    expect(liftedEdges).toHaveLength(0);
  });

  it("other edges still lift when only one edge is rule-hidden", () => {
    // parent collapsed → child hidden; two edges from child to two visible
    // targets. Rule-hide one of them; the other still lifts.
    const nodes = [node("parent"), node("child", "parent"), node("t1"), node("t2")];
    const edges = [edge("e1", "child", "t1"), edge("e2", "child", "t2")];
    const graph = { nodes, edges, nextId: 5 };
    const { liftedEdges } = computeVisibility(
      graph, new Set(["parent"]), new Set(), new Set(["e1"]),
    );
    expect(liftedEdges).toHaveLength(1);
    expect(liftedEdges[0].canonicalEdgeId).toBe("e2");
  });
});
