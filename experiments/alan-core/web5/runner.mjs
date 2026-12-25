import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import console from "node:console";
const { chromium } = createRequire(import.meta.url)("playwright");
export const origin = "http://127.0.0.1:" + (process.env.ALAN_PORT || 4317);
const base = { viewport: { width: 1160, height: 760 }, deviceScaleFactor: 1 };
export async function server(kind, fn) {
  const s = spawn("target/release/lab5", [kind], {
    stdio: ["ignore", "ignore", "pipe"],
  });
  const start = Date.now();
  let log = "";
  try {
    await new Promise((ok, fail) => {
      s.stderr.on("data", (v) => {
        log += v;
        if (log.includes("ready ")) ok();
      });
      s.on("exit", () => fail(Error(log)));
    });
    await sleep(100);
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
      args: ["--disable-gpu"],
    });
    try {
      await fn(browser, s.pid, { log, elapsed: Date.now() - start });
    } finally {
      await browser.close();
    }
  } finally {
    if (s.exitCode === null && s.signalCode === null) {
      await new Promise((resolve) => {
        s.once("exit", resolve);
        s.kill();
      });
    }
  }
}
export async function open(browser, params = "", opts = {}) {
  const ctx = await browser.newContext({ ...base, ...opts });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.error(e.message, e.stack?.slice(0, 240)));
  const c = await ctx.newCDPSession(p);
  await c.send("Network.enable");
  await p.goto(origin + "/?" + params);
  await p.waitForFunction(() => globalThis.lab?.start, null, {
    timeout: 90000,
  });
  const first = await last(p);
  assert.equal(first.error, undefined, JSON.stringify(first));
  return { p, c, ctx };
}
export const last = (p) => p.evaluate(() => globalThis.lab.log.at(-1));
export async function interact(p, selector = "#next") {
  const before = await p.evaluate(() => globalThis.lab.done);
  if (typeof selector === "number")
    await p.selectOption("#filters", String(selector));
  else await p.locator(selector).click();
  await p.waitForFunction((n) => globalThis.lab.done > n, before, {
    timeout: 60000,
  });
  return last(p);
}
export const check = (p) => p.evaluate(() => globalThis.lab.check());
export async function network(c, latency, mbps = 100) {
  await c.send("Network.emulateNetworkConditions", {
    offline: false,
    latency,
    downloadThroughput: mbps * 125000,
    uploadThroughput: mbps * 125000,
    connectionType: "ethernet",
  });
}
export async function correctness() {
  await server("small", async (b) => {
    for (const mode of ["delta", "full", "undo", "history", "hybrid"]) {
      const { ctx, p } = await open(b, "mode=" + mode);
      const closed = new Set([0, 1, 5, 6, 10, 11, 15, 16, 20, 21, 25, 26]);
      let filter = 0;
      const verify = () =>
        p.evaluate(
          ([closed, filter]) => globalThis.lab.reference(closed, filter),
          [[...closed], filter],
        );
      await verify();
      const point = await p.evaluate(() => {
        const { cy } = globalThis.lab;
        const rect = cy.container().getBoundingClientRect();
        const point = cy.$id("r0-5").renderedMidpoint();
        return [rect.left + point.x, rect.top + point.y];
      });
      await p.mouse.click(...point);
      await p.waitForFunction(() => globalThis.lab.ids?.length === 3);
      assert.deepEqual(
        (await p.evaluate(() => globalThis.lab.ids)).sort((a, b) => a - b),
        [0, 1, 7],
      );
      await verify();
      for (const step of [
        0, 1, 5, 6, 0, 0, 5, 1, 0, 15, 20, 21, 25, 20, 10, 11, 10, 15, 25,
      ]) {
        const r = await interact(p, '[data-id="' + step + '"]');
        assert(!r.error, JSON.stringify(r));
        assert(
          await p.evaluate(
            (x) => globalThis.lab.cy.$id("n" + x).selected(),
            step,
          ),
        );
        if (!closed.delete(step)) closed.add(step);
        await verify();
      }
      for (const i of [1, 0, 2, 3, 0, 4, 5, 6, 7, 8, 9, 0]) {
        const r = await interact(p, i);
        if ([3, 5, 8].includes(i)) assert(r.denied);
        else filter = i;
        await verify();
      }
      for (const [selector, minimum, hot] of [
        ["#cut", 2, false],
        ["#hot", 2, true],
        ["#cut", 1, true],
        ["#hot", 1, false],
      ]) {
        const result = await interact(p, selector);
        assert(!result.error);
        assert(
          await p.evaluate(
            ([minimum, hot]) => {
              const { cy, edges } = globalThis.lab;
              return [...edges].every(([id, [, , count, sum]]) => {
                const e = cy.$id(id);
                return count < minimum
                  ? !e.length
                  : e.length === 1 &&
                      e.hasClass("traffic") === (hot && sum >= 200);
              });
            },
            [minimum, hot],
          ),
        );
      }
      await verify();
      await p.evaluate(() => globalThis.lab.run("inspect", 0, 5));
      assert.deepEqual(
        (await p.evaluate(() => globalThis.lab.ids)).sort((a, b) => a - b),
        [0, 1, 7],
      );
      console.log(mode, await last(p));
      await ctx.close();
    }
  });
}
if (process.argv[1].endsWith("/runner.mjs")) await correctness();
