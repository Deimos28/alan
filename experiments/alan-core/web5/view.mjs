import { initCytoscape } from "../../../src/renderer.ts";
const { document, performance } = globalThis;
export const el = (id) => document.getElementById(id);
export const cy = initCytoscape(el("canvas"));
export const nodes = new Map(),
  edges = new Map();
export const key = ([a, b]) => "r" + a + "-" + b;
const names = [
  "Checkout",
  "Payments",
  "Ledger",
  "Storefront",
  "Identity",
  "Analytics",
];
let small = false,
  positions = new Map(),
  hot = false,
  min = 1;
const label = (x) =>
  small
    ? x % 5 === 0
      ? names[x / 5]
      : ["", "API", "Read", "Write", "Worker"][x % 5]
    : "Unit " + x;
export function apply(d) {
  if (d.full) {
    nodes.clear();
    edges.clear();
  }
  for (const x of d.drop) nodes.delete(x);
  for (const e of d.unlink) edges.delete(key(e));
  for (const n of d.nodes) nodes.set(n[0], n);
  for (const e of d.edges) edges.set(key(e), e);
  if (nodes.size !== d.size[0] || edges.size !== d.size[1])
    throw Error("cardinality");
}
// Deterministic preset anchors. Repack only when explicitly selected.
function layout(mode) {
  const roots = [],
    kids = new Map(),
    loc = new Map();
  for (const [x, p] of nodes.values()) {
    if (x === p) roots.push(x);
    else {
      if (!kids.has(p)) kids.set(p, []);
      kids.get(p).push(x);
    }
  }
  roots.sort((a, b) => a - b);
  const cols = small ? 3 : Math.ceil(Math.sqrt(roots.length));
  function place(x, u, v, level) {
    loc.set(x, { x: u, y: v });
    const a = kids.get(x);
    if (!a) return;
    a.sort((a, b) => a - b);
    const w = Math.ceil(Math.sqrt(a.length));
    a.forEach((y, i) => {
      const gap = small
        ? level === 0
          ? 220
          : 151
        : 180 * Math.pow(3, Math.max(0, 2 - level));
      place(
        y,
        u + ((i % w) - (w - 1) / 2) * gap,
        v +
          (Math.floor(i / w) - (Math.ceil(a.length / w) - 1) / 2) * gap * 0.72,
        level + 1,
      );
    });
  }
  const gap = small ? 570 : roots.length > 100 ? 530 : 5200;
  roots.forEach((x, i) =>
    place(
      x,
      (i % cols) * gap,
      Math.floor(i / cols) * gap * 0.68 +
        (small && i % 3 === 1 ? (i === 1 ? -85 : 85) : 0),
      0,
    ),
  );
  if (mode === "grid") {
    const leaves = Array.from(nodes.keys())
      .filter((x) => !kids.has(x))
      .sort((a, b) => a - b);
    const w = Math.ceil(Math.sqrt(leaves.length));
    leaves.forEach((x, i) =>
      loc.set(x, { x: (i % w) * 165, y: Math.floor(i / w) * 115 }),
    );
  }
  return loc;
}
function tree() {
  const ids = Array.from(nodes.keys()).sort((a, b) => a - b);
  const scroll = el("tree").scrollTop;
  el("tree").innerHTML = ids
    .map((x) => {
      const [, p, c, o] = nodes.get(x);
      return (
        '<button data-id="' +
        x +
        '" style="padding-left:' +
        (p === x ? 6 : small && p % 5 ? 32 : 19) +
        'px">' +
        (c ? (o ? "▾ " : "▸ ") : "· ") +
        label(x) +
        "</button>"
      );
    })
    .join("");
  el("tree").scrollTop = scroll;
}
export function local(what) {
  if (what === "hot") hot = !hot;
  else min = 3 - min;
  el(what).classList.toggle("active");
}
export function update(d, m, mode, initial, diagnose) {
  const now = () => performance.now();
  small = d.projection === "small";
  const t = now();
  const loc = layout(mode);
  m.layout = now() - t;
  const start = now();
  const view = cy.pan(),
    z = cy.zoom();
  const rebuild = d.full;
  const old = positions;
  positions = loc;
  m.moved = 0;
  m.shift = 0;
  if (diagnose)
    for (const [x, v] of old) {
      const p = loc.get(x);
      if (p) {
        const distance = Math.hypot(p.x - v.x, p.y - v.y);
        if (distance) {
          m.moved++;
          m.shift += distance;
        }
      }
    }
  if (mode === "model") {
    m.render = 0;
    return;
  }
  const selected = cy.$(":selected").map((e) => e.id());
  cy.batch(() => {
    if (rebuild) cy.elements().remove();
    else {
      const remove = cy.collection();
      for (const e of d.unlink) remove.merge(cy.$id(key(e)));
      for (const x of d.drop) remove.merge(cy.$id("n" + x));
      remove.remove();
    }
    const add = [];
    for (const [x, p] of d.nodes) {
      if (!rebuild && cy.$id("n" + x).length) continue;
      add.push({
        data: {
          id: "n" + x,
          parent: p === x ? undefined : "n" + p,
          label: label(x),
          color:
            p === x
              ? ["#d7eaff", "#d5f3ea", "#e6e1ff"][small ? (x / 5) % 3 : x % 3]
              : "#fcfdff",
        },
        position: { ...loc.get(x) },
      });
    }
    for (const e of d.edges) {
      const [a, b, count, sum, dash] = e;
      const id = key(e);
      const existing = !rebuild && cy.$id(id);
      if (count < min) {
        if (existing) existing.remove();
        continue;
      }
      const classes =
        (dash ? "lifted " : "") + (hot && sum >= 200 ? "traffic" : "");
      if (existing.length) {
        existing.data({ count, sum });
        existing.classes(classes);
      } else
        add.push({
          data: { id, source: "n" + a, target: "n" + b, count, sum },
          classes,
        });
    }
    cy.add(add);
    if (!rebuild)
      for (const [x, p] of loc) {
        const n = cy.$id("n" + x);
        if (
          !n.isParent() &&
          (mode === "grid" || d.nodes.some((v) => v[0] === x))
        )
          n.position(p);
      }
    for (const id of selected) cy.$id(id).select();
  });
  if (initial || d.projection === "wide" || mode === "grid")
    cy.fit(undefined, 32);
  if (initial && mode === "solid")
    cy.style()
      .selector("edge.lifted")
      .style({ "line-style": "solid" })
      .update();
  if (initial && small) {
    cy.style()
      .selector("node")
      .style({ "font-size": "23px", "font-weight": 600, "border-width": 2 })
      .selector("edge.lifted")
      .style({ width: 2.5, "line-color": "#69839c" })
      .update();
    cy.zoom(Math.min(cy.width() / 1850, cy.height() / 800));
    cy.pan({
      x: cy.width() / 2 - 570 * cy.zoom(),
      y: cy.height() / 2 - 194 * cy.zoom(),
    });
  }
  if (initial && small && globalThis.location.search.includes("record")) {
    cy.style()
      .selector("edge")
      .style({
        label: "data(count)",
        "font-size": "20px",
        "text-background-opacity": 1,
        "text-background-color": "#fff",
        "text-background-padding": "3px",
        color: "#17375a",
      })
      .update();
  }
  m.pan = Math.hypot(view.x - cy.pan().x, view.y - cy.pan().y);
  m.zoom = cy.zoom() - z;
  tree();
  el("counts").textContent =
    nodes.size.toLocaleString() +
    " nodes  ·  " +
    cy.edges().length.toLocaleString() +
    " / " +
    edges.size.toLocaleString() +
    " links" +
    (small
      ? " · " +
        Array.from(edges.values()).reduce((a, e) => a + e[2], 0) +
        " records"
      : "");
  m.render = now() - start;
}
cy.style()
  .selector("edge.traffic")
  .style({ "line-color": "#de682b", width: 4 })
  .update();
export function install(run) {
  const inspect = (x) => {
    cy.elements().unselect();
    cy.$id("n" + x).select();
    el("detail").textContent =
      label(x) +
      " · #" +
      x +
      "\n" +
      (nodes.get(x)[2] ? "Container" : "Function");
  };
  cy.on("tap", "node", (e) => inspect(+e.target.id().slice(1)));
  cy.on("dbltap", "node", (e) => {
    const x = +e.target.id().slice(1);
    if (nodes.get(x)[2]) run("toggle", x);
  });
  cy.on("tap", "edge", (e) => {
    const [a, b] = edges.get(e.target.id());
    run("inspect", a, b);
  });
  el("tree").onclick = (e) => {
    if (e.target.dataset.id !== undefined) {
      const x = +e.target.dataset.id;
      inspect(x);
      if (nodes.get(x)[2]) run("toggle", x);
    }
  };
  el("fit").onclick = () => cy.fit(undefined, 32);
}
