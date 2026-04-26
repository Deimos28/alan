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
import {
  DEFAULT_NODE_FILL,
  DEFAULT_NODE_BORDER,
  PALETTE,
  PALETTE_BY_HEX,
  runtimeRenderState,
} from "./styling";
import { mostDistinctPair } from "./colourDistance";
import type { ColourToken } from "./styling";

// ---------------------------------------------------------------------------
// Stylesheet
// ---------------------------------------------------------------------------

export const STYLESHEET: StylesheetCSS[] = [
  {
    // Leaf nodes — fixed dimensions, label rendered BELOW the rectangle.
    // Labels sit below the node for every node type (leaf and compound) so
    // the canvas reads consistently. Full-saturation fill (no background-
    // opacity) so a single shape reads as one node instead of "outer frame
    // + faded inner shape" — that visual artifact came from the old 0.5
    // opacity + heavy 2 px border combo.
    selector: "node",
    css: {
      shape: "roundrectangle",
      "background-color": "data(color)",
      label: "data(label)",
      "text-valign": "bottom",
      "text-halign": "center",
      "text-margin-y": 6,
      "font-size": "13px",
      "font-family": "Inter, system-ui, sans-serif",
      color: "#1f2937",
      "border-width": 1,
      "border-color": DEFAULT_NODE_BORDER,
      width: 120,
      height: 48,
    },
  },
  {
    // Compound (parent) nodes — auto-sized by Cytoscape from children.
    // Inherits text-valign:"bottom" / text-halign:"center" / text-margin-y
    // from the base `node` rule, so the parent's label sits below its border
    // exactly like a leaf's label sits below its border. Padding only needs
    // to provide breathing room for child nodes inside the parent — no label
    // band to clear, since the label is outside.
    selector: "node:parent",
    css: {
      "background-color": "data(color)",
      "border-color": DEFAULT_NODE_BORDER,
      "border-width": 1,
      padding: "20px",
    },
  },
  {
    selector: "node.tree-hovered",
    css: {
      "border-color": "#93c5fd",
      "border-width": 2,
    },
  },
  {
    // rule-hover-match — temporary highlight applied while the user hovers
    // a rule row in the Rules panel. Visually distinct from selection
    // (3 px accent ring) and tree-hover (2 px sky-blue border): a soft
    // violet overlay halo so multiple matches stay readable as a group
    // without obscuring per-node colour. Uses --color-override (#7c3aed)
    // because rule-style cause/effect is a violet-coded concept across
    // the rest of the app (override badge, override-applied trace marker).
    selector: "node.rule-hover-match",
    css: {
      "overlay-color": "#7c3aed",
      "overlay-opacity": 0.18,
      "overlay-padding": 6,
    },
  },
  {
    selector: "edge.rule-hover-match",
    css: {
      "overlay-color": "#7c3aed",
      "overlay-opacity": 0.25,
      "overlay-padding": 4,
    },
  },
  {
    selector: "node.cy-drop-target",
    css: {
      "border-color": "#f59e0b",
      "border-width": 3,
    },
  },
  {
    // Selected state: accent ring kept at #3b82f6 / 3 px. Verified legible
    // against the new near-white default fill (~9.4:1 contrast).
    selector: "node:selected",
    css: {
      "border-color": "#3b82f6",
      "border-width": 3,
    },
  },
  {
    // Default edge — non-directional. ALAN edges have no source/target
    // semantics, so no arrowhead. Bezier curve, neutral grey.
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
    // Lifted (collapsed-through) edges: dashed to signal "abstraction over
    // multiple canonical edges". No arrowhead because the canvas has none.
    selector: "edge.lifted",
    css: {
      "line-style": "dashed",
      "line-color": "#9ca3af",
      width: 1.5,
    },
  },
  {
    // Heterogeneous-lift label (spec §11.5): "⚠ N" badge painted on the
    // primary lifted edge when its underlying canonical edges disagree in
    // colour or width. The stripe sibling carries no label.
    selector: "edge.lifted-heterogeneous",
    css: {
      label: "data(label)",
      "font-size": "11px",
      "font-family": "Inter, system-ui, sans-serif",
      color: "#1f2937",
      "text-background-color": "#fef3c7",
      "text-background-opacity": 1,
      "text-background-padding": "3px",
      "text-background-shape": "roundrectangle",
      "text-border-color": "#f59e0b",
      "text-border-width": 1,
      "text-border-opacity": 1,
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
            color: runtimeRenderState.get(node.id)?.colour ?? DEFAULT_NODE_FILL,
            parent: node.parent ?? undefined,
          },
          position: { ...node.position },
        });
      } else {
        cyNode.data("label", node.label);
        cyNode.data("color", runtimeRenderState.get(node.id)?.colour ?? DEFAULT_NODE_FILL);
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
          color: runtimeRenderState.get(node.id)?.colour ?? DEFAULT_NODE_FILL,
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

  // Add missing canonical edges. Cytoscape's edge data API requires the
  // keys `source` and `target`; this is the single translation boundary
  // where our undirected `(edge.a, edge.b)` shape is mapped to the
  // library's directed naming. Order is incidental — a bidirectional
  // visual treatment in the stylesheet keeps edges undirected on screen.
  for (const edge of graph.edges) {
    const cached = runtimeRenderState.get(edge.id);
    if (cy.getElementById(edge.id).length === 0) {
      const added = cy.add({
        group: "edges",
        data: { id: edge.id, source: edge.a, target: edge.b },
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

  const activeLiftedElementIds = new Set<string>();

  for (const lifted of liftedEdges) {
    activeLiftedElementIds.add(lifted.id);
    const existing = cy.getElementById(lifted.id);
    if (
      existing.length === 0 ||
      existing.data("source") !== lifted.a ||
      existing.data("target") !== lifted.b
    ) {
      existing.remove();
      cy.add({
        group: "edges",
        // Cytoscape boundary translation: undirected (lifted.a, lifted.b)
        // → directed source/target.
        data: { id: lifted.id, source: lifted.a, target: lifted.b },
        classes: "lifted",
      });
    }

    // Style inheritance (spec §4.6). Collect the computed colour / width of
    // every underlying canonical edge from runtimeRenderState.
    //   - All agree → inherit that value on the single lifted edge.
    //   - Disagree → paint two parallel dashed "stripe" edges in the most
    //     perceptually distinct palette pair (CIEDE2000), stamp a
    //     "⚠ <count>" badge on the primary. This is the heterogeneous case
    //     from spec §11.5.
    const liftedEl = cy.getElementById(lifted.id);
    const colours = new Set<string>();
    const widths  = new Set<number>();
    for (const id of lifted.underlyingCanonicalIds) {
      const s = runtimeRenderState.get(id);
      if (s?.colour !== undefined) colours.add(s.colour);
      if (s?.width  !== undefined) widths.add(s.width);
    }

    const heterogeneous = colours.size >= 2 || widths.size >= 2;
    const stripeId = `${lifted.id}:stripe`;

    if (heterogeneous) {
      // Pick the two most distinct colours (or duplicate the single colour).
      const tokens: ColourToken[] = [...colours]
        .map((hex) => PALETTE_BY_HEX[hex])
        .filter((t): t is ColourToken => t !== undefined);
      const [tokA, tokB] = tokens.length >= 2
        ? mostDistinctPair(tokens)
        : [tokens[0] ?? "grey", tokens[0] ?? "grey"];
      const primaryColour = PALETTE[tokA];
      const stripeColour  = PALETTE[tokB];

      // Widths: primary = max, stripe = min (stable by numeric order).
      const widthArr = [...widths];
      const primaryWidth = widthArr.length ? Math.max(...widthArr) : undefined;
      const stripeWidth  = widthArr.length
        ? (widthArr.length >= 2 ? Math.min(...widthArr) : widthArr[0])
        : undefined;

      liftedEl.style("line-color", primaryColour);
      if (primaryWidth !== undefined) liftedEl.style("width", primaryWidth);
      else liftedEl.style("width", "");
      liftedEl.data("label", `⚠ ${lifted.underlyingCanonicalIds.length}`);
      liftedEl.addClass("lifted-heterogeneous");

      // Add / update the stripe sibling. Cytoscape auto-bundles parallel
      // edges so the two render as offset curves.
      const stripeExisting = cy.getElementById(stripeId);
      if (
        stripeExisting.length === 0 ||
        stripeExisting.data("source") !== lifted.a ||
        stripeExisting.data("target") !== lifted.b
      ) {
        stripeExisting.remove();
        cy.add({
          group: "edges",
          data: { id: stripeId, source: lifted.a, target: lifted.b },
          classes: "lifted",
        });
      }
      const stripeEl = cy.getElementById(stripeId);
      stripeEl.style("line-color", stripeColour);
      if (stripeWidth !== undefined) stripeEl.style("width", stripeWidth);
      else stripeEl.style("width", "");
      activeLiftedElementIds.add(stripeId);
    } else {
      // Homogeneous — clear any heterogeneous adornments.
      liftedEl.removeClass("lifted-heterogeneous");
      liftedEl.removeData("label");
      if (colours.size === 1) liftedEl.style("line-color", [...colours][0]);
      else liftedEl.style("line-color", "");
      if (widths.size === 1) liftedEl.style("width", [...widths][0]);
      else liftedEl.style("width", "");
    }
  }

  // Remove lifted edges (and stripes) that are no longer active.
  cy.edges().forEach((e) => {
    if (e.id().startsWith("lifted:") && !activeLiftedElementIds.has(e.id())) {
      e.remove();
    }
  });
}

// ---------------------------------------------------------------------------
// applyRuleHighlight — toggle the .rule-hover-match class on the elements
// that match a hovered rule.
//
// Kept separate from renderGraph for cost reasons: rule-hover changes don't
// touch the canonical graph at all, and we don't want the full add/remove
// reconcile pass to run every time the cursor moves between rule rows.
// This function only adds/removes classes, so it stays O(elements) on the
// remove side and O(matches) on the add side.
//
// As with the rest of the renderer, this function is one-way: React sets
// the desired highlight set, the renderer paints it. There is no Cytoscape
// listener writing back into hoveredRuleId.
// ---------------------------------------------------------------------------

const RULE_HOVER_CLASS = "rule-hover-match";

export function applyRuleHighlight(
  cy: Core,
  highlightedIds: Set<string>,
): void {
  cy.elements(`.${RULE_HOVER_CLASS}`).removeClass(RULE_HOVER_CLASS);
  if (highlightedIds.size === 0) return;
  for (const id of highlightedIds) {
    const el = cy.getElementById(id);
    if (el.length > 0) el.addClass(RULE_HOVER_CLASS);
  }
}
