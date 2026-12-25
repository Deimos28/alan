// Definition graph -> ALAN CSV, Rust edge list and a node table.
//
//   node export.mjs <graph-dir> <out-prefix> <repo-name> [target-nodes|full] [package-root]
//
// package-root is the directory whose children count as packages, e.g. src/vs.
//
// Writes <out-prefix>.csv        ALAN import (hierarchy columns + connected_to)
//        <out-prefix>.graph.txt  "n m", n parent indices (DFS preorder, root
//                                is its own parent), m "a b" pairs
//        <out-prefix>.nodes.tsv  DFS index, parent, kind, depth, label
//        <out-prefix>.export.json  counts, including what was dropped
//        <out-prefix>.shape.json   levels, fanout, depth, degree and locality of
//                                  every extracted pair inside the subset
//
// Rows are leaves in DFS order, so the app's node order equals DFS preorder
// and node i in graph.txt is nodes[i] after import.
import console from "node:console";
import fs from "node:fs";
import process from "node:process";

const [graphDir, prefix, repo, targetArg, packageRoot = ""] = process.argv.slice(2);
const target = targetArg && targetArg !== "full" ? Number(targetArg) : Infinity;
const SEP = ";";
const PATH_SEP = " › ";

const rows = (f) => fs.readFileSync(`${graphDir}/${f}`, "utf8").split("\n").slice(1).filter(Boolean).map((l) => l.split("\t"));

// ------------------------------------------------------------ build tree ---
const tree = [{ kind: "repo", label: repo, parent: -1, kids: [], src: -1 }];
const add = (kind, label, parent, src = -1) => {
  tree.push({ kind, label, parent, kids: [], src });
  tree[parent].kids.push(tree.length - 1);
  return tree.length - 1;
};
const dirs = new Map([["", 0]]);
const dirOf = (p) => {
  let id = dirs.get(p);
  if (id === undefined) {
    const cut = p.lastIndexOf("/");
    id = add("dir", p.slice(cut + 1), dirOf(cut < 0 ? "" : p.slice(0, cut)));
    dirs.set(p, id);
  }
  return id;
};
const src = rows("nodes.tsv");
const files = src.filter((r) => r[1] === "file").sort((a, b) => (a[4] < b[4] ? -1 : 1));
const treeOf = new Map(); // extracted node id -> tree id
for (const [id, , , , p] of files) {
  const cut = p.lastIndexOf("/");
  treeOf.set(+id, add("file", p.slice(cut + 1), dirOf(cut < 0 ? "" : p.slice(0, cut)), +id));
}
for (const kind of ["class", "function"]) {
  for (const [id, k, parent, , label] of src) if (k === kind) treeOf.set(+id, add(kind, label, treeOf.get(+parent), +id));
}
// Path keys identify containers, so sibling labels must be unique.
let renamed = 0;
for (const n of tree) {
  const seen = new Map();
  for (const c of n.kids) {
    const k = seen.get(tree[c].label) ?? 0;
    seen.set(tree[c].label, k + 1);
    if (k) { tree[c].label += ` ~${k + 1}`; renamed++; }
  }
}
const size = new Array(tree.length).fill(1);
for (let i = tree.length - 1; i > 0; i--) size[tree[i].parent] += size[i];

// --------------------------------------------------------- pick a subset ---
// Descend into the largest child while it still holds the target, then take
// sibling subtrees, largest first, until the target is met.
const keep = new Uint8Array(tree.length);
const chosen = [];
if (size[0] <= target * 1.15) keep.fill(1);
else {
  let at = 0, onPath = 1;
  for (;;) {
    keep[at] = 1;
    const big = tree[at].kids.reduce((m, c) => (size[c] > size[m] ? c : m), tree[at].kids[0]);
    if (size[big] < target) break;
    at = big;
    onPath++;
  }
  let total = onPath;
  for (const c of [...tree[at].kids].sort((a, b) => size[b] - size[a])) {
    if (total >= target * 0.9) break;
    if (total + size[c] > target * 1.15) continue;
    total += size[c];
    chosen.push(c);
  }
  const mark = (x) => { keep[x] = 1; tree[x].kids.forEach(mark); };
  chosen.forEach(mark);
}

// ----------------------------------------------------------- DFS numbering ---
const dfs = new Int32Array(tree.length).fill(-1);
const order = [];
const depth = [];
(function walk(x, d) {
  dfs[x] = order.length;
  order.push(x);
  depth.push(d);
  for (const c of tree[x].kids) if (keep[c]) walk(c, d + 1);
})(0, 0);
const isLeaf = (x) => !tree[x].kids.some((c) => keep[c]);
const pathOf = (x) => {
  const parts = [];
  for (let y = x; y >= 0; y = tree[y].parent) parts.push(tree[y].label);
  return parts.reverse();
};

