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
  reparentNode,
  renameNode,
  copyElements,
  pasteElements,
  type Graph,
  type AppState,
  type Clipboard,
} from "./graph";
import SidePanel from "./SidePanel";
import "./App.css";
import ContextMenu from "./ContextMenu";
import { saveGraph, loadGraph } from "./loadSave";
import TableView from "./TableView";
import ProjectionPanel from "./ProjectionPanel";
import { buildGraphFromProjection, buildPathMapFromNodes, graphToRawData, PATH_SEP } from "./projection";
import type { RawData } from "./projection";

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cyRef = useRef<Core | null>(null);
  const mousePosRef = useRef({ x: 0, y: 0 });
  const connectAnchorRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [view, setView] = useState<"graph" | "table">("graph");
  const [rawData, setRawData] = useState<RawData | null>(null);
  const [projection, setProjection] = useState<string[]>([]);
  const [projectionOpen, setProjectionOpen] = useState(false);

  const [graph, setGraph] = useState<Graph>(emptyGraph);
  const [appState, setAppState] = useState<AppState>(defaultAppState);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; modelX: number; modelY: number } | null>(null);

  // Refs for reading current values inside event handlers without stale closures.
  // Using refs avoids the need to nest setState calls inside other setState updaters,
  // which causes double-firing under React StrictMode.
  const graphRef = useRef<Graph>(graph);
  const appStateRef = useRef<AppState>(appState);
  const clipboardRef = useRef<Clipboard | null>(null);
  // Saved on drag start so dragfree can still process the full selection
  // even after we clear it to hide the connect button immediately.
  const dragSelectionRef = useRef<Set<string>>(new Set());

  useEffect(() => { graphRef.current = graph; }, [graph]);
  useEffect(() => { appStateRef.current = appState; }, [appState]);

  // Initialise Cytoscape once and wire selection events.
  useEffect(() => {
    if (!containerRef.current) return;
    const cy = initCytoscape(containerRef.current);
    cyRef.current = cy;

    let dropTargetId: string | null = null;
    let blinkInterval: ReturnType<typeof setInterval> | null = null;
    let clearDropTimer: ReturnType<typeof setTimeout> | null = null;

    const cancelClearTimer = () => {
      if (clearDropTimer !== null) { clearTimeout(clearDropTimer); clearDropTimer = null; }
    };

    const clearDropTarget = () => {
      cancelClearTimer();
      if (blinkInterval !== null) { clearInterval(blinkInterval); blinkInterval = null; }
      if (dropTargetId) {
        cy.getElementById(dropTargetId).removeClass("cy-drop-target");
        dropTargetId = null;
      }
    };

    cy.on("grabify", "node", () => setIsDragging(true));

    let dragStarted = false;

    cy.on("drag", "node", (e) => {
      setIsDragging(true); // grabify is unreliable for multi-selections; drag is not
      if (!dragStarted) {
        dragStarted = true;
        // Snapshot the selection before clearing it. Clearing drives appState.selected
        // to empty synchronously, which hides the connect button immediately without
        // relying on the async isDragging state update.
        dragSelectionRef.current = new Set(appStateRef.current.selected);
        setAppState((prev) => ({ ...prev, selected: new Set() }));
      }
      const draggingNodeId: string = e.target.id();

      // Seed excluded with all currently selected nodes plus the dragged node so
      // that dropping a multi-selection onto one of its own members is a no-op.
      const selected = appStateRef.current.selected;
      const excluded = new Set([...selected, draggingNodeId]);

      // Expand to descendants of any excluded node.
      let changed = true;
      while (changed) {
        changed = false;
        graphRef.current.nodes.forEach((n) => {
          if (n.parent !== null && excluded.has(n.parent) && !excluded.has(n.id)) {
            excluded.add(n.id);
            changed = true;
          }
        });
      }

      // Exclude all ancestors of every node in the selection — their bounding boxes
      // always contain the selected nodes, so they would otherwise always win.
      for (const nodeId of [...selected, draggingNodeId]) {
        const node = graphRef.current.nodes.find((n) => n.id === nodeId);
        let ancestorId: string | null = node?.parent ?? null;
        while (ancestorId !== null) {
          const id = ancestorId;
          excluded.add(id);
          ancestorId = graphRef.current.nodes.find((n) => n.id === id)?.parent ?? null;
        }
      }

      // Among all nodes whose bounding box intersects the dragged node's bounding
      // box, pick the smallest (innermost) so children take priority over parents.
      // Intersection gives a larger hot-zone than a centre-point check, which is
      // essential when the target (e.g. a nested child) is smaller than the dragged node.
      const dragBb = e.target.boundingBox();
      let targetId: string | null = null;
      let smallestArea = Infinity;
      cy.nodes().forEach((n) => {
        if (excluded.has(n.id())) return;
        const bb = n.boundingBox();
        const overlaps =
          dragBb.x1 < bb.x2 && dragBb.x2 > bb.x1 &&
          dragBb.y1 < bb.y2 && dragBb.y2 > bb.y1;
        if (overlaps) {
          const area = (bb.x2 - bb.x1) * (bb.y2 - bb.y1);
          if (area < smallestArea) { smallestArea = area; targetId = n.id(); }
        }
      });
      const target = targetId !== null ? cy.getElementById(targetId) : cy.collection();

      const newTargetId = target.length ? target.id() : null;

      if (newTargetId) {
        cancelClearTimer();
        if (newTargetId === dropTargetId) return;
        clearDropTarget();
        dropTargetId = newTargetId;
        let blinkOn = true;
        cy.getElementById(newTargetId).addClass("cy-drop-target");
        blinkInterval = setInterval(() => {
          if (!dropTargetId) return;
          blinkOn = !blinkOn;
          const node = cy.getElementById(dropTargetId);
          blinkOn ? node.addClass("cy-drop-target") : node.removeClass("cy-drop-target");
        }, 120);
      } else {
        // Delay clearing so dragfree (which fires just after) can still read the target.
        if (dropTargetId && clearDropTimer === null) {
          clearDropTimer = setTimeout(() => {
            clearDropTarget();
            clearDropTimer = null;
          }, 200);
        }
      }
    });

    cy.on("dragfree", "node", (e) => {
      setIsDragging(false);
      dragStarted = false;
      const id: string = e.target.id();
      const target = dropTargetId;
      clearDropTarget();

      // Use the snapshot taken at drag start — appState.selected was cleared
      // at that point to hide the connect button immediately.
      const selected = dragSelectionRef.current;
      const nodesToProcess = selected.has(id) ? [...selected] : [id];
      const cy = cyRef.current;

      setGraph((prev) => {
        let g = prev;
        for (const nodeId of nodesToProcess) {
          const pos = cy?.getElementById(nodeId).position() ?? prev.nodes.find(n => n.id === nodeId)!.position;
          g = moveNode(g, nodeId, pos);
          if (target && target !== nodeId) {
            g = reparentNode(g, nodeId, target);
          }
        }
        return g;
      });
      // Keep selection clear after drag — Cytoscape would re-select dragged
      // nodes on dragfree, but the renderer owns selection and will not restore it.
      setAppState((prev) => ({ ...prev, selected: new Set() }));
    });

    // Tap on a node: Cmd/Ctrl → add child; Shift → additive select; plain → set selection.
    cy.on("tap", "node", (e) => {
      const me = e.originalEvent as MouseEvent;
      if (me.metaKey || me.ctrlKey) {
        const parentId: string = e.target.id();
        const { x, y } = e.target.position();
        setGraph((prev) => {
          const { graph: next } = addNode(prev, { x: x + 40, y: y + 60 }, parentId);
          return next;
        });
        return;
      }
      const id: string = e.target.id();
      if (me.shiftKey) {
        setAppState((prev) => ({ ...prev, selected: new Set([...prev.selected, id]) }));
      } else {
        setAppState((prev) => ({ ...prev, selected: new Set([id]) }));
      }
    });

    // Tap on the background: Cmd/Ctrl → add root node; plain → clear selection.
    cy.on("tap", (e) => {
      if (e.target !== cy) return;
      const me = e.originalEvent as MouseEvent;
      if (me.metaKey || me.ctrlKey) {
        const pos = e.position;
        setGraph((prev) => {
          const { graph: next } = addNode(prev, { x: pos.x, y: pos.y });
          return next;
        });
        return;
      }
      setAppState((prev) => ({ ...prev, selected: new Set() }));
    });

    cy.on("dbltap", "node", (e) => {
      const id: string = e.target.id();
      setAppState((prev) => {
        const next = new Set(prev.collapsed);
        next.has(id) ? next.delete(id) : next.add(id);
        return { ...prev, collapsed: next };
      });
    });

    cy.on("mouseover", "node", (e) => {
      const id: string = e.target.id();
      setAppState((prev) => ({ ...prev, hoveredId: id }));
    });

    cy.on("mouseout", "node", () => {
      setAppState((prev) => ({ ...prev, hoveredId: null }));
    });

    // Shift+drag → box selection.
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
        // Batch-read the full selection in one call rather than one setAppState
        // per element from individual select events.
        const ids = new Set(cy.$(':selected').map((el) => el.id()));
        if (ids.size > 0) setAppState((prev) => ({ ...prev, selected: ids }));
      }
    };
    window.addEventListener("keydown", enableBoxSelect);
    window.addEventListener("keyup", disableBoxSelect);

    return () => {
      cancelClearTimer();
      clearDropTarget();
      window.removeEventListener("keydown", enableBoxSelect);
      window.removeEventListener("keyup", disableBoxSelect);
      cy.destroy();
      cyRef.current = null;
    };
  }, []);

  // Keyboard shortcuts: Delete, Cmd+C, Cmd+X, Cmd+V.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;

      if ((e.key === "Delete" || e.key === "Backspace") && !mod) {
        const { selected } = appStateRef.current;
        if (selected.size === 0) return;
        setGraph((prev) => deleteElements(prev, selected));
        setAppState((prev) => ({ ...prev, selected: new Set() }));
        return;
      }

      if (mod && e.key === "c") {
        clipboardRef.current = copyElements(graphRef.current, appStateRef.current.selected);
        return;
      }

      if (mod && e.key === "x") {
        const { selected } = appStateRef.current;
        if (selected.size === 0) return;
        clipboardRef.current = copyElements(graphRef.current, selected);
        setGraph((prev) => deleteElements(prev, selected));
        setAppState((prev) => ({ ...prev, selected: new Set() }));
        return;
      }

      if (mod && e.key === "v") {
        const cb = clipboardRef.current;
        if (cb) setGraph((prev) => pasteElements(prev, cb));
        return;
      }

      if (mod && e.key === "o") {
        e.preventDefault();
        fileInputRef.current?.click();
        return;
      }

      if (mod && e.key === "s") {
        e.preventDefault();
        const cy = cyRef.current;
        if (!cy) return;
        const pan = cy.pan();
        saveGraph(graphRef.current, appStateRef.current, {
          x: pan.x,
          y: pan.y,
          zoom: cy.zoom(),
        });
        return;
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Capture mouse position when selection becomes exactly 2, for the connect button anchor.
  useEffect(() => {
    if (appState.selected.size === 2) {
      connectAnchorRef.current = { ...mousePosRef.current };
    }
  }, [appState.selected]);

  // Render whenever graph or appState changes.
  useEffect(() => {
    if (!cyRef.current) return;
    renderGraph(cyRef.current, graph, appState);
  }, [graph, appState]);

  const handleLoad = useCallback(async (file: File) => {
    try {
      const { graph, appState, viewport, rawData: rd, projection: proj } = await loadGraph(file);
      setGraph(graph);
      setAppState(appState);
      setRawData(rd);
      setProjection(proj);
      cyRef.current?.viewport({ zoom: viewport.zoom, pan: { x: viewport.x, y: viewport.y } });
    } catch (err) {
      console.error("Failed to load BuDa file:", err);
    }
  }, []);

  const handleApplyProjection = useCallback((newProjection: string[]) => {
    const currentGraph = graphRef.current;
    const currentAppState = appStateRef.current;
    const effectiveRawData = rawData ?? graphToRawData(currentGraph);
    // Freeze raw data so future projection changes can still restore excluded columns.
    if (!rawData) setRawData(effectiveRawData);

    // Preserve collapsed state for nodes whose path key survives the projection change.
    const oldPathMap = buildPathMapFromNodes(currentGraph.nodes);
    const collapsedPaths = new Set(
      [...currentAppState.collapsed]
        .map((id) => oldPathMap.get(id)?.join(PATH_SEP))
        .filter(Boolean) as string[],
    );

    const newGraph = buildGraphFromProjection(effectiveRawData, newProjection, currentGraph);

    const newPathMap = buildPathMapFromNodes(newGraph.nodes);
    const newCollapsed = new Set(
      newGraph.nodes
        .filter((n) => collapsedPaths.has(newPathMap.get(n.id)!.join(PATH_SEP)))
        .map((n) => n.id),
    );

    setGraph(newGraph);
    setProjection(newProjection);
    setAppState((prev) => ({ ...prev, collapsed: newCollapsed, selected: new Set() }));
  }, [rawData]);

  const handleCanvasDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) handleLoad(file);
  }, [handleLoad]);

  const handleContextMenu = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!cyRef.current) return;
    const rect = containerRef.current!.getBoundingClientRect();
    const pan = cyRef.current.pan();
    const zoom = cyRef.current.zoom();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      modelX: (e.clientX - rect.left - pan.x) / zoom,
      modelY: (e.clientY - rect.top - pan.y) / zoom,
    });
  }, []);

  return (
    <>
    <div style={{ width: "100vw", height: "100vh", display: "flex", flexDirection: "column" }}>
      <div style={{
        height: 40,
        flexShrink: 0,
        borderBottom: "1px solid #e5e7eb",
        background: "#fff",
        display: "flex",
        alignItems: "center",
        paddingLeft: 16,
      }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "#374151", letterSpacing: "0.01em" }}>
          ALAN is a Layered Architecture Navigator
        </span>
        <button
          onClick={() => setProjectionOpen(true)}
          style={{
            marginLeft: 14,
            flex: 1,
            textAlign: "left",
            background: "none",
            border: "none",
            cursor: "pointer",
            fontSize: 11,
            color: "#6b7280",
            padding: "2px 6px",
            borderRadius: 4,
          }}
          title="Configure projection"
        >
          {projection.length > 0 ? projection.join(" › ") : "No projection"}
        </button>
        <div style={{ display: "flex", gap: 2, background: "#f3f4f6", borderRadius: 6, padding: 2, marginRight: 12 }}>
          {(["graph", "table"] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} style={{
              padding: "3px 12px", fontSize: 12, border: "none", borderRadius: 5, cursor: "pointer",
              background: view === v ? "#fff" : "transparent",
              color: view === v ? "#374151" : "#9ca3af",
              fontWeight: view === v ? 600 : 400,
              boxShadow: view === v ? "0 1px 2px rgba(0,0,0,0.08)" : "none",
            }}>
              {v.charAt(0).toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 6, paddingRight: 12 }}>
          <button
            onClick={() => {
              const cy = cyRef.current;
              if (!cy) return;
              const pan = cy.pan();
              saveGraph(graphRef.current, appStateRef.current, { x: pan.x, y: pan.y, zoom: cy.zoom() });
            }}
            className="toolbar-btn"
          >
            Save
          </button>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="toolbar-btn"
          >
            Open…
          </button>
        </div>
      </div>
    <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
      {view === "table" && <TableView graph={graph} rawData={rawData ?? graphToRawData(graph)} />}
      <div style={{ display: view === "graph" ? "contents" : "none" }}>
      <SidePanel
        selectedIds={appState.selected}
        hoveredId={appState.hoveredId}
        onHoverNode={(id) => setAppState((prev) => ({ ...prev, hoveredId: id }))}
        onUnhoverNode={() => setAppState((prev) => ({ ...prev, hoveredId: null }))}
        nodes={graph.nodes}
        onAddNode={() => {
          const cy = cyRef.current;
          if (!cy) return;
          const ext = cy.extent();
          const modelX = (ext.x1 + ext.x2) / 2;
          const modelY = (ext.y1 + ext.y2) / 2;
          setGraph((prev) => {
            const { graph: next } = addNode(prev, { x: modelX, y: modelY });
            return next;
          });
        }}
        onAddChild={(parentId) => {
          setGraph((prev) => {
            const parent = prev.nodes.find((n) => n.id === parentId);
            const pos = parent
              ? { x: parent.position.x + 40, y: parent.position.y + 60 }
              : { x: 0, y: 0 };
            const { graph: next } = addNode(prev, pos, parentId);
            return next;
          });
        }}
        collapsedIds={appState.collapsed}
        onToggleCollapse={(id) => setAppState((prev) => {
          const next = new Set(prev.collapsed);
          next.has(id) ? next.delete(id) : next.add(id);
          return { ...prev, collapsed: next };
        })}
        onReparent={(nodeId, newParentId) => {
          setGraph((prev) => reparentNode(prev, nodeId, newParentId));
        }}
        onRename={(id, label) => {
          setGraph((prev) => renameNode(prev, id, label));
        }}
        onSelectNode={(id, additive) => {
          setAppState((prev) => ({
            ...prev,
            selected: additive ? new Set([...prev.selected, id]) : new Set([id]),
          }));
        }}
      />

      <div style={{ flex: 1, position: "relative" }}>
        <input
          ref={fileInputRef}
          type="file"
          accept=".zip"
          style={{ display: "none" }}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) handleLoad(f); e.target.value = ""; }}
        />
        <div
          ref={containerRef}
          style={{ width: "100%", height: "100%" }}
          onContextMenu={handleContextMenu}
          onMouseMove={(e) => { mousePosRef.current = { x: e.clientX, y: e.clientY }; }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleCanvasDrop}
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
          {isDragging
            ? "Drop onto another node to reparent it"
            : appState.selected.size === 0
            ? "⌘/Ctrl+click to add a node · Shift+drag to box-select"
            : appState.selected.size === 1
            ? "Click on node in list to rename · ⌘/Ctrl+click to add a child · Delete to remove"
            : appState.selected.size === 2
            ? "Click \u201cConnect nodes\u201d to link them"
            : "⌘C copy · ⌘X cut · Delete to remove"}
        </div>
      </div>
      </div>{/* end graph-only wrapper */}
    </div>

    {appState.selected.size === 2 && (() => {
      const [id1, id2] = [...appState.selected];
      return (
        <button
          onClick={() => {
            setGraph((prev) => { const { graph: next } = addEdge(prev, id1, id2); return next; });
            setAppState((prev) => ({ ...prev, selected: new Set() }));
          }}
          style={{
            position: "fixed",
            left: connectAnchorRef.current.x + 14,
            top: connectAnchorRef.current.y + 14,
            zIndex: 1000,
            padding: "6px 14px",
            fontSize: 13,
            fontWeight: 500,
            color: "#fff",
            background: "#3b82f6",
            border: "none",
            borderRadius: 6,
            cursor: "pointer",
            boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
            pointerEvents: "auto",
          }}
        >
          Connect nodes
        </button>
      );
    })()}

    {projectionOpen && (() => {
      const effectiveRawData = rawData ?? graphToRawData(graph);
      const effectiveProjection = projection.length > 0 ? projection : effectiveRawData.allColumns;
      return (
        <ProjectionPanel
          rawData={effectiveRawData}
          projection={effectiveProjection}
          onApply={handleApplyProjection}
          onClose={() => setProjectionOpen(false)}
        />
      );
    })()}

    {contextMenu !== null && (
      <ContextMenu
        x={contextMenu.x}
        y={contextMenu.y}
        onClose={() => setContextMenu(null)}
        items={[
          {
            label: "Add node",
            action: () => setGraph((prev) => {
              const { graph: next } = addNode(prev, { x: contextMenu.modelX, y: contextMenu.modelY });
              return next;
            }),
          },
        ]}
      />
    )}
    </div>
    </>
  );
}
