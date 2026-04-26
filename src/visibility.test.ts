import { describe, it, expect } from "vitest";
import { computeHiddenIds, getVisibleProxy, computeLiftedEdges, computeVisibility, computeVisualLeaves, pairKey } from "./visibility";
import type { BudaNode, BudaEdge } from "./graph";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function node(id: string, parent: string | null = null): BudaNode {
  return { id, label: id, parent, sourceRowId: null, position: { x: 0, y: 0 }, annotation: true };
}

function edge(id: string, a: string, b: string): BudaEdge {
  return { id, a, b };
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
    expect(lifted[0].a).toBe("parent");
    expect(lifted[0].b).toBe("other");
    expect(lifted[0].id).toBe("lifted:e1");
  });

  it("lifts an edge when its target is hidden", () => {
    const nodes = [node("a"), node("parent"), node("child", "parent")];
    const edges = [edge("e1", "a", "child")];
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const lifted = computeLiftedEdges(edges, nodeMap, new Set(["child"]));
    expect(lifted[0].b).toBe("parent");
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
    expect(liftedEdges[0].a).toBe("a");
    expect(liftedEdges[0].b).toBe("c");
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
    expect(liftedEdges[0].a).toBe("n8");
    expect(liftedEdges[0].b).toBe("c");
  });

  it("deduplicates when both endpoints are inside different collapsed ancestors that share the same visible proxy pair", () => {
    // p1 (collapsed) has child a; p2 (collapsed) has child b; two edges a→b and a→b (parallel).
    // Both lift to p1→p2 — only one lifted edge should appear.
    const nodes = [node("p1"), node("a", "p1"), node("p2"), node("b", "p2")];
    const edges = [edge("e1", "a", "b"), edge("e2", "a", "b")];
    const graph = { nodes, edges, nextId: 5 };
    const { liftedEdges } = computeVisibility(graph, new Set(["p1", "p2"]));
    expect(liftedEdges).toHaveLength(1);
    expect(liftedEdges[0].a).toBe("p1");
    expect(liftedEdges[0].b).toBe("p2");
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
    expect(liftedEdges[0].a).toBe("parent");
    expect(liftedEdges[0].b).toBe("other");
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

// ---------------------------------------------------------------------------
// pairKey — undirected key normalisation
// ---------------------------------------------------------------------------

describe("pairKey", () => {
  it("returns identical keys regardless of argument order", () => {
    expect(pairKey("x", "y")).toBe(pairKey("y", "x"));
  });

  it("differs when the pair differs", () => {
    expect(pairKey("a", "b")).not.toBe(pairKey("a", "c"));
  });
});

// ---------------------------------------------------------------------------
// computeVisualLeaves — the foundation of the Visual Leaves Only rule
// ---------------------------------------------------------------------------

describe("computeVisualLeaves", () => {
  it("a node with no children is a visual leaf", () => {
    const nodes = [node("a"), node("b")];
    const vl = computeVisualLeaves(nodes, new Set(), new Set());
    expect(vl.has("a")).toBe(true);
    expect(vl.has("b")).toBe(true);
  });

  it("a parent that is NOT collapsed is NOT a visual leaf (expanded parent)", () => {
    const nodes = [node("p"), node("c", "p")];
    const vl = computeVisualLeaves(nodes, new Set(), new Set());
    expect(vl.has("p")).toBe(false);
    expect(vl.has("c")).toBe(true); // child is a leaf
  });

  it("a parent that IS collapsed IS a visual leaf", () => {
    const nodes = [node("p"), node("c", "p")];
    const vl = computeVisualLeaves(nodes, new Set(["p"]), new Set(["c"]));
    expect(vl.has("p")).toBe(true);
    expect(vl.has("c")).toBe(false); // child is collapse-hidden
  });

  it("a hidden node is never a visual leaf, even if it has no children", () => {
    const nodes = [node("a")];
    const vl = computeVisualLeaves(nodes, new Set(), new Set(["a"]));
    expect(vl.has("a")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// computeVisibility — Visual Leaves Only rule (stage 4b).
//
// Fixture: groupA contains a1; groupB contains b1; four edges between them
//   e1: a1—b1   (leaf↔leaf)
//   e2: groupA—b1   (parent↔leaf)
//   e3: groupA—groupB  (parent↔parent)
//   e4: a1—groupB   (leaf↔parent)
//
// Spec table — only ONE edge is visible per scenario:
//   both expanded         → a1—b1 (solid)
//   A expanded, B collapsed → a1—groupB (dashed; merges e1+e4)
//   A collapsed, B expanded → groupA—b1 (dashed; merges e1+e2)
//   both collapsed         → groupA—groupB (dashed; merges all four)
// ---------------------------------------------------------------------------

describe("computeVisibility — Visual Leaves Only (stage 4b)", () => {
  function fixture() {
    const nodes = [
      node("groupA"),
      node("a1", "groupA"),
      node("groupB"),
      node("b1", "groupB"),
    ];
    const edges = [
      edge("e1", "a1",     "b1"),
      edge("e2", "groupA", "b1"),
      edge("e3", "groupA", "groupB"),
      edge("e4", "a1",     "groupB"),
    ];
    return { nodes, edges, nextId: 10 };
  }

  // Helper: assert exactly one rendered edge (canonical or lifted) at the
  // expected pair, with the expected style ("solid" = canonical survives,
  // "dashed" = lifted/merged), and report the expected underlying canonical
  // ids in any order.
  function assertOneVisible(
    res: ReturnType<typeof computeVisibility>,
    expected: { pair: [string, string]; style: "solid" | "dashed"; underlyings: string[] },
  ) {
    const survivingCanonical = ["e1", "e2", "e3", "e4"].filter(id => !res.hiddenEdgeIds.has(id));
    if (expected.style === "solid") {
      expect(survivingCanonical).toEqual(expected.underlyings);
      expect(res.liftedEdges).toHaveLength(0);
    } else {
      expect(survivingCanonical).toHaveLength(0);
      expect(res.liftedEdges).toHaveLength(1);
      const le = res.liftedEdges[0];
      expect(pairKey(le.a, le.b)).toBe(pairKey(...expected.pair));
      expect([...le.underlyingCanonicalIds].sort()).toEqual([...expected.underlyings].sort());
    }
  }

  it("scenario 1 — both expanded: only the leaf↔leaf canonical (solid) renders", () => {
    const res = computeVisibility(fixture(), new Set());
    assertOneVisible(res, { pair: ["a1", "b1"], style: "solid", underlyings: ["e1"] });
  });

  it("scenario 2 — A expanded, B collapsed: a1↔groupB dashed, merging e1+e4", () => {
    const res = computeVisibility(fixture(), new Set(["groupB"]));
    assertOneVisible(res, { pair: ["a1", "groupB"], style: "dashed", underlyings: ["e1", "e4"] });
  });

  it("scenario 3 — A collapsed, B expanded: groupA↔b1 dashed, merging e1+e2", () => {
    const res = computeVisibility(fixture(), new Set(["groupA"]));
    assertOneVisible(res, { pair: ["groupA", "b1"], style: "dashed", underlyings: ["e1", "e2"] });
  });

  it("scenario 4 — both collapsed: groupA↔groupB dashed, merging all four", () => {
    const res = computeVisibility(fixture(), new Set(["groupA", "groupB"]));
    assertOneVisible(res, {
      pair: ["groupA", "groupB"],
      style: "dashed",
      underlyings: ["e1", "e2", "e3", "e4"],
    });
  });

  // Regression / additional coverage —————————————————————————————————

  it("an explicit edge between two expanded parents survives as solid canonical when no descendant edge shadows it", () => {
    // Two top-level parents with one child each, NO leaf↔leaf edges. The
    // sole canonical edge p1↔p2 has no granular replacement, so the
    // visual-leaves cull is suppressed — culling it would just make the
    // user's edge disappear (regression: "edge between two connected
    // nodes vanishes when I add a child").
    const nodes = [
      node("p1"), node("c1", "p1"),
      node("p2"), node("c2", "p2"),
    ];
    const edges = [edge("e", "p1", "p2")];
    const res = computeVisibility({ nodes, edges, nextId: 5 }, new Set());
    expect(res.hiddenEdgeIds.has("e")).toBe(false);
    expect(res.liftedEdges).toHaveLength(0);
  });

  it("an explicit edge between two expanded parents IS culled when a descendant edge shadows it (the original hairball case)", () => {
    // Same fixture but with a descendant edge c1—c2. The parent-level
    // p1↔p2 edge now duplicates information already encoded at the leaf
    // level — Stage 4b's original motivation — so it's culled.
    const nodes = [
      node("p1"), node("c1", "p1"),
      node("p2"), node("c2", "p2"),
    ];
    const edges = [
      edge("eParent", "p1", "p2"),
      edge("eLeaf",   "c1", "c2"),
    ];
    const res = computeVisibility({ nodes, edges, nextId: 5 }, new Set());
    expect(res.hiddenEdgeIds.has("eParent")).toBe(true);
    expect(res.hiddenEdgeIds.has("eLeaf")).toBe(false);
    expect(res.liftedEdges).toHaveLength(0);
  });

  it("a leaf↔leaf edge between two leaves is preserved when one of them gains a child (regression: the disappearing-edge bug)", () => {
    // Direct reproduction of the user-reported scenario: nodes a and b
    // are connected by an edge, then b gains child c1. b becomes an
    // expanded parent, but no edge exists between c1 and a — the
    // canonical a↔b is the only signal of the relation and must
    // continue to render.
    const nodes = [node("a"), node("b"), node("c1", "b")];
    const edges = [edge("e", "a", "b")];
    const res = computeVisibility({ nodes, edges, nextId: 4 }, new Set());
    expect(res.hiddenEdgeIds.has("e")).toBe(false);
    expect(res.liftedEdges).toHaveLength(0);
  });

  it("an explicit edge between two collapsed parents survives as a single dashed merged edge", () => {
    const nodes = [
      node("p1"), node("c1", "p1"),
      node("p2"), node("c2", "p2"),
    ];
    const edges = [edge("e", "p1", "p2")];
    const res = computeVisibility(
      { nodes, edges, nextId: 5 },
      new Set(["p1", "p2"]),
    );
    expect(res.hiddenEdgeIds.has("e")).toBe(true); // suppressed as canonical
    expect(res.liftedEdges).toHaveLength(1);
    expect(res.liftedEdges[0].underlyingCanonicalIds).toEqual(["e"]);
  });

  it("an explicit edge between expanded and collapsed parents survives as canonical solid when nothing shadows it", () => {
    // Step 7 would normally rewrite a canonical that touches a collapsed
    // parent into a dashed lifted edge, but synthesising it here would
    // produce a lifted edge with an expanded-parent endpoint — Step 6's
    // hairball filter would drop it, and the user is left with no edge.
    // We therefore leave the canonical solid: it's the only signal of
    // the p1↔p2 relation when nothing more granular exists.
    const nodes = [
      node("p1"), node("c1", "p1"),
      node("p2"), node("c2", "p2"),
    ];
    const edges = [edge("e", "p1", "p2")];
    const res = computeVisibility({ nodes, edges, nextId: 5 }, new Set(["p2"]));
    expect(res.hiddenEdgeIds.has("e")).toBe(false);
    expect(res.liftedEdges).toHaveLength(0);
  });

  it("a leaf↔leaf edge with no parent involvement still renders solid (no false positive merging)", () => {
    const nodes = [node("a"), node("b")];
    const edges = [edge("e", "a", "b")];
    const res = computeVisibility({ nodes, edges, nextId: 3 }, new Set());
    expect(res.hiddenEdgeIds.has("e")).toBe(false);
    expect(res.liftedEdges).toHaveLength(0);
  });

  it("Step 6 still lifts inner-canonical edges when only one side has hidden descendants", () => {
    // p1 collapsed with child a1; p2 is a top-level leaf (no children).
    // Edge a1—p2: a1 is hidden, p2 is a leaf. Lifts to p1—p2. Both visual
    // leaves (p1 collapsed parent, p2 leaf) → renders dashed.
    const nodes = [node("p1"), node("a1", "p1"), node("p2")];
    const edges = [edge("e", "a1", "p2")];
    const res = computeVisibility({ nodes, edges, nextId: 4 }, new Set(["p1"]));
    expect(res.hiddenEdgeIds.has("e")).toBe(true);
    expect(res.liftedEdges).toHaveLength(1);
    expect(pairKey(res.liftedEdges[0].a, res.liftedEdges[0].b))
      .toBe(pairKey("p1", "p2"));
    expect(res.liftedEdges[0].underlyingCanonicalIds).toEqual(["e"]);
  });

  it("a lifted edge whose proxy lands on an expanded parent is dropped", () => {
    // p1 expanded with child a1; collapsed p2 with child b1. Edge a1—b1.
    // After lift: a1—p2 (b1 collapse-hidden lifts to p2). a1 is a visual
    // leaf, p2 is a collapsed parent (visual leaf) — keep this one. But
    // contrast with the case where the lift would land on an expanded
    // parent: that's what this test guards. We invert the collapse — p1
    // collapsed (a1 hidden), p2 expanded (b1 visible). Edge a1—b1 →
    // proxy a1 to p1, b1 stays. Lifted p1—b1: b1 visual leaf, p1 visual
    // leaf → keep. Now add a second edge a1—p2 (parent endpoint). It
    // would lift to p1—p2; p2 is an expanded parent → dropped.
    const nodes = [
      node("p1"), node("a1", "p1"),
      node("p2"), node("b1", "p2"),
    ];
    const edges = [
      edge("e1", "a1", "b1"),
      edge("e2", "a1", "p2"),
    ];
    const res = computeVisibility({ nodes, edges, nextId: 5 }, new Set(["p1"]));
    // e1 lifts to p1—b1 (kept)
    // e2 would lift to p1—p2 (p2 expanded parent) → dropped
    expect(res.liftedEdges).toHaveLength(1);
    expect(pairKey(res.liftedEdges[0].a, res.liftedEdges[0].b))
      .toBe(pairKey("p1", "b1"));
    expect(res.liftedEdges[0].underlyingCanonicalIds).toEqual(["e1"]);
  });
});
