// ---------------------------------------------------------------------------
// Packed layout for a freshly imported graph.
//
// A graph built from a CSV has no positions of its own. The projection used
// to hand out a staircase (one node every 80 px down, one level every
// 200 px across), which puts a 10,000-node import on a strip 800,000 px
// tall: nothing is on screen, and every expand reveals children hundreds
// of thousands of pixels apart.
//
// The packing here is a nested grid, computed without a layout engine:
//
//   - the children of an open container are sorted by label and laid out
//     left to right in rows, like words in a paragraph;
//   - the row width is chosen so that each container comes out roughly as
//     a landscape rectangle, whatever the number and size of its children;
//   - an open container is as large as its children need, so every
//     container owns a rectangle and rectangles of siblings never overlap;
//   - a container that is not open (collapsed) is one box, like a leaf.
//
// It is used in two ways.
//
//   packLayout(graph)   every container open. Starting positions for a
//                       freshly imported graph that the user can then
//                       rearrange. Fine for a small graph; on a large one
//                       the full picture is tens of thousands of pixels
//                       across (24,000 x 37,000 for 10,000 nodes), far too
//                       sparse to read collapsed.
//
//   packTree(items)     only what is on the canvas, with collapsed
//                       containers as single boxes. visibleGraph.ts calls
//                       it on every render of a large graph, so the picture
//                       is always compact and legible and reflows when a
//                       container is opened or closed.
//
// Pure: a function of the hierarchy, the labels and the box sizes. The same
// input gives the same positions on every machine (labels are compared
// with a fixed locale), in whatever order the nodes are listed.
// ---------------------------------------------------------------------------

import type { Graph } from "./graph";

/** Geometry of the canvas stylesheet (renderer.ts) that the packing has to
 *  leave room for. Exported for tests. */
export const PACK = {
  /** A leaf node, as drawn. */
  leafWidth: 120,
  leafHeight: 48,
  /** Room below every box for its label (13 px text, 6 px margin). */
  labelBand: 24,
  /** Space between a box (and its label) and the next one. */
  gapX: 40,
  gapY: 24,
  /** Cytoscape's padding between a compound's border and its children. */
  padding: 20,
  /** Estimated width of one character of a label (13 px text). Labels are
   *  drawn below their box, centred, and are often wider than it; without
   *  room for them they run into the next box, and a container — which
   *  Cytoscape sizes around its children's labels too — grows over its
   *  neighbour. An estimate, on purpose: measuring text needs a canvas,
   *  and the packing has to give the same result everywhere. */
  labelCharWidth: 7.5,
  /** Target width : height of a container's block of children. Wider than
   *  tall, like the canvas it is shown on, and wide enough that two boxes
   *  sit side by side instead of one above the other. */
  aspect: 2,
} as const;

export interface Point { x: number; y: number }

/** One box to place. */
export interface PackItem {
  id: string;
  label: string;
  /** Id of the containing item, or null. A parent that is not among the
   *  items makes this one top-level. */
  parent: string | null;
  /** True for a container shown with its children: it is sized from them.
   *  An open item without children among the items is placed as a box. */
  open: boolean;
  /** Width and height when drawn as a single box. Defaults to a leaf. */
  size?: { width: number; height: number } | null;
}

interface Box { w: number; h: number }

const byLabel = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** The size of a collapsed container as the stylesheet draws it: a leaf
 *  with a compound's padding around it. */
export const CLOSED_CONTAINER_SIZE = {
  width: PACK.leafWidth + 2 * PACK.padding,
  height: PACK.leafHeight + 2 * PACK.padding,
} as const;

/** Estimated width of a label as drawn. */
export function labelWidth(label: string): number {
  return Math.ceil(label.length * PACK.labelCharWidth);
}

/**
 * Centre of every item's box, top-left of the whole picture at (0, 0).
 *
 * Items in a parent cycle, which no top-level item leads to, are left out
 * of the result.
 */
