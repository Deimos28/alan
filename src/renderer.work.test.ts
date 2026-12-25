// ---------------------------------------------------------------------------
// Work counters for the renderer.
//
// Timings are for the benchmark (bench/). What CI asserts is the amount of
// work: how many Cytoscape mutator calls a render makes and which elements
// they touch. These numbers are deterministic, so they can be exact.
// ---------------------------------------------------------------------------

import { describe, it, expect, beforeEach } from "vitest";
import cytoscape from "cytoscape";
import type { Core } from "cytoscape";
import { renderGraph, renderedGraph, STYLESHEET } from "./renderer";
import { countMutations, describeCanvas } from "./test-utils/cyInspect";
import { addNode, addEdge, emptyGraph, moveNode, renameNode, reparentNode } from "./graph";
import type { Graph, AppState } from "./graph";
import { PALETTE, SIZE_PX, WIDTH_PX, runtimeRenderState } from "./styling";

function headless(): Core {
  return cytoscape({ headless: true, styleEnabled: true, elements: [], style: STYLESHEET });
}

const state = (over: Partial<AppState> = {}): AppState => ({
  collapsed: new Set(), selected: new Set(), hoveredId: null, ...over,
});

/**  `groups` containers of `leaves` leaves each. Leaf i of group g links to
 *   leaf i of group g+1, so every pair of neighbouring groups is connected. */
function grid(groups: number, leaves: number) {
  let g: Graph = emptyGraph();
  const groupIds: string[] = [];
  const leafIds: string[][] = [];
  for (let gi = 0; gi < groups; gi++) {
    const group = addNode(g, { x: 0, y: 0 }, null, `group${gi}`);
    g = group.graph;
    groupIds.push(group.nodeId);
    leafIds.push([]);
    for (let li = 0; li < leaves; li++) {
      const leaf = addNode(g, { x: gi * 400 + (li % 4) * 90, y: Math.floor(li / 4) * 70 }, group.nodeId, `leaf${gi}.${li}`);
      g = leaf.graph;
      leafIds[gi].push(leaf.nodeId);
    }
  }
  const edgeIds: string[][] = [];
  for (let gi = 0; gi + 1 < groups; gi++) {
    edgeIds.push([]);
    for (let li = 0; li < leaves; li++) {
      const e = addEdge(g, leafIds[gi][li], leafIds[gi + 1][li]);
      g = e.graph;
      edgeIds[gi].push(e.edgeId!);
    }
  }
  return { graph: g, groupIds, leafIds, edgeIds };
}

beforeEach(() => { runtimeRenderState.clear(); });

describe("renderer work — nothing changed", () => {
  it("rendering the same state twice mutates nothing", () => {
    const cy = headless();
    const f = grid(4, 6);
    const app = state({ collapsed: new Set([f.groupIds[1]]), selected: new Set([f.leafIds[0][0]]), hoveredId: f.leafIds[2][1] });
    renderGraph(cy, f.graph, app);
    const log = countMutations(cy, () => renderGraph(cy, f.graph, app));
    expect(log.calls).toBe(0);
    expect(log.writes).toBe(0);
  });

  it("an equal state built from fresh objects mutates nothing", () => {
    const cy = headless();
    const f = grid(4, 6);
    runtimeRenderState.set(f.leafIds[0][0], { colour: PALETTE.red, size: { ...SIZE_PX.l } });
    const app = state({ collapsed: new Set([f.groupIds[1]]), selected: new Set([f.leafIds[0][0]]) });
    renderGraph(cy, f.graph, app);
    // New graph object, new node objects, new sets, new style objects — same content.
    const copy: Graph = { ...f.graph, nodes: f.graph.nodes.map((n) => ({ ...n, position: { ...n.position } })), edges: f.graph.edges.map((e) => ({ ...e })) };
    runtimeRenderState.set(f.leafIds[0][0], { colour: PALETTE.red, size: { ...SIZE_PX.l } });
    const again = state({ collapsed: new Set(app.collapsed), selected: new Set(app.selected) });
    const log = countMutations(cy, () => renderGraph(cy, copy, again, new Set(), new Set()));
    expect(log.calls).toBe(0);
  });

  it("growing a hidden subtree changes neither the element count nor anything on the canvas", () => {
    const cy = headless();
    const f = grid(3, 5);
    const app = state({ collapsed: new Set([f.groupIds[0]]) });
    renderGraph(cy, f.graph, app);
    const elements = cy.elements().length;
    const before = describeCanvas(cy);
    const membersBefore = [...renderedGraph(cy).edges.values()].find((e) => e.lifted)!.members.length;

    // 300 more leaves inside the collapsed group, inside the box its
    // leaves already span, each linked to a leaf of the next group.
    let g = f.graph;
    for (let i = 0; i < 300; i++) {
      const added = addNode(g, { x: (i % 4) * 90, y: (i % 2) * 70 }, f.groupIds[0], `extra${i}`);
      g = addEdge(added.graph, added.nodeId, f.leafIds[1][i % 5]).graph;
    }
    const log = countMutations(cy, () => renderGraph(cy, g, app));
    expect(cy.elements().length).toBe(elements);
    expect(log.calls).toBe(0);
    expect(describeCanvas(cy)).toEqual(before);
    // The renderer's record knows the lifted edges now stand for more
    // canonical edges, without Cytoscape having been told anything.
    const membersAfter = [...renderedGraph(cy).edges.values()].filter((e) => e.lifted).reduce((s, e) => s + e.members.length, 0);
    expect(membersAfter).toBe(membersBefore * 5 + 300);
  });
});

