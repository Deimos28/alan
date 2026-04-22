// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { addEdge, addNode, emptyGraph, type View } from "./graph";
import { loadGraph, saveGraph } from "./loadSave";
import { graphToRawData } from "./projection";
import { MAX_COLS, MAX_CSV_BYTES, MAX_JSON_BYTES, MAX_ROWS, MAX_ZIP_BYTES } from "./fileLimits";
import { emptyViewRuleSets } from "./styling";
import Papa from "papaparse";

/** Minimal View fixture with required styling fields initialised to empty. */
function testView(overrides: Pick<View, "id" | "name" | "projection" | "graph"> & Partial<View>): View {
  return {
    savedCollapsed: new Set(),
    viewport: { x: 0, y: 0, zoom: 1 },
    ruleSets: emptyViewRuleSets(),
    manualOverrides: {},
    ...overrides,
  };
}

async function makeZipFile(dataCsv: string, budaJson: object): Promise<File> {
  const zip = new JSZip();
  zip.file("data.csv", dataCsv);
  zip.file("buda.json", JSON.stringify(budaJson, null, 2));
  const blob = await zip.generateAsync({ type: "blob" });
  return new File([blob], "buda.zip", { type: "application/zip" });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("saveGraph", () => {
  it("writes a v2 zip with stable row ids and row-keyed metadata", async () => {
    const clickSpy = vi.fn();
    const anchor = { click: clickSpy, href: "", download: "" } as unknown as HTMLAnchorElement;
    const createObjectURLSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock");
    const revokeObjectURLSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const createElementSpy = vi.spyOn(document, "createElement").mockReturnValue(anchor);

    let graph = emptyGraph();
    const addedA = addNode(graph, { x: 10, y: 20 }, null, "A");
    graph = addedA.graph;
    const a = addedA.nodeId;
    const addedAa = addNode(graph, { x: 30, y: 40 }, a, "Aa");
    graph = addedAa.graph;
    const aa = addedAa.nodeId;
    const addedB = addNode(graph, { x: 50, y: 60 }, null, "B");
    graph = addedB.graph;
    const b = addedB.nodeId;
    graph = addEdge(graph, aa, b).graph;

    const collapsed = new Set([a]);

    await saveGraph({
      rawData: null,
      views: [testView({ id: "v1", name: "Default", projection: [], graph, savedCollapsed: new Set([a]) })],
      activeViewId: "v1",
      activeGraph: graph,
      activeCollapsed: collapsed,
      viewport: { x: 1, y: 2, zoom: 3 },
      schemaOverrides: {},
      derivedColumns: [],
    });

    expect(createElementSpy).toHaveBeenCalledWith("a");
    expect(anchor.download).toBe("buda.zip");
    expect(anchor.href).toBe("blob:mock");
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURLSpy).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 1100));
    expect(revokeObjectURLSpy).toHaveBeenCalledWith("blob:mock");
    expect(createObjectURLSpy).toHaveBeenCalledTimes(1);

    const savedBlob = createObjectURLSpy.mock.calls[0]?.[0];
    expect(savedBlob).toBeInstanceOf(Blob);
    const zip = await JSZip.loadAsync(savedBlob as Blob);
    const csvText = await zip.file("data.csv")!.async("string");
    const jsonText = await zip.file("buda.json")!.async("string");
    const budaJson = JSON.parse(jsonText) as {
      version: number;
      activeViewId: string;
      views: Array<{ layout: Record<string, { x: number; y: number }>; collapsed: string[]; viewport: { x: number; y: number; zoom: number } }>;
    };

    expect(budaJson.version).toBe(3);
    expect(budaJson.activeViewId).toBe("v1");
    expect(budaJson.views).toHaveLength(1);

    const savedView = budaJson.views[0];
    expect(savedView.viewport).toEqual({ x: 1, y: 2, zoom: 3 }); // active view uses live viewport

    expect(csvText).toContain("__rowId");
    expect(csvText).toContain(aa);
    expect(csvText).toContain("rows:");
    expect(Object.keys(savedView.layout).some((key) => key.startsWith("rows:"))).toBe(true);
    expect(savedView.collapsed.some((key) => key.startsWith("rows:"))).toBe(true);
  });

  it("sanitizes exported CSV cells that look like spreadsheet formulas", async () => {
    const createObjectURLSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const anchor = { click: vi.fn(), href: "", download: "" } as unknown as HTMLAnchorElement;
    vi.spyOn(document, "createElement").mockReturnValue(anchor);

    const graph = emptyGraph();
    const rawData = {
      kind: "inmemory" as const,
      rows: [
        { __rowId: "row-1", level_1: "=HYPERLINK(\"http://evil\")", connected: "" },
      ],
      allColumns: ["level_1"],
      connectedCol: "connected",
      separator: ";",
    };

    await saveGraph({
      rawData,
      views: [testView({ id: "v1", name: "Default", projection: ["level_1"], graph })],
      activeViewId: "v1",
      activeGraph: graph,
      activeCollapsed: new Set(),
      viewport: { x: 0, y: 0, zoom: 1 },
      schemaOverrides: {},
      derivedColumns: [],
    });

    const savedBlob = createObjectURLSpy.mock.calls[0]?.[0];
    const zip = await JSZip.loadAsync(savedBlob as Blob);
    const csvText = await zip.file("data.csv")!.async("string");
    expect(csvText).toContain("'=HYPERLINK");
  });

  it("saves inactive views with their stored viewport, not the live viewport", async () => {
    const createObjectURLSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const anchor = { click: vi.fn(), href: "", download: "" } as unknown as HTMLAnchorElement;
    vi.spyOn(document, "createElement").mockReturnValue(anchor);

    const graph = emptyGraph();
    const rawData = graphToRawData(graph);

    await saveGraph({
      rawData,
      views: [
        testView({ id: "v1", name: "View 1", projection: [], graph, viewport: { x: 10, y: 20, zoom: 1.5 } }),
        testView({ id: "v2", name: "View 2", projection: [], graph, viewport: { x: 99, y: 99, zoom: 2 } }),
      ],
      activeViewId: "v1",
      activeGraph: graph,
      activeCollapsed: new Set(),
      viewport: { x: 0, y: 0, zoom: 1 }, // live viewport for v1
      schemaOverrides: {},
      derivedColumns: [],
    });

    const savedBlob = createObjectURLSpy.mock.calls[0]?.[0];
    const zip = await JSZip.loadAsync(savedBlob as Blob);
    const budaJson = JSON.parse(await zip.file("buda.json")!.async("string")) as {
      views: Array<{ viewport: { x: number; y: number; zoom: number } }>;
    };

    expect(budaJson.views[0].viewport).toEqual({ x: 0, y: 0, zoom: 1 }); // live viewport used
    expect(budaJson.views[1].viewport).toEqual({ x: 99, y: 99, zoom: 2 }); // stored viewport used
  });
});

