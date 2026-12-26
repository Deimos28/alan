// ---------------------------------------------------------------------------
// Cytoscape Renderer — pure render function.
//
// Invariant: Cytoscape is never mutated directly by the rest of the app.
// This module is the ONLY place that touches the cy instance.
// Call renderGraph(cy, graph, appState) whenever state changes; it makes
// Cytoscape hold the visible graph (visibleGraph.ts) and nothing else.
// ---------------------------------------------------------------------------

import cytoscape from "cytoscape";
import type { CollectionReturnValue, Core, ElementDefinition, StylesheetCSS } from "cytoscape";
import type { Graph, AppState } from "./graph";
import { DEFAULT_NODE_BORDER, runtimeRenderState } from "./styling";
import { buildVisibleGraph, diffVisibleGraphs, isEmptyDelta } from "./visibleGraph";
import type { VisibleGraph, VisibleGraphDelta, VisibleIndex, VisibleNode, VisibleEdge } from "./visibleGraph";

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
//
// Rendering is incremental. The renderer remembers the visible graph it
// last applied to each Cytoscape instance, and a render writes only the
// difference: rendering the same state twice mutates nothing, and the cost
// of a change follows the size of the change, not the size of the canvas
// or of the graph behind it.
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

  const view = viewStateFor(cy);
  const packed = visible.layout === "packed";

  // Packed positions are derived on every render, so a node dragged by
  // hand would jump back on the next one, and writing its position to the
  // graph would cost a full style pass for nothing. Nodes are not
  // grabbable while the layout is packed.
  if (view.packed !== packed) {
    cy.autoungrabify(packed);
    view.packed = packed;
  }

  // A packed layout reflows when a container is opened or closed: the box
  // grows or shrinks, its row may wrap, and so may every row above it in
  // the hierarchy. To keep the user's place, the box they toggled stays
  // where it is on screen: its top-left corner is read before and after
  // and the canvas is panned by the difference.
  const anchorId = packed ? toggledContainer(view.collapsed, appState.collapsed) : null;
  const before = anchorId ? cornerOf(cy, anchorId) : null;

  applyVisibleGraph(cy, visible);

  if (anchorId && before) {
    const after = cornerOf(cy, anchorId);
    if (after && (after.x !== before.x || after.y !== before.y)) {
      const zoom = cy.zoom();
      cy.panBy({ x: (before.x - after.x) * zoom, y: (before.y - after.y) * zoom });
    }
  }
  view.collapsed = appState.collapsed;
}

/** What the renderer remembers about a canvas between renders, besides the
 *  elements on it. */
interface ViewState {
  packed: boolean;
  collapsed: ReadonlySet<string> | null;
}

const viewStateByCy = new WeakMap<Core, ViewState>();

function viewStateFor(cy: Core): ViewState {
  let state = viewStateByCy.get(cy);
  if (!state) {
    state = { packed: false, collapsed: null };
    viewStateByCy.set(cy, state);
  }
  return state;
}

/** The container whose collapse state is the only difference between two
 *  renders, or null. Anything else — the first render, several containers
 *  at once — has no single box to hold in place. */
function toggledContainer(previous: ReadonlySet<string> | null, next: ReadonlySet<string>): string | null {
  if (previous === null || previous === next) return null;
  if (Math.abs(previous.size - next.size) !== 1) return null;
  const [smaller, larger] = previous.size < next.size ? [previous, next] : [next, previous];
  let found: string | null = null;
  for (const id of larger) {
    if (smaller.has(id)) continue;
    if (found !== null) return null;
    found = id;
  }
  return found;
}

/** Top-left corner of a node's box in model coordinates, without its
 *  label, or null when the node is not on the canvas. */
function cornerOf(cy: Core, id: string): { x: number; y: number } | null {
  const el = cy.getElementById(id);
  if (el.length === 0) return null;
  const box = el.boundingBox({ includeLabels: false, includeOverlays: false });
  return { x: box.x1, y: box.y1 };
}

/**
 * Frame elements: pan and zoom so that they are all in view, with
 * `padding` screen pixels around them.
 *
 *   eles     what to frame; default everything on the canvas.
 *   maxZoom  never zoom in past this. The default, 1, shows a handful of
 *            boxes at their natural size instead of blowing them up to
 *            fill the canvas.
 *
 * Called after an import, where nothing else has pointed the viewport at
 * the new graph, and when an automatic layout stops. The box is measured
 * from the elements as they are now, so call it once positions are final.
 */
