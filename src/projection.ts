// ---------------------------------------------------------------------------
// Projection — rebuild the canonical graph from raw CSV rows using a
// configurable ordered list of columns (the "projection").
//
// Empty cell rule: a row's parent is its nearest non-empty ancestor level.
// Intermediate nodes still follow projection prefixes, but leaf identity is
// anchored to a stable raw-data row id so duplicate labels remain distinct.
// ---------------------------------------------------------------------------

import type { Graph, BudaNode, BudaEdge } from "./graph";

export const PATH_SEP = " › ";
export const RAW_ROW_ID_COL = "__rowId";

export type RawRow = Record<string, string> & { [RAW_ROW_ID_COL]: string };

export interface InMemoryDataSource {
  kind: "inmemory";
  rows: RawRow[];
  allColumns: string[];  // every column except the connected column
  connectedCol: string;
  separator: string;
}

export interface DuckDBDataSource {
  kind: "duckdb";
  /** Name of the loaded table inside DuckDB (set when WASM is wired in Phase 4). */
  tableName: string;
  /** Opaque DuckDB connection — typed as AsyncDuckDB once the WASM package is added. */
  db: unknown;
  allColumns: string[];
  connectedCol: string;
  separator: string;
}

/** Union of all supported data sources. */
export type DataSource = InMemoryDataSource | DuckDBDataSource;

/** @deprecated Use InMemoryDataSource directly. Kept as alias so callers migrate incrementally. */
export type RawData = InMemoryDataSource;

export function getRawRowId(row: RawRow): string {
  return row[RAW_ROW_ID_COL];
}

function stableNodeKey(rowIds: string[], depth: number): string {
  return `rows:${rowIds.join(",")}:depth:${depth}`;
}

export function withRowIds(rows: Record<string, string>[]): RawRow[] {
  return rows.map((row, index) => ({
    ...row,
    [RAW_ROW_ID_COL]: row[RAW_ROW_ID_COL] ?? `row-${index + 1}`,
  }));
}

// ---------------------------------------------------------------------------
// Stable node keys derived from row identity.
// ---------------------------------------------------------------------------

export function buildStableNodeKeyMap(nodes: BudaNode[]): Map<string, string> {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const children = new Map<string | null, BudaNode[]>();
  const cache = new Map<string, string[]>();
  const depthCache = new Map<string, number>();

  for (const node of nodes) {
    const siblings = children.get(node.parent) ?? [];
    siblings.push(node);
    children.set(node.parent, siblings);
  }

  function getLeafRowIds(id: string): string[] {
    if (cache.has(id)) return cache.get(id)!;
    const node = nodeMap.get(id)!;
    const nodeChildren = children.get(id) ?? [];
    if (nodeChildren.length === 0) {
      const ownRowId = node.sourceRowId ?? node.id;
      cache.set(id, [ownRowId]);
      return [ownRowId];
    }

    const rowIds = [...new Set(
      nodeChildren.flatMap((child) => getLeafRowIds(child.id)),
    )].sort();
    cache.set(id, rowIds);
    return rowIds;
  }

  function getDepth(id: string): number {
    if (depthCache.has(id)) return depthCache.get(id)!;
    const node = nodeMap.get(id)!;
    const depth = node.parent ? getDepth(node.parent) + 1 : 1;
    depthCache.set(id, depth);
    return depth;
  }

  for (const node of nodes) {
    getLeafRowIds(node.id);
    getDepth(node.id);
  }

  return new Map(
    nodes.map((node) => [node.id, stableNodeKey(cache.get(node.id)!, depthCache.get(node.id)!)]),
  );
}

// ---------------------------------------------------------------------------
// Internal: derive a stable-node-key → position map from an existing graph so
// that surviving nodes keep their positions after a projection change.
// ---------------------------------------------------------------------------

function existingPositions(nodes: BudaNode[]): Map<string, { x: number; y: number }> {
  const stableKeyMap = buildStableNodeKeyMap(nodes);
  return new Map(
    nodes.map((node) => [stableKeyMap.get(node.id)!, node.position]),
  );
}

// ---------------------------------------------------------------------------
// buildPathMapFromNodes — used when deriving tabular rows from the graph.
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

