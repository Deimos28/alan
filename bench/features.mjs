// Real-browser check of the features the app actually has, with real mouse
// and keyboard input, against a production build.
//
//   node bench/features.mjs --dist <built app dir> --label <name>
//
// It is a checklist, not a benchmark: each line is PASS or FAIL with what
// was observed. Run it against the original build and against the new one;
// a line that passes on both is a feature that survived, a line that
// differs is either a regression or an intended change (README.md lists
// which). With the instrumented build it also reports how many times each
// gesture ran renderGraph.
//
// Fixture: example-airline.csv from the repository root, imported through
// the CSV dialog (21 nodes: location › system › component).
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import console from "node:console";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { exampleSession } from "./lib/fixtures.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, fallback = null) => (args.indexOf(`--${name}`) >= 0 ? args[args.indexOf(`--${name}`) + 1] : fallback);
const dist = path.resolve(opt("dist", "dist"));
const label = opt("label", "features");
const mod = process.platform === "darwin" ? "Meta" : "Control";

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = path.join(dist, rel === "/" ? "index.html" : rel);
  if (!file.startsWith(dist) || !fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({ args: ["--disable-gpu"] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
const results = [];
const gestures = [];

async function open() {
  const page = await context.newPage();
  page.on("pageerror", (e) => results.push({ name: "page error", ok: false, detail: e.message }));
  await page.addInitScript({ path: path.join(here, "lib", "probe.js") });
  await page.goto(origin);
  await page.waitForFunction(() => globalThis.__bench?.cy);
  return page;
}

const settle = (page) => page.evaluate(() => globalThis.__bench.settle(8));
const snapshot = (page) => page.evaluate(() => globalThis.__bench.snapshot());

/** State of visible nodes, keyed by LABEL (ids are internal). */
const nodes = (page) => page.evaluate(() => {
  const out = {};
  globalThis.__bench.cy.nodes(":visible").forEach((n) => {
    const p = n.position();
    out[n.data("label")] = {
      id: n.id(), x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, selected: n.selected(),
      compound: n.children(":visible").length > 0, color: n.data("color"), classes: n.classes(),
    };
  });
  return out;
});
const edges = (page) => page.evaluate(() => globalThis.__bench.cy.edges(":visible").map((e) => ({
  id: e.id(), lifted: e.hasClass("lifted"), dashed: e.style("line-style") === "dashed", selected: e.selected(),
  ends: [e.source().data("label"), e.target().data("label")].sort(),
})));

/** Page coordinates of a visible node: its centre, or — for a compound —
 *  a point in the padding at its top-left, which no child covers. */
async function pointOf(page, label) {
  return page.evaluate((label) => {
    const cy = globalThis.__bench.cy;
    const n = cy.nodes(":visible").filter((x) => x.data("label") === label)[0];
    const rect = cy.container().getBoundingClientRect();
    if (n.children(":visible").length > 0) {
      const bb = n.renderedBoundingBox({ includeLabels: false });
      return { x: rect.x + bb.x1 + 5, y: rect.y + bb.y1 + 5, zoom: cy.zoom() };
    }
    const p = n.renderedPosition();
    return { x: rect.x + p.x, y: rect.y + p.y, zoom: cy.zoom() };
  }, label);
}

/** Run a gesture inside a probe window and record how much rendering it caused. */
async function gesture(page, name, fn) {
  await settle(page);
  await page.evaluate(() => globalThis.__bench.open());
  await fn();
  await settle(page);
  const w = await page.evaluate(() => globalThis.__bench.close());
  gestures.push({
    name, renderGraphCalls: w.phases.renderGraph?.calls ?? null, pipelineCalls: w.phases.runStylePipeline?.calls ?? null,
    reactCommits: w.react.app?.commits ?? null, cyCalls: w.cyCalls, cyWrites: w.cyWrites,
  });
}

async function check(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail: detail ?? "" });
  } catch (e) {
    results.push({ name, ok: false, detail: String(e.message ?? e).split("\n")[0].slice(0, 300) });
  }
}
const assert = (cond, message) => { if (!cond) throw new Error(message); };
const near = (a, b, tol = 1.5) => Math.abs(a - b) <= tol;

