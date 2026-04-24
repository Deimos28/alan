// ---------------------------------------------------------------------------
// Renderer tests using Cytoscape headless mode.
// We verify the *structure* of what renderGraph produces — which elements
// exist, which are hidden, which classes are set — without a browser.
// ---------------------------------------------------------------------------

import { describe, it, expect, beforeEach } from "vitest";
import cytoscape from "cytoscape";
import type { Core } from "cytoscape";
import { renderGraph } from "./renderer";
import { addNode, addEdge, emptyGraph, defaultAppState } from "./graph";
import type { Graph, AppState } from "./graph";

function headless(): Core {
  return cytoscape({ headless: true, styleEnabled: true, elements: [], style: [] });
}

// ---------------------------------------------------------------------------
// Basic node rendering
// ---------------------------------------------------------------------------

describe("renderGraph — nodes", () => {
  let cy: Core;
  beforeEach(() => { cy = headless(); });

  it("adds nodes from the graph", () => {
    const { graph } = addNode(emptyGraph(), { x: 10, y: 20 }, null, "A");
    renderGraph(cy, graph, defaultAppState());
    expect(cy.nodes()).toHaveLength(1);
    expect(cy.nodes().first().data("label")).toBe("A");
  });

  it("removes a node that was deleted from the graph", () => {
    const { graph: g1 } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    renderGraph(cy, g1, defaultAppState());
    renderGraph(cy, emptyGraph(), defaultAppState());
    expect(cy.nodes()).toHaveLength(0);
  });

  it("sets compound parent relationship", () => {
    const { graph: g1, nodeId: parentId } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "P");
    const { graph: g2, nodeId: childId } = addNode(g1, { x: 10, y: 10 }, parentId, "C");
    renderGraph(cy, g2, defaultAppState());
    const child = cy.getElementById(childId);
    expect(child.data("parent")).toBe(parentId);
  });

  it("renders a newly created parent before reparented children", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    const { graph: g2, nodeId: b } = addNode(g1, { x: 100, y: 0 }, null, "B");
    renderGraph(cy, g2, defaultAppState());

    const { graph: g3, nodeId: groupId } = addNode(g2, { x: 50, y: 0 }, null, "Group");
    const grouped: Graph = {
      ...g3,
      nodes: g3.nodes.map((node) =>
        node.id === a || node.id === b ? { ...node, parent: groupId } : node,
      ),
    };

    renderGraph(cy, grouped, defaultAppState());
    expect(cy.getElementById(a).data("parent")).toBe(groupId);
    expect(cy.getElementById(b).data("parent")).toBe(groupId);
  });
});

// ---------------------------------------------------------------------------
// Edge rendering
// ---------------------------------------------------------------------------

describe("renderGraph — edges", () => {
  let cy: Core;
  beforeEach(() => { cy = headless(); });

  it("adds edges from the graph", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 0 }, null, "B");
    const { graph: g3 } = addEdge(g2, a, b);
    renderGraph(cy, g3, defaultAppState());
    expect(cy.edges()).toHaveLength(1);
  });

  it("removes an edge that was deleted from the graph", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 0 }, null, "B");
    const { graph: g3 } = addEdge(g2, a, b);
    renderGraph(cy, g3, defaultAppState());
    renderGraph(cy, g2, defaultAppState()); // edge removed
    expect(cy.edges()).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Selection sync — appState.selected is the source of truth
// ---------------------------------------------------------------------------