export function graphToRawData(graph: Graph): InMemoryDataSource {
  if (graph.nodes.length === 0) {
    return { kind: "inmemory", rows: [], allColumns: [], connectedCol: "connected", separator: ";" };
  }

  const pathMap = buildPathMapFromNodes(graph.nodes);
  const stableKeyMap = buildStableNodeKeyMap(graph.nodes);
  const parentIds = new Set(graph.nodes.map((n) => n.parent).filter(Boolean) as string[]);
  const leafNodes = graph.nodes.filter((n) => !parentIds.has(n.id));
  const maxDepth = Math.max(...graph.nodes.map((n) => pathMap.get(n.id)!.length));
  const hierarchyCols = Array.from({ length: maxDepth }, (_, i) => `level_${i + 1}`);

  // Edges are undirected, but `graphToRawData` exports each row's outgoing
  // links into a single `connected` column — by convention, we serialise
  // the edge from the `a` endpoint's row, and the resulting CSV reads the
  // same way it does on import (one row's leaf "connects to" some other
  // node). The choice of a-as-source is purely a serialisation convention
  // and carries no semantic.
  const srcToTargets = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const targetStableKey = stableKeyMap.get(edge.b);
    if (!targetStableKey) continue;
    const list = srcToTargets.get(edge.a) ?? [];
    list.push(targetStableKey);
    srcToTargets.set(edge.a, list);
  }

  const rows: RawRow[] = leafNodes.map((node) => {
    const path = pathMap.get(node.id)!;
    const row = { [RAW_ROW_ID_COL]: node.sourceRowId ?? node.id } as RawRow;
    hierarchyCols.forEach((col, i) => { row[col] = path[i] ?? ""; });
    row.connected = (srcToTargets.get(node.id) ?? []).join(";");
    return row;
  });

  return { kind: "inmemory", rows, allColumns: hierarchyCols, connectedCol: "connected", separator: ";" };
}

// ---------------------------------------------------------------------------
// buildGraphFromProjection — the core function.
// ---------------------------------------------------------------------------