async function importExample(page) {
  await page.setInputFiles('input[type="file"]', path.join(here, "..", "example-airline.csv"));
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  for (const col of ["location", "system", "component"]) await dialog.getByRole("button", { name: `Add ${col} to hierarchy`, exact: true }).click();
  await dialog.locator("select").first().selectOption("connected_to");
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await page.waitForFunction(() => globalThis.__bench.cy.nodes().length > 0);
  await settle(page);
  // What the user sees right after the import, before this script frames
  // anything itself.
  const asImported = await framing(page);
  await page.evaluate(() => {
    const cy = globalThis.__bench.cy;
    cy.fit(cy.elements(":visible"), 80);
  });
  await settle(page);
  return asImported;
}

/** Where the visible elements are on screen, and how large a plain box is. */
const framing = (page) => page.evaluate(() => {
  const cy = globalThis.__bench.cy;
  const box = cy.elements(":visible").renderedBoundingBox();
  const plain = cy.nodes(":visible").filter((n) => n.children(":visible").length === 0);
  const widths = plain.map((n) => n.renderedBoundingBox({ includeLabels: false }).w);
  return {
    canvas: { w: cy.width(), h: cy.height() },
    box: { x1: box.x1, y1: box.y1, x2: box.x2, y2: box.y2 },
    zoom: cy.zoom(),
    smallestBox: widths.length ? Math.min(...widths) : 0,
    grabbable: cy.nodes(":visible").filter((n) => n.grabbable()).length,
    nodes: cy.nodes(":visible").length,
  };
});
/** Throws unless everything visible is inside the canvas. */
function assertOnScreen(f, what) {
  const inside = f.box.x1 >= -1 && f.box.y1 >= -1 && f.box.x2 <= f.canvas.w + 1 && f.box.y2 <= f.canvas.h + 1;
  assert(inside, `${what}: elements span ${Math.round(f.box.x1)},${Math.round(f.box.y1)} to ${Math.round(f.box.x2)},${Math.round(f.box.y2)} on a ${f.canvas.w}×${f.canvas.h} canvas (zoom ${f.zoom.toFixed(4)})`);
}

const treeRow = (page, text) => page.locator(".side-panel-node").filter({ hasText: text }).first();
const canvasCorner = async (page) => {
  const box = await page.getByTestId("graph-canvas").boundingBox();
  return { x: box.x + 6, y: box.y + 6 };
};
/** Drag with the mouse and return how far the grabbed box travelled in
 *  model coordinates, read from the canvas just before the button is
 *  released. (Cytoscape starts a drag after a small threshold, so this is a
 *  little less than the mouse distance.) */
async function drag(page, label, from, dx, dy) {
  const where = () => page.evaluate((label) => {
    const n = globalThis.__bench.cy.nodes(":visible").filter((x) => x.data("label") === label)[0];
    const p = n.position();
    return { x: p.x, y: p.y };
  }, label);
  const p0 = await where();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + (dx * i) / 10, from.y + (dy * i) / 10);
  const p1 = await where();
  await page.mouse.up();
  return { x: p1.x - p0.x, y: p1.y - p0.y };
}

