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
// Test helpers — the inspector now uses a tab strip so most assertions need
// to switch to the right tab first. Centralising this keeps the tests
// readable and keeps "click tab; then assert" pairs aligned.
// ---------------------------------------------------------------------------

function clickTab(name: string) {
  fireEvent.click(screen.getByRole("tab", { name }));
}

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
// Header + Data tab (default)
// ---------------------------------------------------------------------------

describe("NodeInspector — header + Data tab (default)", () => {
  it("renders the node label in the header", () => {
    render(<NodeInspector {...baseProps} />);
    expect(screen.getByText("A.core.rx")).toBeTruthy();
  });

  it("renders the parent breadcrumb subtitle when parentPath is provided", () => {
    render(
      <NodeInspector
        {...baseProps}
        parentPath={["Passenger Comfort", "Galley"]}
      />,
    );
    // Breadcrumb separator is " › ".
    expect(screen.getByText(/Passenger Comfort.*Galley/)).toBeTruthy();
  });

  it("hides the breadcrumb when the node is a root (parentPath empty)", () => {
    const { container } = render(<NodeInspector {...baseProps} parentPath={[]} />);
    // No breadcrumb separator means the only " › " on the page comes from
    // nowhere — assert nothing matches.
    expect(container.querySelector("*")?.textContent).not.toContain("›");
  });

  it("Data tab is the default — DATA values from the node's row are visible without clicking", () => {
    render(<NodeInspector {...baseProps} />);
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

  it("intermediate (parent) node populates its hierarchy levels from the path; deeper levels and non-projection columns stay '—'", () => {
    // A depth-1 parent has no row in augRows but still owns level_1 in
    // the projection — the inspector should render it from the path
    // rather than dashing the whole Data tab. Deeper levels and
    // non-hierarchy columns remain "—" because the parent represents
    // an aggregate of many rows that disagree on those values.
    const parent: BudaNode = {
      id: "p1",
      label: "Eng",
      parent: null,
      sourceRowId: null,
      position: { x: 0, y: 0 },
      annotation: false,
    };
    const schema: Schema = { dept: "string", name: "string", calls: "number" };
    render(
      <NodeInspector
        {...baseProps}
        node={parent}
        augRows={[]}
        schema={schema}
        parentPath={[]}
        projection={["dept", "name"]}
      />,
    );
    // "Eng" appears twice — once in the InspectorHeader title and once
    // in the Data tab's dept row (the new path-derived value).
    expect(screen.getAllByText("Eng").length).toBe(2);
    // The other hierarchy column + the non-hierarchy "calls" column
    // both render "—" because the parent doesn't own them.
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(2);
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
});

// ---------------------------------------------------------------------------
// System tab — was the "Hierarchy" section
// ---------------------------------------------------------------------------

describe("NodeInspector — System tab", () => {
  it("shows hierarchy variables (display labels drop the @ prefix)", () => {
    render(<NodeInspector {...baseProps} />);
    clickTab("System");
    expect(screen.getByText("is_leaf")).toBeTruthy();
    expect(screen.getByText("depth")).toBeTruthy();
  });

  it("system variables fall back to '—' when sysVars is undefined", () => {
    render(<NodeInspector {...baseProps} sysVars={undefined} />);
    clickTab("System");
    // Every system var row renders '—'
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(4);
  });
});

// ---------------------------------------------------------------------------
// AGGREGATES tab
// ---------------------------------------------------------------------------

describe("NodeInspector — Aggregates tab", () => {
  const aggs: Map<string, ColumnAggs> = new Map([
    ["calls", {
      sum: 284, count: 42, avg: 6.76, min: 0, max: 100, median: 5,
    }],
  ]);

  it("renders all six aggregate functions for numeric columns", () => {
    render(<NodeInspector {...baseProps} nodeAggs={aggs} />);
    clickTab("Aggregates");
    expect(screen.getByText("SUM")).toBeTruthy();
    expect(screen.getByText("COUNT")).toBeTruthy();
    expect(screen.getByText("AVG")).toBeTruthy();
    expect(screen.getByText("MIN")).toBeTruthy();
    expect(screen.getByText("MAX")).toBeTruthy();
    expect(screen.getByText("MEDIAN")).toBeTruthy();
  });

  it("integer aggregate values are shown without decimals", () => {
    render(<NodeInspector {...baseProps} nodeAggs={aggs} />);
    clickTab("Aggregates");
    expect(screen.getByText("284")).toBeTruthy();   // sum
    expect(screen.getByText("42")).toBeTruthy();    // count
    expect(screen.getByText("100")).toBeTruthy();   // max
  });

  it("non-integer aggregate values are shown with 2-decimal precision", () => {
    render(<NodeInspector {...baseProps} nodeAggs={aggs} />);
    clickTab("Aggregates");
    expect(screen.getByText("6.76")).toBeTruthy();  // avg
  });

  it("null aggregate values render as '—'", () => {
    const nullAggs: Map<string, ColumnAggs> = new Map([
      ["calls", { sum: null, count: 0, avg: null, min: null, max: null, median: null }],
    ]);
    render(<NodeInspector {...baseProps} nodeAggs={nullAggs} />);
    clickTab("Aggregates");
    // 5 null aggregates render as '—'.
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(5);
  });

  it("Aggregates tab is hidden when there are no numeric columns", () => {
    const schema: Schema = { owner: "string" };
    render(<NodeInspector {...baseProps} schema={schema} />);
    expect(screen.queryByRole("tab", { name: "Aggregates" })).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// STYLE tab — setters
// ---------------------------------------------------------------------------

describe("NodeInspector — Style tab setters", () => {
  it("clicking a colour swatch calls onSetOverride('nodeColour', colour)", () => {
    const onSet = vi.fn();
    render(<NodeInspector {...baseProps} onSetOverride={onSet} />);
    clickTab("Style");
    fireEvent.click(screen.getByLabelText("Override colour blue"));
    expect(onSet).toHaveBeenCalledWith("nodeColour", "blue");
  });

  it("clicking a size button calls onSetOverride('nodeSize', token)", () => {
    const onSet = vi.fn();
    render(<NodeInspector {...baseProps} onSetOverride={onSet} />);
    clickTab("Style");
    // Size buttons are text xs/s/m/l/xl; the Style tab is the only place
    // those appear, so a single match is fine here.
    fireEvent.click(screen.getByRole("button", { name: "xl" }));
    expect(onSet).toHaveBeenCalledWith("nodeSize", "xl");
  });

  it("clicking a visibility button calls onSetOverride('nodeVisibility', token)", () => {
    const onSet = vi.fn();
    render(<NodeInspector {...baseProps} onSetOverride={onSet} />);
    clickTab("Style");
    fireEvent.click(screen.getByRole("button", { name: "hidden" }));
    expect(onSet).toHaveBeenCalledWith("nodeVisibility", "hidden");
  });
});

// ---------------------------------------------------------------------------
// STYLE tab — reset, active state, ◆ marker
// ---------------------------------------------------------------------------

describe("NodeInspector — Style tab reset / indicators", () => {
  it("when a colour override is active, a per-property Reset link appears", () => {
    const overrides = { nodeColour: "red" as const };
    render(<NodeInspector {...baseProps} overrides={overrides} hasAnyOverride={true} />);
    clickTab("Style");
    const resetLinks = screen.getAllByText("Reset");
    expect(resetLinks.length).toBeGreaterThan(0);
  });

  it("clicking per-property Reset calls onClearOverride", () => {
    const onClear = vi.fn();
    const overrides = { nodeColour: "red" as const };
    render(<NodeInspector {...baseProps} overrides={overrides} hasAnyOverride={true} onClearOverride={onClear} />);
    clickTab("Style");
    fireEvent.click(screen.getAllByText("Reset")[0]);
    expect(onClear).toHaveBeenCalledWith("nodeColour");
  });

  it("Reset all is visible and clickable when hasAnyOverride is true", () => {
    const onClearAll = vi.fn();
    render(<NodeInspector {...baseProps} hasAnyOverride={true} onClearAllOverrides={onClearAll} />);
    clickTab("Style");
    const resetAll = screen.getByLabelText("Reset all overrides");
    fireEvent.click(resetAll);
    expect(onClearAll).toHaveBeenCalledOnce();
  });

  it("header shows the ◆ marker when hasAnyOverride is true", () => {
    render(<NodeInspector {...baseProps} hasAnyOverride={true} />);
    // The override marker now lives only in the header (the old in-section
    // "◆" text on STYLE OVERRIDE is gone), so a single direct lookup is
    // unambiguous.
    const marker = screen.getByText("◆");
    expect(marker).toBeTruthy();
    expect(marker.getAttribute("title")).toBe("Manual overrides active");
  });

  it("header does NOT show ◆ when hasAnyOverride is false", () => {
    render(<NodeInspector {...baseProps} hasAnyOverride={false} />);
    expect(screen.queryByText("◆")).toBeNull();
  });

  it("size override: Reset link appears when a size override is set", () => {
    const overrides = { nodeSize: "xl" as const };
    render(<NodeInspector {...baseProps} overrides={overrides} hasAnyOverride={true} />);
    clickTab("Style");
    expect(screen.getAllByText("Reset").length).toBeGreaterThanOrEqual(1);
  });

  it("visibility override: Reset link appears when a visibility override is set", () => {
    const overrides = { nodeVisibility: "hidden" as const };
    render(<NodeInspector {...baseProps} overrides={overrides} hasAnyOverride={true} />);
    clickTab("Style");
    expect(screen.getAllByText("Reset").length).toBeGreaterThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------
// Tab strip — visibility rules
// ---------------------------------------------------------------------------

describe("NodeInspector — tab strip", () => {
  it("renders Data, System and Style tabs by default", () => {
    render(<NodeInspector {...baseProps} />);
    expect(screen.getByRole("tab", { name: "Data" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "System" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Style" })).toBeTruthy();
  });

  it("renders Aggregates tab when there is at least one numeric column", () => {
    render(<NodeInspector {...baseProps} />);
    expect(screen.getByRole("tab", { name: "Aggregates" })).toBeTruthy();
  });

  it("Trace tab is omitted when no node-property rules exist", () => {
    render(<NodeInspector {...baseProps} />);
    expect(screen.queryByRole("tab", { name: "Trace" })).toBeNull();
  });

  it("ensures the surrounding within() helper returns the header element with ◆", () => {
    // Sanity check that the header continues to expose the title and the
    // override marker as siblings under one parent. Future inspector
    // changes should keep this structural property.
    render(<NodeInspector {...baseProps} hasAnyOverride={true} />);
    const titleSpan = screen.getByText("A.core.rx");
    // Walk up to the header container (skipping the inner column wrapper).
    const headerRoot = titleSpan.closest("div")!.parentElement!;
    expect(within(headerRoot).getByText("◆")).toBeTruthy();
  });
});
