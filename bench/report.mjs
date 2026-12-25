// Turn bench/results/<label>.json files into Markdown tables.
//
//   node bench/report.mjs <label> [<label> ...]
//
// Prints, for the labels given (in that order):
//   1. input → correct frame and Cytoscape mutation counts, per fixture;
//   2. the phase breakdown, for labels produced by the instrumented build;
//   3. whether the renderers put the same thing on the canvas at every
//      step of every trace (first cycle), for fixtures all labels ran.
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import console from "node:console";
import { fileURLToPath } from "node:url";
import { loadSnapshots } from "./lib/snapshots.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const labels = process.argv.slice(2);
const runs = labels.map((label) => JSON.parse(fs.readFileSync(path.join(here, "results", `${label}.json`), "utf8")));
const fixtureNames = [...new Set(runs.flatMap((r) => r.fixtures.map((f) => f.name)))];
const get = (run, name) => run.fixtures.find((f) => f.name === name && !f.failed);
const fmt = (x) => (x === undefined || x === null ? "–" : x >= 100 ? Math.round(x).toLocaleString("en-US") : x >= 10 ? x.toFixed(1) : x.toFixed(2));
const triple = (s) => (s ? `${fmt(s.p50)} / ${fmt(s.p95)} / ${fmt(s.max)}` : "–");
const table = (head, rows) => {
  console.log(`| ${head.join(" | ")} |`);
  console.log(`|${head.map((_, i) => (i < 2 ? "---" : "---:")).join("|")}|`);
  for (const r of rows) console.log(`| ${r.join(" | ")} |`);
  console.log("");
};

for (const run of runs) {
  const e = run.environment;
  console.log(`- **${run.label}**: ${e.browser}, ${e.viewport.width}×${e.viewport.height} at DPR ${e.deviceScaleFactor}, ${e.gpuFlag}, WebGL "${e.webglRenderer}", hardware accelerated: ${e.hardwareAccelerated ? "yes" : "no"}; ${run.date}`);
}
console.log("");

console.log("### Input to correct frame, and Cytoscape mutations\n");
console.log("Milliseconds are p50 / p95 / max. Writes are elements touched by Cytoscape mutator calls, per interaction.\n");
table(
  ["Fixture", "Run", "Canonical nodes / edges", "Resident elements", "Visible nodes / edges", "n", "Correct frame ms", "Cy calls p50 / p95 / max", "Cy writes p50 / p95 / max", "Time in Cy calls ms", "Frame work ms"],
  fixtureNames.flatMap((name) => runs.map((run) => {
    const f = get(run, name);
    if (!f) return null;
    const s = f.summary;
    const last = f.samples.at(-1);
    return [
      name, run.label, `${f.canonical.nodes.toLocaleString("en-US")} / ${f.canonical.edges.toLocaleString("en-US")}`,
      `${f.initial.elements.toLocaleString("en-US")}`, `${f.initial.visibleNodes} / ${f.initial.visibleEdges}${last && (last.visibleNodes !== f.initial.visibleNodes) ? ` → ${Math.max(...f.samples.map((x) => x.visibleNodes))} / ${Math.max(...f.samples.map((x) => x.visibleEdges))}` : ""}`,
      s.correct?.n ?? 0, triple(s.correct), triple(s.cyCalls), triple(s.cyWrites), triple(s.cyMs), triple(s.frameWorkMs),
    ];
  }).filter(Boolean)),
);

const instrumented = runs.filter((run) => run.fixtures.some((f) => f.summary?.renderGraph));
if (instrumented.length) {
  console.log("### Phases (instrumented build)\n");
  console.log("Milliseconds, p50 / p95 / max per interaction. See README.md for what each column contains.\n");
  table(
    ["Fixture", "Run", "n", "Correct frame", "Style pipeline", "Visibility", "Derive visible graph", "Reconcile", "Cy mutation", "renderGraph total", "React app (render)", "… tree", "… table", "Frame work", "renderGraph calls"],
    fixtureNames.flatMap((name) => instrumented.map((run) => {
      const f = get(run, name);
      if (!f) return null;
      const s = f.summary;
      return [name, run.label, s.correct?.n ?? 0, triple(s.correct), triple(s.stylePipeline), triple(s.visibility), triple(s.deriveVisible), triple(s.reconcile), triple(s.cyMsInRender), triple(s.renderGraph), triple(s.reactApp), triple(s.reactTree), triple(s.reactTable), triple(s.frameWorkMs), s.renderCalls ? `${s.renderCalls.p50} (max ${s.renderCalls.max})` : "–"];
    }).filter(Boolean)),
  );
}

