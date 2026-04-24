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
import { computeVisibility } from "./visibility";
import { DEFAULT_NODE_COLOUR, runtimeRenderState } from "./styling";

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

export function renderGraph(
  cy: Core,
  graph: Graph,
  appState: AppState,
  ruleHiddenNodeIds: Set<string> = new Set(),
  ruleHiddenEdgeIds: Set<string> = new Set(),
): void {
  const nodeMap = new Map(graph.nodes.map((node) => [node.id, node]));
  const depthCache = new Map<string, number>();
  const getDepth = (id: string): number => {
    if (depthCache.has(id)) return depthCache.get(id)!;
    const node = nodeMap.get(id);
    if (!node || node.parent === null) {
      depthCache.set(id, 0);
      return 0;
    }
    const depth = getDepth(node.parent) + 1;
    depthCache.set(id, depth);
    return depth;
  };
  const nodesByDepth = [...graph.nodes].sort((a, b) => getDepth(a.id) - getDepth(b.id));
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
  for (const node of nodesByDepth) {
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
            color: runtimeRenderState.get(node.id)?.colour ?? DEFAULT_NODE_COLOUR,
            parent: node.parent ?? undefined,
          },
          position: { ...node.position },
        });
      } else {
        cyNode.data("label", node.label);
        cyNode.data("color", runtimeRenderState.get(node.id)?.colour ?? DEFAULT_NODE_COLOUR);
        // Only set position / size for non-compound nodes. Compound parents are
        // auto-sized by Cytoscape from their children.
        if (!cyNode.isParent()) {
          cyNode.position(node.position);
          const sz = runtimeRenderState.get(node.id)?.size;
          if (sz) { cyNode.style("width", sz.width); cyNode.style("height", sz.height); }
          else { cyNode.style("width", ""); cyNode.style("height", ""); }
        }
      }
    } else {
      // Add new node.
      const added = cy.add({
        group: "nodes",
        data: {
          id: node.id,
          label: node.label,
          color: runtimeRenderState.get(node.id)?.colour ?? DEFAULT_NODE_COLOUR,
          parent: node.parent ?? undefined,
        },
        position: { ...node.position },
      });
      // Apply computed size on add (same as on update).
      const szNew = runtimeRenderState.get(node.id)?.size;
      if (szNew && !added.isParent()) {
        added.style("width", szNew.width);
        added.style("height", szNew.height);
      }
    }
  }

  // Add missing canonical edges.
  for (const edge of graph.edges) {
    const cached = runtimeRenderState.get(edge.id);
    if (cy.getElementById(edge.id).length === 0) {
      const added = cy.add({
        group: "edges",
        data: { id: edge.id, source: edge.source, target: edge.target },
      });
      if (cached?.colour) added.style("line-color", cached.colour);
      if (cached?.width !== undefined) added.style("width", cached.width);
    } else {
      // Update existing edge: apply cached colour / width or reset to defaults.
      const cyEdge = cy.getElementById(edge.id);
      if (cached?.colour) cyEdge.style("line-color", cached.colour);
      else cyEdge.style("line-color", "");
      if (cached?.width !== undefined) cyEdge.style("width", cached.width);
      else cyEdge.style("width", "");
    }
  }

  // Sync selection. The renderer is the only place that calls .select()/.unselect()
  // on Cytoscape — appState.selected is the single source of truth.
  cy.elements().forEach((el) => {
    const shouldBeSelected = appState.selected.has(el.id());
    if (shouldBeSelected && !el.selected()) el.select();
    else if (!shouldBeSelected && el.selected()) el.unselect();
  });

  // Sync tree-hover highlight.
  cy.nodes().removeClass("tree-hovered");
  if (appState.hoveredId) {
    cy.getElementById(appState.hoveredId).addClass("tree-hovered");
  }

  // ---------------------------------------------------------------------------
  // Collapse + lifted edges — computed by pure functions in visibility.ts.
  // Rule-hidden nodes and edges (from runStylePipeline) are merged in here:
  // they get display:none and do NOT participate in edge lifting (spec §4.2).
  // ---------------------------------------------------------------------------
  const { hiddenIds, liftedEdges, hiddenEdgeIds } = computeVisibility(
    graph, appState.collapsed, ruleHiddenNodeIds, ruleHiddenEdgeIds,
  );

  for (const node of graph.nodes) {
    cy.getElementById(node.id).style("display", hiddenIds.has(node.id) ? "none" : "element");
  }

  for (const edge of graph.edges) {
    cy.getElementById(edge.id).style("display", hiddenEdgeIds.has(edge.id) ? "none" : "element");
  }

  const activeLiftedIds = new Set(liftedEdges.map((e) => e.id));

  for (const lifted of liftedEdges) {
    const existing = cy.getElementById(lifted.id);
    if (
      existing.length === 0 ||
      existing.data("source") !== lifted.source ||
      existing.data("target") !== lifted.target
    ) {
      existing.remove();
      cy.add({
        group: "edges",
        data: { id: lifted.id, source: lifted.source, target: lifted.target },
        classes: "lifted",
      });
    }

    // Style inheritance (spec §4.6). Collect the computed colour / width of
    // every underlying canonical edge from runtimeRenderState. If all agree,
    // the lifted edge inherits that colour/width (still dashed, via the
    // `.lifted` class in the stylesheet). If they disagree the edge keeps
    // the default gray-dashed look for now — commit 8 adds the heterogeneous
    // two-stroke treatment.
    const liftedEl = cy.getElementById(lifted.id);
    const colours = new Set<string>();
    const widths  = new Set<number>();
    for (const id of lifted.underlyingCanonicalIds) {
      const s = runtimeRenderState.get(id);
      if (s?.colour !== undefined) colours.add(s.colour);
      if (s?.width  !== undefined) widths.add(s.width);
    }
    if (colours.size === 1) {
      liftedEl.style("line-color", [...colours][0]);
    } else {
      liftedEl.style("line-color", ""); // clear → stylesheet default
    }
    if (widths.size === 1) {
      liftedEl.style("width", [...widths][0]);
    } else {
      liftedEl.style("width", ""); // clear → stylesheet default
    }
  }

  // Remove lifted edges that are no longer active.
  cy.edges().forEach((e) => {
    if (e.id().startsWith("lifted:") && !activeLiftedIds.has(e.id())) {
      e.remove();
    }
  });
}
