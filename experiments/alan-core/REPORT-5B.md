# Experiment 5B · One real codebase, end to end

Experiments 5A and 5B ran independently from the same starting revision. [Experiment 5A](REPORT-5A.md) puts the weighted session engine behind a real browser over an emulated network, on synthetic graphs. Its data is in `data5a/`, this report's in `data5b/`. Section "How the two experiments relate" at the end compares them.

## Summary

**ALAN breaks in the renderer long before it breaks in visibility or in any index.** On the graph extracted from `microsoft/vscode`, one toggle through the app's `renderGraph` takes 95 ms at 282 nodes, 1.2 s at 3,152 nodes and 5.2 s at 10,203 nodes (medians, headless Cytoscape in Node). At 102,868 nodes the first render did not finish in ten minutes. A profile at 10k puts 0.4% of that time in `computeVisibility`.

Three more breaks sit behind the renderer, in the order a user would meet them.

1. **The state shown right after an import.** The app shows a fresh import with nothing collapsed. `computeVisibility` in that state takes 0.9 s at 10k and did not finish in ten minutes at 100k. The cause is the shadow test: 27% of real edges touch a container, and each of those is checked against every edge.
2. **Visibility per toggle.** Starting from everything collapsed, `computeVisibility` takes 19 ms at 10k, 618 ms at 100k and 2.2 s on the full graph (medians). It meets the 100 ms budget only at the smallest size.
3. **The CSV format.** A row can only start an edge at its own leaf, so an edge between two containers cannot be written. That loses 41,292 of 1,102,024 extracted pairs (3.7%): 16,770 class to class, 12,411 class to file and 12,111 file to file.

The Rust `range` engine stays under 2 ms per toggle at every size on the same graph and trace. `full` and `csr` are fast per toggle but cannot start: their static shadow pass takes 55 s at 100k and 13 minutes on the full graph.

Real data resembles none of the synthetic distributions. The recommendation is to fix the renderer first: keep only visible elements in Cytoscape and write only what changed.

## What ran

| Step | Tool | Result |
|---|---|---|
| Index this repository | scip-typescript 0.6.2 | 86 files, 6 s |
| Index vscode `src/`, one process | same | Killed by the memory limit at 13.2 GB after 12 minutes, 11,011 of 11,955 files written |
| Index vscode `src/`, three file-list chunks | same, one process per chunk | 11,955 files, 10 minutes in total, largest process 8.5 GB |
| SCIP to definition graph | [scip_to_graph.mjs](real/scip_to_graph.mjs) | 35 s, 1.3 GB |
| Export 10k, 100k, full | [export.mjs](real/export.mjs) | Three ALAN CSVs plus the same graphs as edge lists |
| App code in Node | [bench.mjs](real/bench.mjs) | Import, projection, `computeVisibility`, `renderGraph` |
| Rust engines | [`real` binary](src/bin/real.rs), [loader](src/real.rs) | `full`, `csr`, `range` on the same graph and trace |

vscode is at commit `f5b2b95f` (25 December 2026). Its main project is `src/tsconfig.json`: 11,963 root files and 4.75 million lines of TypeScript. The indexer skipped eight test files above its 1 MB limit. `extensions/`, `build/`, `test/` and the Rust `cli/` are separate projects and were not indexed, so "full graph" means the `src/` project.

The second indexing attempt used the same indexer and the same tsconfig. [split_tsconfig.mjs](real/split_tsconfig.mjs) writes three tsconfigs that extend the original and list a third of the source files each. Declaration files stay in every chunk. The indexer only emits documents for listed files and its symbol names do not depend on the chunk, so the three outputs concatenate into one index. No drop to a smaller repository was needed.

Environment: Linux 6.18 x86-64, 4 CPUs, 16 GiB memory limit shared by all processes, Node 22.24, Rust 1.100.1 release, Cytoscape 3.33 headless with styles enabled. The 10k, 100k and full timings ran with nothing else on the machine, apart from steps that ran into their limit. The four smaller sizes ran next to one other single-threaded process. Each step had a 600 s limit (900 s for 10k). Percentiles are nearest rank over the steps of one run.