export function fitToContent(
  cy: Core,
  { eles = cy.elements(), padding = 40, maxZoom = 1, animate = false }: {
    eles?: CollectionReturnValue;
    padding?: number;
    maxZoom?: number;
    animate?: boolean;
  } = {},
): void {
  if (eles.length === 0) return;
  const box = eles.boundingBox();
  const width = cy.width(), height = cy.height();
  if (!(box.w > 0) || !(box.h > 0) || !(width > 0) || !(height > 0)) return;
  // A canvas smaller than twice the padding still gets a positive zoom.
  const room = (side: number) => Math.max(side - 2 * padding, side / 4);
  const zoom = Math.max(
    cy.minZoom(),
    Math.min(maxZoom, cy.maxZoom(), room(width) / box.w, room(height) / box.h),
  );
  const pan = {
    x: (width - zoom * (box.x1 + box.x2)) / 2,
    y: (height - zoom * (box.y1 + box.y2)) / 2,
  };
  if (animate) cy.animate({ zoom, pan }, { duration: 250 });
  else cy.viewport({ zoom, pan });
}

const LIFTED_CLASS = "lifted";
const HETEROGENEOUS_CLASS = "lifted-heterogeneous";
const TREE_HOVER_CLASS = "tree-hovered";
const COLLAPSED_CLASS = "collapsed";

/** A container that shows no children is drawn as a padded box. */
const isCollapsedBox = (node: VisibleNode): boolean => node.container && !node.compound;

// ---------------------------------------------------------------------------
// What is on each canvas.
//
// One entry per Cytoscape instance: the visible elements the renderer has
// put there, by id. It is a record of the renderer's own output, kept so
// the next render can be a difference — not a second source of truth. If
// it is missing or found not to match the canvas, the canvas is rebuilt
// from the visible graph, which is always safe.
// ---------------------------------------------------------------------------

interface Rendered {
  nodes: Map<string, VisibleNode>;
  edges: Map<string, VisibleEdge>;
}

const renderedByCy = new WeakMap<Core, Rendered>();

function renderedFor(cy: Core): Rendered {
  let rendered = renderedByCy.get(cy);
  if (!rendered) {
    // A canvas this renderer has not drawn on. Whatever it holds is unknown.
    if (cy.elements().length > 0) cy.elements().remove();
    rendered = { nodes: new Map(), edges: new Map() };
    renderedByCy.set(cy, rendered);
  }
  return rendered;
}

/** The visible graph currently on this canvas, as the renderer last
 *  applied it. Includes what Cytoscape is never given, such as the
 *  canonical edges each lifted edge stands for. */
export function renderedGraph(cy: Core): VisibleIndex {
  return renderedFor(cy);
}

/** Bring a canvas in line with a whole visible graph. */
export function applyVisibleGraph(cy: Core, visible: VisibleGraph): void {
  applyVisibleDelta(cy, diffVisibleGraphs(renderedFor(cy), visible));
}

// ---------------------------------------------------------------------------
// applyVisibleDelta — the only code that mutates Cytoscape elements.
//
// Order matters:
//   1. nodes — new ones are added parents first, then existing nodes that
//      changed parent are moved (in place: a moved node keeps its children,
//      its edges and its selection) while both parents still exist;
//   2. edges — both endpoints exist by now;
//   3. removals — Cytoscape removes a compound's children with it, so every
//      child that survives has already left a parent that goes;
//   4. positions and sizes — a container that has just lost its last
//      visible child is still a compound until that child is gone, and
//      Cytoscape overrides the position of a compound;
//   5. selection — see syncSelection.
//
// Each upsert is compared with what the canvas holds and only the
// attributes that differ are written, so a delta need not be minimal.
// ---------------------------------------------------------------------------

