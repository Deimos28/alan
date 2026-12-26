import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import { packTree, packLayout, labelWidth, PACK, CLOSED_CONTAINER_SIZE, type PackItem } from "./packLayout";
import type { Graph, BudaNode } from "./graph";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const leaf = (id: string, parent: string | null = null, label = id): PackItem => ({ id, label, parent, open: false });
const open = (id: string, parent: string | null = null, label = id): PackItem => ({ id, label, parent, open: true });

interface Rect { x1: number; y1: number; x2: number; y2: number }

/** The rectangle each item occupies: a box from its size, an open
 *  container from its children plus the padding Cytoscape adds. */
function rects(items: readonly PackItem[]): Map<string, Rect> {
  const at = packTree(items);
  const kids = new Map<string, PackItem[]>();
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const i of items) {
    if (i.parent !== null && byId.get(i.parent)?.open) (kids.get(i.parent) ?? kids.set(i.parent, []).get(i.parent)!).push(i);
  }
  const out = new Map<string, Rect>();
  const rectOf = (item: PackItem): Rect => {
    const known = out.get(item.id);
    if (known) return known;
    const children = kids.get(item.id);
    let r: Rect;
    if (item.open && children && children.length > 0) {
      const rs = children.map(rectOf);
      r = {
        x1: Math.min(...rs.map((c) => c.x1)) - PACK.padding,
        y1: Math.min(...rs.map((c) => c.y1)) - PACK.padding,
        x2: Math.max(...rs.map((c) => c.x2)) + PACK.padding,
        // Children's labels hang below them, inside the parent.
        y2: Math.max(...rs.map((c) => c.y2)) + PACK.labelBand + PACK.padding,
      };
    } else {
      const c = at.get(item.id)!;
      const w = item.size?.width ?? PACK.leafWidth, h = item.size?.height ?? PACK.leafHeight;
      r = { x1: c.x - w / 2, y1: c.y - h / 2, x2: c.x + w / 2, y2: c.y + h / 2 };
    }
    out.set(item.id, r);
    return r;
  };
  for (const i of items) if (at.has(i.id)) rectOf(i);
  return out;
}

/** True when two boxes, each with its label below, share any area. */
const overlap = (p: Rect, q: Rect): boolean =>
  p.x1 < q.x2 && q.x1 < p.x2 && p.y1 < q.y2 + PACK.labelBand && q.y1 < p.y2 + PACK.labelBand;

// ---------------------------------------------------------------------------
// packTree
// ---------------------------------------------------------------------------

