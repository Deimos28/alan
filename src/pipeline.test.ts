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
import { runStylePipeline } from "./pipeline";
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

  it("returns empty Set when no visibility rules exist", () => {
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    const hidden = runStylePipeline(graph, emptyViewRuleSets(), {}, [], {}, SEP);
    expect(hidden.size).toBe(0);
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
    const hidden = runStylePipeline(graph, ruleSets, {}, [], {}, SEP);
    expect(hidden.has("n1")).toBe(true);
  });

  it("node with nodeVisibility='visible' is NOT in ruleHiddenIds", () => {
    const ruleSets: ViewRuleSets = {
      ...emptyViewRuleSets(),
      nodeVisibility: [{ id: "r1", predicate: "TRUE", property: "nodeVisibility", value: "visible" }],
    };
    const graph = mkGraph([mkLeaf("n1", "r1")]);
    const hidden = runStylePipeline(graph, ruleSets, {}, [], {}, SEP);
    expect(hidden.has("n1")).toBe(false);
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
    const hidden = runStylePipeline(graph, ruleSets, {}, rows, schema, SEP);
    expect(hidden.has("a")).toBe(true);   // billing → hidden
    expect(hidden.has("b")).toBe(false);  // platform → not hidden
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
    const hidden = runStylePipeline(graph, emptyViewRuleSets(), overrides, [], {}, SEP);
    expect(hidden.has("n1")).toBe(true);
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
    const hidden = runStylePipeline(graph, partial, {}, [], {}, SEP);
    expect(hidden.has("n1")).toBe(false);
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
