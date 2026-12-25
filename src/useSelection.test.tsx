// @vitest-environment jsdom

import { useState } from "react";
import { act, fireEvent, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Core } from "cytoscape";
import { defaultAppState, emptyGraph, type AppState, type Graph } from "./graph";
import { MockCy, MockElement } from "./test-utils/mockCy";
import { useSelection } from "./useSelection";

function useSelectionHarness(cy: MockCy) {
  const [graph, setGraph] = useState<Graph>(emptyGraph);
  const [appState, setAppState] = useState<AppState>(defaultAppState);

  useSelection({
    cy: cy as unknown as Core,
    setGraph,
    setAppState,
  });

  return { graph, appState };
}

describe("useSelection", () => {
  it("selects nodes, adds with Shift, and clears on background tap", async () => {
    const cy = new MockCy();
    const n1 = cy.registerElement(new MockElement("n1"));
    const n2 = cy.registerElement(new MockElement("n2"));
    const { result } = renderHook(() => useSelectionHarness(cy));

    await act(async () => {
      cy.trigger("tap", { target: n1, originalEvent: {} });
    });
    expect(result.current.appState.selected).toEqual(new Set(["n1"]));

    await act(async () => {
      cy.trigger("tap", { target: n2, originalEvent: { shiftKey: true } });
    });
    expect(result.current.appState.selected).toEqual(new Set(["n1", "n2"]));

    await act(async () => {
      cy.trigger("tap", { target: cy, originalEvent: {}, position: { x: 10, y: 20 } });
    });
    expect(result.current.appState.selected).toEqual(new Set());
  });

  it("toggles collapse, hover state, and box selection", async () => {
    const cy = new MockCy();
    const n1 = cy.registerElement(new MockElement("n1"));
    const n2 = cy.registerElement(new MockElement("n2"));
    const { result } = renderHook(() => useSelectionHarness(cy));

    await act(async () => {
      cy.trigger("dbltap", { target: n1, originalEvent: {} });
    });
    expect(result.current.appState.collapsed).toEqual(new Set(["n1"]));

    await act(async () => {
      cy.trigger("mouseover", { target: n2, originalEvent: {} });
    });
    expect(result.current.appState.hoveredId).toBe("n2");

    await act(async () => {
      cy.trigger("mouseout", { target: n2, originalEvent: {} });
    });
    expect(result.current.appState.hoveredId).toBeNull();

    act(() => {
      fireEvent.keyDown(window, { key: "Shift" });
    });
    expect(cy.boxSelectionEnabled()).toBe(true);
    expect(cy.userPanningEnabled()).toBe(false);

    cy.setSelectedIds(["n1", "n2"]);
    act(() => {
      fireEvent.keyUp(window, { key: "Shift" });
    });
    expect(cy.boxSelectionEnabled()).toBe(false);
    expect(cy.userPanningEnabled()).toBe(true);
    expect(result.current.appState.selected).toEqual(new Set(["n1", "n2"]));
  });

  it("box selection keeps selected elements that are not on the canvas", async () => {
    // Cytoscape holds visible elements only. "hidden" is selected (by the
    // tree or a search) but sits under a collapsed container, so it cannot
    // be read back from Cytoscape when the box is released.
    const cy = new MockCy();
    const n1 = cy.registerElement(new MockElement("n1"));
    cy.registerElement(new MockElement("n2"));
    const { result } = renderHook(() => useSelectionHarness(cy));

    await act(async () => {
      cy.trigger("tap", { target: n1, originalEvent: {} });
      cy.trigger("tap", { target: new MockElement("hidden"), originalEvent: { shiftKey: true } });
    });
    expect(result.current.appState.selected).toEqual(new Set(["n1", "hidden"]));

    act(() => { fireEvent.keyDown(window, { key: "Shift" }); });
    cy.setSelectedIds(["n1", "n2"]);
    act(() => { fireEvent.keyUp(window, { key: "Shift" }); });

    expect(result.current.appState.selected).toEqual(new Set(["n1", "n2", "hidden"]));
  });
});
