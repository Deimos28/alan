import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import { computeRollup, buildNodeContext, buildEdgeContext, buildEdgeSchema } from "./aggregate";
import { evaluateRuleSet, evaluateEdgeRuleSet } from "./ruleEval";
import type { Graph, BudaNode } from "./graph";
import type { RawRow } from "./projection";
import type { Schema } from "./expr/types";
import type { StyleRule } from "./styling";
import { RAW_ROW_ID_COL } from "./projection";

// ---------------------------------------------------------------------------
// Test-graph builders
// ---------------------------------------------------------------------------

function mkRow(id: string, fields: Record<string, string> = {}): RawRow {
  return { [RAW_ROW_ID_COL]: id, ...fields } as RawRow;
}

function mkLeaf(id: string, srcId: string, parent: string | null = null): BudaNode {
  return { id, label: id, parent, sourceRowId: srcId, position: { x: 0, y: 0 }, annotation: false };
}

function mkGroup(id: string, parent: string | null = null): BudaNode {
  return { id, label: id, parent, sourceRowId: null, position: { x: 0, y: 0 }, annotation: false };
}

function mkGraph(nodes: BudaNode[]): Graph {
  return { nodes, edges: [], nextId: nodes.length + 1 };
}

const SEP = ";";

// ---------------------------------------------------------------------------
// computeRollup — flat two-leaf tree (leaf1 and leaf2 share a root)
//
//   root
//   ├── leaf1  (calls=10, name="alice")
//   └── leaf2  (calls=30, name="bob")
// ---------------------------------------------------------------------------

