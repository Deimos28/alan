import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import {
  buildGraphFromProjection,
  buildStableNodeKeyMap,
  graphToRawData,
  withRowIds,
} from "./projection";
import { addNode, addEdge, emptyGraph } from "./graph";
import type { InMemoryDataSource } from "./projection";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function rawData(
  rows: Record<string, string>[],
  cols: string[] = ["l1", "l2"],
): InMemoryDataSource {
  return { kind: "inmemory", rows: withRowIds(rows), allColumns: cols, connectedCol: "connected", separator: ";" };
}

// ---------------------------------------------------------------------------
// buildGraphFromProjection — basic cases
// ---------------------------------------------------------------------------

describe("buildGraphFromProjection", () => {
  it("produces no nodes from empty rows", () => {
    const g = buildGraphFromProjection(rawData([]), ["l1"]);
    expect(g.nodes).toHaveLength(0);
  });

  it("creates a root node from a single non-empty level", () => {
    const g = buildGraphFromProjection(rawData([{ l1: "A", connected: "" }]), ["l1"]);
    expect(g.nodes).toHaveLength(1);
    expect(g.nodes[0].label).toBe("A");
    expect(g.nodes[0].parent).toBeNull();
  });

  it("creates parent + child from two levels", () => {
    const g = buildGraphFromProjection(
      rawData([{ l1: "A", l2: "Aa", connected: "" }]),
      ["l1", "l2"],
    );
    expect(g.nodes).toHaveLength(2);
    const parent = g.nodes.find((n) => n.label === "A")!;
    const child = g.nodes.find((n) => n.label === "Aa")!;
    expect(child.parent).toBe(parent.id);
  });

  it("deduplicates shared ancestors across rows", () => {
    const g = buildGraphFromProjection(
      rawData([
        { l1: "A", l2: "Aa", connected: "" },
        { l1: "A", l2: "Ab", connected: "" },
      ]),
      ["l1", "l2"],
    );
    const roots = g.nodes.filter((n) => n.parent === null);
    expect(roots).toHaveLength(1);
    expect(g.nodes).toHaveLength(3); // A, Aa, Ab
  });

  it("keeps duplicate leaf siblings distinct when labels match", () => {
    const g = buildGraphFromProjection(
      rawData([
        { l1: "A", l2: "Aa", connected: "" },
        { l1: "A", l2: "Aa", connected: "" },
      ]),
      ["l1", "l2"],
    );
    const roots = g.nodes.filter((n) => n.parent === null);
    const leaves = g.nodes.filter((n) => n.label === "Aa");
    expect(roots).toHaveLength(1);
    expect(leaves).toHaveLength(2);
    expect(new Set(leaves.map((leaf) => leaf.sourceRowId)).size).toBe(2);
  });

  it("applies the empty-cell rule: skips empty levels", () => {
    // l1 is empty — the node should be a root under the non-empty l2 value
    const g = buildGraphFromProjection(
      rawData([{ l1: "", l2: "B", connected: "" }]),
      ["l1", "l2"],
    );
    expect(g.nodes).toHaveLength(1);
    expect(g.nodes[0].label).toBe("B");
    expect(g.nodes[0].parent).toBeNull();
  });

  it("skips rows that are entirely empty", () => {
    const g = buildGraphFromProjection(
      rawData([{ l1: "", l2: "", connected: "" }]),
      ["l1", "l2"],
    );
    expect(g.nodes).toHaveLength(0);
  });

  it("creates an edge between connected leaf nodes", () => {
    const rows = [
      { l1: "A", connected: "B" },
      { l1: "B", connected: "" },
    ];
    const g = buildGraphFromProjection(rawData(rows, ["l1"]), ["l1"]);
    expect(g.edges).toHaveLength(1);
    const a = g.nodes.find((n) => n.label === "A")!;
    const b = g.nodes.find((n) => n.label === "B")!;
    expect(g.edges[0].source).toBe(a.id);
    expect(g.edges[0].target).toBe(b.id);
  });

  it("silently drops edges to unknown targets", () => {
    const rows = [{ l1: "A", connected: "ghost" }];
    const g = buildGraphFromProjection(rawData(rows, ["l1"]), ["l1"]);
    expect(g.edges).toHaveLength(0);
  });

  it("excludes columns not in the projection", () => {
    // l2 is excluded from projection — only l1 should form the hierarchy
    const g = buildGraphFromProjection(
      rawData([{ l1: "A", l2: "Aa", connected: "" }]),
      ["l1"], // l2 excluded
    );
    expect(g.nodes).toHaveLength(1);
    expect(g.nodes[0].label).toBe("A");
  });

  it("respects projection column order", () => {
    // Swap l1/l2: l2 should become the parent
    const g = buildGraphFromProjection(
      rawData([{ l1: "Child", l2: "Parent", connected: "" }]),
      ["l2", "l1"],
    );
    const parent = g.nodes.find((n) => n.label === "Parent")!;
    const child = g.nodes.find((n) => n.label === "Child")!;
    expect(child.parent).toBe(parent.id);
  });

  it("preserves positions from an existing graph for stable nodes", () => {
    const existing = buildGraphFromProjection(
      rawData([{ l1: "A", l2: "Aa", connected: "" }]),
      ["l1", "l2"],
    );
    // Manually move a node
    const aNode = existing.nodes.find((n) => n.label === "A")!;
    aNode.position = { x: 999, y: 888 };

    const rebuilt = buildGraphFromProjection(
      rawData([{ l1: "A", l2: "Aa", connected: "" }]),
      ["l1", "l2"],
      existing,
    );
    const aRebuilt = rebuilt.nodes.find((n) => n.label === "A")!;
    expect(aRebuilt.position).toEqual({ x: 999, y: 888 });
  });

  it("preserves positions when labels change but row identity stays the same", () => {
    const rd = rawData([{ l1: "Original", connected: "" }], ["l1"]);
    const existing = buildGraphFromProjection(rd, ["l1"]);
    const existingNode = existing.nodes[0];
    existingNode.label = "Renamed";
    existingNode.position = { x: 321, y: 654 };

    const rebuilt = buildGraphFromProjection(rd, ["l1"], existing);
    expect(rebuilt.nodes[0].position).toEqual({ x: 321, y: 654 });
    expect(rebuilt.nodes[0].label).toBe("Original");
  });

  it("uses descendant row ids as the stable key for parent nodes", () => {
    const g = buildGraphFromProjection(
      rawData([
        { l1: "A", l2: "Aa", connected: "" },
        { l1: "A", l2: "Ab", connected: "" },
      ]),
      ["l1", "l2"],
    );
    const parent = g.nodes.find((node) => node.label === "A")!;
    const childRowIds = g.nodes
      .filter((node) => node.parent === parent.id)
      .map((node) => node.sourceRowId!)
      .sort();
    expect(buildStableNodeKeyMap(g.nodes).get(parent.id)).toBe(`rows:${childRowIds.join(",")}:depth:1`);
  });
});

