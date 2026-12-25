// ---------------------------------------------------------------------------
// Pipeline tests — Phase 3.
//
// Tests the pure-function core of the style pipeline in isolation:
//   - runtimeRenderState is populated correctly
//   - colour, size, visibility rules produce expected cached values
//   - ruleHiddenIds contains the right node IDs
//   - manualOverrides take precedence over rule results
// ---------------------------------------------------------------------------

import { describe, it, expect, beforeEach } from "vitest";
import * as fc from "fast-check";
import { runStylePipeline, createStylePipelineMemo, type StylePipelineInputs } from "./pipeline";
import { runtimeRenderState, PALETTE, SIZE_PX } from "./styling";
import { emptyViewRuleSets } from "./styling";
import type { ViewRuleSets, ManualOverrides } from "./styling";
import type { Graph, BudaNode } from "./graph";
import type { RawRow } from "./projection";
import type { Schema } from "./expr/types";
import { RAW_ROW_ID_COL } from "./projection";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mkLeaf(id: string, srcId: string, parent: string | null = null): BudaNode {
  return { id, label: id, parent, sourceRowId: srcId, position: { x: 0, y: 0 }, annotation: false };
}

function mkGroup(id: string, parent: string | null = null): BudaNode {
  return { id, label: id, parent, sourceRowId: null, position: { x: 0, y: 0 }, annotation: false };
}

function mkGraph(nodes: BudaNode[]): Graph {
  return { nodes, edges: [], nextId: nodes.length + 1 };
}

function mkRow(id: string, fields: Record<string, string> = {}): RawRow {
  return { [RAW_ROW_ID_COL]: id, ...fields } as RawRow;
}

const SEP = ";";

beforeEach(() => { runtimeRenderState.clear(); });

// ---------------------------------------------------------------------------
// runStylePipeline — basic population
// ---------------------------------------------------------------------------