// ===========================================================================
// 1. The CSV import path, on its own page.
const importPage = await open();
const exampleAsImported = await importExample(importPage);
await check("import: the example CSV opens fully expanded", async () => {
  const c = await importPage.evaluate(() => globalThis.__bench.counts());
  assert(c.visibleNodes === 21 && c.elements === 26, `visible nodes: ${c.visibleNodes}, elements: ${c.elements}`);
  const e = await edges(importPage);
  assert(e.length === 5 && e.every((x) => !x.dashed), `edges: ${JSON.stringify(e.map((x) => x.dashed))}`);
  return "21 nodes, 5 solid edges";
});
await check("import: the new graph is on screen, at a legible size, without the user framing it", async () => {
  // Before this, an import left the viewport where it was and put the
  // nodes on a diagonal staircase 80 px apart.
  assertOnScreen(exampleAsImported, "right after the import");
  assert(exampleAsImported.smallestBox >= 60, `boxes are ${exampleAsImported.smallestBox.toFixed(1)} px wide on screen`);
  return `21 nodes framed at zoom ${exampleAsImported.zoom.toFixed(2)}; boxes ${Math.round(exampleAsImported.smallestBox)} px wide`;
});
await check("layout: the result is framed, also when the old arrangement was far away", async () => {
  // Cytoscape's own animated fit is computed before the nodes move, and
  // measures a compound that contains another compound around the inner
  // one's old box. Put one node 300,000 px away to make the old
  // arrangement huge, lay out, and look at where the viewport ends up.
  const c = await canvasCorner(importPage);
  await importPage.mouse.click(c.x, c.y);
  await settle(importPage);
  await importPage.evaluate(() => {
    const cy = globalThis.__bench.cy;
    cy.fit(cy.elements(":visible"), 80);
  });
  const p = await pointOf(importPage, "Galley Heater");
  await importPage.mouse.move(p.x, p.y);
  await importPage.mouse.down();
  await importPage.mouse.move(p.x + 40, p.y + 40, { steps: 4 });
  await importPage.evaluate(() => {
    const cy = globalThis.__bench.cy;
    cy.zoom({ level: 0.001, renderedPosition: { x: 0, y: 0 } }); // the drop lands far away in model space
  });
  await importPage.mouse.move(p.x + 300, p.y + 300, { steps: 4 });
  await importPage.mouse.up();
  await settle(importPage);
  const spread = await importPage.evaluate(() => globalThis.__bench.cy.elements(":visible").boundingBox());
  assert(spread.w > 50000 || spread.h > 50000, `set-up: the graph is only ${Math.round(spread.w)}×${Math.round(spread.h)} px`);
  // Nothing is selected (a drag does not select), so the layout takes the
  // whole canvas. No click here: at this zoom the whole graph is under
  // the cursor wherever it is.
  const selected = await importPage.evaluate(() => globalThis.__bench.cy.$(":selected").length);
  assert(selected === 0, `set-up: ${selected} element(s) selected`);
  await importPage.getByRole("button", { name: /Layout/ }).click();
  await importPage.getByRole("menuitem", { name: "Grid" }).click();
  await importPage.waitForTimeout(2000); // layout animation, then the framing animation
  await settle(importPage);
  const f = await framing(importPage);
  assertOnScreen(f, "after Layout ▸ Grid");
  // Framed means filling the canvas up to the 200 px margin on one axis,
  // not merely somewhere inside it. The old fit left it at under half
  // that size here, and at 0.03% on a 10,000-row import.
  const slack = Math.min(f.canvas.w - 400 - (f.box.x2 - f.box.x1), f.canvas.h - 400 - (f.box.y2 - f.box.y1));
  assert(Math.abs(slack) < 5, `the result is ${Math.round(f.box.x2 - f.box.x1)}×${Math.round(f.box.y2 - f.box.y1)} px on a ${f.canvas.w}×${f.canvas.h} canvas with 200 px margins (zoom ${f.zoom.toFixed(3)})`);
  return `framed at zoom ${f.zoom.toFixed(2)}; boxes ${Math.round(f.smallestBox)} px wide`;
});
await importPage.close();

// 2. Everything else, on the same example opened as a saved session with a
//    packed layout (no overlapping boxes, so a drag is a move, not a drop).
const page = await open();
await page.setInputFiles('input[type="file"]', await exampleSession(path.join(here, "out")));
await page.waitForFunction(() => globalThis.__bench.cy.nodes().length > 0);
await settle(page);
await page.evaluate(() => {
  const cy = globalThis.__bench.cy;
  cy.fit(cy.elements(":visible"), 80);
});
await settle(page);
// example-airline.csv: 5 locations › systems › 9 components. System labels
// repeat under different locations, so the checks use a location and
// components, whose labels are unique.
const system = "Aft Door Frame";                 // a container two levels deep
const systemLeaves = ["Door Seal", "Door Locking Mechanism"];
const leafA = "Door Seal";                       // has an edge to another location
const leafB = "Galley Heater";
const leaves = ["Coffee Machine Water Tank", "Galley Heater", "Overhead Lighting", "Air Conditioning Unit", "Pressure Valve Housing",
  "Door Seal", "Door Locking Mechanism", "Pressurisation Controller", "Cabin Pressure Sensor"];
const counts = (page) => page.evaluate(() => globalThis.__bench.counts());

await check("select: click a node on the canvas", async () => {
  const p = await pointOf(page, leafA);
  await gesture(page, "canvas click on a node", () => page.mouse.click(p.x, p.y));
  const n = await nodes(page);
  const selected = Object.keys(n).filter((l) => n[l].selected);
  assert(selected.length === 1 && selected[0] === leafA, `selected on canvas: ${selected}`);
  assert((await page.locator(".side-panel-node--selected").count()) === 1, "tree row not highlighted");
  assert((await page.getByText(/Click on node in list to rename/).count()) === 1, "status tip did not change");
  return `${leafA} selected on canvas and in the tree; inspector shown`;
});

