// @vitest-environment jsdom

import { useEffect, useRef, useState } from "react";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Core } from "cytoscape";
import { defaultAppState, type AppState, type Graph } from "./graph";
import { MockCy, MockElement } from "./test-utils/mockCy";
import { useDragDrop } from "./useDragDrop";

function makeGraph(): Graph {
  return {
    nodes: [
      { id: "n1", label: "One", parent: null, sourceRowId: null, position: { x: 0, y: 0 }, annotation: true },
      { id: "n2", label: "Two", parent: null, sourceRowId: null, position: { x: 200, y: 0 }, annotation: true },
      { id: "n3", label: "Three", parent: null, sourceRowId: null, position: { x: 0, y: 120 }, annotation: true },
    ],
    edges: [],
    nextId: 4,
  };
}

function useDragDropHarness(cy: MockCy) {
  const [graph, setGraph] = useState<Graph>(makeGraph);
  const [appState, setAppState] = useState<AppState>(() => ({
    ...defaultAppState(),
    selected: new Set(["n1", "n3"]),
  }));
  const [isDragging, setIsDragging] = useState(false);
  const graphRef = useRef(graph);
  const appStateRef = useRef(appState);

  useEffect(() => {
    graphRef.current = graph;
  }, [graph]);

  useEffect(() => {
    appStateRef.current = appState;
  }, [appState]);

  useDragDrop({
    cy: cy as unknown as Core,
    graphRef,
    appStateRef,
    setGraph,
    setAppState,
    setIsDragging,
  });

  return { graph, appState, isDragging };
}

