// ---------------------------------------------------------------------------
// Save / Load — serialize BuDa graphs to/from zip files.
//
// Format v3 (current):
//   data.csv  — one row per leaf node, stable row id + hierarchy + connected
//   buda.json — version:3, activeViewId, schema (overrides), derivedColumns[],
//               views[] (each with projection, layout, collapsed, viewport,
//               ruleSets{}, manualOverrides{})
//
// Format v2 (legacy, auto-migrated on load):
//   Same data.csv; buda.json had version:2, activeViewId, views[] without
//   schema overrides or derived columns.
//
// Format v1 (legacy, auto-migrated on load):
//   Same data.csv; buda.json had a flat structure with a single projection,
//   layout, collapsed, viewport rather than a views array.
//
// Stable node identity uses raw row ids so duplicate labels and renames
// preserve layout/collapsed state across projection changes.
// ---------------------------------------------------------------------------

import JSZip from "jszip";
import Papa from "papaparse";
import { z } from "zod";
import { createView, type Graph, type View } from "./graph";
import { emptyViewRuleSets, type ColourToken, type SizeToken, type WidthToken, type VisibilityToken } from "./styling";
import {
  MAX_COLS,
  MAX_CSV_BYTES,
  MAX_JSON_BYTES,
  MAX_ROWS,
  MAX_ZIP_BYTES,
  UserFacingError,
} from "./fileLimits";
import {
  RAW_ROW_ID_COL,
  buildGraphFromProjection,
  buildStableNodeKeyMap,
  graphToRawData,
  withRowIds,
  type InMemoryDataSource,
} from "./projection";

// ---------------------------------------------------------------------------
// Shared sub-schemas
// ---------------------------------------------------------------------------

const projectionSchema = z.object({
  hierarchy: z.array(z.string()),
  edge_rule: z.object({
    type: z.literal("column"),
    col: z.string().min(1),
    separator: z.string(),
  }),
});

const layoutSchema = z.record(z.string(), z.object({ x: z.number(), y: z.number() }));
const viewportSchema = z.object({ x: z.number(), y: z.number(), zoom: z.number() });

// ---------------------------------------------------------------------------
// v1 schema
// ---------------------------------------------------------------------------

const v1BudaJsonSchema = z.object({
  version: z.literal(1),
  projection: projectionSchema,
  layout: layoutSchema,
  collapsed: z.array(z.string()),
  viewport: viewportSchema,
});

// ---------------------------------------------------------------------------
// v2 schema
// ---------------------------------------------------------------------------

const v2ViewSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  projection: projectionSchema,
  layout: layoutSchema,
  collapsed: z.array(z.string()),
  viewport: viewportSchema,
});

const v2BudaJsonSchema = z.object({
  version: z.literal(2),
  activeViewId: z.string().min(1),
  views: z.array(v2ViewSchema).min(1),
});

// ---------------------------------------------------------------------------
// v3 schema
// ---------------------------------------------------------------------------

const overrideTypeSchema = z.enum(["string", "number", "boolean", "date", "datetime"]);
const schemaOverridesZodSchema = z.record(z.string(), overrideTypeSchema);

const derivedColumnSavedSchema = z.object({
  name: z.string().min(1),
  expression: z.string(),
});

// ---------------------------------------------------------------------------
// v3 style rule schema
// ---------------------------------------------------------------------------

const colourTokenSchema: z.ZodType<ColourToken> = z.enum([
  "slate", "grey", "red", "orange", "amber", "yellow", "lime", "green",
  "teal", "cyan", "blue", "indigo", "violet", "purple", "pink", "white",
]);
const sizeTokenSchema: z.ZodType<SizeToken> = z.enum(["xs", "s", "m", "l", "xl"]);
const widthTokenSchema: z.ZodType<WidthToken> = z.enum(["hairline", "thin", "medium", "thick", "heavy"]);
const visibilityTokenSchema: z.ZodType<VisibilityToken> = z.enum(["visible", "hidden"]);
const styleTokenSchema = z.union([colourTokenSchema, sizeTokenSchema, widthTokenSchema, visibilityTokenSchema]);

const targetPropertySchema = z.enum([
  "nodeColour", "nodeSize", "nodeVisibility",
  "edgeColour", "edgeWidth", "edgeVisibility",
]);

const styleRuleSchema = z.object({
  id: z.string().min(1),
  predicate: z.string(),
  property: targetPropertySchema,
  value: styleTokenSchema,
});

