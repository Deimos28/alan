// @vitest-environment jsdom

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import NodeInspector from "./NodeInspector";
import type { BudaNode } from "./graph";
import type { ColumnAggs, NodeSystemVars } from "./aggregate";
import type { Schema } from "./expr/types";
import type { RawRow } from "./projection";
import type { ManualOverrides } from "./styling";
import { RAW_ROW_ID_COL } from "./projection";

afterEach(() => { cleanup(); });

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function mkLeaf(id: string, srcId: string): BudaNode {
  return { id, label: "A.core.rx", parent: null, sourceRowId: srcId, position: { x: 0, y: 0 }, annotation: false };
}

const baseProps = {
  node: mkLeaf("n1", "r1"),
  augRows: [{ [RAW_ROW_ID_COL]: "r1", owner: "platform", calls: "142" } as RawRow],
  nodeAggs: undefined as Map<string, ColumnAggs> | undefined,
  sysVars: {
    "@is_leaf": true,
    "@child_count": 0,
    "@descendant_count": 0,
    "@depth": 3,
  } as NodeSystemVars,
  schema: { owner: "string", calls: "number" } as Schema,
  overrides: undefined as unknown as ManualOverrides[string],
  hasAnyOverride: false,
  onSetOverride: vi.fn(),
  onClearOverride: vi.fn(),
  onClearAllOverrides: vi.fn(),
};

// ---------------------------------------------------------------------------
// Header + sections
// ---------------------------------------------------------------------------

describe("NodeInspector — header and base sections", () => {
  it("renders the node label in the header", () => {
    render(<NodeInspector {...baseProps} />);
    expect(screen.getByText("A.core.rx")).toBeTruthy();
  });

  it("shows hierarchy variables (display labels drop the @ prefix)", () => {
    render(<NodeInspector {...baseProps} />);
    expect(screen.getByText("is_leaf")).toBeTruthy();
    expect(screen.getByText("depth")).toBeTruthy();
  });

  it("shows DATA values from the node's row", () => {
    render(<NodeInspector {...baseProps} />);
    // Two columns — owner, calls
    expect(screen.getByText("owner")).toBeTruthy();
    expect(screen.getByText("platform")).toBeTruthy();
    expect(screen.getByText("calls")).toBeTruthy();
    expect(screen.getByText("142")).toBeTruthy();
  });

  it("DATA values are '—' when the node has no sourceRowId (intermediate node)", () => {
    const node: BudaNode = { ...baseProps.node, sourceRowId: null };
    render(<NodeInspector {...baseProps} node={node} augRows={[]} />);
    // Two dashes appear (one per column row)
    const emdashes = screen.getAllByText("—");
    expect(emdashes.length).toBeGreaterThanOrEqual(2);
  });

  it("DATA values come from the node.id-keyed row for annotation nodes (no sourceRowId)", () => {
    // graphToRawData emits leaf rows keyed by sourceRowId ?? node.id, so a
    // manually-created node ("n1") has its row under __rowId === "n1".
    const node: BudaNode = { ...baseProps.node, sourceRowId: null };
    const annotationRow = { [RAW_ROW_ID_COL]: "n1", owner: "platform", calls: "142" } as RawRow;
    render(<NodeInspector {...baseProps} node={node} augRows={[annotationRow]} />);
    expect(screen.getByText("platform")).toBeTruthy();
    expect(screen.getByText("142")).toBeTruthy();
  });

  it("system variables fall back to '—' when sysVars is undefined", () => {
    render(<NodeInspector {...baseProps} sysVars={undefined} />);
    // Every system var row renders '—'
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(4);
  });
});

// ---------------------------------------------------------------------------
// AGGREGATES
// ---------------------------------------------------------------------------

