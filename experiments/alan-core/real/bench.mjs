// Time the app's own import, projection, visibility and renderer code in Node.
//
//   node bench.mjs <prefix> <mode> [steps]
//
// <prefix>.csv, <prefix>.graph.txt and <prefix>.trace.txt must exist.
// Modes:  import     parse + projection build, checked against graph.txt
//         toggles    computeVisibility per toggle from all-collapsed
//         expanded   computeVisibility once in the state the app shows
//                    right after an import (nothing collapsed)
//         cytoscape  renderGraph into headless Cytoscape: all-collapsed,
//                    then 20 toggles
//         review     20 heaviest lifted edges between the children of the
//                    directory given instead of [steps], then one level down
// Each mode prints one JSON line. Run modes in separate processes so a
// timeout on one does not lose the others.
import console from "node:console";
import fs from "node:fs";
import { register } from "node:module";
import process from "node:process";
import { URL } from "node:url";
register("./ts-resolve.mjs", import.meta.url);
const app = (f) => import(new URL(`../../../src/${f}`, import.meta.url).href);
const { default: Papa } = await import(new URL("../../../node_modules/papaparse/papaparse.js", import.meta.url).href);
const { buildGraphFromProjection, withRowIds } = await app("projection.ts");
const { computeVisibility } = await app("visibility.ts");
const { MAX_CSV_BYTES, MAX_ROWS } = await app("fileLimits.ts");

const [prefix, mode, stepsArg] = process.argv.slice(2);
const ms = (t) => Number(process.hrtime.bigint() - t) / 1e6;
const now = () => process.hrtime.bigint();
const rank = (v, p) => [...v].sort((a, b) => a - b)[Math.max(1, Math.ceil((v.length * p) / 100)) - 1];
const round = (x) => Math.round(x * 100) / 100;
// Stop starting new toggles after this long. One toggle is never interrupted.
const budgetMs = Number(process.env.BUDGET_S ?? 600) * 1000;

// ---- import, exactly as App.handleCsvFile + handleCsvImport do it ----------
const bytes = fs.statSync(`${prefix}.csv`).size;
let t = now();
const text = fs.readFileSync(`${prefix}.csv`, "utf8");
const readMs = ms(t);
t = now();
const { data, meta } = Papa.parse(text, { header: true, skipEmptyLines: true });
const parseMs = ms(t);
const columns = meta.fields.filter((f) => f !== "__rowId");
const hierarchy = columns.filter((c) => c !== "connected_to");
t = now();
const rows = withRowIds(data);
const rawData = { kind: "inmemory", rows, allColumns: hierarchy, connectedCol: "connected_to", separator: ";" };
const graph = buildGraphFromProjection(rawData, hierarchy);
const buildMs = ms(t);

// ---- the imported graph must be the graph the Rust engines load ------------
const ref = fs.readFileSync(`${prefix}.graph.txt`, "utf8").split("\n");
const [n, m] = ref[0].split(" ").map(Number);
const index = new Map(graph.nodes.map((node, i) => [node.id, i]));
let mismatches = Number(graph.nodes.length !== n) + Number(graph.edges.length !== m);
for (let i = 0; i < Math.min(n, graph.nodes.length); i++) {
  const p = graph.nodes[i].parent === null ? i : index.get(graph.nodes[i].parent);
  if (p !== Number(ref[1 + i])) mismatches++;
}
const wanted = new Set(ref.slice(1 + n, 1 + n + m).map((l) => l.split(" ").map(Number).sort((a, b) => a - b).join(",")));
for (const e of graph.edges) {
  if (!wanted.delete([index.get(e.a), index.get(e.b)].sort((a, b) => a - b).join(","))) mismatches++;
}
mismatches += wanted.size;

const base = { prefix: prefix.split("/").pop(), mode, nodes: graph.nodes.length, edges: graph.edges.length, rows: rows.length };
const hasKids = new Set(graph.nodes.map((x) => x.parent).filter(Boolean));
const containers = graph.nodes.filter((x) => hasKids.has(x.id)).map((x) => x.id);
const trace = fs.readFileSync(`${prefix}.trace.txt`, "utf8").split("\n").filter(Boolean).map(Number);
const steps = Math.min(Number(stepsArg ?? trace.length) || trace.length, trace.length);
const toggle = (collapsed, i) => {
  const id = graph.nodes[trace[i]].id;
  if (!collapsed.delete(id)) collapsed.add(id);
};
const shape = (v) => ({
  visibleNodes: graph.nodes.length - v.hiddenIds.size,
  solidEdges: graph.edges.length - v.hiddenEdgeIds.size,
  liftedEdges: v.liftedEdges.length,
});

