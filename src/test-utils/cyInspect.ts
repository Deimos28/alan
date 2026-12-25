// ---------------------------------------------------------------------------
// Test helpers for looking at a real (headless) Cytoscape instance.
//
//   describeCanvas(cy)        — everything the app controls on every element,
//                               as plain sorted data.
//   describeVisible(visible)  — the same description, derived from a
//                               VisibleGraph. The two must be equal.
//   countMutations(cy, fn)    — how many Cytoscape mutator calls `fn` made,
//                               and which elements they touched.
// ---------------------------------------------------------------------------

import type { Core, CollectionReturnValue } from "cytoscape";
import type { VisibleGraph } from "../visibleGraph";

export interface ElementDescription {
  id: string;
  kind: "node" | "edge";
  selected: boolean;
  label: string | null;
  // nodes
  parent?: string | null;
  compound?: boolean;
  /** Drawn as a padded container box (a container showing no children). */
  collapsed?: boolean;
  colour?: string;
  position?: { x: number; y: number } | null;
  width?: number | null;
  height?: number | null;
  hovered?: boolean;
  // edges
  ends?: [string, string];
  lifted?: boolean;
  heterogeneous?: boolean;
  lineColour?: string;
  lineWidth?: number;
  dashed?: boolean;
}

// Stylesheet defaults (renderer.ts STYLESHEET) that a VisibleGraph leaves
// implicit.
const NODE_W = 120, NODE_H = 48;
const EDGE_COLOUR = "#6b7280", EDGE_SELECTED_COLOUR = "#3b82f6", EDGE_WIDTH = 2;
const LIFTED_COLOUR = "#9ca3af", LIFTED_WIDTH = 1.5;

function rgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255})`;
}

const byId = (p: ElementDescription, q: ElementDescription) => (p.id < q.id ? -1 : p.id > q.id ? 1 : 0);
const round = (v: number) => Math.round(v * 1000) / 1000;

/** Requires a cy created with `styleEnabled: true` and the app STYLESHEET. */
export function describeCanvas(cy: Core): ElementDescription[] {
  const out: ElementDescription[] = [];
  cy.nodes().forEach((el) => {
    const compound = el.isParent();
    const pos = el.position();
    out.push({
      id: el.id(),
      kind: "node",
      selected: el.selected(),
      label: (el.data("label") as string | undefined) ?? null,
      parent: (el.data("parent") as string | undefined) ?? null,
      compound,
      collapsed: el.hasClass("collapsed"),
      colour: el.data("color") as string,
      position: compound ? null : { x: round(pos.x), y: round(pos.y) },
      width: compound ? null : el.numericStyle("width") as number,
      height: compound ? null : el.numericStyle("height") as number,
      hovered: el.hasClass("tree-hovered"),
    });
  });
  cy.edges().forEach((el) => {
    out.push({
      id: el.id(),
      kind: "edge",
      selected: el.selected(),
      label: (el.data("label") as string | undefined) ?? null,
      ends: [el.data("source") as string, el.data("target") as string].sort() as [string, string],
      lifted: el.hasClass("lifted"),
      heterogeneous: el.hasClass("lifted-heterogeneous"),
      lineColour: el.style("line-color") as string,
      lineWidth: el.numericStyle("width") as number,
      dashed: el.style("line-style") === "dashed",
    });
  });
  return out.sort(byId);
}

export function describeVisible(visible: VisibleGraph): ElementDescription[] {
  const out: ElementDescription[] = [];
  for (const n of visible.nodes) {
    out.push({
      id: n.id,
      kind: "node",
      selected: n.selected,
      label: n.label,
      parent: n.parent,
      compound: n.compound,
      collapsed: n.container && !n.compound,
      colour: n.colour,
      position: n.position ? { x: round(n.position.x), y: round(n.position.y) } : null,
      width: n.compound ? null : n.size?.width ?? NODE_W,
      height: n.compound ? null : n.size?.height ?? NODE_H,
      hovered: n.hovered,
    });
  }
  for (const e of visible.edges) {
    // Stylesheet order: edge, edge:selected, edge.lifted — a later rule wins,
    // and an inline colour / width beats them all.
    const defaultColour = e.lifted ? LIFTED_COLOUR : e.selected ? EDGE_SELECTED_COLOUR : EDGE_COLOUR;
    out.push({
      id: e.id,
      kind: "edge",
      selected: e.selected,
      label: e.label,
      ends: [e.a, e.b].sort() as [string, string],
      lifted: e.lifted,
      heterogeneous: e.label !== null,
      lineColour: rgb(e.colour ?? defaultColour),
      lineWidth: e.width ?? (e.lifted ? LIFTED_WIDTH : EDGE_WIDTH),
      dashed: e.lifted,
    });
  }
  return out.sort(byId);
}

// ---------------------------------------------------------------------------
// Mutation counting
// ---------------------------------------------------------------------------

export interface MutationLog {
  /** Outermost mutator calls. */
  calls: number;
  /** Elements those calls were applied to (a call on an empty collection adds 0). */
  writes: number;
  byMethod: Record<string, number>;
  /** Ids of every element a mutator call was applied to, or that was added. */
  touched: Set<string>;
}

type AnyFn = (...args: unknown[]) => unknown;
type Proto = Record<string, AnyFn>;

const SETTER_NEEDS_VALUE = new Set(["data", "style", "css", "position"]);
const COLLECTION_MUTATORS = [
  "data", "removeData", "style", "css", "removeStyle", "position", "positions",
  "addClass", "removeClass", "toggleClass", "classes", "select", "unselect", "remove", "restore", "move",
];

function isWrite(method: string, args: unknown[]): boolean {
  if (!SETTER_NEEDS_VALUE.has(method)) return true;
  return args.length >= 2 || (args.length === 1 && typeof args[0] === "object" && args[0] !== null);
}

/**
 * Run `fn` and report every Cytoscape mutation it made. Getter calls
 * (`el.data("label")`, `el.selected()`, …) are free. Calls nested inside
 * another mutator (Cytoscape's own internals) are not counted twice.
 */
export function countMutations(cy: Core, fn: () => void): MutationLog {
  const log: MutationLog = { calls: 0, writes: 0, byMethod: {}, touched: new Set() };
  const collectionProto = Object.getPrototypeOf(cy.collection()) as Proto;
  const coreProto = Object.getPrototypeOf(cy) as Proto;
  const restore: Array<() => void> = [];
  let depth = 0;

  const record = (method: string, ids: string[]) => {
    log.calls++;
    log.writes += ids.length;
    log.byMethod[method] = (log.byMethod[method] ?? 0) + ids.length;
    for (const id of ids) log.touched.add(id);
  };

  const patch = (proto: Proto, method: string, idsOf: (self: unknown, args: unknown[], result: unknown) => string[]) => {
    const original = proto[method];
    if (typeof original !== "function") return;
    proto[method] = function (this: unknown, ...args: unknown[]) {
      if (depth > 0 || !isWrite(method, args)) return original.apply(this, args);
      depth++;
      let result: unknown;
      try {
        result = original.apply(this, args);
      } finally {
        depth--;
      }
      record(method, idsOf(this, args, result));
      return result;
    };
    restore.push(() => { proto[method] = original; });
  };

  const idsOfCollection = (self: unknown) => (self as CollectionReturnValue).map((el) => el.id());
  for (const method of COLLECTION_MUTATORS) {
    // remove() returns everything that went, including the edges and
    // children Cytoscape removed along with the elements it was called on.
    patch(collectionProto, method, method === "remove" ? (_self, _args, result) => idsOfCollection(result) : idsOfCollection);
  }
  patch(coreProto, "add", (_self, _args, result) => idsOfCollection(result));
  patch(coreProto, "remove", (_self, _args, result) => idsOfCollection(result));

  try {
    fn();
  } finally {
    for (const undo of restore) undo();
  }
  return log;
}