await check("select: shift-click adds, click on empty canvas clears", async () => {
  const p = await pointOf(page, leafB);
  await page.keyboard.down("Shift");
  await page.mouse.click(p.x, p.y);
  await page.keyboard.up("Shift");
  await settle(page);
  let n = await nodes(page);
  assert(n[leafA].selected && n[leafB].selected, "two nodes should be selected");
  assert((await page.getByRole("button", { name: "Connect nodes" }).count()) === 1, "Connect nodes button missing");
  const c = await canvasCorner(page);
  await page.mouse.click(c.x, c.y);
  await settle(page);
  n = await nodes(page);
  assert(Object.values(n).every((x) => !x.selected), "selection not cleared");
  return "2 selected, Connect nodes offered, then cleared";
});

await check("hover: a tree row highlights its node on the canvas", async () => {
  const row = treeRow(page, leafB);
  const box = await row.boundingBox();
  await gesture(page, "tree row hover", () => page.mouse.move(box.x + box.width / 2, box.y + box.height / 2));
  const n = await nodes(page);
  assert(n[leafB].classes.includes("tree-hovered"), `classes: ${n[leafB].classes}`);
  const c = await canvasCorner(page);
  await page.mouse.move(c.x, c.y);
  await settle(page);
  assert(!(await nodes(page))[leafB].classes.includes("tree-hovered"), "hover class not cleared");
});

const beforeCollapse = await snapshot(page);
await check("collapse: double-click a container on the canvas", async () => {
  const p = await pointOf(page, system);
  await gesture(page, "canvas double-click on a container", () => page.mouse.dblclick(p.x, p.y));
  const n = await nodes(page);
  for (const l of systemLeaves) assert(!(l in n), `${l} still visible`);
  assert(system in n && !n[system].compound, "collapsed container should be a plain box");
  const lifted = (await edges(page)).filter((e) => e.ends.includes(system));
  assert(lifted.every((e) => e.dashed), "edges to the collapsed container must be dashed");
  // Drawn as a container box — a leaf plus the compound padding — not as a leaf.
  const size = await page.evaluate((label) => {
    const cy = globalThis.__bench.cy;
    const box = (l) => cy.nodes(":visible").filter((x) => x.data("label") === l)[0].boundingBox({ includeLabels: false, includeOverlays: false });
    return { collapsed: box(label.system), leaf: box(label.leaf) };
  }, { system, leaf: leafB });
  // 2 × 20 px of padding, plus the wider border of the box the double-click just selected.
  assert(near(size.collapsed.w - size.leaf.w, 41, 2.5) && near(size.collapsed.h - size.leaf.h, 41, 2.5),
    `collapsed box ${size.collapsed.w.toFixed(0)}×${size.collapsed.h.toFixed(0)}, leaf ${size.leaf.w.toFixed(0)}×${size.leaf.h.toFixed(0)}`);
  return `${systemLeaves.length} children gone, ${lifted.length} dashed edge(s) to ${system}; box ${size.collapsed.w.toFixed(0)}×${size.collapsed.h.toFixed(0)}, leaf ${size.leaf.w.toFixed(0)}×${size.leaf.h.toFixed(0)}`;
});

await check("expand: double-click it again; everything is back exactly where it was", async () => {
  const p = await pointOf(page, system);
  await page.mouse.dblclick(p.x, p.y);
  await settle(page);
  // A double-click also selects; clear so the snapshot is comparable.
  const c = await canvasCorner(page);
  await page.mouse.click(c.x, c.y);
  await settle(page);
  const after = await snapshot(page);
  assert(JSON.stringify(after) === JSON.stringify(beforeCollapse), "canvas differs from before the collapse");
  return "identical snapshot: ids, parents, endpoints, styles, positions";
});

await check("collapse: tree chevron", async () => {
  const chevron = treeRow(page, system).locator(".side-panel-node__chevron");
  await gesture(page, "tree chevron click", () => chevron.click());
  const n = await nodes(page);
  assert(systemLeaves.every((l) => !(l in n)), "children still visible");
  const rows = await page.locator(".side-panel-node").count();
  assert(rows === 21 - 3, `tree rows: ${rows}`); // the system and its two components are folded away
});

