import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Core, LayoutOptions } from "cytoscape";
import { initCytoscape, renderGraph, applyRuleHighlight, fitToContent } from "./renderer";
import {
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
} from "./graph";
import SidePanel from "./SidePanel";
import Papa from "papaparse";
import { saveGraph, loadGraph } from "./loadSave";
import TableView from "./TableView";
import ProjectionPanel from "./ProjectionPanel";
import CsvImportDialog from "./CsvImportDialog";
import type { CsvImportOptions } from "./CsvImportDialog";
import { buildGraphFromProjection, buildStableNodeKeyMap, graphToRawData, withRowIds, RAW_ROW_ID_COL, type RawRow, type InMemoryDataSource } from "./projection";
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
import { parse } from "./expr/parser";
import { evaluate, makeClock } from "./expr/eval";
import SearchBox, { type SearchMode } from "./ui/SearchBox";
import LayoutMenu, { type LayoutName } from "./ui/LayoutMenu";
import { useBudaStore, selectActiveView, loadResultToStoreState } from "./store";
import { initialCollapsed, exceedsOverviewBudget } from "./initialCollapse";
import { packLayout } from "./packLayout";
import { usesPackedLayout } from "./visibleGraph";
import { moveDisplayedNodes } from "./visibleGraph";
import ViewSwitcher from "./ViewSwitcher";
import SectionHeader from "./ui/SectionHeader";
import { createStylePipelineMemo, type RuleStats } from "./pipeline";
import { computeRollup, buildNodeContext, buildEdgeContext } from "./aggregate";
import { evaluateRuleSet, evaluateEdgeRuleSet } from "./ruleEval";
import type { RuleEvalResult } from "./ruleEval";
import { runtimeRenderState } from "./styling";
import type { TargetProperty, StyleToken, StyleRule } from "./styling";
import RulesPanel from "./RulesPanel";
import RuleEditor from "./RuleEditor";
import NodeInspector from "./NodeInspector";
import EdgeInspector from "./EdgeInspector";
import Button from "./ui/Button";

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