describe("renderGraph — selection", () => {
  let cy: Core;
  beforeEach(() => { cy = headless(); });

  it("selects nodes that are in appState.selected", () => {
    const { graph, nodeId } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    const appState: AppState = { ...defaultAppState(), selected: new Set([nodeId]) };
    renderGraph(cy, graph, appState);
    expect(cy.getElementById(nodeId).selected()).toBe(true);
  });

  it("deselects nodes that are not in appState.selected", () => {
    const { graph, nodeId } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    renderGraph(cy, graph, defaultAppState());
    expect(cy.getElementById(nodeId).selected()).toBe(false);
  });

  it("clears a previously selected node when removed from appState.selected", () => {
    const { graph, nodeId } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    const selected: AppState = { ...defaultAppState(), selected: new Set([nodeId]) };
    renderGraph(cy, graph, selected);
    renderGraph(cy, graph, defaultAppState());
    expect(cy.getElementById(nodeId).selected()).toBe(false);
  });

  it("selects multiple nodes when all are in appState.selected", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    const { graph: g2, nodeId: b } = addNode(g1, { x: 1, y: 0 }, null, "B");
    const appState: AppState = { ...defaultAppState(), selected: new Set([a, b]) };
    renderGraph(cy, g2, appState);
    expect(cy.getElementById(a).selected()).toBe(true);
    expect(cy.getElementById(b).selected()).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Collapse: hidden nodes and lifted edges
// ---------------------------------------------------------------------------

describe("renderGraph — collapse", () => {
  let cy: Core;
  let graph: Graph;
  let parentId: string, childId: string, otherId: string;

  beforeEach(() => {
    cy = headless();
    const r1 = addNode(emptyGraph(), { x: 0, y: 0 }, null, "Parent");
    parentId = r1.nodeId;
    const r2 = addNode(r1.graph, { x: 10, y: 10 }, parentId, "Child");
    childId = r2.nodeId;
    const r3 = addNode(r2.graph, { x: 100, y: 0 }, null, "Other");
    otherId = r3.nodeId;
    const r4 = addEdge(r3.graph, childId, otherId);
    graph = r4.graph;
  });

  it("hides children of a collapsed node", () => {
    const appState: AppState = { ...defaultAppState(), collapsed: new Set([parentId]) };
    renderGraph(cy, graph, appState);
    expect(cy.getElementById(childId).style("display")).toBe("none");
  });

  it("keeps the collapsed node itself visible", () => {
    const appState: AppState = { ...defaultAppState(), collapsed: new Set([parentId]) };
    renderGraph(cy, graph, appState);
    expect(cy.getElementById(parentId).style("display")).toBe("element");
  });

  it("creates a lifted edge with the 'lifted' class", () => {
    const appState: AppState = { ...defaultAppState(), collapsed: new Set([parentId]) };
    renderGraph(cy, graph, appState);
    const liftedId = `lifted:${graph.edges[0].id}`;
    const lifted = cy.getElementById(liftedId);
    expect(lifted.length).toBe(1);
    expect(lifted.hasClass("lifted")).toBe(true);
  });

  it("routes the lifted edge to the visible collapsed ancestor", () => {
    const appState: AppState = { ...defaultAppState(), collapsed: new Set([parentId]) };
    renderGraph(cy, graph, appState);
    const liftedId = `lifted:${graph.edges[0].id}`;
    const lifted = cy.getElementById(liftedId);
    expect(lifted.data("source")).toBe(parentId);
    expect(lifted.data("target")).toBe(otherId);
  });

  it("removes lifted edge when node is expanded again", () => {
    const collapsed: AppState = { ...defaultAppState(), collapsed: new Set([parentId]) };
    renderGraph(cy, graph, collapsed);
    renderGraph(cy, graph, defaultAppState()); // expand
    const liftedId = `lifted:${graph.edges[0].id}`;
    expect(cy.getElementById(liftedId).length).toBe(0);
  });

  it("does not create a lifted edge when both endpoints share the same collapsed ancestor", () => {
    const r = addNode(graph, { x: 20, y: 10 }, parentId, "Child2");
    const { graph: g2, nodeId: child2Id } = r;
    const { graph: g3 } = addEdge(g2, childId, child2Id);
    const appState: AppState = { ...defaultAppState(), collapsed: new Set([parentId]) };
    renderGraph(cy, g3, appState);
    const liftedId = `lifted:${g3.edges[1].id}`;
    expect(cy.getElementById(liftedId).length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Phase 3 — rule-based styling via runtimeRenderState
// ---------------------------------------------------------------------------

import { runtimeRenderState, PALETTE, SIZE_PX, DEFAULT_NODE_COLOUR } from "./styling";

describe("renderGraph — rule-hidden nodes (ruleHiddenIds)", () => {
  let cy: Core;
  let graph: Graph;
  let aId: string, bId: string;

  beforeEach(() => {
    cy = headless();
    const r1 = addNode(emptyGraph(), { x: 0,   y: 0 }, null, "A");
    aId = r1.nodeId;
    const r2 = addNode(r1.graph, { x: 100, y: 0 }, null, "B");
    bId = r2.nodeId;
    graph = r2.graph;
  });

  it("rule-hidden node gets display:none", () => {
    renderGraph(cy, graph, defaultAppState(), new Set([aId]));
    expect(cy.getElementById(aId).style("display")).toBe("none");
  });

  it("non-hidden node remains visible", () => {
    renderGraph(cy, graph, defaultAppState(), new Set([aId]));
    expect(cy.getElementById(bId).style("display")).toBe("element");
  });

  it("edge between rule-hidden node and visible node is suppressed (not lifted)", () => {
    const { graph: g2 } = addEdge(graph, aId, bId);
    renderGraph(cy, g2, defaultAppState(), new Set([aId]));
    // Canonical edge hidden
    expect(cy.getElementById(g2.edges[0].id).style("display")).toBe("none");
    // No lifted edge created — rule-hidden endpoints are removed, not lifted
    const liftedId = `lifted:${g2.edges[0].id}`;
    expect(cy.getElementById(liftedId).length).toBe(0);
  });

  it("toggling rule-hidden off restores display:element", () => {
    renderGraph(cy, graph, defaultAppState(), new Set([aId]));
    renderGraph(cy, graph, defaultAppState(), new Set()); // no longer hidden
    expect(cy.getElementById(aId).style("display")).toBe("element");
  });
});

describe("renderGraph — colour from runtimeRenderState", () => {
  let cy: Core;

  beforeEach(() => {
    cy = headless();
    runtimeRenderState.clear();
  });

  it("reads node colour from runtimeRenderState", () => {
    const { graph, nodeId } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    runtimeRenderState.set(nodeId, { colour: PALETTE["red"] });
    renderGraph(cy, graph, defaultAppState());
    expect(cy.getElementById(nodeId).data("color")).toBe(PALETTE["red"]);
  });

  it("falls back to DEFAULT_NODE_COLOUR when runtimeRenderState has no entry", () => {
    const { graph, nodeId } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    renderGraph(cy, graph, defaultAppState());
    expect(cy.getElementById(nodeId).data("color")).toBe(DEFAULT_NODE_COLOUR);
  });
});

describe("renderGraph — size from runtimeRenderState", () => {
  let cy: Core;

  beforeEach(() => {
    cy = headless();
    runtimeRenderState.clear();
  });

  it("applies xl size style to a leaf node", () => {
    const { graph, nodeId } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    runtimeRenderState.set(nodeId, { size: SIZE_PX["xl"] });
    renderGraph(cy, graph, defaultAppState());
    expect(parseFloat(cy.getElementById(nodeId).style("width") as string)).toBe(SIZE_PX["xl"].width);
    expect(parseFloat(cy.getElementById(nodeId).style("height") as string)).toBe(SIZE_PX["xl"].height);
  });
});

describe("renderGraph — hidden-before-lifting (spec §4.2-4.4)", () => {
  let cy: Core;

  beforeEach(() => { cy = headless(); });

  it("collapse lifts edge through visible ancestor when child is collapse-hidden", () => {
    //   parent (collapsed)
    //   └── child ─── other
    const r1 = addNode(emptyGraph(), { x: 0, y: 0 }, null, "Parent");
    const r2 = addNode(r1.graph, { x: 10, y: 10 }, r1.nodeId, "Child");
    const r3 = addNode(r2.graph, { x: 100, y: 0 }, null, "Other");
    const { graph } = addEdge(r3.graph, r2.nodeId, r3.nodeId);
    const appState: AppState = { ...defaultAppState(), collapsed: new Set([r1.nodeId]) };
    renderGraph(cy, graph, appState, new Set());
    const liftedId = `lifted:${graph.edges[0].id}`;
    expect(cy.getElementById(liftedId).length).toBe(1);
  });

  it("rule-hidden child does NOT produce a lifted edge (removed, not lifted)", () => {
    //   parent ─── other
    //   └── child (rule-hidden)  ─── other
    const r1 = addNode(emptyGraph(), { x: 0, y: 0 }, null, "Parent");
    const r2 = addNode(r1.graph, { x: 10, y: 10 }, r1.nodeId, "Child");
    const r3 = addNode(r2.graph, { x: 100, y: 0 }, null, "Other");
    const { graph } = addEdge(r3.graph, r2.nodeId, r3.nodeId);
    // Child is rule-hidden; parent is NOT collapsed
    renderGraph(cy, graph, defaultAppState(), new Set([r2.nodeId]));
    const liftedId = `lifted:${graph.edges[0].id}`;
    expect(cy.getElementById(liftedId).length).toBe(0);
  });

  it("collapsing node with rule-hidden descendant: edge is absent (not lifted)", () => {
    //   parent (collapsed)
    //   └── child (rule-hidden) ─── other
    const r1 = addNode(emptyGraph(), { x: 0, y: 0 }, null, "Parent");
    const r2 = addNode(r1.graph, { x: 10, y: 10 }, r1.nodeId, "Child");
    const r3 = addNode(r2.graph, { x: 100, y: 0 }, null, "Other");
    const { graph } = addEdge(r3.graph, r2.nodeId, r3.nodeId);
    const appState: AppState = { ...defaultAppState(), collapsed: new Set([r1.nodeId]) };
    // Child is both collapse-hidden AND rule-hidden
    renderGraph(cy, graph, appState, new Set([r2.nodeId]));
    const liftedId = `lifted:${graph.edges[0].id}`;
    // Rule-hidden child: edge was culled before lifting step → no lifted edge
    expect(cy.getElementById(liftedId).length).toBe(0);
  });

  it("position of visible node unchanged after rule-hiding an unrelated node", () => {
    const r1 = addNode(emptyGraph(), { x: 50, y: 75 }, null, "A");
    const r2 = addNode(r1.graph, { x: 200, y: 75 }, null, "B");
    renderGraph(cy, r2.graph, defaultAppState(), new Set()); // baseline
    const posBefore = cy.getElementById(r1.nodeId).position();

    renderGraph(cy, r2.graph, defaultAppState(), new Set([r2.nodeId])); // hide B
    const posAfter = cy.getElementById(r1.nodeId).position();

    // A's position must not shift when B is hidden (display:none semantics)
    expect(posAfter.x).toBeCloseTo(posBefore.x, 5);
    expect(posAfter.y).toBeCloseTo(posBefore.y, 5);
  });
});

// ---------------------------------------------------------------------------
// Phase 5 — edge styling via runtimeRenderState
// ---------------------------------------------------------------------------

describe("renderGraph — edge colour and width from runtimeRenderState", () => {
  let cy: Core;
  beforeEach(() => { cy = headless(); runtimeRenderState.clear(); });

  function twoNodesOneEdge(): { graph: Graph; edgeId: string } {
    const r1 = addNode(emptyGraph(),   { x: 0,   y: 0 }, null, "A");
    const r2 = addNode(r1.graph,       { x: 100, y: 0 }, null, "B");
    const r3 = addEdge(r2.graph, r1.nodeId, r2.nodeId);
    return { graph: r3.graph, edgeId: r3.graph.edges[0].id };
  }

  it("applies cached edge colour inline on the rendered edge", () => {
    const { graph, edgeId } = twoNodesOneEdge();
    runtimeRenderState.set(edgeId, { colour: PALETTE["red"] });
    renderGraph(cy, graph, defaultAppState());
    expect(cy.getElementById(edgeId).style("line-color")).toContain("239"); // red
  });

  it("applies cached edge width inline", () => {
    const { graph, edgeId } = twoNodesOneEdge();
    runtimeRenderState.set(edgeId, { width: 5 });
    renderGraph(cy, graph, defaultAppState());
    expect(parseFloat(cy.getElementById(edgeId).style("width") as string)).toBe(5);
  });

  it("falls back to stylesheet defaults when no cached entry exists", () => {
    const { graph, edgeId } = twoNodesOneEdge();
    renderGraph(cy, graph, defaultAppState());
    // With no cached entry, line-color resolves from the edge stylesheet rule.
    const colour = cy.getElementById(edgeId).style("line-color") as string;
    expect(colour).toBeTruthy();
  });

  it("clears inline colour when the cached entry is removed on a subsequent render", () => {
    const { graph, edgeId } = twoNodesOneEdge();
    runtimeRenderState.set(edgeId, { colour: PALETTE["red"] });
    renderGraph(cy, graph, defaultAppState());
    runtimeRenderState.clear();
    renderGraph(cy, graph, defaultAppState());
    // Inline colour cleared → stylesheet default colour applies.
    const colour = cy.getElementById(edgeId).style("line-color") as string;
    expect(colour).not.toContain("239"); // not red anymore
  });
});

describe("renderGraph — homogeneous lifted edge style inheritance (spec §4.6)", () => {
  let cy: Core;
  beforeEach(() => { cy = headless(); runtimeRenderState.clear(); });

  function collapseScenario(): { graph: Graph; appState: AppState; edgeIds: string[]; parentId: string; otherId: string } {
    // parent (collapsed)
    //   ├── a ── other
    //   └── b ── other     (two canonical edges both lifting to parent→other)
    const r1 = addNode(emptyGraph(), { x: 0,   y: 0   }, null, "Parent");
    const r2 = addNode(r1.graph,     { x: 10,  y: 10  }, r1.nodeId, "A");
    const r3 = addNode(r2.graph,     { x: 20,  y: 20  }, r1.nodeId, "B");
    const r4 = addNode(r3.graph,     { x: 100, y: 0   }, null, "Other");
    const r5 = addEdge(r4.graph, r2.nodeId, r4.nodeId);
    const r6 = addEdge(r5.graph, r3.nodeId, r4.nodeId);
    return {
      graph: r6.graph,
      appState: { ...defaultAppState(), collapsed: new Set([r1.nodeId]) },
      edgeIds: r6.graph.edges.map(e => e.id),
      parentId: r1.nodeId,
      otherId: r4.nodeId,
    };
  }

  it("inherits colour when all underlying edges agree", () => {
    const { graph, appState, edgeIds } = collapseScenario();
    runtimeRenderState.set(edgeIds[0], { colour: PALETTE["red"] });
    runtimeRenderState.set(edgeIds[1], { colour: PALETTE["red"] });
    renderGraph(cy, graph, appState);
    const liftedId = `lifted:${edgeIds[0]}`;
    const lifted = cy.getElementById(liftedId);
    expect(lifted.length).toBe(1);
    expect(lifted.style("line-color") as string).toContain("239"); // red
  });

  it("inherits width when all underlying edges agree", () => {
    const { graph, appState, edgeIds } = collapseScenario();
    runtimeRenderState.set(edgeIds[0], { width: 5 });
    runtimeRenderState.set(edgeIds[1], { width: 5 });
    renderGraph(cy, graph, appState);
    const liftedId = `lifted:${edgeIds[0]}`;
    expect(parseFloat(cy.getElementById(liftedId).style("width") as string)).toBe(5);
  });

  it("does NOT inherit when underlying colours disagree (falls back to stylesheet default)", () => {
    const { graph, appState, edgeIds } = collapseScenario();
    runtimeRenderState.set(edgeIds[0], { colour: PALETTE["red"] });
    runtimeRenderState.set(edgeIds[1], { colour: PALETTE["blue"] });
    renderGraph(cy, graph, appState);
    const liftedId = `lifted:${edgeIds[0]}`;
    const colour = cy.getElementById(liftedId).style("line-color") as string;
    // Neither the red rgb nor the blue rgb leaked through; the lifted
    // stylesheet default colour (#9ca3af / grey) applies.
    expect(colour).not.toContain("239"); // not red
    expect(colour).not.toContain("246"); // not blue (3b82f6 → rgb(59, 130, 246))
  });

  it("a lifted edge representing a single canonical edge inherits that one", () => {
    // parent (collapsed)
    //   └── a ── other     (single canonical edge)
    const r1 = addNode(emptyGraph(), { x: 0, y: 0 }, null, "Parent");
    const r2 = addNode(r1.graph,     { x: 10, y: 10 }, r1.nodeId, "A");
    const r3 = addNode(r2.graph,     { x: 100, y: 0 }, null, "Other");
    const { graph } = addEdge(r3.graph, r2.nodeId, r3.nodeId);
    const edgeId = graph.edges[0].id;
    runtimeRenderState.set(edgeId, { colour: PALETTE["amber"] });

    const appState: AppState = { ...defaultAppState(), collapsed: new Set([r1.nodeId]) };
    renderGraph(cy, graph, appState);
    const lifted = cy.getElementById(`lifted:${edgeId}`);
    // amber = #f59e0b → rgb(245, 158, 11); unique digit string "245"
    expect(lifted.style("line-color") as string).toContain("245");
  });
});

describe("renderGraph — rule-hidden edges are culled before lifting", () => {
  let cy: Core;
  beforeEach(() => { cy = headless(); runtimeRenderState.clear(); });

  it("rule-hidden edge gets display:none when both endpoints visible", () => {
    const r1 = addNode(emptyGraph(),   { x: 0,   y: 0 }, null, "A");
    const r2 = addNode(r1.graph,       { x: 100, y: 0 }, null, "B");
    const { graph } = addEdge(r2.graph, r1.nodeId, r2.nodeId);
    const edgeId = graph.edges[0].id;

    renderGraph(cy, graph, defaultAppState(), new Set(), new Set([edgeId]));
    expect(cy.getElementById(edgeId).style("display")).toBe("none");
  });

  it("rule-hidden edge does NOT lift through a collapsed ancestor", () => {
    //   parent (collapsed)
    //   └── child ── other
    //   The canonical edge is rule-hidden → should not produce a lifted edge.
    const r1 = addNode(emptyGraph(), { x: 0, y: 0 }, null, "Parent");
    const r2 = addNode(r1.graph,     { x: 10, y: 10 }, r1.nodeId, "Child");
    const r3 = addNode(r2.graph,     { x: 100, y: 0 }, null, "Other");
    const { graph } = addEdge(r3.graph, r2.nodeId, r3.nodeId);
    const edgeId = graph.edges[0].id;
    const appState: AppState = { ...defaultAppState(), collapsed: new Set([r1.nodeId]) };

    renderGraph(cy, graph, appState, new Set(), new Set([edgeId]));
    const liftedId = `lifted:${edgeId}`;
    expect(cy.getElementById(liftedId).length).toBe(0);
  });
});