await check("search: name search selects matches, including a node inside a collapsed container", async () => {
  const box = page.getByPlaceholder("Search nodes…");
  await box.click();
  await gesture(page, "search keystroke", () => page.keyboard.type(leafA.slice(0, 1)));
  await page.keyboard.type(leafA.slice(1));
  await settle(page);
  // The match is hidden, so nothing is selected on the canvas yet…
  assert((await page.getByRole("button", { name: "Use as rule" }).count()) === 1, "no match reported for a hidden node");
  // …and it shows as selected as soon as its container is expanded.
  await treeRow(page, system).locator(".side-panel-node__chevron").click();
  await settle(page);
  const n = await nodes(page);
  assert(n[leafA]?.selected, `${leafA} should be selected after expanding`);
  return "hidden match kept in the selection and shown on expand";
});

await check("rules: promote the search to a colour rule; matches are recoloured and highlighted on hover", async () => {
  await page.getByRole("button", { name: "Use as rule" }).click();
  await page.getByRole("button", { name: "red", exact: true }).click();
  await page.getByRole("button", { name: /^Apply/ }).click();
  await settle(page);
  let n = await nodes(page);
  assert(n[leafA].color === "#ef4444", `colour of ${leafA}: ${n[leafA].color}`);
  assert(n[leafB].color !== "#ef4444", "an unmatched node was recoloured");
  await page.getByText(/LOWER\(@label\)/).first().hover();
  await settle(page);
  n = await nodes(page);
  assert(n[leafA].classes.includes("rule-hover-match"), `no hover highlight: ${n[leafA].classes}`);
  const c = await canvasCorner(page);
  await page.mouse.move(c.x, c.y);
  await settle(page);
  return "one node recoloured; rule hover halo applied";
});

await check("drag: a leaf moves by the drag distance and stays there; nothing else moves", async () => {
  const before = await nodes(page);
  const p = await pointOf(page, leafB);
  let travel;
  await gesture(page, "drag a leaf", async () => { travel = await drag(page, leafB, p, 0, -16); });
  const after = await nodes(page);
  assert(Math.abs(travel.y) > 3, `the node was not dragged (travel ${travel.y})`);
  const want = { x: before[leafB].x + travel.x, y: before[leafB].y + travel.y };
  assert(near(after[leafB].x, want.x) && near(after[leafB].y, want.y), `ended at ${after[leafB].x},${after[leafB].y}, dropped at ${want.x.toFixed(1)},${want.y.toFixed(1)}`);
  for (const l of leaves) if (l !== leafB) assert(near(after[l].x, before[l].x, 0.2) && near(after[l].y, before[l].y, 0.2), `${l} moved`);
  // Still there after another render.
  await treeRow(page, leafA).hover();
  await settle(page);
  const later = await nodes(page);
  assert(near(later[leafB].y, want.y), "position did not survive the next render");
});

await check("drag: an expanded container moves with its children, by the drag distance", async () => {
  const before = await nodes(page);
  const p = await pointOf(page, system);
  const travel = await drag(page, system, p, 30, 0);
  await settle(page);
  await treeRow(page, leafB).hover(); // force another render
  await settle(page);
  const after = await nodes(page);
  assert(Math.abs(travel.x) > 3, `the container was not dragged (travel ${travel.x})`);
  for (const l of systemLeaves) {
    const want = before[l].x + travel.x;
    assert(near(after[l].x, want) && near(after[l].y, before[l].y + travel.y), `${l} ended at ${after[l].x},${after[l].y}; the box travelled ${travel.x.toFixed(1)},${travel.y.toFixed(1)} so it should be at ${want.toFixed(1)},${(before[l].y + travel.y).toFixed(1)}`);
  }
  assert(near(after[leafB].x, before[leafB].x, 0.2), "an unrelated node moved");
});

await check("drag: a collapsed container carries its hidden children; expanding shows them moved by the same distance", async () => {
  const before = await nodes(page);
  await treeRow(page, system).locator(".side-panel-node__chevron").click();
  await settle(page);
  const p = await pointOf(page, system);
  const travel = await drag(page, system, p, 0, 24);
  await settle(page);
  await treeRow(page, system).locator(".side-panel-node__chevron").click();
  await settle(page);
  const after = await nodes(page);
  assert(Math.abs(travel.y) > 3, `the box was not dragged (travel ${travel.y})`);
  for (const l of systemLeaves) {
    const want = before[l].y + travel.y;
    assert(near(after[l].y, want) && near(after[l].x, before[l].x + travel.x), `${l} ended at ${after[l].x},${after[l].y}; the box travelled ${travel.x.toFixed(1)},${travel.y.toFixed(1)} so it should be at ${(before[l].x + travel.x).toFixed(1)},${want.toFixed(1)}`);
  }
  assert(near(after[leafB].y, before[leafB].y, 0.2), "an unrelated node moved");
});

