// Split one tsconfig into N tsconfigs with explicit file lists, so that
// scip-typescript can index a project too large for one process.
//
//   node split_tsconfig.mjs <tsconfig.json> <chunks>
//
// Writes <dir>/tsconfig.scip-<i>.json next to the original. Declaration
// files stay in every chunk because they carry ambient types.
import console from "node:console";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
const ts = createRequire(import.meta.url)("typescript");
const [config, chunksArg] = process.argv.slice(2);
const dir = path.dirname(path.resolve(config));
const parsed = ts.parseJsonConfigFileContent(ts.readConfigFile(config, ts.sys.readFile).config, ts.sys, dir);
const rel = parsed.fileNames.map((f) => path.relative(dir, f)).sort();
const ambient = rel.filter((f) => f.endsWith(".d.ts"));
const sources = rel.filter((f) => !f.endsWith(".d.ts"));
const chunks = Number(chunksArg);
const per = Math.ceil(sources.length / chunks);
for (let i = 0; i < chunks; i++) {
  const files = [...ambient, ...sources.slice(i * per, (i + 1) * per)];
  const out = path.join(dir, `tsconfig.scip-${i}.json`);
  fs.writeFileSync(out, JSON.stringify({ extends: "./" + path.basename(config), include: [], files }, null, 1));
  console.log(out, files.length);
}
console.log(`roots ${rel.length}, ambient ${ambient.length}`);
