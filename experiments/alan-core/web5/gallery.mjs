import { server, open, interact, network } from "./runner.mjs";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import process from "node:process";
import { Buffer } from "node:buffer";
import { gzipSync } from "node:zlib";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import console from "node:console";
const path = "data5a/gallery";
fs.mkdirSync(path, { recursive: true });
const shot = (p, name) => p.screenshot({ path: path + "/" + name + ".png" });
async function record(c, name) {
  const dir = fs.mkdtempSync("target/movie-");
  const frames = [];
  c.on("Page.screencastFrame", (e) => {
    c.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(
      () => {},
    );
    const file = frames.length + ".jpg";
    fs.writeFileSync(dir + "/" + file, Buffer.from(e.data, "base64"));
    frames.push({ file, t: e.metadata.timestamp });
  });
  await c.send("Page.startScreencast", {
    format: "jpeg",
    quality: 90,
    everyNthFrame: 1,
  });
  return async () => {
    await c.send("Page.stopScreencast");
    const end = Date.now() / 1000;
    // Frame delivery is irregular. Hold the most recent image at each
    // wall-clock tick, including idle intervals. Hard links avoid copying.
    let index = 0;
    const ticks = Math.ceil(20 * (end - frames[0].t));
    for (let i = 0; i < ticks; i++) {
      const time = frames[0].t + i / 20;
      while (index + 1 < frames.length && frames[index + 1].t <= time) index++;
      fs.linkSync(dir + "/" + frames[index].file, dir + "/tick" + i + ".jpg");
    }
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-y",
      "-framerate",
      "20",
      "-i",
      dir + "/tick%d.jpg",
      "-vf",
      "format=yuv420p",
      "-c:v",
      "libx264",
      "-threads",
      "2",
      "-crf",
      "23",
      "-movflags",
      "+faststart",
      path + "/" + name + ".mp4",
    ]);
    console.log(name, frames.length, end - frames[0].t);
    fs.rmSync(dir, { recursive: true });
  };
}
const node = (x) => '[data-id="' + x + '"]';
async function click(p, s) {
  const target = typeof s === "number" ? "#filters" : s;
  const box = await p.locator(target).boundingBox();
  await p.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.52, {
    steps: 10,
  });
  await sleep(120);
  const m = await interact(p, s);
  assert(!m.error);
  return m;
}
async function clip(b, name, rtt, mode, sequence) {
  const { ctx, p, c } = await open(
    b,
    "record&mode=" +
      mode +
      "&note=" +
      encodeURIComponent(mode + "  ·  " + rtt + " ms RTT setting"),
  );
  await network(c, rtt);
  const stop = await record(c, name);
  await p.mouse.move(400, 200);
  const started = Date.now();
  await sleep(1100);
  for (const x of sequence) {
    await click(p, x);
    await sleep(1100);
  }
  await sleep(Math.max(1200, 16500 - (Date.now() - started)));
  await stop();
  await ctx.close();
}
async function trace(b) {
  const { p, c, ctx } = await open(b);
  const chunks = [];
  c.on("Tracing.dataCollected", (e) => chunks.push(...e.value));
  await c.send("Tracing.start", {
    categories: "devtools.timeline,blink.user_timing,loading",
    options: "record-as-much-as-possible",
  });
  await network(c, 20);
  await interact(p, node(0));
  await interact(p, node(1));
  const done = new Promise((r) => c.once("Tracing.tracingComplete", r));
  await c.send("Tracing.end");
  await done;
  fs.writeFileSync(
    "data5a/trace.json.gz",
    gzipSync(JSON.stringify({ traceEvents: chunks })),
  );
  await ctx.close();
}
if (process.argv[2] !== "history") {
  if (process.argv[2] !== "remaining")
    await server("small", async (b) => {
      const { p, ctx } = await open(
        b,
        "record&note=Commerce%20%20%C2%B7%20%20Snapshot%20V",
      );
      await shot(p, "initial");
      await interact(p, node(0));
      await interact(p, node(1));
      await interact(p, node(5));
      await shot(p, "expanded");
      for (const [i, n] of [
        [6, "teams"],
        [1, "narrow"],
        [2, "broad"],
      ]) {
        await interact(p, i);
        await shot(p, n);
      }
      await interact(p, 0);
      await interact(p, node(0));
      await interact(p, node(0));
      await shot(p, "restored");
      await ctx.close();
      await trace(b);
      for (const rtt of [20, 100])
        await clip(b, "remote" + rtt, rtt, "delta", [
          node(0),
          node(1),
          node(5),
          "#hot",
          node(15),
          node(5),
          node(1),
          node(0),
        ]);
      await clip(b, "filters", 50, "delta", [
        node(0),
        node(5),
        1,
        0,
        2,
        3,
        6,
        7,
        9,
        0,
      ]);
    });
  await server("wide", async (b) => {
    const { p, ctx } = await open(b, "note=160%20containers");
    await interact(p);
    await shot(p, "wide");
    await ctx.close();
    await clip(b, "stress", 20, "delta", [
      "#next",
      "#hot",
      "#next",
      "#next",
      "#hot",
      "#next",
    ]);
  });
}
if (process.argv[2] !== "primary")
  await server("small", (b) =>
    clip(b, "history", 100, "history", [
      node(0),
      node(1),
      node(1),
      node(0),
      node(0),
      node(1),
      node(1),
      node(0),
    ]),
  );

if (!process.argv[2] || process.argv[2] === "remaining")
  await server("software", async (b) => {
    const { p, ctx, c } = await open(
      b,
      "note=10M%20leaves%20%C2%B7%2020%20ms%20setting",
    );
    await network(c, 20);
    await interact(p);
    await shot(p, "software");
    await ctx.close();
  });
