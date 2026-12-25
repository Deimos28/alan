import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  buildVisibleGraph, displayPosition, moveDisplayedNodes,
  diffVisibleGraphs, indexVisibleGraph, isEmptyDelta, EMPTY_VISIBLE_GRAPH,
} from "./visibleGraph";
import type { VisibleGraph } from "./visibleGraph";
import { addNode, addEdge, emptyGraph, defaultAppState, moveNode } from "./graph";
import type { Graph, AppState, BudaNode } from "./graph";
import { DEFAULT_NODE_FILL, PALETTE, SIZE_PX, WIDTH_PX } from "./styling";
import type { CachedStyle } from "./styling";

/**  groupA { a1, a2 }   groupB { b1 }   loose
 *   edges: a1—b1, a2—b1, a1—loose                       */
function fixture() {
  const A = addNode(emptyGraph(), { x: 0, y: 0 }, null, "groupA");
  const a1 = addNode(A.graph, { x: 100, y: 100 }, A.nodeId, "a1");
  const a2 = addNode(a1.graph, { x: 300, y: 200 }, A.nodeId, "a2");
  const B = addNode(a2.graph, { x: 0, y: 0 }, null, "groupB");
  const b1 = addNode(B.graph, { x: 600, y: 100 }, B.nodeId, "b1");
  const loose = addNode(b1.graph, { x: 900, y: 900 }, null, "loose");
  const e1 = addEdge(loose.graph, a1.nodeId, b1.nodeId);
  const e2 = addEdge(e1.graph, a2.nodeId, b1.nodeId);
  const e3 = addEdge(e2.graph, a1.nodeId, loose.nodeId);
  return {
    graph: e3.graph,
    A: A.nodeId, a1: a1.nodeId, a2: a2.nodeId, B: B.nodeId, b1: b1.nodeId, loose: loose.nodeId,
    e1: e1.edgeId!, e2: e2.edgeId!, e3: e3.edgeId!,
  };
}

const state = (over: Partial<AppState> = {}): AppState => ({ ...defaultAppState(), ...over });

