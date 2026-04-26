// @vitest-environment jsdom

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import RulesPanel from "./RulesPanel";
import { emptyViewRuleSets } from "./styling";
import type { StyleRule } from "./styling";

afterEach(() => { cleanup(); });

function ruleSets(nodeColour: StyleRule[] = [], nodeSize: StyleRule[] = []) {
  return { ...emptyViewRuleSets(), nodeColour, nodeSize };
}

describe("RulesPanel", () => {
  it("shows 'No rules yet' placeholder when empty", () => {
    render(
      <RulesPanel
        ruleSets={emptyViewRuleSets()}
        selectedRuleId={null}
        onSelectRule={vi.fn()}
        onAddRule={vi.fn()}
        onDeleteRule={vi.fn()}
        onMoveRule={vi.fn()}
      />,
    );
    expect(screen.getByText(/No rules yet/)).toBeTruthy();
  });

  it("renders one row per rule across properties", () => {
    const rs = ruleSets(
      [{ id: "r1", predicate: "TRUE", property: "nodeColour", value: "red" }],
      [{ id: "r2", predicate: "@is_leaf", property: "nodeSize", value: "xl" }],
    );
    render(
      <RulesPanel
        ruleSets={rs}
        selectedRuleId={null}
        onSelectRule={vi.fn()}
        onAddRule={vi.fn()}
        onDeleteRule={vi.fn()}
        onMoveRule={vi.fn()}
      />,
    );
    expect(screen.getByTestId("rule-row-r1")).toBeTruthy();
    expect(screen.getByTestId("rule-row-r2")).toBeTruthy();
  });

  it("clicking a row invokes onSelectRule with id + property", () => {
    const onSelect = vi.fn();
    const rs = ruleSets([{ id: "r1", predicate: "TRUE", property: "nodeColour", value: "red" }]);
    render(
      <RulesPanel
        ruleSets={rs}
        selectedRuleId={null}
        onSelectRule={onSelect}
        onAddRule={vi.fn()}
        onDeleteRule={vi.fn()}
        onMoveRule={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId("rule-row-r1"));
    expect(onSelect).toHaveBeenCalledWith("r1", "nodeColour");
  });

  it("changing the Add dropdown invokes onAddRule for the chosen property", () => {
    const onAdd = vi.fn();
    render(
      <RulesPanel
        ruleSets={emptyViewRuleSets()}
        selectedRuleId={null}
        onSelectRule={vi.fn()}
        onAddRule={onAdd}
        onDeleteRule={vi.fn()}
        onMoveRule={vi.fn()}
      />,
    );
    const select = screen.getByLabelText("Add rule");
    fireEvent.change(select, { target: { value: "nodeSize" } });
    expect(onAdd).toHaveBeenCalledWith("nodeSize");
  });

  it("delete (×) calls onDeleteRule", () => {
    const onDelete = vi.fn();
    const rs = ruleSets([{ id: "r1", predicate: "TRUE", property: "nodeColour", value: "red" }]);
    render(
      <RulesPanel
        ruleSets={rs}
        selectedRuleId={null}
        onSelectRule={vi.fn()}
        onAddRule={vi.fn()}
        onDeleteRule={onDelete}
        onMoveRule={vi.fn()}
      />,
    );
    const row = screen.getByTestId("rule-row-r1");
    const deleteBtn = row.querySelector("button[aria-label='Delete rule']") as HTMLButtonElement;
    fireEvent.click(deleteBtn);
    expect(onDelete).toHaveBeenCalledWith("r1", "nodeColour");
  });

  it("move up / move down call onMoveRule with direction", () => {
    const onMove = vi.fn();
    const rs = ruleSets([
      { id: "a", predicate: "TRUE", property: "nodeColour", value: "red" },
      { id: "b", predicate: "TRUE", property: "nodeColour", value: "blue" },
    ]);
    render(
      <RulesPanel
        ruleSets={rs}
        selectedRuleId={null}
        onSelectRule={vi.fn()}
        onAddRule={vi.fn()}
        onDeleteRule={vi.fn()}
        onMoveRule={onMove}
      />,
    );
    const rowB = screen.getByTestId("rule-row-b");
    fireEvent.click(rowB.querySelector("button[aria-label='Move rule up']") as HTMLButtonElement);
    expect(onMove).toHaveBeenCalledWith("b", "nodeColour", "up");

    const rowA = screen.getByTestId("rule-row-a");
    fireEvent.click(rowA.querySelector("button[aria-label='Move rule down']") as HTMLButtonElement);
    expect(onMove).toHaveBeenCalledWith("a", "nodeColour", "down");
  });

  it("move up is disabled for first rule, move down disabled for last", () => {
    const rs = ruleSets([
      { id: "a", predicate: "TRUE", property: "nodeColour", value: "red" },
      { id: "b", predicate: "TRUE", property: "nodeColour", value: "blue" },
    ]);
    render(
      <RulesPanel
        ruleSets={rs}
        selectedRuleId={null}
        onSelectRule={vi.fn()}
        onAddRule={vi.fn()}
        onDeleteRule={vi.fn()}
        onMoveRule={vi.fn()}
      />,
    );
    const rowA = screen.getByTestId("rule-row-a");
    const rowB = screen.getByTestId("rule-row-b");
    expect((rowA.querySelector("button[aria-label='Move rule up']") as HTMLButtonElement).disabled).toBe(true);
    expect((rowB.querySelector("button[aria-label='Move rule down']") as HTMLButtonElement).disabled).toBe(true);
  });

  it("offers edge properties in the Add dropdown (Phase 5)", () => {
    render(
      <RulesPanel
        ruleSets={emptyViewRuleSets()}
        selectedRuleId={null}
        onSelectRule={vi.fn()}
        onAddRule={vi.fn()}
        onDeleteRule={vi.fn()}
        onMoveRule={vi.fn()}
      />,
    );
    const select = screen.getByLabelText("Add rule");
    const values = Array.from((select as HTMLSelectElement).options).map(o => o.value);
    expect(values).toContain("edgeColour");
    expect(values).toContain("edgeWidth");
    expect(values).toContain("edgeVisibility");
  });

  it("Add dropdown forwards an edge property to onAddRule", () => {
    const onAdd = vi.fn();
    render(
      <RulesPanel
        ruleSets={emptyViewRuleSets()}
        selectedRuleId={null}
        onSelectRule={vi.fn()}
        onAddRule={onAdd}
        onDeleteRule={vi.fn()}
        onMoveRule={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText("Add rule"), { target: { value: "edgeColour" } });
    expect(onAdd).toHaveBeenCalledWith("edgeColour");
  });

  it("highlights the selected rule", () => {
    const rs = ruleSets([{ id: "r1", predicate: "TRUE", property: "nodeColour", value: "red" }]);
    render(
      <RulesPanel
        ruleSets={rs}
        selectedRuleId="r1"
        onSelectRule={vi.fn()}
        onAddRule={vi.fn()}
        onDeleteRule={vi.fn()}
        onMoveRule={vi.fn()}
      />,
    );
    // Assert the semantic "this row is selected" affordance — the row carries
    // the accent left-border + tinted background classes — rather than the
    // raw RGB value, which couples the test to the design token swatch.
    const row = screen.getByTestId("rule-row-r1");
    expect(row.className).toMatch(/border-l-\(--color-accent\)/);
    expect(row.className).toMatch(/bg-\(--color-panel-active\)/);
  });

  // -------------------------------------------------------------------------
  // Stage 3 additions — match counter, overridden badge, hover handlers
  // -------------------------------------------------------------------------

  it("renders 'matches N' for each rule when ruleStats is provided", () => {
    const rs = ruleSets(
      [{ id: "r1", predicate: "TRUE", property: "nodeColour", value: "red" }],
      [{ id: "r2", predicate: "@is_leaf", property: "nodeSize", value: "xl" }],
    );
    const ruleStats = {
      matches: new Map([
        ["r1", new Set(["n1", "n2", "n3"])],
        ["r2", new Set(["n4"])],
      ]),
      wins: new Map([
        ["r1", new Set(["n1", "n2", "n3"])],
        ["r2", new Set(["n4"])],
      ]),
    };
    render(
      <RulesPanel
        ruleSets={rs}
        selectedRuleId={null}
        ruleStats={ruleStats}
        onSelectRule={vi.fn()}
        onAddRule={vi.fn()}
        onDeleteRule={vi.fn()}
        onMoveRule={vi.fn()}
      />,
    );
    expect(screen.getByTestId("rule-matches-r1").textContent).toBe("3");
    expect(screen.getByTestId("rule-matches-r2").textContent).toBe("1");
  });

  it("shows the overridden ◆ badge on rules that match elements but never win the cascade", () => {
    const rs = ruleSets([
      { id: "r1", predicate: "TRUE", property: "nodeColour", value: "red"  },
      { id: "r2", predicate: "TRUE", property: "nodeColour", value: "blue" },
    ]);
    // r1 fires for both nodes but is overridden by r2 every time.
    const ruleStats = {
      matches: new Map([
        ["r1", new Set(["n1", "n2"])],
        ["r2", new Set(["n1", "n2"])],
      ]),
      wins: new Map([
        // r1 wins on no element; r2 wins on both.
        ["r2", new Set(["n1", "n2"])],
      ]),
    };
    render(
      <RulesPanel
        ruleSets={rs}
        selectedRuleId={null}
        ruleStats={ruleStats}
        onSelectRule={vi.fn()}
        onAddRule={vi.fn()}
        onDeleteRule={vi.fn()}
        onMoveRule={vi.fn()}
      />,
    );
    expect(screen.getByTestId("rule-overridden-r1")).toBeTruthy();
    expect(screen.queryByTestId("rule-overridden-r2")).toBeNull();
  });

  it("does NOT show the overridden badge on a rule with zero matches (it's not 'overridden', it just doesn't fire)", () => {
    const rs = ruleSets([
      { id: "r1", predicate: "FALSE", property: "nodeColour", value: "red" },
    ]);
    const ruleStats = { matches: new Map(), wins: new Map() };
    render(
      <RulesPanel
        ruleSets={rs}
        selectedRuleId={null}
        ruleStats={ruleStats}
        onSelectRule={vi.fn()}
        onAddRule={vi.fn()}
        onDeleteRule={vi.fn()}
        onMoveRule={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("rule-overridden-r1")).toBeNull();
    expect(screen.getByTestId("rule-matches-r1").textContent).toBe("0");
  });

  it("hover handlers fire onHoverRule(id) on mouseenter and onUnhoverRule() on mouseleave", () => {
    const rs = ruleSets([{ id: "r1", predicate: "TRUE", property: "nodeColour", value: "red" }]);
    const onHover = vi.fn();
    const onUnhover = vi.fn();
    render(
      <RulesPanel
        ruleSets={rs}
        selectedRuleId={null}
        onSelectRule={vi.fn()}
        onAddRule={vi.fn()}
        onDeleteRule={vi.fn()}
        onMoveRule={vi.fn()}
        onHoverRule={onHover}
        onUnhoverRule={onUnhover}
      />,
    );
    const row = screen.getByTestId("rule-row-r1");
    fireEvent.mouseEnter(row);
    expect(onHover).toHaveBeenCalledWith("r1");
    fireEvent.mouseLeave(row);
    expect(onUnhover).toHaveBeenCalledOnce();
  });

  it("renders matches as 0 when ruleStats is omitted (e.g. before the first pipeline run)", () => {
    const rs = ruleSets([{ id: "r1", predicate: "TRUE", property: "nodeColour", value: "red" }]);
    render(
      <RulesPanel
        ruleSets={rs}
        selectedRuleId={null}
        onSelectRule={vi.fn()}
        onAddRule={vi.fn()}
        onDeleteRule={vi.fn()}
        onMoveRule={vi.fn()}
      />,
    );
    expect(screen.getByTestId("rule-matches-r1").textContent).toBe("0");
  });
});