describe("computeRollup — two-leaf tree", () => {
  const schema: Schema = { calls: "number", name: "string" };
  const nodes = [
    mkGroup("root"),
    mkLeaf("leaf1", "r1", "root"),
    mkLeaf("leaf2", "r2", "root"),
  ];
  const graph = mkGraph(nodes);
  const rows  = [
    mkRow("r1", { calls: "10", name: "alice" }),
    mkRow("r2", { calls: "30", name: "bob" }),
  ];

  const { rollup, sysVars } = computeRollup(graph, rows, schema, SEP);

  it("leaf1 SUM(calls) = own value", () => {
    expect(rollup.get("leaf1")?.get("calls")?.sum).toBe(10);
  });

  it("leaf2 SUM(calls) = own value", () => {
    expect(rollup.get("leaf2")?.get("calls")?.sum).toBe(30);
  });

  it("root SUM(calls) = 40", () => {
    expect(rollup.get("root")?.get("calls")?.sum).toBe(40);
  });

  it("root COUNT(calls) = 2", () => {
    expect(rollup.get("root")?.get("calls")?.count).toBe(2);
  });

  it("root AVG(calls) = 20", () => {
    expect(rollup.get("root")?.get("calls")?.avg).toBe(20);
  });

  it("root MIN(calls) = 10", () => {
    expect(rollup.get("root")?.get("calls")?.min).toBe(10);
  });

  it("root MAX(calls) = 30", () => {
    expect(rollup.get("root")?.get("calls")?.max).toBe(30);
  });

  it("root MEDIAN(calls) = 20 (two values)", () => {
    expect(rollup.get("root")?.get("calls")?.median).toBe(20);
  });

  it("leaf COUNT(name) = 1 each (non-null string)", () => {
    expect(rollup.get("leaf1")?.get("name")?.count).toBe(1);
    expect(rollup.get("leaf2")?.get("name")?.count).toBe(1);
  });

  it("root COUNT(name) = 2", () => {
    expect(rollup.get("root")?.get("name")?.count).toBe(2);
  });

  it("root SUM(name) = null (non-numeric column)", () => {
    expect(rollup.get("root")?.get("name")?.sum).toBeNull();
  });

  // System variables
  it("@is_leaf is true for leaf nodes", () => {
    expect(sysVars.get("leaf1")?.["@is_leaf"]).toBe(true);
    expect(sysVars.get("leaf2")?.["@is_leaf"]).toBe(true);
  });

  it("@is_leaf is false for root", () => {
    expect(sysVars.get("root")?.["@is_leaf"]).toBe(false);
  });

  it("@child_count = 2 for root, 0 for leaves", () => {
    expect(sysVars.get("root")?.["@child_count"]).toBe(2);
    expect(sysVars.get("leaf1")?.["@child_count"]).toBe(0);
  });

  it("@descendant_count = 2 for root, 0 for leaves", () => {
    expect(sysVars.get("root")?.["@descendant_count"]).toBe(2);
    expect(sysVars.get("leaf1")?.["@descendant_count"]).toBe(0);
  });

  it("@depth = 0 for root, 1 for leaves", () => {
    expect(sysVars.get("root")?.["@depth"]).toBe(0);
    expect(sysVars.get("leaf1")?.["@depth"]).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// computeRollup — three-level tree
//
//   root  (depth=0)
//   └── mid  (depth=1)
//       ├── a  (depth=2)
//       └── b  (depth=2)
// ---------------------------------------------------------------------------

describe("computeRollup — three-level tree", () => {
  const schema: Schema = { v: "number" };
  const nodes = [
    mkGroup("root"),
    mkGroup("mid", "root"),
    mkLeaf("a", "ra", "mid"),
    mkLeaf("b", "rb", "mid"),
  ];
  const graph = mkGraph(nodes);
  const rows  = [
    mkRow("ra", { v: "5" }),
    mkRow("rb", { v: "15" }),
  ];
  const { rollup, sysVars } = computeRollup(graph, rows, schema, SEP);

  it("root SUM(v) = 20", () => {
    expect(rollup.get("root")?.get("v")?.sum).toBe(20);
  });

  it("mid SUM(v) = 20", () => {
    expect(rollup.get("mid")?.get("v")?.sum).toBe(20);
  });

  it("@depth is correct at each level", () => {
    expect(sysVars.get("root")?.["@depth"]).toBe(0);
    expect(sysVars.get("mid")?.["@depth"]).toBe(1);
    expect(sysVars.get("a")?.["@depth"]).toBe(2);
  });

  it("@descendant_count = 3 for root, 2 for mid, 0 for leaves", () => {
    expect(sysVars.get("root")?.["@descendant_count"]).toBe(3);
    expect(sysVars.get("mid")?.["@descendant_count"]).toBe(2);
    expect(sysVars.get("a")?.["@descendant_count"]).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// computeRollup — leaf-node aggregate semantics
// ---------------------------------------------------------------------------

describe("computeRollup — leaf-node semantics", () => {
  const schema: Schema = { x: "number" };
  const graph = mkGraph([mkLeaf("leaf", "r1")]);
  const rows  = [mkRow("r1", { x: "7" })];
  const { rollup } = computeRollup(graph, rows, schema, SEP);
  const agg = rollup.get("leaf")?.get("x");

  it("SUM = own value", () => { expect(agg?.sum).toBe(7); });
  it("MIN = own value", () => { expect(agg?.min).toBe(7); });
  it("MAX = own value", () => { expect(agg?.max).toBe(7); });
  it("AVG = own value", () => { expect(agg?.avg).toBe(7); });
  it("MEDIAN = own value", () => { expect(agg?.median).toBe(7); });
  it("COUNT = 1", () => { expect(agg?.count).toBe(1); });
});

// ---------------------------------------------------------------------------
// Null handling
// ---------------------------------------------------------------------------

describe("computeRollup — null and missing values", () => {
  const schema: Schema = { v: "number" };

  it("SUM(all_null) → null", () => {
    const graph = mkGraph([mkLeaf("leaf", "r1")]);
    const rows  = [mkRow("r1", { v: "" })];     // empty string → null
    const { rollup } = computeRollup(graph, rows, schema, SEP);
    expect(rollup.get("leaf")?.get("v")?.sum).toBeNull();
  });

  it("COUNT(all_null) → 0", () => {
    const graph = mkGraph([mkLeaf("leaf", "r1")]);
    const rows  = [mkRow("r1", { v: "" })];
    const { rollup } = computeRollup(graph, rows, schema, SEP);
    expect(rollup.get("leaf")?.get("v")?.count).toBe(0);
  });

  it("AVG(all_null) → null", () => {
    const graph = mkGraph([mkLeaf("leaf", "r1")]);
    const rows  = [mkRow("r1", {})];
    const { rollup } = computeRollup(graph, rows, schema, SEP);
    expect(rollup.get("leaf")?.get("v")?.avg).toBeNull();
  });

  it("intermediate ignores null children's numerics", () => {
    const nodes = [mkGroup("root"), mkLeaf("a", "ra", "root"), mkLeaf("b", "rb", "root")];
    const rows  = [mkRow("ra", { v: "" }), mkRow("rb", { v: "10" })];
    const { rollup } = computeRollup(mkGraph(nodes), rows, schema, SEP);
    expect(rollup.get("root")?.get("v")?.sum).toBe(10);
    expect(rollup.get("root")?.get("v")?.count).toBe(1);
  });

  it("annotation leaf (no sourceRowId) contributes nothing", () => {
    const annotNode: BudaNode = {
      id: "ann", label: "ann", parent: null, sourceRowId: null,
      position: { x: 0, y: 0 }, annotation: true,
    };
    const { rollup } = computeRollup(mkGraph([annotNode]), [], schema, SEP);
    expect(rollup.get("ann")?.get("v")?.sum).toBeNull();
    expect(rollup.get("ann")?.get("v")?.count).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// MEDIAN correctness
// ---------------------------------------------------------------------------

describe("computeRollup — MEDIAN correctness", () => {
  const schema: Schema = { v: "number" };

  function oneLeaf(val: string): number | null {
    const g = mkGraph([mkLeaf("n", "r")]);
    const r = [mkRow("r", { v: val })];
    const { rollup } = computeRollup(g, r, schema, SEP);
    return rollup.get("n")?.get("v")?.median ?? null;
  }

  function buildTree(vals: number[]): number | null {
    const nodes: BudaNode[] = [mkGroup("root")];
    const rows: RawRow[] = [];
    for (let i = 0; i < vals.length; i++) {
      nodes.push(mkLeaf(`n${i}`, `r${i}`, "root"));
      rows.push(mkRow(`r${i}`, { v: String(vals[i]) }));
    }
    const { rollup } = computeRollup(mkGraph(nodes), rows, schema, SEP);
    return rollup.get("root")?.get("v")?.median ?? null;
  }

  it("single value", () => { expect(oneLeaf("42")).toBe(42); });

  it("two values: average of middle two", () => {
    expect(buildTree([3, 7])).toBe(5);
  });

  it("three values: middle element", () => {
    expect(buildTree([1, 5, 9])).toBe(5);
    expect(buildTree([9, 1, 5])).toBe(5); // order-independent
  });

  it("four values: average of two middle elements", () => {
    expect(buildTree([1, 2, 3, 4])).toBe(2.5);
  });

  it("five values: exact middle", () => {
    expect(buildTree([10, 20, 30, 40, 50])).toBe(30);
  });

  it("is deterministic regardless of insertion order", () => {
    const vals = [7, 2, 9, 1, 5];
    const r1   = buildTree(vals);
    const r2   = buildTree([...vals].reverse());
    expect(r1).toBe(r2);
    expect(r1).toBe(5);
  });

  it("null values do not affect median of non-null values", () => {
    // Two leaves: one with v=10, one with v=30; another with empty v
    const nodes: BudaNode[] = [
      mkGroup("root"),
      mkLeaf("a", "ra", "root"),
      mkLeaf("b", "rb", "root"),
      mkLeaf("c", "rc", "root"),
    ];
    const rows = [
      mkRow("ra", { v: "10" }),
      mkRow("rb", { v: "" }),   // null
      mkRow("rc", { v: "30" }),
    ];
    const { rollup } = computeRollup(mkGraph(nodes), rows, schema, SEP);
    expect(rollup.get("root")?.get("v")?.median).toBe(20); // [10, 30] → 20
  });
});

// ---------------------------------------------------------------------------
// buildNodeContext — produces a flat EvaluationContext
// ---------------------------------------------------------------------------

describe("buildNodeContext", () => {
  const schema: Schema = { calls: "number", owner: "string" };
  const nodes = [
    mkGroup("root"),
    mkLeaf("leaf", "r1", "root"),
  ];
  const graph = mkGraph(nodes);
  const rows  = [mkRow("r1", { calls: "42", owner: "platform" })];
  const { rollup, sysVars } = computeRollup(graph, rows, schema, SEP);

  it("leaf: own column values", () => {
    const ctx = buildNodeContext(
      graph.nodes.find(n => n.id === "leaf")!,
      rows, schema, SEP, rollup, sysVars,
    );
    expect(ctx["calls"]).toBe(42);
    expect(ctx["owner"]).toBe("platform");
  });

  it("leaf: system variables", () => {
    const ctx = buildNodeContext(
      graph.nodes.find(n => n.id === "leaf")!,
      rows, schema, SEP, rollup, sysVars,
    );
    expect(ctx["@is_leaf"]).toBe(true);
    expect(ctx["@depth"]).toBe(1);
    expect(ctx["@child_count"]).toBe(0);
    expect(ctx["@descendant_count"]).toBe(0);
  });

  it("leaf: aggregate keys present", () => {
    const ctx = buildNodeContext(
      graph.nodes.find(n => n.id === "leaf")!,
      rows, schema, SEP, rollup, sysVars,
    );
    expect(ctx["SUM(calls)"]).toBe(42);
    expect(ctx["COUNT(calls)"]).toBe(1);
    expect(ctx["AVG(calls)"]).toBe(42);
  });

  it("root: column values are null (intermediate)", () => {
    const ctx = buildNodeContext(
      graph.nodes.find(n => n.id === "root")!,
      rows, schema, SEP, rollup, sysVars,
    );
    expect(ctx["calls"]).toBeNull();
    expect(ctx["owner"]).toBeNull();
  });

  it("root: aggregate keys reflect subtree sums", () => {
    const ctx = buildNodeContext(
      graph.nodes.find(n => n.id === "root")!,
      rows, schema, SEP, rollup, sysVars,
    );
    expect(ctx["SUM(calls)"]).toBe(42);
    expect(ctx["COUNT(calls)"]).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// buildEdgeContext — dual-endpoint a./b. context for edge predicates
// ---------------------------------------------------------------------------

describe("buildEdgeContext", () => {
  // Two leaves under a common root so both have aggregates and system vars.
  //   root
  //   ├── leafA (ra)  owner=platform, calls=10
  //   └── leafB (rb)  owner=product,  calls=30
  const schema: Schema = { owner: "string", calls: "number" };
  const nodes = [
    mkGroup("root"),
    mkLeaf("leafA", "ra", "root"),
    mkLeaf("leafB", "rb", "root"),
  ];
  const rows = [
    mkRow("ra", { owner: "platform", calls: "10" }),
    mkRow("rb", { owner: "product",  calls: "30" }),
  ];
  const graph = mkGraph(nodes);
  const { rollup, sysVars } = computeRollup(graph, rows, schema, SEP);
  const nodeA = graph.nodes.find(n => n.id === "leafA")!;
  const nodeB = graph.nodes.find(n => n.id === "leafB")!;

  it("emits a. and b. prefixed column values", () => {
    const ctx = buildEdgeContext(nodeA, nodeB, rows, schema, SEP, rollup, sysVars);
    expect(ctx["a.owner"]).toBe("platform");
    expect(ctx["b.owner"]).toBe("product");
    expect(ctx["a.calls"]).toBe(10);
    expect(ctx["b.calls"]).toBe(30);
  });

  it("emits a. and b. prefixed system variables", () => {
    const ctx = buildEdgeContext(nodeA, nodeB, rows, schema, SEP, rollup, sysVars);
    expect(ctx["a.@is_leaf"]).toBe(true);
    expect(ctx["b.@is_leaf"]).toBe(true);
    expect(ctx["a.@depth"]).toBe(1);
    expect(ctx["b.@depth"]).toBe(1);
  });

  it("emits a. and b. prefixed aggregate keys", () => {
    const ctx = buildEdgeContext(nodeA, nodeB, rows, schema, SEP, rollup, sysVars);
    // Each leaf is its own subtree — SUM equals own value.
    expect(ctx["a.SUM(calls)"]).toBe(10);
    expect(ctx["b.SUM(calls)"]).toBe(30);
    expect(ctx["a.COUNT(calls)"]).toBe(1);
    expect(ctx["b.COUNT(calls)"]).toBe(1);
  });

  it("swapping endpoints produces the mirrored context", () => {
    const ctxAB = buildEdgeContext(nodeA, nodeB, rows, schema, SEP, rollup, sysVars);
    const ctxBA = buildEdgeContext(nodeB, nodeA, rows, schema, SEP, rollup, sysVars);
    expect(ctxBA["a.owner"]).toBe(ctxAB["b.owner"]);
    expect(ctxBA["b.owner"]).toBe(ctxAB["a.owner"]);
    expect(ctxBA["a.calls"]).toBe(ctxAB["b.calls"]);
    expect(ctxBA["b.calls"]).toBe(ctxAB["a.calls"]);
  });

  it("does NOT emit unprefixed keys (only a./b. are valid in edge predicates)", () => {
    const ctx = buildEdgeContext(nodeA, nodeB, rows, schema, SEP, rollup, sysVars);
    expect(ctx["owner"]).toBeUndefined();
    expect(ctx["@is_leaf"]).toBeUndefined();
    expect(ctx["SUM(calls)"]).toBeUndefined();
  });

  it("intermediate endpoints emit null column values but valid sys vars and aggregates", () => {
    const nodeRoot = graph.nodes.find(n => n.id === "root")!;
    const ctx = buildEdgeContext(nodeRoot, nodeA, rows, schema, SEP, rollup, sysVars);
    // Intermediate node: column values are null (no row of its own)
    expect(ctx["a.owner"]).toBeNull();
    expect(ctx["a.calls"]).toBeNull();
    // But system vars and aggregates over the subtree are fine
    expect(ctx["a.@is_leaf"]).toBe(false);
    expect(ctx["a.@child_count"]).toBe(2);
    expect(ctx["a.SUM(calls)"]).toBe(40); // 10 + 30
  });
});

// ---------------------------------------------------------------------------
// buildEdgeSchema — schema transformation for edge-rule typecheck (Phase 5)
// ---------------------------------------------------------------------------

describe("buildEdgeSchema", () => {
  it("prefixes every entry with a. and b. while keeping the bare form", () => {
    const nodeSchema = {
      owner:       "string" as const,
      calls:       "number" as const,
      "@depth":    "number" as const,
    };
    const edgeSchema = buildEdgeSchema(nodeSchema);
    // Bare keys remain (needed for aggregate-call arg lookup where the arg
    // is always a bare column name — see eval.ts lines 562-565).
    expect(edgeSchema.owner).toBe("string");
    expect(edgeSchema.calls).toBe("number");
    expect(edgeSchema["@depth"]).toBe("number");
    // Prefixed variants are present with matching types.
    expect(edgeSchema["a.owner"]).toBe("string");
    expect(edgeSchema["b.owner"]).toBe("string");
    expect(edgeSchema["a.calls"]).toBe("number");
    expect(edgeSchema["b.calls"]).toBe("number");
    expect(edgeSchema["a.@depth"]).toBe("number");
  });

  it("returns an empty object for an empty schema", () => {
    expect(buildEdgeSchema({})).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// Projection-column values come from the tree hierarchy (not the row)
//
// This makes `a.level_1 = 'X'` resolve correctly on manually-created nodes
// — without this path every projection-column value would be null for
// non-row-backed nodes and rules would silently not fire.
// ---------------------------------------------------------------------------

describe("buildNodeContext — projection columns from tree hierarchy", () => {
  const schema: Schema = { level_1: "string", level_2: "string", owner: "string" };

  it("manual node at depth 1 resolves its own label as the level_1 value", () => {
    // Root → [n1], and a sibling [n2]. Both manually created: no rows.
    const n1 = { id: "n1", label: "Node n1", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: true };
    const n2 = { id: "n2", label: "Node n2", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: true };
    const graph = mkGraph([n1, n2]);
    const { rollup, sysVars } = computeRollup(graph, [], schema, SEP);
    const nodeById = new Map(graph.nodes.map(n => [n.id, n]));
    const ctx = buildNodeContext(n1, [], schema, SEP, rollup, sysVars, ["level_1"], nodeById);
    expect(ctx["level_1"]).toBe("Node n1");
    // level_2 isn't in the projection → still null (no row to fall back to).
    expect(ctx["level_2"]).toBeNull();
    // Non-projection column also stays null for a manual node.
    expect(ctx["owner"]).toBeNull();
  });

  it("manual leaf at depth 2 inherits its depth-1 ancestor's label for level_1", () => {
    // Root → Node n1 → Node n2 (both manual; projection = level_1 > level_2).
    const n1 = { id: "n1", label: "Node n1", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: true };
    const n2 = { id: "n2", label: "Node n2", parent: "n1", sourceRowId: null, position: { x: 0, y: 0 }, annotation: true };
    const graph = mkGraph([n1, n2]);
    const { rollup, sysVars } = computeRollup(graph, [], schema, SEP);
    const nodeById = new Map(graph.nodes.map(n => [n.id, n]));
    const ctx = buildNodeContext(n2, [], schema, SEP, rollup, sysVars, ["level_1", "level_2"], nodeById);
    expect(ctx["level_1"]).toBe("Node n1"); // depth-1 ancestor
    expect(ctx["level_2"]).toBe("Node n2"); // self at depth 2
  });

  it("without a projection argument, falls back to row-only lookup (backward compat)", () => {
    const n1 = { id: "n1", label: "Node n1", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: true };
    const graph = mkGraph([n1]);
    const { rollup, sysVars } = computeRollup(graph, [], schema, SEP);
    const ctx = buildNodeContext(n1, [], schema, SEP, rollup, sysVars);
    expect(ctx["level_1"]).toBeNull(); // no row, no projection, no value
  });

  it("row-backed leaves get the same level_1 answer either way", () => {
    // projection-built graph: Node n1 (intermediate) → Node n2 (leaf, row r1 with level_1='Node n1').
    const n1 = { id: "n1", label: "Node n1", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: false };
    const n2 = mkLeaf("n2", "r1", "n1");
    n2.label = "Node n2";
    const graph = mkGraph([n1, n2]);
    const rows = [mkRow("r1", { level_1: "Node n1", level_2: "Node n2" })];
    const { rollup, sysVars } = computeRollup(graph, rows, schema, SEP);
    const nodeById = new Map(graph.nodes.map(n => [n.id, n]));

    const withProj = buildNodeContext(n2, rows, schema, SEP, rollup, sysVars, ["level_1", "level_2"], nodeById);
    const withoutProj = buildNodeContext(n2, rows, schema, SEP, rollup, sysVars);

    expect(withProj["level_1"]).toBe("Node n1");
    expect(withoutProj["level_1"]).toBe("Node n1");
    expect(withProj["level_2"]).toBe("Node n2");
    expect(withoutProj["level_2"]).toBe("Node n2");
  });

  it("edge context picks up both endpoints' projection-derived level_1", () => {
    const n1 = { id: "n1", label: "Node n1", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: true };
    const n2 = { id: "n2", label: "Node n2", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: true };
    const graph = mkGraph([n1, n2]);
    const { rollup, sysVars } = computeRollup(graph, [], schema, SEP);
    const nodeById = new Map(graph.nodes.map(n => [n.id, n]));
    const ctx = buildEdgeContext(n1, n2, [], schema, SEP, rollup, sysVars, ["level_1"], nodeById);
    expect(ctx["a.level_1"]).toBe("Node n1");
    expect(ctx["b.level_1"]).toBe("Node n2");
  });

  it("manual-graph edge rule `a.level_1 = 'Node n1'` fires on the expected orientation", () => {
    const n1 = { id: "n1", label: "Node n1", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: true };
    const n2 = { id: "n2", label: "Node n2", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: true };
    const graph = mkGraph([n1, n2]);
    const { rollup, sysVars } = computeRollup(graph, [], schema, SEP);
    const nodeById = new Map(graph.nodes.map(n => [n.id, n]));
    const ctxAB = buildEdgeContext(n1, n2, [], schema, SEP, rollup, sysVars, ["level_1"], nodeById);
    const ctxBA = buildEdgeContext(n2, n1, [], schema, SEP, rollup, sysVars, ["level_1"], nodeById);
    const rule: StyleRule = { id: "r1", predicate: "a.level_1 = 'Node n1'", property: "edgeColour", value: "red" };
    // Evaluate through the edge rule engine (symmetric f(a,b) OR f(b,a)).
    const res = evaluateEdgeRuleSet([rule], "edgeColour", ctxAB, ctxBA);
    expect(res.value).toBe("red");
  });
});

// ---------------------------------------------------------------------------
// Integration: evaluateRuleSet with aggregate context
// ---------------------------------------------------------------------------

describe("evaluateRuleSet with aggregate context", () => {
  const schema: Schema = { v: "number" };
  const nodes = [mkGroup("root"), mkLeaf("a", "ra", "root"), mkLeaf("b", "rb", "root")];
  const rows  = [mkRow("ra", { v: "10" }), mkRow("rb", { v: "30" })];
  const graph = mkGraph(nodes);
  const { rollup, sysVars } = computeRollup(graph, rows, schema, SEP);

  const rootCtx = buildNodeContext(nodes[0], rows, schema, SEP, rollup, sysVars);

  it("rule fires when SUM(v) > threshold", () => {
    const rule: StyleRule = { id: "r", predicate: "SUM(v) > 35", property: "nodeColour", value: "red" };
    const { value } = evaluateRuleSet([rule], "nodeColour", rootCtx);
    expect(value).toBe("red");
  });

  it("rule does not fire when SUM(v) <= threshold", () => {
    const rule: StyleRule = { id: "r", predicate: "SUM(v) > 100", property: "nodeColour", value: "red" };
    const { value } = evaluateRuleSet([rule], "nodeColour", rootCtx);
    expect(value).toBeNull();
  });

  it("rule fires on COUNT(v) comparison", () => {
    const rule: StyleRule = { id: "r", predicate: "COUNT(v) = 2", property: "nodeColour", value: "blue" };
    const { value } = evaluateRuleSet([rule], "nodeColour", rootCtx);
    expect(value).toBe("blue");
  });

  it("rule fires on @is_leaf system variable", () => {
    const leafCtx = buildNodeContext(nodes[1], rows, schema, SEP, rollup, sysVars);
    const rule: StyleRule = { id: "r", predicate: "@is_leaf", property: "nodeColour", value: "green" };
    const { value } = evaluateRuleSet([rule], "nodeColour", leafCtx);
    expect(value).toBe("green");
  });

  it("@is_leaf is false for root, so rule does not fire", () => {
    const rule: StyleRule = { id: "r", predicate: "@is_leaf", property: "nodeColour", value: "green" };
    const { value } = evaluateRuleSet([rule], "nodeColour", rootCtx);
    expect(value).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Cross-view invariance: rollup result is view-invariant
// ---------------------------------------------------------------------------

describe("aggregate cross-view invariance", () => {
  it("same graph + data produces identical rollup regardless of call order", () => {
    const schema: Schema = { n: "number" };
    const nodes = [mkGroup("root"), mkLeaf("leaf", "r", "root")];
    const rows  = [mkRow("r", { n: "99" })];
    const graph = mkGraph(nodes);

    const { rollup: r1 } = computeRollup(graph, rows, schema, SEP);
    const { rollup: r2 } = computeRollup(graph, rows, schema, SEP);

    expect(r1.get("root")?.get("n")?.sum).toBe(r2.get("root")?.get("n")?.sum);
    expect(r1.get("leaf")?.get("n")?.median).toBe(r2.get("leaf")?.get("n")?.median);
  });
});

// ---------------------------------------------------------------------------
// Property-based tests
// ---------------------------------------------------------------------------

describe("computeRollup — property-based", () => {
  it("SUM of root ≥ SUM of any child (non-negative values)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.float({ min: 0, max: 1000, noNaN: true }), { minLength: 1, maxLength: 20 }),
        (vals) => {
          const nodes: BudaNode[] = [mkGroup("root")];
          const rows: RawRow[]   = [];
          for (let i = 0; i < vals.length; i++) {
            nodes.push(mkLeaf(`n${i}`, `r${i}`, "root"));
            rows.push(mkRow(`r${i}`, { v: String(vals[i]) }));
          }
          const schema: Schema = { v: "number" };
          const { rollup } = computeRollup(mkGraph(nodes), rows, schema, SEP);
          const rootSum = rollup.get("root")?.get("v")?.sum ?? 0;
          for (let i = 0; i < vals.length; i++) {
            const leafSum = rollup.get(`n${i}`)?.get("v")?.sum ?? 0;
            expect(rootSum).toBeGreaterThanOrEqual(leafSum - 1e-9); // float tolerance
          }
        },
      ),
    );
  });

  it("root COUNT = sum of leaf COUNTs", () => {
    fc.assert(
      fc.property(
        fc.array(fc.oneof(fc.float({ noNaN: true }), fc.constant(null)), { minLength: 1, maxLength: 15 }),
        (vals) => {
          const nodes: BudaNode[] = [mkGroup("root")];
          const rows: RawRow[]   = [];
          for (let i = 0; i < vals.length; i++) {
            nodes.push(mkLeaf(`n${i}`, `r${i}`, "root"));
            rows.push(mkRow(`r${i}`, vals[i] !== null ? { v: String(vals[i]) } : {}));
          }
          const schema: Schema = { v: "number" };
          const { rollup } = computeRollup(mkGraph(nodes), rows, schema, SEP);
          const rootCount  = rollup.get("root")?.get("v")?.count ?? 0;
          const leafCounts = vals.map((_, i) => rollup.get(`n${i}`)?.get("v")?.count ?? 0);
          expect(rootCount).toBe(leafCounts.reduce((a, b) => a + b, 0));
        },
      ),
    );
  });

  it("root MIN ≤ all leaf values (when non-null)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.float({ min: -1000, max: 1000, noNaN: true }), { minLength: 1, maxLength: 15 }),
        (vals) => {
          const nodes: BudaNode[] = [mkGroup("root")];
          const rows: RawRow[]   = [];
          for (let i = 0; i < vals.length; i++) {
            nodes.push(mkLeaf(`n${i}`, `r${i}`, "root"));
            rows.push(mkRow(`r${i}`, { v: String(vals[i]) }));
          }
          const schema: Schema = { v: "number" };
          const { rollup } = computeRollup(mkGraph(nodes), rows, schema, SEP);
          const rootMin = rollup.get("root")?.get("v")?.min;
          if (rootMin !== null && rootMin !== undefined) {
            expect(rootMin).toBeLessThanOrEqual(Math.min(...vals) + 1e-9);
          }
        },
      ),
    );
  });

  it("MEDIAN is deterministic: same data always produces same value", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 100 }), { minLength: 1, maxLength: 20 }),
        (vals) => {
          const nodes: BudaNode[] = [mkGroup("root")];
          const rows: RawRow[]   = [];
          for (let i = 0; i < vals.length; i++) {
            nodes.push(mkLeaf(`n${i}`, `r${i}`, "root"));
            rows.push(mkRow(`r${i}`, { v: String(vals[i]) }));
          }
          const schema: Schema = { v: "number" };
          const { rollup: r1 } = computeRollup(mkGraph(nodes), rows, schema, SEP);
          const { rollup: r2 } = computeRollup(mkGraph(nodes), rows, schema, SEP);
          expect(r1.get("root")?.get("v")?.median).toBe(r2.get("root")?.get("v")?.median);
        },
      ),
    );
  });

  it("MEDIAN reference: matches sorted-array midpoint formula", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -100, max: 100 }), { minLength: 1, maxLength: 20 }),
        (vals) => {
          const nodes: BudaNode[] = [mkGroup("root")];
          const rows: RawRow[]   = [];
          for (let i = 0; i < vals.length; i++) {
            nodes.push(mkLeaf(`n${i}`, `r${i}`, "root"));
            rows.push(mkRow(`r${i}`, { v: String(vals[i]) }));
          }
          const schema: Schema = { v: "number" };
          const { rollup } = computeRollup(mkGraph(nodes), rows, schema, SEP);
          const computed = rollup.get("root")?.get("v")?.median;

          // Reference implementation
          const sorted = [...vals].sort((a, b) => a - b);
          const mid    = Math.floor(sorted.length / 2);
          const ref    = sorted.length % 2 === 1
            ? sorted[mid]
            : (sorted[mid - 1] + sorted[mid]) / 2;

          expect(computed).toBeCloseTo(ref, 10);
        },
      ),
    );
  });
});