describe("packTree", () => {
  it("places a single box with its top-left corner at the origin", () => {
    expect(packTree([leaf("a")]).get("a")).toEqual({ x: PACK.leafWidth / 2, y: PACK.leafHeight / 2 });
  });

  it("returns nothing for nothing", () => {
    expect(packTree([]).size).toBe(0);
  });

  it("lays siblings out in label order, left to right then top to bottom", () => {
    const items = ["delta", "alpha", "echo", "charlie", "bravo", "foxtrot"].map((l) => leaf(l));
    const at = packTree(items);
    const reading = [...at.entries()]
      .sort(([, p], [, q]) => p.y - q.y || p.x - q.x)
      .map(([id]) => id);
    expect(reading).toEqual(["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"]);
  });

  it("sorts labels the way a person would: case-insensitive, numbers by value", () => {
    const at = packTree(["item10", "Item2", "item1", "apple", "Banana"].map((l) => leaf(l)));
    const reading = [...at.entries()].sort(([, p], [, q]) => p.y - q.y || p.x - q.x).map(([id]) => id);
    expect(reading).toEqual(["apple", "Banana", "item1", "Item2", "item10"]);
  });

  it("breaks ties between equal labels by id, so the order does not depend on input order", () => {
    const a = packTree([leaf("n2", null, "same"), leaf("n1", null, "same")]);
    const b = packTree([leaf("n1", null, "same"), leaf("n2", null, "same")]);
    expect(a.get("n1")).toEqual(b.get("n1"));
    expect(a.get("n1")!.x).toBeLessThan(a.get("n2")!.x);
  });

  it("puts three boxes in two rows, not in one column", () => {
    // The overview of the vscode sample: three collapsed containers.
    const at = packTree(["a", "b", "c"].map((l) => ({ ...leaf(l), size: CLOSED_CONTAINER_SIZE })));
    expect(at.get("a")!.y).toBe(at.get("b")!.y);
    expect(at.get("b")!.x).toBeGreaterThan(at.get("a")!.x);
    expect(at.get("c")!.y).toBeGreaterThan(at.get("a")!.y);
    expect(at.get("c")!.x).toBe(at.get("a")!.x);
  });

  it("arranges many equal boxes in a block that is wider than tall", () => {
    const items = Array.from({ length: 100 }, (_, i) => leaf(`n${String(i).padStart(3, "0")}`));
    const rs = [...rects(items).values()];
    const w = Math.max(...rs.map((r) => r.x2)) - Math.min(...rs.map((r) => r.x1));
    const h = Math.max(...rs.map((r) => r.y2)) - Math.min(...rs.map((r) => r.y1));
    expect(w / h).toBeGreaterThan(1.2);
    expect(w / h).toBeLessThan(2.2);
  });

  it("an open container holds its children, inside its padding", () => {
    const items = [open("box"), leaf("a", "box"), leaf("b", "box"), leaf("z")];
    const r = rects(items);
    for (const id of ["a", "b"]) {
      expect(r.get(id)!.x1).toBeGreaterThanOrEqual(r.get("box")!.x1 + PACK.padding);
      expect(r.get(id)!.y1).toBeGreaterThanOrEqual(r.get("box")!.y1 + PACK.padding);
      expect(r.get(id)!.x2).toBeLessThanOrEqual(r.get("box")!.x2 - PACK.padding);
    }
    // And its sibling is outside it.
    expect(overlap(r.get("box")!, r.get("z")!)).toBe(false);
  });

  it("a container that is not open is one box, whatever is listed under it", () => {
    // Children of a closed container are not on the canvas. If a caller
    // lists them anyway they must not land inside it or on each other.
    const items = [leaf("closed"), leaf("hidden1", "closed"), leaf("hidden2", "closed")];
    const r = rects(items);
    expect(overlap(r.get("closed")!, r.get("hidden1")!)).toBe(false);
    expect(overlap(r.get("hidden1")!, r.get("hidden2")!)).toBe(false);
  });

  it("an open container with nothing in it is placed as a box", () => {
    const at = packTree([open("empty"), leaf("x")]);
    expect(at.has("empty")).toBe(true);
    expect(at.has("x")).toBe(true);
  });

  it("uses the size it is given", () => {
    const big = { ...leaf("a"), size: { width: 400, height: 300 } };
    const at = packTree([big, leaf("b")]);
    expect(at.get("a")).toEqual({ x: 200, y: 150 });
    // b starts after a's width and the gap.
    expect(at.get("b")!.x).toBe(400 + PACK.gapX + PACK.leafWidth / 2);
  });

  it("treats a parent that is not among the items as no parent", () => {
    const at = packTree([leaf("a", "missing"), leaf("b", "missing")]);
    expect(at.size).toBe(2);
    expect(at.get("a")).not.toEqual(at.get("b"));
  });

  it("leaves out items that only a parent cycle leads to, and still places the rest", () => {
    const at = packTree([open("p", "q"), open("q", "p"), leaf("ok")]);
    expect(at.has("ok")).toBe(true);
    expect(at.has("p")).toBe(false);
    expect(at.has("q")).toBe(false);
  });

  it("opening a container keeps every box before it in reading order where it was", () => {
    // What makes a toggle easy to follow: only what comes after moves.
    const closed = [leaf("a"), leaf("b"), leaf("c"), leaf("d")];
    const opened = [leaf("a"), leaf("b"), open("c"), leaf("c1", "c"), leaf("c2", "c"), leaf("d")];
    const before = packTree(closed), after = packTree(opened);
    expect(after.get("a")).toEqual(before.get("a"));
  });

  // -------------------------------------------------------------------------
  // Properties, over random hierarchies
  // -------------------------------------------------------------------------

  /** A random forest: each node's parent is an earlier node or none; some
   *  containers are closed. Labels repeat on purpose. */
  const forest = fc.array(
    fc.record({
      parent: fc.option(fc.nat(30), { nil: null }),
      open: fc.boolean(),
      label: fc.constantFrom("a", "b", "B", "c1", "c10", "c2", "zeta", ""),
      wide: fc.boolean(),
    }),
    { minLength: 1, maxLength: 60 },
  ).map((specs) => specs.map((s, i): PackItem => ({
    id: `n${i}`,
    label: s.label,
    parent: s.parent !== null && i > 0 ? `n${s.parent % i}` : null,
    open: s.open,
    size: s.wide ? { width: 300, height: 90 } : null,
  })));

  /** The items the packing places as visible: those whose every ancestor
   *  is open. The rest are hoisted to the top level by packTree, which is
   *  a fallback, not a layout to make claims about. */
  const visibleOf = (items: PackItem[]): PackItem[] => {
    const byId = new Map(items.map((i) => [i.id, i]));
    return items.filter((i) => {
      for (let p = i.parent; p !== null; p = byId.get(p)!.parent) if (!byId.get(p)!.open) return false;
      return true;
    });
  };

  it("never overlaps two boxes that are not one inside the other", () => {
    fc.assert(fc.property(forest, (all) => {
      const items = visibleOf(all);
      const r = rects(items);
      const byId = new Map(items.map((i) => [i.id, i]));
      const isAncestor = (a: string, of: string): boolean => {
        for (let p = byId.get(of)!.parent; p !== null; p = byId.get(p)!.parent) if (p === a) return true;
        return false;
      };
      for (const p of items) for (const q of items) {
        if (p.id >= q.id || isAncestor(p.id, q.id) || isAncestor(q.id, p.id)) continue;
        if (overlap(r.get(p.id)!, r.get(q.id)!)) {
          throw new Error(`${p.id} and ${q.id} overlap: ${JSON.stringify([r.get(p.id), r.get(q.id)])}`);
        }
      }
    }));
  });

  it("places every visible item, at finite coordinates, with nothing left of or above the origin", () => {
    fc.assert(fc.property(forest, (all) => {
      const items = visibleOf(all);
      const r = rects(items);
      expect(r.size).toBe(items.length);
      for (const rect of r.values()) {
        expect(Number.isFinite(rect.x1 + rect.y1 + rect.x2 + rect.y2)).toBe(true);
        expect(rect.x1).toBeGreaterThanOrEqual(0);
        expect(rect.y1).toBeGreaterThanOrEqual(0);
      }
    }));
  });

  it("gives the same positions whatever order the items are listed in", () => {
    fc.assert(fc.property(forest, fc.integer(), (all, seed) => {
      const items = visibleOf(all);
      const shuffled = [...items].sort((p, q) => ((p.id.length * 31 + seed) ^ p.id.charCodeAt(1)) - ((q.id.length * 31 + seed) ^ q.id.charCodeAt(1)));
      const a = packTree(items), b = packTree(shuffled.reverse());
      expect(new Map([...b].sort())).toEqual(new Map([...a].sort()));
    }));
  });

  it("keeps siblings in label order along the reading direction", () => {
    fc.assert(fc.property(forest, (all) => {
      const items = visibleOf(all);
      const r = rects(items);
      const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
      const groups = new Map<string, PackItem[]>();
      for (const i of items) (groups.get(i.parent ?? "") ?? groups.set(i.parent ?? "", []).get(i.parent ?? "")!).push(i);
      for (const group of groups.values()) {
        const expected = [...group].sort((p, q) => collator.compare(p.label, q.label) || (p.id < q.id ? -1 : 1));
        // Rows are shelves: a later sibling is on the same row further
        // right, or on a row that starts lower.
        for (let i = 1; i < expected.length; i++) {
          const p = r.get(expected[i - 1].id)!, q = r.get(expected[i].id)!;
          const sameRow = q.y1 === p.y1;
          expect(sameRow ? q.x1 > p.x1 : q.y1 > p.y1).toBe(true);
        }
      }
    }));
  });
});