describe("runStylePipeline — runtimeRenderState population", () => {
  it("clears the cache on each call", () => {
    runtimeRenderState.set("stale", { colour: "#ff0000" });
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    runStylePipeline(graph, emptyViewRuleSets(), {}, [], {}, SEP);
    expect(runtimeRenderState.has("stale")).toBe(false);
  });

  it("populates an entry for every node in the graph", () => {
    const graph = mkGraph([mkGroup("root"), mkLeaf("n1", "r1", "root")]);
    runStylePipeline(graph, emptyViewRuleSets(), {}, [], {}, SEP);
    expect(runtimeRenderState.has("root")).toBe(true);
    expect(runtimeRenderState.has("n1")).toBe(true);
  });

  it("empty rule sets produce no colour (undefined → fallback to DEFAULT)", () => {
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    runStylePipeline(graph, emptyViewRuleSets(), {}, [], {}, SEP);
    expect(runtimeRenderState.get("n1")?.colour).toBeUndefined();
  });

  it("returns empty hidden sets when no visibility rules exist", () => {
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    const { ruleHiddenNodeIds, ruleHiddenEdgeIds } = runStylePipeline(
      graph, emptyViewRuleSets(), {}, [], {}, SEP,
    );
    expect(ruleHiddenNodeIds.size).toBe(0);
    expect(ruleHiddenEdgeIds.size).toBe(0);
  });

  // --------------------------------------------------------------------
  // Projection-driven column lookup on a manually-created graph.
  //
  // Reproduces the "why isn't `a.level_1 = 'Node n1'` firing?" scenario:
  // two manual nodes, one edge, a projection of ["level_1"]. The rule
  // must fire because level_1 is derivable from the tree, not from rows.
  // --------------------------------------------------------------------

  it("edge rule `a.level_1 = 'Node n1'` fires on a manually-created two-node graph", () => {
    const n1: BudaNode = { id: "n1", label: "Node n1", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: true };
    const n2: BudaNode = { id: "n2", label: "Node n2", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: true };
    const graph: Graph = { nodes: [n1, n2], edges: [{ id: "e1", a: "n1", b: "n2" }], nextId: 3 };
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      edgeColour: [{ id: "r1", predicate: "a.level_1 = 'Node n1'", property: "edgeColour", value: "red" }],
    };
    const schema: Schema = { level_1: "string" };
    runStylePipeline(graph, ruleSets, {}, [], schema, SEP, ["level_1"]);
    expect(runtimeRenderState.get("e1")?.colour).toBe(PALETTE["red"]);
  });

  it("without projection, manual-node level_1 is null and the same rule does not fire", () => {
    // Regression guard: old behaviour preserved when projection is absent.
    const n1: BudaNode = { id: "n1", label: "Node n1", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: true };
    const n2: BudaNode = { id: "n2", label: "Node n2", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: true };
    const graph: Graph = { nodes: [n1, n2], edges: [{ id: "e1", a: "n1", b: "n2" }], nextId: 3 };
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      edgeColour: [{ id: "r1", predicate: "a.level_1 = 'Node n1'", property: "edgeColour", value: "red" }],
    };
    const schema: Schema = { level_1: "string" };
    runStylePipeline(graph, ruleSets, {}, [], schema, SEP);
    expect(runtimeRenderState.get("e1")?.colour).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// runStylePipeline — colour rules
// ---------------------------------------------------------------------------

describe("runStylePipeline — colour rules", () => {
  it("applies a nodeColour rule and writes the hex to runtimeRenderState", () => {
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      nodeColour: [{ id: "r1", predicate: "TRUE", property: "nodeColour", value: "blue" }],
    };
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    runStylePipeline(graph, ruleSets, {}, [], {}, SEP);
    expect(runtimeRenderState.get("n1")?.colour).toBe(PALETTE["blue"]);
  });

  it("last-match-wins: later rule overrides earlier", () => {
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      nodeColour: [
        { id: "r1", predicate: "TRUE", property: "nodeColour", value: "red" },
        { id: "r2", predicate: "TRUE", property: "nodeColour", value: "green" },
      ],
    };
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    runStylePipeline(graph, ruleSets, {}, [], {}, SEP);
    expect(runtimeRenderState.get("n1")?.colour).toBe(PALETTE["green"]);
  });

  it("predicate uses column value from context", () => {
    const schema: Schema = { owner: "string" };
    const rows = [mkRow("r1", { owner: "platform" })];
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      nodeColour: [
        { id: "r1", predicate: "owner = 'platform'", property: "nodeColour", value: "indigo" },
        { id: "r2", predicate: "owner = 'billing'",  property: "nodeColour", value: "pink"   },
      ],
    };
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    runStylePipeline(graph, ruleSets, {}, rows, schema, SEP);
    expect(runtimeRenderState.get("n1")?.colour).toBe(PALETTE["indigo"]);
  });

  it("predicate uses @is_leaf system variable", () => {
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      nodeColour: [
        { id: "r1", predicate: "@is_leaf", property: "nodeColour", value: "teal"  },
        { id: "r2", predicate: "NOT @is_leaf", property: "nodeColour", value: "violet" },
      ],
    };
    const graph = mkGraph([mkGroup("root"), mkLeaf("leaf", "r1", "root")]);
    runStylePipeline(graph, ruleSets, {}, [], {}, SEP);
    expect(runtimeRenderState.get("root")?.colour).toBe(PALETTE["violet"]);
    expect(runtimeRenderState.get("leaf")?.colour).toBe(PALETTE["teal"]);
  });

  it("predicate uses aggregate via SUM(col) context key", () => {
    const schema: Schema = { calls: "number" };
    const rows = [mkRow("r1", { calls: "50" }), mkRow("r2", { calls: "60" })];
    const graph = mkGraph([mkGroup("root"), mkLeaf("a", "r1", "root"), mkLeaf("b", "r2", "root")]);
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      nodeColour: [
        { id: "r1", predicate: "SUM(calls) > 100", property: "nodeColour", value: "red" },
      ],
    };
    runStylePipeline(graph, ruleSets, {}, rows, schema, SEP);
    // Root has SUM(calls)=110 > 100 → red
    expect(runtimeRenderState.get("root")?.colour).toBe(PALETTE["red"]);
    // Leaf a has SUM(calls)=50, not > 100
    expect(runtimeRenderState.get("a")?.colour).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// runStylePipeline — size rules
// ---------------------------------------------------------------------------

describe("runStylePipeline — size rules", () => {
  it("applies a nodeSize rule and writes pixel dimensions to runtimeRenderState", () => {
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      nodeSize: [{ id: "r1", predicate: "TRUE", property: "nodeSize", value: "xl" }],
    };
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    runStylePipeline(graph, ruleSets, {}, [], {}, SEP);
    expect(runtimeRenderState.get("n1")?.size).toEqual(SIZE_PX["xl"]);
  });

  it("no size rule → size is undefined (renderer keeps stylesheet default)", () => {
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    runStylePipeline(graph, emptyViewRuleSets(), {}, [], {}, SEP);
    expect(runtimeRenderState.get("n1")?.size).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// runStylePipeline — visibility rules
// ---------------------------------------------------------------------------

describe("runStylePipeline — visibility rules", () => {
  it("node with nodeVisibility='hidden' is in ruleHiddenIds", () => {
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      nodeVisibility: [{ id: "r1", predicate: "TRUE", property: "nodeVisibility", value: "hidden" }],
    };
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    const { ruleHiddenNodeIds } = runStylePipeline(graph, ruleSets, {}, [], {}, SEP);
    expect(ruleHiddenNodeIds.has("n1")).toBe(true);
  });

  it("node with nodeVisibility='visible' is NOT in ruleHiddenIds", () => {
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      nodeVisibility: [{ id: "r1", predicate: "TRUE", property: "nodeVisibility", value: "visible" }],
    };
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    const { ruleHiddenNodeIds } = runStylePipeline(graph, ruleSets, {}, [], {}, SEP);
    expect(ruleHiddenNodeIds.has("n1")).toBe(false);
  });

  it("hidden flag is written to runtimeRenderState", () => {
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      nodeVisibility: [{ id: "r1", predicate: "TRUE", property: "nodeVisibility", value: "hidden" }],
    };
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    runStylePipeline(graph, ruleSets, {}, [], {}, SEP);
    expect(runtimeRenderState.get("n1")?.hidden).toBe(true);
  });

  it("selectively hides nodes matching predicate", () => {
    const schema: Schema = { owner: "string" };
    const rows = [mkRow("r1", { owner: "billing" }), mkRow("r2", { owner: "platform" })];
    const graph = mkGraph([mkLeaf("a", "r1"), mkLeaf("b", "r2")]);
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      nodeVisibility: [
        { id: "rv", predicate: "owner = 'billing'", property: "nodeVisibility", value: "hidden" },
      ],
    };
    const { ruleHiddenNodeIds } = runStylePipeline(graph, ruleSets, {}, rows, schema, SEP);
    expect(ruleHiddenNodeIds.has("a")).toBe(true);   // billing → hidden
    expect(ruleHiddenNodeIds.has("b")).toBe(false);  // platform → not hidden
  });
});