await check("layout: Grid arranges what is visible; a collapsed container's children follow it as a block", async () => {
  const c = await canvasCorner(page);
  await page.mouse.click(c.x, c.y); // nothing selected → whole canvas
  await settle(page);
  const before = await nodes(page);
  await treeRow(page, system).locator(".side-panel-node__chevron").click();
  await settle(page);
  const boxBefore = (await nodes(page))[system];
  await page.getByRole("button", { name: /Layout/ }).click();
  await page.getByRole("menuitem", { name: "Grid" }).click();
  await page.waitForTimeout(1500); // animated
  await settle(page);
  const laid = await nodes(page);
  const boxAfter = laid[system];
  assert(!near(laid[leafB].x, before[leafB].x, 0.5) || !near(laid[leafB].y, before[leafB].y, 0.5), "the layout did not move anything");
  // Positions were written back: they survive another render.
  await treeRow(page, leafB).hover();
  await settle(page);
  const again = await nodes(page);
  assert(near(again[leafB].x, laid[leafB].x, 0.2) && near(again[leafB].y, laid[leafB].y, 0.2), "layout positions were not persisted");
  await treeRow(page, system).locator(".side-panel-node__chevron").click();
  await settle(page);
  const after = await nodes(page);
  const dx = boxAfter.x - boxBefore.x, dy = boxAfter.y - boxBefore.y;
  for (const l of systemLeaves) {
    assert(near(after[l].x, before[l].x + dx, 2) && near(after[l].y, before[l].y + dy, 2),
      `${l} at ${after[l].x},${after[l].y}; block move would put it at ${(before[l].x + dx).toFixed(1)},${(before[l].y + dy).toFixed(1)}`);
  }
  return `box moved by ${dx.toFixed(0)},${dy.toFixed(0)}; children followed`;
});

await check("box select: shift-drag on empty canvas selects what is inside", async () => {
  const box = await page.getByTestId("graph-canvas").boundingBox();
  await page.keyboard.down("Shift");
  await page.mouse.move(box.x + 4, box.y + 4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 });
  await page.mouse.move(box.x + box.width - 4, box.y + box.height - 4, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await settle(page);
  const n = await nodes(page);
  const count = (await counts(page)).selected;
  assert(count >= 21, `selected elements: ${count}`);
  void n;
  const c = await canvasCorner(page);
  await page.mouse.click(c.x, c.y);
  await settle(page);
  return `${count} elements selected`;
});

// ---- save and load ----------------------------------------------------------
let saved = null;
await check("save: the session downloads as a .zip", async () => {
  await treeRow(page, system).locator(".side-panel-node__chevron").click(); // save with one container collapsed
  await settle(page);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save", exact: true }).click()]);
  saved = path.join(os.tmpdir(), `alan-features-${label}-${Date.now()}.zip`);
  await download.saveAs(saved);
  assert(fs.statSync(saved).size > 200, "empty file");
});

await check("load: the saved session reopens with the same canvas (collapse state, positions, colours)", async () => {
  const want = await snapshot(page);
  const page2 = await open();
  await page2.setInputFiles('input[type="file"]', saved);
  await page2.waitForFunction(() => globalThis.__bench.cy.nodes().length > 0);
  await settle(page2);
  const got = await snapshot(page2);
  await page2.close();
  // Compare by label: ids are stable here, but be explicit about what matters.
  const key = (snap) => JSON.stringify(snap.map((el) => ({ ...el, selected: false })));
  if (key(got) !== key(want)) {
    const byId = new Map(got.map((el) => [el.id, el]));
    const first = want.find((el) => JSON.stringify({ ...el, selected: false }) !== JSON.stringify({ ...byId.get(el.id), selected: false }));
    throw new Error(`canvas differs after reload: ${JSON.stringify(first)} became ${JSON.stringify(byId.get(first?.id))}`);
  }
  return `${got.length} visible elements identical`;
});

