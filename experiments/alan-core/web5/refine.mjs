// Fixed witness universe. Derive full-group membership once per small cut.
// Eligibility masks refer to complete predicates, not independent marginals.
import { computeVisibility } from "../../../src/visibility.ts";
import { nodes, edges, key } from "./view.mjs";
let retained;
export function invalidate() {
  retained = undefined;
}
function prepare({ parents, rows }) {
  const graph = {
    nodes: parents.map((p, i) => ({
      id: String(i),
      parent: i === p ? null : String(p),
    })),
    edges: rows.map(([a, b], i) => ({
      id: String(i),
      a: String(a),
      b: String(b),
    })),
  };
  const closed = new Set(
    [...nodes.values()].filter(([, , c, o]) => c && !o).map(([x]) => String(x)),
  );
  const v = computeVisibility(graph, closed);
  const groups = new Map();
  function add(a, b, d, ids) {
    const pair = [Math.min(a, b), Math.max(a, b)];
    const k = key(pair);
    const g = groups.get(k) ?? { pair, d, any: 0, all: 1023, sum: 0, ids: [] };
    for (const i of ids) {
      const [, , w, mask] = rows[i];
      g.any |= mask;
      g.all &= mask;
      g.sum += w;
      g.ids.push(i);
    }
    groups.set(k, g);
  }
  for (const e of graph.edges)
    if (!v.hiddenEdgeIds.has(e.id)) add(e.a, e.b, 0, [e.id]);
  for (const e of v.liftedEdges) add(e.a, e.b, 1, e.underlyingCanonicalIds);
  return groups;
}
export function refine(fixture, state, filter, m) {
  const t = globalThis.performance.now();
  m.cold = !retained;
  retained ??= prepare(fixture);
  const bit = 1 << filter;
  const put = [],
    unlink = [];
  m.unresolved = 0;
  m.visits = 0;
  let count = 0;
  for (const [k, g] of retained) {
    if (!(g.any & bit)) {
      if (edges.has(k)) unlink.push(g.pair);
      continue;
    }
    let n = g.ids.length,
      sum = g.sum;
    if (!(g.all & bit)) {
      m.unresolved++;
      m.visits += n;
      n = sum = 0;
      for (const id of g.ids)
        if (fixture.rows[id][3] & bit) {
          n++;
          sum += fixture.rows[id][2];
        }
    }
    count++;
    const next = [...g.pair, n, sum, g.d];
    if (String(edges.get(k)) !== String(next)) put.push(next);
  }
  m.localFilter = globalThis.performance.now() - t;
  return {
    ...state,
    filter,
    full: false,
    nodes: [],
    edges: put,
    drop: [],
    unlink,
    size: [nodes.size, count],
  };
}