const viewRuleSetsSchema = z.object({
  nodeColour:     z.array(styleRuleSchema).optional().default([]),
  nodeSize:       z.array(styleRuleSchema).optional().default([]),
  nodeVisibility: z.array(styleRuleSchema).optional().default([]),
  edgeColour:     z.array(styleRuleSchema).optional().default([]),
  edgeWidth:      z.array(styleRuleSchema).optional().default([]),
  edgeVisibility: z.array(styleRuleSchema).optional().default([]),
});

// manualOverrides: { [nodeOrEdgeId]: { nodeColour?: ColourToken, … } }
// Use z.string() for the inner key (not the enum) so partial overrides validate correctly.
const manualOverridesSchema = z.record(
  z.string(),
  z.record(z.string(), styleTokenSchema).optional(),
);

const v3ViewSchema = v2ViewSchema.extend({
  // Factory default ensures all six arrays are present when ruleSets is omitted entirely.
  ruleSets: viewRuleSetsSchema.optional().default(() => emptyViewRuleSets()),
  manualOverrides: manualOverridesSchema.optional().default({}),
});

const v3BudaJsonSchema = z.object({
  version: z.literal(3),
  activeViewId: z.string().min(1),
  schema: schemaOverridesZodSchema.optional().default({}),
  derivedColumns: z.array(derivedColumnSavedSchema).optional().default([]),
  views: z.array(v3ViewSchema).min(1),
});

// Discriminated on "version" — gives precise field-level errors for each variant.
const budaJsonSchema = z.discriminatedUnion("version", [
  v1BudaJsonSchema,
  v2BudaJsonSchema,
  v3BudaJsonSchema,
]);

// ---------------------------------------------------------------------------
// Error formatting
// ---------------------------------------------------------------------------

function formatSchemaError(error: z.ZodError): string {
  const firstIssue = error.issues[0];
  if (!firstIssue) return "Invalid BuDa file: buda.json has an invalid structure.";
  const path = firstIssue.path.length > 0 ? firstIssue.path.join(".") : "root";
  return `Invalid BuDa file: buda.json field "${path}" ${firstIssue.message}.`;
}

// ---------------------------------------------------------------------------
// Helpers shared by save and load
// ---------------------------------------------------------------------------

function buildLayout(graph: Graph): Record<string, { x: number; y: number }> {
  const stableKeyMap = buildStableNodeKeyMap(graph.nodes);
  const layout: Record<string, { x: number; y: number }> = {};
  for (const node of graph.nodes) {
    const key = stableKeyMap.get(node.id);
    if (key) layout[key] = node.position;
  }
  return layout;
}

function buildCollapsedKeys(graph: Graph, collapsed: Set<string>): string[] {
  const stableKeyMap = buildStableNodeKeyMap(graph.nodes);
  return [...collapsed]
    .map((id) => stableKeyMap.get(id) ?? null)
    .filter(Boolean) as string[];
}

function restoreGraphPositions(
  graph: Graph,
  layout: Record<string, { x: number; y: number }>,
): Graph {
  const stableKeyMap = buildStableNodeKeyMap(graph.nodes);
  const nodes = graph.nodes.map((node) => ({
    ...node,
    position: layout[stableKeyMap.get(node.id)!] ?? node.position,
  }));
  return { ...graph, nodes };
}

function restoreCollapsed(
  graph: Graph,
  collapsedKeys: string[],
): Set<string> {
  const stableKeyMap = buildStableNodeKeyMap(graph.nodes);
  const collapsed = new Set<string>();
  for (const key of collapsedKeys) {
    const id = [...stableKeyMap.entries()].find(([, k]) => k === key)?.[0];
    if (id) collapsed.add(id);
  }
  return collapsed;
}

// ---------------------------------------------------------------------------
// Save
// ---------------------------------------------------------------------------

export interface SaveParams {
  /** Imported raw data, or null for from-scratch graphs (synthesised from activeGraph). */
  rawData: InMemoryDataSource | null;
  views: View[];
  activeViewId: string;
  /** Live graph for the active view (positions may be ahead of views[].graph). */
  activeGraph: Graph;
  /** Live collapsed set for the active view. */
  activeCollapsed: Set<string>;
  /** Current Cytoscape viewport. */
  viewport: { x: number; y: number; zoom: number };
  /** User-defined column type overrides keyed by column name. */
  schemaOverrides: Record<string, string>;
  /** User-defined derived column definitions (name + expression, no id). */
  derivedColumns: Array<{ name: string; expression: string }>;
}