// ---- editing: existing features must keep working (smoke only) ---------------
await check("editing smoke: add node, connect, rename, delete, undo", async () => {
  await treeRow(page, system).locator(".side-panel-node__chevron").click(); // expand again
  await settle(page);
  const count = async () => page.evaluate(() => ({ nodes: globalThis.__bench.cy.nodes(":visible").length, edges: globalThis.__bench.cy.edges(":visible").length }));
  const c0 = await count();
  const corner = await canvasCorner(page);
  await page.keyboard.down(mod);
  await page.mouse.click(corner.x + 30, corner.y + 30);
  await page.keyboard.up(mod);
  await settle(page);
  const c1 = await count();
  assert(c1.nodes === c0.nodes + 1, `add node: ${c0.nodes} → ${c1.nodes}`);

  // Connect two leaves that are not connected yet.
  const pa = await pointOf(page, systemLeaves[0]);
  await page.mouse.click(pa.x, pa.y);
  const other = leaves.find((l) => !systemLeaves.includes(l) && l !== leafB);
  const pb = await pointOf(page, other);
  await page.keyboard.down("Shift");
  await page.mouse.click(pb.x, pb.y);
  await page.keyboard.up("Shift");
  await settle(page);
  await page.getByRole("button", { name: "Connect nodes" }).click();
  await settle(page);
  const c2 = await count();
  assert(c2.edges === c1.edges + 1, `connect: ${c1.edges} → ${c2.edges} edges`);

  // Rename through the tree.
  const row = treeRow(page, other);
  await row.click();
  await row.click();
  await page.locator(".side-panel-node__edit-input").fill("Renamed");
  await page.keyboard.press("Enter");
  await settle(page);
  assert("Renamed" in (await nodes(page)), "rename did not reach the canvas");

  // Undo the rename.
  await page.getByTestId("graph-canvas").click({ position: { x: 6, y: 6 } });
  await page.keyboard.press(`${mod}+z`);
  await settle(page);
  assert(other in (await nodes(page)), "undo did not restore the label");

  // Delete a node.
  const pd = await pointOf(page, other);
  await page.mouse.click(pd.x, pd.y);
  await settle(page);
  await page.keyboard.press("Delete");
  await settle(page);
  const c3 = await count();
  assert(c3.nodes === c2.nodes - 1, `delete: ${c2.nodes} → ${c3.nodes} nodes`);
  return "all five behaved";
});

// ===========================================================================
// 3. A large import, through the CSV dialog — the path a user takes, which
//    the timing harness does not (it loads a saved session).
const big = await open();
const bigCsv = path.join(here, "fixtures", "vscode-10k.csv");
const bigNodes = (page) => page.evaluate(() => {
  const cy = globalThis.__bench.cy;
  const out = {};
  cy.nodes(":visible").forEach((n) => {
    const b = n.renderedBoundingBox({ includeLabels: false });
    out[n.data("label")] = { x1: b.x1, y1: b.y1, w: b.w, h: b.h, compound: n.children(":visible").length > 0 };
  });
  return out;
});
let overview = null;
await check("large import: the overview is on screen at a legible size", async () => {
  await big.setInputFiles('input[type="file"]', bigCsv);
  const dialog = big.getByRole("dialog");
  await dialog.waitFor();
  const header = fs.readFileSync(bigCsv, "utf8").split("\n")[0].trim().split(",");
  for (const col of header.filter((c) => c !== "__rowId" && c !== "connected_to")) {
    await dialog.getByRole("button", { name: `Add ${col} to hierarchy`, exact: true }).click();
  }
  await dialog.locator("select").first().selectOption("connected_to");
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await big.waitForFunction(() => globalThis.__bench.cy.nodes().length > 0, null, { timeout: 180000 });
  await settle(big);
  const f = await framing(big);
  overview = await bigNodes(big);
  assert(f.nodes === 10, `visible nodes: ${f.nodes}`);
  assertOnScreen(f, "right after the import");
  // Was: three boxes hundreds of thousands of pixels apart, none in view.
  assert(f.smallestBox >= 90, `overview boxes are ${f.smallestBox.toFixed(2)} px wide on screen (zoom ${f.zoom})`);
  return `10 nodes framed at zoom ${f.zoom.toFixed(2)}; boxes ${Math.round(f.smallestBox)} px wide`;
});