describe("buildVisibleGraph", () => {
  it("fully expanded: every node and edge, compounds without geometry", () => {
    const f = fixture();
    const v = buildVisibleGraph(f.graph, state());
    expect(v.nodes.map((n) => n.id).sort()).toEqual([f.A, f.a1, f.a2, f.B, f.b1, f.loose].sort());
    expect(v.edges.map((e) => e.id).sort()).toEqual([f.e1, f.e2, f.e3].sort());
    const A = v.nodes.find((n) => n.id === f.A)!;
    expect(A.container).toBe(true);
    expect(A.compound).toBe(true);
    expect(A.position).toBeNull();
    expect(A.size).toBeNull();
    const a1 = v.nodes.find((n) => n.id === f.a1)!;
    expect(a1).toMatchObject({ container: false, compound: false, parent: f.A, position: { x: 100, y: 100 }, colour: DEFAULT_NODE_FILL, size: null });
    expect(v.edges.every((e) => !e.lifted && e.members.length === 1 && e.members[0] === e.id)).toBe(true);
  });

  it("collapsed container: descendants and their edges are absent, lifted edges carry the membership", () => {
    const f = fixture();
    const v = buildVisibleGraph(f.graph, state({ collapsed: new Set([f.A]) }));
    expect(v.nodes.map((n) => n.id).sort()).toEqual([f.A, f.B, f.b1, f.loose].sort());
    const A = v.nodes.find((n) => n.id === f.A)!;
    expect(A.container).toBe(true); // still a container…
    expect(A.compound).toBe(false); // …but showing no children
    // Centre of the bounding box of a1 (100,100) and a2 (300,200).
    expect(A.position).toEqual({ x: 200, y: 150 });
    const toB1 = v.edges.find((e) => e.lifted && [e.a, e.b].includes(f.b1))!;
    expect([toB1.a, toB1.b].sort()).toEqual([f.A, f.b1].sort());
    expect([...toB1.members].sort()).toEqual([f.e1, f.e2].sort());
    const toLoose = v.edges.find((e) => e.lifted && [e.a, e.b].includes(f.loose))!;
    expect(toLoose.members).toEqual([f.e3]);
    expect(v.edges.some((e) => !e.lifted)).toBe(false);
  });

  it("lists parents before children at any depth", () => {
    // Build children first so graph order is not already parent-first.
    const nodes: BudaNode[] = [
      { id: "leaf", label: "leaf", parent: "mid", sourceRowId: null, position: { x: 0, y: 0 }, annotation: false },
      { id: "mid", label: "mid", parent: "top", sourceRowId: null, position: { x: 0, y: 0 }, annotation: false },
      { id: "top", label: "top", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: false },
    ];
    const v = buildVisibleGraph({ nodes, edges: [], nextId: 1 }, state());
    expect(v.nodes.map((n) => n.id)).toEqual(["top", "mid", "leaf"]);
  });

  it("a rule-hidden container hides its descendants and every edge that touches them", () => {
    const f = fixture();
    const v = buildVisibleGraph(f.graph, state(), new Set([f.A]));
    expect(v.nodes.map((n) => n.id).sort()).toEqual([f.B, f.b1, f.loose].sort());
    expect(v.edges).toEqual([]);
  });

  it("a rule-hidden edge is absent and is not lifted", () => {
    const f = fixture();
    const v = buildVisibleGraph(f.graph, state({ collapsed: new Set([f.A]) }), new Set(), new Set([f.e3]));
    expect(v.edges.some((e) => [e.a, e.b].includes(f.loose))).toBe(false);
  });

  it("a container whose children are all rule-hidden is drawn as a plain box at their centre", () => {
    const f = fixture();
    const v = buildVisibleGraph(f.graph, state(), new Set([f.a1, f.a2]));
    const A = v.nodes.find((n) => n.id === f.A)!;
    expect(A.compound).toBe(false);
    expect(A.position).toEqual({ x: 200, y: 150 });
  });

  it("resolves colour and size from the style map; compounds take no size", () => {
    const f = fixture();
    const styles = new Map<string, CachedStyle>([
      [f.a1, { colour: PALETTE.red, size: SIZE_PX.xl }],
      [f.A, { colour: PALETTE.blue, size: SIZE_PX.xs }],
      [f.e3, { colour: PALETTE.green, width: WIDTH_PX.heavy }],
    ]);
    const open = buildVisibleGraph(f.graph, state(), new Set(), new Set(), styles);
    expect(open.nodes.find((n) => n.id === f.a1)).toMatchObject({ colour: PALETTE.red, size: SIZE_PX.xl });
    expect(open.nodes.find((n) => n.id === f.A)).toMatchObject({ colour: PALETTE.blue, size: null });
    expect(open.edges.find((e) => e.id === f.e3)).toMatchObject({ colour: PALETTE.green, width: WIDTH_PX.heavy });
    // Collapsed, the container is a plain box and takes its rule size.
    const closed = buildVisibleGraph(f.graph, state({ collapsed: new Set([f.A]) }), new Set(), new Set(), styles);
    expect(closed.nodes.find((n) => n.id === f.A)).toMatchObject({ size: SIZE_PX.xs });
  });

  it("a homogeneous lifted edge inherits the common style; a heterogeneous one gets a stripe and a badge", () => {
    const f = fixture();
    const collapsed = state({ collapsed: new Set([f.A]) });
    const same = new Map<string, CachedStyle>([
      [f.e1, { colour: PALETTE.red, width: WIDTH_PX.thick }],
      [f.e2, { colour: PALETTE.red, width: WIDTH_PX.thick }],
    ]);
    const homogeneous = buildVisibleGraph(f.graph, collapsed, new Set(), new Set(), same);
    const one = homogeneous.edges.filter((e) => [e.a, e.b].includes(f.b1));
    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({ colour: PALETTE.red, width: WIDTH_PX.thick, label: null });

    const differ = new Map<string, CachedStyle>([
      [f.e1, { colour: PALETTE.red, width: WIDTH_PX.thick }],
      [f.e2, { colour: PALETTE.blue, width: WIDTH_PX.thin }],
    ]);
    const heterogeneous = buildVisibleGraph(f.graph, collapsed, new Set(), new Set(), differ);
    const two = heterogeneous.edges.filter((e) => [e.a, e.b].includes(f.b1));
    expect(two).toHaveLength(2);
    const [primary, stripe] = two;
    expect(stripe.id).toBe(`${primary.id}:stripe`);
    expect(primary.label).toBe("⚠ 2");
    expect(stripe.label).toBeNull();
    expect(new Set([primary.colour, stripe.colour])).toEqual(new Set([PALETTE.red, PALETTE.blue]));
    expect(primary.width).toBe(WIDTH_PX.thick);
    expect(stripe.width).toBe(WIDTH_PX.thin);
    expect(primary.members).toBe(stripe.members);
  });

  it("carries selection and hover for visible elements only", () => {
    const f = fixture();
    const liftedId = `lifted:${f.e1}`;
    const v = buildVisibleGraph(f.graph, state({
      collapsed: new Set([f.A]),
      selected: new Set([f.a1, f.B, liftedId]),
      hoveredId: f.loose,
    }));
    expect(v.nodes.filter((n) => n.selected).map((n) => n.id)).toEqual([f.B]);
    expect(v.edges.filter((e) => e.selected).map((e) => e.id)).toEqual([liftedId]);
    expect(v.nodes.filter((n) => n.hovered).map((n) => n.id)).toEqual([f.loose]);
  });

  it("growing a hidden subtree does not change the visible graph", () => {
    const f = fixture();
    const collapsed = state({ collapsed: new Set([f.A]) });
    const before = buildVisibleGraph(f.graph, collapsed);
    // 200 more leaves inside the collapsed container, placed inside the
    // box its existing children span, each linked to b1.
    let g: Graph = f.graph;
    for (let i = 0; i < 200; i++) {
      const added = addNode(g, { x: 100 + (i % 20) * 10, y: 100 + (i % 10) * 10 }, f.A, `extra${i}`);
      g = addEdge(added.graph, added.nodeId, f.b1).graph;
    }
    const after = buildVisibleGraph(g, collapsed);
    expect(after.nodes).toEqual(before.nodes);
    expect(after.edges.map(({ members: _m, ...rest }) => rest)).toEqual(before.edges.map(({ members: _m, ...rest }) => rest));
    // Only the membership of the lifted edge grew.
    const lifted = after.edges.find((e) => [e.a, e.b].includes(f.b1))!;
    expect(lifted.members).toHaveLength(2 + 200);
  });
});

