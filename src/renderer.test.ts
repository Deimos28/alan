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
