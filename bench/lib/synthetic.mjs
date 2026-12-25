// Synthetic graphs that separate the two variables of the renderer cost.
//
//   hiddenGrowth(m)  — the SAME visible graph (140 nodes, about 400 edges)
//                      over a hidden graph that grows with m.
//   visibleGrowth()  — ONE canonical graph (11,005 nodes, 5,000 edges) with
//                      five saved collapse states showing about 30/100,
//                      100/500, 300/1,000, 650/3,500 and 1,000/5,000
//                      nodes/edges.
//
// Both return CSV rows in the app's import format plus the names of the
// containers that are collapsed and the containers the trace toggles.
// Everything is deterministic: a fixed LCG, no Math.random.

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const EDGE_COL = "connected_to";

function finish(rows, targets) {
  return rows.map((r) => ({ ...r, [EDGE_COL]: (targets.get(r.__rowId) ?? []).map((t) => `rows:${t}`).join(";") }));
}

function link(targets, from, to) {
  if (from === to) return;
  const list = targets.get(from) ?? [];
  if (!list.includes(to)) list.push(to);
  targets.set(from, list);
}

// ---------------------------------------------------------------------------
// Same visible graph, growing hidden graph.
//
// 20 groups. Each shows 5 "front" leaves and one collapsed "bulk" container
// that hides m leaves. Front leaves link to front leaves of other groups
// (solid). Bulk leaves link to bulk leaves and front leaves of other groups
// (lifted to the collapsed bulk container). The set of visible pairs does
// not depend on m once m >= 15.
// ---------------------------------------------------------------------------
export function hiddenGrowth(m) {
  const G = 20, F = 5;
  const rows = [];
  const targets = new Map();
  const front = (g, i) => `g${g}f${i}`;
  const bulk = (g, k) => `g${g}b${k}`;
  for (let g = 0; g < G; g++) {
    for (let i = 0; i < F; i++) rows.push({ __rowId: front(g, i), group: `group${g}`, sub: "", leaf: `front${g}.${i}` });
    for (let k = 0; k < m; k++) rows.push({ __rowId: bulk(g, k), group: `group${g}`, sub: `bulk${g}`, leaf: `hidden${g}.${k}` });
  }
  for (let g = 0; g < G; g++) {
    for (let i = 0; i < F; i++) {
      for (let j = 1; j <= 3; j++) link(targets, front(g, i), front((g + j * 3 + i) % G, (i + j) % F));
    }
    for (let k = 0; k < m; k++) {
      const g2 = (g + 1 + (k % 3)) % G;
      link(targets, bulk(g, k), bulk(g2, k % m));
      link(targets, bulk(g, k), front((g + 2) % G, k % F));
    }
  }
  return {
    hierarchy: ["group", "sub", "leaf"],
    edgeCol: EDGE_COL,
    rows: finish(rows, targets),
    collapsedLabels: Array.from({ length: G }, (_, g) => `bulk${g}`),
    // Collapse a group, then expand it again: the visible graph returns to
    // the same state, and the change is the same size for every m.
    traceLabels: Array.from({ length: 10 }, (_, g) => [`group${g}`, `group${g}`]).flat(),
  };
}

// ---------------------------------------------------------------------------
// Same canonical graph, growing visible graph.
//
// 1,000 "unit" containers of 10 leaves each, grouped in five stages of
// 30, 70, 200, 350 and 350 units. Unit pairs are linked inside a stage only,
// so with stages 1..j expanded and every unit collapsed the canvas shows
// exactly the cumulative units and the cumulative pairs, as dashed lifted
// edges: 30/100, 100/500, 300/1,000, 650/3,500, 1,000/5,000 (plus the five
// stage boxes).
// ---------------------------------------------------------------------------
export const VISIBLE_STAGES = [
  { units: 30, pairs: 100 },
  { units: 70, pairs: 400 },
  { units: 200, pairs: 500 },
  { units: 350, pairs: 2500 },
  { units: 350, pairs: 1500 },
];

export function visibleGrowth() {
  const L = 10;
  const rnd = lcg(42);
  const rows = [];
  const targets = new Map();
  const leaf = (s, u, l) => `s${s}u${u}l${l}`;
  VISIBLE_STAGES.forEach((stage, s) => {
    for (let u = 0; u < stage.units; u++) {
      for (let l = 0; l < L; l++) rows.push({ __rowId: leaf(s, u, l), stage: `stage${s + 1}`, unit: `unit${s + 1}.${u}`, leaf: `leaf${s + 1}.${u}.${l}` });
    }
    const seen = new Set();
    while (seen.size < stage.pairs) {
      const a = Math.floor(rnd() * stage.units), b = Math.floor(rnd() * stage.units);
      if (a === b) continue;
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (seen.has(key)) continue;
      seen.add(key);
      link(targets, leaf(s, a, Math.floor(rnd() * L)), leaf(s, b, Math.floor(rnd() * L)));
    }
  });
  const allUnits = VISIBLE_STAGES.flatMap((stage, s) => Array.from({ length: stage.units }, (_, u) => `unit${s + 1}.${u}`));
  return {
    hierarchy: ["stage", "unit", "leaf"],
    edgeCol: EDGE_COL,
    rows: finish(rows, targets),
    /** Collapsed containers for state j (1-based): every unit, and the stages after j. */
    collapsedLabelsFor: (j) => [...allUnits, ...VISIBLE_STAGES.map((_, s) => `stage${s + 1}`).filter((_, s) => s >= j)],
    // Open one stage-1 unit, then close it: +10 leaves, the same change in every state.
    traceLabels: Array.from({ length: 10 }, (_, u) => [`unit1.${u}`, `unit1.${u}`]).flat(),
  };
}
