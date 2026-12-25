import { origin, server, open, interact, network, check } from "./runner.mjs";
import { gzipSync } from "node:zlib";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import fs from "node:fs";
import console from "node:console";
import process from "node:process";
const data = [];
const output = process.env.ALAN_OUTPUT || "data5a";
async function races(b) {
  const { ctx, p, c } = await open(b, "mode=history");
  const step = (x) => interact(p, '[data-id="' + x + '"]');
  const snapshot = () =>
    p.evaluate(
      () =>
        [...globalThis.lab.edges.values()].map(String).sort().join("/") +
        JSON.stringify([...globalThis.lab.nodes.values()].sort()),
    );
  const verify = async (label) => {
    const before = await snapshot();
    await interact(p, "#sync");
    assert.equal(await snapshot(), before, label);
    await check(p);
    data.push({ label, ok: true });
  };
  await network(c, 50);
  const target = await p.locator('[data-id="0"]').boundingBox();
  const beforeClicks = await p.evaluate(() => globalThis.lab.done);
  for (let i = 0; i < 4; i++) await p.mouse.click(target.x + 10, target.y + 10);
  await p.waitForFunction((n) => globalThis.lab.done === n + 4, beforeClicks);
  assert.equal(await p.evaluate(() => globalThis.lab.nodes.get(0)[3]), 0);
  await verify("rapid reversal");
  await p.evaluate(() =>
    globalThis.Promise.all([
      globalThis.lab.run("toggle", 0),
      globalThis.lab.run("toggle", 5),
      globalThis.lab.run("filter", 2),
    ]),
  );
  await verify("two opens then filter");
  await step(0);
  await step(15);
  assert(!(await step(0)).hit);
  await verify("neighbor changed");
  await step(0);
  await interact(p, 1);
  assert(!(await step(0)).hit);
  await verify("selection changed");
  await p.evaluate(() => globalThis.lab.run("rotate"));
  await step(0);
  const change = await p.evaluate(() => globalThis.lab.state.snapshot);
  assert(change > 1);
  await verify("rotation clears history");
  // A committed reply is lost. The automatic sync must recover it once.
  let stale;
  await p.route(
    "**/api",
    async (r) => {
      const response = await r.fetch();
      stale = await response.text();
      await r.abort();
    },
    { times: 1 },
  );
  assert((await step(5)).recovered);
  await verify("lost committed reply");
  for (const label of ["duplicate", "stale after filter"]) {
    if (label.startsWith("stale")) await interact(p, 6);
    const before = await snapshot();
    await p.route(
      "**/api",
      (r) =>
        r.fulfill({
          status: 200,
          body: stale,
          headers: { "X-Phases": "0,0,0" },
        }),
      { times: 1 },
    );
    assert((await step(10)).recovered);
    assert.equal(before, await snapshot());
    data.push({ label, ok: true });
  }
  // Interrupt both the write and automatic recovery before the server.
  await p.route("**/api", (r) => r.abort("internetdisconnected"), { times: 2 });
  assert((await step(10)).error);
  await interact(p, "#sync");
  await step(10);
  await verify("reconnect");
  // Thirteen misses over six branches overflow the twelve transition ring.
  await p.evaluate(() => globalThis.lab.run("rotate"));
  for (const x of [0, 5, 10, 15, 20, 25, 0, 5, 10, 15, 20, 25, 0])
    await step(x);
  for (const x of [0, 25, 20, 15, 10, 5, 0, 25, 20, 15, 10, 5])
    assert((await step(x)).hit);
  const eviction = await step(0);
  assert(!eviction.hit && eviction.extraRequests === 12);
  await verify("evicted transition recomputed");
  const statuses = await p.evaluate(async () => {
    const s = globalThis.lab.state;
    const send = async (op, lag) => {
      await new globalThis.Promise((r) => globalThis.setTimeout(r, lag));
      return (
        await globalThis.fetch("/api", {
          method: "POST",
          body: [
            "toggle",
            op,
            s.projection,
            s.session,
            s.snapshot,
            s.revision,
            0,
            0,
            "delta",
          ].join("/"),
        })
      ).status;
    };
    return globalThis.Promise.all([send(900, 200), send(901, 0)]);
  });
  assert.deepEqual(statuses, [409, 200]);
  data.push({ label: "same base, later operation arrives first", statuses });
  await ctx.close();
}
await server("small", async (b) => {
  await races(b);
  const { ctx, p, c } = await open(b, "mode=history&kernel");
  const kernel = await p.evaluate(() => globalThis.lab.compare());
  fs.writeFileSync(output + "/kernel.json", JSON.stringify(kernel));
  const raw = await p.evaluate(async () => {
    const send = async (body) =>
      (await globalThis.fetch("/api", { method: "POST", body })).text();
    // Capture a snapshot without mutating revision.
    const s = globalThis.lab.state;
    return [
      await send("info"),
      await send(
        [
          "sync",
          900,
          s.projection,
          s.session,
          s.snapshot,
          s.revision,
          0,
          0,
          "full",
        ].join("/"),
      ),
    ];
  });
  data.push({
    label: "fixture and initial bytes",
    sizes: raw.map((s) => [s.length, gzipSync(s).length]),
  });
  const zoom = await p.evaluate(() => globalThis.lab.cy.zoom());
  await p.mouse.move(700, 300);
  await p.mouse.wheel(0, -95);
  await sleep(250);
  assert.notEqual(zoom, await p.evaluate(() => globalThis.lab.cy.zoom()));
  await p.mouse.move(650, 405);
  await p.mouse.down();
  await p.mouse.move(690, 460, { steps: 10 });
  await p.mouse.up();
  data.push({
    label: "pan and zoom",
    camera: await p.evaluate(() => [
      globalThis.lab.cy.pan(),
      globalThis.lab.cy.zoom(),
    ]),
  });
  await network(c, 100);
  const cycles = [];
  for (let i = 0; i < 32; i++) cycles.push(await interact(p, '[data-id="0"]'));
  const flush = await interact(p, "#sync");
  data.push({ label: "same branch 32 times", cycles, flush });
  await network(c, 0);
  const heap = [];
  for (let i = 0; i < 4; i++) {
    await p.evaluate(async () => {
      for (let i = 0; i < 50; i++) await globalThis.lab.run("toggle", 0);
    });
    await c.send("HeapProfiler.collectGarbage");
    heap.push(await c.send("Runtime.getHeapUsage"));
    await check(p);
  }
  data.push({ label: "200 repeated toggles", heap });
  await ctx.close();
  // Fresh, isolated browser contexts. Measure actual connection reuse via CDP.
  for (const delay of [0, 20, 50, 100, 200]) {
    const ctx = await b.newContext(),
      p = await ctx.newPage(),
      c = await ctx.newCDPSession(p);
    await c.send("Network.enable");
    await network(c, delay);
    const records = [];
    c.on("Network.responseReceived", ({ response: r }) => {
      if (r.url.endsWith("/ping"))
        records.push({
          reused: r.connectionReused,
          connect: r.timing.connectEnd - r.timing.connectStart,
          headers: r.timing.receiveHeadersEnd,
        });
    });
    await p.goto(origin + "/ping");
    await p.evaluate(async () => {
      for (let i = 0; i < 4; i++)
        await (await globalThis.fetch("/ping")).text();
    });
    data.push({ label: "connection", delay, records });
    await ctx.close();
  }
});
fs.writeFileSync(output + "/checks.json", JSON.stringify(data, null, 2));
console.log(process.version, "checks", data.length);

