# ALAN browser benchmark

Playwright driving headless Chromium against a **production build** of the
app. It is run by hand. It is not part of `npm test` and not part of CI:
timings on shared runners are noise, and everything CI needs to assert is
covered by deterministic work-counter tests in `src/` (see
DEVELOPPER.md §14).

- [BASELINE.md](BASELINE.md) — what the original renderer does on one
  toggle, what depended on hidden elements being in Cytoscape, the feature
  list, and the measurements taken before anything was changed.
- [RESULTS.md](RESULTS.md) — the original renderer (A), visible-only (B)
  and visible-only incremental (C) on the same inputs.
- `results/*.json` — raw output of every run quoted in those two files.
  `A` is the original renderer, `B` visible-only, `C` incremental;
  `Cnb` and `Cpa` are C without `cy.batch` and with one `add` per
  element; `D` is C plus a throw-away prototype of skipping the style
  pipeline, since removed; `E` is the version of that change that
  shipped, and `C-ref` is C measured again on E's machine
  (RESULTS.md §11); `F` is E plus the memoised data table
  (RESULTS.md §12); `G` is that plus the packed layout of large graphs
  (RESULTS.md §13).

## Running it

Playwright and a Chromium for it are **not** dependencies of the app and
are not installed by `npm ci`. Install them once, outside `package.json`
(the recorded runs used Playwright 1.63 with Chromium 159):

```sh
npm install --no-save playwright
npx playwright install chromium
```

Node 22.18 or later is needed: the fixtures are built by importing the
app's TypeScript sources directly.

```sh
npm ci
npm run build                                   # the build under test → dist/
node bench/run.mjs --dist dist --label mine     # → bench/results/mine.json
node bench/report.mjs mine                      # tables on stdout
```

Useful options of `run.mjs`:

| Option | Meaning |
| --- | --- |
| `--only a,b` | Fixtures by name (`vscode-10k`, `hidden-500`, `delta`, `case-l`) or by family (`hidden`, `visible`, `example`) |
| `--max-nodes N` | Skip fixtures with more canonical nodes |
| `--cycles N` | Repeat each fixture's trace N times |
| `--steps N` | Use only the first N steps of each trace (once). The original renderer needs this on the large fixtures: one step takes it tens of seconds |
| `--merge` | Keep the fixtures already in the output file that this run does not repeat |
| `--shots dir` | Save a screenshot of the 10k sample with the first eight containers of its trace open |
| `--verbose` | Log the load and every step as it happens |
| `--gpu` | Do not pass `--disable-gpu` to Chromium |

To compare revisions, build each one into its own directory
(`npx vite build --outDir /somewhere/else`) from a checkout or a
`git worktree`, and run the **current** `bench/run.mjs` against each. The
harness does not depend on the app's internals, only on its DOM.

### The instrumented build

```sh
ALAN_ROOT=<checkout> npx vite build --config bench/vite.bench.config.mjs --outDir <dir>
```

Same sources, plugins and minification as `npm run build`, plus a
build-time transform ([vite.bench.config.mjs](vite.bench.config.mjs)) that
wraps a few exported functions with timers and puts the tree and table
panels inside React `<Profiler>`s (with `react-dom/profiling`). Nothing
under `src/` contains benchmark code. Headline numbers come from the
unmodified build; the instrumented build is only used to split the time
into phases.

Other scripts:

- `node bench/features.mjs --dist <dir> --label <name>` — a checklist of
  the app's features driven with real mouse and keyboard input (not a
  benchmark). See BASELINE.md §3. Its last section imports
  `fixtures/vscode-10k.csv` through the CSV dialog, the way a user does.
  The timing harness does not: it loads saved sessions that carry
  positions of their own, so it cannot see what a fresh import looks
  like.
- `node bench/micro.mjs` — headless micro-benchmark of alternative ways
  to do the same Cytoscape mutation (see RESULTS.md).

