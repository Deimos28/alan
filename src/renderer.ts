// ---------------------------------------------------------------------------
// Cytoscape Renderer — pure render function.
//
// Invariant: Cytoscape is never mutated directly by the rest of the app.
// This module is the ONLY place that touches the cy instance.
// Call renderGraph(cy, graph, appState) whenever state changes; it makes
// Cytoscape hold the visible graph (visibleGraph.ts) and nothing else.
// ---------------------------------------------------------------------------

import cytoscape from "cytoscape";
import type { Core, StylesheetCSS } from "cytoscape";
import type { Graph, AppState } from "./graph";
import { DEFAULT_NODE_BORDER, runtimeRenderState } from "./styling";
import { buildVisibleGraph } from "./visibleGraph";
import type { VisibleGraph, VisibleNode } from "./visibleGraph";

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
    // A container drawn without children — collapsed, or with every child
    // hidden. It keeps the padding of a compound, so it reads as a
    // container and not as a leaf: 120 × 48 plus 20 px on every side,
    // which is exactly what Cytoscape drew when the hidden children were
    // still resident and the box was still a (childless-looking) compound.
    selector: "node.collapsed",
    css: {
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
// renderGraph — make Cytoscape show the visible graph, and only that.
//
// Cytoscape contains the visible nodes (with their visible ancestors as
// compounds), the visible canonical edges and the lifted edges. A hidden
// element is not "display: none" in Cytoscape — it is not there. What is
// visible is decided by buildVisibleGraph (visibleGraph.ts), which defers
// to computeVisibility for the semantics.
//
// Nothing that must survive lives only in Cytoscape: positions, selection,
// collapse state and the membership of lifted edges are all canonical, so
// an element can leave the canvas and come back unchanged.
// ---------------------------------------------------------------------------

export function renderGraph(
  cy: Core,
  graph: Graph,
  appState: AppState,
  ruleHiddenNodeIds: Set<string> = new Set(),
  ruleHiddenEdgeIds: Set<string> = new Set(),
): void {
  const visible = buildVisibleGraph(
    graph, appState, ruleHiddenNodeIds, ruleHiddenEdgeIds, runtimeRenderState,
  );
  applyVisibleGraph(cy, visible);
}

const LIFTED_CLASS = "lifted";
const HETEROGENEOUS_CLASS = "lifted-heterogeneous";
const TREE_HOVER_CLASS = "tree-hovered";
const COLLAPSED_CLASS = "collapsed";

/** A container that shows no children is drawn as a padded box. */
const isCollapsedBox = (node: VisibleNode): boolean => node.container && !node.compound;

// ---------------------------------------------------------------------------
// applyVisibleGraph — bring Cytoscape in line with a VisibleGraph.
//
// Adds what is missing, re-applies every attribute of what is there, and
// removes what is no longer visible. The canvas is not torn down: removing
// and re-adding an element that the user is dragging would break the drag,
// and the viewport must survive.
//
// Order matters:
//   1. nodes, parents first — a parent exists before its children, and a
//      node that changes parent is moved while both parents still exist;
//   2. edges — both endpoints exist by now;
//   3. removals — Cytoscape removes a compound's children with it, so
//      every child that survives must already have left a parent that goes;
//   4. positions and sizes — only once a collapsed container has really
//      lost its children (see below).
// ---------------------------------------------------------------------------

function applyVisibleGraph(cy: Core, visible: VisibleGraph): void {
  const wanted = new Set<string>();

  for (const node of visible.nodes) {
    wanted.add(node.id);
    let el = cy.getElementById(node.id);
    if (el.length === 0) {
      el = cy.add({
        group: "nodes",
        data: {
          id: node.id,
          label: node.label,
          color: node.colour,
          parent: node.parent ?? undefined,
        },
        position: node.position ? { ...node.position } : undefined,
      });
    } else {
      const cyParent = (el.data("parent") as string | undefined) ?? null;
      // In-place move: the node keeps its children, edges and selection.
      if (cyParent !== node.parent) el.move({ parent: node.parent });
      el.data("label", node.label);
      el.data("color", node.colour);
    }
    if (isCollapsedBox(node)) el.addClass(COLLAPSED_CLASS);
    else el.removeClass(COLLAPSED_CLASS);
  }

  // Cytoscape's edge data API requires the keys `source` and `target`; this
  // is the single translation boundary where our undirected `(a, b)` shape
  // is mapped to the library's directed naming. Order is incidental — the
  // stylesheet draws no arrowheads.
  for (const edge of visible.edges) {
    wanted.add(edge.id);
    let el = cy.getElementById(edge.id);
    if (el.length === 0) {
      el = cy.add({
        group: "edges",
        data: { id: edge.id, source: edge.a, target: edge.b },
        classes: edge.lifted ? LIFTED_CLASS : undefined,
      });
    } else if (el.data("source") !== edge.a || el.data("target") !== edge.b) {
      el.move({ source: edge.a, target: edge.b });
    }
    el.style("line-color", edge.colour ?? "");
    el.style("width", edge.width ?? "");
    if (edge.label !== null) {
      el.data("label", edge.label);
      el.addClass(HETEROGENEOUS_CLASS);
    } else {
      el.removeData("label");
      el.removeClass(HETEROGENEOUS_CLASS);
    }
  }

  cy.elements().forEach((el) => {
    if (!wanted.has(el.id())) el.remove();
  });

  // Geometry, after the removals: a container that has just lost its last
  // visible child is still a compound until that child is gone, and
  // Cytoscape overrides the position of a compound.
  for (const node of visible.nodes) {
    const el = cy.getElementById(node.id);
    if (node.compound) {
      // Sized and placed by Cytoscape from its children.
      el.style("width", "");
      el.style("height", "");
    } else {
      if (node.position) el.position(node.position);
      el.style("width", node.size ? node.size.width : "");
      el.style("height", node.size ? node.size.height : "");
    }
  }

  // Selection. The renderer is the only place that calls .select() /
  // .unselect() — appState.selected is the single source of truth. A
  // selected element that is not visible is simply not on the canvas; it
  // stays selected in appState and is selected again when it returns.
  const selected = new Set<string>();
  for (const node of visible.nodes) if (node.selected) selected.add(node.id);
  for (const edge of visible.edges) if (edge.selected) selected.add(edge.id);
  cy.elements().forEach((el) => {
    const shouldBeSelected = selected.has(el.id());
    if (shouldBeSelected && !el.selected()) el.select();
    else if (!shouldBeSelected && el.selected()) el.unselect();
  });

  // Tree-hover highlight.
  cy.nodes().removeClass(TREE_HOVER_CLASS);
  for (const node of visible.nodes) {
    if (node.hovered) cy.getElementById(node.id).addClass(TREE_HOVER_CLASS);
  }
}

// ---------------------------------------------------------------------------
// applyRuleHighlight — toggle the .rule-hover-match class on the elements
// that match a hovered rule.
//
// Kept separate from renderGraph for cost reasons: rule-hover changes don't
// touch the canonical graph at all, and we don't want the full add/remove
// reconcile pass to run every time the cursor moves between rule rows.
// This function only adds/removes classes, so it stays O(elements) on the
// remove side and O(matches) on the add side. Matches that are not on the
// canvas (hidden elements) are skipped: Cytoscape holds visible elements
// only.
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
