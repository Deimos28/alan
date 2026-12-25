// Build benchmark fixtures as .buda.zip sessions.
//
// Every large fixture is a saved session, so it opens in the collapse state
// stored in the file. That keeps the comparison fair across renderers (the
// state is not chosen by the code under test) and never enters the fully
// expanded state, which is a known multi-minute failure of the original
// renderer.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { buildGraphFromProjection, buildStableNodeKeyMap, withRowIds } from "./app.mjs";
import { hiddenGrowth, visibleGrowth, VISIBLE_STAGES } from "./synthetic.mjs";

const require = createRequire(import.meta.url);
const Papa = require("papaparse");
const JSZip = require("jszip");
const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(here, "..", "fixtures");

// ---------------------------------------------------------------------------
// Deterministic packed layout. The app's default import layout is one long
// column (y = 100 + 80 * index), which puts a 10k graph on an 800,000 px
// strip. Benchmarks need the visible cut on screen at a legible size, so
// fixtures carry a shelf-packed layout: children of a container sit in a
// roughly square grid inside it, and a container's own position is the
// centre of its box.
//
// Only containers in `expandable` — the ones that are open in some state
// of the benchmark — get room for their children. Every other container is
// one cell, with its whole hidden subtree stacked at the cell's centre.
// That keeps the picture independent of how much is hidden: the "same
// visible graph over a growing hidden graph" really is drawn the same,
// at the same zoom, whatever the hidden size.
// ---------------------------------------------------------------------------
const CELL_W = 170, CELL_H = 100, PAD = 50;

export function packLayout(graph, expandable) {
  const kids = new Map();
  for (const n of graph.nodes) {
    const key = n.parent ?? "";
    (kids.get(key) ?? kids.set(key, []).get(key)).push(n.id);
  }
  const size = new Map();
  const rel = new Map(); // id -> offset of its box inside the parent box
  const measure = (id) => {
    const children = kids.get(id) ?? [];
    if (id !== "" && (children.length === 0 || !expandable.has(id))) {
      size.set(id, { w: CELL_W, h: CELL_H });
      return;
    }
    for (const c of children) measure(c);
    const area = children.reduce((s, c) => s + size.get(c).w * size.get(c).h, 0);
    const rowWidth = Math.max(Math.sqrt(area) * 1.4, ...children.map((c) => size.get(c).w));
    let x = PAD, y = PAD, rowH = 0, maxX = 0;
    for (const c of children) {
      const s = size.get(c);
      if (x > PAD && x + s.w > rowWidth + PAD) {
        x = PAD;
        y += rowH;
        rowH = 0;
      }
      rel.set(c, { x, y });
      x += s.w;
      rowH = Math.max(rowH, s.h);
      maxX = Math.max(maxX, x);
    }
    size.set(id, { w: maxX + PAD, h: y + rowH + PAD });
  };
  measure("");
  const pos = new Map();
  const stack = (id, at) => {
    for (const c of kids.get(id) ?? []) {
      pos.set(c, at);
      stack(c, at);
    }
  };
  const place = (id, ox, oy) => {
    for (const c of kids.get(id) ?? []) {
      const r = rel.get(c), s = size.get(c);
      const centre = { x: ox + r.x + s.w / 2, y: oy + r.y + s.h / 2 };
      pos.set(c, centre);
      if (expandable.has(c)) place(c, ox + r.x, oy + r.y);
      else stack(c, centre);
    }
  };
  place("", 0, 0);
  return pos;
}

// ---------------------------------------------------------------------------

function buildGraph(rows, hierarchy, edgeCol) {
  const withIds = withRowIds(rows);
  const rawData = { kind: "inmemory", rows: withIds, allColumns: hierarchy, connectedCol: edgeCol, separator: ";" };
  return buildGraphFromProjection(rawData, hierarchy);
}

function containersOf(graph) {
  const has = new Set();
  for (const n of graph.nodes) if (n.parent !== null) has.add(n.parent);
  return has;
}

/** The single-child chain from a single root: the containers a user would
 *  have to click through before seeing more than one box. */
export function topChain(graph) {
  const kids = new Map();
  for (const n of graph.nodes) {
    const key = n.parent ?? "";
    (kids.get(key) ?? kids.set(key, []).get(key)).push(n.id);
  }
  const chain = [];
  let frontier = kids.get("") ?? [];
  while (frontier.length === 1 && kids.has(frontier[0])) {
    chain.push(frontier[0]);
    frontier = kids.get(frontier[0]);
  }
  return chain;
}

