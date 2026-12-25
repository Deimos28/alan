// SCIP index -> definition graph (nodes.tsv, edges.tsv, meta.json).
//
//   node scip_to_graph.mjs <index.scip[,more.scip]> <repo-root> <out-dir>
//
// Nodes: file > class-like > function. A definition is a node only when the
// indexer gave its definition occurrence an enclosing range. Suffix `#`
// (class, interface, enum, type alias) is the class level, suffix `().` or a
// function-valued variable is the function level. Everything else (fields,
// parameters, plain variables, nested definitions) folds into the nearest
// enclosing node, or into the file. Directories come from the file path.
//
// Edges: one per reference occurrence, from the node enclosing the reference
// to the node holding the referenced symbol's definition, then merged into
// distinct undirected pairs with a reference count.
import { fromBinary } from "@bufbuild/protobuf";
import { DocumentSchema } from "@scip-code/scip";
import { Buffer } from "node:buffer";
import console from "node:console";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const [indexArg, repoRoot, outDir] = process.argv.slice(2);
if (!outDir) {
  console.error("usage: scip_to_graph.mjs <index.scip[,more.scip]> <repo-root> <out-dir>");
  process.exit(2);
}
// A project indexed in chunks arrives as several files. Declaration files
// are in every chunk, so a path is taken from the first file that has it.
const indexPaths = indexArg.split(",");
fs.mkdirSync(outDir, { recursive: true });

// --- top-level protobuf walk: Index { 1 metadata, 2 documents*, 3 external } ---
function* documents() {
  const seen = new Set();
  for (const file of indexPaths) {
    for (const d of documentsIn(file)) {
      if (seen.has(d.relativePath)) continue;
      seen.add(d.relativePath);
      yield d;
    }
  }
}
function* documentsIn(file) {
  const fd = fs.openSync(file, "r");
  const size = fs.fstatSync(fd).size;
  let pos = 0;
  const head = Buffer.alloc(16);
  const varint = () => {
    const n = fs.readSync(fd, head, 0, 16, pos);
    let v = 0, shift = 0, i = 0;
    for (;;) {
      if (i >= n) throw new Error("truncated index");
      const b = head[i++];
      v += (b & 0x7f) * 2 ** shift;
      if (b < 0x80) break;
      shift += 7;
    }
    pos += i;
    return v;
  };
  while (pos < size) {
    const tag = varint();
    if ((tag & 7) !== 2) throw new Error(`unexpected wire type at ${pos}`);
    const len = varint();
    if (tag >>> 3 === 2) {
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, pos);
      yield fromBinary(DocumentSchema, buf);
    }
    pos += len;
  }
  fs.closeSync(fd);
}

const span = (r) => (r.length === 3 ? [r[0], r[1], r[0], r[2]] : r);
const before = (l1, c1, l2, c2) => l1 < l2 || (l1 === l2 && c1 <= c2);
const isLocal = (s) => s.startsWith("local ");
const levelOf = (s) => (s.endsWith("#") ? "class" : s.endsWith("/") ? null : "function");

// ---------------------------------------------------------------- pass 1 ---
const symIds = new Map(); // symbol -> dense id
const symId = (s) => {
  let i = symIds.get(s);
  if (i === undefined) symIds.set(s, (i = symIds.size));
  return i;
};
const docs = []; // { path, node, ranges: [{sl,sc,el,ec,sym,up,node}] }
const defDoc = [], defLine = [], defChar = []; // first definition per symbol id
const nodes = []; // { kind, doc, parent, sym, scipKind }
const nodeOfSym = new Map(); // def-node symbol id -> node id
const scipKind = new Map();
let occurrences = 0;

for (const d of documents()) {
  const di = docs.length;
  const doc = { path: d.relativePath, ranges: [], node: nodes.length };
  docs.push(doc);
  nodes.push({ kind: "file", doc: di, parent: -1, sym: "", scipKind: 0 });
  for (const s of d.symbols) if (!isLocal(s.symbol)) scipKind.set(s.symbol, s.kind);
  for (const o of d.occurrences) {
    occurrences++;
    if (!(o.symbolRoles & 1) || isLocal(o.symbol) || !o.symbol) continue;
    const id = symId(o.symbol);
    const r = span(o.range);
    if (defDoc[id] === undefined) {
      defDoc[id] = di;
      defLine[id] = r[0];
      defChar[id] = r[1];
    }
    if (o.enclosingRange.length && levelOf(o.symbol)) {
      const e = span(o.enclosingRange);
      doc.ranges.push({ sl: e[0], sc: e[1], el: e[2], ec: e[3], sym: o.symbol, up: -1, node: -1 });
    }
  }
  // Nest the ranges, then give each one its node.
  const R = doc.ranges;
  R.sort((a, b) => a.sl - b.sl || a.sc - b.sc || b.el - a.el || b.ec - a.ec);
  const stack = [];
  for (let i = 0; i < R.length; i++) {
    while (stack.length) {
      const t = R[stack[stack.length - 1]];
      if (before(R[i].el, R[i].ec, t.el, t.ec)) break;
      stack.pop();
    }
    R[i].up = stack.length ? stack[stack.length - 1] : -1;
    stack.push(i);
    const make = (kind, parent) => {
      const s = symId(R[i].sym);
      let n = nodeOfSym.get(s);
      if (n === undefined) {
        n = nodes.length;
        nodes.push({ kind, doc: di, parent, sym: R[i].sym, scipKind: scipKind.get(R[i].sym) ?? 0 });
        nodeOfSym.set(s, n);
      }
      return n;
    };
    if (R[i].up < 0) {
      R[i].node = make(levelOf(R[i].sym), doc.node);
    } else {
      const up = nodes[R[R[i].up].node];
      R[i].node =
        up.kind === "class" && levelOf(R[i].sym) === "function"
          ? make("function", R[R[i].up].node)
          : R[R[i].up].node;
    }
  }
}

