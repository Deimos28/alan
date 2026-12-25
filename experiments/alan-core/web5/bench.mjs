import { server, open, network, check, last, interact } from "./runner.mjs";
import fs from "node:fs";
import process from "node:process";
import assert from "node:assert/strict";
import console from "node:console";
import { setTimeout as sleep } from "node:timers/promises";
const suite = process.argv[2] || "short";
const file = process.argv[3] || "data5a/" + suite + ".jsonl";
fs.writeFileSync(file, "");
const write = (r) =>
  fs.appendFileSync(
    file,
    JSON.stringify(r, (_, v) =>
      typeof v === "number" ? Math.round(v * 1e5) / 1e5 : v,
    ) + "\n",
  );
const read = (p) => fs.readFileSync(p, "utf8");
const pressure = (pid) => ({
  rss: +read("/proc/" + pid + "/status").match(/VmRSS:\s+(\d+)/)[1] * 1024,
  memory: +read("/sys/fs/cgroup/memory.current"),
  cpu: +read("/sys/fs/cgroup/cpu.stat").match(/usage_usec (\d+)/)[1],
  stamp: Date.now(),
});
async function run(kind, plans) {
  await server(kind, async (b, pid, build) => {
    write({
      type: "server",
      kind,
      build,
      browser: b.version(),
      ...pressure(pid),
    });
    for (const [
      mode,
      steps,
      rtt = 0,
      mbps = 100,
      rep = 1,
      layout = "preset",
      light = false,
    ] of plans) {
      const spec = { kind, mode, rtt, mbps, rep, layout, light };
      console.log(spec.kind, mode, steps, rtt, mbps, rep, layout);
      const { ctx, p, c } = await open(
        b,
        "mode=" + mode + "&layout=" + layout + (light ? "&light" : ""),
      );
      const first = await last(p);
      const start = await p.evaluate(() => ({
        app: globalThis.lab.start,
        entries: globalThis.performance
          .getEntriesByType("navigation")[0]
          .toJSON(),
        ua: globalThis.navigator.userAgent,
        dpr: globalThis.devicePixelRatio,
      }));
      write({ ...spec, type: "start", first, start, ...pressure(pid) });
      await network(c, rtt, mbps);
      const ping = async () =>
        p.evaluate(async () => {
          const t = globalThis.performance.now();
          await (await globalThis.fetch("/ping")).text();
          return globalThis.performance.now() - t;
        });
      const closed = await c
        .send("Network.closeConnections")
        .then(() => true)
        .catch(() => false);
      const cold = await ping(),
        warm = [];
      for (let i = 0; i < 5; i++) warm.push(await ping());
      write({ ...spec, type: "ping", closed, cold, warm });
      const box = await p.locator("#next").boundingBox();
      const totals = [];
      for (let i = 0; i < steps; i++) {
        const jitter =
          rtt === 51 ? [0, 25, -20, 60, -30, 10, -10, -15][i % 8] : 0;
        if (rtt === 51) await network(c, rtt + jitter, mbps);
        const pos = await p.evaluate(() => globalThis.lab.done);
        await p.mouse.click(box.x + 22, box.y + 13);
        await p.waitForFunction((n) => globalThis.lab.done > n, pos, {
          timeout: 90000,
        });
        const m = await p.evaluate(async () => {
          const l = globalThis.lab,
            m = l.log.at(-1);
          await new globalThis.Promise((resolve) =>
            globalThis.requestAnimationFrame(resolve),
          );
          const f = l.frames.filter(
            (t) => t >= m.t - 20 && t <= m.t + m.end + 20,
          );
          m.gaps = f.slice(1).map((t, i) => t - f[i]);
          m.tasks = l.long
            .filter(([t, d]) => t + d > m.t && t < m.t + m.end)
            .map((x) => x[1]);
          return m;
        });
        const sample = i % 16 === 0 || i === steps - 1;
        const sums = sample ? await check(p) : null;
        if (sample) totals.push(sums);
        write({ ...spec, type: "op", i, jitter, m, sums, ...pressure(pid) });
        assert(!m.error, JSON.stringify(m));
      }
      await sleep(60);
      write({
        ...spec,
        type: "end",
        totals,
        heap: await c.send("Runtime.getHeapUsage"),
      });
      await ctx.close();
    }
  });
}
if (suite === "short")
  await run("typical", [
    ["delta", 8, 20],
    ["full", 4, 20],
  ]);
if (suite === "network") {
  const plans = [];
  for (let rep = 1; rep <= 2; rep++)
    for (const rtt of [0, 20, 50, 100, 200, 51])
      plans.push(["delta", 32, rtt, 100, rep]);
  await run("small", plans);
  plans.length = 0;
  for (const rtt of [0, 20, 100, 200]) plans.push(["delta", 8, rtt, 100, 1]);
  for (const mbps of [100, 20, 5])
    for (const mode of ["full", "delta"]) plans.push([mode, 8, 50, mbps, 3]);
  plans.push(
    ["delta", 8, 0, 100, 4, "grid"],
    ["delta", 8, 0, 100, 5, "preset", true],
  );
  await run("typical", plans);
}
if (suite === "target") {
  await run("software", [
    ["delta", 16, 20],
    ["delta", 16, 50],
    ["full", 8, 20],
  ]);
  await run("uniform", [["delta", 2, 50, 20, 1, "model"]]);
}
if (suite === "history") {
  await run("small", [
    ["undo", 64, 100],
    ["history", 64, 100],
  ]);
  await run("typical", [
    ["history", 8, 20],
    ["delta", 16, 20, 100, 1, "solid"],
  ]);
  await run("uniform", [["history", 2, 50, 20, 1, "model"]]);
}
if (suite === "filters" || suite === "hybrid")
  await server("small", async (b, argumentsPid) => {
    const { p, ctx, c } = await open(
      b,
      suite === "hybrid" ? "mode=hybrid" : "",
    );
    await network(c, 20);
    for (let rep = 1; rep <= 10; rep++) {
      for (const action of [
        1,
        0,
        2,
        3,
        0,
        4,
        5,
        0,
        6,
        0,
        7,
        8,
        0,
        "#cut",
        "#cut",
        "#hot",
        "#hot",
      ]) {
        const m = await interact(p, action);
        write({ type: "filter", action, rep, m, ...pressure(argumentsPid) });
        assert(!m.error);
      }
      await check(p);
    }
    await ctx.close();
  });
if (suite === "controls") {
  await run("typical", [
    ["delta", 8, 20, 100, 6],
    ["delta", 8, 20, 100, 7, "preset", true],
    ["delta", 8, 20, 100, 8, "solid"],
  ]);
  await run("wide", [["delta", 12, 20]]);
}
