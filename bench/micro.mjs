// Micro-benchmark behind the Cytoscape-specific choices in src/renderer.ts.
//
//   node bench/micro.mjs
//
// Headless Cytoscape in Node with styles enabled and the app stylesheet. It
// measures Cytoscape's own model and style work for the operations the
// renderer performs — not drawing. Each case is run 7 times on a fresh
// instance; the median is printed. Cytoscape's console warnings are muted
// (it warns once per element created with an inline style, which is itself
// one of the findings). Use it to decide whether an alternative
// way of doing the same mutation is worth keeping; confirm in the browser
// (run.mjs, `delta` fixture) before relying on it.
import { createRequire } from "node:module";
import process from "node:process";
import console from "node:console";
import "./lib/app.mjs"; // registers the TypeScript resolver
import { URL } from "node:url";

const cytoscape = createRequire(import.meta.url)("cytoscape");
const { STYLESHEET } = await import(new URL("../src/renderer.ts", import.meta.url).href);

console.warn = () => {};
const N = 1000, E = 5000;
const nodeId = (i) => `n${i}`;
const edgeEnds = (i) => [nodeId(i % N), nodeId((i * 7 + 13) % N)];
const colour = (i) => ["#ef4444", "#3b82f6", "#22c55e"][i % 3];

const DATA_SHEET = [
  ...STYLESHEET,
  { selector: "node[w]", css: { width: "data(w)", height: "data(h)" } },
  { selector: "edge[lineColor]", css: { "line-color": "data(lineColor)" } },
  { selector: "edge[lineWidth]", css: { width: "data(lineWidth)" } },
];

const fresh = (style = STYLESHEET) => cytoscape({ headless: true, styleEnabled: true, elements: [], style });
const ms = (fn) => {
  const t = process.hrtime.bigint();
  fn();
  return Number(process.hrtime.bigint() - t) / 1e6;
};
const median = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
function bench(name, setup, run) {
  const times = [];
  for (let i = 0; i < 7; i++) {
    const cy = setup();
    // Resolve styles before the clock starts, and again inside the timed
    // region: Cytoscape recalculates lazily, so work deferred by a case
    // (a data-mapped property, say) is charged to that case.
    const flush = () => cy.elements().forEach((el) => { el.pstyle("width"); el.pstyle("line-color"); });
    flush();
    times.push(ms(() => { run(cy); flush(); }));
    cy.destroy();
  }
  console.log(`${name.padEnd(74)} ${median(times).toFixed(1).padStart(8)} ms`);
}

const nodeDef = (i, extra = {}) => ({ group: "nodes", data: { id: nodeId(i), label: `node ${i}`, color: "#fafafa" }, position: { x: (i % 40) * 150, y: Math.floor(i / 40) * 90 }, ...extra });
const edgeDef = (i, extra = {}) => ({ group: "edges", data: { id: `e${i}`, source: edgeEnds(i)[0], target: edgeEnds(i)[1] }, classes: "lifted", ...extra });
const populated = (style) => {
  const cy = fresh(style);
  cy.add(Array.from({ length: N }, (_, i) => nodeDef(i)));
  cy.add(Array.from({ length: E }, (_, i) => edgeDef(i)));
  return cy;
};

console.log(`Cytoscape ${cytoscape.version}, Node ${process.version}; ${N} nodes, ${E} edges\n`);

