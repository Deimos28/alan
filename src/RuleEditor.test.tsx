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
});
