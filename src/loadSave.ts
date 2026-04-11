// ---------------------------------------------------------------------------
// Save / Load — serialize BuDa graphs to/from zip files.
//
// Format:
//   data.csv  — one row per leaf node, hierarchy columns + connected column
//   buda.json — projection metadata, layout positions, collapsed state, viewport
//
// Node identity across save/load uses the full hierarchy path joined with " › "
// (e.g. "System A › A.core › A.core.tx") rather than ephemeral session IDs.
// ---------------------------------------------------------------------------

import JSZip from "jszip";
import Papa from "papaparse";
import type { Graph, AppState, BudaNode, BudaEdge } from "./graph";
import { PATH_SEP } from "./projection";
import type { RawData } from "./projection";

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function buildPathMap(nodes: BudaNode[]): Map<string, string[]> {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const cache = new Map<string, string[]>();

  function getPath(id: string): string[] {
    if (cache.has(id)) return cache.get(id)!;
    const node = nodeMap.get(id)!;
    const path = node.parent
      ? [...getPath(node.parent), node.label]
      : [node.label];
    cache.set(id, path);
    return path;
  }

  for (const node of nodes) getPath(node.id);
  return cache;
}

function keyOf(path: string[]): string {
  return path.join(PATH_SEP);
}

// ---------------------------------------------------------------------------
// Save
// ---------------------------------------------------------------------------

interface BudaJson {
  version: number;
  projection: {
    hierarchy: string[];
    edge_rule: { type: "column"; col: string; separator: string };
  };
  layout: Record<string, { x: number; y: number }>;
  collapsed: string[];
  viewport: { x: number; y: number; zoom: number };
}

export async function saveGraph(
  graph: Graph,
  appState: AppState,
  viewport: { x: number; y: number; zoom: number },
): Promise<void> {
  const pathMap = buildPathMap(graph.nodes);

  const maxDepth = Math.max(...graph.nodes.map((n) => pathMap.get(n.id)!.length));

  const parentIds = new Set(
    graph.nodes.map((n) => n.parent).filter(Boolean) as string[],
  );
  const leafNodes = graph.nodes.filter((n) => !parentIds.has(n.id));

  // edges: source node id → list of target path keys
  const srcToTargets = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const tgtPath = pathMap.get(edge.target);
    if (!tgtPath) continue;
    const list = srcToTargets.get(edge.source) ?? [];
    list.push(keyOf(tgtPath));
    srcToTargets.set(edge.source, list);
  }

  const hierarchyCols = Array.from(
    { length: maxDepth },
    (_, i) => `level_${i + 1}`,
  );

  const rows = leafNodes.map((node) => {
    const path = pathMap.get(node.id)!;
    const row: Record<string, string> = {};
    hierarchyCols.forEach((col, i) => {
      row[col] = path[i] ?? "";
    });
    row.connected = (srcToTargets.get(node.id) ?? []).join(";");
    return row;
  });

  const csv = Papa.unparse(rows, {
    columns: [...hierarchyCols, "connected"],
  });

  const layout: Record<string, { x: number; y: number }> = {};
  for (const node of graph.nodes) {
    layout[keyOf(pathMap.get(node.id)!)] = node.position;
  }

  const collapsed = [...appState.collapsed]
    .map((id) => {
      const p = pathMap.get(id);
      return p ? keyOf(p) : null;
    })
    .filter(Boolean) as string[];

  const budaJson: BudaJson = {
    version: 1,
    projection: {
      hierarchy: hierarchyCols,
      edge_rule: { type: "column", col: "connected", separator: ";" },
    },
    layout,
    collapsed,
    viewport,
  };

  const zip = new JSZip();
  zip.file("data.csv", csv);
  zip.file("buda.json", JSON.stringify(budaJson, null, 2));

  const blob = await zip.generateAsync({ type: "blob" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "buda.zip";
  a.click();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Load
// ---------------------------------------------------------------------------

export interface LoadResult {
  graph: Graph;
  appState: AppState;
  viewport: { x: number; y: number; zoom: number };
  rawData: RawData;
  projection: string[];
}

export async function loadGraph(file: File): Promise<LoadResult> {
  const zip = await JSZip.loadAsync(file);

  const csvFile = zip.file("data.csv");
  const jsonFile = zip.file("buda.json");
  if (!csvFile || !jsonFile) {
    throw new Error("Invalid BuDa file: missing data.csv or buda.json");
  }

  const [csvText, jsonText] = await Promise.all([
    csvFile.async("string"),
    jsonFile.async("string"),
  ]);

  const budaJson: BudaJson = JSON.parse(jsonText);
  const { data: rows } = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: true,
  });

  const { hierarchy: hierarchyCols, edge_rule } = budaJson.projection;

  const nodes: BudaNode[] = [];
  const edges: BudaEdge[] = [];
  let nextId = 1;
  const newId = () => `n${nextId++}`;
  const keyToId = new Map<string, string>();

  // Deferred edge resolution — edges reference node keys we may not have seen yet.
  const pendingEdges: { sourceKey: string; targetKey: string }[] = [];

  for (const row of rows) {
    const levels = hierarchyCols
      .map((col) => row[col])
      .filter((v): v is string => !!v && v.trim() !== "");

    // Create one node per path prefix (intermediate + leaf), lazily.
    for (let depth = 1; depth <= levels.length; depth++) {
      const path = levels.slice(0, depth);
      const key = keyOf(path);
      if (keyToId.has(key)) continue;

      const id = newId();
      keyToId.set(key, id);

      const parentKey = depth > 1 ? keyOf(path.slice(0, depth - 1)) : null;
      const parentId = parentKey ? (keyToId.get(parentKey) ?? null) : null;
      const pos = budaJson.layout[key] ?? {
        x: 120 + (depth - 1) * 160,
        y: 100 + nodes.length * 70,
      };

      nodes.push({
        id,
        label: path[depth - 1],
        parent: parentId,
        color: "#9ca3af",
        position: pos,
        annotation: true,
      });
    }

    // Collect edge declarations for this leaf row.
    if (levels.length === 0) continue;
    const leafKey = keyOf(levels);
    const connectedRaw = row[edge_rule.col] ?? "";
    for (const targetKey of connectedRaw
      .split(edge_rule.separator)
      .map((s) => s.trim())
      .filter(Boolean)) {
      pendingEdges.push({ sourceKey: leafKey, targetKey });
    }
  }

  // Resolve edges — all nodes are now in keyToId.
  for (const { sourceKey, targetKey } of pendingEdges) {
    const sourceId = keyToId.get(sourceKey);
    const targetId = keyToId.get(targetKey);
    if (sourceId && targetId) {
      edges.push({ id: newId(), source: sourceId, target: targetId });
    }
  }

  // Restore collapsed state.
  const collapsed = new Set<string>();
  for (const key of budaJson.collapsed ?? []) {
    const id = keyToId.get(key);
    if (id) collapsed.add(id);
  }

  const graph: Graph = { nodes, edges, nextId };
  const appState: AppState = {
    collapsed,
    selected: new Set(),
    hoveredId: null,
  };

  // Determine all data columns (all columns in the CSV except the connected column).
  const allColumns = Object.keys(rows[0] ?? {}).filter((c) => c !== edge_rule.col);

  const rawData: RawData = {
    rows,
    allColumns,
    connectedCol: edge_rule.col,
    separator: edge_rule.separator,
  };

  return {
    graph,
    appState,
    viewport: budaJson.viewport,
    rawData,
    projection: hierarchyCols,
  };
}
