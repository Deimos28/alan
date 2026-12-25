// ---------------------------------------------------------------------------
// Differential test for the renderer.
//
// A random sequence of interactions and edits is replayed against ONE
// long-lived Cytoscape instance. After every step, what Cytoscape holds is
// compared with a fresh computation of the visible state:
//
//   * against buildVisibleGraph — identities, endpoints, parents, labels,
//     colours, sizes, dashed state, heterogeneous badge, positions,
//     selection, hover;
//   * against computeVisibility directly — the set of resident elements is
//     exactly "visible nodes + shown canonical edges + lifted edges", so no
//     hidden element is resident and no visible one is missing;
//   * against a second Cytoscape instance that never saw the history;
//   * against the renderer's own record of the canvas (lifted membership).
//
// Counts alone would not catch a stale label or a lifted edge left on the
// wrong endpoints, so the comparison is element by element.
// ---------------------------------------------------------------------------

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import cytoscape from "cytoscape";
import type { Core } from "cytoscape";
import { renderGraph, renderedGraph, STYLESHEET } from "./renderer";
import { buildVisibleGraph } from "./visibleGraph";
import { computeVisibility } from "./visibility";
import { countMutations, describeCanvas, describeVisible } from "./test-utils/cyInspect";
import { addNode, addEdge, deleteElements, moveNode, reparentNode, renameNode } from "./graph";
import type { Graph, AppState, BudaNode, BudaEdge } from "./graph";
import { PALETTE, SIZE_PX, WIDTH_PX, runtimeRenderState } from "./styling";
import type { ColourToken, SizeToken, WidthToken } from "./styling";

function headless(): Core {
  return cytoscape({ headless: true, styleEnabled: true, elements: [], style: STYLESHEET });
}

// ---- model ---------------------------------------------------------------------

interface Model {
  graph: Graph;
  appState: AppState;
  hiddenNodes: Set<string>;
  hiddenEdges: Set<string>;
}

const COLOURS = Object.keys(PALETTE) as ColourToken[];
const SIZES = Object.keys(SIZE_PX) as SizeToken[];
const WIDTHS = Object.keys(WIDTH_PX) as WidthToken[];

type Op =
  | { t: "toggle"; i: number }
  | { t: "select"; picks: number[]; lifted: boolean }
  | { t: "hover"; i: number | null }
  | { t: "nodeStyle"; i: number; colour: number | null; size: number | null }
  | { t: "edgeStyle"; i: number; colour: number | null; width: number | null }
  | { t: "hideNode"; i: number }
  | { t: "hideEdge"; i: number }
  | { t: "rename"; i: number; label: string }
  | { t: "reparent"; i: number; j: number | null }
  | { t: "move"; i: number; dx: number; dy: number }
  | { t: "delete"; i: number }
  | { t: "addNode"; parent: number | null }
  | { t: "addEdge"; i: number; j: number }
  | { t: "noop" };

const idx = fc.nat({ max: 10_000 });
const maybe = <T>(arb: fc.Arbitrary<T>) => fc.option(arb, { nil: null });

const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 8, arbitrary: fc.record({ t: fc.constant("toggle" as const), i: idx }) },
  { weight: 4, arbitrary: fc.record({ t: fc.constant("select" as const), picks: fc.array(idx, { maxLength: 4 }), lifted: fc.boolean() }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant("hover" as const), i: maybe(idx) }) },
  { weight: 4, arbitrary: fc.record({ t: fc.constant("nodeStyle" as const), i: idx, colour: maybe(idx), size: maybe(idx) }) },
  { weight: 4, arbitrary: fc.record({ t: fc.constant("edgeStyle" as const), i: idx, colour: maybe(idx), width: maybe(idx) }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant("hideNode" as const), i: idx }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant("hideEdge" as const), i: idx }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant("rename" as const), i: idx, label: fc.string({ maxLength: 6 }) }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant("reparent" as const), i: idx, j: maybe(idx) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant("move" as const), i: idx, dx: fc.integer({ min: -50, max: 50 }), dy: fc.integer({ min: -50, max: 50 }) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant("delete" as const), i: idx }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant("addNode" as const), parent: maybe(idx) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant("addEdge" as const), i: idx, j: idx }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant("noop" as const) }) },
);

/** A random forest: node i+1 hangs under an earlier node or is a root. */
function graphArb(maxNodes: number, maxEdges: number): fc.Arbitrary<Graph> {
  return fc.record({
    parents: fc.array(fc.integer({ min: -2, max: maxNodes }), { minLength: 2, maxLength: maxNodes }),
    edges: fc.array(fc.tuple(idx, idx), { maxLength: maxEdges }),
  }).map(({ parents, edges }) => {
    const nodes: BudaNode[] = parents.map((p, i) => ({
      id: `n${i + 1}`,
      label: `L${i + 1}`,
      parent: i > 0 && p >= 0 ? `n${(p % i) + 1}` : null,
      sourceRowId: null,
      position: { x: (i % 7) * 150, y: Math.floor(i / 7) * 90 },
      annotation: false,
    }));
    let nextId = nodes.length + 1;
    const budaEdges: BudaEdge[] = [];
    for (const [a, b] of edges) {
      const na = nodes[a % nodes.length].id, nb = nodes[b % nodes.length].id;
      if (na === nb) continue;
      budaEdges.push({ id: `n${nextId++}`, a: na, b: nb });
    }
    return { nodes, edges: budaEdges, nextId };
  });
}

