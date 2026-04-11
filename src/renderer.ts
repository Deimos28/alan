// ---------------------------------------------------------------------------
// Cytoscape Renderer — pure render function.
//
// Invariant: Cytoscape is never mutated directly by the rest of the app.
// This module is the ONLY place that touches the cy instance.
// Call renderGraph(cy, graph, appState) whenever state changes; it performs
// a minimal diff and updates the Cytoscape layer accordingly.
// ---------------------------------------------------------------------------

import cytoscape from "cytoscape";
import type { Core, StylesheetCSS } from "cytoscape";
import type { Graph, AppState } from "./graph";

// ---------------------------------------------------------------------------
// Stylesheet
// ---------------------------------------------------------------------------

const STYLESHEET: StylesheetCSS[] = [
  {
    selector: "node",
    css: {
      shape: "roundrectangle",
      "background-color": "data(color)",
      "background-opacity": 0.5,
      label: "data(label)",
      "text-valign": "bottom",
      "text-margin-y": 6,
      "text-halign": "center",
      "font-size": "13px",
      "font-family": "Inter, system-ui, sans-serif",
      color: "#1f2937",
      "border-width": 2,
      "border-color": "#6b7280",
      width: 120,
      height: 48,
    },
  },
  {
    // Compound nodes (nodes with children) must not have fixed dimensions —
    // Cytoscape auto-sizes them to fit their children.
    selector: "node:parent",
    css: {
      "background-color": "data(color)",
      "background-opacity": 0.5,
      "border-color": "#6b7280",
      "border-width": 2,
      padding: "20px",
    },
  },
  {
    selector: "node:hover",
    css: {
      "border-color": "#d1d5db",
      "border-width": 3,
    },
  },
  {
    selector: "node.tree-hovered",
    css: {
      "border-color": "#93c5fd",
      "border-width": 3,
    },
  },
  {
    selector: "node.cy-drop-target",
    css: {
      "border-color": "#f59e0b",
      "border-width": 4,
    },
  },
  {
    selector: "node:selected",
    css: {
      "border-color": "#3b82f6",
      "border-width": 3,
    },
  },
  {
    selector: "edge",
    css: {
      width: 2,
      "line-color": "#6b7280",
      "curve-style": "bezier",
    },
  },
  {
    selector: "edge:selected",
    css: {
      "line-color": "#3b82f6",
    },
  },
  {
    selector: "edge.lifted",
    css: {
      "line-style": "dashed",
      "line-color": "#9ca3af",
      width: 1.5,
    },
  },
];

// ---------------------------------------------------------------------------
// initCytoscape — call once to create the cy instance bound to a DOM element.
// ---------------------------------------------------------------------------

export function initCytoscape(container: HTMLElement): Core {
  return cytoscape({
    container,
    elements: [],
    style: STYLESHEET,
    // Layout is manual — positions come from the canonical graph.
    layout: { name: "preset" },
    userZoomingEnabled: true,
    userPanningEnabled: true,
    boxSelectionEnabled: false,
  });
}

// ---------------------------------------------------------------------------
// renderGraph — reconcile Cytoscape state with the canonical graph.
//
// Strategy: add/remove elements to match the canonical graph exactly.
// We do NOT batch-destroy and recreate because that would lose viewport state.
// ---------------------------------------------------------------------------