describe("useDragDrop", () => {
  it("clears selection on drag start, highlights the drop target, and reparents on dragfree", async () => {
    const cy = new MockCy();
    const n1 = new MockElement("n1");
    n1.position({ x: 50, y: 60 });
    n1.setBoundingBox({ x1: 40, y1: 50, x2: 80, y2: 90 });
    cy.registerElement(n1);

    const n2 = new MockElement("n2");
    n2.position({ x: 220, y: 20 });
    n2.setBoundingBox({ x1: 30, y1: 40, x2: 90, y2: 110 });
    cy.registerElement(n2);

    const n3 = new MockElement("n3");
    n3.position({ x: 70, y: 180 });
    n3.setBoundingBox({ x1: 300, y1: 300, x2: 360, y2: 360 });
    cy.registerElement(n3);

    const { result } = renderHook(() => useDragDropHarness(cy));

    await act(async () => {
      cy.trigger("drag", { target: n1, originalEvent: {} });
    });

    expect(result.current.isDragging).toBe(true);
    expect(result.current.appState.selected).toEqual(new Set());
    expect(cy.getElementById("n2").hasClass("cy-drop-target")).toBe(true);

    await act(async () => {
      cy.trigger("dragfree", { target: n1, originalEvent: {} });
    });

    expect(result.current.isDragging).toBe(false);
    expect(result.current.appState.selected).toEqual(new Set());
    expect(result.current.graph.nodes.find((node) => node.id === "n1")?.parent).toBe("n2");
    expect(result.current.graph.nodes.find((node) => node.id === "n1")?.position).toEqual({ x: 50, y: 60 });
    expect(result.current.graph.nodes.find((node) => node.id === "n3")?.position).toEqual({ x: 70, y: 180 });
    expect(cy.getElementById("n2").hasClass("cy-drop-target")).toBe(false);
    expect(n3.position()).toEqual({ x: 70, y: 180 });
  });

  it("grabify sets isDragging", async () => {
    const cy = new MockCy();
    const n1 = new MockElement("n1");
    cy.registerElement(n1);
    const { result } = renderHook(() => useDragDropHarness(cy));

    await act(async () => {
      cy.trigger("grabify", { target: n1, originalEvent: {} });
    });

    expect(result.current.isDragging).toBe(true);
  });

  it("excludes child nodes of the dragged parent from drop targets", async () => {
    const cy = new MockCy();

    // n1 is the parent being dragged; n2 is its child.
    // n2 must be excluded from drop targets (child-exclusion while-loop, lines 75-76).
    const n1 = new MockElement("n1");
    n1.position({ x: 50, y: 50 });
    // Bounding box overlaps n2 — but n2 must be excluded, so the drop target stays null.
    n1.setBoundingBox({ x1: 20, y1: 20, x2: 80, y2: 80 });

    const n2 = new MockElement("n2");
    n2.position({ x: 60, y: 60 });
    n2.setBoundingBox({ x1: 30, y1: 30, x2: 70, y2: 70 });

    const n3 = new MockElement("n3");
    n3.position({ x: 500, y: 500 });
    n3.setBoundingBox({ x1: 450, y1: 450, x2: 550, y2: 550 });

    cy.registerElements([n1, n2, n3]);

    const graphWithChild: Graph = {
      nodes: [
        { id: "n1", label: "One",   parent: null, sourceRowId: null, position: { x: 50, y: 50 },   annotation: true },
        { id: "n2", label: "Two",   parent: "n1", sourceRowId: null, position: { x: 60, y: 60 },   annotation: true },
        { id: "n3", label: "Three", parent: null, sourceRowId: null, position: { x: 500, y: 500 }, annotation: true },
      ],
      edges: [],
      nextId: 4,
    };

    function useHarness() {
      const [graph, setGraph] = useState<Graph>(graphWithChild);
      const [appState, setAppState] = useState<AppState>({
        ...defaultAppState(),
        selected: new Set(["n1"]), // n1 selected and being dragged
      });
      const [isDragging, setIsDragging] = useState(false);
      const graphRef = useRef(graph);
      const appStateRef = useRef(appState);
      useEffect(() => { graphRef.current = graph; }, [graph]);
      useEffect(() => { appStateRef.current = appState; }, [appState]);
      useDragDrop({ cy: cy as unknown as Core, graphRef, appStateRef, setGraph, setAppState, setIsDragging });
      return { graph, appState, isDragging };
    }

    renderHook(useHarness);

    await act(async () => {
      cy.trigger("drag", { target: n1, originalEvent: {} });
    });

    // n2 is n1's child — excluded by the child-propagation loop, so never highlighted
    expect(n2.hasClass("cy-drop-target")).toBe(false);
    // n3 is far away — not a target either
    expect(n3.hasClass("cy-drop-target")).toBe(false);
  });

  it("excludes ancestor nodes of a dragged child from drop targets", async () => {
    const cy = new MockCy();

    // n2's parent is n1. Dragging n2 should exclude n1 from drop targets
    // (ancestor-exclusion while-loop, lines 85-86).
    const n1 = new MockElement("n1");
    n1.position({ x: 50, y: 50 });
    n1.setBoundingBox({ x1: 20, y1: 20, x2: 80, y2: 80 }); // overlaps n2's drag bbox

    const n2 = new MockElement("n2");
    n2.position({ x: 50, y: 50 });
    n2.setBoundingBox({ x1: 30, y1: 30, x2: 70, y2: 70 });

    const n3 = new MockElement("n3");
    n3.position({ x: 500, y: 500 });
    n3.setBoundingBox({ x1: 450, y1: 450, x2: 550, y2: 550 });

    cy.registerElements([n1, n2, n3]);

    const graphWithChild: Graph = {
      nodes: [
        { id: "n1", label: "One",   parent: null, sourceRowId: null, position: { x: 50, y: 50 },   annotation: true },
        { id: "n2", label: "Two",   parent: "n1", sourceRowId: null, position: { x: 50, y: 50 },   annotation: true },
        { id: "n3", label: "Three", parent: null, sourceRowId: null, position: { x: 500, y: 500 }, annotation: true },
      ],
      edges: [],
      nextId: 4,
    };

    function useHarness() {
      const [graph, setGraph] = useState<Graph>(graphWithChild);
      const [appState, setAppState] = useState<AppState>({
        ...defaultAppState(),
        selected: new Set(["n2"]),
      });
      const [isDragging, setIsDragging] = useState(false);
      const graphRef = useRef(graph);
      const appStateRef = useRef(appState);
      useEffect(() => { graphRef.current = graph; }, [graph]);
      useEffect(() => { appStateRef.current = appState; }, [appState]);
      useDragDrop({ cy: cy as unknown as Core, graphRef, appStateRef, setGraph, setAppState, setIsDragging });
      return { graph, appState, isDragging };
    }

    renderHook(useHarness);

    await act(async () => {
      cy.trigger("drag", { target: n2, originalEvent: {} });
    });

    // n1 is n2's ancestor — must be excluded even though its bbox overlaps n2's
    expect(n1.hasClass("cy-drop-target")).toBe(false);
  });

  it("re-dragging over the same target does not reset the blink interval", async () => {
    const cy = new MockCy();
    const n1 = new MockElement("n1");
    n1.position({ x: 50, y: 60 });
    n1.setBoundingBox({ x1: 40, y1: 50, x2: 80, y2: 90 });
    cy.registerElement(n1);

    const n2 = new MockElement("n2");
    n2.position({ x: 220, y: 20 });
    n2.setBoundingBox({ x1: 30, y1: 40, x2: 90, y2: 110 });
    cy.registerElement(n2);

    renderHook(() => useDragDropHarness(cy));

    // First drag: n2 becomes drop target
    await act(async () => { cy.trigger("drag", { target: n1, originalEvent: {} }); });
    expect(n2.hasClass("cy-drop-target")).toBe(true);

    // Second drag over the same target: early-return branch (newTargetId === dropTargetId)
    await act(async () => { cy.trigger("drag", { target: n1, originalEvent: {} }); });
    // Class must still be present — the early return did not clear it
    expect(n2.hasClass("cy-drop-target")).toBe(true);
  });

  it("blink interval toggles cy-drop-target class on the hovered node", async () => {
    vi.useFakeTimers();
    try {
      const cy = new MockCy();
      const n1 = new MockElement("n1");
      n1.position({ x: 50, y: 60 });
      n1.setBoundingBox({ x1: 40, y1: 50, x2: 80, y2: 90 });
      cy.registerElement(n1);

      const n2 = new MockElement("n2");
      n2.position({ x: 220, y: 20 });
      n2.setBoundingBox({ x1: 30, y1: 40, x2: 90, y2: 110 });
      cy.registerElement(n2);

      renderHook(() => useDragDropHarness(cy));

      // First drag: n2 becomes drop target; class added immediately, blink starts
      await act(async () => {
        cy.trigger("drag", { target: n1, originalEvent: {} });
      });
      expect(n2.hasClass("cy-drop-target")).toBe(true);

      // After one blink interval (120 ms): blinkOn → false → class removed
      await act(async () => { vi.advanceTimersByTime(120); });
      expect(n2.hasClass("cy-drop-target")).toBe(false);

      // After another blink interval (240 ms total): blinkOn → true → class added back
      await act(async () => { vi.advanceTimersByTime(120); });
      expect(n2.hasClass("cy-drop-target")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears the drop target after 200 ms when drag moves to empty canvas", async () => {
    vi.useFakeTimers();
    try {
      const cy = new MockCy();
      const n1 = new MockElement("n1");
      n1.position({ x: 50, y: 60 });
      n1.setBoundingBox({ x1: 40, y1: 50, x2: 80, y2: 90 });
      cy.registerElement(n1);

      const n2 = new MockElement("n2");
      n2.position({ x: 220, y: 20 });
      n2.setBoundingBox({ x1: 30, y1: 40, x2: 90, y2: 110 });
      cy.registerElement(n2);

      renderHook(() => useDragDropHarness(cy));

      // Drag n1 over n2 → n2 highlighted
      await act(async () => {
        cy.trigger("drag", { target: n1, originalEvent: {} });
      });
      expect(n2.hasClass("cy-drop-target")).toBe(true);

      // Move n1 far away so subsequent drag event finds no target
      n1.setBoundingBox({ x1: 500, y1: 500, x2: 560, y2: 560 });
      await act(async () => {
        cy.trigger("drag", { target: n1, originalEvent: {} });
      });

      // Clear-drop timer is now armed (200 ms). Advance past it.
      await act(async () => { vi.advanceTimersByTime(201); });
      expect(n2.hasClass("cy-drop-target")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
