import { useEffect, useRef, useState, useCallback } from "react";
import type { Core } from "cytoscape";
import { initCytoscape, renderGraph } from "./renderer";
import {
  emptyGraph,
  defaultAppState,
  addNode,
  addEdge,
  deleteElements,
  moveNode,
  type Graph,
  type AppState,
} from "./graph";
import SidePanel from "./SidePanel";

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);

  const [graph, setGraph] = useState<Graph>(emptyGraph);
  const [appState, setAppState] = useState<AppState>(defaultAppState);

  // Initialise Cytoscape once and wire selection events.
  useEffect(() => {
    if (!containerRef.current) return;
    const cy = initCytoscape(containerRef.current);
    cyRef.current = cy;

    cy.on("select", "node, edge", (e) => {
      const id: string = e.target.id();
      setAppState((prev) => ({
        ...prev,
        selected: new Set([...prev.selected, id]),
      }));
    });

    cy.on("unselect", "node, edge", (e) => {
      const id: string = e.target.id();
      setAppState((prev) => {
        const next = new Set(prev.selected);
        next.delete(id);
        return { ...prev, selected: next };
      });
    });

    cy.on("dragfree", "node", (e) => {
      const id: string = e.target.id();
      const { x, y } = e.target.position();
      setGraph((prev) => moveNode(prev, id, { x, y }));
    });

    // Shift+drag → box selection. Toggle Cytoscape's built-in box select on
    // Shift down and restore normal panning on Shift up.
    const enableBoxSelect = (e: KeyboardEvent) => {
      if (e.key === "Shift") {
        cy.boxSelectionEnabled(true);
        cy.userPanningEnabled(false);
      }
    };
    const disableBoxSelect = (e: KeyboardEvent) => {
      if (e.key === "Shift") {
        cy.boxSelectionEnabled(false);
        cy.userPanningEnabled(true);
      }
    };
    window.addEventListener("keydown", enableBoxSelect);
    window.addEventListener("keyup", disableBoxSelect);

    return () => {
      window.removeEventListener("keydown", enableBoxSelect);
      window.removeEventListener("keyup", disableBoxSelect);
      cy.destroy();
      cyRef.current = null;
    };
  }, []);

  // Delete key → remove selected nodes and edges.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      setAppState((prevAppState) => {
        if (prevAppState.selected.size === 0) return prevAppState;
        setGraph((prevGraph) => deleteElements(prevGraph, prevAppState.selected));
        return { ...prevAppState, selected: new Set() };
      });
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Render whenever graph or appState changes.
  useEffect(() => {
    if (!cyRef.current) return;
    renderGraph(cyRef.current, graph, appState);
  }, [graph, appState]);

  // Cmd/Ctrl+Click on the canvas → add a node at cursor position.
  const handleCanvasClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (!cyRef.current) return;

      const rect = containerRef.current!.getBoundingClientRect();
      const pan = cyRef.current.pan();
      const zoom = cyRef.current.zoom();
      const modelX = (e.clientX - rect.left - pan.x) / zoom;
      const modelY = (e.clientY - rect.top - pan.y) / zoom;

      setGraph((prev) => {
        const { graph: next } = addNode(prev, { x: modelX, y: modelY });
        return next;
      });
    },
    []
  );

  return (
    <div style={{ width: "100vw", height: "100vh", display: "flex" }}>
      <SidePanel
        selectedIds={appState.selected}
        nodes={graph.nodes}
        onConnect={(sourceId, targetId) => {
          setGraph((prev) => {
            const { graph: next } = addEdge(prev, sourceId, targetId);
            return next;
          });
        }}
      />

      <div style={{ flex: 1, position: "relative" }}>
        <div
          ref={containerRef}
          style={{ width: "100%", height: "100%" }}
          onClick={handleCanvasClick}
        />
        <div
          style={{
            position: "absolute",
            bottom: 16,
            left: "50%",
            transform: "translateX(-50%)",
            background: "rgba(255,255,255,0.85)",
            backdropFilter: "blur(4px)",
            padding: "6px 14px",
            borderRadius: 8,
            fontSize: 12,
            color: "#6b7280",
            pointerEvents: "none",
            userSelect: "none",
          }}
        >
          ⌘ / Ctrl + click to add a node
        </div>
      </div>
    </div>
  );
}
