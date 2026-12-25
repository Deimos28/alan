// Playwright + Chromium benchmark of the production app.
//
//   node bench/run.mjs --dist <built app dir> --label <A|B|C|...> [options]
//
//   --only a,b       fixture name prefixes (default: all)
//   --max-nodes N    skip fixtures whose canonical graph has more nodes
//   --cycles N       override how many times a fixture's trace is repeated
//   --steps N        use only the first N steps of each trace
//   --out file.json  where to write results (default bench/results/<label>.json)
//   --shots dir      also save a screenshot of the 10k sample
//   --merge          keep the fixtures already in the output file that this
//                    run does not repeat (to add or redo some fixtures)
//   --verbose        log the load and every step as it happens
//   --gpu            do not pass --disable-gpu
//
// One "interaction" is a real mouse click on a tree chevron. The mouse is
// moved onto the chevron first and the page is left to settle, so the hover
// render is not part of the measurement. See README.md for what each field
// means.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import process from "node:process";
import console from "node:console";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { buildFixtures } from "./lib/fixtures.mjs";
import { hashSnapshot, normalise, saveSnapshots } from "./lib/snapshots.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = path.dirname(fileURLToPath(import.meta.url));

const args = process.argv.slice(2);
const opt = (name, fallback = null) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const flag = (name) => args.includes(`--${name}`);
const dist = path.resolve(opt("dist", "dist"));
const label = opt("label", "run");
const only = opt("only")?.split(",") ?? null;
const maxNodes = Number(opt("max-nodes", Infinity));
const cyclesOverride = opt("cycles") ? Number(opt("cycles")) : null;
const stepLimit = opt("steps") ? Number(opt("steps")) : Infinity;
const outFile = path.resolve(opt("out", path.join(here, "results", `${label}.json`)));
const shots = opt("shots");
const VIEWPORT = { width: 1440, height: 900 };