console.log("Adding 1,000 sized nodes and 5,000 coloured edges");
bench("  one add() per element, then style() per attribute", fresh, (cy) => {
  for (let i = 0; i < N; i++) {
    const el = cy.add(nodeDef(i));
    el.style("width", 160);
    el.style("height", 64);
  }
  for (let i = 0; i < E; i++) {
    const el = cy.add(edgeDef(i));
    el.style("line-color", colour(i));
    el.style("width", 3.5);
  }
});
bench("  one add() per element, style in the definition", fresh, (cy) => {
  for (let i = 0; i < N; i++) cy.add(nodeDef(i, { style: { width: 160, height: 64 } }));
  for (let i = 0; i < E; i++) cy.add(edgeDef(i, { style: { "line-color": colour(i), width: 3.5 } }));
});
bench("  one add() for all nodes, one for all edges, style in the definition", fresh, (cy) => {
  cy.add(Array.from({ length: N }, (_, i) => nodeDef(i, { style: { width: 160, height: 64 } })));
  cy.add(Array.from({ length: E }, (_, i) => edgeDef(i, { style: { "line-color": colour(i), width: 3.5 } })));
});
bench("  the same, inside cy.batch()", fresh, (cy) => {
  cy.batch(() => {
    cy.add(Array.from({ length: N }, (_, i) => nodeDef(i, { style: { width: 160, height: 64 } })));
    cy.add(Array.from({ length: E }, (_, i) => edgeDef(i, { style: { "line-color": colour(i), width: 3.5 } })));
  });
});
bench("  data-driven stylesheet: one add() each, values in data", () => fresh(DATA_SHEET), (cy) => {
  cy.add(Array.from({ length: N }, (_, i) => ({ ...nodeDef(i), data: { ...nodeDef(i).data, w: 160, h: 64 } })));
  cy.add(Array.from({ length: E }, (_, i) => ({ ...edgeDef(i), data: { ...edgeDef(i).data, lineColor: colour(i), lineWidth: 3.5 } })));
});

console.log("\nRecolouring 1,000 of 5,000 edges");
bench("  style('line-color', c) per edge", populated, (cy) => {
  for (let i = 0; i < 1000; i++) cy.getElementById(`e${i}`).style("line-color", colour(i));
});
bench("  the same, inside cy.batch()", populated, (cy) => {
  cy.batch(() => { for (let i = 0; i < 1000; i++) cy.getElementById(`e${i}`).style("line-color", colour(i)); });
});
bench("  data-driven: data('lineColor', c) per edge", () => populated(DATA_SHEET), (cy) => {
  for (let i = 0; i < 1000; i++) cy.getElementById(`e${i}`).data("lineColor", colour(i));
});
bench("  data-driven, inside cy.batch()", () => populated(DATA_SHEET), (cy) => {
  cy.batch(() => { for (let i = 0; i < 1000; i++) cy.getElementById(`e${i}`).data("lineColor", colour(i)); });
});

console.log("\nRemoving 350 nodes and the 2,500 or so edges that touch them");
const doomed = (cy) => Array.from({ length: 350 }, (_, i) => cy.getElementById(nodeId(i)));
bench("  remove() per element", populated, (cy) => {
  for (const el of doomed(cy)) el.connectedEdges().forEach((e) => { e.remove(); });
  for (const el of doomed(cy)) el.remove();
});
bench("  the same, inside cy.batch()", populated, (cy) => {
  cy.batch(() => {
    for (const el of doomed(cy)) el.connectedEdges().forEach((e) => { e.remove(); });
    for (const el of doomed(cy)) el.remove();
  });
});

bench("  one remove() on a collection of the nodes and those edges", populated, (cy) => {
  let all = cy.collection();
  for (const el of doomed(cy)) all = all.union(el).union(el.connectedEdges());
  all.remove();
});
bench("  one remove() on a collection of the nodes (edges go with them)", populated, (cy) => {
  let all = cy.collection();
  for (const el of doomed(cy)) all = all.union(el);
  all.remove();
});

console.log("\nRe-applying unchanged attributes to all 6,000 elements (what a non-incremental renderer does)");
bench("  data ×2 + position + style ×2 per node, style ×2 per edge", populated, (cy) => {
  cy.nodes().forEach((el) => {
    el.data("label", el.data("label"));
    el.data("color", "#fafafa");
    el.position(el.position());
    el.style("width", "");
    el.style("height", "");
  });
  cy.edges().forEach((el) => {
    el.style("line-color", "");
    el.style("width", "");
  });
});
bench("  nothing (incremental: unchanged attributes are not written)", populated, () => {});