export function applyVisibleDelta(cy: Core, delta: VisibleGraphDelta): void {
  const rendered = renderedFor(cy);
  if (isEmptyDelta(delta)) {
    syncSelection(cy, rendered);
    return;
  }

  // One batch: Cytoscape recalculates styles and notifies its canvas once,
  // at the end, instead of once per call.
  cy.batch(() => {
    // ---- 1. nodes -------------------------------------------------------
    const newNodes = delta.nodes.upsert.filter((node) => !rendered.nodes.has(node.id));
    if (newNodes.length > 0) {
      cy.add(newNodes.map(nodeDefinition));
      for (const node of newNodes) {
        if (node.size) cy.getElementById(node.id).style({ width: node.size.width, height: node.size.height });
      }
    }
    for (const node of delta.nodes.upsert) {
      const before = rendered.nodes.get(node.id);
      if (!before) continue;
      const el = cy.getElementById(node.id);
      if (before.parent !== node.parent) el.move({ parent: node.parent });
      if (before.label !== node.label) el.data("label", node.label);
      if (before.colour !== node.colour) el.data("color", node.colour);
      if (before.hovered !== node.hovered) {
        if (node.hovered) el.addClass(TREE_HOVER_CLASS);
        else el.removeClass(TREE_HOVER_CLASS);
      }
      if (isCollapsedBox(before) !== isCollapsedBox(node)) {
        if (isCollapsedBox(node)) el.addClass(COLLAPSED_CLASS);
        else el.removeClass(COLLAPSED_CLASS);
      }
    }

    // ---- 2. edges -------------------------------------------------------
    const newEdges = delta.edges.upsert.filter((edge) => !rendered.edges.has(edge.id));
    if (newEdges.length > 0) {
      cy.add(newEdges.map(edgeDefinition));
      for (const edge of newEdges) {
        if (edge.colour !== null) cy.getElementById(edge.id).style("line-color", edge.colour);
        if (edge.width !== null) cy.getElementById(edge.id).style("width", edge.width);
      }
    }
    for (const edge of delta.edges.upsert) {
      const before = rendered.edges.get(edge.id);
      if (!before) continue;
      const el = cy.getElementById(edge.id);
      // Undirected: (a, b) and (b, a) are the same edge, no move needed.
      const sameEnds =
        (before.a === edge.a && before.b === edge.b) || (before.a === edge.b && before.b === edge.a);
      if (!sameEnds) el.move({ source: edge.a, target: edge.b });
      if (before.lifted !== edge.lifted) {
        if (edge.lifted) el.addClass(LIFTED_CLASS);
        else el.removeClass(LIFTED_CLASS);
      }
      if (before.colour !== edge.colour) el.style("line-color", edge.colour ?? "");
      if (before.width !== edge.width) el.style("width", edge.width ?? "");
      if (before.label !== edge.label) {
        if (edge.label !== null) {
          el.data("label", edge.label);
          if (before.label === null) el.addClass(HETEROGENEOUS_CLASS);
        } else {
          el.removeData("label");
          el.removeClass(HETEROGENEOUS_CLASS);
        }
      }
    }

    // ---- 3. removals ----------------------------------------------------
    // Nodes go as one collection, and Cytoscape takes their edges and
    // children with them; that is several times cheaper than removing
    // each edge by hand (bench/micro.mjs). Edges whose endpoints both
    // stay are whatever is left of the removal list afterwards.
    if (delta.nodes.remove.length > 0) {
      const gone = cy.collection();
      for (const id of delta.nodes.remove) gone.merge(cy.getElementById(id));
      gone.remove();
    }
    if (delta.edges.remove.length > 0) {
      const gone = cy.collection();
      for (const id of delta.edges.remove) gone.merge(cy.getElementById(id));
      if (gone.length > 0) gone.remove();
    }

    // ---- 4. positions and sizes ----------------------------------------
    for (const node of delta.nodes.upsert) {
      const before = rendered.nodes.get(node.id);
      if (!before) continue; // new: the definition carried its geometry
      const el = cy.getElementById(node.id);
      if (node.compound) {
        // Sized and placed by Cytoscape from its children.
        if (before.size) {
          el.style("width", "");
          el.style("height", "");
        }
        continue;
      }
      // Not written unless the canonical position changed: Cytoscape moves
      // nodes itself during a drag or a layout animation, and a render in
      // the middle of one must not snap them back.
      const moved = before.compound || !samePosition(before.position, node.position);
      if (moved && node.position) el.position(node.position);
      const beforeSize = before.compound ? null : before.size;
      if (beforeSize?.width !== node.size?.width || beforeSize?.height !== node.size?.height) {
        el.style("width", node.size ? node.size.width : "");
        el.style("height", node.size ? node.size.height : "");
      }
    }
  });

  // ---- remember what is on the canvas now ---------------------------------
  for (const id of delta.edges.remove) rendered.edges.delete(id);
  for (const id of delta.nodes.remove) rendered.nodes.delete(id);
  for (const node of delta.nodes.upsert) rendered.nodes.set(node.id, node);
  for (const edge of delta.edges.upsert) rendered.edges.set(edge.id, edge);

  syncSelection(cy, rendered);
}

