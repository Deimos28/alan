// Page-side probe, injected by Playwright before the app's own scripts.
//
// It observes the app from the outside and changes none of its code:
//   * finds the Cytoscape instance through the registration Cytoscape itself
//     leaves on its container element (container._cyreg.cy);
//   * counts and times every Cytoscape mutation call by wrapping the public
//     mutator methods on that instance's prototypes;
//   * records input events, Cytoscape "render" events, animation frames,
//     DOM mutations and long tasks, from which the runner derives
//     "input to correct frame".
//
// The instrumented benchmark build (bench/vite.bench.config.mjs) additionally
// calls globalThis.__benchWrap around a few app functions and
// globalThis.__benchReact from React <Profiler>s. On the unmodified
// production build those hooks are simply never called.
(() => {
  const now = () => performance.now();
  const B = {
    cy: null,
    win: null,          // the open measurement window, or null
    phaseDepth: {},     // name -> nesting depth of wrapped app functions
    lastActivity: 0,
    rafCount: 0,
  };
  globalThis.__bench = B;

  const newWindow = () => ({
    start: now(),
    inputs: [],          // { type, timeStamp, handled }
    raf: [],             // animation-frame callback times
    renders: [],         // Cytoscape "render" event times
    cyCalls: 0,          // outermost Cytoscape mutator calls
    cyWrites: 0,         // elements those calls were applied to
    cyMs: 0,             // time inside outermost mutator calls
    cyMsInRender: 0,     // ... of which inside the app's renderGraph
    cyByMethod: {},      // method -> { calls, writes, ms }
    lastCyMutation: 0,   // end of the last mutator call that touched >= 1 element
    frameWorkMs: 0,      // time inside animation-frame callbacks (Cytoscape's style recalculation + draw live here)
    drawMs: 0,           // ... of which inside Cytoscape's canvas render()
    domMutations: 0,
    lastDomMutation: 0,
    phases: {},          // wrapped app function -> { calls, ms }
    react: {},           // profiler id -> { commits, ms }
    longTasks: [],
  });

  const touch = () => { B.lastActivity = now(); };

  // ---- wrapped app functions (instrumented build only) -------------------
  globalThis.__benchWrap = (name, fn) => function (...args) {
    const t = now();
    B.phaseDepth[name] = (B.phaseDepth[name] ?? 0) + 1;
    try {
      return fn.apply(this, args);
    } finally {
      B.phaseDepth[name]--;
      const w = B.win;
      if (w) {
        const p = (w.phases[name] ??= { calls: 0, ms: 0 });
        p.calls++;
        p.ms += now() - t;
      }
      touch();
    }
  };
  globalThis.__benchReact = (id, _phase, actualDuration) => {
    const w = B.win;
    if (!w) return;
    const r = (w.react[id] ??= { commits: 0, ms: 0 });
    r.commits++;
    r.ms += actualDuration;
  };

  // ---- Cytoscape mutators ---------------------------------------------------
  let depth = 0;
  const isSetter = {
    data: (a) => a.length >= 2 || (a.length === 1 && typeof a[0] === "object"),
    style: (a) => a.length >= 2 || (a.length === 1 && typeof a[0] === "object"),
    css: (a) => a.length >= 2 || (a.length === 1 && typeof a[0] === "object"),
    position: (a) => a.length >= 2 || (a.length === 1 && typeof a[0] === "object"),
  };
  const patch = (proto, method, countOf) => {
    const orig = proto[method];
    if (typeof orig !== "function" || orig.__bench) return;
    const wrapped = function (...args) {
      const w = B.win;
      if (!w || depth > 0 || (isSetter[method] && !isSetter[method](args))) return orig.apply(this, args);
      let n = countOf(this, args);
      depth++;
      const t = now();
      try {
        const result = orig.apply(this, args);
        // remove() returns everything that went, including the edges and
        // children Cytoscape removed along with the elements it was called on.
        if (method === "remove" && result && typeof result.length === "number") n = result.length;
        return result;
      } finally {
        const dt = now() - t;
        depth--;
        w.cyCalls++;
        w.cyWrites += n;
        w.cyMs += dt;
        if ((B.phaseDepth.renderGraph ?? 0) > 0) w.cyMsInRender += dt;
        const m = (w.cyByMethod[method] ??= { calls: 0, writes: 0, ms: 0 });
        m.calls++;
        m.writes += n;
        m.ms += dt;
        if (n > 0) w.lastCyMutation = now();
        touch();
      }
    };
    wrapped.__bench = true;
    proto[method] = wrapped;
  };
  const attach = (cy) => {
    B.cy = cy;
    const coll = Object.getPrototypeOf(cy.collection());
    for (const m of ["data", "removeData", "style", "css", "removeStyle", "position", "positions",
      "addClass", "removeClass", "toggleClass", "classes", "select", "unselect", "remove", "restore", "move"]) {
      patch(coll, m, (self) => self.length);
    }
    const core = Object.getPrototypeOf(cy);
    patch(core, "add", (_self, args) => (Array.isArray(args[0]) ? args[0].length : args[0] && typeof args[0].length === "number" ? args[0].length : 1));
    patch(core, "remove", (_self, args) => (args[0] && typeof args[0].length === "number" ? args[0].length : 1));
    const renderer = cy.renderer();
    const render = renderer.render;
    renderer.render = function (...args) {
      const t = now();
      try {
        return render.apply(this, args);
      } finally {
        if (B.win) B.win.drawMs += now() - t;
      }
    };
    cy.on("render", () => {
      if (B.win) B.win.renders.push(now());
      touch();
    });
  };
  const findCy = () => {
    const el = document.querySelector('[data-testid="graph-canvas"]');
    const cy = el && el._cyreg && el._cyreg.cy;
    if (cy && cy !== B.cy) attach(cy);
    if (!B.cy) setTimeout(findCy, 5);
  };
  document.addEventListener("DOMContentLoaded", findCy);

  // ---- frames, input, DOM, long tasks --------------------------------------
  const nativeRaf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => nativeRaf((ts) => {
    const t = now();
    try {
      cb(ts);
    } finally {
      if (B.win) B.win.frameWorkMs += now() - t;
    }
  });
  const frame = () => {
    B.rafCount++;
    if (B.win) B.win.raf.push(now());
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  for (const type of ["mousedown", "mouseup", "click", "dblclick", "mousemove", "keydown", "input"]) {
    window.addEventListener(type, (e) => {
      if (B.win) B.win.inputs.push({ type, timeStamp: e.timeStamp, handled: now() });
      touch();
    }, true);
  }

  document.addEventListener("DOMContentLoaded", () => {
    new MutationObserver((records) => {
      if (B.win) {
        B.win.domMutations += records.length;
        B.win.lastDomMutation = now();
      }
      touch();
    }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  });

  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (B.win) B.win.longTasks.push({ start: e.startTime, ms: e.duration });
      }
    }).observe({ entryTypes: ["longtask"] });
  } catch { /* longtask not supported: the field stays empty */ }

  // ---- API used by the runner -------------------------------------------------
  B.open = () => { B.win = newWindow(); touch(); };

  /** Resolve once `frames` consecutive animation frames have passed with no
   *  input, DOM mutation, Cytoscape mutation or Cytoscape render event. */
  B.settle = (frames = 12, timeoutMs = 600000) => new Promise((resolve) => {
    const t0 = now();
    let quiet = 0, mark = B.lastActivity, last = now();
    const tick = () => {
      const t = now();
      // A long gap between frames means the main thread was busy.
      if (B.lastActivity !== mark || t - last > 100) { quiet = 0; mark = B.lastActivity; } else quiet++;
      last = t;
      if (quiet >= frames || t - t0 > timeoutMs) resolve(t - t0 > timeoutMs ? "timeout" : "ok");
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  B.close = () => {
    const w = B.win;
    B.win = null;
    return w;
  };

  B.counts = () => {
    const cy = B.cy;
    if (!cy) return null;
    const visible = cy.elements(":visible");
    return {
      elements: cy.elements().length,
      nodes: cy.nodes().length,
      edges: cy.edges().length,
      visibleNodes: visible.nodes().length,
      visibleEdges: visible.edges().length,
      selected: cy.$(":selected").length,
    };
  };

  /** A canonical description of what is on the canvas, for comparing
   *  renderers: visible elements only, with endpoints, parents, classes,
   *  the style properties the app controls, labels and selection. */
  B.snapshot = () => {
    const cy = B.cy;
    const out = [];
    cy.elements(":visible").forEach((el) => {
      const base = { id: el.id(), selected: el.selected(), label: el.data("label") ?? null };
      if (el.isNode()) {
        const parent = el.parent().filter(":visible");
        const compound = el.children(":visible").length > 0;
        const p = el.position();
        out.push({
          ...base, kind: "node", parent: parent.length ? parent.id() : null, compound,
          color: el.style("background-color"),
          w: compound ? null : el.style("width"), h: compound ? null : el.style("height"),
          pos: compound ? null : { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 },
        });
      } else {
        const ends = [el.source().id(), el.target().id()].sort();
        out.push({
          ...base, kind: "edge", ends, lifted: el.hasClass("lifted"), hetero: el.hasClass("lifted-heterogeneous"),
          lineStyle: el.style("line-style"), color: el.style("line-color"), width: el.style("width"),
        });
      }
    });
    out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return out;
  };
})();
