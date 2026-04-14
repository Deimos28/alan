// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { loadGraph } from "./loadSave";

async function makeZipFile(dataCsv: string, budaJson: object): Promise<File> {
  const zip = new JSZip();
  zip.file("data.csv", dataCsv);
  zip.file("buda.json", JSON.stringify(budaJson, null, 2));
  const blob = await zip.generateAsync({ type: "blob" });
  return new File([blob], "buda.zip", { type: "application/zip" });
}

describe("loadGraph", () => {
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