// ---------------------------------------------------------------------------
// buildGraphFromProjection — property-based tests
// ---------------------------------------------------------------------------

describe("buildGraphFromProjection (properties)", () => {
  const colNames = ["c1", "c2", "c3"];

  const rowArb = fc.record({
    c1: fc.oneof(fc.constant(""), fc.constantFrom("A", "B")),
    c2: fc.oneof(fc.constant(""), fc.constantFrom("X", "Y")),
    c3: fc.constant(""),
    connected: fc.constant(""),
  });

  it("never produces duplicate node ids", () => {
    fc.assert(
      fc.property(fc.array(rowArb, { minLength: 1, maxLength: 20 }), (rows) => {
        const g = buildGraphFromProjection(rawData(rows, colNames), colNames);
        const ids = g.nodes.map((n) => n.id);
        expect(new Set(ids).size).toBe(ids.length);
      }),
    );
  });

  it("every node's parent exists in the graph", () => {
    fc.assert(
      fc.property(fc.array(rowArb, { minLength: 1, maxLength: 20 }), (rows) => {
        const g = buildGraphFromProjection(rawData(rows, colNames), colNames);
        const idSet = new Set(g.nodes.map((n) => n.id));
        for (const node of g.nodes) {
          if (node.parent !== null) {
            expect(idSet.has(node.parent)).toBe(true);
          }
        }
      }),
    );
  });

  it("every edge references existing nodes", () => {
    fc.assert(
      fc.property(fc.array(rowArb, { minLength: 1, maxLength: 20 }), (rows) => {
        const g = buildGraphFromProjection(rawData(rows, colNames), colNames);
        const idSet = new Set(g.nodes.map((n) => n.id));
        for (const edge of g.edges) {
          expect(idSet.has(edge.source)).toBe(true);
          expect(idSet.has(edge.target)).toBe(true);
        }
      }),
    );
  });

  it("stable node keys are unique even when duplicate labels exist", () => {
    fc.assert(
      fc.property(fc.array(rowArb, { minLength: 1, maxLength: 20 }), (rows) => {
        const g = buildGraphFromProjection(rawData(rows, colNames), colNames);
        const keys = [...buildStableNodeKeyMap(g.nodes).values()];
        expect(new Set(keys).size).toBe(keys.length);
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// graphToRawData
// ---------------------------------------------------------------------------

describe("graphToRawData", () => {
  it("returns empty rawData for an empty graph", () => {
    const rd = graphToRawData(emptyGraph());
    expect(rd.rows).toHaveLength(0);
    expect(rd.allColumns).toHaveLength(0);
  });

  it("produces one row per leaf node", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    const { graph: g2 } = addNode(g1, { x: 0, y: 0 }, a, "Aa");
    const { graph: g3 } = addNode(g2, { x: 0, y: 0 }, a, "Ab");
    const rd = graphToRawData(g3);
    expect(rd.rows).toHaveLength(2);
  });

  it("assigns stable row ids when deriving raw data from a manual graph", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    const { graph: g2, nodeId: aa } = addNode(g1, { x: 0, y: 0 }, a, "Aa");
    const rd = graphToRawData(g2);
    expect(rd.rows[0].__rowId).toBe(aa);
  });

  it("round-trips through buildGraphFromProjection", () => {
    const { graph: g1, nodeId: a } = addNode(emptyGraph(), { x: 0, y: 0 }, null, "A");
    const { graph: g2, nodeId: b } = addNode(g1, { x: 0, y: 0 }, null, "B");
    const { graph: g3 } = addNode(g2, { x: 0, y: 0 }, a, "Aa");
    const { graph: g4, edgeId } = addEdge(g3, b, a);
    void edgeId;

    const rd = graphToRawData(g4);
    const rebuilt = buildGraphFromProjection(rd, rd.allColumns);

    // Same set of labels
    const origLabels = new Set(g4.nodes.map((n) => n.label));
    const newLabels = new Set(rebuilt.nodes.map((n) => n.label));
    expect(newLabels).toEqual(origLabels);

    // Same number of edges
    expect(rebuilt.edges).toHaveLength(g4.edges.length);
    expect(rebuilt.nodes.filter((node) => node.sourceRowId !== null)).not.toHaveLength(0);
  });
});
