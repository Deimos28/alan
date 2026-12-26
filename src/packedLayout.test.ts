// ---------------------------------------------------------------------------
// Packed layout of large graphs, end to end below the React layer:
//
//   buildVisibleGraph   positions come from a nested grid of what is visible
//   renderGraph         nodes are not grabbable; the toggled box keeps its
//                       place on screen
//   fitToContent        frames the canvas
//
// Real Cytoscape, headless. The packing itself is tested in
// packLayout.test.ts; these tests are about when it is used and what the
// canvas does with it.
// ---------------------------------------------------------------------------

import { describe, it, expect, beforeEach } from "vitest";
import fc from "fast-check";
import cytoscape from "cytoscape";
import type { Core } from "cytoscape";
import { renderGraph, fitToContent, STYLESHEET } from "./renderer";
import { buildVisibleGraph, usesPackedLayout } from "./visibleGraph";
import { OVERVIEW_ELEMENT_BUDGET } from "./initialCollapse";
import { PACK } from "./packLayout";
import { countMutations } from "./test-utils/cyInspect";
import { defaultAppState } from "./graph";
import type { Graph, AppState, BudaNode, BudaEdge } from "./graph";
import { runtimeRenderState, SIZE_PX } from "./styling";


function headless(): Core {
  return cytoscape({ headless: true, styleEnabled: true, elements: [], style: STYLESHEET });
}

const state = (collapsed: Iterable<string> = [], over: Partial<AppState> = {}): AppState =>
  ({ ...defaultAppState(), collapsed: new Set(collapsed), ...over });

/**
 * sys › g0..g(groups-1) › leaves, every node on the projection's staircase
 * (one node per 80 px down), with enough edges to pass the element budget.
 */
function tree(groups: number, leavesPerGroup: number, edgesPerLeaf = 0): Graph {
  const nodes: BudaNode[] = [];
  const edges: BudaEdge[] = [];
  const push = (id: string, parent: string | null) => {
    nodes.push({ id, label: id, parent, sourceRowId: null, position: { x: 150, y: 100 + nodes.length * 80 }, annotation: false });
  };
  push("sys", null);
  for (let g = 0; g < groups; g++) {
    push(`g${g}`, "sys");
    for (let l = 0; l < leavesPerGroup; l++) push(`g${g}_l${String(l).padStart(3, "0")}`, `g${g}`);
  }
  let e = 0;
  for (let g = 0; g < groups; g++) {
    for (let l = 0; l < leavesPerGroup; l++) {
      for (let k = 1; k <= edgesPerLeaf; k++) {
        const to = `g${(g + k) % groups}_l${String((l + k) % leavesPerGroup).padStart(3, "0")}`;
        edges.push({ id: `e${e++}`, a: `g${g}_l${String(l).padStart(3, "0")}`, b: to });
      }
    }
  }
  return { nodes, edges, nextId: nodes.length + edges.length + 1 };
}

/** 311 nodes, 2,100 edges: over the budget. */
const large = () => tree(10, 30, 7);
/** 16 nodes, no edges: far under it. */
const small = () => tree(3, 4);
const groupsOf = (n: number) => Array.from({ length: n }, (_, g) => `g${g}`);

const positions = (graph: Graph, appState: AppState) =>
  new Map(buildVisibleGraph(graph, appState).nodes.filter((n) => n.position).map((n) => [n.id, n.position!]));

beforeEach(() => { runtimeRenderState.clear(); });

// ---------------------------------------------------------------------------
// Which graphs
// ---------------------------------------------------------------------------

