// ---------------------------------------------------------------------------
// Save / Load — serialize BuDa graphs to/from zip files.
//
// Format:
//   data.csv  — one row per leaf node, stable row id + hierarchy + connected
//   buda.json — projection metadata, layout positions, collapsed state, viewport
//
// Stable node identity across save/load is derived from raw row ids rather than
// label paths, so duplicate labels and renames preserve layout and collapse state.
// ---------------------------------------------------------------------------

import JSZip from "jszip";
import Papa from "papaparse";
import { z } from "zod";
import type { Graph, AppState } from "./graph";
import {
  RAW_ROW_ID_COL,
  buildGraphFromProjection,
  buildStableNodeKeyMap,
  graphToRawData,
  withRowIds,
  type RawData,
} from "./projection";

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

const budaJsonSchema = z.object({
  version: z.number().int().nonnegative(),
  projection: z.object({
    hierarchy: z.array(z.string()),
    edge_rule: z.object({
      type: z.literal("column"),
      col: z.string().min(1),
      separator: z.string(),
    }),
  }),
  layout: z.record(z.string(), z.object({
    x: z.number(),
    y: z.number(),
  })),
  collapsed: z.array(z.string()),
  viewport: z.object({
    x: z.number(),
    y: z.number(),
    zoom: z.number(),
  }),
});

function formatSchemaError(error: z.ZodError): string {
  const firstIssue = error.issues[0];
  if (!firstIssue) return "Invalid BuDa file: buda.json has an invalid structure.";

  const path = firstIssue.path.length > 0 ? firstIssue.path.join(".") : "root";
  return `Invalid BuDa file: buda.json field "${path}" ${firstIssue.message}.`;
}

export async function saveGraph(
  graph: Graph,
  appState: AppState,
  viewport: { x: number; y: number; zoom: number },
): Promise<void> {
  const rawData = graphToRawData(graph);
  const stableKeyMap = buildStableNodeKeyMap(graph.nodes);
  const csv = Papa.unparse(rawData.rows, {
    columns: [RAW_ROW_ID_COL, ...rawData.allColumns, rawData.connectedCol],
  });
  const layout: Record<string, { x: number; y: number }> = {};
  for (const node of graph.nodes) {
    const stableKey = stableKeyMap.get(node.id);
    if (stableKey) layout[stableKey] = node.position;
  }

  const collapsed = [...appState.collapsed]
    .map((id) => stableKeyMap.get(id) ?? null)
    .filter(Boolean) as string[];

  const budaJson: BudaJson = {
    version: 1,
    projection: {
      hierarchy: rawData.allColumns,
      edge_rule: { type: "column", col: rawData.connectedCol, separator: rawData.separator },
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

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(jsonText);
  } catch {
    throw new Error("Invalid BuDa file: buda.json is not valid JSON.");
  }

  const schemaResult = budaJsonSchema.safeParse(parsedJson);
  if (!schemaResult.success) {
    throw new Error(formatSchemaError(schemaResult.error));
  }

  const budaJson: BudaJson = schemaResult.data;
  const { data: parsedRows } = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: true,
  });

  const { hierarchy: hierarchyCols, edge_rule } = budaJson.projection;
  const rows = withRowIds(parsedRows);
  const rawData: RawData = {
    rows,
    allColumns: hierarchyCols,
    connectedCol: edge_rule.col,
    separator: edge_rule.separator,
  };

  const graph = buildGraphFromProjection(rawData, hierarchyCols);
  const stableKeyMap = buildStableNodeKeyMap(graph.nodes);
  const nodes = graph.nodes.map((node) => ({
    ...node,
    position: budaJson.layout[stableKeyMap.get(node.id)!] ?? node.position,
  }));

  // Restore collapsed state.
  const collapsed = new Set<string>();
  for (const stableKey of budaJson.collapsed ?? []) {
    const id = [...stableKeyMap.entries()].find(([, key]) => key === stableKey)?.[0];
    if (id) collapsed.add(id);
  }

  const nextGraph: Graph = { ...graph, nodes };
  const appState: AppState = {
    collapsed,
    selected: new Set(),
    hoveredId: null,
  };

  return {
    graph: nextGraph,
    appState,
    viewport: budaJson.viewport,
    rawData,
    projection: hierarchyCols,
  };
}
