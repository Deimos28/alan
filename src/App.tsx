import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Core } from "cytoscape";
import { initCytoscape, renderGraph } from "./renderer";
import {
  emptyGraph,
  defaultAppState,
  addNode,
  addEdge,
  isAncestorOf,
  createParentNode,
  createView,
  reparentNode,
  renameNode,
  type AppState,
  type Graph,
  type View,
} from "./graph";
import SidePanel from "./SidePanel";
import "./App.css";
import ContextMenu from "./ContextMenu";
import Papa from "papaparse";
import { saveGraph, loadGraph } from "./loadSave";
import TableView from "./TableView";
import ProjectionPanel from "./ProjectionPanel";
import CsvImportDialog from "./CsvImportDialog";
import type { CsvImportOptions } from "./CsvImportDialog";
import { buildGraphFromProjection, buildStableNodeKeyMap, graphToRawData, withRowIds, RAW_ROW_ID_COL, type RawRow, type InMemoryDataSource } from "./projection";
import type { RawData } from "./projection";
import { useSelection } from "./useSelection";
import { useDragDrop } from "./useDragDrop";
import { useKeyboard } from "./useKeyboard";
import SchemaPanel from "./SchemaPanel";
import DerivedColumnsPanel from "./DerivedColumnsPanel";
import { inferSchema } from "./expr/inferSchema";
import { toSchema } from "./expr/types";
import { evaluateDerivedColumns } from "./expr/evalDerivedColumns";
import type { DerivedColumnDef } from "./expr/evalDerivedColumns";
import type { ExprType } from "./expr/types";

// ---------------------------------------------------------------------------
// ViewTabBar — tab strip above the canvas for switching / managing views
// ---------------------------------------------------------------------------

interface ViewTabBarProps {
  views: View[];
  activeViewId: string;
  onSwitch: (id: string) => void;
  onAdd: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, name: string) => void;
}