describe("renderer work — one element changed", () => {
  it("changing one node's colour writes one node, once", () => {
    const cy = headless();
    const f = grid(4, 6);
    renderGraph(cy, f.graph, state());
    const target = f.leafIds[2][3];
    runtimeRenderState.set(target, { colour: PALETTE.red });
    const log = countMutations(cy, () => renderGraph(cy, f.graph, state()));
    expect([...log.touched]).toEqual([target]);
    expect(log.byMethod).toEqual({ data: 1 });
    expect(cy.getElementById(target).data("color")).toBe(PALETTE.red);
  });

  it("changing one node's size writes that node only", () => {
    const cy = headless();
    const f = grid(4, 6);
    renderGraph(cy, f.graph, state());
    const target = f.leafIds[1][1];
    runtimeRenderState.set(target, { size: SIZE_PX.xl });
    const log = countMutations(cy, () => renderGraph(cy, f.graph, state()));
    expect([...log.touched]).toEqual([target]);
    expect(log.byMethod).toEqual({ style: 2 }); // width + height
    // And back to the default.
    runtimeRenderState.clear();
    const back = countMutations(cy, () => renderGraph(cy, f.graph, state()));
    expect([...back.touched]).toEqual([target]);
    expect(cy.getElementById(target).numericStyle("width")).toBe(120);
  });

  it("renaming one node writes one label", () => {
    const cy = headless();
    const f = grid(4, 6);
    renderGraph(cy, f.graph, state());
    const target = f.leafIds[0][0];
    const log = countMutations(cy, () => renderGraph(cy, renameNode(f.graph, target, "renamed"), state()));
    expect([...log.touched]).toEqual([target]);
    expect(log.byMethod).toEqual({ data: 1 });
  });

  it("moving one node writes one position; nothing else moves", () => {
    const cy = headless();
    const f = grid(4, 6);
    renderGraph(cy, f.graph, state());
    const target = f.leafIds[3][2];
    const other = cy.getElementById(f.leafIds[0][0]).position();
    const log = countMutations(cy, () => renderGraph(cy, moveNode(f.graph, target, { x: 1234, y: 5678 }), state()));
    expect([...log.touched]).toEqual([target]);
    expect(log.byMethod).toEqual({ position: 1 });
    expect(cy.getElementById(target).position()).toEqual({ x: 1234, y: 5678 });
    expect(cy.getElementById(f.leafIds[0][0]).position()).toEqual(other);
  });

  it("changing one edge's colour and width writes one edge", () => {
    const cy = headless();
    const f = grid(4, 6);
    renderGraph(cy, f.graph, state());
    const target = f.edgeIds[1][4];
    runtimeRenderState.set(target, { colour: PALETTE.blue, width: WIDTH_PX.heavy });
    const log = countMutations(cy, () => renderGraph(cy, f.graph, state()));
    expect([...log.touched]).toEqual([target]);
    expect(log.byMethod).toEqual({ style: 2 });
  });

  it("selecting and hovering write only the elements whose state flips", () => {
    const cy = headless();
    const f = grid(4, 6);
    const a = f.leafIds[0][0], b = f.leafIds[1][1], c = f.leafIds[2][2];
    renderGraph(cy, f.graph, state({ selected: new Set([a]), hoveredId: a }));
    const log = countMutations(cy, () => renderGraph(cy, f.graph, state({ selected: new Set([b]), hoveredId: c })));
    expect(new Set(log.touched)).toEqual(new Set([a, b, c]));
    expect(log.byMethod).toEqual({ removeClass: 1, addClass: 1, unselect: 1, select: 1 });
    expect(cy.$(":selected").map((el) => el.id())).toEqual([b]);
    expect(cy.nodes(".tree-hovered").map((el) => el.id())).toEqual([c]);
  });

  it("moving a node to another parent moves it in place, with its selection", () => {
    const cy = headless();
    const f = grid(3, 4);
    const target = f.leafIds[0][0];
    const app = state({ selected: new Set([target]) });
    renderGraph(cy, f.graph, app);
    const log = countMutations(cy, () => renderGraph(cy, reparentNode(f.graph, target, f.groupIds[2]), app));
    expect(log.byMethod.move).toBe(1);
    expect(log.byMethod.remove).toBeUndefined();
    expect(log.byMethod.add).toBeUndefined();
    expect(cy.getElementById(target).data("parent")).toBe(f.groupIds[2]);
    expect(cy.getElementById(target).selected()).toBe(true);
  });
});