// ---------------------------------------------------------------------------
// runStylePipeline — manual overrides
// ---------------------------------------------------------------------------

describe("runStylePipeline — manual overrides", () => {
  it("override wins over a colour rule", () => {
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      nodeColour: [{ id: "r1", predicate: "TRUE", property: "nodeColour", value: "red" }],
    };
    const overrides: ManualOverrides = { n1: { nodeColour: "pink" } };
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    runStylePipeline(graph, ruleSets, overrides, [], {}, SEP);
    expect(runtimeRenderState.get("n1")?.colour).toBe(PALETTE["pink"]);
  });

  it("override hides a node regardless of visibility rule result", () => {
    const overrides: ManualOverrides = { n1: { nodeVisibility: "hidden" } };
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    const { ruleHiddenNodeIds } = runStylePipeline(graph, emptyViewRuleSets(), overrides, [], {}, SEP);
    expect(ruleHiddenNodeIds.has("n1")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// runStylePipeline — partial ruleSets (missing properties)
//
// Guards against persisted-file-format drift: a rule set loaded from an older
// .buda.zip may not have every property array defined. The pipeline must
// treat missing arrays as empty (?? []) and not crash.
// ---------------------------------------------------------------------------

describe("runStylePipeline — partial ruleSets", () => {
  it("treats missing nodeColour property as empty array", () => {
    const partial = { ...emptyViewRuleSets() } as Partial<ViewRuleSets> as ViewRuleSets;
    // Simulate a persisted payload where nodeColour is missing entirely.
    delete (partial as unknown as Record<string, unknown>).nodeColour;
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    expect(() => runStylePipeline(graph, partial, {}, [], {}, SEP)).not.toThrow();
    expect(runtimeRenderState.get("n1")?.colour).toBeUndefined();
  });

  it("treats missing nodeSize property as empty array", () => {
    const partial = { ...emptyViewRuleSets() } as Partial<ViewRuleSets> as ViewRuleSets;
    delete (partial as unknown as Record<string, unknown>).nodeSize;
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    expect(() => runStylePipeline(graph, partial, {}, [], {}, SEP)).not.toThrow();
  });

  it("treats missing nodeVisibility property as empty array", () => {
    const partial = { ...emptyViewRuleSets() } as Partial<ViewRuleSets> as ViewRuleSets;
    delete (partial as unknown as Record<string, unknown>).nodeVisibility;
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    const { ruleHiddenNodeIds } = runStylePipeline(graph, partial, {}, [], {}, SEP);
    expect(ruleHiddenNodeIds.has("n1")).toBe(false);
  });

  it("all three node properties missing: pipeline runs without firing any rules", () => {
    const partial: ViewRuleSets = {
      edgeColour: [], edgeWidth: [], edgeVisibility: [],
    } as unknown as ViewRuleSets;
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    expect(() => runStylePipeline(graph, partial, {}, [], {}, SEP)).not.toThrow();
    expect(runtimeRenderState.get("n1")?.colour).toBeUndefined();
    expect(runtimeRenderState.get("n1")?.size).toBeUndefined();
    expect(runtimeRenderState.get("n1")?.hidden).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// runStylePipeline — edge rules (Phase 5)
// ---------------------------------------------------------------------------

function mkGraphWithEdge(
  nodes: BudaNode[],
  edge: { id: string; a: string; b: string },
): Graph {
  return { nodes, edges: [edge], nextId: nodes.length + 2 };
}

describe("runStylePipeline — edge rules", () => {
  const schema: Schema = { owner: "string", calls: "number" };
  const rows = [
    mkRow("ra", { owner: "platform", calls: "10" }),
    mkRow("rb", { owner: "product",  calls: "30" }),
  ];
  const nodes = [mkLeaf("na", "ra"), mkLeaf("nb", "rb")];
  const edge  = { id: "e1", a: "na", b: "nb" };
  const graph = mkGraphWithEdge(nodes, edge);

  it("writes a CachedEdgeStyle entry for every canonical edge", () => {
    runStylePipeline(graph, emptyViewRuleSets(), {}, rows, schema, SEP);
    expect(runtimeRenderState.has("e1")).toBe(true);
  });

  it("applies an edgeColour rule firing via a.owner != b.owner", () => {
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      edgeColour: [{
        id: "rc", predicate: "a.owner != b.owner",
        property: "edgeColour", value: "red",
      }],
    };
    runStylePipeline(graph, ruleSets, {}, rows, schema, SEP);
    expect(runtimeRenderState.get("e1")?.colour).toBe(PALETTE["red"]);
  });

  it("applies an edgeWidth rule and stores pixel width", () => {
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      edgeWidth: [{
        id: "rw", predicate: "TRUE",
        property: "edgeWidth", value: "thick",
      }],
    };
    runStylePipeline(graph, ruleSets, {}, rows, schema, SEP);
    const cached = runtimeRenderState.get("e1");
    expect(cached?.width).toBeGreaterThan(0);
  });

  it("edge visibility rule populates ruleHiddenEdgeIds", () => {
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      edgeVisibility: [{
        id: "rv", predicate: "a.owner != b.owner",
        property: "edgeVisibility", value: "hidden",
      }],
    };
    const { ruleHiddenEdgeIds } = runStylePipeline(graph, ruleSets, {}, rows, schema, SEP);
    expect(ruleHiddenEdgeIds.has("e1")).toBe(true);
    expect(runtimeRenderState.get("e1")?.hidden).toBe(true);
  });

  it("edge manual override wins over edge rule", () => {
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      edgeColour: [{
        id: "rc", predicate: "TRUE",
        property: "edgeColour", value: "red",
      }],
    };
    const overrides: ManualOverrides = { e1: { edgeColour: "pink" } };
    runStylePipeline(graph, ruleSets, overrides, rows, schema, SEP);
    expect(runtimeRenderState.get("e1")?.colour).toBe(PALETTE["pink"]);
  });

  it("edge rule evaluates symmetrically — a.owner != b.owner fires regardless of edge direction", () => {
    const reversed = {
      ...graph,
      edges: [{ id: "e1", a: "nb", b: "na" }], // endpoint order flipped
    };
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      edgeColour: [{
        id: "rc", predicate: "a.owner != b.owner",
        property: "edgeColour", value: "red",
      }],
    };
    runStylePipeline(reversed, ruleSets, {}, rows, schema, SEP);
    expect(runtimeRenderState.get("e1")?.colour).toBe(PALETTE["red"]);
  });

  it("edge with a missing endpoint node is skipped (defensive)", () => {
    // The rule set fires "TRUE" so any processed edge would have colour
    // set; a skipped edge stays absent from runtimeRenderState.
    const broken: Graph = {
      nodes: [mkLeaf("na", "ra")],
      edges: [{ id: "e1", a: "na", b: "missing" }],
      nextId: 5,
    };
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      edgeColour: [{ id: "rc", predicate: "TRUE", property: "edgeColour", value: "red" }],
    };
    expect(() => runStylePipeline(broken, ruleSets, {}, rows, schema, SEP)).not.toThrow();
    expect(runtimeRenderState.has("e1")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// runStylePipeline — ruleStats (matches / wins) — Stage 3
//
// The Rules panel reads these to surface "matches N" and "overridden by
// later rule" without re-evaluating predicates. Wins is intentionally
// last-match-wins per property cascade and ignores manual overrides
// (overrides are a separate per-element layer).
// ---------------------------------------------------------------------------

describe("runStylePipeline — ruleStats", () => {
  it("counts matches per rule across all nodes whose predicate fires", () => {
    const graph = mkGraph([mkLeaf("n1", "r1"), mkLeaf("n2", "r2"), mkLeaf("n3", "r3")]);
    const rows  = [mkRow("r1", { kind: "a" }), mkRow("r2", { kind: "a" }), mkRow("r3", { kind: "b" })];
    const schema: Schema = { kind: "string" };
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      nodeColour: [
        { id: "rA", predicate: "kind = 'a'", property: "nodeColour", value: "red"  },
        { id: "rB", predicate: "kind = 'b'", property: "nodeColour", value: "blue" },
      ],
    };
    const { ruleStats } = runStylePipeline(graph, ruleSets, {}, rows, schema, SEP);
    expect(ruleStats.matches.get("rA")).toEqual(new Set(["n1", "n2"]));
    expect(ruleStats.matches.get("rB")).toEqual(new Set(["n3"]));
  });

  it("records wins under the LAST firing rule per element (last-match-wins)", () => {
    // Two rules in the same property — both fire for n1; only the second wins.
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    const rows  = [mkRow("r1", { kind: "x" })];
    const schema: Schema = { kind: "string" };
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      nodeColour: [
        { id: "rEarly", predicate: "TRUE", property: "nodeColour", value: "red"  },
        { id: "rLate",  predicate: "TRUE", property: "nodeColour", value: "blue" },
      ],
    };
    const { ruleStats } = runStylePipeline(graph, ruleSets, {}, rows, schema, SEP);
    // Both fire so both have a match …
    expect(ruleStats.matches.get("rEarly")).toEqual(new Set(["n1"]));
    expect(ruleStats.matches.get("rLate")).toEqual(new Set(["n1"]));
    // … but only the LAST one wins for that element.
    expect(ruleStats.wins.get("rEarly") ?? new Set()).toEqual(new Set());
    expect(ruleStats.wins.get("rLate")).toEqual(new Set(["n1"]));
  });

  it("treats edge rules the same way — element ids are edge ids", () => {
    const a = mkLeaf("a", "ra");
    const b = mkLeaf("b", "rb");
    const graph: Graph = {
      nodes: [a, b],
      edges: [{ id: "e1", a: "a", b: "b" }],
      nextId: 4,
    };
    const rows = [mkRow("ra"), mkRow("rb")];
    const schema: Schema = {};
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      edgeColour: [
        { id: "eR", predicate: "TRUE", property: "edgeColour", value: "red" },
      ],
    };
    const { ruleStats } = runStylePipeline(graph, ruleSets, {}, rows, schema, SEP);
    expect(ruleStats.matches.get("eR")).toEqual(new Set(["e1"]));
    expect(ruleStats.wins.get("eR")).toEqual(new Set(["e1"]));
  });
});

// ---------------------------------------------------------------------------
// createStylePipelineMemo — skip the pass when none of its inputs changed
// ---------------------------------------------------------------------------

describe("createStylePipelineMemo", () => {
  const blueRule: ViewRuleSets = {
    ...emptyViewRuleSets(),
    nodeColour: [{ id: "r1", predicate: "TRUE", property: "nodeColour", value: "blue" }],
  };

  function mkInputs(over: Partial<StylePipelineInputs> = {}): StylePipelineInputs {
    return {
      graph: mkGraph([mkGroup("root"), mkLeaf("n1", "r1", "root")]),
      ruleSets: blueRule,
      manualOverrides: {},
      augRows: [mkRow("r1")],
      schema: {},
      separator: SEP,
      projection: [],
      ...over,
    };
  }

  it("runs the pass on the first call", () => {
    const run = createStylePipelineMemo();
    const { result, reran } = run(mkInputs());
    expect(reran).toBe(true);
    expect(runtimeRenderState.get("n1")?.colour).toBe(PALETTE["blue"]);
    expect(result.ruleStats.matches.get("r1")).toEqual(new Set(["root", "n1"]));
  });

  it("returns the same result object, without touching the cache, when no input changed", () => {
    const run = createStylePipelineMemo();
    const inputs = mkInputs();
    const first = run(inputs);
    const cached = runtimeRenderState.get("n1");

    // A different wrapper object around the same seven inputs: what App
    // builds on every render.
    const second = run({ ...inputs });

    expect(second.reran).toBe(false);
    expect(second.result).toBe(first.result);
    // Not cleared and refilled: the very same entry is still there.
    expect(runtimeRenderState.get("n1")).toBe(cached);
  });

  // One case per input. Each replaces exactly one of the seven with a new
  // value and expects a fresh pass: an input left out of the comparison
  // would show up here as a stale result.
  const changes: [keyof StylePipelineInputs, (i: StylePipelineInputs) => Partial<StylePipelineInputs>][] = [
    ["graph",           (i) => ({ graph: { ...i.graph } })],
    ["ruleSets",        (i) => ({ ruleSets: { ...i.ruleSets } })],
    ["manualOverrides", () => ({ manualOverrides: {} })],
    ["augRows",         (i) => ({ augRows: [...i.augRows] })],
    ["schema",          () => ({ schema: {} })],
    ["separator",       () => ({ separator: "|" })],
    ["projection",      () => ({ projection: ["level_1"] })],
  ];
  it.each(changes)("re-runs the pass when %s is replaced", (_name, change) => {
    const run = createStylePipelineMemo();
    const inputs = mkInputs();
    const first = run(inputs);
    const second = run({ ...inputs, ...change(inputs) });
    expect(second.reran).toBe(true);
    expect(second.result).not.toBe(first.result);
  });

  it("compares the projection by content: an equal list built afresh does not re-run", () => {
    const run = createStylePipelineMemo();
    const inputs = mkInputs({ projection: ["level_1", "level_2"] });
    run(inputs);
    expect(run({ ...inputs, projection: ["level_1", "level_2"] }).reran).toBe(false);
    expect(run({ ...inputs, projection: ["level_2", "level_1"] }).reran).toBe(true);
    expect(run({ ...inputs, projection: ["level_2"] }).reran).toBe(true);
  });

  it("picks up a changed rule: the new pass replaces the cached styles", () => {
    const run = createStylePipelineMemo();
    const inputs = mkInputs();
    run(inputs);
    const red: ViewRuleSets = {
      ...emptyViewRuleSets(),
      nodeColour: [{ id: "r2", predicate: "TRUE", property: "nodeColour", value: "red" }],
    };
    const { result } = run({ ...inputs, ruleSets: red });
    expect(runtimeRenderState.get("n1")?.colour).toBe(PALETTE["red"]);
    expect(result.ruleStats.matches.has("r1")).toBe(false);
  });

  it("re-runs when another caller has overwritten runtimeRenderState in between", () => {
    const run = createStylePipelineMemo();
    const inputs = mkInputs();
    run(inputs);

    // Someone else runs the pipeline on a different graph. The singleton
    // cache now describes that graph, not ours.
    runStylePipeline(mkGraph([mkLeaf("other", "r9")]), emptyViewRuleSets(), {}, [], {}, SEP);
    expect(runtimeRenderState.has("n1")).toBe(false);

    const again = run(inputs);
    expect(again.reran).toBe(true);
    expect(runtimeRenderState.get("n1")?.colour).toBe(PALETTE["blue"]);
  });

  it("two memos sharing the cache never serve a pass the other one replaced", () => {
    const runA = createStylePipelineMemo();
    const runB = createStylePipelineMemo();
    const a = mkInputs();
    const b = mkInputs({ graph: mkGraph([mkLeaf("b1", "r1")]) });

    runA(a);
    runB(b);
    expect(runA(a).reran).toBe(true);   // B replaced A's pass
    expect(runtimeRenderState.has("n1")).toBe(true);
    expect(runB(b).reran).toBe(true);   // and A replaced B's
    expect(runtimeRenderState.has("b1")).toBe(true);
    expect(runB(b).reran).toBe(false);  // undisturbed since
  });

  // The memo must be indistinguishable from calling runStylePipeline every
  // time, whatever the order in which inputs repeat or change.
  it("matches an unmemoised pass after any sequence of repeated and changed inputs", () => {
    const graphs = [
      mkGraph([mkGroup("root"), mkLeaf("n1", "r1", "root"), mkLeaf("n2", "r2", "root")]),
      mkGraph([mkLeaf("n1", "r1")]),
      mkGraph([mkGroup("g"), mkLeaf("n3", "r2", "g")]),
    ];
    const ruleSetsPool: ViewRuleSets[] = [
      emptyViewRuleSets(),
      blueRule,
      {
        ...emptyViewRuleSets(),
        nodeVisibility: [{ id: "h", predicate: "kind = 'x'", property: "nodeVisibility", value: "hidden" }],
        nodeSize: [{ id: "s", predicate: "TRUE", property: "nodeSize", value: "xl" }],
      },
    ];
    const overridesPool: ManualOverrides[] = [{}, { n1: { nodeColour: "red" } }];
    const rowsPool: RawRow[][] = [
      [mkRow("r1", { kind: "x" }), mkRow("r2", { kind: "y" })],
      [mkRow("r1", { kind: "y" }), mkRow("r2", { kind: "x" })],
    ];
    const schema: Schema = { kind: "string" };

    const inputsOf = (s: { g: number; r: number; o: number; d: number }): StylePipelineInputs => ({
      graph: graphs[s.g], ruleSets: ruleSetsPool[s.r], manualOverrides: overridesPool[s.o],
      augRows: rowsPool[s.d], schema, separator: SEP, projection: [],
    });
    const keyOf = (s: { g: number; r: number; o: number; d: number }) => `${s.g}/${s.r}/${s.o}/${s.d}`;

    // The reference: every combination, evaluated once by the plain
    // pipeline before any memo exists. Computing it inside the property
    // would overwrite the cache between memo calls and force every call to
    // re-run, which is the behaviour under test.
    const reference = new Map<string, { result: ReturnType<typeof runStylePipeline>; cache: Map<string, unknown> }>();
    for (let g = 0; g < graphs.length; g++) for (let r = 0; r < ruleSetsPool.length; r++)
      for (let o = 0; o < overridesPool.length; o++) for (let d = 0; d < rowsPool.length; d++) {
        const i = inputsOf({ g, r, o, d });
        const result = runStylePipeline(i.graph, i.ruleSets, i.manualOverrides, i.augRows, i.schema, i.separator, i.projection);
        reference.set(keyOf({ g, r, o, d }), { result, cache: new Map(runtimeRenderState) });
      }

    const step = fc.record({
      g: fc.nat(graphs.length - 1),
      r: fc.nat(ruleSetsPool.length - 1),
      o: fc.nat(overridesPool.length - 1),
      d: fc.nat(rowsPool.length - 1),
    });

    fc.assert(fc.property(fc.array(step, { minLength: 1, maxLength: 25 }), (steps) => {
      const run = createStylePipelineMemo();
      let previous: string | null = null;
      for (const s of steps) {
        const { result, reran } = run(inputsOf(s));
        const expected = reference.get(keyOf(s))!;

        // It skips exactly when the step repeats the one before it …
        expect(reran).toBe(previous !== keyOf(s));
        // … and either way the caller sees what a full pass would give.
        expect(result).toEqual(expected.result);
        expect(new Map(runtimeRenderState)).toEqual(expected.cache);
        previous = keyOf(s);
      }
    }));
  });
});