export default function App() {
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cyRef = useRef<Core | null>(null);
  const [cy, setCy] = useState<Core | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(320);
  const [isResizing, setIsResizing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingCsv, setPendingCsv] = useState<{ rows: Record<string, string>[]; columns: string[] } | null>(null);
  const pendingCsvRef = useRef(pendingCsv);
  useEffect(() => { pendingCsvRef.current = pendingCsv; }, [pendingCsv]);

  // -----------------------------------------------------------------------
  // Store — persistent/semantic state
  // -----------------------------------------------------------------------

  const mutate          = useBudaStore((s) => s.mutate);
  const undo            = useBudaStore((s) => s.undo);
  const redo            = useBudaStore((s) => s.redo);
  const storeSetRawData = useBudaStore((s) => s.setRawData);
  const replaceAll      = useBudaStore((s) => s.replaceAll);
  const views           = useBudaStore((s) => s.views);
  const activeViewId    = useBudaStore((s) => s.activeViewId);
  const rawData         = useBudaStore((s) => s.rawData);
  const schemaOverrides = useBudaStore((s) => s.schemaOverrides);
  const derivedColumns  = useBudaStore((s) => s.derivedColumnDefs);
  const activeView      = useBudaStore(selectActiveView);
  const graph           = activeView.graph;
  const projection      = activeView.projection;

  // -----------------------------------------------------------------------
  // Ephemeral UI state — not persisted
  // -----------------------------------------------------------------------

  const [appState, setAppState] = useState<AppState>(defaultAppState());

  // ---- Left-panel mode: list of formatting rules, or drilled-down editor ----
  type LeftPanelMode =
    | { kind: "list" }
    | { kind: "rule"; id: string; property: TargetProperty };
  const [leftPanelMode, setLeftPanelMode] = useState<LeftPanelMode>({ kind: "list" });

  // ---- Pipeline version: incremented after each style pipeline run ----
  // Used to re-snapshot computedColours from runtimeRenderState without
  // adding runtimeRenderState (a mutable singleton) to a useMemo dep.
  const [pipelineVersion, setPipelineVersion] = useState(0);

  // ---- Rule statistics from the most recent pipeline run ----
  // Drives the Rules panel's "matches N" counter, the overridden-by-later
  // indicator, and rule-hover highlighting on the canvas. Stored in state
  // (rather than recomputed on demand) so a single pipeline pass powers
  // every consumer; recomputing inside RulesPanel would be O(rules ×
  // elements) per render.
  const [ruleStats, setRuleStats] = useState<RuleStats>(() => ({ matches: new Map(), wins: new Map() }));

  // ---- Hovered rule id — populated when the user hovers a rule row. ----
  // Pure UI state; no listener writes back from Cytoscape. The render-side
  // effect below reads this and toggles a CSS class on matching elements.
  const [hoveredRuleId, setHoveredRuleId] = useState<string | null>(null);

  // ---- Status-bar search ----
  // Two modes: name (case-insensitive substring on node.label, the default)
  // and expression (full DSL predicate evaluated per node). Matches replace
  // appState.selected so the canvas / tree / inspector all converge on the
  // search result. Mode flip converts the query in either direction
  // (see nameToExpr / exprToName below).
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMode, setSearchMode] = useState<SearchMode>("name");

  // ---- Middle panel width (tree + inspector) ----
  const [middleWidth, setMiddleWidth] = useState(280);
  const [isMiddleResizing, setIsMiddleResizing] = useState(false);

  // -----------------------------------------------------------------------
  // Refs for stable callbacks (avoid stale closures in event handlers)
  // -----------------------------------------------------------------------

  const graphRef    = useRef<Graph>(graph);
  const appStateRef = useRef<AppState>(appState);
  const rawDataRef  = useRef<InMemoryDataSource | null>(rawData);

  useEffect(() => { graphRef.current = graph; }, [graph]);
  useEffect(() => { appStateRef.current = appState; }, [appState]);
  useEffect(() => { rawDataRef.current = rawData; }, [rawData]);

  // -----------------------------------------------------------------------
  // Stable setGraph — always targets the active view; always undoable.
  // -----------------------------------------------------------------------

  const setGraph = useCallback((updater: Graph | ((g: Graph) => Graph)) => {
    mutate((draft) => {
      const view = draft.views.find((v) => v.id === draft.activeViewId);
      if (!view) return;
      view.graph = typeof updater === "function" ? updater(view.graph) : updater;
    });
  }, [mutate]);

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
    onUndo: undo,
    onRedo: redo,
    onSave: useCallback(() => {
      const c = cyRef.current;
      if (!c) return;
      const pan = c.pan();
      const { views: v, activeViewId: avid, rawData: rd, schemaOverrides: so, derivedColumnDefs: dcd } =
        useBudaStore.getState();
      void saveGraph({
        rawData: rd,
        views: v,
        activeViewId: avid,
        activeGraph: graphRef.current,
        activeCollapsed: appStateRef.current.collapsed,
        viewport: { x: pan.x, y: pan.y, zoom: c.zoom() },
        schemaOverrides: so,
        derivedColumns: dcd,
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


  // Memoize so graphToRawData() is not called with a fresh object every render,
  // which would cascade through augmentedData (useMemo dep) and cause the
  // render effect to fire on every render — an infinite loop when the effect
  // calls setPipelineVersion.
  const effectiveRawData = useMemo(
    () => rawData ?? graphToRawData(graph),
    [rawData, graph],
  );
  const effectiveProjection = projection.length > 0 ? projection : effectiveRawData.allColumns;
  const projectionPanelKey = `${effectiveRawData.allColumns.join(" ")}::${effectiveProjection.join(" ")}`;

  // -----------------------------------------------------------------------
  // Schema inference + derived column evaluation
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

  // Set by an import; the next render frames the canvas and clears it.
  const framePendingRef = useRef(false);

  // One memo per App instance: it remembers the last style pass so that a
  // render whose pipeline inputs did not change can reuse it.
  const [stylePipeline] = useState(createStylePipelineMemo);

  useEffect(() => {
    if (!cyRef.current) return;
    // Steps 1-4 — Style: evaluate rule sets and populate runtimeRenderState.
    // Skipped when only appState changed (expand / collapse, selection,
    // hover): none of those is an input of the style pass, and re-running
    // it was 83% of a toggle on a 10k-node import (bench/RESULTS.md §8).
    const { result, reran } = stylePipeline({
      graph,
      ruleSets: activeView.ruleSets,
      manualOverrides: activeView.manualOverrides,
      augRows: augmentedData.rows,
      schema: effectiveSchema,
      separator: augmentedData.separator,
      projection: effectiveProjection,
    });
    // Steps 5-7 — Cull / Lift / Render.
    renderGraph(cyRef.current, graph, appState, result.ruleHiddenNodeIds, result.ruleHiddenEdgeIds);
    if (framePendingRef.current) {
      framePendingRef.current = false;
      fitToContent(cyRef.current);
    }
    // Only a fresh pass has anything new for React. Setting state on every
    // render would also cost a second commit of the whole tree per toggle.
    if (!reran) return;
    setRuleStats(result.ruleStats);
    // Bump version so computedColours useMemo re-snapshots runtimeRenderState.
    setPipelineVersion(v => v + 1);
  }, [stylePipeline, graph, appState, activeView.ruleSets, activeView.manualOverrides, augmentedData, effectiveSchema, effectiveProjection]);

  // Rule-hover highlight — separate effect so the cursor moving between
  // rule rows doesn't trigger a full pipeline + renderGraph reconcile. Only
  // a CSS class flips on the matching elements; renderer.ts owns the
  // Cytoscape API call. Data flow stays one-way (React → renderer).
  //
  // It runs after the render effect above (effects run in source order) and
  // again whenever the set of elements on the canvas may have changed:
  // a new style pass (ruleStats) or a toggle (appState.collapsed). The
  // canvas holds visible elements only, so a match that has just been
  // expanded into view has no class yet.
  const collapsed = appState.collapsed;
  useEffect(() => {
    if (!cyRef.current) return;
    const ids = hoveredRuleId ? ruleStats.matches.get(hoveredRuleId) ?? new Set<string>() : new Set<string>();
    applyRuleHighlight(cyRef.current, ids);
  }, [hoveredRuleId, ruleStats, collapsed]);

  // -----------------------------------------------------------------------
  // View switching — snapshot current state, restore new view's state
  // -----------------------------------------------------------------------

  const handleSwitchView = useCallback((newViewId: string) => {
    const { activeViewId: currentViewId } = useBudaStore.getState();
    if (newViewId === currentViewId) return;

    const pan = cyRef.current?.pan() ?? { x: 0, y: 0 };
    const zoom = cyRef.current?.zoom() ?? 1;

    mutate((draft) => {
      const current = draft.views.find((v) => v.id === draft.activeViewId);
      if (current) {
        current.savedCollapsed = appStateRef.current.collapsed;
        current.viewport = { x: pan.x, y: pan.y, zoom };
      }
      draft.activeViewId = newViewId;
    });

    const newView = useBudaStore.getState().views.find((v) => v.id === newViewId);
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
  }, [mutate]);

  // -----------------------------------------------------------------------
  // View CRUD
  // -----------------------------------------------------------------------

  // Add a NEW BLANK projection: same projection columns and current layout
  // (so the user has a familiar starting point), but empty rule sets and
  // overrides. "Duplicate" semantics are intentionally not exposed — users
  // who want a fork can add rules manually after Add Projection.
  const handleAddBlankView = useCallback(() => {
    const pan = cyRef.current?.pan() ?? { x: 0, y: 0 };
    const zoom = cyRef.current?.zoom() ?? 1;

    mutate((draft) => {
      const current = draft.views.find((v) => v.id === draft.activeViewId);
      if (!current) return;

      // Snapshot current viewport into the current view before branching.
      current.savedCollapsed = appStateRef.current.collapsed;
      current.viewport = { x: pan.x, y: pan.y, zoom };

      const baseName = current.name;
      const existingNames = new Set(draft.views.map((v) => v.name));
      let newName = `${baseName} (2)`;
      let counter = 2;
      while (existingNames.has(newName)) {
        counter++;
        newName = `${baseName} (${counter})`;
      }

      const newView = createView(newName, current.projection, graphRef.current);
      newView.savedCollapsed = new Set(appStateRef.current.collapsed);
      newView.viewport = { x: pan.x, y: pan.y, zoom };
      // Blank rule sets + blank overrides — `createView` already sets these.

      draft.views.push(newView);
      // Switch to the new projection so the user can start editing it.
      draft.activeViewId = newView.id;
    });
  }, [mutate]);

  const handleDeleteView = useCallback((id: string) => {
    const { views: currentViews } = useBudaStore.getState();
    if (currentViews.length <= 1) return;

    const idx = currentViews.findIndex((v) => v.id === id);
    const deletingActive = id === useBudaStore.getState().activeViewId;
    const nextView = deletingActive
      ? currentViews[idx > 0 ? idx - 1 : 1]
      : null;

    mutate((draft) => {
      draft.views.splice(idx, 1);
      if (deletingActive && nextView) {
        draft.activeViewId = nextView.id;
      }
    });

    if (deletingActive && nextView) {
      const v = useBudaStore.getState().views.find((vv) => vv.id === nextView.id);
      if (v) {
        setAppState((s) => ({ ...s, selected: new Set(), hoveredId: null, collapsed: v.savedCollapsed }));
        cyRef.current?.viewport({ zoom: v.viewport.zoom, pan: { x: v.viewport.x, y: v.viewport.y } });
      }
    }
  }, [mutate]);

  const handleRenameView = useCallback((id: string, name: string) => {
    mutate((draft) => {
      const view = draft.views.find((v) => v.id === id);
      if (view) view.name = name;
    });
  }, [mutate]);

  // -----------------------------------------------------------------------
  // Load
  // -----------------------------------------------------------------------

  const handleLoad = useCallback(async (file: File) => {
    try {
      const result = await loadGraph(file);
      replaceAll(loadResultToStoreState(result));
      setLoadError(null);
      const loadedActiveView = result.views.find((v) => v.id === result.activeViewId) ?? result.views[0];
      setAppState({ selected: new Set(), collapsed: loadedActiveView.savedCollapsed, hoveredId: null });
      cyRef.current?.viewport({
        zoom: loadedActiveView.viewport.zoom,
        pan: { x: loadedActiveView.viewport.x, y: loadedActiveView.viewport.y },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      setLoadError(`Failed to load BuDa file: ${message}`);
    }
  }, [replaceAll]);

  // -----------------------------------------------------------------------
  // Projection
  // -----------------------------------------------------------------------

  const handleApplyProjection = useCallback((newProjection: string[]) => {
    const currentGraph = graphRef.current;
    const currentAppState = appStateRef.current;
    const effectiveRawData = rawDataRef.current ?? graphToRawData(currentGraph);
    if (!rawDataRef.current) storeSetRawData(effectiveRawData);

    const oldStableKeyMap = buildStableNodeKeyMap(currentGraph.nodes);
    const collapsedKeys = new Set(
      [...currentAppState.collapsed]
        .map((id) => oldStableKeyMap.get(id))
        .filter(Boolean) as string[],
    );

    const newGraph = buildGraphFromProjection(effectiveRawData, newProjection, currentGraph);

    const newStableKeyMap = buildStableNodeKeyMap(newGraph.nodes);
    let newCollapsed: Set<string>;
    if (exceedsOverviewBudget(newGraph)) {
      // Large graph: containers the user has not seen yet start collapsed
      // (see initialCollapse.ts). Containers that survive the projection
      // change keep the state they had — expanded stays expanded.
      const oldKeys = new Set(oldStableKeyMap.values());
      const stillExpanded = new Set(
        newGraph.nodes
          .filter((n) => {
            const key = newStableKeyMap.get(n.id)!;
            return oldKeys.has(key) && !collapsedKeys.has(key);
          })
          .map((n) => n.id),
      );
      newCollapsed = initialCollapsed(newGraph, stillExpanded);
    } else {
      newCollapsed = new Set(
        newGraph.nodes
          .filter((n) => collapsedKeys.has(newStableKeyMap.get(n.id)!))
          .map((n) => n.id),
      );
    }

    mutate((draft) => {
      const view = draft.views.find((v) => v.id === draft.activeViewId);
      if (!view) return;
      view.projection = newProjection;
      view.graph = newGraph;
    });
    setAppState((prev) => ({ ...prev, collapsed: newCollapsed, selected: new Set() }));
  }, [mutate, storeSetRawData]);

  // -----------------------------------------------------------------------
  // Table mutations (edit cell, add row, delete row)
  // -----------------------------------------------------------------------

  const applyRawDataUpdate = useCallback((
    newRawData: InMemoryDataSource,
    updateProjection?: (p: string[]) => string[],
  ) => {
    const { activeViewId: activeVid, views: currentViews } = useBudaStore.getState();
    const currentAppState = appStateRef.current;
    let newActiveCollapsed = currentAppState.collapsed;

    const updatedViews = currentViews.map((view) => {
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

    storeSetRawData(newRawData);
    mutate((draft) => { draft.views = updatedViews; });
    setAppState((s) => ({ ...s, collapsed: newActiveCollapsed }));
  }, [mutate, storeSetRawData]);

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
    storeSetRawData({ ...rd, rows: [...rd.rows, emptyRow] });
  }, [effectiveRd, storeSetRawData]);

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
    storeSetRawData({ ...rd, allColumns: [...rd.allColumns, newCol], rows: newRows });
  }, [effectiveRd, storeSetRawData]);

  const handleRenameColumn = useCallback((oldName: string, newName: string) => {
    const rd = effectiveRd();
    if (!newName.trim() || newName === oldName) return;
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
    // Main-thread fallback shared by: jsdom tests (no Worker global), older
    // browsers, and the worker-onerror recovery path below. Parsing small-to-
    // medium CSVs here is fine; only large files benefit from the worker.
    const parseMainThread = () => {
      void file.text().then((text) => {
        const { data, meta } = Papa.parse<Record<string, string>>(text, {
          header: true,
          skipEmptyLines: true,
        });
        const allCols = (meta.fields ?? []).filter((f) => f !== RAW_ROW_ID_COL);
        setPendingCsv({ rows: data, columns: allCols });
      });
    };

    if (typeof Worker === "undefined") {
      parseMainThread();
      return;
    }

    // Try the worker path. If the worker fails to instantiate or emits an
    // ErrorEvent (can happen with Vite 8's CJS→ESM interop for module
    // workers on some environments), silently fall back to main-thread
    // parsing rather than surfacing a confusing "worker error" to the user.
    let worker: Worker;
    try {
      worker = new Worker(new URL("./csvParse.worker.ts", import.meta.url), {
        type: "module",
      });
    } catch {
      parseMainThread();
      return;
    }

    let settled = false;
    worker.onmessage = (e: MessageEvent<
      | { type: "ok"; rows: Record<string, string>[]; columns: string[] }
      | { type: "error"; message: string }
    >) => {
      settled = true;
      if (e.data?.type === "ok") {
        setPendingCsv({ rows: e.data.rows, columns: e.data.columns });
      } else if (e.data?.type === "error") {
        setLoadError(`Failed to parse CSV: ${e.data.message}`);
      }
      worker.terminate();
    };
    worker.onerror = () => {
      if (settled) return;
      settled = true;
      worker.terminate();
      // Worker died before we got a result — fall back transparently.
      parseMainThread();
    };
    void file.text().then((text) => worker.postMessage({ type: "parse", text }));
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
    // A CSV has no positions. Start from a nested grid (packLayout.ts)
    // instead of the projection's one-node-per-80-px staircase, which the
    // user had to untangle by hand and which put a large import hundreds of
    // thousands of pixels off screen. On a small graph these are ordinary
    // stored positions, free to rearrange. A large graph is laid out from
    // what is visible on every render (visibleGraph.ts) and does not read
    // them.
    const newGraph = packLayout(buildGraphFromProjection(rawDataNew, opts.hierarchy));
    const newView = createView("Default", opts.hierarchy, newGraph);
    replaceAll({
      views: [newView],
      activeViewId: newView.id,
      rawData: rawDataNew,
    });
    // Small imports open fully expanded, as always. Above the element
    // budget the import opens as a collapsed overview (initialCollapse.ts).
    setAppState({ selected: new Set(), collapsed: initialCollapsed(newGraph), hoveredId: null });
    // Nothing else points the viewport at a new graph: frame it once it is
    // on the canvas (the render effect consumes this).
    framePendingRef.current = true;
    setPendingCsv(null);
  }, [replaceAll]);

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

  // -----------------------------------------------------------------------
  // Auto-layout
  //
  // Run a Cytoscape built-in layout against the current node selection (or
  // the whole graph if nothing is selected). After Cy fires layoutstop,
  // read every non-parent node's new position back and persist via
  // setGraph — Layer 2 (canonical graph) holds positions, so this is the
  // standard "Cy event handler writes Layer 2 once" pattern (same as
  // useDragDrop after dragfree). The renderer remains the only continuous
  // path between Layer 2 and Cy.
  // -----------------------------------------------------------------------
  const handleApplyLayout = useCallback((name: LayoutName) => {
    const cy = cyRef.current;
    if (!cy) return;
    // Not reachable on a large graph: the app lays those out itself on
    // every render, so LayoutMenu is disabled there (`automatic`).

    // Selection drives scope. cy.$(':selected') returns the full
    // selected sub-collection (nodes + any selected edges); cy.elements()
    // returns everything. Either way, Cytoscape decides which elements
    // to reposition and uses any included edges as layout-time
    // relationships (cose et al.).
    const target = appState.selected.size > 0
      ? cy.$(":selected")
      : cy.elements();

    cy.one("layoutstop", () => {
      // Cytoscape holds the visible graph only, so the layout arranged
      // exactly what the user can see. Read back every box that is drawn
      // without children: a leaf takes its new position; a collapsed
      // container carries its hidden subtree with it, rigidly
      // (moveDisplayedNodes). Expanded compounds are placed by Cytoscape
      // from their children and are skipped — their children are read.
      // Nodes that are not on the canvas are not touched.
      const moved = new Map<string, { x: number; y: number }>();
      cy.nodes().forEach((cyNode) => {
        if (cyNode.isParent()) return;
        const pos = cyNode.position();
        moved.set(cyNode.id(), { x: pos.x, y: pos.y });
      });
      setGraph((prev) => moveDisplayedNodes(prev, moved));

      // Frame what was laid out, now that every node is where it will
      // stay. See `fit: false` below for why Cytoscape does not do this.
      fitToContent(cy, { eles: target, padding: 200, maxZoom: Infinity, animate: true });
    });

    // Layout-specific options.
    //
    //   fit: false    — the app frames the result itself, on layoutstop
    //                   (above). With `animate`, Cytoscape computes its
    //                   fit before the nodes move (boundingBoxAt), and
    //                   there it measures a compound that contains
    //                   another compound around the inner one's old box.
    //                   With nested containers the viewport is therefore
    //                   fitted to a mix of the old and the new
    //                   arrangement: a little too far out on a small
    //                   graph, and until nothing is visible when the old
    //                   arrangement was large (a 10,000-row import,
    //                   500,000 px tall, laid out as a grid: zoom 0.0003).
    //   The framing itself is unchanged: the laid-out collection, so a
    //   selection-only layout centres on just those nodes, with 200
    //   screen px of margin on every side.
    //   randomize: false (cose only) — a re-run gently improves the
    //                   existing arrangement instead of restarting
    //                   from random.
    //
    // Cytoscape's LayoutOptions is a discriminated union per layout
    // name; the cast is safe because every LayoutName entry is a real
    // Cytoscape built-in.
    const opts = (name === "cose"
      ? { name: "cose", animate: true, fit: false, randomize: false }
      : { name, animate: true, fit: false }) as LayoutOptions;

    target.layout(opts).run();
  }, [appState.selected, setGraph]);

  const handleGroupSelected = useCallback(() => {
    const { graph: next, parentId } = createParentNode(
      graphRef.current,
      appStateRef.current.selected,
    );
    setGraph(next);
    if (parentId !== null) {
      setAppState((s) => ({ ...s, selected: new Set([parentId]) }));
    }
  }, [setGraph]);

  const handleOpenClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  // Snapshot the canvas pan/zoom + active view+graph and persist to a
  // .buda.zip. Used by the Save button in the left panel; previously inlined
  // into the toolbar's onClick — extracted so the Button primitive's onClick
  // signature matches.
  const handleSave = useCallback(() => {
    const c = cyRef.current;
    if (!c) return;
    const pan = c.pan();
    const { views: v, activeViewId: avid, rawData: rd, schemaOverrides: so, derivedColumnDefs: dcd } =
      useBudaStore.getState();
    void saveGraph({
      rawData: rd,
      views: v,
      activeViewId: avid,
      activeGraph: graphRef.current,
      activeCollapsed: appStateRef.current.collapsed,
      viewport: { x: pan.x, y: pan.y, zoom: c.zoom() },
      schemaOverrides: so,
      derivedColumns: dcd,
    });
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


  // Derived column handlers
  const handleAddDerivedColumn = useCallback(() => {
    mutate((draft) => {
      draft.derivedColumnDefs.push({
        id: crypto.randomUUID(),
        name: `col_${draft.derivedColumnDefs.length + 1}`,
        expression: "",
      });
    });
  }, [mutate]);

  const handleUpdateDerivedColumn = useCallback(
    (id: string, changes: Partial<Pick<DerivedColumnDef, "name" | "expression">>) => {
      mutate((draft) => {
        const col = draft.derivedColumnDefs.find((c) => c.id === id);
        if (col) Object.assign(col, changes);
      });
    },
    [mutate],
  );

  const handleDeleteDerivedColumn = useCallback((id: string) => {
    mutate((draft) => {
      const idx = draft.derivedColumnDefs.findIndex((c) => c.id === id);
      if (idx !== -1) draft.derivedColumnDefs.splice(idx, 1);
    });
  }, [mutate]);

  const handleSetSchemaOverride = useCallback((col: string, type: ExprType) => {
    mutate((draft) => {
      draft.schemaOverrides = { ...draft.schemaOverrides, [col]: type };
    });
  }, [mutate]);

  // -----------------------------------------------------------------------
  // Rollup data — for the node inspector (recomputed when graph/data changes)
  // -----------------------------------------------------------------------

  const rollupData = useMemo(
    () => computeRollup(graph, augmentedData.rows, effectiveSchema, augmentedData.separator),
    [graph, augmentedData, effectiveSchema],
  );

  // -----------------------------------------------------------------------
  // Computed colours / overriddenIds — for tree colour dots and ◆ markers
  // -----------------------------------------------------------------------

  const computedColours = useMemo(() => {
    const map = new Map<string, string>();
    for (const node of graph.nodes) {
      const colour = runtimeRenderState.get(node.id)?.colour;
      if (colour) map.set(node.id, colour);
    }
    return map;
  // pipelineVersion is the reactive signal that runtimeRenderState was updated.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, pipelineVersion]);

  const overriddenIds = useMemo(() => {
    const ids = new Set<string>();
    for (const [nodeId, overrideMap] of Object.entries(activeView.manualOverrides)) {
      if (Object.keys(overrideMap).length > 0) ids.add(nodeId);
    }
    return ids;
  }, [activeView.manualOverrides]);

  // The single selected node (for the inspector) — only when exactly 1 selected.
  const selectedNode = useMemo(() => {
    if (appState.selected.size !== 1) return null;
    const [id] = appState.selected;
    return graph.nodes.find(n => n.id === id) ?? null;
  }, [appState.selected, graph.nodes]);

  // Ancestor labels root → immediate parent, used as the inspector's
  // breadcrumb subtitle. Empty when the selected node is a root. Computed
  // here so NodeInspector stays pure; passing the full graph would couple
  // it to graph traversal it doesn't otherwise need.
  const selectedNodeParentPath = useMemo((): string[] => {
    if (!selectedNode) return [];
    const byId = new Map(graph.nodes.map(n => [n.id, n]));
    const path: string[] = [];
    let cursor = selectedNode.parent ? byId.get(selectedNode.parent) : undefined;
    while (cursor) {
      path.unshift(cursor.label);
      cursor = cursor.parent ? byId.get(cursor.parent) : undefined;
    }
    return path;
  }, [selectedNode, graph.nodes]);

  // The single selected edge (for the EdgeInspector). Only populated when
  // exactly one element is selected AND it isn't a node — nodes and edges
  // share the `nextId` sequence so we disambiguate by lookup.
  const selectedEdge = useMemo(() => {
    if (appState.selected.size !== 1) return null;
    if (selectedNode !== null) return null;
    const [id] = appState.selected;
    return graph.edges.find(e => e.id === id) ?? null;
  }, [appState.selected, graph.edges, selectedNode]);

  // Row ids backing the current node selection. A node corresponds to an
  // equivalence class of rows — for a leaf that's a single row, for a
  // parent it's every leaf row in the subtree. Edges are intentionally
  // skipped: edges aren't rows. Wired to TableView so the Data tab
  // highlights "this is what's selected on the canvas" without the user
  // having to scan the table by eye.
  const selectedRowIds = useMemo((): Set<string> => {
    if (appState.selected.size === 0) return new Set();
    const childrenByParent = new Map<string, string[]>();
    for (const n of graph.nodes) {
      if (n.parent !== null) {
        const arr = childrenByParent.get(n.parent) ?? [];
        arr.push(n.id);
        childrenByParent.set(n.parent, arr);
      }
    }
    const nodeById = new Map(graph.nodes.map(n => [n.id, n]));
    const out = new Set<string>();
    const visit = (id: string) => {
      const node = nodeById.get(id);
      if (!node) return;
      const children = childrenByParent.get(id);
      if (!children || children.length === 0) {
        // Leaf — emit the row id graphToRawData uses (sourceRowId for
        // CSV-backed leaves, node.id fallback for annotation leaves).
        out.add(node.sourceRowId ?? node.id);
      } else {
        for (const child of children) visit(child);
      }
    };
    for (const id of appState.selected) {
      // Only walk node selections; edge ids resolve to undefined nodes.
      if (nodeById.has(id)) visit(id);
    }
    return out;
  }, [appState.selected, graph.nodes]);

  // Rule trace for the selected element (spec §5.8). Computed on demand
  // rather than persisted by the pipeline — trace is O(rules) per property
  // and the pipeline already walks rules per element, but reusing the work
  // would require caching RuleEvalResult by element id across a pipeline
  // run. Cheaper to re-evaluate here for the one selected element.
  const nodeTrace = useMemo((): Partial<Record<TargetProperty, RuleEvalResult>> => {
    if (!selectedNode) return {};
    const nodeById = new Map(graph.nodes.map(n => [n.id, n]));
    const ctx = buildNodeContext(
      selectedNode, augmentedData.rows, effectiveSchema, augmentedData.separator,
      rollupData.rollup, rollupData.sysVars, effectiveProjection, nodeById,
    );
    const ov = activeView.manualOverrides[selectedNode.id] ?? {};
    return {
      nodeColour:     evaluateRuleSet(activeView.ruleSets.nodeColour     ?? [], "nodeColour",     ctx, ov.nodeColour),
      nodeSize:       evaluateRuleSet(activeView.ruleSets.nodeSize       ?? [], "nodeSize",       ctx, ov.nodeSize),
      nodeVisibility: evaluateRuleSet(activeView.ruleSets.nodeVisibility ?? [], "nodeVisibility", ctx, ov.nodeVisibility),
    };
  }, [selectedNode, graph.nodes, augmentedData, effectiveSchema, rollupData, activeView.ruleSets, activeView.manualOverrides, effectiveProjection]);

  const edgeTrace = useMemo((): Partial<Record<TargetProperty, RuleEvalResult>> => {
    if (!selectedEdge) return {};
    const nodeById = new Map(graph.nodes.map(n => [n.id, n]));
    const a = nodeById.get(selectedEdge.a);
    const b = nodeById.get(selectedEdge.b);
    if (!a || !b) return {};
    const ctxAB = buildEdgeContext(a, b, augmentedData.rows, effectiveSchema, augmentedData.separator, rollupData.rollup, rollupData.sysVars, effectiveProjection, nodeById);
    const ctxBA = buildEdgeContext(b, a, augmentedData.rows, effectiveSchema, augmentedData.separator, rollupData.rollup, rollupData.sysVars, effectiveProjection, nodeById);
    const ov = activeView.manualOverrides[selectedEdge.id] ?? {};
    return {
      edgeColour:     evaluateEdgeRuleSet(activeView.ruleSets.edgeColour     ?? [], "edgeColour",     ctxAB, ctxBA, ov.edgeColour),
      edgeWidth:      evaluateEdgeRuleSet(activeView.ruleSets.edgeWidth      ?? [], "edgeWidth",      ctxAB, ctxBA, ov.edgeWidth),
      edgeVisibility: evaluateEdgeRuleSet(activeView.ruleSets.edgeVisibility ?? [], "edgeVisibility", ctxAB, ctxBA, ov.edgeVisibility),
    };
  }, [selectedEdge, graph.nodes, augmentedData, effectiveSchema, rollupData, activeView.ruleSets, activeView.manualOverrides, effectiveProjection]);

  // -----------------------------------------------------------------------
  // Search handlers
  //
  // Name mode → substring match on node.label. Expression mode → parse +
  // evaluate the predicate against each node's full evaluation context
  // (data columns, system vars including @label, aggregates, projection
  // columns). On every query / mode change, matches REPLACE
  // appState.selected — same pattern as a normal click-select but driven
  // by the search expression rather than a tap event.
  // -----------------------------------------------------------------------

  /** Convert a name-mode query into the equivalent DSL predicate. The
   *  literal is lower-cased at conversion time so the LIKE pattern is
   *  symmetric with LOWER(@label). Single quotes inside the literal are
   *  doubled per the DSL string-literal rules. */
  function nameToExpr(name: string): string {
    const trimmed = name.trim();
    if (!trimmed) return "";
    const lowered = trimmed.toLowerCase();
    const escaped = lowered.replace(/'/g, "''");
    return `LOWER(@label) LIKE '%${escaped}%'`;
  }

  /** Inverse of nameToExpr. Returns the inner literal if the expression
   *  has the canonical name-search shape, otherwise an empty string —
   *  the caller drops the query when round-tripping isn't possible. */
  function exprToName(expr: string): string {
    const m = expr.trim().match(/^LOWER\(@label\)\s+LIKE\s+'%([^']*)%'$/i);
    if (!m) return "";
    return m[1].replace(/''/g, "'");
  }

  /** Pure: produce the set of node ids whose label / predicate matches
   *  the query under the given mode. Empty query = empty set. */
  const computeSearchMatches = useCallback((query: string, mode: SearchMode): Set<string> => {
    const out = new Set<string>();
    const trimmed = query.trim();
    if (!trimmed) return out;

    if (mode === "name") {
      const needle = trimmed.toLowerCase();
      for (const node of graph.nodes) {
        if (node.label.toLowerCase().includes(needle)) out.add(node.id);
      }
      return out;
    }

    // Expression mode: parse once, evaluate per node. Predicate errors
    // (parse or runtime) suppress the match for that node — the search
    // box is forgiving while the user is typing.
    let ast;
    try { ast = parse(trimmed); } catch { return out; }
    const nodeById = new Map(graph.nodes.map(n => [n.id, n]));
    const clock = makeClock();
    for (const node of graph.nodes) {
      const ctx = buildNodeContext(
        node, augmentedData.rows, effectiveSchema, augmentedData.separator,
        rollupData.rollup, rollupData.sysVars, effectiveProjection, nodeById,
      );
      try {
        if (evaluate(ast, ctx, clock) === true) out.add(node.id);
      } catch {
        // skip — runtime error → no match for this node
      }
    }
    return out;
  }, [graph.nodes, augmentedData, effectiveSchema, rollupData, effectiveProjection]);

  /** Apply the query to selection: replace appState.selected with matches. */
  const applySearch = useCallback((query: string, mode: SearchMode) => {
    const matches = computeSearchMatches(query, mode);
    setAppState(prev => ({ ...prev, selected: matches }));
  }, [computeSearchMatches]);

  const handleSearchChange = useCallback((next: string) => {
    setSearchQuery(next);
    applySearch(next, searchMode);
  }, [applySearch, searchMode]);

  const handleToggleSearchMode = useCallback(() => {
    setSearchMode(prevMode => {
      const next: SearchMode = prevMode === "name" ? "expression" : "name";
      const nextQuery = next === "expression" ? nameToExpr(searchQuery) : exprToName(searchQuery);
      setSearchQuery(nextQuery);
      applySearch(nextQuery, next);
      return next;
    });
  }, [searchQuery, applySearch]);

  const handleClearSearch = useCallback(() => {
    setSearchQuery("");
    setAppState(prev => ({ ...prev, selected: new Set() }));
  }, []);

  /** Promote the current search to a new node-colour rule. Name-mode
   *  queries convert to their DSL form first so the rule's predicate is
   *  always a real expression. Drops the user into the RuleEditor with
   *  the seeded predicate, so they pick a colour and Apply. */
  const handleUseSearchAsRule = useCallback(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    const predicate = searchMode === "expression" ? trimmed : nameToExpr(trimmed);
    const property: TargetProperty = "nodeColour";
    const newRule: StyleRule = {
      id: crypto.randomUUID(),
      predicate,
      property,
      value: "slate",
    };
    mutate((draft) => {
      const view = draft.views.find(v => v.id === draft.activeViewId);
      if (view) view.ruleSets[property].push(newRule);
    });
    setLeftPanelMode({ kind: "rule", id: newRule.id, property });
    // Clear the search after promotion — the user is now in the rule
    // editor and the selection it produced is no longer the focus.
    setSearchQuery("");
    setAppState(prev => ({ ...prev, selected: new Set() }));
  }, [searchQuery, searchMode, mutate]);

  // -----------------------------------------------------------------------
  // Rule CRUD handlers
  // -----------------------------------------------------------------------

  const handleAddRule = useCallback((property: TargetProperty) => {
    // Default value per property kind. Edge rules mirror node rules for colour
    // and visibility; edgeWidth uses the dedicated WidthToken set.
    const defaultValue: StyleToken =
      property === "nodeSize"       ? "m"      :
      property === "edgeWidth"      ? "medium" :
      property === "nodeVisibility" || property === "edgeVisibility" ? "visible" :
      /* nodeColour | edgeColour */   "slate";
    const newRule: StyleRule = {
      id: crypto.randomUUID(),
      predicate: "",
      property,
      value: defaultValue,
    };
    mutate((draft) => {
      const view = draft.views.find(v => v.id === draft.activeViewId);
      if (view) view.ruleSets[property].push(newRule);
    });
    setLeftPanelMode({ kind: "rule", id: newRule.id, property });
  }, [mutate]);

  const handleApplyRule = useCallback((rule: StyleRule) => {
    mutate((draft) => {
      const view = draft.views.find(v => v.id === draft.activeViewId);
      if (!view) return;
      const arr = view.ruleSets[rule.property];
      const idx = arr.findIndex(r => r.id === rule.id);
      if (idx >= 0) arr[idx] = rule;
      else arr.push(rule); // newly created rule
    });
    setLeftPanelMode({ kind: "list" });
  }, [mutate]);

  const handleDeleteRule = useCallback((id: string, property: TargetProperty) => {
    mutate((draft) => {
      const view = draft.views.find(v => v.id === draft.activeViewId);
      if (!view) return;
      const arr = view.ruleSets[property];
      const idx = arr.findIndex(r => r.id === id);
      if (idx >= 0) arr.splice(idx, 1);
    });
    setLeftPanelMode(prev => (prev.kind === "rule" && prev.id === id ? { kind: "list" } : prev));
  }, [mutate]);

  const handleMoveRule = useCallback((id: string, property: TargetProperty, direction: "up" | "down") => {
    mutate((draft) => {
      const view = draft.views.find(v => v.id === draft.activeViewId);
      if (!view) return;
      const arr = view.ruleSets[property];
      const idx = arr.findIndex(r => r.id === id);
      if (idx < 0) return;
      if (direction === "up" && idx > 0)
        [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
      else if (direction === "down" && idx < arr.length - 1)
        [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]];
    });
  }, [mutate]);

  // -----------------------------------------------------------------------
  // Manual override handlers
  // -----------------------------------------------------------------------

  const handleSetOverride = useCallback((nodeId: string, property: TargetProperty, value: StyleToken) => {
    mutate((draft) => {
      const view = draft.views.find(v => v.id === draft.activeViewId);
      if (!view) return;
      if (!view.manualOverrides[nodeId]) view.manualOverrides[nodeId] = {};
      view.manualOverrides[nodeId][property] = value;
    });
  }, [mutate]);

  const handleClearOverride = useCallback((nodeId: string, property: TargetProperty) => {
    mutate((draft) => {
      const view = draft.views.find(v => v.id === draft.activeViewId);
      if (!view || !view.manualOverrides[nodeId]) return;
      delete view.manualOverrides[nodeId][property];
      if (Object.keys(view.manualOverrides[nodeId]).length === 0)
        delete view.manualOverrides[nodeId];
    });
  }, [mutate]);

  const handleClearAllOverrides = useCallback((nodeId: string) => {
    mutate((draft) => {
      const view = draft.views.find(v => v.id === draft.activeViewId);
      if (view) delete view.manualOverrides[nodeId];
    });
  }, [mutate]);

  // -----------------------------------------------------------------------
  // Middle panel resize handler
  // -----------------------------------------------------------------------

  const handleMiddleResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsMiddleResizing(true);
    const startX = e.clientX;
    const startWidth = middleWidth;
    const onMove = (ev: MouseEvent) => {
      setMiddleWidth(Math.max(200, Math.min(500, startWidth + ev.clientX - startX)));
    };
    const onUp = () => {
      setIsMiddleResizing(false);
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }, [middleWidth]);

  // -----------------------------------------------------------------------
  // Render
  // -----------------------------------------------------------------------

  return (
    <>
    <div style={{ width: "100vw", height: "100vh", display: "flex", flexDirection: "column" }}>
      {/* Header — centered product wordmark. The recursive-acronym
          subtitle ("Layered Architecture Navigator") moved into the
          title tooltip — discoverable on hover, invisible the rest of
          the time, freeing the bar for a single bold mark. The
          wordmark uses --font-rounded (SF Pro Rounded on macOS,
          Nunito / Varela Round elsewhere) at text-2xl bold so it reads
          as a friendly logo rather than a chrome label. h-12 stays —
          the single bigger line still fits inside 48 px and the canvas
          keeps every other pixel. */}
      <div className="h-12 shrink-0 border-b border-(--color-divider) bg-white flex items-center justify-center px-6">
        <span
          title="ALAN is a Layered Architecture Navigator"
          aria-label="ALAN — A Layered Architecture Navigator"
          // Varela Round only ships at weight 400; font-bold would
          // force the browser to synthesise a faux-bold that fights
          // the rounded letterforms. Lean on size (text-2xl) and
          // tracking-tight for visual weight instead. The wordmark
          // takes a slightly lighter colour than the SectionHeader /
          // InspectorHeader titles (slate-700 vs slate-900) so it
          // reads as a logo, not as another heavy heading.
          className="text-2xl text-(--color-wordmark) tracking-tight leading-none cursor-default font-(--font-rounded)"
        >
          ALAN
        </span>
      </div>
      {loadError !== null && (
        <div
          role="alert"
          className="shrink-0 flex items-center gap-2 px-3 py-2 text-xs border-b border-(--color-danger-border) bg-(--color-danger-soft) text-(--color-danger-text)"
        >
          <div className="flex-1">{loadError}</div>
          <Button
            variant="danger"
            size="sm"
            onClick={() => setLoadError(null)}
            aria-label="Dismiss load error"
          >
            Dismiss
          </Button>
        </div>
      )}

      <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
        {/* Left panel — slightly tinted (--color-panel) so the middle
            panel beside it reads as the primary content surface (white).
            The shift is ~1 % luminance — barely noticeable on its own,
            but it makes "this column is editor chrome, that column is
            what you're inspecting" obvious without heavy borders. */}
        <div
          className="h-full overflow-hidden flex flex-col bg-(--color-panel) border-r border-(--color-divider)"
          style={{ width: sidebarWidth, flexShrink: 0 }}
        >
          {/* Save / Load moved to the bottom status bar (right-aligned).
              The left panel is now pure pipeline — Data → Projection →
              Formatting Rules — with no global-action chrome at the top
              competing for the eye. The status bar is global and visible
              everywhere, which is also where Save / Load belong. */}
          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col">

            {/* ── 1. DATA ────────────────────────────────────────────── */}
            <SectionHeader label="Data" />
            <SchemaPanel
              schema={inferredSchema}
              columns={effectiveRawData.allColumns}
              overrides={schemaOverrides}
              onOverride={handleSetSchemaOverride}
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
              highlightedRowIds={selectedRowIds}
              onEditCell={handleEditCell}
              onAddRow={handleAddRow}
              onDeleteRow={handleDeleteRow}
              onAddColumn={handleAddColumn}
              onRenameColumn={handleRenameColumn}
              onDeleteColumn={handleDeleteColumn}
            />

            {/* ── 2. PROJECTION ──────────────────────────────────────── */}
            {/* The ViewSwitcher (projection picker + ⋯ menu + Add) sits in
                the SectionHeader's actions slot so the projection currently
                in scope is unmistakable. ProjectionPanel runs in embedded
                mode with its internal header suppressed — the
                SectionHeader above is the single source of "Projection"
                truth in the pipeline. */}
            <SectionHeader
              label="Projection"
              actions={
                <ViewSwitcher
                  views={views}
                  activeViewId={activeViewId}
                  onSwitch={handleSwitchView}
                  onAdd={handleAddBlankView}
                  onRename={handleRenameView}
                  onDelete={handleDeleteView}
                />
              }
            />
            <ProjectionPanel
              key={projectionPanelKey}
              rawData={effectiveRawData}
              projection={effectiveProjection}
              onApply={handleApplyProjection}
              embedded
            />

            {/* ── 3. FORMATTING RULES ───────────────────────────────── */}
            {/* Master-detail drill-down: list mode renders RulesPanel
                (which owns its own "Formatting Rules" SectionHeader).
                Editor mode swaps the list for the editor and we render
                a matching SectionHeader so the section anchor stays
                visible even while the user edits a single rule. */}
            {leftPanelMode.kind === "list" ? (
              <RulesPanel
                ruleSets={activeView.ruleSets}
                selectedRuleId={null}
                ruleStats={ruleStats}
                onSelectRule={(id, property) => setLeftPanelMode({ kind: "rule", id, property })}
                onAddRule={handleAddRule}
                onDeleteRule={handleDeleteRule}
                onMoveRule={handleMoveRule}
                onHoverRule={setHoveredRuleId}
                onUnhoverRule={() => setHoveredRuleId(null)}
              />
            ) : (() => {
              const allRules = [
                ...activeView.ruleSets.nodeColour,
                ...activeView.ruleSets.nodeSize,
                ...activeView.ruleSets.nodeVisibility,
                ...activeView.ruleSets.edgeColour,
                ...activeView.ruleSets.edgeWidth,
                ...activeView.ruleSets.edgeVisibility,
              ];
              const rule = allRules.find(r => r.id === leftPanelMode.id) ?? null;
              return (
                <>
                  <SectionHeader label="Formatting Rules" />
                  <RuleEditor
                    rule={rule}
                    property={leftPanelMode.property}
                    schema={effectiveSchema}
                    onApply={handleApplyRule}
                    onCancel={() => setLeftPanelMode({ kind: "list" })}
                    onBack={() => setLeftPanelMode({ kind: "list" })}
                  />
                </>
              );
            })()}
          </div>
        </div>

        {/* Left resize handle */}
        <div
          onMouseDown={handleResizeStart}
          style={{
            width: 5, flexShrink: 0, cursor: "col-resize", zIndex: 10,
            background: isResizing ? "var(--color-resize)" : "var(--color-divider)",
            transition: isResizing ? "none" : "background 0.15s",
          }}
          onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = "var(--color-resize)"; }}
          onMouseLeave={e => { if (!isResizing) (e.currentTarget as HTMLElement).style.background = "var(--color-divider)"; }}
        />

        {/* Middle panel — tree + inspector.
            h-full + overflow-hidden bounds the panel to the viewport so the
            inspector can never push content off the bottom. The tree below
            takes flex-1 with its own scroll; the inspector is shrink-0 with
            its own scroll capped at 50 % of the panel. */}
        <div
          className="h-full overflow-hidden flex flex-col bg-white border-r border-(--color-divider)"
          style={{ width: middleWidth, flexShrink: 0 }}
        >
          {/* Tree — SidePanel pins its own header and owns its scroll region. */}
          <div className="flex-1 min-h-0 flex flex-col">
            <SidePanel
              title="Tree"
              embedded
              selectedIds={appState.selected}
              hoveredId={appState.hoveredId}
              computedColours={computedColours}
              overriddenIds={overriddenIds}
              onHoverNode={(id) => setAppState((prev) => ({ ...prev, hoveredId: id }))}
              onUnhoverNode={() => setAppState((prev) => ({ ...prev, hoveredId: null }))}
              nodes={graph.nodes}
              onAddNode={() => {
                const c = cyRef.current;
                if (!c) return;
                const ext = c.extent();
                setGraph((prev) => { const { graph: next } = addNode(prev, { x: (ext.x1 + ext.x2) / 2, y: (ext.y1 + ext.y2) / 2 }); return next; });
              }}
              onAddChild={(parentId) => {
                setGraph((prev) => {
                  const parent = prev.nodes.find((n) => n.id === parentId);
                  const pos = parent ? { x: parent.position.x + 40, y: parent.position.y + 60 } : { x: 0, y: 0 };
                  const { graph: next } = addNode(prev, pos, parentId);
                  return next;
                });
              }}
              collapsedIds={appState.collapsed}
              onToggleCollapse={(id) =>
                setAppState((prev) => {
                  const next = new Set(prev.collapsed);
                  if (next.has(id)) next.delete(id); else next.add(id);
                  return { ...prev, collapsed: next };
                })
              }
              onReparent={(nodeId, newParentId) => { setGraph((prev) => reparentNode(prev, nodeId, newParentId)); }}
              onRename={(id, label) => { setGraph((prev) => renameNode(prev, id, label)); }}
              onSelectNode={(id, additive) => {
                setAppState((prev) => ({
                  ...prev,
                  selected: additive ? new Set([...prev.selected, id]) : new Set([id]),
                }));
              }}
            />
          </div>

          {/* Inspector shell — shared fixed-height container for both
              NodeInspector and EdgeInspector. Mounting only one of them
              at a time inside a SAME-height shell means switching
              between a node and an edge selection no longer reflows the
              tree above. Previously the inspector used max-h-1/2 +
              its content's natural height, so a sparse EdgeInspector
              and a rich NodeInspector produced different visible heights
              and the tree jumped to fill the slack.

              Now the shell is exactly h-1/2 of the middle panel
              whenever a single element is selected; content scrolls
              inside via the existing custom-scrollbar. The shell is
              omitted when nothing is selected so the tree gets the
              full column height. */}
          {(selectedNode !== null || selectedEdge !== null) && (
            <div className="shrink-0 h-1/2 overflow-y-auto custom-scrollbar border-t border-(--color-divider)">
              {selectedNode !== null && (
                <NodeInspector
                  node={selectedNode}
                  augRows={augmentedData.rows}
                  nodeAggs={rollupData.rollup.get(selectedNode.id)}
                  sysVars={rollupData.sysVars.get(selectedNode.id)}
                  schema={effectiveSchema}
                  overrides={activeView.manualOverrides[selectedNode.id] ?? {}}
                  hasAnyOverride={overriddenIds.has(selectedNode.id)}
                  parentPath={selectedNodeParentPath}
                  projection={effectiveProjection}
                  onSetOverride={(property, value) => handleSetOverride(selectedNode.id, property, value)}
                  onClearOverride={(property) => handleClearOverride(selectedNode.id, property)}
                  onClearAllOverrides={() => handleClearAllOverrides(selectedNode.id)}
                  trace={nodeTrace}
                  ruleSets={activeView.ruleSets}
                />
              )}
              {selectedEdge !== null && (
                <EdgeInspector
                  edge={selectedEdge}
                  aNode={graph.nodes.find(n => n.id === selectedEdge.a)}
                  bNode={graph.nodes.find(n => n.id === selectedEdge.b)}
                  overrides={activeView.manualOverrides[selectedEdge.id] ?? {}}
                  hasAnyOverride={overriddenIds.has(selectedEdge.id)}
                  onSetOverride={(property, value) => handleSetOverride(selectedEdge.id, property, value)}
                  onClearOverride={(property) => handleClearOverride(selectedEdge.id, property)}
                  onClearAllOverrides={() => handleClearAllOverrides(selectedEdge.id)}
                  trace={edgeTrace}
                  ruleSets={activeView.ruleSets}
                />
              )}
            </div>
          )}
        </div>

        {/* Middle resize handle */}
        <div
          onMouseDown={handleMiddleResizeStart}
          style={{
            width: 5, flexShrink: 0, cursor: "col-resize", zIndex: 10,
            background: isMiddleResizing ? "var(--color-resize)" : "var(--color-divider)",
            transition: isMiddleResizing ? "none" : "background 0.15s",
          }}
          onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = "var(--color-resize)"; }}
          onMouseLeave={e => { if (!isMiddleResizing) (e.currentTarget as HTMLElement).style.background = "var(--color-divider)"; }}
        />

        {/* Canvas area */}
        <div style={{ flex: 1, position: "relative", display: "flex", flexDirection: "column", pointerEvents: (isResizing || isMiddleResizing) ? "none" : undefined }}>
          {/* View switching lives in the left-panel ViewSwitcher. */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,.csv"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) { if (f.name.endsWith(".csv")) { handleCsvFile(f); } else { void handleLoad(f); } }
              e.target.value = "";
            }}
          />
          <div ref={containerRef} data-testid="graph-canvas" style={{ flex: 1 }} onDragOver={(e) => e.preventDefault()} onDrop={handleCanvasDrop} />
        </div>
      </div>

      {/* Status bar — global, app-wide, anchored at the bottom of the
          root layout.
            Left:  contextual help text (selection-aware tip).
            Right: action group: optional Connect nodes (primary, when
                   exactly two non-ancestor-related nodes are selected),
                   then Reload/Load, then Save.
          Order matters: Save sits at the very right because it's the
          most-frequent action and the eye lands there last; Connect is
          left-most in the action group because it's transient (only
          visible during a 2-node selection) and merging a transient
          button into the group prevents a jarring layout shift between
          a fixed header and a floating CTA — the previous design.

          Height bumped from h-7 → h-9 (28 → 36 px) so the size="sm"
          buttons (28 px tall) fit with a 4 px gap above and below.
          DESIGN.md §2's spacing tiers (small / medium / large) survive
          unchanged; only the status bar grew, the rest of the chrome
          is byte-identical to the previous pass. */}
      {(() => {
        const showConnect = appState.selected.size === 2 && (() => {
          const [id1, id2] = [...appState.selected];
          return !isAncestorOf(graph, id1, id2) && !isAncestorOf(graph, id2, id1);
        })();
        const showUseAsRule = searchQuery.trim() !== "" && appState.selected.size > 0;
        return (
          <div
            role="status"
            aria-live="polite"
            className="h-12 shrink-0 border-t border-(--color-divider) bg-(--color-panel) grid grid-cols-3 items-center gap-3 pl-4 pr-2 text-[11px] text-(--color-fg-muted) leading-none select-none"
          >
            {/* Three-column grid: tip text (left), search (centre, fixed
                width), action group (right). The grid template anchors
                the search box at the geometric centre of the bar
                regardless of how wide the tip text or action group are
                — neither side can push the search box off-axis. Status
                bar height is h-12 (48 px) to give the h-8 search shell
                4 px of breathing room above and below. */}
            <span className="overflow-hidden text-ellipsis whitespace-nowrap min-w-0">
              {isDragging
                ? "Drop onto another node to reparent it"
                : appState.selected.size === 0
                ? "⌘/Ctrl+click to add a node · Shift+drag to box-select"
                : appState.selected.size === 1
                ? "Click on node in list to rename · ⌘/Ctrl+click to add a child · Delete to remove"
                : appState.selected.size === 2
                ? "Click “Connect nodes” to link them"
                : "⌘C copy · ⌘X cut · Delete to remove"}
            </span>

            {/* Search box centred. Drives selection: matches replace
                appState.selected on every keystroke / mode flip. The
                "Use as rule" affordance only appears once a query has
                produced at least one match; clicking it promotes the
                predicate (auto-converting name-mode → DSL form) into a
                new nodeColour rule and drops the user into the
                editor. */}
            <div className="flex items-center justify-center min-w-0">
              <SearchBox
                value={searchQuery}
                mode={searchMode}
                onChange={handleSearchChange}
                onToggleMode={handleToggleSearchMode}
                onClear={handleClearSearch}
              />
            </div>

            <div className="flex items-center justify-end gap-1.5 shrink-0">
              {showUseAsRule && (
                <Button
                  size="sm"
                  onClick={handleUseSearchAsRule}
                  title="Promote this search into a new colour rule"
                >
                  Use as rule
                </Button>
              )}
              {/* Transient selection-driven CTAs sit left of the standard
                  Save / Load actions so the eye lands on the persistent
                  buttons last. Group requires "all selected nodes share
                  a single parent" (canGroupSelectedNodes); Connect
                  requires exactly 2 non-ancestor-related nodes. They
                  can both show at once when 2 sibling nodes are
                  selected — that's intentional, the user picks which
                  CTA fits. */}
              {canGroupSelectedNodes && (
                <Button
                  size="sm"
                  onClick={handleGroupSelected}
                >
                  Group into parent
                </Button>
              )}
              {showConnect && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const [id1, id2] = [...appState.selected];
                    setGraph((prev) => { const { graph: next } = addEdge(prev, id1, id2); return next; });
                    setAppState((prev) => ({ ...prev, selected: new Set() }));
                  }}
                >
                  Connect nodes
                </Button>
              )}
              {/* Auto-layout dropdown — sits left of the persistent
                  Save / Load buttons but right of the transient CTAs.
                  Title attribute changes based on whether nodes are
                  selected ("layout the selection" vs "layout the whole
                  graph") so the user knows the scope before clicking. */}
              <LayoutMenu
                hasSelection={appState.selected.size > 0}
                automatic={usesPackedLayout(graph)}
                onApply={handleApplyLayout}
              />
              <Button size="sm" onClick={handleOpenClick}>
                {rawData ? "Reload…" : "Load…"}
              </Button>
              <Button size="sm" onClick={handleSave}>Save</Button>
            </div>
          </div>
        );
      })()}

      {pendingCsv !== null && (
        <CsvImportDialog
          columns={pendingCsv.columns}
          onImport={handleCsvImport}
          onCancel={() => setPendingCsv(null)}
        />
      )}

    </div>
    </>
  );
}