export function packTree(items: readonly PackItem[]): Map<string, Point> {
  const byId = new Map<string, PackItem>();
  for (const item of items) byId.set(item.id, item);

  const ROOT = "";
  const childrenOf = new Map<string, PackItem[]>();
  for (const item of items) {
    const parent = item.parent !== null ? byId.get(item.parent) : undefined;
    // Children of a parent that is not open are not placed by it: they are
    // not on the canvas. A caller that lists them anyway gets them at the
    // top level rather than on top of each other.
    const key = parent && parent.open ? parent.id : ROOT;
    const list = childrenOf.get(key);
    if (list) list.push(item);
    else childrenOf.set(key, [item]);
  }
  for (const list of childrenOf.values()) {
    list.sort((p, q) => byLabel.compare(p.label, q.label) || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
  }

  // Pass 1, children before parents: the size of every box, and where each
  // child sits inside its parent's content area.
  const size = new Map<string, Box>();
  const offset = new Map<string, Point>();

  const boxOf = (item: PackItem): Box => ({
    w: item.size?.width ?? PACK.leafWidth,
    h: item.size?.height ?? PACK.leafHeight,
  });

  const measure = (id: string, self: PackItem | null): Box => {
    const children = childrenOf.get(id);
    if (!children || children.length === 0) {
      const box = self ? boxOf(self) : { w: 0, h: 0 };
      if (self) size.set(id, box);
      return box;
    }
    const boxes = children.map((c) => measure(c.id, c));

    // Each child takes its box, or its label if that is wider, plus the
    // label's height and the gap to the next one.
    const footprints = children.map((c, i) => Math.max(boxes[i].w, labelWidth(c.label)));
    const cellH = (b: Box) => b.h + PACK.labelBand + PACK.gapY;
    let area = 0;
    let widest = 0;
    boxes.forEach((b, i) => {
      area += (footprints[i] + PACK.gapX) * cellH(b);
      widest = Math.max(widest, footprints[i] + PACK.gapX);
    });
    const rowWidth = Math.max(Math.sqrt(area * PACK.aspect), widest);

    let x = 0, y = 0, rowHeight = 0, contentW = 0;
    children.forEach((child, i) => {
      const b = boxes[i];
      const cell = footprints[i] + PACK.gapX;
      // A box stays on the row while most of it is within the target
      // width. Breaking as soon as one would cross it rounds every row
      // down, which turns three boxes into a column of three instead of
      // two and one.
      if (x > 0 && x + cell / 2 > rowWidth) {
        x = 0;
        y += rowHeight;
        rowHeight = 0;
      }
      // The box is centred over its label.
      offset.set(child.id, { x: x + (footprints[i] - b.w) / 2, y });
      x += cell;
      rowHeight = Math.max(rowHeight, cellH(b));
      contentW = Math.max(contentW, x);
    });
    // The last column does not need its trailing gap. The last row keeps
    // its label band: the labels of the bottom row are inside the box.
    const content = { w: contentW - PACK.gapX, h: y + rowHeight - PACK.gapY };
    const box = self
      ? { w: content.w + 2 * PACK.padding, h: content.h + 2 * PACK.padding }
      : content;
    if (self) size.set(id, box);
    return box;
  };
  measure(ROOT, null);

  // Pass 2, parents before children: absolute positions.
  const position = new Map<string, Point>();
  const place = (id: string, left: number, top: number): void => {
    for (const child of childrenOf.get(id) ?? []) {
      const at = offset.get(child.id)!;
      const box = size.get(child.id)!;
      const x = left + at.x;
      const y = top + at.y;
      position.set(child.id, { x: x + box.w / 2, y: y + box.h / 2 });
      // A container's children start inside its padding.
      if (childrenOf.has(child.id)) place(child.id, x + PACK.padding, y + PACK.padding);
    }
  };
  place(ROOT, 0, 0);
  return position;
}

/**
 * Returns `graph` with every node moved to its place in the fully expanded
 * packing. Structure, ids, labels and edges are untouched; only `position`
 * changes.
 *
 * A leaf's position is the centre of its box. A container's position is
 * the centre of its rectangle (the app does not use it for display — a
 * container is drawn around its children, or at the centre of its leaves
 * when collapsed — but it is kept consistent).
 */
export function packLayout(graph: Graph): Graph {
  const hasChildren = new Set<string>();
  for (const n of graph.nodes) if (n.parent !== null) hasChildren.add(n.parent);
  const position = packTree(graph.nodes.map((n) => ({
    id: n.id,
    label: n.label,
    parent: n.parent,
    open: hasChildren.has(n.id),
  })));
  return {
    ...graph,
    nodes: graph.nodes.map((n) => {
      const p = position.get(n.id);
      return p ? { ...n, position: p } : n;
    }),
  };
}