export function renderGraph(cy: Core, graph: Graph, appState: AppState): void {
  const currentNodeIds = new Set(
    cy.nodes().map((n) => n.id())
  );
const targetNodeIds = new Set(graph.nodes.map((n) => n.id));
  const targetEdgeIds = new Set(graph.edges.map((e) => e.id));

  // Remove nodes that are no longer in the graph.
  cy.nodes().forEach((cyNode) => {
    if (!targetNodeIds.has(cyNode.id())) {
      cyNode.remove();
    }
  });

  // Remove canonical edges that are no longer in the graph (skip lifted edges).
  cy.edges().forEach((cyEdge) => {
    const id = cyEdge.id();
    if (!id.startsWith("lifted:") && !targetEdgeIds.has(id)) {
      cyEdge.remove();
    }
  });

  // Add or update nodes.
  for (const node of graph.nodes) {
    if (currentNodeIds.has(node.id)) {
      const cyNode = cy.getElementById(node.id);
      const cyParent = (cyNode.data("parent") as string | undefined) ?? null;
      const canonicalParent = node.parent ?? null;

      if (cyParent !== canonicalParent) {
        // Compound parent changed — must remove and re-add; Cytoscape doesn't
        // support moving a node between compound parents in-place.
        // Removing the node also removes its edges, so we'll re-add those below.
        cyNode.remove();
        cy.add({
          group: "nodes",
          data: {
            id: node.id,
            label: node.label,
            color: node.color,
            parent: node.parent ?? undefined,
          },
          position: { ...node.position },
        });
      } else {
        cyNode.data("label", node.label);
        cyNode.data("color", node.color);
        // Only set position for leaf nodes. Compound parents are auto-sized by
        // Cytoscape from their children — overriding their position causes snapping.
        if (!cyNode.isParent()) {
          cyNode.position(node.position);
        }
      }
    } else {
      // Add new node.
      cy.add({
        group: "nodes",
        data: {
          id: node.id,
          label: node.label,
          color: node.color,
          parent: node.parent ?? undefined,
        },
        position: { ...node.position },
      });
    }
  }

  // Add missing canonical edges.
  for (const edge of graph.edges) {
    if (cy.getElementById(edge.id).length === 0) {
      cy.add({
        group: "edges",
        data: { id: edge.id, source: edge.source, target: edge.target },
      });
    }
  }

  // Sync tree-hover highlight.
  cy.nodes().removeClass("tree-hovered");
  if (appState.hoveredId) {
    cy.getElementById(appState.hoveredId).addClass("tree-hovered");
  }

  // ---------------------------------------------------------------------------
  // Collapse: hide nodes whose ancestor is collapsed.
  // ---------------------------------------------------------------------------
  const hiddenIds = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of graph.nodes) {
      if (hiddenIds.has(node.id)) continue;
      if (node.parent !== null && (appState.collapsed.has(node.parent) || hiddenIds.has(node.parent))) {
        hiddenIds.add(node.id);
        changed = true;
      }
    }
  }

  for (const node of graph.nodes) {
    const cyNode = cy.getElementById(node.id);
    if (!cyNode) continue;
    cyNode.style("display", hiddenIds.has(node.id) ? "none" : "element");
  }

  // ---------------------------------------------------------------------------
  // Lifted edges: when an edge touches a hidden node, route it to that node's
  // visible collapsed ancestor and render it as a dashed edge.
  // ---------------------------------------------------------------------------

  // Returns the node itself if visible, or its lowest visible ancestor if hidden.
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const getProxy = (nodeId: string): string => {
    let cur = nodeId;
    while (hiddenIds.has(cur)) {
      const parent = nodeMap.get(cur)?.parent;
      if (!parent) return cur;
      cur = parent;
    }
    return cur;
  };

  const activeLiftedIds = new Set<string>();

  for (const edge of graph.edges) {
    const proxySrc = getProxy(edge.source);
    const proxyTgt = getProxy(edge.target);
    const isLifted = proxySrc !== edge.source || proxyTgt !== edge.target;
    const liftedId = `lifted:${edge.id}`;

    // Hide canonical edge if either endpoint is hidden.
    cy.getElementById(edge.id).style(
      "display",
      hiddenIds.has(edge.source) || hiddenIds.has(edge.target) ? "none" : "element"
    );

    if (isLifted && proxySrc !== proxyTgt) {
      activeLiftedIds.add(liftedId);
      const existing = cy.getElementById(liftedId);
      if (
        existing.length === 0 ||
        existing.data("source") !== proxySrc ||
        existing.data("target") !== proxyTgt
      ) {
        existing.remove();
        cy.add({
          group: "edges",
          data: { id: liftedId, source: proxySrc, target: proxyTgt },
          classes: "lifted",
        });
      }
    } else {
      cy.getElementById(liftedId).remove();
    }
  }

  // Remove any lifted edges whose canonical edge no longer exists.
  cy.edges().forEach((e) => {
    if (e.id().startsWith("lifted:") && !activeLiftedIds.has(e.id())) {
      e.remove();
    }
  });
}
