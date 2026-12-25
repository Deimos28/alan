// Canvas snapshots are large (every visible element at every step), so the
// result files keep one hash per step and the full snapshots go to
// bench/out/, which git ignores.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** Drop what the renderers are allowed to disagree on: where a collapsed
 *  container is drawn. The original renderer leaves it wherever Cytoscape
 *  last drew the compound (state that exists only in Cytoscape); the
 *  visible-only renderer derives it from the canonical graph. */
export function normalise(snapshot, containers) {
  return snapshot.map((el) => {
    const rest = { ...el };
    delete rest.container;
    return el.kind === "node" && containers.has(el.id) ? { ...rest, pos: null } : rest;
  });
}

export const hashSnapshot = (snapshot, containers) =>
  crypto.createHash("sha1").update(JSON.stringify(normalise(snapshot, containers))).digest("hex").slice(0, 16);

export function saveSnapshots(outDir, label, fixture, snapshots) {
  const dir = path.join(outDir, "snapshots", label);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${fixture}.json`), JSON.stringify(snapshots));
}

export function loadSnapshots(outDir, label, fixture) {
  const file = path.join(outDir, "snapshots", label, `${fixture}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
}