export function buildGraphFromProjection(
  rawData: InMemoryDataSource,
  projection: string[],  // ordered list of active column names
  existingGraph?: Graph, // used only for position lookup
): Graph {
  const nodes: BudaNode[] = [];
  const edges: BudaEdge[] = [];
  let nextId = 1;
  const newId = () => `n${nextId++}`;
  const keyToId = new Map<string, string>();
  const pathKeyToId = new Map<string, string>();

  const posMap: Map<string, { x: number; y: number }> = existingGraph
    ? existingPositions(existingGraph.nodes)
    : new Map<string, { x: number; y: number }>();
  const pendingEdges: { sourceRowId: string; targetKey: string }[] = [];
  const prefixRowIds = new Map<string, Set<string>>();

  for (const row of rawData.rows) {
    const rowId = getRawRowId(row);
    const nonEmpty = projection
      .map((col) => row[col]?.trim() ?? "")
      .filter(Boolean);

    for (let i = 0; i < nonEmpty.length; i++) {
      const prefixKey = nonEmpty.slice(0, i + 1).join(PATH_SEP);
      const ids = prefixRowIds.get(prefixKey) ?? new Set<string>();
      ids.add(rowId);
      prefixRowIds.set(prefixKey, ids);
    }
  }

  for (const row of rawData.rows) {
    const rowId = getRawRowId(row);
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
      const isLeaf = i === nonEmpty.length - 1;
      const key = isLeaf ? `leaf:${rowId}` : `path:${path.join(PATH_SEP)}`;
      if (keyToId.has(key)) continue;

      const id = newId();
      keyToId.set(key, id);
      const pathKey = path.join(PATH_SEP);
      if (!pathKeyToId.has(pathKey)) pathKeyToId.set(pathKey, id);

      const parentKey = i > 0 ? nonEmpty.slice(0, i).join(PATH_SEP) : null;
      const parentId = parentKey ? (keyToId.get(`path:${parentKey}`) ?? null) : null;
      const stableKey = isLeaf
        ? stableNodeKey([rowId], i + 1)
        : stableNodeKey([...(prefixRowIds.get(path.join(PATH_SEP)) ?? new Set<string>())].sort(), i + 1);

      nodes.push({
        id,
        label: nonEmpty[i],
        parent: parentId,
        sourceRowId: isLeaf ? rowId : null,
        position: posMap.get(stableKey) ?? {
          x: 150 + i * 200,
          y: 100 + nodes.length * 80,
        },
        annotation: false,
      });
    }

    // Defer edge resolution until all nodes are created.
    const raw = row[rawData.connectedCol] ?? "";
    for (const tgt of raw
      .split(rawData.separator)
      .map((s) => s.trim())
      .filter(Boolean)) {
      pendingEdges.push({ sourceRowId: rowId, targetKey: tgt });
    }
  }

  const stableKeyMap = buildStableNodeKeyMap(nodes);
  const stableKeyToId = new Map(
    [...stableKeyMap.entries()].map(([id, key]) => [key, id]),
  );

  /** Resolve a connected-column target key to a node id. Three forms
   *  are accepted, in order of specificity:
   *
   *    (1) Full stable key — `"rows:<rowId>:depth:<N>"`. This is what
   *        graphToRawData emits when serialising; round-trip safe.
   *    (2) Row shortcut — `"rows:<rowId>"`. Always resolves to the
   *        LEAF for that row (i.e. the node at depth =
   *        projection.length), never to an intermediate ancestor that
   *        happens to share the row id in its accumulated leaf set.
   *        Used by hand-written fixtures (e.g. case-l-visual-leaves.csv)
   *        and by users authoring CSVs by hand.
   *    (3) Path key — `"GroupA"` or `"GroupA › a1"`. Resolves to the
   *        node whose hierarchy path matches.
   *
   *  The previous implementation used a prefix-find for (2) that would
   *  match `"rows:b1:depth:1"` (a depth-1 ancestor) before
   *  `"rows:b1:depth:2"` (the actual leaf), since Map iteration follows
   *  insertion order. That produced duplicate edges to the wrong
   *  endpoint when two siblings shared a row id chain. */
  /** Find the leaf node id for a row. A row's leaf can sit at any depth
   *  from 1 to projection.length depending on how many hierarchy
   *  columns the row has populated — so we descend from the deepest
   *  possible depth and take the first match. The leaf's stable key is
   *  always `rows:<rowId>:depth:<actualDepth>` with a single-element
   *  rowIds list, so there's exactly one match per row. */
  function resolveLeafForRow(rowId: string): string | undefined {
    for (let d = projection.length; d >= 1; d--) {
      const id = stableKeyToId.get(stableNodeKey([rowId], d));
      if (id) return id;
    }
    return undefined;
  }

  /** Resolve a connected-column target key to a node id. Three forms
   *  are accepted, in order of specificity:
   *
   *    (1) Full stable key — `"rows:<rowId>:depth:<N>"`. This is what
   *        graphToRawData emits when serialising; round-trip safe.
   *    (2) Row shortcut — `"rows:<rowId>"`. Resolves to the leaf for
   *        that row (always its actual depth, not an ancestor that
   *        happens to share the row id in its accumulated leaf set).
   *        Used by hand-written fixtures (e.g. case-l-visual-leaves.csv)
   *        and by users authoring CSVs by hand.
   *    (3) Path key — `"GroupA"` or `"GroupA › a1"`. Resolves to the
   *        node whose hierarchy path matches.
   *
   *  The previous implementation used a prefix-find for (2) that would
   *  match `"rows:b1:depth:1"` (a depth-1 ancestor) before
   *  `"rows:b1:depth:2"` (the actual leaf), since Map iteration follows
   *  insertion order. That produced duplicate edges to the wrong
   *  endpoint when a leaf and its ancestor shared a row id chain. */
  function resolveTarget(targetKey: string): string | undefined {
    const direct = stableKeyToId.get(targetKey);
    if (direct) return direct;
    if (targetKey.startsWith("rows:") && !targetKey.includes(":depth:")) {
      const leaf = resolveLeafForRow(targetKey.slice("rows:".length));
      if (leaf) return leaf;
    }
    return pathKeyToId.get(targetKey);
  }

  for (const { sourceRowId, targetKey } of pendingEdges) {
    const srcId = resolveLeafForRow(sourceRowId);
    const tgtId = resolveTarget(targetKey);
    if (srcId && tgtId) {
      // Edges are undirected; we name the row's leaf as `a` and the
      // connected target as `b` purely to mirror the CSV input order.
      edges.push({ id: newId(), a: srcId, b: tgtId });
    }
  }

  return { nodes, edges, nextId };
}