## What is measured

One **interaction** is one real mouse click (`mousedown` + `mouseup` sent
by Playwright) on a tree chevron, which toggles one container. Before the
click the mouse is moved onto the chevron and the page is left to settle,
so the render caused by the hover is not part of the sample.

The page is observed by [lib/probe.js](lib/probe.js), injected before the
app loads. It finds the Cytoscape instance through the reference Cytoscape
leaves on its own container element, and wraps that instance's public
mutator methods. It does not touch the app.

| Field | Build | Meaning |
| --- | --- | --- |
| `correct` | both | **Input to correct frame.** From the `timeStamp` of the gesture's last `mouseup` to the first animation-frame callback that runs after (a) the first Cytoscape `render` event following the last Cytoscape mutation and (b) the last DOM mutation. The canvas has been redrawn with the final state and React has committed. It is a proxy: there is no physical display timestamp |
| `stable` | both | The same, but after the *last* Cytoscape `render` event of the interaction (Cytoscape may redraw again to refine cached textures) |
| `cyCalls` | both | Calls to Cytoscape mutators: `add`, `remove`, `move`, `data(k, v)`, `removeData`, `style(k, v)`, `removeStyle`, `position(p)`, `addClass`, `removeClass`, `select`, `unselect`, … Getters are not counted. Calls made by Cytoscape inside another mutator are not counted twice |
| `cyWrites` | both | Elements those calls were applied to. `cy.nodes().removeClass(x)` on 10,000 nodes is 1 call and 10,000 writes |
| `cyMs` | both | Time inside those calls |
| `frameWorkMs` | both | Time inside animation-frame callbacks. Cytoscape recalculates styles and draws there |
| `drawMs` | both | The part of `frameWorkMs` inside Cytoscape's canvas `render()` |
| `longTaskMs` | both | Sum of long tasks (over 50 ms) reported by the browser |
| `browserScriptMs`, `browserStyleMs`, `browserLayoutMs`, `browserTaskMs` | both | Chromium's own accounting of the page's main thread during the interaction (CDP `Performance.getMetrics`): JavaScript, CSS style recalculation, layout, and all tasks. Canvas drawing done by Cytoscape counts as JavaScript |
| `domMutations` | both | MutationObserver records on `document.body` |
| `stylePipeline` | instrumented | Time in `runStylePipeline` |
| `visibility` | instrumented | Time in `computeVisibility` |
| `deriveVisible` | instrumented | Time in `buildVisibleGraph` (includes `visibility`). Absent for the original renderer |
| `renderGraph` | instrumented | Time in `renderGraph`, everything included |
| `cyMsInRender` | instrumented | **Cytoscape mutation**: the part of `cyMs` spent inside `renderGraph` |
| `reconcile` | instrumented | **Renderer reconciliation**: `renderGraph` minus `deriveVisible` (or `visibility`) minus `cyMsInRender` — the renderer's own loops and comparisons |
| `renderCalls`, `pipelineCalls` | instrumented | How many times one interaction ran `renderGraph` / `runStylePipeline` |
| `reactApp` | instrumented | React render-phase time of the whole app (`actualDuration` summed over the commits of the interaction) |
| `reactTree`, `reactTable` | instrumented | The same for the tree panel and the data table |

The canvas after every step of the first cycle is recorded as a hash
(`snapshotHashes`), so runs of different renderers can be compared
element for element; the full snapshots are written to `bench/out/`.

Percentiles are nearest rank over the samples of one run. `n` is the
sample count. Each JSON also records the browser version, viewport,
device scale factor and the WebGL renderer string.

**Rendering is not hardware accelerated** in the recorded runs: headless
Chromium with `--disable-gpu`, WebGL reporting SwiftShader. Cytoscape
draws on a 2D canvas, which is rasterised on the CPU in this setup.
Numbers on a desktop GPU will differ; nothing here measures that.

