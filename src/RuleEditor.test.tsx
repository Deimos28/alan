// @vitest-environment jsdom

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import RuleEditor from "./RuleEditor";
import type { StyleRule } from "./styling";
import type { Schema } from "./expr/types";

afterEach(() => { cleanup(); });

const schema: Schema = { owner: "string", calls: "number" };

function existingRule(overrides: Partial<StyleRule> = {}): StyleRule {
  return {
    id: "r1",
    predicate: "owner = 'platform'",
    property: "nodeColour",
    value: "slate",
    ...overrides,
  };
}

describe("RuleEditor", () => {
  it("New rule has empty predicate and default value", () => {
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(screen.getByText("New Rule")).toBeTruthy();
    const textarea = screen.getByLabelText<HTMLTextAreaElement>("Predicate");
    expect(textarea.value).toBe("");
  });

  it("Existing rule populates all fields", () => {
    render(
      <RuleEditor rule={existingRule()} property="nodeColour" schema={schema}
        onApply={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(screen.getByText("Edit Rule")).toBeTruthy();
    const textarea = screen.getByLabelText<HTMLTextAreaElement>("Predicate");
    expect(textarea.value).toBe("owner = 'platform'");
  });

  it("Apply calls onApply with the rule contents", () => {
    const onApply = vi.fn();
    render(
      <RuleEditor rule={existingRule()} property="nodeColour" schema={schema}
        onApply={onApply} onCancel={vi.fn()} />,
    );
    fireEvent.click(screen.getByText("Apply"));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({
      id: "r1",
      predicate: "owner = 'platform'",
      property: "nodeColour",
      value: "slate",
    }));
  });

  it("Apply on a new rule generates a fresh id", () => {
    const onApply = vi.fn();
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={onApply} onCancel={vi.fn()} />,
    );
    fireEvent.click(screen.getByText("Apply"));
    expect(onApply).toHaveBeenCalledTimes(1);
    const applied = onApply.mock.calls[0][0] as StyleRule;
    expect(typeof applied.id).toBe("string");
    expect(applied.id.length).toBeGreaterThan(0);
  });

  it("Cancel calls onCancel", () => {
    const onCancel = vi.fn();
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={vi.fn()} onCancel={onCancel} />,
    );
    fireEvent.click(screen.getByText("Cancel"));
    expect(onCancel).toHaveBeenCalled();
  });

  it("non-boolean predicate shows a type error on blur", () => {
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={vi.fn()} onCancel={vi.fn()} />,
    );
    const textarea = screen.getByLabelText("Predicate");
    fireEvent.change(textarea, { target: { value: "calls + 1" } });
    fireEvent.blur(textarea);
    expect(screen.getByText(/Expected boolean/i)).toBeTruthy();
  });

  it("Apply with an invalid predicate does not call onApply", () => {
    const onApply = vi.fn();
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={onApply} onCancel={vi.fn()} />,
    );
    const textarea = screen.getByLabelText("Predicate");
    fireEvent.change(textarea, { target: { value: "calls + 1" } });
    fireEvent.click(screen.getByText("Apply"));
    expect(onApply).not.toHaveBeenCalled();
  });

  it("Changing the target property resets the value to the property default", () => {
    render(
      <RuleEditor rule={existingRule()} property="nodeColour" schema={schema}
        onApply={vi.fn()} onCancel={vi.fn()} />,
    );
    const select = screen.getByDisplayValue("Node Colour");
    fireEvent.change(select, { target: { value: "nodeSize" } });
    // Size picker should now be rendered — 'm' (default) is highlighted.
    const mBtn = screen.getByRole("button", { name: "m" });
    expect(mBtn).toBeTruthy();
  });

  it("clicking a colour swatch updates the value applied on Apply", () => {
    const onApply = vi.fn();
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={onApply} onCancel={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "red" }));
    fireEvent.click(screen.getByText("Apply"));
    expect((onApply.mock.calls[0][0] as StyleRule).value).toBe("red");
  });

  it("empty predicate is allowed (never-fires rule)", () => {
    const onApply = vi.fn();
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={onApply} onCancel={vi.fn()} />,
    );
    fireEvent.click(screen.getByText("Apply"));
    expect(onApply).toHaveBeenCalled();
    expect((onApply.mock.calls[0][0] as StyleRule).predicate).toBe("");
  });

  // ----- Value-picker coverage for each property -----

  it("nodeSize: renders the SizePicker and clicking 'l' updates the applied value", () => {
    const onApply = vi.fn();
    render(
      <RuleEditor rule={null} property="nodeSize" schema={schema}
        onApply={onApply} onCancel={vi.fn()} />,
    );
    // Default value for nodeSize is 'm' — clicking 'l' selects it
    fireEvent.click(screen.getByRole("button", { name: "l" }));
    fireEvent.click(screen.getByText("Apply"));
    expect((onApply.mock.calls[0][0] as StyleRule).value).toBe("l");
  });

  it("nodeVisibility: renders the VisPicker and clicking 'hidden' updates the value", () => {
    const onApply = vi.fn();
    render(
      <RuleEditor rule={null} property="nodeVisibility" schema={schema}
        onApply={onApply} onCancel={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "hidden" }));
    fireEvent.click(screen.getByText("Apply"));
    expect((onApply.mock.calls[0][0] as StyleRule).value).toBe("hidden");
  });

  it("nodeVisibility default value is 'visible'", () => {
    const onApply = vi.fn();
    render(
      <RuleEditor rule={null} property="nodeVisibility" schema={schema}
        onApply={onApply} onCancel={vi.fn()} />,
    );
    fireEvent.click(screen.getByText("Apply"));
    expect((onApply.mock.calls[0][0] as StyleRule).value).toBe("visible");
  });

  // ----- Predicate validation error paths -----

  it("parse error in predicate is surfaced as an error message on blur", () => {
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={vi.fn()} onCancel={vi.fn()} />,
    );
    const textarea = screen.getByLabelText<HTMLTextAreaElement>("Predicate");
    // Unterminated string literal — triggers a ParseError
    fireEvent.change(textarea, { target: { value: "owner = 'plat" } });
    fireEvent.blur(textarea);
    // The ParseError message from the expression parser is displayed verbatim.
    expect(screen.getByText(/Unterminated string literal/i)).toBeTruthy();
  });

  // ----- System variables and aggregates in predicates -----

  it("predicate using @depth and @child_count type-checks without 'Unknown column'", () => {
    const onApply = vi.fn();
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={onApply} onCancel={vi.fn()} />,
    );
    const textarea = screen.getByLabelText<HTMLTextAreaElement>("Predicate");
    fireEvent.change(textarea, { target: { value: "@depth = 0 AND @child_count > 1" } });
    fireEvent.blur(textarea);
    // No "Unknown column" error surfaced
    expect(screen.queryByText(/Unknown column/)).toBeNull();
    fireEvent.click(screen.getByText("Apply"));
    expect(onApply).toHaveBeenCalled();
  });

  it("predicate using @is_leaf is accepted as boolean", () => {
    const onApply = vi.fn();
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={onApply} onCancel={vi.fn()} />,
    );
    const textarea = screen.getByLabelText<HTMLTextAreaElement>("Predicate");
    fireEvent.change(textarea, { target: { value: "@is_leaf" } });
    fireEvent.click(screen.getByText("Apply"));
    expect(onApply).toHaveBeenCalled();
  });

  it("predicate using SUM(col) type-checks as number and compares to a threshold", () => {
    const onApply = vi.fn();
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={onApply} onCancel={vi.fn()} />,
    );
    const textarea = screen.getByLabelText<HTMLTextAreaElement>("Predicate");
    fireEvent.change(textarea, { target: { value: "SUM(calls) > 1000" } });
    fireEvent.blur(textarea);
    expect(screen.queryByText(/Unknown function/)).toBeNull();
    expect(screen.queryByText(/Expected boolean/)).toBeNull();
    fireEvent.click(screen.getByText("Apply"));
    expect(onApply).toHaveBeenCalled();
  });

  it("COUNT accepts any column type (not only numeric)", () => {
    const onApply = vi.fn();
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={onApply} onCancel={vi.fn()} />,
    );
    const textarea = screen.getByLabelText<HTMLTextAreaElement>("Predicate");
    fireEvent.change(textarea, { target: { value: "COUNT(owner) > 0" } });
    fireEvent.blur(textarea);
    expect(screen.queryByText(/Aggregate expects a number/)).toBeNull();
    fireEvent.click(screen.getByText("Apply"));
    expect(onApply).toHaveBeenCalled();
  });

  it("SUM of a string column is a type error", () => {
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={vi.fn()} onCancel={vi.fn()} />,
    );
    const textarea = screen.getByLabelText<HTMLTextAreaElement>("Predicate");
    fireEvent.change(textarea, { target: { value: "SUM(owner) > 0" } });
    fireEvent.blur(textarea);
    expect(screen.getByText(/Aggregate expects a number column/)).toBeTruthy();
  });

  // ----- Phase 5: edge-rule authoring -----

  it("edgeColour: property picker offers the edge options", () => {
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={vi.fn()} onCancel={vi.fn()} />,
    );
    const select = screen.getByDisplayValue("Node Colour");
    const values = Array.from((select as HTMLSelectElement).options).map(o => o.value);
    expect(values).toContain("edgeColour");
    expect(values).toContain("edgeWidth");
    expect(values).toContain("edgeVisibility");
  });

  it("edgeWidth: renders the WidthPicker with 'medium' as the default", () => {
    const onApply = vi.fn();
    render(
      <RuleEditor rule={null} property="edgeWidth" schema={schema}
        onApply={onApply} onCancel={vi.fn()} />,
    );
    // Width tokens rendered as buttons — medium should be clickable.
    expect(screen.getByRole("button", { name: "hairline" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "thick" })).toBeTruthy();
    fireEvent.click(screen.getByText("Apply"));
    expect((onApply.mock.calls[0][0] as StyleRule).value).toBe("medium");
  });

  it("edgeWidth: clicking a width token updates the applied value", () => {
    const onApply = vi.fn();
    render(
      <RuleEditor rule={null} property="edgeWidth" schema={schema}
        onApply={onApply} onCancel={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "heavy" }));
    fireEvent.click(screen.getByText("Apply"));
    expect((onApply.mock.calls[0][0] as StyleRule).value).toBe("heavy");
  });

  it("edgeColour: predicate 'a.owner = b.owner' typechecks without 'Unknown column'", () => {
    const onApply = vi.fn();
    render(
      <RuleEditor rule={null} property="edgeColour" schema={schema}
        onApply={onApply} onCancel={vi.fn()} />,
    );
    const textarea = screen.getByLabelText<HTMLTextAreaElement>("Predicate");
    fireEvent.change(textarea, { target: { value: "a.owner = b.owner" } });
    fireEvent.blur(textarea);
    expect(screen.queryByText(/Unknown column/)).toBeNull();
    fireEvent.click(screen.getByText("Apply"));
    expect(onApply).toHaveBeenCalled();
  });

  it("edgeColour: shows the a./b. hint", () => {
    render(
      <RuleEditor rule={null} property="edgeColour" schema={schema}
        onApply={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(screen.queryByText(/Edge predicates refer to endpoints/)).toBeTruthy();
  });

  it("nodeColour: does NOT show the a./b. hint", () => {
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(screen.queryByText(/Edge predicates refer to endpoints/)).toBeNull();
  });

  it("edgeColour: prefixed aggregate 'a.SUM(calls) > 0' typechecks", () => {
    render(
      <RuleEditor rule={null} property="edgeColour" schema={schema}
        onApply={vi.fn()} onCancel={vi.fn()} />,
    );
    const textarea = screen.getByLabelText<HTMLTextAreaElement>("Predicate");
    fireEvent.change(textarea, { target: { value: "a.SUM(calls) > 0" } });
    fireEvent.blur(textarea);
    expect(screen.queryByText(/Unknown function/)).toBeNull();
    expect(screen.queryByText(/Unknown column/)).toBeNull();
  });

  it("editing the predicate after a blur-error clears the visible error on change", () => {
    render(
      <RuleEditor rule={null} property="nodeColour" schema={schema}
        onApply={vi.fn()} onCancel={vi.fn()} />,
    );
    const textarea = screen.getByLabelText<HTMLTextAreaElement>("Predicate");
    fireEvent.change(textarea, { target: { value: "calls + 1" } });
    fireEvent.blur(textarea);
    expect(screen.queryByText(/Expected boolean/)).toBeTruthy();
    fireEvent.change(textarea, { target: { value: "calls > 0" } });
    // onChange clears predicateError immediately — no longer rendered
    expect(screen.queryByText(/Expected boolean/)).toBeNull();
  });
});