describe("usesPackedLayout", () => {
  it("is the overview line: more canonical elements than the budget", () => {
    const at = tree(1, OVERVIEW_ELEMENT_BUDGET - 2);     // exactly the budget
    const over = tree(1, OVERVIEW_ELEMENT_BUDGET - 1);
    expect(at.nodes.length + at.edges.length).toBe(OVERVIEW_ELEMENT_BUDGET);
    expect(usesPackedLayout(at)).toBe(false);
    expect(usesPackedLayout(over)).toBe(true);
  });

  it("counts edges as well as nodes", () => {
    expect(large().nodes.length).toBeLessThan(OVERVIEW_ELEMENT_BUDGET);
    expect(usesPackedLayout(large())).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// buildVisibleGraph
// ---------------------------------------------------------------------------

describe("buildVisibleGraph — small graph", () => {
  it("keeps the stored positions and says so", () => {
    const graph = small();
    const visible = buildVisibleGraph(graph, state());
    expect(visible.layout).toBe("free");
    for (const n of visible.nodes) {
      if (n.compound) continue;
      expect(n.position).toEqual(graph.nodes.find((m) => m.id === n.id)!.position);
    }
  });
});

describe("buildVisibleGraph — large graph", () => {
  it("is packed, and the overview is a compact block instead of a strip", () => {
    const graph = large();
    const visible = buildVisibleGraph(graph, state(groupsOf(10)));
    expect(visible.layout).toBe("packed");
    const boxes = visible.nodes.filter((n) => !n.compound);
    expect(boxes.map((n) => n.id).sort()).toEqual(groupsOf(10).sort());
    const xs = boxes.map((n) => n.position!.x), ys = boxes.map((n) => n.position!.y);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    // Ten boxes: a few hundred pixels each way. The stored positions put
    // them on a strip 23,000 px tall.
    expect(w).toBeLessThan(1200);
    expect(h).toBeLessThan(600);
    expect(w).toBeGreaterThan(h);
  });

  it("does not read stored positions at all", () => {
    const graph = large();
    const scattered: Graph = { ...graph, nodes: graph.nodes.map((n, i) => ({ ...n, position: { x: i * 9999, y: -i * 7777 } })) };
    expect(positions(scattered, state(groupsOf(10)))).toEqual(positions(graph, state(groupsOf(10))));
  });

  it("is the same picture whatever is hidden behind the boxes", () => {
    // 30 leaves per group or 300: a collapsed group is one box either way.
    const a = positions(tree(10, 30, 7), state(groupsOf(10)));
    const b = positions(tree(10, 300, 1), state(groupsOf(10)));
    expect(b).toEqual(a);
  });

  it("places collapsed containers in label order, without overlap", () => {
    const at = positions(large(), state(groupsOf(10)));
    const reading = [...at.entries()].sort(([, p], [, q]) => p.y - q.y || p.x - q.x).map(([id]) => id);
    expect(reading).toEqual(groupsOf(10)); // g0 … g9
    const list = [...at.values()];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const dx = Math.abs(list[i].x - list[j].x), dy = Math.abs(list[i].y - list[j].y);
      // A collapsed container is 160 x 88 with its label below.
      expect(dx >= 160 || dy >= 88 + PACK.labelBand).toBe(true);
    }
  });

  it("opening a container makes room for its children and moves only what follows it", () => {
    const graph = large();
    const closed = positions(graph, state(groupsOf(10)));
    const opened = positions(graph, state(groupsOf(10).filter((g) => g !== "g3")));

    // g3 is now a compound: no position of its own, 30 children instead.
    expect(opened.has("g3")).toBe(false);
    const children = [...opened.keys()].filter((id) => id.startsWith("g3_"));
    expect(children.length).toBe(30);

    // What comes before g3 in reading order has not moved.
    for (const g of ["g0", "g1", "g2"]) expect(opened.get(g)).toEqual(closed.get(g));
    // What comes after has, and nothing sits on the opened box.
    const xs = children.map((id) => opened.get(id)!.x), ys = children.map((id) => opened.get(id)!.y);
    const box = { x1: Math.min(...xs) - 80, x2: Math.max(...xs) + 80, y1: Math.min(...ys) - 44, y2: Math.max(...ys) + 44 };
    for (const g of ["g4", "g5", "g6", "g7", "g8", "g9"]) {
      const p = opened.get(g)!;
      expect(p).not.toEqual(closed.get(g));
      expect(p.x > box.x1 && p.x < box.x2 && p.y > box.y1 && p.y < box.y2).toBe(false);
    }
  });

  it("closing it again restores the overview exactly", () => {
    const graph = large();
    const before = positions(graph, state(groupsOf(10)));
    positions(graph, state(groupsOf(9)));
    expect(positions(graph, state(groupsOf(10)))).toEqual(before);
  });

  it("leaves room for a rule-driven size", () => {
    const graph = large();
    const plain = positions(graph, state(groupsOf(10)));
    const styles = new Map([["g0", { size: SIZE_PX.xl }]]);
    const sized = new Map(buildVisibleGraph(graph, state(groupsOf(10)), new Set(), new Set(), styles).nodes
      .filter((n) => n.position).map((n) => [n.id, n.position!]));
    // g1 sits right of g0 and is pushed by exactly g0's extra width.
    expect(sized.get("g1")!.x - plain.get("g1")!.x).toBe(SIZE_PX.xl.width - PACK.leafWidth);
  });

  it("a node hidden by a rule leaves no gap", () => {
    const graph = large();
    const all = positions(graph, state(groupsOf(10)));
    const without = new Map(buildVisibleGraph(graph, state(groupsOf(10)), new Set(["g0"])).nodes
      .filter((n) => n.position).map((n) => [n.id, n.position!]));
    expect(without.has("g0")).toBe(false);
    // g1 takes the first slot.
    expect(without.get("g1")).toEqual(all.get("g0"));
  });

  it("selection and hover do not move anything", () => {
    const graph = large();
    const base = positions(graph, state(groupsOf(10)));
    expect(positions(graph, state(groupsOf(10), { selected: new Set(["g2"]), hoveredId: "g5" }))).toEqual(base);
  });
});

// ---------------------------------------------------------------------------
// renderGraph on a real canvas
// ---------------------------------------------------------------------------

describe("renderGraph — packed layout", () => {
  it("puts every visible box where the visible graph says", () => {
    const cy = headless();
    const graph = large();
    const appState = state(groupsOf(10).filter((g) => g !== "g4"));
    renderGraph(cy, graph, appState);
    for (const [id, p] of positions(graph, appState)) expect(cy.getElementById(id).position()).toEqual(p);
  });

  it("nodes cannot be grabbed on a large graph", () => {
    const cy = headless();
    renderGraph(cy, large(), state(groupsOf(10)));
    expect(cy.autoungrabify()).toBe(true);
    expect(cy.nodes().length).toBe(11);
    expect(cy.nodes().filter((n) => n.grabbable()).length).toBe(0);
  });

  it("and can on a small one, including after a large one was on the same canvas", () => {
    const cy = headless();
    renderGraph(cy, small(), state());
    expect(cy.autoungrabify()).toBe(false);
    renderGraph(cy, large(), state(groupsOf(10)));
    expect(cy.autoungrabify()).toBe(true);
    renderGraph(cy, small(), state());
    expect(cy.autoungrabify()).toBe(false);
    expect(cy.nodes().filter((n) => !n.grabbable()).length).toBe(0);
  });

  it("does nothing to a small graph that it did not do before", () => {
    // The work counters in renderer.work.test.ts hold exact figures for
    // free layouts; this is the specific claim: no pan, no grab setting.
    const cy = headless();
    const graph = small();
    renderGraph(cy, graph, state());
    cy.viewport({ zoom: 1.5, pan: { x: 33, y: 44 } });
    const log = countMutations(cy, () => { renderGraph(cy, graph, state(["g1"])); });
    expect(log.byMethod.panBy ?? 0).toBe(0);
    expect(log.byMethod.autoungrabify ?? 0).toBe(0);
    expect(cy.pan()).toEqual({ x: 33, y: 44 });
    expect(cy.zoom()).toBe(1.5);
  });

  /** Top-left corner of a node's box on screen. */
  const onScreen = (cy: Core, id: string) => {
    const b = cy.getElementById(id).renderedBoundingBox({ includeLabels: false, includeOverlays: false });
    return { x: b.x1, y: b.y1 };
  };
  const modelCorner = (cy: Core, id: string) => {
    const b = cy.getElementById(id).boundingBox({ includeLabels: false, includeOverlays: false });
    return { x: b.x1, y: b.y1 };
  };

  it("the box that was opened stays where it is on screen, although the layout moved it", () => {
    const cy = headless();
    const graph = large();
    renderGraph(cy, graph, state(groupsOf(10)));
    cy.viewport({ zoom: 0.7, pan: { x: 120, y: -40 } });

    // g7 is on a later row. Opening g2 first pushes it; then open g7.
    renderGraph(cy, graph, state(groupsOf(10).filter((g) => g !== "g2")));
    const screenBefore = onScreen(cy, "g7");
    const modelBefore = modelCorner(cy, "g7");
    const panBefore = { ...cy.pan() };

    renderGraph(cy, graph, state(groupsOf(10).filter((g) => g !== "g2" && g !== "g7")));

    const screenAfter = onScreen(cy, "g7");
    expect(screenAfter.x).toBeCloseTo(screenBefore.x, 6);
    expect(screenAfter.y).toBeCloseTo(screenBefore.y, 6);
    // The test would pass trivially if nothing had moved: it did, and the
    // pan made up for it.
    const modelAfter = modelCorner(cy, "g7");
    expect(modelAfter).not.toEqual(modelBefore);
    expect(cy.pan()).not.toEqual(panBefore);
    expect(cy.zoom()).toBe(0.7);
  });

  it("the box that was closed stays where it is on screen", () => {
    const cy = headless();
    const graph = large();
    const open = groupsOf(10).filter((g) => g !== "g2" && g !== "g7");
    renderGraph(cy, graph, state(open));
    cy.viewport({ zoom: 0.5, pan: { x: -300, y: 80 } });
    const before = onScreen(cy, "g7");
    renderGraph(cy, graph, state([...open, "g7"]));
    const after = onScreen(cy, "g7");
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it("holds the toggled box in place over any sequence of toggles", () => {
    const graph = large();
    fc.assert(fc.property(fc.array(fc.nat(9), { minLength: 1, maxLength: 12 }), (toggles) => {
      const cy = headless();
      const collapsed = new Set(groupsOf(10));
      renderGraph(cy, graph, state(collapsed));
      cy.viewport({ zoom: 0.6, pan: { x: 50, y: 70 } });
      for (const g of toggles) {
        const id = `g${g}`;
        const before = onScreen(cy, id);
        if (collapsed.has(id)) collapsed.delete(id); else collapsed.add(id);
        renderGraph(cy, graph, state(collapsed));
        const after = onScreen(cy, id);
        expect(after.x).toBeCloseTo(before.x, 5);
        expect(after.y).toBeCloseTo(before.y, 5);
        // And the canvas is what a fresh computation says.
        for (const [nid, p] of positions(graph, state(collapsed))) expect(cy.getElementById(nid).position()).toEqual(p);
      }
      cy.destroy();
    }), { numRuns: 25 });
  });

  it("does not pan on the first render, on a selection, or when several containers change at once", () => {
    const cy = headless();
    const graph = large();
    cy.viewport({ zoom: 0.8, pan: { x: 10, y: 20 } });
    renderGraph(cy, graph, state(groupsOf(10)));
    expect(cy.pan()).toEqual({ x: 10, y: 20 });

    renderGraph(cy, graph, state(groupsOf(10), { selected: new Set(["g3"]) }));
    expect(cy.pan()).toEqual({ x: 10, y: 20 });

    // Two at once (a projection change, a loaded session): no single box
    // to hold, so the viewport is left alone.
    renderGraph(cy, graph, state(groupsOf(8)));
    expect(cy.pan()).toEqual({ x: 10, y: 20 });
  });

  it("does not pan when the toggled container is not on the canvas", () => {
    // A collapse state can change for a container under a collapsed one
    // (the tree panel allows it). Nothing visible moved.
    const cy = headless();
    const nested = tree(10, 30, 7);
    nested.nodes.push({ id: "deep", label: "deep", parent: "g0", sourceRowId: null, position: { x: 0, y: 0 }, annotation: false });
    nested.nodes.push({ id: "deep_leaf", label: "deep_leaf", parent: "deep", sourceRowId: null, position: { x: 0, y: 0 }, annotation: false });
    renderGraph(cy, nested, state(groupsOf(10)));
    cy.viewport({ zoom: 1, pan: { x: 5, y: 6 } });
    renderGraph(cy, nested, state([...groupsOf(10), "deep"]));
    expect(cy.pan()).toEqual({ x: 5, y: 6 });
  });
});

// ---------------------------------------------------------------------------
// fitToContent
// ---------------------------------------------------------------------------

describe("fitToContent", () => {
  /** A headless canvas has no size. Give it one. */
  function canvas(width: number, height: number): Core {
    const cy = headless();
    Object.assign(cy, { width: () => width, height: () => height });
    return cy;
  }
  const addBox = (cy: Core, id: string, x: number, y: number) =>
    cy.add({ group: "nodes", data: { id, label: "" }, position: { x, y } });

  /** Where the content ends up on screen. */
  const rendered = (cy: Core) => cy.elements().renderedBoundingBox();

  it("puts large content inside the canvas, with the margin on every side", () => {
    const cy = canvas(800, 600);
    addBox(cy, "a", 0, 0);
    addBox(cy, "b", 5000, 3000);
    cy.viewport({ zoom: 3, pan: { x: -9999, y: 9999 } }); // looking elsewhere
    fitToContent(cy, { padding: 40 });
    const box = rendered(cy);
    expect(box.x1).toBeGreaterThanOrEqual(40 - 1e-6);
    expect(box.y1).toBeGreaterThanOrEqual(40 - 1e-6);
    expect(box.x2).toBeLessThanOrEqual(760 + 1e-6);
    expect(box.y2).toBeLessThanOrEqual(560 + 1e-6);
    // As large as the margin allows: it touches it on one axis…
    expect(Math.min(box.x1 - 40, box.y1 - 40)).toBeLessThan(1e-6);
    // …and is centred on the other.
    expect((box.x1 + box.x2) / 2).toBeCloseTo(400, 6);
    expect((box.y1 + box.y2) / 2).toBeCloseTo(300, 6);
    expect(cy.zoom()).toBeLessThan(1);
  });

  it("does not blow small content up: zoom stops at 100% and the content is centred", () => {
    const cy = canvas(800, 600);
    addBox(cy, "a", 1000, 1000);
    addBox(cy, "b", 1200, 1000);
    fitToContent(cy);
    expect(cy.zoom()).toBe(1);
    const box = rendered(cy);
    expect((box.x1 + box.x2) / 2).toBeCloseTo(400, 6);
    expect((box.y1 + box.y2) / 2).toBeCloseTo(300, 6);
  });

  it("zooms in when asked to (maxZoom)", () => {
    const cy = canvas(800, 600);
    addBox(cy, "a", 0, 0);
    fitToContent(cy, { maxZoom: Infinity, padding: 100 });
    expect(cy.zoom()).toBeGreaterThan(1);
    expect(cy.zoom()).toBeLessThanOrEqual(cy.maxZoom());
  });

  it("frames only the elements it is given", () => {
    const cy = canvas(800, 600);
    addBox(cy, "near", 0, 0);
    addBox(cy, "far", 90000, 90000);
    fitToContent(cy, { eles: cy.getElementById("near") });
    expect(cy.zoom()).toBe(1);
    const p = cy.getElementById("near").renderedPosition();
    expect(p.x).toBeCloseTo(400, 6);
    expect(p.y).toBeCloseTo(300, 6);
  });

  it("frames a packed overview at a legible size", () => {
    // The case that started this: a 10,000-row import. Ten collapsed
    // boxes must come out at their natural size, not as dots.
    const cy = canvas(830, 800);
    renderGraph(cy, large(), state(groupsOf(10)));
    fitToContent(cy);
    expect(cy.zoom()).toBeGreaterThan(0.6);
    const box = rendered(cy);
    expect(box.x1).toBeGreaterThanOrEqual(0);
    expect(box.x2).toBeLessThanOrEqual(830);
    expect(box.y1).toBeGreaterThanOrEqual(0);
    expect(box.y2).toBeLessThanOrEqual(800);
    const g0 = cy.getElementById("g0").renderedBoundingBox({ includeLabels: false });
    expect(g0.w).toBeGreaterThan(90);
  });

  it("leaves the viewport alone when there is nothing to frame or no canvas to frame it in", () => {
    const empty = canvas(800, 600);
    empty.viewport({ zoom: 2, pan: { x: 7, y: 8 } });
    fitToContent(empty);
    expect(empty.zoom()).toBe(2);
    expect(empty.pan()).toEqual({ x: 7, y: 8 });

    const unsized = canvas(0, 0); // a canvas that is not displayed
    addBox(unsized, "a", 0, 0);
    unsized.viewport({ zoom: 2, pan: { x: 7, y: 8 } });
    fitToContent(unsized);
    expect(unsized.zoom()).toBe(2);
    expect(unsized.pan()).toEqual({ x: 7, y: 8 });
  });

  it("still gives a usable zoom on a canvas smaller than the margins", () => {
    const cy = canvas(60, 60);
    addBox(cy, "a", 0, 0);
    addBox(cy, "b", 1000, 1000);
    fitToContent(cy, { padding: 200 });
    expect(cy.zoom()).toBeGreaterThan(0);
    expect(Number.isFinite(cy.pan().x + cy.pan().y)).toBe(true);
  });
});