function samePosition(p: { x: number; y: number } | null, q: { x: number; y: number } | null): boolean {
  return p === q || (p !== null && q !== null && p.x === q.x && p.y === q.y);
}

function nodeDefinition(node: VisibleNode): ElementDefinition {
  return {
    group: "nodes",
    data: {
      id: node.id,
      label: node.label,
      color: node.colour,
      parent: node.parent ?? undefined,
    },
    position: node.position ? { ...node.position } : undefined,
    selected: node.selected,
    classes: [node.hovered ? TREE_HOVER_CLASS : "", isCollapsedBox(node) ? COLLAPSED_CLASS : ""].join(" ").trim() || undefined,
    // No inline style here: Cytoscape logs a warning for every element
    // created with one. Sizes are applied right after the add.
  };
}

// Cytoscape's edge data API requires the keys `source` and `target`; this is
// the single translation boundary where our undirected (a, b) shape is
// mapped to the library's directed naming. Order is incidental — the
// stylesheet draws no arrowheads.
function edgeDefinition(edge: VisibleEdge): ElementDefinition {
  const classes: string[] = [];
  if (edge.lifted) classes.push(LIFTED_CLASS);
  if (edge.label !== null) classes.push(HETEROGENEOUS_CLASS);
  return {
    group: "edges",
    data: {
      id: edge.id,
      source: edge.a,
      target: edge.b,
      ...(edge.label !== null ? { label: edge.label } : {}),
    },
    selected: edge.selected,
    classes: classes.length > 0 ? classes.join(" ") : undefined,
  };
}

// ---------------------------------------------------------------------------
// syncSelection
//
// appState.selected is the single source of truth, and the renderer is the
// only place that calls .select() / .unselect(). But Cytoscape also changes
// selection on its own when the user taps or box-selects, before the app
// has reacted — so selection is the one attribute that is checked against
// the canvas itself rather than against the last rendered graph. Reading is
// cheap and writes happen only on a mismatch.
//
// A selected element that is not visible is simply not on the canvas; it
// stays selected in appState and is selected again when it returns.
//
// The same pass counts the elements. If the canvas does not hold exactly
// what the renderer believes it put there, the canvas is rebuilt.
// ---------------------------------------------------------------------------

function syncSelection(cy: Core, rendered: Rendered): void {
  let count = 0;
  let known = true;
  cy.elements().forEach((el) => {
    count++;
    const id = el.id();
    const want = el.isNode() ? rendered.nodes.get(id) : rendered.edges.get(id);
    if (!want) {
      known = false;
      return;
    }
    if (want.selected && !el.selected()) el.select();
    else if (!want.selected && el.selected()) el.unselect();
  });
  if (!known || count !== rendered.nodes.size + rendered.edges.size) rebuild(cy, rendered);
}

/** Last resort: drop everything and add the rendered graph again. */
function rebuild(cy: Core, rendered: Rendered): void {
  const nodes = [...rendered.nodes.values()];
  const depth = new Map<string, number>();
  const depthOf = (node: VisibleNode): number => {
    const known = depth.get(node.id);
    if (known !== undefined) return known;
    const parent = node.parent === null ? undefined : rendered.nodes.get(node.parent);
    const d = parent ? depthOf(parent) + 1 : 0;
    depth.set(node.id, d);
    return d;
  };
  nodes.sort((p, q) => depthOf(p) - depthOf(q));
  cy.batch(() => {
    cy.elements().remove();
    cy.add(nodes.map(nodeDefinition));
    cy.add([...rendered.edges.values()].map(edgeDefinition));
    for (const node of nodes) {
      if (node.size) cy.getElementById(node.id).style({ width: node.size.width, height: node.size.height });
    }
    for (const edge of rendered.edges.values()) {
      if (edge.colour !== null) cy.getElementById(edge.id).style("line-color", edge.colour);
      if (edge.width !== null) cy.getElementById(edge.id).style("width", edge.width);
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
