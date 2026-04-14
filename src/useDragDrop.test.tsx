// @vitest-environment jsdom

import { useEffect, useRef, useState } from "react";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Core } from "cytoscape";
import { defaultAppState, type AppState, type Graph } from "./graph";
import { MockCy, MockElement } from "./test-utils/mockCy";
import { useDragDrop } from "./useDragDrop";

function makeGraph(): Graph {
  return {
    nodes: [
      { id: "n1", label: "One", parent: null, sourceRowId: null, color: "#999", position: { x: 0, y: 0 }, annotation: true },
      { id: "n2", label: "Two", parent: null, sourceRowId: null, color: "#999", position: { x: 200, y: 0 }, annotation: true },
      { id: "n3", label: "Three", parent: null, sourceRowId: null, color: "#999", position: { x: 0, y: 120 }, annotation: true },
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
});