function nodeAt(di, line, ch) {
  const R = docs[di].ranges;
  let lo = 0, hi = R.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (before(R[mid].sl, R[mid].sc, line, ch)) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo - 1; i >= 0; i = R[i].up) {
    if (before(line, ch, R[i].el, R[i].ec)) return R[i].node;
  }
  return docs[di].node;
}

// Lines inside import / re-export statements. Their references duplicate the
// real uses and would turn every import into a file-level edge.
function importLines(rel) {
  let text;
  try {
    text = fs.readFileSync(path.join(repoRoot, rel), "utf8");
  } catch {
    return null;
  }
  const lines = text.split("\n");
  const mark = new Uint8Array(lines.length);
  const start = /^\s*(import\b(?!\s*\()|export\s*(type\s*)?\{|export\s*\*)/;
  const stop = /(['"]\s*;?|;|\})\s*(\/\/.*)?\r?$/;
  for (let i = 0; i < lines.length; i++) {
    if (!start.test(lines[i])) continue;
    let j = i;
    while (j < lines.length - 1 && j - i < 400 && !stop.test(lines[j])) j++;
    for (let k = i; k <= j; k++) mark[k] = 1;
    i = j;
  }
  return mark;
}

// ---------------------------------------------------------------- pass 2 ---
const isAncestor = (a, b) => {
  for (let x = nodes[b].parent; x >= 0; x = nodes[x].parent) if (x === a) return true;
  return false;
};
const dropped = { definitions: 0, local: 0, external: 0, importStatement: 0, self: 0, ancestor: 0 };
let references = 0, kept = 0, unreadable = 0;
const pairs = new Map(); // "a,b" -> reference count
const targetCache = new Map();
let di = 0;
for (const d of documents()) {
  const marks = importLines(d.relativePath);
  if (!marks) unreadable++;
  for (const o of d.occurrences) {
    if (o.symbolRoles & 1) { dropped.definitions++; continue; }
    if (!o.symbol) continue;
    references++;
    if (isLocal(o.symbol)) { dropped.local++; continue; }
    const s = symIds.get(o.symbol);
    if (s === undefined || defDoc[s] === undefined) { dropped.external++; continue; }
    const line = o.range[0];
    if (marks && marks[line]) { dropped.importStatement++; continue; }
    let b = targetCache.get(s);
    if (b === undefined) targetCache.set(s, (b = nodeAt(defDoc[s], defLine[s], defChar[s])));
    const a = nodeAt(di, line, o.range[1]);
    if (a === b) { dropped.self++; continue; }
    if (isAncestor(a, b) || isAncestor(b, a)) { dropped.ancestor++; continue; }
    kept++;
    const key = a < b ? a * 2 ** 26 + b : b * 2 ** 26 + a;
    pairs.set(key, (pairs.get(key) ?? 0) + 1);
  }
  di++;
}
if (nodes.length >= 2 ** 26) throw new Error("too many nodes for the pair key");

// ---------------------------------------------------------------- output ---
const clean = (s) => s.replace(/`/g, "").replace(/[\t\n;]/g, " ").trim();
const label = (n) => {
  if (n.kind === "file") return docs[n.doc].path;
  const owner = nodes[n.parent];
  const prefix = owner.kind === "file" ? null : owner.sym;
  let tail = prefix && n.sym.startsWith(prefix) ? n.sym.slice(prefix.length) : n.sym.slice(n.sym.lastIndexOf("/") + 1);
  tail = clean(tail).replace(/\.$/, "").replace(/#$/, "").replace(/#/g, ".");
  return tail || "(anonymous)";
};
const KIND = { 7: "class", 21: "interface", 11: "enum", 54: "type-alias", 55: "type-alias", 17: "function", 26: "method", 9: "constructor", 61: "variable", 8: "constant" };
const out = fs.createWriteStream(path.join(outDir, "nodes.tsv"));
out.write("id\tkind\tparent\tscip_kind\tlabel\n");
nodes.forEach((n, i) => out.write(`${i}\t${n.kind}\t${n.parent}\t${KIND[n.scipKind] ?? n.scipKind}\t${label(n)}\n`));
out.end();
const eo = fs.createWriteStream(path.join(outDir, "edges.tsv"));
eo.write("a\tb\treferences\n");
for (const [k, w] of pairs) eo.write(`${Math.floor(k / 2 ** 26)}\t${k % 2 ** 26}\t${w}\n`);
eo.end();
const count = (k) => nodes.filter((n) => n.kind === k).length;
const meta = {
  index: indexPaths.map((p) => path.basename(p)),
  documents: docs.length,
  occurrences,
  nodes: { file: count("file"), class: count("class"), function: count("function") },
  references,
  dropped,
  keptReferences: kept,
  distinctPairs: pairs.size,
  filesNotReadForImportFilter: unreadable,
};
fs.writeFileSync(path.join(outDir, "meta.json"), JSON.stringify(meta, null, 2) + "\n");
console.log(JSON.stringify(meta, null, 2));