describe("renderer work — collapse and expand", () => {
  it("collapsing one subtree leaves unrelated elements untouched", () => {
    const cy = headless();
    const f = grid(5, 6);
    renderGraph(cy, f.graph, state());
    const log = countMutations(cy, () => renderGraph(cy, f.graph, state({ collapsed: new Set([f.groupIds[0]]) })));

    // Unrelated: every group but 0, their leaves, and every edge that does
    // not touch group 0 (edges between groups 1-2, 2-3, 3-4).
    const unrelated = new Set<string>([
      ...f.groupIds.slice(1),
      ...f.leafIds.slice(1).flat(),
      ...f.edgeIds.slice(1).flat(),
    ]);
    for (const id of log.touched) expect(unrelated.has(id)).toBe(false);

    // Related, exactly: the 6 leaves and 6 solid edges leave, 6 lifted
    // edges arrive, and the collapsed box gets its class and its position.
    expect(log.byMethod.remove).toBe(6 + 6);
    expect(log.byMethod.add).toBe(6);
    expect(log.byMethod.addClass).toBe(1);
    expect(log.byMethod.position).toBe(1);
    expect(log.writes).toBe(6 + 6 + 6 + 1 + 1);
    expect(cy.getElementById(f.groupIds[0]).hasClass("collapsed")).toBe(true);
    expect(cy.elements().length).toBe(5 + 4 * 6 + 3 * 6 + 6);
  });

  it("expanding it again adds exactly what was removed and restores the canvas", () => {
    const cy = headless();
    const f = grid(5, 6);
    runtimeRenderState.set(f.leafIds[0][2], { colour: PALETTE.green, size: SIZE_PX.s });
    const open = state({ selected: new Set([f.leafIds[0][2]]) });
    renderGraph(cy, f.graph, open);
    const before = describeCanvas(cy);
    renderGraph(cy, f.graph, { ...open, collapsed: new Set([f.groupIds[0]]) });
    const log = countMutations(cy, () => renderGraph(cy, f.graph, open));
    expect(log.byMethod.add).toBe(6 + 6);
    expect(log.byMethod.remove).toBe(6);
    // The whole subtree arrives in one call for nodes and one for edges.
    expect(log.calls).toBeLessThanOrEqual(2 + 6 + 1);
    expect(describeCanvas(cy)).toEqual(before);
  });

  it("the cost of a toggle follows the change, not the size of the canvas or of the graph", () => {
    const small = grid(3, 6), large = grid(40, 6);
    const run = (f: ReturnType<typeof grid>) => {
      const cy = headless();
      renderGraph(cy, f.graph, state());
      const log = countMutations(cy, () => renderGraph(cy, f.graph, state({ collapsed: new Set([f.groupIds[0]]) })));
      return { calls: log.calls, writes: log.writes, byMethod: log.byMethod };
    };
    expect(run(large)).toEqual(run(small));
  });

  it("a lifted edge that keeps its id but changes endpoints is moved, not replaced", () => {
    // outer { inner { x } }  — y.  Collapse inner: lifted (inner, y).
    // Collapse outer as well: the same lifted id now joins (outer, y).
    const outer = addNode(emptyGraph(), { x: 0, y: 0 }, null, "outer");
    const inner = addNode(outer.graph, { x: 0, y: 0 }, outer.nodeId, "inner");
    const x = addNode(inner.graph, { x: 10, y: 10 }, inner.nodeId, "x");
    const y = addNode(x.graph, { x: 500, y: 10 }, null, "y");
    const e = addEdge(y.graph, x.nodeId, y.nodeId);
    const cy = headless();
    const liftedId = `lifted:${e.edgeId!}`;
    renderGraph(cy, e.graph, state({ collapsed: new Set([inner.nodeId]) }));
    expect([cy.getElementById(liftedId).data("source"), cy.getElementById(liftedId).data("target")].sort())
      .toEqual([inner.nodeId, y.nodeId].sort());
    const log = countMutations(cy, () => renderGraph(cy, e.graph, state({ collapsed: new Set([inner.nodeId, outer.nodeId]) })));
    expect(log.byMethod.move).toBe(1);
    expect(log.byMethod.add).toBeUndefined();
    expect([cy.getElementById(liftedId).data("source"), cy.getElementById(liftedId).data("target")].sort())
      .toEqual([outer.nodeId, y.nodeId].sort());
  });

  it("a heterogeneous lifted edge updates its badge when its membership changes", () => {
    const f = grid(2, 3);
    const cy = headless();
    const app = state({ collapsed: new Set(f.groupIds) });
    runtimeRenderState.set(f.edgeIds[0][0], { colour: PALETTE.red });
    runtimeRenderState.set(f.edgeIds[0][1], { colour: PALETTE.blue });
    renderGraph(cy, f.graph, app);
    expect(cy.edges(".lifted-heterogeneous").length).toBe(1);
    const lifted = cy.edges(".lifted-heterogeneous").first();
    expect(lifted.data("label")).toBe("⚠ 3");
    // One more canonical edge under the same lifted edge.
    const g = addEdge(f.graph, f.leafIds[0][0], f.leafIds[1][2]).graph;
    const log = countMutations(cy, () => renderGraph(cy, g, app));
    expect([...log.touched]).toEqual([lifted.id()]);
    expect(log.byMethod).toEqual({ data: 1 });
    expect(lifted.data("label")).toBe("⚠ 4");
    expect(renderedGraph(cy).edges.get(lifted.id())!.members).toHaveLength(4);
  });
});

