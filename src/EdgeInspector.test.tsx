// @vitest-environment jsdom

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import EdgeInspector from "./EdgeInspector";
import type { BudaEdge, BudaNode } from "./graph";

afterEach(() => { cleanup(); });

const edge: BudaEdge = { id: "e1", source: "n1", target: "n2" };
const nA: BudaNode = { id: "n1", label: "Alpha", position: { x: 0, y: 0 }, parent: null, sourceRowId: null, annotation: true };
const nB: BudaNode = { id: "n2", label: "Beta",  position: { x: 0, y: 0 }, parent: null, sourceRowId: null, annotation: true };

describe("EdgeInspector", () => {
  it("renders the header with source → target labels", () => {
    render(
      <EdgeInspector edge={edge} sourceNode={nA} targetNode={nB}
        overrides={{}} hasAnyOverride={false}
        onSetOverride={vi.fn()} onClearOverride={vi.fn()} onClearAllOverrides={vi.fn()}
      />,
    );
    expect(screen.getByText(/Edge: Alpha → Beta/)).toBeTruthy();
  });

  it("falls back to endpoint ids when node objects are missing", () => {
    render(
      <EdgeInspector edge={edge} sourceNode={undefined} targetNode={undefined}
        overrides={{}} hasAnyOverride={false}
        onSetOverride={vi.fn()} onClearOverride={vi.fn()} onClearAllOverrides={vi.fn()}
      />,
    );
    expect(screen.getByText(/Edge: n1 → n2/)).toBeTruthy();
  });

  it("clicking a colour swatch fires onSetOverride('edgeColour', token)", () => {
    const onSet = vi.fn();
    render(
      <EdgeInspector edge={edge} sourceNode={nA} targetNode={nB}
        overrides={{}} hasAnyOverride={false}
        onSetOverride={onSet} onClearOverride={vi.fn()} onClearAllOverrides={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Override colour red" }));
    expect(onSet).toHaveBeenCalledWith("edgeColour", "red");
  });

  it("clicking a width button fires onSetOverride('edgeWidth', token)", () => {
    const onSet = vi.fn();
    render(
      <EdgeInspector edge={edge} sourceNode={nA} targetNode={nB}
        overrides={{}} hasAnyOverride={false}
        onSetOverride={onSet} onClearOverride={vi.fn()} onClearAllOverrides={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "thick" }));
    expect(onSet).toHaveBeenCalledWith("edgeWidth", "thick");
  });

  it("clicking a visibility button fires onSetOverride('edgeVisibility', token)", () => {
    const onSet = vi.fn();
    render(
      <EdgeInspector edge={edge} sourceNode={nA} targetNode={nB}
        overrides={{}} hasAnyOverride={false}
        onSetOverride={onSet} onClearOverride={vi.fn()} onClearAllOverrides={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "hidden" }));
    expect(onSet).toHaveBeenCalledWith("edgeVisibility", "hidden");
  });

  it("shows the ◆ marker and 'Reset all' button when an override exists", () => {
    render(
      <EdgeInspector edge={edge} sourceNode={nA} targetNode={nB}
        overrides={{ edgeColour: "red" }} hasAnyOverride={true}
        onSetOverride={vi.fn()} onClearOverride={vi.fn()} onClearAllOverrides={vi.fn()}
      />,
    );
    expect(screen.getByTitle("Manual overrides active")).toBeTruthy();
    expect(screen.getByLabelText("Reset all overrides")).toBeTruthy();
  });

  it("per-property Reset fires onClearOverride for the right property", () => {
    const onClear = vi.fn();
    render(
      <EdgeInspector edge={edge} sourceNode={nA} targetNode={nB}
        overrides={{ edgeColour: "red" }} hasAnyOverride={true}
        onSetOverride={vi.fn()} onClearOverride={onClear} onClearAllOverrides={vi.fn()}
      />,
    );
    // There are multiple "Reset" buttons — only the colour picker's is active
    // here because only edgeColour is in overrides. Click the first "Reset"
    // under the colour picker.
    const resets = screen.getAllByText("Reset");
    fireEvent.click(resets[0]);
    expect(onClear).toHaveBeenCalledWith("edgeColour");
  });

  it("'Reset all overrides' fires onClearAllOverrides", () => {
    const onClearAll = vi.fn();
    render(
      <EdgeInspector edge={edge} sourceNode={nA} targetNode={nB}
        overrides={{ edgeColour: "red", edgeWidth: "thick" }} hasAnyOverride={true}
        onSetOverride={vi.fn()} onClearOverride={vi.fn()} onClearAllOverrides={onClearAll}
      />,
    );
    fireEvent.click(screen.getByLabelText("Reset all overrides"));
    expect(onClearAll).toHaveBeenCalled();
  });

  it("current colour token highlights its swatch with the accent ring", () => {
    render(
      <EdgeInspector edge={edge} sourceNode={nA} targetNode={nB}
        overrides={{ edgeColour: "red" }} hasAnyOverride={true}
        onSetOverride={vi.fn()} onClearOverride={vi.fn()} onClearAllOverrides={vi.fn()}
      />,
    );
    const redSwatch = screen.getByRole("button", { name: "Override colour red" });
    // Assert the semantic "selected swatch" treatment — the accent ring
    // class — instead of the raw RGB value, which couples the test to
    // the design token swatch.
    expect(redSwatch.className).toMatch(/ring-\(--color-accent\)/);
  });
});
