// ---------------------------------------------------------------------------
// Projection — rebuild the canonical graph from raw CSV rows using a
// configurable ordered list of columns (the "projection").
//
// Empty cell rule: a row's parent is its nearest non-empty ancestor level.
// Node identity is the ordered sequence of non-empty ancestor values joined
// with PATH_SEP, e.g. "System A › A.core › A.core.tx".
// ---------------------------------------------------------------------------

import type { Graph, BudaNode, BudaEdge } from "./graph";

export const PATH_SEP = " › ";

export interface RawData {
  rows: Record<string, string>[];
  allColumns: string[];  // every column except the connected column
  connectedCol: string;
  separator: string;
}

// ---------------------------------------------------------------------------
// Internal: derive a label-path → position map from an existing graph
// so that surviving nodes keep their positions after a projection change.
// ---------------------------------------------------------------------------

function existingPositions(nodes: BudaNode[]): Map<string, { x: number; y: number }> {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const cache = new Map<string, string[]>();

  function getPath(id: string): string[] {
    if (cache.has(id)) return cache.get(id)!;
    const node = nodeMap.get(id)!;
    const path = node.parent ? [...getPath(node.parent), node.label] : [node.label];
    cache.set(id, path);
    return path;
  }

  const result = new Map<string, { x: number; y: number }>();
  for (const node of nodes) {
    result.set(getPath(node.id).join(PATH_SEP), node.position);
  }
  return result;
}

// ---------------------------------------------------------------------------
// buildPathMapFromNodes — exposed so App can derive stable path keys for
// preserving collapsed state across projection changes.
// ---------------------------------------------------------------------------

export function buildPathMapFromNodes(nodes: BudaNode[]): Map<string, string[]> {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const cache = new Map<string, string[]>();

  function getPath(id: string): string[] {
    if (cache.has(id)) return cache.get(id)!;
    const node = nodeMap.get(id)!;
    const path = node.parent ? [...getPath(node.parent), node.label] : [node.label];
    cache.set(id, path);
    return path;
  }

  for (const node of nodes) getPath(node.id);
  return cache;
}

// ---------------------------------------------------------------------------
// graphToRawData — derive a RawData table from a manually-built graph so
// that projection is always available regardless of how the graph was created.
// ---------------------------------------------------------------------------

export function graphToRawData(graph: Graph): RawData {
  if (graph.nodes.length === 0) {
    return { rows: [], allColumns: [], connectedCol: "connected", separator: ";" };
  }

  const pathMap = buildPathMapFromNodes(graph.nodes);
  const parentIds = new Set(graph.nodes.map((n) => n.parent).filter(Boolean) as string[]);
  const leafNodes = graph.nodes.filter((n) => !parentIds.has(n.id));
  const maxDepth = Math.max(...graph.nodes.map((n) => pathMap.get(n.id)!.length));
  const hierarchyCols = Array.from({ length: maxDepth }, (_, i) => `level_${i + 1}`);

  const srcToTargets = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const tgtPath = pathMap.get(edge.target);
    if (!tgtPath) continue;
    const list = srcToTargets.get(edge.source) ?? [];
    list.push(tgtPath.join(PATH_SEP));
    srcToTargets.set(edge.source, list);
  }

  const rows = leafNodes.map((node) => {
    const path = pathMap.get(node.id)!;
    const row: Record<string, string> = {};
    hierarchyCols.forEach((col, i) => { row[col] = path[i] ?? ""; });
    row.connected = (srcToTargets.get(node.id) ?? []).join(";");
    return row;
  });

  return { rows, allColumns: hierarchyCols, connectedCol: "connected", separator: ";" };
}

// ---------------------------------------------------------------------------
// buildGraphFromProjection — the core function.
// ---------------------------------------------------------------------------

export function buildGraphFromProjection(
  rawData: RawData,
  projection: string[],  // ordered list of active column names
  existingGraph?: Graph, // used only for position lookup
): Graph {
  const nodes: BudaNode[] = [];
  const edges: BudaEdge[] = [];
  let nextId = 1;
  const newId = () => `n${nextId++}`;
  const keyToId = new Map<string, string>();

  const posMap = existingGraph ? existingPositions(existingGraph.nodes) : new Map();
  const pendingEdges: { srcKey: string; tgtKey: string }[] = [];

  for (const row of rawData.rows) {
    // Collect non-empty values in projection order (empty cell rule).
    const nonEmpty: string[] = [];
    for (const col of projection) {
      const val = row[col]?.trim() ?? "";
      if (val) nonEmpty.push(val);
    }
    if (nonEmpty.length === 0) continue; // skip fully empty rows

    // Create one node per prefix of the non-empty chain.
    for (let i = 0; i < nonEmpty.length; i++) {
      const path = nonEmpty.slice(0, i + 1);
      const key = path.join(PATH_SEP);
      if (keyToId.has(key)) continue;

      const id = newId();
      keyToId.set(key, id);

      const parentKey = i > 0 ? nonEmpty.slice(0, i).join(PATH_SEP) : null;
      const parentId = parentKey ? (keyToId.get(parentKey) ?? null) : null;

      nodes.push({
        id,
        label: nonEmpty[i],
        parent: parentId,
        color: "#9ca3af",
        position: posMap.get(key) ?? {
          x: 150 + i * 200,
          y: 100 + nodes.length * 80,
        },
        annotation: true,
      });
    }

    // Defer edge resolution until all nodes are created.
    const leafKey = nonEmpty.join(PATH_SEP);
    const raw = row[rawData.connectedCol] ?? "";
    for (const tgt of raw
      .split(rawData.separator)
      .map((s) => s.trim())
      .filter(Boolean)) {
      pendingEdges.push({ srcKey: leafKey, tgtKey: tgt });
    }
  }

  for (const { srcKey, tgtKey } of pendingEdges) {
    const srcId = keyToId.get(srcKey);
    const tgtId = keyToId.get(tgtKey);
    if (srcId && tgtId) {
      edges.push({ id: newId(), source: srcId, target: tgtId });
    }
  }

  return { nodes, edges, nextId };
}