describe("NodeInspector — AGGREGATES section", () => {
  const aggs: Map<string, ColumnAggs> = new Map([
    ["calls", {
      sum: 284, count: 42, avg: 6.76, min: 0, max: 100, median: 5,
    }],
  ]);

  it("renders all six aggregate functions for numeric columns", () => {
    render(<NodeInspector {...baseProps} nodeAggs={aggs} />);
    expect(screen.getByText("SUM")).toBeTruthy();
    expect(screen.getByText("COUNT")).toBeTruthy();
    expect(screen.getByText("AVG")).toBeTruthy();
    expect(screen.getByText("MIN")).toBeTruthy();
    expect(screen.getByText("MAX")).toBeTruthy();
    expect(screen.getByText("MEDIAN")).toBeTruthy();
  });

  it("integer aggregate values are shown without decimals", () => {
    render(<NodeInspector {...baseProps} nodeAggs={aggs} />);
    expect(screen.getByText("284")).toBeTruthy();   // sum
    expect(screen.getByText("42")).toBeTruthy();    // count
    expect(screen.getByText("100")).toBeTruthy();   // max
  });

  it("non-integer aggregate values are shown with 2-decimal precision", () => {
    render(<NodeInspector {...baseProps} nodeAggs={aggs} />);
    expect(screen.getByText("6.76")).toBeTruthy();  // avg
  });

  it("null aggregate values render as '—'", () => {
    const nullAggs: Map<string, ColumnAggs> = new Map([
      ["calls", { sum: null, count: 0, avg: null, min: null, max: null, median: null }],
    ]);
    render(<NodeInspector {...baseProps} nodeAggs={nullAggs} />);
    // 5 null aggregates + possibly a '—' in DATA section when data missing
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(5);
  });

  it("skips columns without aggregate data", () => {
    // numericCols = [calls], but aggs map has nothing for 'calls' → renders nothing
    render(<NodeInspector {...baseProps} nodeAggs={new Map()} />);
    // The "Aggregates" section header still renders but no function rows
    expect(screen.queryByText("SUM")).toBeNull();
  });

  it("does NOT render the Aggregates section when there are no numeric columns", () => {
    const schema: Schema = { owner: "string" };
    render(<NodeInspector {...baseProps} schema={schema} />);
    expect(screen.queryByText("Aggregates")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// STYLE OVERRIDE — setters
// ---------------------------------------------------------------------------

describe("NodeInspector — STYLE OVERRIDE setters", () => {
  it("clicking a colour swatch calls onSetOverride('nodeColour', colour)", () => {
    const onSet = vi.fn();
    render(<NodeInspector {...baseProps} onSetOverride={onSet} />);
    fireEvent.click(screen.getByLabelText("Override colour blue"));
    expect(onSet).toHaveBeenCalledWith("nodeColour", "blue");
  });

  it("clicking a size button calls onSetOverride('nodeSize', token)", () => {
    const onSet = vi.fn();
    render(<NodeInspector {...baseProps} onSetOverride={onSet} />);
    // Size buttons are text xs/s/m/l/xl — there may be multiple on the page
    // (e.g. "xl" could match a colour name). Scope to the Size picker section.
    const sizeBtns = screen.getAllByRole("button", { name: "xl" });
    fireEvent.click(sizeBtns[0]);
    expect(onSet).toHaveBeenCalledWith("nodeSize", "xl");
  });

  it("clicking a visibility button calls onSetOverride('nodeVisibility', token)", () => {
    const onSet = vi.fn();
    render(<NodeInspector {...baseProps} onSetOverride={onSet} />);
    fireEvent.click(screen.getByRole("button", { name: "hidden" }));
    expect(onSet).toHaveBeenCalledWith("nodeVisibility", "hidden");
  });
});

// ---------------------------------------------------------------------------
// STYLE OVERRIDE — reset, active state, ◆ marker
// ---------------------------------------------------------------------------

describe("NodeInspector — STYLE OVERRIDE reset / indicators", () => {
  it("when a colour override is active, a per-property Reset link appears", () => {
    const overrides = { nodeColour: "red" as const };
    render(<NodeInspector {...baseProps} overrides={overrides} hasAnyOverride={true} />);
    const resetLinks = screen.getAllByText("Reset");
    expect(resetLinks.length).toBeGreaterThan(0);
  });

  it("clicking per-property Reset calls onClearOverride", () => {
    const onClear = vi.fn();
    const overrides = { nodeColour: "red" as const };
    render(<NodeInspector {...baseProps} overrides={overrides} hasAnyOverride={true} onClearOverride={onClear} />);
    fireEvent.click(screen.getAllByText("Reset")[0]);
    expect(onClear).toHaveBeenCalledWith("nodeColour");
  });

  it("Reset all is visible and clickable when hasAnyOverride is true", () => {
    const onClearAll = vi.fn();
    render(<NodeInspector {...baseProps} hasAnyOverride={true} onClearAllOverrides={onClearAll} />);
    const resetAll = screen.getByLabelText("Reset all overrides");
    fireEvent.click(resetAll);
    expect(onClearAll).toHaveBeenCalledOnce();
  });

  it("header shows the ◆ marker when hasAnyOverride is true", () => {
    render(<NodeInspector {...baseProps} hasAnyOverride={true} />);
    const header = screen.getByText("A.core.rx").closest("div")!;
    expect(within(header).getByText("◆")).toBeTruthy();
  });

  it("header does NOT show ◆ when hasAnyOverride is false", () => {
    render(<NodeInspector {...baseProps} hasAnyOverride={false} />);
    expect(screen.queryByText("◆")).toBeNull();
  });

  it("size override: Reset link appears when a size override is set", () => {
    const overrides = { nodeSize: "xl" as const };
    render(<NodeInspector {...baseProps} overrides={overrides} hasAnyOverride={true} />);
    // Two Reset links: one in the header Reset-all and per-property Reset
    expect(screen.getAllByText("Reset").length).toBeGreaterThanOrEqual(1);
  });

  it("visibility override: Reset link appears when a visibility override is set", () => {
    const overrides = { nodeVisibility: "hidden" as const };
    render(<NodeInspector {...baseProps} overrides={overrides} hasAnyOverride={true} />);
    expect(screen.getAllByText("Reset").length).toBeGreaterThanOrEqual(1);
  });
});
