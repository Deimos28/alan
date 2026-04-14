// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { addEdge, addNode, defaultAppState, emptyGraph } from "./graph";
import { loadGraph, saveGraph } from "./loadSave";

async function makeZipFile(dataCsv: string, budaJson: object): Promise<File> {
  const zip = new JSZip();
  zip.file("data.csv", dataCsv);
  zip.file("buda.json", JSON.stringify(budaJson, null, 2));
  const blob = await zip.generateAsync({ type: "blob" });
  return new File([blob], "buda.zip", { type: "application/zip" });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("saveGraph", () => {
  it("writes a zip download with stable row ids and row-keyed metadata", async () => {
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

    const appState = {
      ...defaultAppState(),
      collapsed: new Set([a]),
    };

    await saveGraph(graph, appState, { x: 1, y: 2, zoom: 3 });

    expect(createElementSpy).toHaveBeenCalledWith("a");
    expect(anchor.download).toBe("buda.zip");
    expect(anchor.href).toBe("blob:mock");
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURLSpy).toHaveBeenCalledWith("blob:mock");
    expect(createObjectURLSpy).toHaveBeenCalledTimes(1);

    const savedBlob = createObjectURLSpy.mock.calls[0]?.[0];
    expect(savedBlob).toBeInstanceOf(Blob);
    const zip = await JSZip.loadAsync(savedBlob as Blob);
    const csvText = await zip.file("data.csv")!.async("string");
    const jsonText = await zip.file("buda.json")!.async("string");
    const budaJson = JSON.parse(jsonText) as {
      layout: Record<string, { x: number; y: number }>;
      collapsed: string[];
    };

    expect(csvText).toContain("__rowId");
    expect(csvText).toContain(aa);
    expect(csvText).toContain("rows:");
    expect(Object.keys(budaJson.layout).some((key) => key.startsWith("rows:"))).toBe(true);
    expect(budaJson.collapsed.some((key) => key.startsWith("rows:"))).toBe(true);
  });
});

describe("loadGraph", () => {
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

    const roots = result.graph.nodes.filter((node) => node.parent === null);
    const leaves = result.graph.nodes.filter((node) => node.label === "Aa");
    expect(roots).toHaveLength(1);
    expect(roots[0].position).toEqual({ x: 111, y: 222 });
    expect(result.appState.collapsed.has(roots[0].id)).toBe(true);
    expect(leaves).toHaveLength(2);
    expect(new Set(leaves.map((leaf) => leaf.sourceRowId))).toEqual(new Set(["row-1", "row-2"]));

    const sourceLeaf = leaves.find((leaf) => leaf.sourceRowId === "row-1");
    expect(sourceLeaf?.position).toEqual({ x: 333, y: 444 });
    expect(result.graph.edges).toHaveLength(1);
    expect(result.graph.edges[0].source).toBe(sourceLeaf?.id);
  });
});