function apply(m: Model, op: Op): Model {
  const { graph } = m;
  const nodeAt = (i: number) => (graph.nodes.length ? graph.nodes[i % graph.nodes.length] : undefined);
  const edgeAt = (i: number) => (graph.edges.length ? graph.edges[i % graph.edges.length] : undefined);
  const flip = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  };
  switch (op.t) {
    case "toggle": {
      const containers = [...new Set(graph.nodes.map((n) => n.parent).filter((p): p is string => p !== null))];
      if (containers.length === 0) return m;
      return { ...m, appState: { ...m.appState, collapsed: flip(m.appState.collapsed, containers[op.i % containers.length]) } };
    }
    case "select": {
      const pool = [
        ...graph.nodes.map((n) => n.id),
        ...graph.edges.map((e) => (op.lifted ? `lifted:${e.id}` : e.id)),
      ];
      const selected = new Set(pool.length ? op.picks.map((p) => pool[p % pool.length]) : []);
      return { ...m, appState: { ...m.appState, selected } };
    }
    case "hover":
      return { ...m, appState: { ...m.appState, hoveredId: op.i === null ? null : nodeAt(op.i)?.id ?? null } };
    case "nodeStyle": {
      const n = nodeAt(op.i);
      if (!n) return m;
      runtimeRenderState.set(n.id, {
        colour: op.colour === null ? undefined : PALETTE[COLOURS[op.colour % COLOURS.length]],
        size: op.size === null ? undefined : SIZE_PX[SIZES[op.size % SIZES.length]],
      });
      return m;
    }
    case "edgeStyle": {
      const e = edgeAt(op.i);
      if (!e) return m;
      runtimeRenderState.set(e.id, {
        colour: op.colour === null ? undefined : PALETTE[COLOURS[op.colour % COLOURS.length]],
        width: op.width === null ? undefined : WIDTH_PX[WIDTHS[op.width % WIDTHS.length]],
      });
      return m;
    }
    case "hideNode": {
      const n = nodeAt(op.i);
      return n ? { ...m, hiddenNodes: flip(m.hiddenNodes, n.id) } : m;
    }
    case "hideEdge": {
      const e = edgeAt(op.i);
      return e ? { ...m, hiddenEdges: flip(m.hiddenEdges, e.id) } : m;
    }
    case "rename": {
      const n = nodeAt(op.i);
      return n ? { ...m, graph: renameNode(graph, n.id, op.label) } : m;
    }
    case "reparent": {
      const n = nodeAt(op.i);
      if (!n) return m;
      return { ...m, graph: reparentNode(graph, n.id, op.j === null ? null : nodeAt(op.j)!.id) };
    }
    case "move": {
      const n = nodeAt(op.i);
      return n ? { ...m, graph: moveNode(graph, n.id, { x: n.position.x + op.dx, y: n.position.y + op.dy }) } : m;
    }
    case "delete": {
      const n = nodeAt(op.i);
      return n && graph.nodes.length > 2 ? { ...m, graph: deleteElements(graph, new Set([n.id])) } : m;
    }
    case "addNode":
      return { ...m, graph: addNode(graph, { x: 33, y: 44 }, op.parent === null ? null : nodeAt(op.parent)?.id ?? null).graph };
    case "addEdge": {
      const a = nodeAt(op.i), b = nodeAt(op.j);
      return a && b && a.id !== b.id ? { ...m, graph: addEdge(graph, a.id, b.id).graph } : m;
    }
    case "noop":
      return m;
  }
}

// ---- the check -------------------------------------------------------------------

