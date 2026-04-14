// @vitest-environment jsdom

import { useEffect, useRef, useState } from "react";
import { act, fireEvent, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Core } from "cytoscape";
import { defaultAppState, type AppState, type Graph } from "./graph";
import { MockCy } from "./test-utils/mockCy";
import { useKeyboard } from "./useKeyboard";

function makeGraph(): Graph {
  return {
    nodes: [
      { id: "n1", label: "One", parent: null, sourceRowId: null, color: "#999", position: { x: 0, y: 0 }, annotation: true },
      { id: "n2", label: "Two", parent: null, sourceRowId: null, color: "#999", position: { x: 120, y: 0 }, annotation: true },
    ],
    edges: [{ id: "n3", source: "n1", target: "n2" }],
    nextId: 4,
  };
}

function useKeyboardHarness(
  cy: MockCy,
  clickSpy: ReturnType<typeof vi.fn>,
  onSave?: () => void,
) {
  const [graph, setGraph] = useState<Graph>(makeGraph);
  const [appState, setAppState] = useState<AppState>(() => ({
    ...defaultAppState(),
    selected: new Set(["n1"]),
  }));
  const graphRef = useRef(graph);
  const appStateRef = useRef(appState);
  const cyRef = useRef(cy as unknown as Core);
  const fileInputRef = useRef({ click: clickSpy } as unknown as HTMLInputElement);

  useEffect(() => {
    graphRef.current = graph;
  }, [graph]);

  useEffect(() => {
    appStateRef.current = appState;
  }, [appState]);

  useKeyboard({
    cyRef,
    graphRef,
    appStateRef,
    fileInputRef,
    setGraph,
    setAppState,
    onSave,
  });

  return { graph, appState, setAppState };
}

describe("useKeyboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("deletes the current selection on Delete", async () => {
    const cy = new MockCy();
    const { result } = renderHook(() => useKeyboardHarness(cy, vi.fn()));

    await act(async () => {
      fireEvent.keyDown(window, { key: "Delete" });
    });

    expect(result.current.graph.nodes.map((node) => node.id)).toEqual(["n2"]);
    expect(result.current.appState.selected).toEqual(new Set());
  });

  it("opens the file picker and invokes onSave via Cmd+S", async () => {
    const cy = new MockCy();
    cy.setPan({ x: 12, y: 34 });
    cy.setZoom(2.5);
    const clickSpy = vi.fn();
    const saveSpy = vi.fn();
    renderHook(() => useKeyboardHarness(cy, clickSpy, saveSpy));

    await act(async () => {
      fireEvent.keyDown(window, { key: "o", ctrlKey: true });
    });
    expect(clickSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    });
    expect(saveSpy).toHaveBeenCalledTimes(1);
  });

  it("copies, cuts, and pastes the selected nodes", async () => {
    const cy = new MockCy();
    const { result } = renderHook(() => useKeyboardHarness(cy, vi.fn()));

    await act(async () => {
      fireEvent.keyDown(window, { key: "c", ctrlKey: true });
      fireEvent.keyDown(window, { key: "v", ctrlKey: true });
    });
    expect(result.current.graph.nodes).toHaveLength(3);

    await act(async () => {
      result.current.setAppState((prev) => ({ ...prev, selected: new Set(["n2"]) }));
    });

    await act(async () => {
      fireEvent.keyDown(window, { key: "x", ctrlKey: true });
    });
    expect(result.current.graph.nodes.map((node) => node.id)).not.toContain("n2");
    expect(result.current.appState.selected).toEqual(new Set());
  });
});