// ------------------------------------------------------------------ edges ---
const counts = { extractedPairs: 0, outsideSubset: 0, containerToContainer: 0, exported: 0 };
const degree = new Uint32Array(tree.length);
const local = { pairs: 0, references: 0, sameClass: 0, sameFile: 0, sameDirectory: 0, samePackage: 0, lcaDepth: [] };
const up = (x, kinds) => { while (x > 0 && !kinds.includes(tree[x].kind)) x = tree[x].parent; return x; };
const pkgRoot = packageRoot ? dirs.get(packageRoot) : 0;
if (pkgRoot === undefined) throw new Error(`no directory ${packageRoot}`);
const pkgOf = (x) => { let y = x; while (y > 0 && tree[y].parent !== pkgRoot) y = tree[y].parent; return y; };
const kindPairs = {};
const targets = new Map(); // leaf tree id -> target keys
const pairs = [];
const rowId = (x) => `r${dfs[x]}`;
for (const [a0, b0, w] of rows("edges.tsv")) {
  counts.extractedPairs++;
  let a = treeOf.get(+a0), b = treeOf.get(+b0);
  if (!keep[a] || !keep[b]) { counts.outsideSubset++; continue; }
  const k = [tree[a].kind, tree[b].kind].sort().join("–");
  kindPairs[k] = (kindPairs[k] ?? 0) + 1;
  degree[a]++;
  degree[b]++;
  local.pairs++;
  local.references += +w;
  const ca = up(a, ["class", "file"]), cb = up(b, ["class", "file"]);
  if (ca === cb && tree[ca].kind === "class") local.sameClass++;
  const fa = up(a, ["file"]), fb = up(b, ["file"]);
  if (fa === fb) local.sameFile++;
  if (tree[fa].parent === tree[fb].parent) local.sameDirectory++;
  if (pkgOf(a) === pkgOf(b) && pkgOf(a) > 0) local.samePackage++;
  let x = a, y = b;
  while (x !== y) { if (depth[dfs[x]] >= depth[dfs[y]]) x = tree[x].parent; else y = tree[y].parent; }
  local.lcaDepth[depth[dfs[x]]] = (local.lcaDepth[depth[dfs[x]]] ?? 0) + 1;
  if (!isLeaf(a)) [a, b] = [b, a];
  if (!isLeaf(a)) { counts.containerToContainer++; continue; }
  counts.exported++;
  pairs.push([dfs[a], dfs[b]]);
  const list = targets.get(a) ?? [];
  list.push(isLeaf(b) ? `rows:${rowId(b)}` : pathOf(b).join(PATH_SEP));
  targets.set(a, list);
}

// ----------------------------------------------------------------- output ---
const maxDirs = Math.max(...order.filter((x) => tree[x].kind === "file").map((x) => pathOf(x).length - 2));
const header = ["__rowId", "repo", ...Array.from({ length: maxDirs }, (_, i) => `dir${i + 1}`), "file", "class", "function", "connected_to"];
const q = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const csv = fs.openSync(`${prefix}.csv`, "w");
let buf = header.join(",") + "\n", leaves = 0;
for (const x of order) {
  if (!isLeaf(x)) continue;
  leaves++;
  const p = pathOf(x);
  const cells = { class: "", function: "" };
  let f = x;
  if (tree[f].kind === "function") { cells.function = tree[f].label; f = tree[f].parent; }
  if (tree[f].kind === "class") { cells.class = tree[f].label; f = tree[f].parent; }
  const fileDepth = tree[f].kind === "file" ? pathOf(f).length : p.length + 1;
  const dirCells = p.slice(1, fileDepth - 1);
  while (dirCells.length < maxDirs) dirCells.push("");
  const file = tree[f].kind === "file" ? tree[f].label : "";
  buf += [rowId(x), repo, ...dirCells, file, cells.class, cells.function, (targets.get(x) ?? []).join(SEP)].map(q).join(",") + "\n";
  if (buf.length > 1 << 20) { fs.writeSync(csv, buf); buf = ""; }
}
fs.writeSync(csv, buf);
fs.closeSync(csv);

const g = fs.openSync(`${prefix}.graph.txt`, "w");
buf = `${order.length} ${pairs.length}\n`;
for (const x of order) buf += `${x === 0 ? 0 : dfs[tree[x].parent]}\n`;
fs.writeSync(g, buf);
buf = "";
for (const [a, b] of pairs) {
  buf += `${a} ${b}\n`;
  if (buf.length > 1 << 20) { fs.writeSync(g, buf); buf = ""; }
}
fs.writeSync(g, buf);
fs.closeSync(g);