await check("large import: nodes cannot be dragged and the Layout menu is disabled", async () => {
  const f = await framing(big);
  assert(f.grabbable === 0, `${f.grabbable} nodes are grabbable`);
  const p = await pointOf(big, "widget");
  await big.mouse.move(p.x, p.y);
  await big.mouse.down();
  await big.mouse.move(p.x + 80, p.y + 60, { steps: 6 });
  await big.mouse.up();
  await settle(big);
  const after = await bigNodes(big);
  assert(near(after.widget.x1, overview.widget.x1, 0.5) && near(after.widget.y1, overview.widget.y1, 0.5), "a drag moved the box");
  const layout = big.getByRole("button", { name: /Layout/ });
  assert(await layout.isDisabled(), "the Layout button is enabled");
  return "drag ignored; Layout disabled";
});

await check("large import: opening a box shows its children in a grid and keeps the box in place", async () => {
  const box = "agentSessions";
  const before = (await bigNodes(big))[box];
  const p = await pointOf(big, box);
  await big.mouse.dblclick(p.x, p.y);
  await settle(big);
  const after = await bigNodes(big);
  assert(after[box].compound, "the box did not open");
  assert(near(after[box].x1, before.x1, 1.5) && near(after[box].y1, before.y1, 1.5),
    `the box moved on screen: ${before.x1.toFixed(1)},${before.y1.toFixed(1)} → ${after[box].x1.toFixed(1)},${after[box].y1.toFixed(1)}`);
  const children = await big.evaluate((box) => {
    const cy = globalThis.__bench.cy;
    const parent = cy.nodes(":visible").filter((n) => n.data("label") === box)[0];
    return parent.children(":visible").map((n) => {
      const b = n.boundingBox({ includeLabels: false });
      return { label: n.data("label"), x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2 };
    });
  }, box);
  assert(children.length === 28, `children: ${children.length}`);
  // No two children overlap, and the block is a few rows, not a strip.
  for (let i = 0; i < children.length; i++) for (let j = i + 1; j < children.length; j++) {
    const a = children[i], b = children[j];
    assert(!(a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2), `${a.label} and ${b.label} overlap`);
  }
  const w = Math.max(...children.map((c) => c.x2)) - Math.min(...children.map((c) => c.x1));
  const h = Math.max(...children.map((c) => c.y2)) - Math.min(...children.map((c) => c.y1));
  assert(w < 3000 && h < 3000 && w > h, `children span ${Math.round(w)}×${Math.round(h)} px`);
  // Alphabetical along the rows.
  const reading = [...children].sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1).map((c) => c.label);
  const sorted = [...reading].sort(new Intl.Collator("en", { numeric: true, sensitivity: "base" }).compare);
  assert(JSON.stringify(reading) === JSON.stringify(sorted), `reading order: ${reading.slice(0, 6).join(", ")}…`);
  return `28 children in ${Math.round(w)}×${Math.round(h)} px, in label order; box corner unchanged`;
});

await check("large import: closing it restores the overview exactly", async () => {
  const p = await pointOf(big, "agentSessions");
  await big.mouse.dblclick(p.x, p.y);
  await settle(big);
  // The double-click selected the box, and a selected box has a thicker
  // border that its parents grow around. Clear it before comparing.
  const corner = await canvasCorner(big);
  await big.mouse.click(corner.x, corner.y);
  await settle(big);
  const after = await bigNodes(big);
  for (const label of Object.keys(overview)) {
    assert(label in after, `${label} is gone`);
    assert(near(after[label].w, overview[label].w, 0.5) && near(after[label].h, overview[label].h, 0.5), `${label} changed size`);
    assert(near(after[label].x1, overview[label].x1, 1.5) && near(after[label].y1, overview[label].y1, 1.5), `${label} moved`);
  }
  return "same boxes, same places";
});
await big.close();

await browser.close();
server.close();

const out = { label, dist, date: new Date().toISOString(), results, gestures };
fs.mkdirSync(path.join(here, "results"), { recursive: true });
fs.writeFileSync(path.join(here, "results", `features-${label}.json`), JSON.stringify(out, null, 1));
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? `  — ${r.detail}` : ""}`);
console.log("");
for (const g of gestures) console.log(`gesture  ${g.name}: renderGraph ×${g.renderGraphCalls ?? "?"}, style pipeline ×${g.pipelineCalls ?? "?"}, React commits of App ×${g.reactCommits ?? "?"}, Cytoscape writes ${g.cyWrites}`);
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