describe("displayPosition", () => {
  it("is the node's own position for a leaf", () => {
    const f = fixture();
    expect(displayPosition(f.graph, f.a1)).toEqual({ x: 100, y: 100 });
  });

  it("is the centre of the descendant leaves for a container, at any depth", () => {
    const top = addNode(emptyGraph(), { x: -500, y: -500 }, null, "top");
    const mid = addNode(top.graph, { x: -500, y: -500 }, top.nodeId, "mid");
    const l1 = addNode(mid.graph, { x: 0, y: 0 }, mid.nodeId, "l1");
    const l2 = addNode(l1.graph, { x: 100, y: 40 }, mid.nodeId, "l2");
    const l3 = addNode(l2.graph, { x: 400, y: 200 }, top.nodeId, "l3");
    expect(displayPosition(l3.graph, mid.nodeId)).toEqual({ x: 50, y: 20 });
    expect(displayPosition(l3.graph, top.nodeId)).toEqual({ x: 200, y: 100 });
  });

  it("returns null for an unknown id", () => {
    expect(displayPosition(emptyGraph(), "nope")).toBeNull();
  });

  it("follows the subtree when the container is moved", () => {
    const f = fixture();
    const moved = moveNode(f.graph, f.A, { x: 70, y: -30 }); // A's own position was (0,0)
    expect(displayPosition(moved, f.A)).toEqual({ x: 270, y: 120 });
  });
});

describe("moveDisplayedNodes", () => {
  it("returns the same graph when nothing moved", () => {
    const f = fixture();
    expect(moveDisplayedNodes(f.graph, new Map())).toBe(f.graph);
    expect(moveDisplayedNodes(f.graph, new Map([[f.a1, { x: 100, y: 100 }], [f.A, { x: 200, y: 150 }]]))).toBe(f.graph);
  });

  it("moves a leaf to the given position and nothing else", () => {
    const f = fixture();
    const g = moveDisplayedNodes(f.graph, new Map([[f.a1, { x: 5, y: 6 }]]));
    const pos = (id: string) => g.nodes.find((n) => n.id === id)!.position;
    expect(pos(f.a1)).toEqual({ x: 5, y: 6 });
    for (const id of [f.A, f.a2, f.B, f.b1, f.loose]) {
      expect(pos(id)).toEqual(f.graph.nodes.find((n) => n.id === id)!.position);
    }
  });

  it("moves a collapsed container rigidly with its whole subtree", () => {
    const f = fixture();
    // A is displayed at (200,150); the layout put it at (260,100): delta (+60,-50).
    const g = moveDisplayedNodes(f.graph, new Map([[f.A, { x: 260, y: 100 }]]));
    const pos = (id: string) => g.nodes.find((n) => n.id === id)!.position;
    expect(pos(f.a1)).toEqual({ x: 160, y: 50 });
    expect(pos(f.a2)).toEqual({ x: 360, y: 150 });
    expect(displayPosition(g, f.A)).toEqual({ x: 260, y: 100 });
    // Unrelated nodes do not move.
    expect(pos(f.b1)).toEqual({ x: 600, y: 100 });
    expect(pos(f.loose)).toEqual({ x: 900, y: 900 });
  });

  it("ignores ids that are not in the graph", () => {
    const f = fixture();
    expect(moveDisplayedNodes(f.graph, new Map([["ghost", { x: 1, y: 2 }]]))).toBe(f.graph);
  });

  it("property: positions survive collapse → move the box → expand, shifted by exactly the box's travel", () => {
    fc.assert(fc.property(
      fc.array(fc.tuple(fc.integer({ min: -500, max: 500 }), fc.integer({ min: -500, max: 500 })), { minLength: 1, maxLength: 12 }),
      fc.integer({ min: -300, max: 300 }), fc.integer({ min: -300, max: 300 }),
      (leaves, dx, dy) => {
        let g = addNode(emptyGraph(), { x: 0, y: 0 }, null, "box").graph;
        for (const [x, y] of leaves) g = addNode(g, { x, y }, "n1").graph;
        g = addNode(g, { x: 777, y: 777 }, null, "outside").graph;
        const at = displayPosition(g, "n1")!;
        const moved = moveDisplayedNodes(g, new Map([["n1", { x: at.x + dx, y: at.y + dy }]]));
        leaves.forEach(([x, y], i) => {
          expect(moved.nodes.find((n) => n.id === `n${i + 2}`)!.position).toEqual({ x: x + dx, y: y + dy });
        });
        expect(moved.nodes.find((n) => n.label === "outside")!.position).toEqual({ x: 777, y: 777 });
      },
    ));
  });
});