const nt = fs.openSync(`${prefix}.nodes.tsv`, "w");
buf = "id\tparent\tkind\tdepth\tleaf\tlabel\n";
order.forEach((x, i) => {
  buf += `${i}\t${x === 0 ? 0 : dfs[tree[x].parent]}\t${tree[x].kind}\t${depth[i]}\t${isLeaf(x) ? 1 : 0}\t${tree[x].label}\n`;
  if (buf.length > 1 << 20) { fs.writeSync(nt, buf); buf = ""; }
});
fs.writeSync(nt, buf);
fs.closeSync(nt);

// ------------------------------------------------------------------ shape ---
const quant = (v) => {
  if (!v.length) return null;
  v = [...v].sort((p, q2) => p - q2);
  const at = (p) => v[Math.max(1, Math.ceil((v.length * p) / 100)) - 1];
  return { n: v.length, mean: +(v.reduce((s, x) => s + x, 0) / v.length).toFixed(2), p50: at(50), p90: at(90), p99: at(99), max: at(100) };
};
const buckets = (v) => {
  const out = {};
  for (const x of v) {
    const k = x === 0 ? "0" : x === 1 ? "1" : `${2 ** Math.floor(Math.log2(x))}-${2 ** (Math.floor(Math.log2(x)) + 1) - 1}`;
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
};
const of = (kind) => order.filter((x) => tree[x].kind === kind);
const kidsOf = (x) => tree[x].kids.filter((c) => keep[c]);
const scip = new Map(src.map((r) => [+r[0], r[3]]));
const classKinds = {};
for (const x of of("class")) classKinds[scip.get(tree[x].src)] = (classKinds[scip.get(tree[x].src)] ?? 0) + 1;
const leafDepth = {};
order.forEach((x, i) => { if (isLeaf(x)) leafDepth[depth[i]] = (leafDepth[depth[i]] ?? 0) + 1; });
const share = (k) => +(local[k] / Math.max(1, local.pairs)).toFixed(4);
const shape = {
  classLevelKinds: classKinds,
  fanout: {
    directory: quant(of("dir").concat(of("repo")).map((x) => kidsOf(x).length)),
    file: quant(of("file").map((x) => kidsOf(x).length)),
    fileNonEmpty: quant(of("file").map((x) => kidsOf(x).length).filter(Boolean)),
    classWithFunctions: quant(of("class").map((x) => kidsOf(x).length).filter(Boolean)),
    anyContainer: quant(order.filter((x) => !isLeaf(x)).map((x) => kidsOf(x).length)),
  },
  classesWithoutFunctions: of("class").filter(isLeaf).length,
  filesWithoutDefinitions: of("file").filter(isLeaf).length,
  leafDepth,
  leafDepthSummary: quant(order.flatMap((x, i) => (isLeaf(x) ? [depth[i]] : []))),
  fileDepth: quant(order.flatMap((x, i) => (tree[x].kind === "file" ? [depth[i]] : []))),
  pairs: local.pairs,
  references: local.references,
  pairsPerFunction: +(local.pairs / Math.max(1, of("function").length)).toFixed(2),
  functionDegree: quant(of("function").map((x) => degree[x])),
  functionDegreeBuckets: buckets(of("function").map((x) => degree[x])),
  classDegree: quant(of("class").map((x) => degree[x])),
  fileDegree: quant(of("file").map((x) => degree[x])),
  degreeAllEndpoints: quant(order.filter((x) => ["function", "class", "file"].includes(tree[x].kind)).map((x) => degree[x])),
  degreeBuckets: buckets(order.filter((x) => ["function", "class", "file"].includes(tree[x].kind)).map((x) => degree[x])),
  share: { sameClass: share("sameClass"), sameFile: share("sameFile"), sameDirectory: share("sameDirectory"), samePackage: share("samePackage") },
  packageRoot: packageRoot || "(repo root)",
  lcaDepth: Object.fromEntries([...local.lcaDepth.entries()].filter(([, v]) => v)),
  endpointKinds: kindPairs,
};
fs.writeFileSync(`${prefix}.shape.json`, JSON.stringify(shape, null, 2) + "\n");

const perKind = {};
for (const x of order) perKind[tree[x].kind] = (perKind[tree[x].kind] ?? 0) + 1;
const summary = {
  repo,
  target: Number.isFinite(target) ? target : "full",
  subset: chosen.length ? chosen.map((c) => pathOf(c).slice(1).join("/")) : "everything",
  nodes: order.length,
  rows: leaves,
  perKind,
  hierarchyColumns: header.slice(1, -1),
  edges: counts,
  extractedKindPairsInSubset: kindPairs,
  siblingLabelsRenamed: renamed,
  csvBytes: fs.statSync(`${prefix}.csv`).size,
};
fs.writeFileSync(`${prefix}.export.json`, JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary));