The recorded runs were made on a 4-CPU Linux container. The original
renderer and the new builds were measured at the same time, each pinned
to its own pair of cores (`taskset`); the two do not share a core but do
share memory and cache.

The probe adds a little overhead to every Cytoscape mutator call (two
clock reads). At 130,000 calls per toggle that is measurable but small
next to the seconds being measured; for the visible-only renderers the
call counts are too low for it to matter.

## Fixtures

All large fixtures are **saved sessions** (`.buda.zip`) written by
[lib/fixtures.mjs](lib/fixtures.mjs), so they open in the collapse state
stored in the file. That keeps the comparison fair — the state is not
chosen by the code under test — and never enters the fully expanded
state, which is a known multi-minute failure of the original renderer.
Fixtures carry a packed layout, and the harness fits the viewport to the
visible elements once after loading. Only containers that are open in
some state of the benchmark get room for their children; every other
container is one cell with its hidden subtree stacked at the centre. So
what is drawn, and at what zoom, does not depend on how much is hidden.

| Fixture | Source | What it is |
| --- | --- | --- |
| `example-airline`, `case-l` | `example-airline.csv`, `case-l-visual-leaves.csv` in the repository root | The app's own small examples, imported through the real CSV dialog. 21 and 4 nodes |
| `vscode-10k` | [fixtures/vscode-10k.csv](fixtures/vscode-10k.csv) | 10,203 nodes, 23,528 edges, 13 hierarchy levels. Opens on the collapsed overview: the chain `vscode / src / vs / workbench / contrib / chat / browser` opened, its three children collapsed (10 nodes, 3 edges). The trace opens 16 containers — steps 7 to 22 of the research trace — reaching 318 nodes and 589 edges, then closes them in reverse. With `--steps 8` it stops at 233 nodes and 462 edges |
| `hidden-<m>` | [lib/synthetic.mjs](lib/synthetic.mjs) `hiddenGrowth` | The **same visible graph** (140 nodes, 460 edges, same positions, same zoom) over a hidden graph of 340, 1,140, 3,140, 10,140, 30,140 and 100,140 nodes. The trace collapses and re-expands ten groups (6 nodes and about 40 edges each) |
| `visible-<j>` | `visibleGrowth` | **One canonical graph** (11,005 nodes, 5,000 edges) in five collapse states showing 35/100, 105/500, 305/1,000, 655/3,500 and 1,005/5,000 nodes/edges (the five stage boxes included). The trace opens and closes ten units: +10 leaves each, the same change in every state |
| `delta-<k>` | `visibleGrowth` | The same graph with everything on show (1,005 / 5,000). The trace collapses and re-expands **one whole stage**, so the size of the change varies (30 to 350 units, 100 to 2,500 edges) while the visible graph stays large |

### Provenance

- `fixtures/vscode-10k.csv` and `fixtures/vscode-10k.trace.txt` are copied
  unchanged from `experiments/alan-core/real/sample/` at commit `7ddb868`
  of the `research/real-dataset` branch. The CSV is a subset of a
  definition/reference graph extracted from
  [microsoft/vscode](https://github.com/microsoft/vscode) (MIT licence,
  © Microsoft Corporation) at commit `f5b2b95f`: three directories of
  `src/vs/workbench/contrib/chat/browser`. It contains identifiers and
  file paths, no source code. How it was produced is described in
  `experiments/alan-core/REPORT-5B.md` on that branch.
- `lib/ts-resolve.mjs` is copied unchanged from
  `experiments/alan-core/real/ts-resolve.mjs` at the same commit. It lets
  Node import the app's TypeScript sources so fixtures are built with the
  app's own projection code.
- Everything else in `bench/` was written for this benchmark. The frame
  proxy (first animation frame after Cytoscape's `render` event) follows
  the idea used by `experiments/alan-core/web5/` on that branch; no code
  was copied from it.

`bench/out/` (generated fixtures) is ignored by git.