describe("renderer work — Cytoscape as a second writer", () => {
  it("does not snap a node back while Cytoscape is moving it (drag, layout animation)", () => {
    const cy = headless();
    const f = grid(2, 3);
    renderGraph(cy, f.graph, state());
    const dragged = cy.getElementById(f.leafIds[0][0]);
    dragged.position({ x: 999, y: 999 }); // Cytoscape moved it; the canonical graph has not changed yet
    // A render in the middle of the drag (the selection was cleared, say).
    const log = countMutations(cy, () => renderGraph(cy, f.graph, state({ hoveredId: f.leafIds[1][0] })));
    expect(log.byMethod.position).toBeUndefined();
    expect(dragged.position()).toEqual({ x: 999, y: 999 });
  });

  it("corrects selection that Cytoscape changed on its own", () => {
    const cy = headless();
    const f = grid(2, 3);
    const a = f.leafIds[0][0], b = f.leafIds[1][1];
    renderGraph(cy, f.graph, state({ selected: new Set([a]) }));
    // A tap makes Cytoscape select b and unselect a before the app reacts —
    // and the app may decide not to change its selection at all.
    cy.getElementById(a).unselect();
    cy.getElementById(b).select();
    const log = countMutations(cy, () => renderGraph(cy, f.graph, state({ selected: new Set([a]) })));
    expect(log.byMethod).toEqual({ select: 1, unselect: 1 });
    expect(cy.$(":selected").map((el) => el.id())).toEqual([a]);
  });

  it("rebuilds the canvas if it no longer holds what the renderer put there", () => {
    const cy = headless();
    const f = grid(2, 3);
    renderGraph(cy, f.graph, state());
    const expected = describeCanvas(cy);
    cy.getElementById(f.groupIds[0]).remove(); // takes its children and their edges with it
    cy.add({ group: "nodes", data: { id: "stray" } });
    renderGraph(cy, f.graph, state());
    expect(describeCanvas(cy)).toEqual(expected);
  });

  it("clears a canvas it has never drawn on before using it", () => {
    const cy = headless();
    cy.add({ group: "nodes", data: { id: "left-over" } });
    const f = grid(1, 2);
    renderGraph(cy, f.graph, state());
    expect(cy.getElementById("left-over").length).toBe(0);
    expect(cy.nodes().length).toBe(3);
  });
});