describe("diffVisibleGraphs", () => {
  const diff = (prev: VisibleGraph, next: VisibleGraph) => diffVisibleGraphs(indexVisibleGraph(prev), next);

  it("from nothing: every element is an upsert, parents first", () => {
    const f = fixture();
    const next = buildVisibleGraph(f.graph, state());
    const d = diff(EMPTY_VISIBLE_GRAPH, next);
    expect(d.nodes.upsert).toEqual(next.nodes);
    expect(d.edges.upsert).toEqual(next.edges);
    expect(d.nodes.remove).toEqual([]);
    expect(d.edges.remove).toEqual([]);
    const order = d.nodes.upsert.map((n) => n.id);
    for (const n of d.nodes.upsert) if (n.parent !== null) expect(order.indexOf(n.parent)).toBeLessThan(order.indexOf(n.id));
  });

  it("identical graphs, built twice: empty", () => {
    const f = fixture();
    const d = diff(buildVisibleGraph(f.graph, state()), buildVisibleGraph(f.graph, state()));
    expect(isEmptyDelta(d)).toBe(true);
  });

  it("collapse: the hidden elements are removals, the box and the lifted edges are upserts, the rest is absent", () => {
    const f = fixture();
    const d = diff(buildVisibleGraph(f.graph, state()), buildVisibleGraph(f.graph, state({ collapsed: new Set([f.A]) })));
    expect(d.nodes.remove.sort()).toEqual([f.a1, f.a2].sort());
    expect(d.edges.remove.sort()).toEqual([f.e1, f.e2, f.e3].sort());
    expect(d.nodes.upsert.map((n) => n.id)).toEqual([f.A]); // compound → plain box
    expect(d.edges.upsert.every((e) => e.lifted)).toBe(true);
    expect(d.edges.upsert).toHaveLength(2);
  });

  it("detects a change in each attribute of a node", () => {
    const f = fixture();
    const base = buildVisibleGraph(f.graph, state());
    const a1 = base.nodes.find((n) => n.id === f.a1)!;
    const variants = [
      { ...a1, label: "x" },
      { ...a1, parent: f.B },
      { ...a1, compound: true, position: null },
      { ...a1, colour: PALETTE.red },
      { ...a1, selected: true },
      { ...a1, hovered: true },
      { ...a1, position: { x: a1.position!.x + 1, y: a1.position!.y } },
      { ...a1, size: SIZE_PX.xl },
    ];
    for (const changed of variants) {
      const next = { ...base, nodes: base.nodes.map((n) => (n.id === f.a1 ? changed : n)) };
      expect(diff(base, next).nodes.upsert).toEqual([changed]);
    }
    // Equal by value, different objects: no change.
    const same = { ...base, nodes: base.nodes.map((n) => ({ ...n, position: n.position ? { ...n.position } : null })) };
    expect(isEmptyDelta(diff(base, same))).toBe(true);
  });

  it("detects a change in each attribute of an edge, including membership alone", () => {
    const f = fixture();
    const base = buildVisibleGraph(f.graph, state({ collapsed: new Set([f.A]) }));
    const lifted = base.edges.find((e) => e.members.length === 2)!;
    const variants = [
      { ...lifted, a: f.loose },
      { ...lifted, lifted: false },
      { ...lifted, colour: PALETTE.red },
      { ...lifted, width: WIDTH_PX.heavy },
      { ...lifted, label: "⚠ 2" },
      { ...lifted, selected: true },
      { ...lifted, members: [lifted.members[0]] },
      { ...lifted, members: [lifted.members[1], lifted.members[0]] },
    ];
    for (const changed of variants) {
      const next = { ...base, edges: base.edges.map((e) => (e.id === lifted.id ? changed : e)) };
      expect(diff(base, next).edges.upsert).toEqual([changed]);
    }
    const same = { ...base, edges: base.edges.map((e) => ({ ...e, members: [...e.members] })) };
    expect(isEmptyDelta(diff(base, same))).toBe(true);
  });
});
