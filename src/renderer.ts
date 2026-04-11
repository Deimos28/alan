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

  // Remove edges that are no longer in the graph.
  cy.edges().forEach((cyEdge) => {
    if (!targetEdgeIds.has(cyEdge.id())) {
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
        // Don't overwrite the position of compound children — Cytoscape manages
        // their position relative to the parent. Setting it explicitly on every
        // render causes flickering when the parent moves.
        if (node.parent === null) {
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

  // Add missing edges — query cy directly because a reparent above may have
  // removed edges that were in currentEdgeIds.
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

  // Collapse: hide nodes that have a collapsed ancestor.
  // Build a set of all node ids that should be hidden.
  const hiddenIds = new Set<string>();
  // Iterate until stable (handles multi-level collapse).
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
}