// Unshaped loopback control. Node can explicitly disable connection pooling.
// Measure gzip sizes here, never in the browser timing path.
await server("typical", async () => {
  const { default: http } = await import("node:http");
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const { performance } = await import("node:perf_hooks");
  const sample = (pool) =>
    new Promise((resolve, reject) => {
      const start = performance.now();
      let connect = 0;
      const req = http.get(
        origin + "/ping",
        { agent: pool ? agent : false },
        (res) => {
          res.resume();
          res.on("end", () =>
            resolve({
              connect,
              reused: req.reusedSocket,
              total: performance.now() - start,
            }),
          );
        },
      );
      req.on("socket", (sock) => {
        if (sock.connecting)
          sock.once("connect", () => {
            connect = performance.now() - start;
          });
      });
      req.on("error", reject);
    });
  await sample(true);
  const cold = [],
    warm = [];
  for (let i = 0; i < 20; i++) {
    cold.push(await sample(false));
    warm.push(await sample(true));
  }
  assert(cold.every((x) => !x.reused) && warm.every((x) => x.reused));
  agent.destroy();
  const api = async (body) => {
    const res = await globalThis.fetch(origin + "/api", {
      method: "POST",
      body,
    });
    assert(res.ok);
    const text = await res.text();
    return {
      raw: text.length,
      gzip: gzipSync(text).length,
      d: JSON.parse(text),
    };
  };
  const info = await api("info");
  const samples = [];
  for (const mode of ["delta", "full"]) {
    const { d } = await api("new/1");
    for (let i = 0; i < 8; i++) {
      const cmd = [
        "toggle",
        i + 2,
        d.projection,
        d.session,
        d.snapshot,
        i,
        info.d.trace[i],
        0,
        mode,
      ].join("/");
      const { raw, gzip } = await api(cmd);
      samples.push({ mode, i, raw, gzip });
    }
  }
  fs.writeFileSync(
    output + "/transport.json",
    JSON.stringify({ cold, warm, samples }, null, 2),
  );
});
