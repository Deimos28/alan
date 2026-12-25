// Instrumented benchmark build.
//
// Same plugins, same minification and the same sources as `npm run build`,
// plus a transform that exists only here:
//   * a handful of exported app functions are wrapped with
//     globalThis.__benchWrap (defined by bench/lib/probe.js) so the runner
//     can time them;
//   * the tree and table panels are wrapped in a React <Profiler>, and
//     react-dom is swapped for its profiling build so the Profiler reports
//     in production mode.
// Nothing under src/ knows about any of this. Use it for the per-phase
// breakdown; headline timings come from the unmodified `npm run build`.
//
//   ALAN_ROOT=<checkout> npx vite build --config bench/vite.bench.config.mjs --outDir <dir>
import path from "node:path";
import process from "node:process";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const root = path.resolve(process.env.ALAN_ROOT ?? ".");

/** file (relative to src/) -> exported function names to time. Names that a
 *  given revision does not export are skipped, so one config serves every
 *  renderer generation. */
const TIMED = {
  "pipeline.ts": ["runStylePipeline"],
  "visibility.ts": ["computeVisibility"],
  "visibleGraph.ts": ["buildVisibleGraph"],
  "renderer.ts": ["renderGraph", "applyRuleHighlight"],
};
/** file -> Profiler id for its default-exported component. */
const PROFILED = { "App.tsx": "app", "SidePanel.tsx": "tree", "TableView.tsx": "table" };

function instrument() {
  return {
    name: "alan-bench-instrument",
    enforce: "pre",
    transform(code, id) {
      const file = id.split("?")[0];
      if (!file.startsWith(path.join(root, "src") + path.sep)) return null;
      const rel = path.relative(path.join(root, "src"), file);
      let out = code;
      for (const name of TIMED[rel] ?? []) {
        const decl = `export function ${name}(`;
        if (!out.includes(decl)) continue;
        out = out.replace(decl, `function ${name}__impl(`) +
          `\nexport const ${name} = (globalThis.__benchWrap ?? ((_n, f) => f))(${JSON.stringify(name)}, ${name}__impl);\n`;
      }
      const profilerId = PROFILED[rel];
      if (profilerId) {
        const m = out.match(/export default function (\w+)\(/);
        // A component exported by name (`export default TableView;`), as a
        // memo component has to be. The Profiler goes outside the memo, so
        // a render the memo skips is reported with a duration of about
        // zero, not left out.
        const named = m ? null : out.match(/export default (\w+);/);
        if (m) {
          out = out.replace(m[0], `function ${m[1]}__impl(`) +
            `\nimport { Profiler as __BenchProfiler, createElement as __benchCreate } from "react";\n` +
            `export default function ${m[1]}(props) {\n` +
            `  return __benchCreate(__BenchProfiler, { id: ${JSON.stringify(profilerId)}, onRender: globalThis.__benchReact ?? (() => {}) }, __benchCreate(${m[1]}__impl, props));\n}\n`;
        } else if (named) {
          out = out.replace(named[0], `const ${named[1]}__impl = ${named[1]};`) +
            `\nimport { Profiler as __BenchProfiler, createElement as __benchCreate } from "react";\n` +
            `export default function ${named[1]}__profiled(props) {\n` +
            `  return __benchCreate(__BenchProfiler, { id: ${JSON.stringify(profilerId)}, onRender: globalThis.__benchReact ?? (() => {}) }, __benchCreate(${named[1]}__impl, props));\n}\n`;
        } else {
          // Fail the build: a silently missing Profiler reads as "this
          // panel never rendered" in the report.
          throw new Error(`bench: no default-exported component found to profile in ${rel}`);
        }
      }
      return out === code ? null : { code: out, map: null };
    },
  };
}

export default defineConfig({
  root,
  base: "./",
  plugins: [instrument(), react(), tailwindcss()],
  resolve: { alias: { "react-dom/client": "react-dom/profiling" } },
});
