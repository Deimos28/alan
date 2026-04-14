import { useEffect, useRef, useState, useCallback } from "react";
import type { Core } from "cytoscape";
import { initCytoscape, renderGraph } from "./renderer";
import {
  emptyGraph,
  defaultAppState,
  addNode,
  addEdge,
  createParentNode,
  reparentNode,
  renameNode,
  type Graph,
  type AppState,
} from "./graph";
import SidePanel from "./SidePanel";
import "./App.css";
import ContextMenu from "./ContextMenu";
import { saveGraph, loadGraph } from "./loadSave";
import TableView from "./TableView";
import ProjectionPanel from "./ProjectionPanel";
import { buildGraphFromProjection, buildStableNodeKeyMap, graphToRawData } from "./projection";
import type { RawData } from "./projection";
import { useSelection } from "./useSelection";
import { useDragDrop } from "./useDragDrop";
import { useKeyboard } from "./useKeyboard";

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cyRef = useRef<Core | null>(null);
  const [cy, setCy] = useState<Core | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<"data" | "views">("views");
  const [rawData, setRawData] = useState<RawData | null>(null);
  const [projection, setProjection] = useState<string[]>([]);

  const [graph, setGraph] = useState<Graph>(emptyGraph);
  const [appState, setAppState] = useState<AppState>(defaultAppState);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; modelX: number; modelY: number } | null>(null);

  // Refs for reading current values inside event handlers without stale closures.
  // Using refs avoids the need to nest setState calls inside other setState updaters,
  // which causes double-firing under React StrictMode.
  const graphRef = useRef<Graph>(graph);
  const appStateRef = useRef<AppState>(appState);

  useEffect(() => { graphRef.current = graph; }, [graph]);
  useEffect(() => { appStateRef.current = appState; }, [appState]);

  useSelection({ cy, setGraph, setAppState });
  useDragDrop({
    cy,
    graphRef,
    appStateRef,
    setGraph,
    setAppState,
    setIsDragging,
  });
  useKeyboard({
    cyRef,
    graphRef,
    appStateRef,
    fileInputRef,
    setGraph,
    setAppState,
  });

  // Initialise Cytoscape once.
  useEffect(() => {
    if (!containerRef.current) return;
    const nextCy = initCytoscape(containerRef.current);
    cyRef.current = nextCy;
    setCy(nextCy);

    return () => {
      nextCy.destroy();
      cyRef.current = null;
    };
  }, []);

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
      const message = err instanceof Error ? err.message : "Unknown error";
      window.alert(`Failed to load BuDa file: ${message}`);
    }
  }, []);

  const handleApplyProjection = useCallback((newProjection: string[]) => {
    const currentGraph = graphRef.current;
    const currentAppState = appStateRef.current;
    const effectiveRawData = rawData ?? graphToRawData(currentGraph);
    // Freeze raw data so future projection changes can still restore excluded columns.
    if (!rawData) setRawData(effectiveRawData);

    // Preserve collapsed state for nodes whose stable row-derived key survives the projection change.
    const oldStableKeyMap = buildStableNodeKeyMap(currentGraph.nodes);
    const collapsedKeys = new Set(
      [...currentAppState.collapsed]
        .map((id) => oldStableKeyMap.get(id))
        .filter(Boolean) as string[],
    );

    const newGraph = buildGraphFromProjection(effectiveRawData, newProjection, currentGraph);

    const newStableKeyMap = buildStableNodeKeyMap(newGraph.nodes);
    const newCollapsed = new Set(
      newGraph.nodes
        .filter((n) => collapsedKeys.has(newStableKeyMap.get(n.id)!))
        .map((n) => n.id),
    );

    setGraph(newGraph);
    setProjection(newProjection);
    setAppState((prev) => ({ ...prev, collapsed: newCollapsed, selected: new Set() }));
  }, [rawData]);

  const handleCanvasDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) void handleLoad(file);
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

  const selectedNodeIds = graph.nodes
    .filter((node) => appState.selected.has(node.id))
    .map((node) => node.id);
  const canGroupSelectedNodes = (() => {
    if (selectedNodeIds.length === 0) return false;
    const selectedNodeIdSet = new Set(selectedNodeIds);
    const selectedNodes = graph.nodes.filter((node) => selectedNodeIdSet.has(node.id));
    const topLevelSelected = selectedNodes.filter((node) => {
      let ancestorId = node.parent;
      while (ancestorId !== null) {
        if (selectedNodeIdSet.has(ancestorId)) return false;
        ancestorId = graph.nodes.find((candidate) => candidate.id === ancestorId)?.parent ?? null;
      }
      return true;
    });
    return new Set(topLevelSelected.map((node) => node.parent)).size === 1;
  })();

  const effectiveRawData = rawData ?? graphToRawData(graph);
  const effectiveProjection = projection.length > 0 ? projection : effectiveRawData.allColumns;
  const projectionPanelKey = `${effectiveRawData.allColumns.join("\u0000")}::${effectiveProjection.join("\u0000")}`;

  const handleOpenClick = useCallback(() => {
    fileInputRef.current?.click();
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
        <div style={{ flex: 1 }} />
        <div style={{ display: "flex", gap: 6, paddingRight: 12 }}>
          <button
            onClick={() => {
              const cy = cyRef.current;
              if (!cy) return;
              const pan = cy.pan();
              void saveGraph(graphRef.current, appStateRef.current, { x: pan.x, y: pan.y, zoom: cy.zoom() });
            }}
            className="toolbar-btn"
          >
            Save
          </button>
        </div>
      </div>
    <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
      <div style={{
        width: 320,
        flexShrink: 0,
        borderRight: "1px solid #e5e7eb",
        background: "#fff",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}>
        <div style={{ padding: 12, borderBottom: "1px solid #f3f4f6" }}>
          <div style={{ display: "flex", gap: 2, background: "#f3f4f6", borderRadius: 8, padding: 2 }}>
            {(["data", "views"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setSidebarTab(tab)}
                style={{
                  flex: 1,
                  padding: "6px 12px",
                  fontSize: 12,
                  border: "none",
                  borderRadius: 6,
                  cursor: "pointer",
                  background: sidebarTab === tab ? "#fff" : "transparent",
                  color: sidebarTab === tab ? "#374151" : "#6b7280",
                  fontWeight: sidebarTab === tab ? 600 : 500,
                  boxShadow: sidebarTab === tab ? "0 1px 2px rgba(0,0,0,0.08)" : "none",
                }}
              >
                {tab === "data" ? "Data" : "Views"}
              </button>
            ))}
          </div>
        </div>

        {sidebarTab === "data" ? (
          <>
            <div style={{ padding: 12, borderBottom: "1px solid #f3f4f6", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, color: "#374151" }}>
                  Data source
                </div>
                <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2 }}>
                  Import or re-import a `.buda.zip` file.
                </div>
              </div>
              <button onClick={handleOpenClick} className="toolbar-btn">
                {rawData ? "Re-import…" : "Import…"}
              </button>
            </div>
            <TableView graph={graph} rawData={effectiveRawData} />
          </>
        ) : (
          <>
            <ProjectionPanel
              key={projectionPanelKey}
              rawData={effectiveRawData}
              projection={effectiveProjection}
              onApply={handleApplyProjection}
              embedded
            />
            <div style={{ flex: 1, minHeight: 0 }}>
              <SidePanel
                title="Tree"
                embedded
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
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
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
            </div>
          </>
        )}
      </div>

      <div style={{ flex: 1, position: "relative" }}>
        <input
          ref={fileInputRef}
          type="file"
          accept=".zip"
          style={{ display: "none" }}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleLoad(f); e.target.value = ""; }}
        />
        <div
          ref={containerRef}
          data-testid="graph-canvas"
          style={{ width: "100%", height: "100%" }}
          onContextMenu={handleContextMenu}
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
            left: "50%",
            bottom: 60,
            transform: "translateX(-50%)",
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
          ...(canGroupSelectedNodes ? [{
            label: "Group into parent",
            action: () => {
              const { graph: next, parentId } = createParentNode(graphRef.current, appStateRef.current.selected);
              setGraph(next);
              if (parentId !== null) {
                setAppState((currentState) => ({ ...currentState, selected: new Set([parentId]) }));
              }
            },
          }] : []),
        ]}
      />
    )}
    </div>
    </>
  );
}
