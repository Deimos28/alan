// ---------------------------------------------------------------------------
// Renderer tests using Cytoscape headless mode.
// We verify the *structure* of what renderGraph produces — which elements
// exist, which are hidden, which classes are set — without a browser.
// ---------------------------------------------------------------------------

import { describe, it, expect, beforeEach } from "vitest";
import cytoscape from "cytoscape";
import type { Core } from "cytoscape";
import { renderGraph, STYLESHEET, applyRuleHighlight } from "./renderer";
import { addNode, addEdge, emptyGraph, defaultAppState } from "./graph";
import type { Graph, AppState } from "./graph";

function headless(): Core {
  return cytoscape({ headless: true, styleEnabled: true, elements: [], style: [] });
}

/** Cytoscape holds the visible graph and nothing else, so "hidden" means
 *  "not in Cytoscape" and "visible" means "in Cytoscape and displayed".
 *  These tests used to assert `display: none` on elements that stayed
 *  resident; the user-visible behaviour they pin is unchanged. */
function onCanvas(cy: Core, id: string): boolean {
  const el = cy.getElementById(id);
  return el.length === 1 && el.visible();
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
    expect(onCanvas(cy, childId)).toBe(false);
  });

  it("keeps the collapsed node itself visible", () => {
    const appState: AppState = { ...defaultAppState(), collapsed: new Set([parentId]) };
    renderGraph(cy, graph, appState);
    expect(onCanvas(cy, parentId)).toBe(true);
  });

  it("draws the collapsed node as a padded container box, not as a leaf", () => {
    // Visible-only rendering makes a collapsed container childless in
    // Cytoscape. It must still look like a container: same padding as a
    // compound, which is what the box had while its hidden children were
    // resident.
    renderGraph(cy, graph, { ...defaultAppState(), collapsed: new Set([parentId]) });
    expect(cy.getElementById(parentId).hasClass("collapsed")).toBe(true);
    expect(cy.getElementById(otherId).hasClass("collapsed")).toBe(false);
    renderGraph(cy, graph, defaultAppState()); // expanded: a real compound again
    expect(cy.getElementById(parentId).hasClass("collapsed")).toBe(false);
    const rule = (selector: string) => STYLESHEET.find((r) => r.selector === selector)!.css as Record<string, unknown>;
    expect(rule("node.collapsed").padding).toBe(rule("node:parent").padding);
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

import { runtimeRenderState, PALETTE, SIZE_PX, DEFAULT_NODE_FILL } from "./styling";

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

  it("rule-hidden node is not on the canvas", () => {
    renderGraph(cy, graph, defaultAppState(), new Set([aId]));
    expect(onCanvas(cy, aId)).toBe(false);
  });

  it("non-hidden node remains visible", () => {
    renderGraph(cy, graph, defaultAppState(), new Set([aId]));
    expect(onCanvas(cy, bId)).toBe(true);
  });

  it("edge between rule-hidden node and visible node is suppressed (not lifted)", () => {
    const { graph: g2 } = addEdge(graph, aId, bId);
    renderGraph(cy, g2, defaultAppState(), new Set([aId]));
    // Canonical edge hidden
    expect(onCanvas(cy, g2.edges[0].id)).toBe(false);
    // No lifted edge created — rule-hidden endpoints are removed, not lifted
    const liftedId = `lifted:${g2.edges[0].id}`;
    expect(cy.getElementById(liftedId).length).toBe(0);
  });

  it("toggling rule-hidden off brings the node back", () => {
    renderGraph(cy, graph, defaultAppState(), new Set([aId]));
    renderGraph(cy, graph, defaultAppState(), new Set()); // no longer hidden
    expect(onCanvas(cy, aId)).toBe(true);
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

  it("falls back to DEFAULT_NODE_FILL when runtimeRenderState has no entry", () => {
    const { graph, nodeId } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    renderGraph(cy, graph, defaultAppState());
    expect(cy.getElementById(nodeId).data("color")).toBe(DEFAULT_NODE_FILL);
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

    // A's position must not shift when B leaves the canvas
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

  it("does NOT use the homogeneous code path when colours disagree (heterogeneous behaviour covered below)", () => {
    const { graph, appState, edgeIds } = collapseScenario();
    runtimeRenderState.set(edgeIds[0], { colour: PALETTE["red"] });
    runtimeRenderState.set(edgeIds[1], { colour: PALETTE["blue"] });
    renderGraph(cy, graph, appState);
    // Spec §11.5 heterogeneous rendering: a stripe sibling edge exists.
    // The primary edge carries one of the two inputs (not an average or the
    // stylesheet default). Detailed assertions live in the heterogeneous
    // suite further down.
    expect(cy.getElementById(`lifted:${edgeIds[0]}:stripe`).length).toBe(1);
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

// ---------------------------------------------------------------------------
// Phase 5 — heterogeneous lifted edges (spec §11.5)
// ---------------------------------------------------------------------------

describe("renderGraph — heterogeneous lifted edges (spec §11.5)", () => {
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

  it("creates a stripe sibling edge when underlying colours disagree", () => {
    const { graph, appState, edgeIds } = collapseScenario();
    runtimeRenderState.set(edgeIds[0], { colour: PALETTE["red"] });
    runtimeRenderState.set(edgeIds[1], { colour: PALETTE["blue"] });
    renderGraph(cy, graph, appState);
    const primaryId = `lifted:${edgeIds[0]}`;
    const stripeId  = `lifted:${edgeIds[0]}:stripe`;
    expect(cy.getElementById(primaryId).length).toBe(1);
    expect(cy.getElementById(stripeId).length).toBe(1);
  });

  it("primary and stripe carry different colours (the most distinct pair)", () => {
    const { graph, appState, edgeIds } = collapseScenario();
    runtimeRenderState.set(edgeIds[0], { colour: PALETTE["red"] });
    runtimeRenderState.set(edgeIds[1], { colour: PALETTE["blue"] });
    renderGraph(cy, graph, appState);
    const primary = cy.getElementById(`lifted:${edgeIds[0]}`).style("line-color") as string;
    const stripe  = cy.getElementById(`lifted:${edgeIds[0]}:stripe`).style("line-color") as string;
    expect(primary).not.toEqual(stripe);
    // Both must be one of the two input palette colours.
    const redRgb  = "rgb(239,68,68)";
    const blueRgb = "rgb(59,130,246)";
    const normalise = (s: string) => s.replace(/\s+/g, "");
    const primaryN = normalise(primary);
    const stripeN  = normalise(stripe);
    expect([redRgb, blueRgb]).toContain(primaryN);
    expect([redRgb, blueRgb]).toContain(stripeN);
  });

  it("stamps a '⚠ N' label on the primary lifted edge", () => {
    const { graph, appState, edgeIds } = collapseScenario();
    runtimeRenderState.set(edgeIds[0], { colour: PALETTE["red"] });
    runtimeRenderState.set(edgeIds[1], { colour: PALETTE["blue"] });
    renderGraph(cy, graph, appState);
    const primary = cy.getElementById(`lifted:${edgeIds[0]}`);
    expect(primary.data("label") as string).toBe("⚠ 2");
    expect(primary.hasClass("lifted-heterogeneous")).toBe(true);
  });

  it("renders a stripe when widths disagree even if colours agree", () => {
    const { graph, appState, edgeIds } = collapseScenario();
    runtimeRenderState.set(edgeIds[0], { colour: PALETTE["red"], width: 5 });
    runtimeRenderState.set(edgeIds[1], { colour: PALETTE["red"], width: 1 });
    renderGraph(cy, graph, appState);
    const stripeId = `lifted:${edgeIds[0]}:stripe`;
    expect(cy.getElementById(stripeId).length).toBe(1);
    const primaryW = parseFloat(cy.getElementById(`lifted:${edgeIds[0]}`).style("width") as string);
    const stripeW  = parseFloat(cy.getElementById(stripeId).style("width") as string);
    // Primary takes max (5), stripe takes min (1).
    expect(primaryW).toBe(5);
    expect(stripeW).toBe(1);
  });

  it("removes the stripe edge when heterogeneity goes away", () => {
    const { graph, appState, edgeIds } = collapseScenario();
    runtimeRenderState.set(edgeIds[0], { colour: PALETTE["red"] });
    runtimeRenderState.set(edgeIds[1], { colour: PALETTE["blue"] });
    renderGraph(cy, graph, appState);
    const stripeId = `lifted:${edgeIds[0]}:stripe`;
    expect(cy.getElementById(stripeId).length).toBe(1);

    // Now flip both edges to agree — stripe and label should disappear.
    runtimeRenderState.set(edgeIds[0], { colour: PALETTE["red"] });
    runtimeRenderState.set(edgeIds[1], { colour: PALETTE["red"] });
    renderGraph(cy, graph, appState);
    expect(cy.getElementById(stripeId).length).toBe(0);
    const primary = cy.getElementById(`lifted:${edgeIds[0]}`);
    expect(primary.hasClass("lifted-heterogeneous")).toBe(false);
    expect(primary.data("label") ?? "").toBe("");
  });
});

describe("renderGraph — rule-hidden edges are culled before lifting", () => {
  let cy: Core;
  beforeEach(() => { cy = headless(); runtimeRenderState.clear(); });

  it("rule-hidden edge is not on the canvas when both endpoints are visible", () => {
    const r1 = addNode(emptyGraph(),   { x: 0,   y: 0 }, null, "A");
    const r2 = addNode(r1.graph,       { x: 100, y: 0 }, null, "B");
    const { graph } = addEdge(r2.graph, r1.nodeId, r2.nodeId);
    const edgeId = graph.edges[0].id;

    renderGraph(cy, graph, defaultAppState(), new Set(), new Set([edgeId]));
    expect(onCanvas(cy, edgeId)).toBe(false);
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

// ---------------------------------------------------------------------------
// Stage 1 — visual contracts: edge directionality, lifted-edge style, label
// placement, node border weight.
//
// These tests pin the stylesheet behaviour that the design pass added so a
// future stylesheet edit can't quietly regress: edges are non-directional
// (no arrows — ALAN's domain has no source/target semantics), lifted edges
// stay dashed, every node's label renders below the rectangle (consistency
// for both leaves and compounds), and the soft 1 px border replaces the old
// heavy 2 px frame.
// ---------------------------------------------------------------------------

describe("renderGraph — stage 1 visual contracts", () => {
  let cy: Core;
  // These contracts assert what the STYLESHEET declares, so we need an
  // instance with the actual renderer stylesheet — not the bare `headless()`
  // helper which uses an empty stylesheet.
  beforeEach(() => {
    cy = cytoscape({ headless: true, styleEnabled: true, elements: [], style: STYLESHEET });
    runtimeRenderState.clear();
  });

  it("edges carry no arrowhead — ALAN edges are non-directional", () => {
    const r1 = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    const r2 = addNode(r1.graph,     { x: 100, y: 0 }, null, "B");
    const r3 = addEdge(r2.graph, r1.nodeId, r2.nodeId);
    renderGraph(cy, r3.graph, defaultAppState());
    const edge = cy.getElementById(r3.graph.edges[0].id);
    // Cytoscape's default when no target-arrow-shape is set in the
    // stylesheet is "none" — assert that nothing has flipped this.
    expect(edge.style("target-arrow-shape") as string).toBe("none");
  });

  it("lifted edges remain dashed", () => {
    const r1 = addNode(emptyGraph(), { x: 0, y: 0 }, null, "Parent");
    const r2 = addNode(r1.graph,     { x: 10, y: 10 }, r1.nodeId, "Child");
    const r3 = addNode(r2.graph,     { x: 100, y: 0 }, null, "Other");
    const { graph } = addEdge(r3.graph, r2.nodeId, r3.nodeId);
    const appState: AppState = { ...defaultAppState(), collapsed: new Set([r1.nodeId]) };
    renderGraph(cy, graph, appState);

    const lifted = cy.getElementById(`lifted:${graph.edges[0].id}`);
    expect(lifted.length).toBe(1);
    expect(lifted.style("line-style") as string).toBe("dashed");
  });

  it("leaf node labels render below the rectangle", () => {
    const { graph, nodeId } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    renderGraph(cy, graph, defaultAppState());
    const leaf = cy.getElementById(nodeId);
    expect(leaf.style("text-valign") as string).toBe("bottom");
    expect(leaf.style("text-halign") as string).toBe("center");
  });

  it("compound parent labels also render below the parent box (same anchor as leaves)", () => {
    // The base `node` rule sets text-valign:"bottom"; node:parent inherits
    // it. Asserting on a parent here confirms the rule wasn't overridden.
    const r1 = addNode(emptyGraph(), { x: 0, y: 0 }, null, "Parent");
    const r2 = addNode(r1.graph,     { x: 10, y: 10 }, r1.nodeId, "Child");
    renderGraph(cy, r2.graph, defaultAppState());
    const parent = cy.getElementById(r1.nodeId);
    expect(parent.style("text-valign") as string).toBe("bottom");
    expect(parent.style("text-halign") as string).toBe("center");
  });

  it("leaf nodes render with a 1 px border (no heavy 2 px frame)", () => {
    const { graph, nodeId } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    renderGraph(cy, graph, defaultAppState());
    expect(parseFloat(cy.getElementById(nodeId).style("border-width") as string)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Stage 4b — Visual Leaves Only (e2e through the renderer)
//
// The pure-function logic is exhaustively tested in visibility.test.ts. This
// block confirms the renderer integrates correctly: the cy instance ends up
// with the right edges hidden and the right lifted edges added.
// ---------------------------------------------------------------------------

describe("renderGraph — Visual Leaves Only (stage 4b)", () => {
  let cy: Core;
  beforeEach(() => { cy = headless(); });

  it("scenario 1 (both expanded): only the leaf↔leaf canonical edge displays", () => {
    // Build the 4-edge fixture from the spec: groupA{a1}, groupB{b1},
    // edges e1 a1-b1, e2 groupA-b1, e3 groupA-groupB, e4 a1-groupB.
    const r1 = addNode(emptyGraph(), { x: 0,   y: 0 }, null, "groupA");
    const r2 = addNode(r1.graph,     { x: 10,  y: 10 }, r1.nodeId, "a1");
    const r3 = addNode(r2.graph,     { x: 100, y: 0 }, null, "groupB");
    const r4 = addNode(r3.graph,     { x: 110, y: 10 }, r3.nodeId, "b1");
    const r5 = addEdge(r4.graph, r2.nodeId, r4.nodeId);                 // e1 a1-b1
    const r6 = addEdge(r5.graph, r1.nodeId, r4.nodeId);                 // e2 groupA-b1
    const r7 = addEdge(r6.graph, r1.nodeId, r3.nodeId);                 // e3 groupA-groupB
    const r8 = addEdge(r7.graph, r2.nodeId, r3.nodeId);                 // e4 a1-groupB
    const [e1, e2, e3, e4] = r8.graph.edges.map(e => e.id);
    renderGraph(cy, r8.graph, defaultAppState());

    // e1 (a1-b1) is the only canonical that should display.
    expect(onCanvas(cy, e1)).toBe(true);
    expect(onCanvas(cy, e2)).toBe(false);
    expect(onCanvas(cy, e3)).toBe(false);
    expect(onCanvas(cy, e4)).toBe(false);
    // No lifted edges because nothing is collapsed / hidden.
    expect(cy.edges(".lifted").length).toBe(0);
  });

  it("scenario 4 (both collapsed): one dashed lifted edge replaces all four canonical", () => {
    const r1 = addNode(emptyGraph(), { x: 0,   y: 0 }, null, "groupA");
    const r2 = addNode(r1.graph,     { x: 10,  y: 10 }, r1.nodeId, "a1");
    const r3 = addNode(r2.graph,     { x: 100, y: 0 }, null, "groupB");
    const r4 = addNode(r3.graph,     { x: 110, y: 10 }, r3.nodeId, "b1");
    const r5 = addEdge(r4.graph, r2.nodeId, r4.nodeId);
    const r6 = addEdge(r5.graph, r1.nodeId, r4.nodeId);
    const r7 = addEdge(r6.graph, r1.nodeId, r3.nodeId);
    const r8 = addEdge(r7.graph, r2.nodeId, r3.nodeId);
    const canonicalIds = r8.graph.edges.map(e => e.id);

    const appState: AppState = {
      ...defaultAppState(),
      collapsed: new Set([r1.nodeId, r3.nodeId]),
    };
    renderGraph(cy, r8.graph, appState);

    // Every canonical edge should be hidden.
    for (const id of canonicalIds) {
      expect(onCanvas(cy, id)).toBe(false);
    }
    // Exactly one lifted edge should exist, with both endpoints at the
    // collapsed parents.
    const lifted = cy.edges(".lifted");
    expect(lifted.length).toBe(1);
    const liftedEl = lifted[0];
    const endpoints = [liftedEl.data("source"), liftedEl.data("target")].sort();
    expect(endpoints).toEqual([r1.nodeId, r3.nodeId].sort());
  });
});

// ---------------------------------------------------------------------------
// applyRuleHighlight — Stage 3
//
// React owns hoveredRuleId; the renderer just paints a CSS class on the
// matching elements. The function is one-way: no Cytoscape listener
// writes back into the React state. These tests pin the contract so a
// future Stage X regression can't reintroduce bidirectional state.
// ---------------------------------------------------------------------------

describe("applyRuleHighlight", () => {
  let cy: Core;
  let graph: Graph;
  let appState: AppState;

  beforeEach(() => {
    cy = headless();
    cy.add({ group: "nodes", data: { id: "n1" }, position: { x: 0, y: 0 } });
    cy.add({ group: "nodes", data: { id: "n2" }, position: { x: 0, y: 0 } });
    cy.add({ group: "edges", data: { id: "e1", source: "n1", target: "n2" } });
    graph    = { nodes: [], edges: [], nextId: 1 };
    appState = defaultAppState();
  });

  it("adds .rule-hover-match to every id in the highlight set", () => {
    applyRuleHighlight(cy, new Set(["n1", "e1"]));
    expect(cy.getElementById("n1").hasClass("rule-hover-match")).toBe(true);
    expect(cy.getElementById("e1").hasClass("rule-hover-match")).toBe(true);
    // n2 was not in the set — no class.
    expect(cy.getElementById("n2").hasClass("rule-hover-match")).toBe(false);
  });

  it("clears stale highlights when called with an empty set", () => {
    applyRuleHighlight(cy, new Set(["n1"]));
    expect(cy.getElementById("n1").hasClass("rule-hover-match")).toBe(true);
    applyRuleHighlight(cy, new Set());
    expect(cy.getElementById("n1").hasClass("rule-hover-match")).toBe(false);
  });

  it("ignores ids that don't exist in the cy instance (defensive)", () => {
    expect(() => applyRuleHighlight(cy, new Set(["does-not-exist"]))).not.toThrow();
    expect(cy.elements(".rule-hover-match")).toHaveLength(0);
  });

  it("renderGraph does NOT clear rule-hover-match — the two paths are independent", () => {
    // The hover effect (applyRuleHighlight) and the pipeline render
    // (renderGraph) intentionally do not interfere; otherwise a pipeline
    // re-run during hover would flicker the highlight off. Pin that.
    cy.getElementById("n1").addClass("rule-hover-match");
    renderGraph(cy, graph, appState);
    // n1 has been removed because it's not in the empty graph; assert
    // the symmetric case where the node IS in the graph.
    cy.add({ group: "nodes", data: { id: "k" }, position: { x: 0, y: 0 } });
    cy.getElementById("k").addClass("rule-hover-match");
    const graphWithK: Graph = { nodes: [{ id: "k", label: "K", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: false }], edges: [], nextId: 2 };
    renderGraph(cy, graphWithK, appState);
    expect(cy.getElementById("k").hasClass("rule-hover-match")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Stylesheet — rule-hover-match contract
// ---------------------------------------------------------------------------

describe("STYLESHEET — rule-hover-match", () => {
  it("declares an overlay treatment for both nodes and edges", () => {
    const nodeRule = STYLESHEET.find(s => s.selector === "node.rule-hover-match");
    const edgeRule = STYLESHEET.find(s => s.selector === "edge.rule-hover-match");
    expect(nodeRule).toBeTruthy();
    expect(edgeRule).toBeTruthy();
    // Soft violet halo, not a colour swap, so per-node colours stay
    // legible underneath the highlight. The cytoscape `StylesheetCSS`
    // type doesn't model overlay-* keys, so we read through a generic
    // record cast — what we want to assert is the key's presence.
    const nodeCss = nodeRule!.css as Record<string, unknown>;
    const edgeCss = edgeRule!.css as Record<string, unknown>;
    expect(nodeCss["overlay-color"]).toBeDefined();
    expect(edgeCss["overlay-color"]).toBeDefined();
  });
});