// ---- static server for the built app ---------------------------------------
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff" };
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = path.join(dist, rel === "/" ? "index.html" : rel);
  if (!file.startsWith(dist) || !fs.existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}/`;

// ---- statistics ---------------------------------------------------------------
const rank = (v, p) => [...v].sort((a, b) => a - b)[Math.max(1, Math.ceil((v.length * p) / 100)) - 1];
const round = (x) => (x === undefined || x === null ? x : Math.round(x * 100) / 100);
const stats = (v) => (v.length === 0 ? null : { n: v.length, p50: round(rank(v, 50)), p95: round(rank(v, 95)), max: round(Math.max(...v)) });

// ---- tree rows: the chevron of node `id` is the i-th rendered row --------------
function treeRowIndex(graph, collapsed, id) {
  const kids = new Map();
  const ids = new Set(graph.nodes.map((n) => n.id));
  const roots = [];
  for (const n of graph.nodes) {
    if (n.parent === null || !ids.has(n.parent)) roots.push(n.id);
    else (kids.get(n.parent) ?? kids.set(n.parent, []).get(n.parent)).push(n.id);
  }
  let index = 0, found = -1;
  const walk = (nodeId) => {
    if (found >= 0) return;
    if (nodeId === id) { found = index; return; }
    index++;
    if (!collapsed.has(nodeId)) for (const c of kids.get(nodeId) ?? []) walk(c);
  };
  for (const r of roots) walk(r);
  if (found < 0) throw new Error(`node ${id} has no tree row in this state`);
  return found;
}

// ---- derive the timings of one interaction from the probe's raw window -------
function derive(w) {
  const ups = w.inputs.filter((e) => e.type === "mouseup");
  const input = ups.length ? ups[ups.length - 1].timeStamp : w.start;
  // The first Cytoscape render event at or after the last Cytoscape mutation.
  const render = w.lastCyMutation ? w.renders.find((t) => t >= w.lastCyMutation) : undefined;
  const lastWork = Math.max(render ?? w.lastCyMutation ?? 0, w.lastDomMutation ?? 0, input);
  const frame = w.raf.find((t) => t > lastWork);
  const lastRender = w.renders.length ? w.renders[w.renders.length - 1] : undefined;
  const stableFrame = w.raf.find((t) => t > Math.max(lastWork, lastRender ?? 0));
  const phase = (name) => w.phases[name]?.ms ?? null;
  const renderGraph = phase("renderGraph");
  const derive = phase("buildVisibleGraph");
  const visibility = phase("computeVisibility");
  return {
    correct: frame === undefined ? null : frame - input,
    stable: stableFrame === undefined ? null : stableFrame - input,
    cyRenderEvent: render === undefined ? null : render - input,
    cyCalls: w.cyCalls,
    cyWrites: w.cyWrites,
    cyMs: w.cyMs,
    frameWorkMs: w.frameWorkMs,
    drawMs: w.drawMs,
    cyByMethod: w.cyByMethod,
    domMutations: w.domMutations,
    longTaskMs: w.longTasks.reduce((s, t) => s + t.ms, 0),
    // Instrumented build only (null otherwise):
    renderCalls: w.phases.renderGraph?.calls ?? null,
    pipelineCalls: w.phases.runStylePipeline?.calls ?? null,
    stylePipeline: phase("runStylePipeline"),
    visibility,
    renderGraph,
    // renderGraph minus visibility / visible-graph derivation minus time inside Cytoscape calls.
    reconcile: renderGraph === null ? null : renderGraph - (derive ?? visibility ?? 0) - w.cyMsInRender,
    cyMsInRender: renderGraph === null ? null : w.cyMsInRender,
    deriveVisible: derive,
    reactApp: w.react.app?.ms ?? null,
    reactAppCommits: w.react.app?.commits ?? null,
    reactTree: w.react.tree?.ms ?? null,
    reactTable: w.react.table?.ms ?? null,
    reactTreeCommits: w.react.tree?.commits ?? null,
  };
}

function summarise(samples) {
  const keys = ["correct", "stable", "cyRenderEvent", "cyCalls", "cyWrites", "cyMs", "frameWorkMs", "drawMs", "browserScriptMs", "browserStyleMs", "browserLayoutMs", "browserTaskMs", "domMutations", "longTaskMs",
    "stylePipeline", "visibility", "renderGraph", "reconcile", "cyMsInRender", "deriveVisible", "reactApp", "reactAppCommits", "reactTree", "reactTable", "renderCalls", "pipelineCalls"];
  const out = {};
  for (const k of keys) {
    const v = samples.map((s) => s[k]).filter((x) => x !== null && x !== undefined);
    if (v.length) out[k] = stats(v);
  }
  return out;
}

// ---- one fixture ------------------------------------------------------------------
async function runFixture(browser, fx) {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const page = await context.newPage();
  // The original renderer can block the page for a long time on one hover.
  page.setDefaultTimeout(900000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript({ path: path.join(here, "lib", "probe.js") });
  // Chromium's own accounting of the renderer's main thread, read before
  // and after each interaction: script, style recalculation and layout.
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  const browserMetrics = async () => {
    const { metrics } = await cdp.send("Performance.getMetrics");
    const get = (name) => (metrics.find((m) => m.name === name)?.value ?? 0) * 1000;
    return { script: get("ScriptDuration"), style: get("RecalcStyleDuration"), layout: get("LayoutDuration"), task: get("TaskDuration") };
  };
  await page.goto(origin);
  await page.waitForFunction(() => globalThis.__bench?.cy, null, { timeout: 60000 });

  // Load: a saved session through the file input, or a CSV through the dialog.
  await page.evaluate(() => globalThis.__bench.open());
  const tLoad = Date.now();
  await page.setInputFiles('input[type="file"]', fx.file);
  if (fx.kind === "csv") {
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    for (const col of fx.hierarchy) await dialog.getByRole("button", { name: `Add ${col} to hierarchy`, exact: true }).click();
    await dialog.locator("select").first().selectOption(fx.edgeCol);
    await dialog.getByRole("button", { name: "Import", exact: true }).click();
  }
  await page.waitForFunction((n) => globalThis.__bench.cy.nodes().length >= n, fx.kind === "csv" ? 1 : 1, { timeout: 900000 });
  const settled = await page.evaluate(() => globalThis.__bench.settle(20, 900000));
  const loadWindow = await page.evaluate(() => globalThis.__bench.close());
  const load = { wallMs: Date.now() - tLoad, settled, cyCalls: loadWindow.cyCalls, cyWrites: loadWindow.cyWrites, cyMs: round(loadWindow.cyMs), phases: loadWindow.phases };
  if (flag("verbose")) console.log(`\n  loaded in ${load.wallMs} ms: ${JSON.stringify(load.phases)}`);

  // Bring the visible cut on screen once, as a user would by zooming out.
  await page.evaluate(() => {
    const cy = globalThis.__bench.cy;
    cy.fit(cy.elements(":visible"), 60);
  });
  await page.evaluate(() => globalThis.__bench.settle());
  const initial = await page.evaluate(() => globalThis.__bench.counts());

  const collapsed = new Set(fx.collapsed);
  const containers = new Set(fx.graph.nodes.map((n) => n.parent).filter((p) => p !== null));
  const rows = page.locator(".side-panel-node");
  const samples = [];
  const snapshots = [];
  // A truncated trace does not return to its starting state, so it cannot repeat.
  const cycles = stepLimit < fx.trace.length ? 1 : cyclesOverride ?? fx.cycles ?? 1;
  let aborted = null;
  try {
  for (let c = 0; c < cycles; c++) {
    for (const id of fx.trace.slice(0, stepLimit)) {
      const chevron = rows.nth(treeRowIndex(fx.graph, collapsed, id)).locator(".side-panel-node__chevron");
      await chevron.scrollIntoViewIfNeeded();
      const box = await chevron.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.evaluate(() => globalThis.__bench.settle());
      await page.evaluate(() => globalThis.__bench.open());
      const m0 = await browserMetrics();
      await page.mouse.down();
      await page.mouse.up();
      const ok = await page.evaluate(() => globalThis.__bench.settle());
      const m1 = await browserMetrics();
      const w = await page.evaluate(() => globalThis.__bench.close());
      const browser = {
        browserScriptMs: m1.script - m0.script, browserStyleMs: m1.style - m0.style,
        browserLayoutMs: m1.layout - m0.layout, browserTaskMs: m1.task - m0.task,
      };
      if (!collapsed.delete(id)) collapsed.add(id);
      const counts = await page.evaluate(() => globalThis.__bench.counts());
      samples.push({ step: samples.length, node: id, settled: ok, ...counts, ...derive(w), ...browser });
      if (flag("verbose")) {
        const x = samples.at(-1);
        console.log(`  step ${x.step}: correct ${round(x.correct)} ms, ${x.visibleNodes}/${x.visibleEdges} visible, ${x.elements} resident, cy writes ${x.cyWrites}, pipeline ${round(x.stylePipeline)} ms, renderGraph ${round(x.renderGraph)} ms, react ${round(x.reactApp)} ms (table ${round(x.reactTable)}, tree ${round(x.reactTree)}), frame ${round(x.frameWorkMs)} ms (draw ${round(x.drawMs)}); browser: script ${round(x.browserScriptMs)}, style ${round(x.browserStyleMs)}, layout ${round(x.browserLayoutMs)}, task ${round(x.browserTaskMs)} ms`);
      }
      if (c === 0) snapshots.push(normalise(await page.evaluate(() => globalThis.__bench.snapshot()), containers));
    }
  }
  } catch (e) {
    // Keep what was measured before the failure.
    aborted = String(e.message ?? e).split("\n")[0];
    if (samples.length === 0) throw e;
  }

  if (shots && fx.name === "vscode-10k") {
    // Picture of the canvas with the first eight containers of the trace
    // open (205 nodes, 388 edges). After a full cycle they are closed
    // again and are reopened here; with --steps 8 they are still open.
    for (const id of fx.trace.slice(0, 8)) {
      if (!collapsed.has(id)) continue;
      await rows.nth(treeRowIndex(fx.graph, collapsed, id)).locator(".side-panel-node__chevron").click();
      collapsed.delete(id);
      await page.evaluate(() => globalThis.__bench.settle());
    }
    await page.mouse.move(VIEWPORT.width - 5, VIEWPORT.height / 2);
    await page.evaluate(() => {
      const cy = globalThis.__bench.cy;
      cy.fit(cy.elements(":visible"), 60);
    });
    await page.evaluate(() => globalThis.__bench.settle(20));
    fs.mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: path.join(shots, `vscode-10k-${label}.png`) });
  }

  await context.close();
  saveSnapshots(path.join(here, "out"), label, fx.name, snapshots);
  return {
    name: fx.name, group: fx.group, meta: fx.meta,
    canonical: { nodes: fx.graph.nodes.length, edges: fx.graph.edges.length },
    load, initial, errors, aborted,
    summary: summarise(samples),
    // Per-method Cytoscape breakdown of the sample with the median write count.
    cyByMethod: [...samples].sort((a, b) => a.cyWrites - b.cyWrites)[Math.floor(samples.length / 2)]?.cyByMethod ?? {},
    samples: samples.map((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== "cyByMethod").map(([k, v]) => [k, typeof v === "number" ? round(v) : v]))),
    // One hash per step of the first cycle; the snapshots themselves are in bench/out/snapshots/.
    snapshotHashes: snapshots.map((snap) => hashSnapshot(snap, containers)),
  };
}

// ---- main ------------------------------------------------------------------------------
const fixtures = (await buildFixtures(path.join(here, "out"), only)).filter((f) => f.graph.nodes.length <= maxNodes);
const browser = await chromium.launch({ args: flag("gpu") ? [] : ["--disable-gpu"] });
const probePage = await browser.newPage();
const environment = await probePage.evaluate(() => {
  const gl = document.createElement("canvas").getContext("webgl");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  return {
    userAgent: navigator.userAgent,
    hardwareConcurrency: navigator.hardwareConcurrency,
    webglRenderer: gl && info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "no WebGL context",
  };
});
await probePage.close();
const result = {
  label, dist, date: new Date().toISOString(),
  environment: {
    ...environment, browser: `Chromium ${browser.version()} (Playwright, headless)`, viewport: VIEWPORT, deviceScaleFactor: 1,
    gpuFlag: flag("gpu") ? "default" : "--disable-gpu",
    // Cytoscape's default renderer draws on a 2D canvas. With --disable-gpu
    // and a software WebGL renderer the canvas is rasterised on the CPU.
    hardwareAccelerated: !flag("gpu") ? false : !/swiftshader|llvmpipe|software/i.test(environment.webglRenderer),
    node: process.version,
  },
  fixtures: [],
};
// --merge: carry over what an earlier run of this label measured.
const kept = flag("merge") && fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, "utf8")).fixtures : [];
const save = () => {
  const names = new Set(result.fixtures.map((f) => f.name));
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify({ ...result, fixtures: [...kept.filter((f) => !names.has(f.name)), ...result.fixtures] }));
};
for (const fx of fixtures) {
  const t = Date.now();
  process.stdout.write(`${label} ${fx.name} (${fx.graph.nodes.length} nodes, ${fx.graph.edges.length} edges) ... `);
  try {
    const r = await runFixture(browser, fx);
    result.fixtures.push(r);
    const s = r.summary;
    console.log(`${Math.round((Date.now() - t) / 1000)} s; correct p50 ${s.correct?.p50} p95 ${s.correct?.p95} max ${s.correct?.max} ms (n=${s.correct?.n}); cy writes p50 ${s.cyWrites?.p50}; elements ${r.initial.elements}, visible ${r.initial.visibleNodes}/${r.initial.visibleEdges}`);
  } catch (e) {
    console.log(`FAILED: ${e.message}`);
    result.fixtures.push({ name: fx.name, group: fx.group, failed: e.message });
  }
  save();
}
await browser.close();
server.close();