// ---------------------------------------------------------------------------
// packLayout — the whole graph, every container open
// ---------------------------------------------------------------------------

describe("packLayout", () => {
  const node = (id: string, parent: string | null, y: number): BudaNode => ({
    id, label: id, parent, sourceRowId: parent === null ? null : id, position: { x: 150, y }, annotation: false,
  });
  // The shape buildGraphFromProjection hands over: a staircase.
  const graph: Graph = {
    nodes: [node("sys", null, 100), node("b", "sys", 180), node("a", "sys", 260), node("other", null, 340)],
    edges: [{ id: "e1", a: "a", b: "b" }],
    nextId: 5,
  };

  it("moves every node and changes nothing else", () => {
    const packed = packLayout(graph);
    expect(packed.edges).toBe(graph.edges);
    expect(packed.nextId).toBe(graph.nextId);
    expect(packed.nodes.map(({ position: _p, ...rest }) => rest)).toEqual(graph.nodes.map(({ position: _p, ...rest }) => rest));
    for (const n of packed.nodes) expect(n.position).not.toEqual(graph.nodes.find((m) => m.id === n.id)!.position);
  });

  it("does not modify the graph it is given", () => {
    const snapshot = JSON.stringify(graph);
    packLayout(graph);
    expect(JSON.stringify(graph)).toBe(snapshot);
  });

  it("puts the children of a container side by side in label order, inside it", () => {
    const at = new Map(packLayout(graph).nodes.map((n) => [n.id, n.position]));
    expect(at.get("a")!.y).toBe(at.get("b")!.y);
    expect(at.get("a")!.x).toBeLessThan(at.get("b")!.x);
    // The container's own position is the centre of its rectangle.
    expect(at.get("sys")!.x).toBeCloseTo((at.get("a")!.x + at.get("b")!.x) / 2);
  });

  it("is idempotent: packing a packed graph changes no position", () => {
    const once = packLayout(graph);
    expect(packLayout(once).nodes).toEqual(once.nodes);
  });

  it("handles an empty graph", () => {
    expect(packLayout({ nodes: [], edges: [], nextId: 1 }).nodes).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Labels wider than their box
//
// A label is drawn below its box, centred, at 13 px. Module and file names
// are routinely wider than a 120 px box ("boost_program_options_descriptions").
// Cytoscape sizes a container around its children's labels as well, so a
// packing that ignores them makes neighbouring containers overlap.
// ---------------------------------------------------------------------------

describe("packTree — labels", () => {
  const LONG = "boost_program_options_descriptions"; // 34 characters

  it("estimates a label's width from its length", () => {
    expect(labelWidth("")).toBe(0);
    expect(labelWidth("abcd")).toBe(Math.ceil(4 * PACK.labelCharWidth));
    expect(labelWidth(LONG)).toBeGreaterThan(PACK.leafWidth);
  });

  it("gives a long label the room it needs: the next box starts after it", () => {
    // Four boxes, so that the first two share a row.
    const at = packTree([leaf("a", null, LONG), leaf("b", null, "w"), leaf("c", null, "x"), leaf("d", null, "y")]);
    expect(at.get("b")!.y).toBe(at.get("a")!.y);
    const labelRight = at.get("a")!.x + labelWidth(LONG) / 2;
    const nextLeft = at.get("b")!.x - PACK.leafWidth / 2;
    expect(nextLeft - labelRight).toBeCloseTo(PACK.gapX);
  });

  it("centres the box over its label, with the label starting at the cell's left edge", () => {
    const at = packTree([leaf("a", null, LONG)]);
    expect(at.get("a")!.x).toBe(labelWidth(LONG) / 2);
    expect(at.get("a")!.x - labelWidth(LONG) / 2).toBe(0);
  });

  it("does not move a box whose label fits under it", () => {
    expect(packTree([leaf("a", null, "short")]).get("a")).toEqual({ x: PACK.leafWidth / 2, y: PACK.leafHeight / 2 });
  });

  it("keeps two containers apart when a child's label is wider than the child", () => {
    // The case from xdyn: "layer 0" holds a module with a long name and
    // grew over "layer 1".
    const items = [
      open("L0"), leaf("x", "L0", "exceptions"), leaf("y", "L0", LONG),
      open("L1"), leaf("z", "L1", "mesh"),
    ];
    const at = packTree(items);
    // Right edge of everything drawn in L0: the long label, plus padding.
    const l0Right = at.get("y")!.x + labelWidth(LONG) / 2 + PACK.padding;
    const l1Left = at.get("z")!.x - PACK.leafWidth / 2 - PACK.padding;
    const sameRow = at.get("z")!.y === at.get("x")!.y;
    expect(!sameRow || l1Left >= l0Right).toBe(true);
  });

  it("no two labels on a row overlap, whatever their lengths", () => {
    fc.assert(fc.property(fc.array(fc.string({ minLength: 0, maxLength: 60 }), { minLength: 2, maxLength: 30 }), (labels) => {
      const items = labels.map((l, i) => leaf(`n${i}`, null, l));
      const at = packTree(items);
      const spans = items.map((it) => {
        const p = at.get(it.id)!;
        const half = Math.max(PACK.leafWidth, labelWidth(it.label)) / 2;
        return { y: p.y, x1: p.x - half, x2: p.x + half };
      });
      for (let i = 0; i < spans.length; i++) for (let j = i + 1; j < spans.length; j++) {
        if (spans[i].y !== spans[j].y) continue;
        expect(spans[i].x1 >= spans[j].x2 || spans[j].x1 >= spans[i].x2).toBe(true);
      }
    }));
  });
});