/** `open`: containers that are expanded in some state of the benchmark
 *  (default: everything that is not collapsed in the saved state). */
async function writeZip(file, { rows, hierarchy, edgeCol, graph, collapsed, open = [] }) {
  const keys = buildStableNodeKeyMap(graph.nodes);
  const expandable = new Set([...containersOf(graph)].filter((id) => !collapsed.has(id)));
  for (const id of open) expandable.add(id);
  const positions = packLayout(graph, expandable);
  const layout = {};
  for (const n of graph.nodes) layout[keys.get(n.id)] = positions.get(n.id);
  const csv = Papa.unparse(rows, { columns: ["__rowId", ...hierarchy, edgeCol] });
  const buda = {
    version: 3,
    activeViewId: "bench",
    schema: {},
    derivedColumns: [],
    views: [{
      id: "bench",
      name: "Bench",
      projection: { hierarchy, edge_rule: { type: "column", col: edgeCol, separator: ";" } },
      layout,
      collapsed: [...collapsed].map((id) => keys.get(id)),
      viewport: { x: 0, y: 0, zoom: 1 },
      ruleSets: { nodeColour: [], nodeSize: [], nodeVisibility: [], edgeColour: [], edgeWidth: [], edgeVisibility: [] },
      manualOverrides: {},
    }],
  };
  const zip = new JSZip();
  zip.file("data.csv", csv);
  zip.file("buda.json", JSON.stringify(buda));
  fs.writeFileSync(file, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

function byLabel(graph) {
  const map = new Map();
  for (const n of graph.nodes) if (!map.has(n.label)) map.set(n.label, n.id);
  return (label) => {
    const id = map.get(label);
    if (!id) throw new Error(`no node labelled ${label}`);
    return id;
  };
}

/**
 * Returns the list of fixtures. Each: { name, kind, file, graph, collapsed,
 * trace (node ids to toggle, in order), group, meta }. `kind` is "zip" (a
 * saved session) or "csv" (imported through the CSV dialog, small only).
 */
export async function buildFixtures(outDir, only = null) {
  fs.mkdirSync(outDir, { recursive: true });
  const fixtures = [];
  // `hidden` selects hidden-10 … hidden-5000; `hidden-500` selects exactly that one.
  const want = (name) => only === null || only.some((p) => name === p || name.startsWith(`${p}-`));

  // ---- The app's own small examples, through the real CSV import dialog ----
  for (const [name, file] of [["example-airline", "example-airline.csv"], ["case-l", "case-l-visual-leaves.csv"]]) {
    if (!want(name)) continue;
    const text = fs.readFileSync(path.join(here, "..", "..", file), "utf8");
    const { data, meta } = Papa.parse(text, { header: true, skipEmptyLines: true });
    const hierarchy = meta.fields.filter((f) => f !== "__rowId" && f !== "connected_to");
    const graph = buildGraph(data, hierarchy, "connected_to");
    const containers = [...containersOf(graph)];
    fixtures.push({
      name, kind: "csv", group: "small", file: path.join(here, "..", "..", file), graph, hierarchy, edgeCol: "connected_to",
      collapsed: new Set(),
      // Collapse and re-expand each container, three times over.
      trace: [1, 2, 3].flatMap(() => containers.flatMap((id) => [id, id])),
      meta: { source: `repository root ${file}` },
    });
  }

  // ---- vscode 10k sample, from the collapsed overview ----
  if (want("vscode-10k")) {
    const text = fs.readFileSync(path.join(FIXTURES, "vscode-10k.csv"), "utf8");
    const { data, meta } = Papa.parse(text, { header: true, skipEmptyLines: true });
    const hierarchy = meta.fields.filter((f) => f !== "__rowId" && f !== "connected_to");
    const graph = buildGraph(data, hierarchy, "connected_to");
    const chain = new Set(topChain(graph));
    const collapsed = new Set([...containersOf(graph)].filter((id) => !chain.has(id)));
    // The research trace starts from "everything collapsed" and spends its
    // first steps opening the chain. The fixture already has the chain open,
    // so the benchmark uses the 16 toggles after it (ending near 320 nodes
    // and 590 edges), then the same 16 in reverse to close back down.
    const research = fs.readFileSync(path.join(FIXTURES, "vscode-10k.trace.txt"), "utf8").split("\n").filter(Boolean).map(Number);
    const opens = research.slice(chain.size, chain.size + 16).map((i) => graph.nodes[i].id);
    const cycle = [...opens, ...[...opens].reverse()];
    const file = path.join(outDir, "vscode-10k.buda.zip");
    await writeZip(file, { rows: data, hierarchy, edgeCol: "connected_to", graph, collapsed, open: opens });
    fixtures.push({
      name: "vscode-10k", kind: "zip", group: "real", file, graph, collapsed, trace: cycle, cycles: 3,
      meta: { source: "bench/fixtures/vscode-10k.csv, derived from microsoft/vscode (MIT)", chain: [...chain].length },
    });
  }

  // ---- Same visible graph, growing hidden graph ----
  for (const m of [10, 50, 150, 500, 1500, 5000]) {
    const name = `hidden-${m}`;
    if (!want(name)) continue;
    const spec = hiddenGrowth(m);
    const graph = buildGraph(spec.rows, spec.hierarchy, spec.edgeCol);
    const id = byLabel(graph);
    const collapsed = new Set(spec.collapsedLabels.map(id));
    const file = path.join(outDir, `${name}.buda.zip`);
    await writeZip(file, { ...spec, graph, collapsed, open: spec.traceLabels.map(id) });
    fixtures.push({ name, kind: "zip", group: "hidden", file, graph, collapsed, trace: spec.traceLabels.map(id), meta: { m } });
  }

  // ---- Same canonical graph, growing visible graph ----
  if (only === null || only.some((p) => p.startsWith("visible"))) {
    const spec = visibleGrowth();
    const graph = buildGraph(spec.rows, spec.hierarchy, spec.edgeCol);
    const id = byLabel(graph);
    for (let j = 1; j <= VISIBLE_STAGES.length; j++) {
      const name = `visible-${j}`;
      if (!want(name)) continue;
      const collapsed = new Set(spec.collapsedLabelsFor(j).map(id));
      const file = path.join(outDir, `${name}.buda.zip`);
      // The same positions in every state: all five stages and the ten
      // traced units have room, whatever is collapsed in this state.
      const open = [...VISIBLE_STAGES.map((_, s) => id(`stage${s + 1}`)), ...spec.traceLabels.map(id)];
      await writeZip(file, { ...spec, graph, collapsed, open });
      fixtures.push({ name, kind: "zip", group: "visible", file, graph, collapsed, trace: spec.traceLabels.map(id), meta: { stage: j } });
    }
  }

  // ---- Same large visible graph, changes of different sizes ----
  if (want("delta")) {
    const spec = visibleGrowth();
    const graph = buildGraph(spec.rows, spec.hierarchy, spec.edgeCol);
    const id = byLabel(graph);
    const collapsed = new Set(spec.collapsedLabelsFor(VISIBLE_STAGES.length).map(id));
    const file = path.join(outDir, "delta.buda.zip");
    const open = [...VISIBLE_STAGES.map((_, s) => id(`stage${s + 1}`)), ...spec.traceLabels.map(id)];
    await writeZip(file, { ...spec, graph, collapsed, open });
    // Collapse one whole stage, then expand it again.
    const trace = VISIBLE_STAGES.flatMap((_, s) => [id(`stage${s + 1}`), id(`stage${s + 1}`)]);
    const sizes = Object.fromEntries(VISIBLE_STAGES.map((st, s) => [id(`stage${s + 1}`), { units: st.units, edges: st.pairs }]));
    fixtures.push({ name: "delta", kind: "zip", group: "delta", file, graph, collapsed, trace, cycles: 3, meta: { sizes } });
  }
  return fixtures;
}

/** example-airline.csv as a saved session with the packed layout, nothing
 *  collapsed. Used by features.mjs: in the app's default import layout (one
 *  column) the boxes of different containers overlap, so any drag ends on
 *  top of another box and becomes a reparent. */
export async function exampleSession(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const text = fs.readFileSync(path.join(here, "..", "..", "example-airline.csv"), "utf8");
  const { data, meta } = Papa.parse(text, { header: true, skipEmptyLines: true });
  const hierarchy = meta.fields.filter((f) => f !== "__rowId" && f !== "connected_to");
  const graph = buildGraph(data, hierarchy, "connected_to");
  const file = path.join(outDir, "example-airline.buda.zip");
  await writeZip(file, { rows: data, hierarchy, edgeCol: "connected_to", graph, collapsed: new Set() });
  return file;
}
