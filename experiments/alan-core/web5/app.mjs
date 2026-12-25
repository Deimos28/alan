import { refine, invalidate } from "./refine.mjs";
import { journal } from "./history.mjs";
import {
  cy,
  nodes,
  edges,
  key,
  el,
  apply,
  update,
  install,
  local,
} from "./view.mjs";
import { computeVisibility } from "../../../src/visibility.ts";
const {
  location,
  URLSearchParams,
  performance,
  document,
  requestAnimationFrame,
  PerformanceObserver,
  fetch,
  TextDecoder,
  TextEncoder,
} = globalThis;
const params = new URLSearchParams(location.search);
const mode = params.get("mode") || "delta",
  layout = params.get("layout") || "preset",
  detail = !params.has("light");
const now = () => performance.now(),
  frame = () =>
    new Promise((resolve) => requestAnimationFrame(() => resolve(now())));
const lab = (globalThis.lab = {
  cy,
  nodes,
  edges,
  log: [],
  long: [],
  frames: [],
  errors: [],
  busy: 0,
  done: 0,
});
const cache = journal(mode === "history" ? 12 : mode === "undo" ? 1 : 0);
let input = 0,
  op = 0,
  step = 0,
  state,
  info,
  chain = Promise.resolve();
if (detail) {
  new PerformanceObserver((l) => {
    for (const x of l.getEntries()) lab.long.push([x.startTime, x.duration]);
    if (lab.long.length > 512) lab.long.splice(0, 256);
  }).observe({ type: "longtask" });
  const tick = (t) => {
    lab.frames.push(t);
    if (lab.frames.length > 1024) lab.frames.splice(0, 512);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
document.addEventListener("pointerdown", (e) => {
  input = e.timeStamp;
  el("cursor").style.background = "#ff8324";
});
document.addEventListener(
  "pointerup",
  () => (el("cursor").style.background = ""),
);
if (params.has("record"))
  document.addEventListener("pointermove", (e) =>
    Object.assign(el("cursor").style, {
      display: "block",
      left: e.clientX + "px",
      top: e.clientY + "px",
    }),
  );
function status(s, busy = false) {
  el("status").classList.toggle("busy", busy);
  el("status").textContent = s;
}
async function request(action, x, y, m) {
  const id = ++op;
  const body =
    action === "new"
      ? "new/" + id
      : [
          action,
          id,
          state.projection,
          state.session,
          state.snapshot,
          state.revision,
          x,
          y,
          mode,
        ].join("/");
  m.req = new TextEncoder().encode(body).length;
  const dispatch = now();
  m.dispatch = dispatch - m.t;
  const r = await fetch("/api", { method: "POST", body });
  m.ttfb = now() - dispatch;
  const buf = await r.arrayBuffer();
  m.wait = now() - dispatch;
  m.bytes = buf.byteLength;
  const resource = performance
    .getEntriesByName(location.origin + "/api")
    .at(-1);
  if (resource) {
    m.transfer = resource.transferSize;
    m.download = resource.responseEnd - resource.responseStart;
    m.connect = resource.connectEnd - resource.connectStart;
  }
  if (!r.ok) throw Error("conflict");
  const [q, c, s] = r.headers
    .get("X-Phases")
    .split(",")
    .map((x) => Number(x) / 1e6);
  Object.assign(m, {
    queue: q,
    native: c,
    serialize: s,
    transport: m.wait - q - c - s,
  });
  const t = now();
  const d = JSON.parse(new TextDecoder().decode(buf));
  m.decode = now() - t;
  if (d.op !== id || d.projection !== info.projection) throw Error("identity");
  if (action !== "new") {
    if (
      action === "sync" &&
      (d.revision < state.revision || d.snapshot < state.snapshot)
    )
      throw Error("old sync");
    if (d.session !== state.session) throw Error("session");
    if (
      action !== "sync" &&
      (d.snapshot !== state.snapshot + (action === "rotate" ? 1 : 0) ||
        d.base !== state.revision ||
        d.revision !== d.base + (action === "inspect" ? 0 : 1))
    )
      throw Error("revision");
  }
  if (["new", "sync", "rotate"].includes(action) && !d.full)
    throw Error("missing snapshot");
  return d;
}
function replace(d, m, initial) {
  const t = now();
  apply(d);
  state = lab.state = {
    projection: d.projection,
    snapshot: d.snapshot,
    session: d.session,
    revision: d.revision,
    filter: d.filter,
  };
  el("filters").value = d.filter;
  m.mutate = now() - t;
  m.count = nodes.size;
  m.links = edges.size;
  m.upsert = d.edges.length;
  m.removed = d.unlink.length;
  update(d, m, layout, initial, detail);
}
async function paint(m) {
  if (layout === "model") {
    m.model = now() - m.t;
    return;
  }
  const a = now();
  await new Promise((resolve) => {
    cy.one("render", resolve);
    cy.forceRender();
  });
  m.draw = now() - a;
  m.complete = now() - m.t;
  m.correct = (await frame()) - m.t;
  m.stable = m.correct;
}
async function execute(action, x, y, m) {
  let d;
  if (action === "cut" || action === "hot") {
    local(action);
    d = {
      ...state,
      full: false,
      nodes: [],
      edges: Array.from(edges.values()),
      drop: [],
      unlink: [],
      size: [nodes.size, edges.size],
    };
  } else {
    if (action === "filter" && [3, 5, 8].includes(x)) {
      el("filters").value = state.filter;
      status("Outside projection coverage");
      m.denied = true;
      await frame();
      return;
    }
    if (action === "toggle") m.kind = nodes.get(x)?.[3] ? "close" : "open";
    const hit = action === "toggle" && cache.lookup(x);
    if (action === "filter" && mode === "hybrid" && info.fixture) {
      d = refine(info.fixture, state, x, m);
      cache.pending.length = 0;
      cache.pending.push({ x, filter: true });
      m.bytes = 0;
      m.local = true;
    } else if (hit) {
      m.hit = true;
      m.bytes = 0;
      d = { ...state, ...hit, full: false };
    } else {
      // The server revision remains authoritative. Adjacent inverse pairs
      // cancel. Replay any remaining path before asking about new territory.
      if (cache.pending.length) {
        const t = now();
        m.extraRequests = cache.pending.length;
        m.extraBytes = 0;
        for (const step of cache.pending) {
          const res = { t: now() };
          const ack = await request(
            step.filter ? "filter" : "toggle",
            step.x,
            0,
            res,
          );
          state.revision = ack.revision;
          m.extraBytes += res.bytes;
        }
        m.reconcile = now() - t;
        cache.pending.length = 0;
      }
      d = await request(action, x, y, m);
      if (action === "toggle" && !d.full) cache.remember(x, d);
      if (d.full || action === "filter") {
        m.invalidated = cache.bytes > 0;
        cache.clear();
      }
    }
    if (action !== "filter" && action !== "inspect") invalidate();
    m.historyBytes = cache.bytes;
    m.pending = cache.pending.length;
    if (action === "inspect") {
      const [, , n, sum] = edges.get(key([x, y]));
      el("detail").textContent =
        "Link " +
        x +
        " ↔ " +
        y +
        "\n" +
        n +
        " records · traffic " +
        sum +
        "\nIDs  " +
        d.ids.join(", ");
      lab.ids = d.ids;
      status("Inspected");
      m.correct = (await frame()) - m.t;
      return;
    }
  }
  replace(d, m, action === "new");
  status(
    (m.local
      ? "Local selection · base r"
      : m.hit
        ? "Local history · base r"
        : "Synced · r") + d.revision,
  );
  await paint(m);
}
function run(action, x = 0, y = 0) {
  const t = now();
  const m = { action, x, t: input || t, event: t - (input || t), mode, layout };
  input = 0;
  lab.busy++;
  status("Updating…", true);
  frame()
    .then(() => frame())
    .then((t) => (m.feedback = t - m.t));
  chain = chain.then(async () => {
    try {
      await execute(action, x, y, m);
    } catch (e) {
      m.error = e.message;
      cache.clear();
      invalidate();
      try {
        const res = { t: now() };
        replace(await request("sync", 0, 0, res), res, false);
        await paint(res);
        m.recovered = true;
        status("Resynchronized");
      } catch {
        status("Offline · retry Sync");
        if (lab.errors.length < 64) lab.errors.push(e.message);
      }
    }
    m.end = now() - m.t;
    const frames = lab.frames.filter((t) => t >= m.t - 17 && t <= m.t + m.end);
    m.gaps = frames.slice(1).map((t, i) => t - frames[i]);
    m.tasks = lab.long
      .filter(([t, d]) => t + d > m.t && t < m.t + m.end)
      .map((x) => x[1]);
    m.revision = state?.revision;
    lab.log.push(m);
    if (lab.log.length > 256) lab.log.shift();
    el("timing").textContent =
      Math.round(m.correct ?? m.end) +
      " ms · " +
      (m.bytes ?? 0).toLocaleString() +
      " B";
    lab.busy--;
    lab.done++;
  });
  return chain;
}
lab.run = run;
lab.check = () => {
  if (layout !== "model") {
    if (cy.nodes().length !== nodes.size || cy.edges().length !== edges.size)
      throw Error("renderer size");
    for (const [x, p, , o] of nodes.values()) {
      const n = cy.$id("n" + x);
      if (
        !n.length ||
        n.isParent() !== !!o ||
        (x !== p && n.parent().id() !== "n" + p)
      )
        throw Error("node " + x);
    }
    for (const [id, [a, b, n, sum, d]] of edges) {
      const e = cy.$id(id);
      if (
        !e.length ||
        e.source().id() !== "n" + a ||
        e.target().id() !== "n" + b ||
        e.hasClass("lifted") !== !!d ||
        e.data("sum") !== sum ||
        e.data("count") !== n
      )
        throw Error("link " + id);
    }
  }
  return [...edges.values()].reduce(
    (acc, v) => [acc[0] + v[2], acc[1] + v[3]],
    [0, 0],
  );
};
// This path runs only in small correctness checks, outside interaction timers.
lab.reference = (closed, filter) => {
  const { parents, rows } = info.fixture;
  const graph = {
    nodes: parents.map((p, i) => ({
      id: String(i),
      parent: i === p ? null : String(p),
    })),
    edges: rows.map(([a, b], i) => ({
      id: String(i),
      a: String(a),
      b: String(b),
    })),
  };
  const hidden = new Set();
  rows.forEach(([, , , , kind, score, age, a, b], i) => {
    const test =
      filter === 9 ||
      (filter === 7
        ? kind === 1 && age < 7
        : kind === 2 &&
          score >= (filter === 1 ? 950 : filter === 2 ? 700 : 900) &&
          age < (filter === 4 ? 14 : 7) &&
          (filter !== 6 || a !== b));
    if (!test) hidden.add(String(i));
  });
  const v = computeVisibility(
    graph,
    new Set(closed.map(String)),
    new Set(),
    hidden,
  );
  const want = new Map();
  const add = (a, b, d, ids) => {
    const e = [Math.min(a, b), Math.max(a, b), 0, 0, d];
    const k = key(e),
      r = want.get(k) || e;
    for (const i of ids) {
      r[2]++;
      r[3] += rows[i][2];
    }
    want.set(k, r);
  };
  for (const e of graph.edges)
    if (!v.hiddenEdgeIds.has(e.id)) add(e.a, e.b, 0, [e.id]);
  for (const e of v.liftedEdges) add(e.a, e.b, 1, e.underlyingCanonicalIds);
  for (const i of parents.keys()) {
    if (nodes.has(i) === v.hiddenIds.has(String(i)))
      throw Error("visible " + i);
    if (
      nodes.has(i) &&
      parents.some((q, j) => q === i && j !== i) &&
      nodes.get(i)[3] !== Number(!closed.includes(i))
    )
      throw Error("open " + i);
  }
  if (want.size !== edges.size || state.filter !== filter)
    throw Error("oracle size");
  for (const [k, v] of want)
    if (String(edges.get(k)) !== String(v)) throw Error("oracle " + k);
  lab.check();
};
async function start() {
  info = lab.info = await (
    await fetch("/api", { method: "POST", body: "info" })
  ).json();
  el("project").textContent = {
    small: "Commerce",
    typical: "Platform",
    software: "Repositories",
    uniform: "Stress replay",
    wide: "Service mesh",
  }[info.projection];
  el("filters").disabled = !info.fixture;
  el("badge").textContent =
    (params.get("note") || mode) +
    "  ·  " +
    info.edges.toLocaleString() +
    " records";
  install(run);
  for (const id of ["cut", "hot", "sync"]) el(id).onclick = () => run(id);
  el("filters").onchange = (e) => run("filter", +e.target.value);
  el("next").onclick = () =>
    run("toggle", info.trace[step++ % info.trace.length]);
  await run("new");
  lab.start = now();
}
start();
if (params.has("kernel"))
  lab.compare = async () => (await import("./kernel.mts")).compare();