export async function saveGraph(params: SaveParams): Promise<void> {
  const { views, activeViewId, activeGraph, activeCollapsed, viewport } = params;

  const effectiveRawData = params.rawData ?? graphToRawData(activeGraph);

  const sanitizeCsvCell = (v: string): string => {
    // Spreadsheet apps can interpret leading characters as formulas.
    // Prefix with a single quote to force literal text.
    return /^[=+\-@]/.test(v) ? `'${v}` : v;
  };

  const rowsForExport = effectiveRawData.rows.map((row) => {
    const next: Record<string, string> = { ...row };
    for (const [k, v] of Object.entries(next)) {
      if (k === RAW_ROW_ID_COL) continue;
      if (typeof v === "string" && v.length > 0) next[k] = sanitizeCsvCell(v);
    }
    return next;
  });

  const csv = Papa.unparse(rowsForExport, {
    columns: [RAW_ROW_ID_COL, ...effectiveRawData.allColumns, effectiveRawData.connectedCol],
  });

  const serialisedViews = views.map((view) => {
    const isActive = view.id === activeViewId;
    const graph = isActive ? activeGraph : view.graph;
    const collapsed = isActive ? activeCollapsed : view.savedCollapsed;
    const vp = isActive ? viewport : view.viewport;

    return {
      id: view.id,
      name: view.name,
      projection: {
        hierarchy: view.projection,
        edge_rule: {
          type: "column" as const,
          col: effectiveRawData.connectedCol,
          separator: effectiveRawData.separator,
        },
      },
      layout: buildLayout(graph),
      collapsed: buildCollapsedKeys(graph, collapsed),
      viewport: vp,
      ruleSets: view.ruleSets,
      manualOverrides: view.manualOverrides,
    };
  });

  const budaJson = {
    version: 3,
    activeViewId,
    schema: params.schemaOverrides,
    derivedColumns: params.derivedColumns,
    views: serialisedViews,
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
  // Revoke on a delay to avoid races where revoking immediately cancels the download.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------------------
// Load
// ---------------------------------------------------------------------------

export interface LoadResult {
  views: View[];
  activeViewId: string;
  rawData: InMemoryDataSource;
  /** Restored column type overrides (keyed by column name). Empty for v1/v2 files. */
  schemaOverrides: Record<string, string>;
  /** Restored derived column definitions (no ids — caller must generate them). */
  derivedColumns: Array<{ name: string; expression: string }>;
}

function getZipEntryUncompressedSize(file: JSZip.JSZipObject): number | null {
  const anyFile = file as unknown as { _data?: { uncompressedSize?: unknown } };
  const size = anyFile._data?.uncompressedSize;
  return typeof size === "number" && Number.isFinite(size) ? size : null;
}

function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return `${n} B`;
  const units = ["B", "KB", "MB", "GB"] as const;
  let value = n;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  const rounded = i === 0 ? String(Math.round(value)) : value.toFixed(1);
  return `${rounded} ${units[i]}`;
}

export async function loadGraph(file: File): Promise<LoadResult> {
  if (file.size > MAX_ZIP_BYTES) {
    throw new UserFacingError(
      `Invalid BuDa file: zip is too large (${fmtBytes(file.size)}). Max is ${fmtBytes(MAX_ZIP_BYTES)}.`,
    );
  }

  const zip = await JSZip.loadAsync(file);

  const csvFile = zip.file("data.csv");
  const jsonFile = zip.file("buda.json");
  if (!csvFile || !jsonFile) {
    throw new UserFacingError("Invalid BuDa file: missing data.csv or buda.json");
  }

  const jsonSize = getZipEntryUncompressedSize(jsonFile);
  if (jsonSize !== null && jsonSize > MAX_JSON_BYTES) {
    throw new UserFacingError(
      `Invalid BuDa file: buda.json is too large (${fmtBytes(jsonSize)}). Max is ${fmtBytes(MAX_JSON_BYTES)}.`,
    );
  }

  const csvSize = getZipEntryUncompressedSize(csvFile);
  if (csvSize !== null && csvSize > MAX_CSV_BYTES) {
    throw new UserFacingError(
      `Invalid BuDa file: data.csv is too large (${fmtBytes(csvSize)}). Max is ${fmtBytes(MAX_CSV_BYTES)}.`,
    );
  }

  const [csvText, jsonText] = await Promise.all([
    csvFile.async("string"),
    jsonFile.async("string"),
  ]);

  if (jsonSize === null && jsonText.length > MAX_JSON_BYTES) {
    throw new UserFacingError(
      `Invalid BuDa file: buda.json is too large (${fmtBytes(jsonText.length)}). Max is ${fmtBytes(MAX_JSON_BYTES)}.`,
    );
  }
  if (csvSize === null && csvText.length > MAX_CSV_BYTES) {
    throw new UserFacingError(
      `Invalid BuDa file: data.csv is too large (${fmtBytes(csvText.length)}). Max is ${fmtBytes(MAX_CSV_BYTES)}.`,
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(jsonText);
  } catch {
    throw new UserFacingError("Invalid BuDa file: buda.json is not valid JSON.");
  }

  const schemaResult = budaJsonSchema.safeParse(parsedJson);
  if (!schemaResult.success) {
    throw new UserFacingError(formatSchemaError(schemaResult.error));
  }

  const parsedCsv = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: true,
  });
  const parsedRows = parsedCsv.data;
  const csvCols = parsedCsv.meta.fields ?? [];
  if (csvCols.length > MAX_COLS) {
    throw new UserFacingError(
      `Invalid BuDa file: data.csv has too many columns (${csvCols.length}). Max is ${MAX_COLS}.`,
    );
  }
  if (parsedRows.length > MAX_ROWS) {
    throw new UserFacingError(
      `Invalid BuDa file: data.csv has too many rows (${parsedRows.length}). Max is ${MAX_ROWS}.`,
    );
  }

  const parsed = schemaResult.data;

  // -------------------------------------------------------------------
  // v1 → v2 migration: wrap single view into a views array
  // -------------------------------------------------------------------
  if (parsed.version === 1) {
    const { hierarchy, edge_rule } = parsed.projection;
    const rows = withRowIds(parsedRows);
    const rawData: InMemoryDataSource = {
      kind: "inmemory",
      rows,
      allColumns: hierarchy,
      connectedCol: edge_rule.col,
      separator: edge_rule.separator,
    };

    const graph = buildGraphFromProjection(rawData, hierarchy);
    const restoredGraph = restoreGraphPositions(graph, parsed.layout);
    const savedCollapsed = restoreCollapsed(graph, parsed.collapsed);

    const view = createView("Default", hierarchy, restoredGraph);
    view.savedCollapsed = savedCollapsed;
    view.viewport = parsed.viewport;

    return { views: [view], activeViewId: view.id, rawData, schemaOverrides: {}, derivedColumns: [] };
  }

  // -------------------------------------------------------------------
  // v2 / v3
  // -------------------------------------------------------------------
  // All views share the same rawData. The hierarchy of the first view
  // determines which columns are available; individual views may use
  // subsets.  For multi-view files the union of all hierarchyCols
  // (stored per view) should be the same set, so we use the first.
  const firstViewProj = parsed.views[0].projection;
  const rows = withRowIds(parsedRows);
  const rawData: InMemoryDataSource = {
    kind: "inmemory",
    rows,
    allColumns: firstViewProj.hierarchy,
    connectedCol: firstViewProj.edge_rule.col,
    separator: firstViewProj.edge_rule.separator,
  };

  function restoreView(vd: { id: string; name: string; projection: typeof firstViewProj; layout: Record<string, { x: number; y: number }>; collapsed: string[]; viewport: { x: number; y: number; zoom: number } }): View {
    const graph = buildGraphFromProjection(rawData, vd.projection.hierarchy);
    const restoredGraph = restoreGraphPositions(graph, vd.layout);
    const savedCollapsed = restoreCollapsed(graph, vd.collapsed);
    const view = createView(vd.name, vd.projection.hierarchy, restoredGraph);
    (view as { id: string }).id = vd.id;
    view.savedCollapsed = savedCollapsed;
    view.viewport = vd.viewport;
    return view;
  }

  let views: View[];
  if (parsed.version === 3) {
    views = parsed.views.map((vd) => {
      const view = restoreView(vd);
      // Zod has already applied defaults for missing arrays within ruleSets.
      view.ruleSets = vd.ruleSets as View["ruleSets"];
      view.manualOverrides = (vd.manualOverrides ?? {}) as View["manualOverrides"];
      return view;
    });
  } else {
    views = parsed.views.map((vd) => {
      const view = restoreView(vd);
      view.ruleSets = emptyViewRuleSets();
      view.manualOverrides = {};
      return view;
    });
  }

  // v3 restores schema overrides and derived columns; v2 returns empty defaults.
  const schemaOverrides = parsed.version === 3 ? parsed.schema : {};
  const derivedColumns  = parsed.version === 3 ? parsed.derivedColumns : [];

  return { views, activeViewId: parsed.activeViewId, rawData, schemaOverrides, derivedColumns };
}