function check(cy: Core, m: Model): void {
  const fresh = buildVisibleGraph(m.graph, m.appState, m.hiddenNodes, m.hiddenEdges, runtimeRenderState);

  // 1. Cytoscape equals the fresh visible state, element by element.
  expect(describeCanvas(cy)).toEqual(describeVisible(fresh));

  // 2. Residency, straight from computeVisibility: nothing hidden is in
  //    Cytoscape, and everything it says is shown is there. (A node under a
  //    rule-hidden container is not in hiddenIds but is not shown either.)
  const vis = computeVisibility(m.graph, m.appState.collapsed, m.hiddenNodes, m.hiddenEdges);
  const byId = new Map(m.graph.nodes.map((n) => [n.id, n]));
  const shown = (id: string): boolean => {
    for (let cur = byId.get(id), hops = 0; cur; cur = cur.parent === null ? undefined : byId.get(cur.parent)) {
      if (vis.hiddenIds.has(cur.id) || hops++ > byId.size) return false;
      if (cur.parent === null) return true;
    }
    return false;
  };
  const expectedIds = new Set<string>();
  for (const n of m.graph.nodes) if (shown(n.id)) expectedIds.add(n.id);
  for (const e of m.graph.edges) if (!vis.hiddenEdgeIds.has(e.id) && shown(e.a) && shown(e.b)) expectedIds.add(e.id);
  for (const le of vis.liftedEdges) if (shown(le.a) && shown(le.b)) expectedIds.add(le.id);
  const residentIds = new Set(cy.elements().map((el) => el.id()).filter((id) => !id.endsWith(":stripe")));
  expect(residentIds).toEqual(expectedIds);

  // 3. Lifted membership is carried by the visible graph, never by
  //    Cytoscape — and the renderer's record of the canvas has it, current,
  //    after any history.
  const liftedById = new Map(vis.liftedEdges.map((le) => [le.id, le]));
  const record = renderedGraph(cy);
  expect(record.edges.size).toBe(fresh.edges.length);
  expect(record.nodes.size).toBe(fresh.nodes.length);
  for (const e of fresh.edges) {
    if (!e.lifted) expect(e.members).toEqual([e.id]);
    else expect(e.members).toEqual(liftedById.get(e.id.replace(/:stripe$/, ""))!.underlyingCanonicalIds);
    expect(record.edges.get(e.id)!.members).toEqual(e.members);
  }

  // 4. Every child's parent is resident (parents exist before children).
  cy.nodes().forEach((el) => {
    const parent = el.data("parent") as string | undefined;
    if (parent !== undefined) expect(cy.getElementById(parent).length).toBe(1);
  });
}

function run(graph: Graph, ops: Op[]): void {
  runtimeRenderState.clear();
  const cy = headless();
  let m: Model = {
    graph,
    appState: { collapsed: new Set(), selected: new Set(), hoveredId: null },
    hiddenNodes: new Set(),
    hiddenEdges: new Set(),
  };
  const render = (target: Core) => renderGraph(target, m.graph, m.appState, m.hiddenNodes, m.hiddenEdges);
  render(cy);
  check(cy, m);
  for (const op of ops) {
    m = apply(m, op);
    render(cy);
    check(cy, m);
  }
  // Rendering the final state once more mutates nothing.
  expect(countMutations(cy, () => render(cy)).calls).toBe(0);
  // A canvas that never saw the history shows the same thing.
  const clean = headless();
  render(clean);
  expect(describeCanvas(cy)).toEqual(describeCanvas(clean));
  cy.destroy();
  clean.destroy();
  runtimeRenderState.clear();
}

describe("renderer — differential test against a fresh visible state", () => {
  it("small graphs, long random histories", () => {
    fc.assert(
      fc.property(graphArb(12, 16), fc.array(opArb, { minLength: 1, maxLength: 40 }), run),
      { numRuns: 150 },
    );
  });

  it("medium graphs", () => {
    fc.assert(
      fc.property(graphArb(120, 260), fc.array(opArb, { minLength: 5, maxLength: 30 }), run),
      { numRuns: 25 },
    );
  });

  it("an element that disappears comes back identical", () => {
    // parent{child} — other, with a styled, selected child.
    const r1 = addNode({ nodes: [], edges: [], nextId: 1 }, { x: 0, y: 0 }, null, "Parent");
    const r2 = addNode(r1.graph, { x: 40, y: 60 }, r1.nodeId, "Child");
    const r3 = addNode(r2.graph, { x: 300, y: 0 }, null, "Other");
    const r4 = addEdge(r3.graph, r2.nodeId, r3.nodeId);
    runtimeRenderState.clear();
    runtimeRenderState.set(r2.nodeId, { colour: PALETTE.red, size: SIZE_PX.xl });
    runtimeRenderState.set(r4.edgeId!, { colour: PALETTE.blue, width: WIDTH_PX.heavy });
    const cy = headless();
    const open: AppState = { collapsed: new Set(), selected: new Set([r2.nodeId, r4.edgeId!]), hoveredId: null };
    const closed: AppState = { ...open, collapsed: new Set([r1.nodeId]) };

    renderGraph(cy, r4.graph, open);
    const before = describeCanvas(cy);
    renderGraph(cy, r4.graph, closed);
    expect(cy.getElementById(r2.nodeId).length).toBe(0);
    expect(cy.getElementById(r4.edgeId!).length).toBe(0);
    renderGraph(cy, r4.graph, open);
    expect(describeCanvas(cy)).toEqual(before);
    expect(cy.getElementById(r2.nodeId).selected()).toBe(true);
    expect(cy.getElementById(r2.nodeId).position()).toEqual({ x: 40, y: 60 });
    runtimeRenderState.clear();
  });
});