describe("loadGraph", () => {
  it("rejects zip files above the preflight size cap", async () => {
    const file = await makeZipFile(
      "__rowId,level_1,connected\nrow-1,A,",
      {
        version: 2,
        activeViewId: "v1",
        views: [
          {
            id: "v1",
            name: "Default",
            projection: { hierarchy: ["level_1"], edge_rule: { type: "column", col: "connected", separator: ";" } },
            layout: {},
            collapsed: [],
            viewport: { x: 0, y: 0, zoom: 1 },
          },
        ],
      },
    );

    Object.defineProperty(file, "size", { value: MAX_ZIP_BYTES + 1 });

    await expect(loadGraph(file)).rejects.toThrow(/Invalid BuDa file: zip is too large/);
  });

  it("rejects oversized zip entries using uncompressed-size metadata", async () => {
    const loadAsyncSpy = vi.spyOn(JSZip, "loadAsync").mockResolvedValue({
      file(name: string) {
        if (name === "buda.json") {
          return {
            _data: { uncompressedSize: MAX_JSON_BYTES + 1 },
            async: async () => "{}",
          } as unknown as JSZip.JSZipObject;
        }
        if (name === "data.csv") {
          return {
            _data: { uncompressedSize: MAX_CSV_BYTES + 1 },
            async: async () => "__rowId,level_1,connected\nrow-1,A,",
          } as unknown as JSZip.JSZipObject;
        }
        return null;
      },
    } as unknown as JSZip);

    const dummy = new File([new Blob(["x"])], "buda.zip", { type: "application/zip" });
    await expect(loadGraph(dummy)).rejects.toThrow(/buda\.json is too large|data\.csv is too large/);

    loadAsyncSpy.mockRestore();
  });

  it("rejects CSVs that exceed column and row caps", async () => {
    const loadAsyncSpy = vi.spyOn(JSZip, "loadAsync").mockResolvedValue({
      file(name: string) {
        if (name === "buda.json") {
          return { _data: { uncompressedSize: 10 }, async: async () => JSON.stringify({
            version: 2,
            activeViewId: "v1",
            views: [
              {
                id: "v1",
                name: "Default",
                projection: { hierarchy: ["level_1"], edge_rule: { type: "column", col: "connected", separator: ";" } },
                layout: {},
                collapsed: [],
                viewport: { x: 0, y: 0, zoom: 1 },
              },
            ],
          }) } as unknown as JSZip.JSZipObject;
        }
        if (name === "data.csv") {
          return { _data: { uncompressedSize: 10 }, async: async () => "a,b\n1,2\n" } as unknown as JSZip.JSZipObject;
        }
        return null;
      },
    } as unknown as JSZip);

    const papaSpy = vi
      // Papa.parse has multiple overloads (string/stream/worker). Cast to avoid TS picking the stream overload.
      .spyOn(Papa as unknown as { parse: (input: string, config: unknown) => unknown }, "parse")
      .mockImplementation(() => ({
        data: Array.from({ length: MAX_ROWS + 1 }, () => ({ a: "1" })),
        errors: [],
        meta: { fields: Array.from({ length: MAX_COLS + 1 }, (_, i) => `c${i}`) },
      }));

    const dummy = new File([new Blob(["x"])], "buda.zip", { type: "application/zip" });
    await expect(loadGraph(dummy)).rejects.toThrow(/too many columns|too many rows/);

    papaSpy.mockRestore();
    loadAsyncSpy.mockRestore();
  });

  it("rejects files missing required zip entries", async () => {
    const zip = new JSZip();
    zip.file("data.csv", "level_1,connected\nA,");
    const blob = await zip.generateAsync({ type: "blob" });
    const file = new File([blob], "broken.zip", { type: "application/zip" });

    await expect(loadGraph(file)).rejects.toThrow("Invalid BuDa file: missing data.csv or buda.json");
  });

  it("rejects files with invalid buda.json syntax", async () => {
    const zip = new JSZip();
    zip.file("data.csv", "__rowId,level_1,connected\nrow-1,A,");
    zip.file("buda.json", "{ not valid json");
    const blob = await zip.generateAsync({ type: "blob" });
    const file = new File([blob], "broken-json.zip", { type: "application/zip" });

    await expect(loadGraph(file)).rejects.toThrow("Invalid BuDa file: buda.json is not valid JSON.");
  });

  it("rejects files with invalid buda.json schema", async () => {
    const file = await makeZipFile(
      "__rowId,level_1,connected\nrow-1,A,",
      {
        version: 1,
        projection: {
          hierarchy: ["level_1"],
          edge_rule: { type: "column", col: 42, separator: ";" },
        },
        layout: {},
        collapsed: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    );

    await expect(loadGraph(file)).rejects.toThrow(/Invalid BuDa file: buda\.json field "projection\.edge_rule\.col"/);
  });

  it("migrates v1 files: wraps single view into views array named 'Default'", async () => {
    const file = await makeZipFile(
      [
        "__rowId,level_1,connected",
        "row-1,A,",
      ].join("\n"),
      {
        version: 1,
        projection: {
          hierarchy: ["level_1"],
          edge_rule: { type: "column", col: "connected", separator: ";" },
        },
        layout: {},
        collapsed: [],
        viewport: { x: 5, y: 10, zoom: 1.5 },
      },
    );

    const result = await loadGraph(file);

    expect(result.views).toHaveLength(1);
    expect(result.views[0].name).toBe("Default");
    expect(result.views[0].projection).toEqual(["level_1"]);
    expect(result.views[0].viewport).toEqual({ x: 5, y: 10, zoom: 1.5 });
    expect(result.activeViewId).toBe(result.views[0].id);
  });

  it("keeps duplicate leaf rows distinct and restores row-keyed layout/collapsed state", async () => {
    const file = await makeZipFile(
      [
        "__rowId,level_1,level_2,connected",
        "row-1,A,Aa,rows:row-2",
        "row-2,A,Aa,",
      ].join("\n"),
      {
        version: 1,
        projection: {
          hierarchy: ["level_1", "level_2"],
          edge_rule: { type: "column", col: "connected", separator: ";" },
        },
        layout: {
          "rows:row-1,row-2:depth:1": { x: 111, y: 222 },
          "rows:row-1:depth:2": { x: 333, y: 444 },
        },
        collapsed: ["rows:row-1,row-2:depth:1"],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    );

    const result = await loadGraph(file);

    expect(result.views).toHaveLength(1);
    const view = result.views[0];
    const { graph } = view;

    const roots = graph.nodes.filter((node) => node.parent === null);
    const leaves = graph.nodes.filter((node) => node.label === "Aa");
    expect(roots).toHaveLength(1);
    expect(roots[0].position).toEqual({ x: 111, y: 222 });
    expect(view.savedCollapsed.has(roots[0].id)).toBe(true);
    expect(leaves).toHaveLength(2);
    expect(new Set(leaves.map((leaf) => leaf.sourceRowId))).toEqual(new Set(["row-1", "row-2"]));

    const sourceLeaf = leaves.find((leaf) => leaf.sourceRowId === "row-1");
    expect(sourceLeaf?.position).toEqual({ x: 333, y: 444 });
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0].source).toBe(sourceLeaf?.id);
  });

  it("loads v2 files with multiple views", async () => {
    const file = await makeZipFile(
      [
        "__rowId,level_1,connected",
        "row-1,A,",
      ].join("\n"),
      {
        version: 2,
        activeViewId: "view-b",
        views: [
          {
            id: "view-a",
            name: "First",
            projection: { hierarchy: ["level_1"], edge_rule: { type: "column", col: "connected", separator: ";" } },
            layout: {},
            collapsed: [],
            viewport: { x: 1, y: 2, zoom: 1 },
          },
          {
            id: "view-b",
            name: "Second",
            projection: { hierarchy: ["level_1"], edge_rule: { type: "column", col: "connected", separator: ";" } },
            layout: {},
            collapsed: [],
            viewport: { x: 3, y: 4, zoom: 2 },
          },
        ],
      },
    );

    const result = await loadGraph(file);

    expect(result.views).toHaveLength(2);
    expect(result.views[0].name).toBe("First");
    expect(result.views[1].name).toBe("Second");
    expect(result.activeViewId).toBe("view-b");
    // IDs are preserved from the file
    expect(result.views[0].id).toBe("view-a");
    expect(result.views[1].id).toBe("view-b");
  });

  it("v2 backward compat: returns empty schemaOverrides and derivedColumns", async () => {
    const file = await makeZipFile(
      "__rowId,level_1,connected\nrow-1,A,",
      {
        version: 2,
        activeViewId: "v1",
        views: [
          {
            id: "v1",
            name: "Default",
            projection: { hierarchy: ["level_1"], edge_rule: { type: "column", col: "connected", separator: ";" } },
            layout: {},
            collapsed: [],
            viewport: { x: 0, y: 0, zoom: 1 },
          },
        ],
      },
    );

    const result = await loadGraph(file);

    expect(result.schemaOverrides).toEqual({});
    expect(result.derivedColumns).toEqual([]);
  });

  it("v1 backward compat: returns empty schemaOverrides and derivedColumns", async () => {
    const file = await makeZipFile(
      "__rowId,level_1,connected\nrow-1,A,",
      {
        version: 1,
        projection: {
          hierarchy: ["level_1"],
          edge_rule: { type: "column", col: "connected", separator: ";" },
        },
        layout: {},
        collapsed: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      },
    );

    const result = await loadGraph(file);

    expect(result.schemaOverrides).toEqual({});
    expect(result.derivedColumns).toEqual([]);
  });

  it("v3 round-trip: schema overrides and derived columns are preserved", async () => {
    const file = await makeZipFile(
      "__rowId,level_1,price,connected\nrow-1,A,10,",
      {
        version: 3,
        activeViewId: "v1",
        schema: { price: "number" },
        derivedColumns: [
          { name: "doubled", expression: "price * 2" },
          { name: "label", expression: "level_1" },
        ],
        views: [
          {
            id: "v1",
            name: "Default",
            projection: { hierarchy: ["level_1"], edge_rule: { type: "column", col: "connected", separator: ";" } },
            layout: {},
            collapsed: [],
            viewport: { x: 0, y: 0, zoom: 1 },
          },
        ],
      },
    );

    const result = await loadGraph(file);

    expect(result.schemaOverrides).toEqual({ price: "number" });
    expect(result.derivedColumns).toHaveLength(2);
    expect(result.derivedColumns[0]).toEqual({ name: "doubled", expression: "price * 2" });
    expect(result.derivedColumns[1]).toEqual({ name: "label", expression: "level_1" });
    expect(result.views).toHaveLength(1);
    expect(result.activeViewId).toBe("v1");
  });

  it("v3 round-trip: ruleSets are preserved per view", async () => {
    const rule = { id: "r1", predicate: "", property: "nodeColour", value: "blue" };
    const file = await makeZipFile(
      "__rowId,level_1,connected\nrow-1,A,",
      {
        version: 3,
        activeViewId: "v1",
        views: [
          {
            id: "v1",
            name: "Default",
            projection: { hierarchy: ["level_1"], edge_rule: { type: "column", col: "connected", separator: ";" } },
            layout: {},
            collapsed: [],
            viewport: { x: 0, y: 0, zoom: 1 },
            ruleSets: { nodeColour: [rule], nodeSize: [], nodeVisibility: [], edgeColour: [], edgeWidth: [], edgeVisibility: [] },
          },
        ],
      },
    );

    const result = await loadGraph(file);

    expect(result.views[0].ruleSets.nodeColour).toHaveLength(1);
    expect(result.views[0].ruleSets.nodeColour[0]).toEqual(rule);
    expect(result.views[0].ruleSets.nodeSize).toHaveLength(0);
  });

  it("v3 round-trip: manualOverrides are preserved per view", async () => {
    const file = await makeZipFile(
      "__rowId,level_1,connected\nrow-1,A,",
      {
        version: 3,
        activeViewId: "v1",
        views: [
          {
            id: "v1",
            name: "Default",
            projection: { hierarchy: ["level_1"], edge_rule: { type: "column", col: "connected", separator: ";" } },
            layout: {},
            collapsed: [],
            viewport: { x: 0, y: 0, zoom: 1 },
            manualOverrides: { "some-node-id": { nodeColour: "red" } },
          },
        ],
      },
    );

    const result = await loadGraph(file);

    expect(result.views[0].manualOverrides).toEqual({ "some-node-id": { nodeColour: "red" } });
  });

  it("v3: missing ruleSets and manualOverrides default to empty", async () => {
    const file = await makeZipFile(
      "__rowId,level_1,connected\nrow-1,A,",
      {
        version: 3,
        activeViewId: "v1",
        views: [
          {
            id: "v1",
            name: "Default",
            projection: { hierarchy: ["level_1"], edge_rule: { type: "column", col: "connected", separator: ";" } },
            layout: {},
            collapsed: [],
            viewport: { x: 0, y: 0, zoom: 1 },
          },
        ],
      },
    );

    const result = await loadGraph(file);

    expect(result.views[0].ruleSets).toEqual(emptyViewRuleSets());
    expect(result.views[0].manualOverrides).toEqual({});
  });

  it("v2 backward compat: views get empty ruleSets and manualOverrides", async () => {
    const file = await makeZipFile(
      "__rowId,level_1,connected\nrow-1,A,",
      {
        version: 2,
        activeViewId: "v1",
        views: [
          {
            id: "v1",
            name: "Default",
            projection: { hierarchy: ["level_1"], edge_rule: { type: "column", col: "connected", separator: ";" } },
            layout: {},
            collapsed: [],
            viewport: { x: 0, y: 0, zoom: 1 },
          },
        ],
      },
    );

    const result = await loadGraph(file);

    expect(result.views[0].ruleSets).toEqual(emptyViewRuleSets());
    expect(result.views[0].manualOverrides).toEqual({});
  });

  it("v3: rejects an unknown style token in a rule", async () => {
    const file = await makeZipFile(
      "__rowId,level_1,connected\nrow-1,A,",
      {
        version: 3,
        activeViewId: "v1",
        views: [
          {
            id: "v1",
            name: "Default",
            projection: { hierarchy: ["level_1"], edge_rule: { type: "column", col: "connected", separator: ";" } },
            layout: {},
            collapsed: [],
            viewport: { x: 0, y: 0, zoom: 1 },
            ruleSets: {
              nodeColour: [{ id: "r1", predicate: "", property: "nodeColour", value: "neon-pink" }],
            },
          },
        ],
      },
    );

    await expect(loadGraph(file)).rejects.toThrow(/Invalid BuDa file/);
  });

  it("v3: missing schema and derivedColumns fields default to empty", async () => {
    // Omitting optional fields — Zod .default() should fill them in.
    const file = await makeZipFile(
      "__rowId,level_1,connected\nrow-1,A,",
      {
        version: 3,
        activeViewId: "v1",
        views: [
          {
            id: "v1",
            name: "Default",
            projection: { hierarchy: ["level_1"], edge_rule: { type: "column", col: "connected", separator: ";" } },
            layout: {},
            collapsed: [],
            viewport: { x: 0, y: 0, zoom: 1 },
          },
        ],
      },
    );

    const result = await loadGraph(file);

    expect(result.schemaOverrides).toEqual({});
    expect(result.derivedColumns).toEqual([]);
  });

  it("v3: rejects an unknown override type value", async () => {
    const file = await makeZipFile(
      "__rowId,level_1,connected\nrow-1,A,",
      {
        version: 3,
        activeViewId: "v1",
        schema: { level_1: "integer" }, // not a valid ExprType
        views: [
          {
            id: "v1",
            name: "Default",
            projection: { hierarchy: ["level_1"], edge_rule: { type: "column", col: "connected", separator: ";" } },
            layout: {},
            collapsed: [],
            viewport: { x: 0, y: 0, zoom: 1 },
          },
        ],
      },
    );

    await expect(loadGraph(file)).rejects.toThrow(/Invalid BuDa file/);
  });

  it("saveGraph writes v3 with schema overrides and derived columns", async () => {
    const createObjectURLSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const anchor = { click: vi.fn(), href: "", download: "" } as unknown as HTMLAnchorElement;
    vi.spyOn(document, "createElement").mockReturnValue(anchor);

    const graph = emptyGraph();
    const rawData = graphToRawData(graph);

    await saveGraph({
      rawData,
      views: [testView({ id: "v1", name: "Default", projection: [], graph })],
      activeViewId: "v1",
      activeGraph: graph,
      activeCollapsed: new Set(),
      viewport: { x: 0, y: 0, zoom: 1 },
      schemaOverrides: { price: "number", category: "string" },
      derivedColumns: [{ name: "total", expression: "price * 2" }],
    });

    const savedBlob = createObjectURLSpy.mock.calls[0]?.[0];
    const zip = await JSZip.loadAsync(savedBlob as Blob);
    const budaJson = JSON.parse(await zip.file("buda.json")!.async("string")) as {
      version: number;
      schema: Record<string, string>;
      derivedColumns: Array<{ name: string; expression: string }>;
    };

    expect(budaJson.version).toBe(3);
    expect(budaJson.schema).toEqual({ price: "number", category: "string" });
    expect(budaJson.derivedColumns).toEqual([{ name: "total", expression: "price * 2" }]);
  });
});