if (mode === "import") {
  console.log(JSON.stringify({
    ...base, csvBytes: bytes, csvOverLimit: bytes > MAX_CSV_BYTES, rowsOverLimit: rows.length > MAX_ROWS,
    readMs: round(readMs), parseMs: round(parseMs), projectionMs: round(buildMs), mismatches,
    heapMb: Math.round(process.memoryUsage().heapUsed / 2 ** 20), rssMb: Math.round(process.memoryUsage().rss / 2 ** 20),
  }));
} else if (mode === "toggles") {
  const collapsed = new Set(containers);
  t = now();
  const first = computeVisibility(graph, collapsed);
  const initMs = ms(t);
  const times = [], log = [];
  let last = first;
  const started = now();
  for (let i = 0; i < steps && ms(started) < budgetMs; i++) {
    toggle(collapsed, i);
    t = now();
    last = computeVisibility(graph, collapsed);
    times.push(ms(t));
    log.push(`${i},${trace[i]},${Math.round(times[i] * 1e6)},${shape(last).solidEdges + shape(last).liftedEdges},${shape(last).visibleNodes}`);
    if (i === 19) base.after20 = shape(last);
  }
  fs.writeFileSync(`${prefix}.ts.steps.csv`, "step,node,ns,groups,visible_nodes\n" + log.join("\n") + "\n");
  console.log(JSON.stringify({
    ...base, steps: times.length, stepsPlanned: steps, allCollapsed: shape(first), initMs: round(initMs),
    p50: round(rank(times, 50)), p95: round(rank(times, 95)), max: round(rank(times, 100)),
    over100ms: times.filter((x) => x > 100).length, final: shape(last),
  }));
} else if (mode === "expanded") {
  t = now();
  const v = computeVisibility(graph, new Set());
  console.log(JSON.stringify({ ...base, ms: round(ms(t)), ...shape(v) }));
} else if (mode === "cytoscape") {
  const { default: cytoscape } = await import(new URL("../../../node_modules/cytoscape/dist/cytoscape.esm.mjs", import.meta.url).href);
  const { renderGraph, STYLESHEET } = await app("renderer.ts");
  const cy = cytoscape({ headless: true, styleEnabled: true, elements: [], style: STYLESHEET });
  const collapsed = new Set(containers);
  const state = () => ({ selected: new Set(), collapsed, hoveredId: null });
  const count = () => ({
    elements: cy.elements().length,
    nodes: cy.nodes().length,
    edges: cy.edges().length,
    displayed: cy.elements().filter((el) => el.style("display") !== "none").length,
  });
  t = now();
  renderGraph(cy, graph, state());
  const firstMs = ms(t);
  const allCollapsed = count();
  const times = [];
  const started = now();
  for (let i = 0; i < Math.min(20, steps) && ms(started) < budgetMs; i++) {
    toggle(collapsed, i);
    t = now();
    renderGraph(cy, graph, state());
    times.push(ms(t));
  }
  console.log(JSON.stringify({
    ...base, firstRenderMs: round(firstMs), allCollapsed, toggles: times.length, afterToggles: count(),
    p50: round(rank(times, 50)), p95: round(rank(times, 95)), max: round(rank(times, 100)),
    rssMb: Math.round(process.memoryUsage().rss / 2 ** 20),
  }));
}
if (mode === "review") {
  // Heaviest lifted edges between the children of one directory (the
  // "packages"), then one level further down. stepsArg is that directory.
  const byId = new Map(graph.nodes.map((x) => [x.id, x]));
  const name = (id) => {
    const parts = [];
    for (let x = byId.get(id); x; x = x.parent ? byId.get(x.parent) : null) parts.push(x.label);
    return parts.reverse().slice(1).join("/");
  };
  const root = graph.nodes.find((x) => name(x.id) === (stepsArg ?? ""));
  const open = new Set();
  for (let x = root; x; x = x.parent ? byId.get(x.parent) : null) open.add(x.id);
  const top20 = (collapsed) => {
    t = now();
    const v = computeVisibility(graph, collapsed);
    const took = ms(t);
    const all = v.liftedEdges.map((e) => [e.underlyingCanonicalIds.length, name(e.a), name(e.b)]).sort((p, q) => q[0] - p[0]);
    return { ms: round(took), ...shape(v), top: all.slice(0, 20) };
  };
  const level1 = top20(new Set(containers.filter((id) => !open.has(id))));
  for (const x of graph.nodes) if (x.parent === root.id) open.add(x.id);
  const level2 = top20(new Set(containers.filter((id) => !open.has(id))));
  console.log(JSON.stringify({ ...base, packageRoot: stepsArg, level1, level2 }));
}
process.exit(0); // headless Cytoscape keeps the event loop alive