// ---- delta fixture: cost against the size of the change ----------------------
const deltaRuns = runs.filter((run) => get(run, "delta"));
if (deltaRuns.length) {
  console.log("### Cost against the size of the change (`delta`, 1,005 nodes / 5,000 edges visible)\n");
  const rows = [];
  for (const run of deltaRuns) {
    const f = get(run, "delta");
    for (const [node, size] of Object.entries(f.meta.sizes)) {
      const samples = f.samples.filter((x) => x.node === node);
      if (samples.length === 0) continue;
      const med = (k) => {
        const v = samples.map((x) => x[k]).filter((x) => x !== null && x !== undefined).sort((a, b) => a - b);
        return v.length ? v[Math.floor((v.length - 1) / 2)] : null;
      };
      const max = (k) => Math.max(...samples.map((x) => x[k] ?? 0));
      rows.push([`${size.units} units, ${size.edges} edges`, run.label, samples.length, `${fmt(med("correct"))} / ${fmt(max("correct"))}`, fmt(med("cyCalls")), fmt(med("cyWrites")), fmt(med("cyMs")), fmt(med("reconcile")), fmt(med("frameWorkMs"))]);
    }
  }
  rows.sort((a, b) => parseInt(a[0], 10) - parseInt(b[0], 10) || (a[0] < b[0] ? -1 : 1));
  table(["Stage toggled", "Run", "n", "Correct frame ms p50 / max", "Cy calls p50", "Cy writes p50", "Time in Cy calls ms p50", "Reconcile ms p50", "Frame work ms p50"], rows);
}

// ---- do the renderers draw the same thing? ---------------------------------------
if (runs.length > 1) {
  console.log("### Same canvas?\n");
  console.log(`Visible elements after every step of the first cycle, compared with **${runs[0].label}**: ids, endpoints, visible parent, compound or not, label, colours, sizes, dashed state, selection, and positions of nodes that are not containers. Where a collapsed container is drawn is excluded: the original renderer leaves it wherever Cytoscape last drew the compound (state that lives only in Cytoscape), the new one derives it from the canonical graph.\n`);
  const rows = [];
  for (const name of fixtureNames) {
    const base = get(runs[0], name);
    if (!base) continue;
    for (const run of runs.slice(1)) {
      const other = get(run, name);
      if (!other) continue;
      const n = Math.min(base.snapshotHashes.length, other.snapshotHashes.length);
      const differing = [];
      for (let i = 0; i < n; i++) if (base.snapshotHashes[i] !== other.snapshotHashes[i]) differing.push(i);
      let example = differing.length ? `step ${differing[0]}` : "identical";
      if (differing.length) {
        const A = loadSnapshots(path.join(here, "out"), runs[0].label, name), B = loadSnapshots(path.join(here, "out"), run.label, name);
        if (A && B) {
          const i = differing[0];
          const byId = new Map(B[i].map((el) => [el.id, el]));
          const first = A[i].find((el) => JSON.stringify(el) !== JSON.stringify(byId.get(el.id))) ?? B[i].find((el) => !A[i].some((x) => x.id === el.id));
          example = `step ${i}: ${JSON.stringify(first)} vs ${JSON.stringify(byId.get(first?.id))}`.slice(0, 320);
        }
      }
      rows.push([name, run.label, n, differing.length, example]);
    }
  }
  table(["Fixture", "Run", "Steps compared", "Steps that differ", "First difference"], rows);
}