function ViewTabBar({ views, activeViewId, onSwitch, onAdd, onDelete, onRename }: ViewTabBarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  const commitRename = (id: string) => {
    const trimmed = editValue.trim();
    if (trimmed) onRename(id, trimmed);
    setEditingId(null);
  };

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 2,
        padding: "4px 8px",
        borderBottom: "1px solid #e5e7eb",
        background: "#f9fafb",
        overflowX: "auto",
        flexShrink: 0,
      }}
    >
      {views.map((view) => (
        <div
          key={view.id}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 3,
            padding: "3px 8px",
            borderRadius: 5,
            fontSize: 12,
            fontWeight: view.id === activeViewId ? 600 : 400,
            color: view.id === activeViewId ? "#111827" : "#6b7280",
            background: view.id === activeViewId ? "#fff" : "transparent",
            boxShadow: view.id === activeViewId ? "0 1px 2px rgba(0,0,0,0.08)" : "none",
            cursor: "pointer",
            userSelect: "none",
            border: view.id === activeViewId ? "1px solid #e5e7eb" : "1px solid transparent",
          }}
          onClick={() => onSwitch(view.id)}
        >
          {editingId === view.id ? (
            <input
              autoFocus
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onBlur={() => commitRename(view.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename(view.id);
                if (e.key === "Escape") setEditingId(null);
              }}
              onClick={(e) => e.stopPropagation()}
              style={{
                fontSize: 12,
                fontWeight: 600,
                border: "1px solid #3b82f6",
                borderRadius: 3,
                padding: "0 4px",
                outline: "none",
                width: Math.max(60, editValue.length * 8),
              }}
            />
          ) : (
            <span
              onDoubleClick={(e) => {
                e.stopPropagation();
                setEditingId(view.id);
                setEditValue(view.name);
              }}
            >
              {view.name}
            </span>
          )}
          {views.length > 1 && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDelete(view.id);
              }}
              style={{
                marginLeft: 2,
                background: "none",
                border: "none",
                cursor: "pointer",
                fontSize: 11,
                color: "#9ca3af",
                padding: "0 1px",
                lineHeight: 1,
              }}
              title="Delete view"
            >
              ×
            </button>
          )}
        </div>
      ))}
      <button
        onClick={onAdd}
        title="Duplicate view"
        aria-label="Duplicate view"
        style={{
          background: "none",
          border: "1px dashed #d1d5db",
          borderRadius: 5,
          padding: "3px 8px",
          fontSize: 12,
          color: "#6b7280",
          cursor: "pointer",
        }}
      >
        +
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cyRef = useRef<Core | null>(null);
  const [cy, setCy] = useState<Core | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<"data" | "views">("views");
  const [sidebarWidth, setSidebarWidth] = useState(320);
  const [isResizing, setIsResizing] = useState(false);
  const [rawData, setRawData] = useState<RawData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [schemaOverrides, setSchemaOverrides] = useState<Record<string, ExprType>>({});
  const [derivedColumns, setDerivedColumns] = useState<DerivedColumnDef[]>([]);
  const [pendingCsv, setPendingCsv] = useState<{ rows: Record<string, string>[]; columns: string[] } | null>(null);
  const pendingCsvRef = useRef(pendingCsv);
  useEffect(() => { pendingCsvRef.current = pendingCsv; }, [pendingCsv]);

  // -----------------------------------------------------------------------
  // Multi-view state
  // -----------------------------------------------------------------------

  const initialView = createView("Default", [], emptyGraph());
  const [views, setViews] = useState<View[]>([initialView]);
  const [activeViewId, setActiveViewId] = useState<string>(initialView.id);

  // Ephemeral UI state — not saved per-view (selected clears on switch)
  const [appState, setAppState] = useState<AppState>(defaultAppState());

  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; modelX: number; modelY: number } | null>(null);

  // -----------------------------------------------------------------------
  // Refs for stable callbacks (avoid stale closures in event handlers)
  // -----------------------------------------------------------------------

  const activeViewIdRef = useRef<string>(activeViewId);
  const viewsRef = useRef<View[]>(views);
  const graphRef = useRef<Graph>(emptyGraph());
  const appStateRef = useRef<AppState>(appState);
  const rawDataRef = useRef<RawData | null>(rawData);
  const schemaOverridesRef = useRef<Record<string, ExprType>>(schemaOverrides);
  const derivedColumnsRef = useRef<DerivedColumnDef[]>(derivedColumns);

  useEffect(() => { activeViewIdRef.current = activeViewId; }, [activeViewId]);
  useEffect(() => { viewsRef.current = views; }, [views]);
  useEffect(() => { appStateRef.current = appState; }, [appState]);
  useEffect(() => { rawDataRef.current = rawData; }, [rawData]);
  useEffect(() => { schemaOverridesRef.current = schemaOverrides; }, [schemaOverrides]);
  useEffect(() => { derivedColumnsRef.current = derivedColumns; }, [derivedColumns]);

  // graphRef must track the active view's graph
  const activeView = views.find((v) => v.id === activeViewId) ?? views[0];
  const graph = activeView.graph;
  const projection = activeView.projection;

  useEffect(() => { graphRef.current = graph; }, [graph]);

  // -----------------------------------------------------------------------
  // Stable setGraph — always targets the active view (reads ref, no deps)
  // -----------------------------------------------------------------------

  const setGraph = useCallback((updater: Graph | ((g: Graph) => Graph)) => {
    setViews((prev) => {
      const vid = activeViewIdRef.current;
      return prev.map((v) => {
        if (v.id !== vid) return v;
        const next = typeof updater === "function" ? updater(v.graph) : updater;
        return { ...v, graph: next };
      });
    });
  }, []); // stable — reads via ref

  // -----------------------------------------------------------------------
  // Hook wiring
  // -----------------------------------------------------------------------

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
    onSave: useCallback(() => {
      const c = cyRef.current;
      if (!c) return;
      const pan = c.pan();
      void saveGraph({
        rawData: rawDataRef.current,
        views: viewsRef.current,
        activeViewId: activeViewIdRef.current,
        activeGraph: graphRef.current,
        activeCollapsed: appStateRef.current.collapsed,
        viewport: { x: pan.x, y: pan.y, zoom: c.zoom() },
        schemaOverrides: schemaOverridesRef.current,
        derivedColumns: derivedColumnsRef.current,
      });
    }, []),
  });

  // -----------------------------------------------------------------------
  // Cytoscape lifecycle
  // -----------------------------------------------------------------------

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

  useEffect(() => {
    if (!cyRef.current) return;
    renderGraph(cyRef.current, graph, appState);
  }, [graph, appState]);

  // -----------------------------------------------------------------------
  // View switching — snapshot current state, restore new view's state
  // -----------------------------------------------------------------------

  const handleSwitchView = useCallback((newViewId: string) => {
    const currentViewId = activeViewIdRef.current;
    if (newViewId === currentViewId) return;

    const pan = cyRef.current?.pan() ?? { x: 0, y: 0 };
    const zoom = cyRef.current?.zoom() ?? 1;

    // Save current view's ephemeral state
    setViews((prev) =>
      prev.map((v) =>
        v.id === currentViewId
          ? { ...v, savedCollapsed: appStateRef.current.collapsed, viewport: { x: pan.x, y: pan.y, zoom } }
          : v,
      ),
    );

    setActiveViewId(newViewId);

    // Restore new view's state (read from ref — already up to date)
    const newView = viewsRef.current.find((v) => v.id === newViewId);
    if (newView) {
      setAppState((prev) => ({
        ...prev,
        selected: new Set(),
        hoveredId: null,
        collapsed: newView.savedCollapsed,
      }));
      cyRef.current?.viewport({
        zoom: newView.viewport.zoom,
        pan: { x: newView.viewport.x, y: newView.viewport.y },
      });
    }
  }, []);

  // -----------------------------------------------------------------------
  // View CRUD
  // -----------------------------------------------------------------------

  const handleAddView = useCallback(() => {
    const pan = cyRef.current?.pan() ?? { x: 0, y: 0 };
    const zoom = cyRef.current?.zoom() ?? 1;

    // Snapshot current view before duplicating
    const currentViewId = activeViewIdRef.current;
    setViews((prev) => {
      const current = prev.find((v) => v.id === currentViewId);
      if (!current) return prev;

      const snapshotCurrent = prev.map((v) =>
        v.id === currentViewId
          ? { ...v, savedCollapsed: appStateRef.current.collapsed, viewport: { x: pan.x, y: pan.y, zoom } }
          : v,
      );

      // Duplicate: same projection + graph (positions), fresh name
      const baseName = current.name;
      const existingNames = new Set(prev.map((v) => v.name));
      let newName = `${baseName} (2)`;
      let counter = 2;
      while (existingNames.has(newName)) {
        counter++;
        newName = `${baseName} (${counter})`;
      }

      const newView = createView(newName, current.projection, graphRef.current);
      newView.savedCollapsed = new Set(appStateRef.current.collapsed);
      newView.viewport = { x: pan.x, y: pan.y, zoom };

      return [...snapshotCurrent, newView];
    });
  }, []);

  const handleDeleteView = useCallback((id: string) => {
    setViews((prev) => {
      if (prev.length <= 1) return prev;
      const remaining = prev.filter((v) => v.id !== id);
      // If we deleted the active view, switch to the previous one
      if (id === activeViewIdRef.current) {
        const idx = prev.findIndex((v) => v.id === id);
        const nextView = remaining[Math.max(0, idx - 1)];
        setActiveViewId(nextView.id);
        setAppState((s) => ({
          ...s,
          selected: new Set(),
          hoveredId: null,
          collapsed: nextView.savedCollapsed,
        }));
        cyRef.current?.viewport({
          zoom: nextView.viewport.zoom,
          pan: { x: nextView.viewport.x, y: nextView.viewport.y },
        });
      }
      return remaining;
    });
  }, []);

  const handleRenameView = useCallback((id: string, name: string) => {
    setViews((prev) => prev.map((v) => (v.id === id ? { ...v, name } : v)));
  }, []);

  // -----------------------------------------------------------------------
  // Load
  // -----------------------------------------------------------------------

  const handleLoad = useCallback(async (file: File) => {
    try {
      const {
        views: loadedViews,
        activeViewId: loadedActiveViewId,
        rawData: rd,
        schemaOverrides: loadedOverrides,
        derivedColumns: loadedDerived,
      } = await loadGraph(file);
      setViews(loadedViews);
      setActiveViewId(loadedActiveViewId);
      setRawData(rd);
      setSchemaOverrides(loadedOverrides as Record<string, ExprType>);
      setDerivedColumns(
        loadedDerived.map((d) => ({ id: crypto.randomUUID(), name: d.name, expression: d.expression })),
      );
      setLoadError(null);
      const loadedActiveView = loadedViews.find((v) => v.id === loadedActiveViewId) ?? loadedViews[0];
      setAppState({ selected: new Set(), collapsed: loadedActiveView.savedCollapsed, hoveredId: null });
      cyRef.current?.viewport({
        zoom: loadedActiveView.viewport.zoom,
        pan: { x: loadedActiveView.viewport.x, y: loadedActiveView.viewport.y },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      setLoadError(`Failed to load BuDa file: ${message}`);
    }
  }, []);

  // -----------------------------------------------------------------------
  // Projection
  // -----------------------------------------------------------------------

  const handleApplyProjection = useCallback((newProjection: string[]) => {
    const currentGraph = graphRef.current;
    const currentAppState = appStateRef.current;
    const effectiveRawData = rawDataRef.current ?? graphToRawData(currentGraph);
    if (!rawDataRef.current) setRawData(effectiveRawData);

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

    setViews((prev) =>
      prev.map((v) =>
        v.id === activeViewIdRef.current
          ? { ...v, projection: newProjection, graph: newGraph }
          : v,
      ),
    );
    setAppState((prev) => ({ ...prev, collapsed: newCollapsed, selected: new Set() }));
  }, []);

  // -----------------------------------------------------------------------
  // Table mutations (edit cell, add row, delete row)
  //
  // All three share the same "rebuild every view's graph from new rawData
  // while translating collapsed state through stable keys" pattern, so the
  // logic lives in applyRawDataUpdate and the three handlers just prepare
  // the updated RawData and delegate.
  // -----------------------------------------------------------------------

  const applyRawDataUpdate = useCallback((
    newRawData: RawData,
    updateProjection?: (p: string[]) => string[],
  ) => {
    const activeVid = activeViewIdRef.current;
    const currentAppState = appStateRef.current;
    let newActiveCollapsed = currentAppState.collapsed;

    const newViews = viewsRef.current.map((view) => {
      // Empty projection means "use all columns" (keeps graphs stable during data edits).
      const baseProjection = view.projection.length > 0 ? view.projection : newRawData.allColumns;
      const newProjection = updateProjection ? updateProjection(baseProjection) : baseProjection;
      const newGraph = buildGraphFromProjection(newRawData, newProjection, view.graph);
      const isActive = view.id === activeVid;
      const oldCollapsed = isActive ? currentAppState.collapsed : view.savedCollapsed;

      const oldStableKeyMap = buildStableNodeKeyMap(view.graph.nodes);
      const collapsedKeys = new Set(
        [...oldCollapsed].map((id) => oldStableKeyMap.get(id)).filter(Boolean) as string[],
      );
      const newStableKeyMap = buildStableNodeKeyMap(newGraph.nodes);
      const newCollapsed = new Set(
        newGraph.nodes
          .filter((n) => collapsedKeys.has(newStableKeyMap.get(n.id)!))
          .map((n) => n.id),
      );

      if (isActive) newActiveCollapsed = newCollapsed;
      return { ...view, projection: newProjection, graph: newGraph, savedCollapsed: isActive ? view.savedCollapsed : newCollapsed };
    });

    setRawData(newRawData);
    setViews(newViews);
    setAppState((s) => ({ ...s, collapsed: newActiveCollapsed }));
  }, []);

  // Resolve the working rawData: use the explicit imported data when available,
  // otherwise crystallise a derived snapshot from the current graph on first edit.
  const effectiveRd = useCallback(
    () => rawDataRef.current ?? graphToRawData(graphRef.current),
    [],
  );

  const handleEditCell = useCallback((rowId: string, col: string, value: string) => {
    const rd = effectiveRd();
    const newRows = rd.rows.map((row: RawRow) =>
      row[RAW_ROW_ID_COL] === rowId ? { ...row, [col]: value } : row,
    );
    applyRawDataUpdate({ ...rd, rows: newRows });
  }, [effectiveRd, applyRawDataUpdate]);

  const handleAddRow = useCallback(() => {
    const rd = effectiveRd();
    const newRowId = crypto.randomUUID();
    const emptyRow = { [RAW_ROW_ID_COL]: newRowId } as RawRow;
    for (const col of [...rd.allColumns, ...(rd.connectedCol ? [rd.connectedCol] : [])]) {
      emptyRow[col] = "";
    }
    // Empty row produces no nodes — skip the full graph rebuild and just
    // append to rawData so the row is visible for immediate editing.
    setRawData({ ...rd, rows: [...rd.rows, emptyRow] });
  }, [effectiveRd]);

  const handleDeleteRow = useCallback((rowId: string) => {
    const rd = effectiveRd();
    const newRows = rd.rows.filter((row: RawRow) => row[RAW_ROW_ID_COL] !== rowId);
    applyRawDataUpdate({ ...rd, rows: newRows });
  }, [effectiveRd, applyRawDataUpdate]);

  const handleAddColumn = useCallback(() => {
    const rd = effectiveRd();
    const existing = new Set([...rd.allColumns, rd.connectedCol]);
    let n = 1;
    while (existing.has(`column_${n}`)) n++;
    const newCol = `column_${n}`;
    const newRows = rd.rows.map((row: RawRow) => ({ ...row, [newCol]: "" }));
    // Empty column adds no nodes — skip graph rebuild, just append to allColumns.
    setRawData({ ...rd, allColumns: [...rd.allColumns, newCol], rows: newRows });
  }, [effectiveRd]);

  const handleRenameColumn = useCallback((oldName: string, newName: string) => {
    const rd = effectiveRd();
    if (!newName.trim() || newName === oldName) return;
    // Prevent collisions with existing column names.
    const existing = new Set([...rd.allColumns, rd.connectedCol]);
    existing.delete(oldName);
    if (existing.has(newName)) return;

    const newAllColumns = rd.allColumns.map((c) => (c === oldName ? newName : c));
    const newConnectedCol = rd.connectedCol === oldName ? newName : rd.connectedCol;
    const newRows = rd.rows.map((row: RawRow) => {
      const { [oldName]: val, ...rest } = row as Record<string, string>;
      return { ...rest, [newName]: val ?? "" } as RawRow;
    });

    applyRawDataUpdate(
      { ...rd, allColumns: newAllColumns, connectedCol: newConnectedCol, rows: newRows },
      (proj) => proj.map((c) => (c === oldName ? newName : c)),
    );
  }, [effectiveRd, applyRawDataUpdate]);

  const handleDeleteColumn = useCallback((name: string) => {
    const rd = effectiveRd();
    const newAllColumns = rd.allColumns.filter((c) => c !== name);
    const newConnectedCol = rd.connectedCol === name ? "" : rd.connectedCol;
    const newRows = rd.rows.map((row: RawRow) => {
      const { [name]: _removed, ...rest } = row as Record<string, string>;
      return rest as RawRow;
    });

    applyRawDataUpdate(
      { ...rd, allColumns: newAllColumns, connectedCol: newConnectedCol, rows: newRows },
      (proj) => proj.filter((c) => c !== name),
    );
  }, [effectiveRd, applyRawDataUpdate]);

  // -----------------------------------------------------------------------
  // CSV import
  // -----------------------------------------------------------------------

  const handleCsvFile = useCallback((file: File) => {
    // Prefer a Worker to keep the UI responsive on large CSVs, but fall back to
    // main-thread parsing in test environments (no Worker) and older browsers.
    if (typeof Worker !== "undefined") {
      const worker = new Worker(new URL("./csvParse.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (e: MessageEvent<
        | { type: "ok"; rows: Record<string, string>[]; columns: string[] }
        | { type: "error"; message: string }
      >) => {
        if (e.data?.type === "ok") {
          setPendingCsv({ rows: e.data.rows, columns: e.data.columns });
        } else if (e.data?.type === "error") {
          setLoadError(`Failed to parse CSV: ${e.data.message}`);
        }
        worker.terminate();
      };
      worker.onerror = () => {
        setLoadError("Failed to parse CSV: worker error.");
        worker.terminate();
      };
      void file.text().then((text) => worker.postMessage({ type: "parse", text }));
      return;
    }

    void file.text().then((text) => {
      const { data, meta } = Papa.parse<Record<string, string>>(text, {
        header: true,
        skipEmptyLines: true,
      });
      const allCols = (meta.fields ?? []).filter((f) => f !== RAW_ROW_ID_COL);
      setPendingCsv({ rows: data, columns: allCols });
    });
  }, []);

  const handleCsvImport = useCallback((opts: CsvImportOptions) => {
    const csv = pendingCsvRef.current;
    if (!csv) return;
    const rows = withRowIds(csv.rows);
    const rawDataNew: InMemoryDataSource = {
      kind: "inmemory",
      rows,
      allColumns: csv.columns.filter((c) => c !== opts.edgeCol),
      connectedCol: opts.edgeCol,
      separator: opts.separator,
    };
    const newGraph = buildGraphFromProjection(rawDataNew, opts.hierarchy);
    const newView = createView("Default", opts.hierarchy, newGraph);
    setViews([newView]);
    setActiveViewId(newView.id);
    setRawData(rawDataNew);
    setAppState({ selected: new Set(), collapsed: new Set(), hoveredId: null });
    setPendingCsv(null);
  }, []);

  // -----------------------------------------------------------------------
  // Misc handlers
  // -----------------------------------------------------------------------

  const handleCanvasDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      if (!file) return;
      if (file.name.endsWith(".csv")) {
        handleCsvFile(file);
      } else {
        void handleLoad(file);
      }
    },
    [handleLoad, handleCsvFile],
  );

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

  const handleOpenClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
    const startX     = e.clientX;
    const startWidth = sidebarWidth;

    const onMove = (ev: MouseEvent) => {
      setSidebarWidth(Math.max(200, Math.min(600, startWidth + ev.clientX - startX)));
    };
    const onUp = () => {
      setIsResizing(false);
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }, [sidebarWidth]);

  // -----------------------------------------------------------------------
  // Derived values for UI
  // -----------------------------------------------------------------------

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

  // -----------------------------------------------------------------------
  // Schema inference + derived column evaluation (Phase E)
  // -----------------------------------------------------------------------

  const inferredSchema = useMemo(() => inferSchema(effectiveRawData), [effectiveRawData]);

  const baseSchema = useMemo(() => {
    const s = toSchema(inferredSchema);
    for (const [col, type] of Object.entries(schemaOverrides)) {
      if (col in s) s[col] = type;
    }
    return s;
  }, [inferredSchema, schemaOverrides]);

  const { augmentedData, errors: derivedErrors, effectiveSchema } = useMemo(
    () => evaluateDerivedColumns(effectiveRawData, baseSchema, derivedColumns),
    [effectiveRawData, baseSchema, derivedColumns],
  );

  const derivedColumnNames = useMemo(
    () => new Set(derivedColumns.map(d => d.name)),
    [derivedColumns],
  );

  // Derived column handlers
  const handleAddDerivedColumn = useCallback(() => {
    setDerivedColumns(prev => [
      ...prev,
      { id: crypto.randomUUID(), name: `col_${prev.length + 1}`, expression: "" },
    ]);
  }, []);

  const handleUpdateDerivedColumn = useCallback(
    (id: string, changes: Partial<Pick<DerivedColumnDef, "name" | "expression">>) => {
      setDerivedColumns(prev =>
        prev.map(c => (c.id === id ? { ...c, ...changes } : c)),
      );
    },
    [],
  );

  const handleDeleteDerivedColumn = useCallback((id: string) => {
    setDerivedColumns(prev => prev.filter(c => c.id !== id));
  }, []);

  // -----------------------------------------------------------------------
  // Render
  // -----------------------------------------------------------------------

  return (
    <>
    <div style={{ width: "100vw", height: "100vh", display: "flex", flexDirection: "column" }}>
      {/* Toolbar */}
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
              const c = cyRef.current;
              if (!c) return;
              const pan = c.pan();
              void saveGraph({
                rawData,
                views,
                activeViewId,
                activeGraph: graphRef.current,
                activeCollapsed: appStateRef.current.collapsed,
                viewport: { x: pan.x, y: pan.y, zoom: c.zoom() },
                schemaOverrides,
                derivedColumns,
              });
            }}
            className="toolbar-btn"
          >
            Save
          </button>
        </div>
      </div>
      {loadError !== null && (
        <div
          role="alert"
          style={{
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "8px 12px",
            borderBottom: "1px solid #fee2e2",
            background: "#fef2f2",
            color: "#991b1b",
            fontSize: 12,
          }}
        >
          <div style={{ flex: 1 }}>{loadError}</div>
          <button
            type="button"
            className="toolbar-btn"
            onClick={() => setLoadError(null)}
            aria-label="Dismiss load error"
          >
            Dismiss
          </button>
        </div>
      )}

      <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
        {/* Sidebar */}
        <div style={{
          width: sidebarWidth,
          flexShrink: 0,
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
                  <div style={{ fontSize: 12, fontWeight: 600, color: "#374151" }}>Data source</div>
                  <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2 }}>
                    Import a `.csv` or `.buda.zip` file.
                  </div>
                </div>
                <button onClick={handleOpenClick} className="toolbar-btn">
                  {rawData ? "Re-import…" : "Import…"}
                </button>
              </div>
              <SchemaPanel
                schema={inferredSchema}
                columns={effectiveRawData.allColumns}
                overrides={schemaOverrides}
                onOverride={(col, type) =>
                  setSchemaOverrides(prev => ({ ...prev, [col]: type }))
                }
              />
              <DerivedColumnsPanel
                columns={derivedColumns}
                schema={effectiveSchema}
                externalErrors={derivedErrors}
                onAdd={handleAddDerivedColumn}
                onUpdate={handleUpdateDerivedColumn}
                onDelete={handleDeleteDerivedColumn}
              />
              <TableView
                graph={graph}
                rawData={augmentedData}
                readOnlyColumns={derivedColumnNames}
                onEditCell={handleEditCell}
                onAddRow={handleAddRow}
                onDeleteRow={handleDeleteRow}
                onAddColumn={handleAddColumn}
                onRenameColumn={handleRenameColumn}
                onDeleteColumn={handleDeleteColumn}
              />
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
                    const c = cyRef.current;
                    if (!c) return;
                    const ext = c.extent();
                    setGraph((prev) => {
                      const { graph: next } = addNode(prev, {
                        x: (ext.x1 + ext.x2) / 2,
                        y: (ext.y1 + ext.y2) / 2,
                      });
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
                  onToggleCollapse={(id) =>
                    setAppState((prev) => {
                      const next = new Set(prev.collapsed);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      return { ...prev, collapsed: next };
                    })
                  }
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

        {/* Resize handle */}
        <div
          onMouseDown={handleResizeStart}
          style={{
            width: 5,
            flexShrink: 0,
            cursor: "col-resize",
            background: isResizing ? "#3b82f6" : "#e5e7eb",
            transition: isResizing ? "none" : "background 0.15s",
            zIndex: 10,
          }}
          onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = "#3b82f6"; }}
          onMouseLeave={e => { if (!isResizing) (e.currentTarget as HTMLElement).style.background = "#e5e7eb"; }}
        />

        {/* Canvas area */}
        <div
          style={{ flex: 1, position: "relative", display: "flex", flexDirection: "column", pointerEvents: isResizing ? "none" : undefined }}
        >
          {/* View tab bar */}
          <ViewTabBar
            views={views}
            activeViewId={activeViewId}
            onSwitch={handleSwitchView}
            onAdd={handleAddView}
            onDelete={handleDeleteView}
            onRename={handleRenameView}
          />

          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,.csv"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                if (f.name.endsWith(".csv")) {
                  handleCsvFile(f);
                } else {
                  void handleLoad(f);
                }
              }
              e.target.value = "";
            }}
          />
          <div
            ref={containerRef}
            data-testid="graph-canvas"
            style={{ flex: 1 }}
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
        const ancestorRelated = isAncestorOf(graph, id1, id2) || isAncestorOf(graph, id2, id1);
        if (ancestorRelated) return null;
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

      {pendingCsv !== null && (
        <CsvImportDialog
          columns={pendingCsv.columns}
          onImport={handleCsvImport}
          onCancel={() => setPendingCsv(null)}
        />
      )}

      {contextMenu !== null && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          items={[
            {
              label: "Add node",
              action: () =>
                setGraph((prev) => {
                  const { graph: next } = addNode(prev, { x: contextMenu.modelX, y: contextMenu.modelY });
                  return next;
                }),
            },
            ...(canGroupSelectedNodes
              ? [
                  {
                    label: "Group into parent",
                    action: () => {
                      const { graph: next, parentId } = createParentNode(
                        graphRef.current,
                        appStateRef.current.selected,
                      );
                      setGraph(next);
                      if (parentId !== null) {
                        setAppState((s) => ({ ...s, selected: new Set([parentId]) }));
                      }
                    },
                  },
                ]
              : []),
          ]}
        />
      )}
    </div>
    </>
  );
}