Reproduction is in the [README](README.md#experiment-5b). Raw results are in [data5b](data5b/), the 10k sample in [real/sample](real/sample/).

### How the graph is defined

The indexer marks some definitions with an enclosing range: functions, methods, constructors, function-valued variables, classes, interfaces, enums and type aliases. Those are the nodes. The class level holds classes, interfaces, enums and type aliases. The function level holds functions directly in a file and methods directly in a class-level node. Fields, parameters, accessors, plain variables and nested definitions fold into the nearest enclosing node, or into the file. Directories come from the file path, one level per directory.

Each reference occurrence gives one edge, from the node enclosing the reference to the node holding the referenced definition. Either end can therefore be a function, a class-level node or a file. Edges are merged into distinct unordered pairs. The CSV has one row per leaf: a function, a class-level node without methods, or a file without definitions.

### What was dropped

| vscode `src/` | Count | Share of references |
|---|---:|---:|
| Occurrences in the index | 10,869,456 | |
| Definitions, not references | 1,956,280 | |
| **References** | **8,913,176** | 100% |
| To local symbols (parameters, locals) | 2,119,233 | 23.8% |
| To symbols outside the repository | 1,684,899 | 18.9% |
| Inside import and re-export statements | 525,113 | 5.9% |
| Self-edges (both ends in the same node) | 556,540 | 6.2% |
| Between a node and its own ancestor | 383,112 | 4.3% |
| **Kept** | **3,644,279** | 40.9% |
| Distinct pairs | 1,102,024 | |
| Pairs between two containers, not expressible in the CSV | 41,292 | |
| **Pairs imported** | **1,060,732** | |

Import statements were dropped because each one repeats a real use elsewhere in the file and would add a file-level edge per import. Ancestor edges (a method using a field of its own class) were dropped because the app's editor rejects them and they add nothing a containment line does not already show. On this repository the same pipeline kept 10,423 of 41,481 references in 1,617 pairs.

## What failed

* **One-process indexing of vscode.** Out of memory at 13.2 GB. Fixed by chunking, as above.
* **Rendering at 100k and full.** `renderGraph` did not complete its first call within 600 s at either size. The 100k process held 4.9 GB shortly before it was stopped.
* **The as-imported state at 100k and full.** `computeVisibility` with nothing collapsed did not return within 600 s.
* **`Graph::new` on the full graph.** The static shadow pass did not finish within the 600 s step limit, so `full` and `csr` never reached a toggle. Rerun with a 50-minute limit, the pass took 774 s and 783 s. Those two processes ran side by side.
* **Container-to-container edges.** 41,292 pairs cannot be written in the CSV format. The app, the Rust engines and all tables in the timing section use the graph without them. The shape section uses all extracted pairs.
* **Top-level tables for the subsets.** The 10k subset lies inside one package, so its package-level table is empty. The review tables below come from the full graph.

Two things worked that might not have. The projection built from the CSV equals the exported edge list node for node and edge for edge at every size (0 mismatches). The app's `computeVisibility` and the three Rust engines report the same number of rendered edges after each of the 100 steps at all three sizes.

Two observations outside the measurements. The user manual says oversized CSVs are rejected, but only the `.buda.zip` path checks `MAX_CSV_BYTES` and `MAX_ROWS`. A dropped `.csv` is parsed whatever its size. The full CSV (54 MB, 138,215 rows) is below both limits anyway. Second, declaration merging moves some external types into the repository: `HTMLElement` has 5,730 pairs because `src/typings/editContext.d.ts` extends it.

## The three sizes

A subset is a set of sibling directories with all their ancestors, chosen by descending into the largest subtree that still holds the target and then taking siblings by size. Edges with an end outside the subset are dropped.

| | 10k | 100k | full |
|---|---:|---:|---:|
| Contents | 3 directories of `workbench/contrib/chat/browser` | `src/vs/workbench` and `src/vs/editor` | all of `src/` |
| Repository | 1 | 1 | 1 |
| Directories | 21 | 1,716 | 2,776 |
| Files | 477 | 7,293 | 11,955 |
| Class-level nodes | 1,749 | 21,263 | 36,721 |
| Functions | 7,955 | 72,595 | 111,248 |
| **Nodes** | **10,203** | **102,868** | **162,701** |
| CSV rows (leaves) | 9,065 | 86,433 | 138,215 |
| Extracted pairs inside the subset | 23,913 | 388,921 | 1,102,024 |
| Container to container, dropped | 385 | 12,974 | 41,292 |
| **Edges imported** | **23,528** | **375,947** | **1,060,732** |
| CSV size | 1.8 MB | 23.7 MB | 54.3 MB |

The hierarchy needs 13 columns: `repo`, `dir1` to `dir10`, `file`, `class`, `function`. Scripts and the 10k sample are committed. The other two sizes are written to `real/out/`, which is ignored.

## Shape of the real graph

Full graph, all 1,102,024 extracted pairs unless a row says "imported".

**Levels.** Of the 36,721 class-level nodes, 16,092 are interfaces, 12,918 classes, 5,925 type aliases and 1,786 enums. Only 12,718 have methods and are containers. 2,964 files hold no definition node and are leaves.

**Fanout** (children per container).

| Container | Count | Median | p90 | p99 | Max |
|---|---:|---:|---:|---:|---:|
| Directory | 2,777 | 2 | 10 | 57 | 407 |
| File with definitions | 8,991 | 3 | 14 | 55 | 979 |
| Class-level node with methods | 12,718 | 3 | 15 | 57 | 615 |
| Any container | 24,486 | 3 | 14 | 56 | 979 |

**Depth** below the repository node, which is depth 0. Leaves sit at depth 2 to 13, median 9. Files sit at depth 7 (median) and 11 (max).

| Depth | 0–3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Nodes | 272 | 2,106 | 1,388 | 6,358 | 21,901 | 44,629 | 50,910 | 24,839 | 9,153 | 1,088 | 57 |
| Leaves | 89 | 1,752 | 397 | 3,075 | 15,238 | 36,732 | 47,180 | 23,666 | 8,956 | 1,073 | 57 |

**Degree** (distinct pairs per node).

| Node kind | Count | Mean | Median | p90 | p99 | Max |
|---|---:|---:|---:|---:|---:|---:|
| Function | 111,248 | 10.4 | 6 | 19 | 79 | 8,847 |
| Class-level | 36,721 | 20.0 | 6 | 28 | 273 | 17,111 |
| File | 11,955 | 25.9 | 4 | 60 | 279 | 4,751 |
| All three | 159,924 | 13.8 | 6 | 22 | 131 | 17,111 |

Edges per function, counted as pairs over functions, is 9.9. Degree is heavy-tailed: 8,701 nodes (5.4%) have no edge, half have six or fewer, and 93 have 1,024 or more. The largest are `URI` (17,111), `localize()` (8,847), `Disposable._register()` (6,440), `IObservableWithChange` (6,398) and `DisposableStore.add()` (6,364).

| Degree | 0 | 1 | 2–3 | 4–7 | 8–15 | 16–31 | 32–63 | 64–127 | 128–255 | 256–511 | 512–1,023 | 1,024+ |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Nodes | 8,701 | 11,470 | 30,629 | 46,474 | 36,544 | 15,961 | 6,019 | 2,429 | 1,049 | 370 | 185 | 93 |

**Endpoint kinds.** Function to function is a quarter of the pairs. Class-level nodes are on 59%.

| Pair | Pairs | Share |
|---|---:|---:|
| Class-level and function | 457,691 | 41.5% |
| Function and function | 277,310 | 25.2% |
| File and function | 148,946 | 13.5% |
| Class-level and file | 110,725 | 10.0% |
| Class-level and class-level | 82,247 | 7.5% |
| File and file | 25,105 | 2.3% |

In the imported graph 73.3% of edges join two leaves and 26.7% join a leaf and a container.

**Locality.** A package is a child of `src/vs` (`base`, `platform`, `editor`, `workbench`, `sessions`, `server`, `code`).

| Share of pairs staying inside the same | 10k | 100k | full |
|---|---:|---:|---:|
| Class-level node | 37.4% | 14.6% | 7.8% |
| File | 71.1% | 30.9% | 17.7% |
| Directory | 92.5% | 42.9% | 24.6% |
| Package | 100% | 94.9% | 56.3% |

The subsets look far more local than the whole because cutting a subset removes every edge that leaves it. The 10k subset holds 6.3% of the nodes and 2.2% of the pairs. Conclusions about locality should come from the full column.

### Compared with the generators

`synthetic.rs` at 100,000 leaves and the `software` generator of `workloads.rs` at 1,000,000 leaves, seed 42, measured with the same code (`real stats`). Real figures are for the imported full graph.

| | vscode full | uniform | local | skew | hub | software |
|---|---:|---:|---:|---:|---:|---:|
| Leaf depth | 2–13, median 9 | 4 | 4 | 4 | 4 | 3–4 |
| Fanout median / p99 / max | 3 / 56 / 979 | 12 / 13 / 13 | 12 / 13 / 13 | 12 / 13 / 13 | 12 / 13 / 13 | 5 / 28 / 29 |
| Edges per leaf | 7.7 | 10 | 10 | 10 | 10 | 10 |
| Leaf degree median / p99 / max | 6 / 124 / 8,847 | 20 / 28 / 39 | 20 / 28 / 36 | 18 / 53 / 22,073 | 19 / 27 / 50,009 | 20 / 28 / 40 |
| Leaves without edges | 3.2% | 0 | 0 | 0 | 0 | 0 |
| Edges touching a container | 26.7% | 0 | 0 | 0 | 0 | 0 |
| Edges inside one parent | 12.8% | 0.01% | 4.3% | 0.01% | 0.01% | 5.2% |
| Edges crossing top-level units | 43.0% | 93.8% | 3.0% | 94.7% | 94.1% | 10.0% |
| Connected pairs of top-level units | 17 of 21 | 120 of 120 | 120 of 120 | 120 of 120 | 120 of 120 | 4,000 of 1,999,000 |

Top-level units are packages for vscode, the 16 roots for `synthetic.rs` and the 2,000 repositories for `software`. `dense` and `uneven` differ from `uniform` only in where the mass sits (114 of 120 root pairs for `dense`, 73% crossing for `uneven`). Experiment 3B replaced a chosen share of targets by random containers, and Experiment 4A used the parent of the source for 10% of records. Neither is a default of the generators.

## Timings

The trace is the existing `mixed` planner (seed 43) started from everything collapsed: 100 toggles of visible containers, shared by all engines. On the full graph it ends with 578 visible nodes and 1,657 rendered edges, so it stays shallow.

### The application, in Node

Milliseconds. "Parse" is Papa Parse with the options `App.tsx` uses. "Projection" is `withRowIds` plus `buildGraphFromProjection`. "Visibility" is `computeVisibility` alone, over 100 toggles. "Render" is one `renderGraph` call on headless Cytoscape, which includes `computeVisibility`, over the first 20 toggles.

| Nodes / edges | Parse | Projection | Visibility p50 | p95 | max | First render | Render p50 | p95 | max |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 282 / 477 | 3 | 9 | 0.6 | 1.5 | 4.9 | 426 | 95 | 122 | 161 |
| 573 / 1,595 (this repository) | 2 | 12 | 3.1 | 5.8 | 7.6 | 474 | 117 | 151 | 172 |
| 917 / 1,736 | 8 | 36 | 1.3 | 1.8 | 2.0 | 1,086 | 315 | 335 | 337 |
| 3,152 / 6,254 | 16 | 103 | 4.1 | 7.3 | 8.1 | 3,937 | 1,216 | 1,336 | 1,442 |
| 10,203 / 23,528 | 34 | 247 | 19 | 25 | 40 | 16,550 | 5,238 | 5,761 | 6,346 |
| 102,868 / 375,947 | 433 | 3,452 | 618 | 838 | 971 | over 600 s | | | |
| 162,701 / 1,060,732 | 822 | 8,437 | 2,239 | 2,992 | 3,140 | over 600 s | | | |

The four small rows are extra subsets, added to find where the renderer crosses 100 ms. Import of the full graph takes 9.3 s and 1.0 GB of heap, inside the 5 to 10 s allowed for building a projection.

`computeVisibility` once in the as-imported state, nothing collapsed:

| Nodes | 282 | 573 | 917 | 3,152 | 10,203 | 102,868 | 162,701 |
|---|---:|---:|---:|---:|---:|---:|---:|
| ms | 2 | 21 | 12 | 90 | 895 | over 600 s | over 600 s |

### Cytoscape element counts

`renderGraph` adds every node and every canonical edge to Cytoscape and hides the ones that should not show. Lifted edges are extra elements. So the element count is the size of the graph, whatever is collapsed.

| Nodes | Elements, all collapsed | Displayed | Elements after 20 toggles | Displayed |
|---|---:|---:|---:|---:|
| 10,203 | 33,731 | 1 | 34,184 | 846 |
| 102,868 | at least 478,815 | 1 | not reached | 362 |
| 162,701 | at least 1,223,433 | 1 | not reached | 224 |

"All collapsed" shows one element because the repository is the only root. For the two large sizes the element count is nodes plus edges, which `renderGraph` must add before it returns, and the displayed count is what `computeVisibility` reports after 20 toggles (visible nodes plus solid plus lifted edges).

A CPU profile of the 10k graph (first render plus four toggles) puts 65% of `renderGraph` in per-element `style()` writes, 18.5% in `data()` writes, 10% in `add()` and 0.4% in `computeVisibility`. The loops run over all nodes and all edges on every call. The breakdown is in [render-profile-10k.txt](data5b/render-profile-10k.txt).

### Rust engines, same graph and trace

Microseconds per toggle, 100 toggles. "Build" is everything between loading the edge list and the first toggle. `range` is `Endpoints`: private leaves for container endpoints, the wavelet index, the sparse cut and a re-render of the visible groups on each toggle.

| Nodes / edges | Engine | Build | p50 µs | p95 µs | max µs |
|---|---|---:|---:|---:|---:|
| 10,203 / 23,528 | full | 60 ms | 214 | 237 | 249 |
| | csr | 60 ms | 2 | 792 | 937 |
| | range | 1 ms | 40 | 167 | 1,631 |
| 102,868 / 375,947 | full | 55.3 s | 2,730 | 3,834 | 4,103 |
| | csr | 57.8 s | 6 | 14,016 | 14,662 |
| | range | 31 ms | 78 | 180 | 957 |
| 162,701 / 1,060,732 | full | 783 s | 26,633 | 28,407 | 29,992 |
| | csr | 774 s | 4 | 30,990 | 71,158 |
| | range | 110 ms | 64 | 143 | 604 |

Every toggle is inside 100 ms. The closest is `csr` on the full graph at 71 ms. The build column is the problem for `full` and `csr`: `Graph::new` checks each edge that touches a container against all edges, which is the same quadratic test that stalls the app after an import. `range` avoids it because private leaves turn every edge into a leaf pair before `Graph::new` runs. `csr` has a worse tail than `full` at 100k (14 ms against 4 ms) and on the full graph (71 ms against 30 ms). Experiment 1 saw the same on uneven input. The full-graph rows for `full` and `csr` come from the rerun described under "What failed".

## For review: heaviest lifted edges

Weights are the number of canonical edges under one lifted edge, as the app computes them (distinct pairs, container-to-container pairs absent). The hierarchy has a single chain `vscode` › `src` › `vs` at the top, so "everything collapsed" literally shows one node. The first table opens that chain and nothing else. The second also opens every child of `src/vs`.

**Top-level packages.** 27 visible nodes, 78 lifted and 2 solid edges, computed by the app in 1.9 s. Names are relative to `src/vs` unless they start with `src/`.

| # | Container | Container | Canonical edges |
|---:|---|---|---:|
| 1 | `base` | `workbench` | 148,573 |
| 2 | `platform` | `workbench` | 144,634 |
| 3 | `base` | `platform` | 40,706 |
| 4 | `sessions` | `workbench` | 22,112 |
| 5 | `editor` | `workbench` | 19,431 |
| 6 | `platform` | `sessions` | 18,160 |
| 7 | `base` | `sessions` | 16,653 |
| 8 | `base` | `editor` | 10,480 |
| 9 | `nls.ts` | `workbench` | 9,164 |
| 10 | `workbench` | `src/vscode-dts` | 6,227 |
| 11 | `src/typings` | `workbench` | 4,705 |
| 12 | `editor` | `platform` | 4,605 |
| 13 | `code` | `platform` | 1,248 |
| 14 | `nls.ts` | `platform` | 1,049 |
| 15 | `platform` | `server` | 797 |
| 16 | `nls.ts` | `sessions` | 774 |
| 17 | `editor` | `nls.ts` | 757 |
| 18 | `src/typings` | `base` | 651 |
| 19 | `src/typings` | `platform` | 603 |
| 20 | `src/typings` | `sessions` | 589 |

**Second-level containers.** 657 visible nodes, 2,802 lifted and 747 solid edges, 1.9 s.

| # | Container | Container | Canonical edges |
|---:|---|---|---:|
| 1 | `base/common` | `workbench/contrib` | 91,899 |
| 2 | `platform/agentHost` | `workbench/contrib` | 28,189 |
| 3 | `base/common` | `platform/agentHost` | 22,274 |
| 4 | `workbench/contrib` | `workbench/services` | 21,155 |
| 5 | `base/browser` | `workbench/contrib` | 20,664 |
| 6 | `sessions/contrib` | `workbench/contrib` | 12,129 |
| 7 | `base/common` | `workbench/services` | 11,199 |
| 8 | `base/common` | `sessions/contrib` | 11,033 |
| 9 | `editor/common` | `workbench/contrib` | 10,533 |
| 10 | `platform/contextkey` | `workbench/contrib` | 9,095 |
| 11 | `platform/instantiation` | `workbench/contrib` | 7,993 |
| 12 | `base/common` | `workbench/api` | 7,729 |
| 13 | `editor/common` | `editor/contrib` | 6,944 |
| 14 | `platform/configuration` | `workbench/contrib` | 6,788 |
| 15 | `workbench/api` | `src/vscode-dts` | 6,220 |
| 16 | `nls.ts/localize()` | `workbench/contrib` | 6,168 |
| 17 | `platform/actions` | `workbench/contrib` | 5,974 |
| 18 | `sessions/contrib` | `workbench/services` | 5,006 |
| 19 | `workbench/contrib` | `workbench/test` | 4,799 |
| 20 | `workbench/common` | `workbench/contrib` | 4,719 |

Seven of the top-level nodes are packages. 17 of their 21 pairs are connected, and two pairs (`base` with `workbench`, `platform` with `workbench`) carry 293,207 of the 428,837 cross-package edges. `nls.ts` is a file directly under `src/vs`, so it appears as a top-level node and, once opened, as its function `localize()`. `src/typings` ranks because of declaration merging, as noted above.

## Largest usable size

On a 100 ms budget the current app is usable up to roughly 300 nodes and 750 Cytoscape elements: at 282 nodes a toggle renders in 95 ms median and 122 ms p95. This repository's own graph (573 nodes) is already at 117 ms median. None of the three requested sizes is usable. At 10k a toggle takes 5 s and the first render 17 s. At 100k the first render does not finish within ten minutes, and neither does the visibility pass for the as-imported state.

These are headless figures. A browser adds layout and paint on top, so the real limit is at or below this one.

Taken alone, `computeVisibility` would allow far more: 25 ms p95 at 10k. Its limit lies between 10k and 100k nodes when starting collapsed, and near 3,000 nodes (90 ms) in the as-imported state.

## Which synthetic distribution real data resembles

None. Each generator matches at most one axis.

* **Hierarchy.** Real leaves sit 2 to 13 levels deep with fanout from 1 to 979. Every generator has depth 3 or 4 and near-constant fanout.
* **Degree.** Real degree is heavy-tailed (median 6, max 8,847 on a leaf and 15,784 on a container). `skew` and `hub` have hubs, but all other leaves keep about 20 edges, and no generator has leaves without edges.
* **Locality.** 44% of real pairs cross packages and 18% stay inside one file. `uniform`, `skew` and `hub` send 94% across roots, `local` 3%. `software` keeps 90% inside a service, against 56% inside a package here.
* **Endpoints.** 27% of real edges touch a container (29% before the CSV loses container pairs). No generator produces any by default.
* **Top-level density.** 17 of 21 package pairs are connected, but two of them carry 68% of the cross-package edges. `synthetic.rs` connects all 120 root pairs about evenly, `software` connects 0.2% of repository pairs.

## Recommendation

**Make the renderer proportional to what is visible before spending anything on indexes.** Keep only visible nodes and rendered edges in Cytoscape, and on a toggle write only the elements whose state changed. The profile says the time goes to style and data writes on all 34,000 elements at 10k while 846 are shown. This is an expectation from that profile. The fix itself was not built or timed.

Until that is done, the sub-millisecond updates of the Rust engines cannot reach the screen.

## Not measured

* A browser. No layout, paint, DOM or real user input. Headless Cytoscape only.
* `renderGraph` in the as-imported state. Only its `computeVisibility` part was timed there.
* The style pipeline (`runStylePipeline`), rule evaluation, rollups, the table view, save and load, and the Web Worker path for CSV parsing.
* `extensions/`, `build/`, `test/` and `cli/` of vscode, and any language other than TypeScript. No second large repository.
* Container-to-container edges in any engine, since the CSV cannot carry them.
* Reference counts as weights. All weights are distinct pairs.
* Traces other than `mixed`, more than 100 toggles, and cuts near the planning target of 1,000 visible nodes and 5,000 visible edges. The trace reached 578 nodes and 1,657 edges on the full graph.
* The Rust `matrix`, `undo` and incremental session engines, filters, weights and inspector queries on real data.
* Run-to-run variation. Each configuration ran once. The small sizes ran twice and the second run is reported, because the first shared the machine with a 5 GB process.
* Memory of the app at 100k and above, beyond the 4.9 GB seen shortly before the render was stopped.

## How the two experiments relate

[Experiment 5A](REPORT-5A.md) and this one were run separately and neither used the other's results. They differ in what they hold fixed.

| | 5A | 5B |
|---|---|---|
| Graph | Synthetic: the generators, up to 10M leaves | Extracted from vscode, up to 163k nodes |
| Engine | Rust weighted session behind a loopback server | The app's `computeVisibility`, and Rust `full`, `csr`, `range` |
| Renderer | A lab client on Cytoscape that holds only the visible cut | The app's `renderGraph`, which holds every node and edge |
| Browser | Chromium, software canvas, emulated network | None. Headless Cytoscape in Node |

Both find that computing the cut is not the bottleneck and that drawing is. The causes are different. Here the cost grows with the size of the whole graph because the app keeps all of it in Cytoscape. In 5A only the visible cut is in Cytoscape, and the cost comes from the browser drawing a large visible cut (about 1,000 nodes and 5,000 links). The recommendation above removes the first cost and would leave the app where 5A starts.

Neither experiment covers the other's gap. 5A has no real graph, and this one has no browser.
