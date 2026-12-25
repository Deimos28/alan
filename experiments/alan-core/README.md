# ALAN Core laboratory

[Experiment 5A report and demo commands](REPORT-5A.md) · [Screenshots and short videos](data5a/gallery/README.md) · [Experiment 5B report](REPORT-5B.md)

See [Experiment 4](REPORT-4.md) for incremental sessions, delta replay and materialisation coverage.
Experiment 5A measures the remote session engine in a real browser on synthetic graphs. Experiment 5B measures the current application and the `full`, `csr` and `range` engines on a graph extracted from microsoft/vscode. They ran independently and keep separate scripts and data.

Run `cargo test --release` with Node 24 (native TS stripping) and Rust stable.
The oracle loads the application’s actual visibility module. Inputs are trusted DFS-preorder forests with self-parent roots, stable u32 edge positions and fixed rule masks. Call `View::new` once masks are set. Keep the snapshot immutable. Groups count canonical identities per undirected pair and dash state. Use Graph::ids on demand for inspector order.

On Linux run `cargo run --release -- full 10000 100000 uniform mixed 60 42` for algorithm, leaf count, distinct edge count, distribution, trace, steps and seed. Use at least 10k leaves and up to 32 edges per leaf on average.

## Reproduction

```sh
cd experiments/alan-core
cargo test --release
sh suite.sh full csr matrix undo > run.csv
# Optional large cases. Run one process at a time.
for spec in 'full mixed 8' 'csr mixed 8' 'matrix mixed 8' 'matrix mixed 100' 'matrix repeat 100' 'undo repeat 100'; do
  set -- $spec
  target/release/alan-core "$1" 10000000 100000000 uniform "$2" "$3" 42 >>run.csv
done
```

The optional cases can take minutes. Allow several GiB free. For the standard suite plus just the eight-step target trace set `TARGET=1` before `sh suite.sh ...`. No dependencies beyond the toolchains. See [the report](REPORT.md) and [raw timings](results.csv).

The generator builds 16 trees with fanout eight, terminating with groups of up to 32 leaves. Only the uneven distribution gives the first tree half the leaves. With the supplied sizes a leaf owns ten distinct outgoing choices from the next half of the cyclic DFS leaf order. This gives exactly ten undirected pairs per leaf on average (mean degree 20). It excludes diametrically opposite pairs and imposes a minimum degree, so uniform refers to target sampling within a half-ring. Seed 42 drives edges and 43 drives navigation.

| Distribution | Sampling |
|---|---|
| uniform, uneven | Uniform offsets |
| local | 98% of draws within 128 successors, with occasional boundary crossings |
| skew | Fourth power of a uniform variate for absolute destination, uniform fallback outside owned arc |
| hub | Every source in the second half except the midpoint connects to leaf zero |
| dense | First tree sends all choices to the second |

The hub test expands the container of a high-degree leaf. It does not expand the leaf itself. Dense concentrates traffic in a rectangle, with absolute density falling as size increases. The sample does not fit measured repository data.

| Trace | Toggle order |
|---|---|
| random | Uniform among currently visible internal nodes |
| mixed | First available closed subtree in DFS order twice, random visible internal node once |
| repeat, hub | Eighth root or first root repeatedly |
| adjacent | First, second, second, first root |
| drill | First-child spine down and back |

All internal nodes start collapsed. A collapse retains descendant state. The trace is planned once per process before index construction. Two warm-up toggles of the first node restore the starting state and prime undo. Samples include group mutation and proxy repair. Trace construction, diff instrumentation, inspector queries, transport and display are outside the timer. Index times include matrix preparation (also recorded separately in microseconds). Initialisation starts after indexing. Millisecond fields truncate. The peak and final process RSS come from Linux VmHWM and VmRSS, including allocator retention and measurement overhead. Demand-zero arrays can occupy less physical memory than their logical size. Percentiles use nearest rank. Work and modifications are integer means.

For full, mean_examined counts every edge. For CSR and deep matrix fallback it counts distinct incident canonical edges, each classified twice. Both endpoints of internal edges also incur adjacency reads. For shallow matrix correction it counts raw adjacency visits across both passes including duplicates. Zero can still mean substantial matrix work. Mean_changed counts visible node additions/removals and pair/style keys added, removed or changed in weight. Expanded state on a retained container and identity-only changes are excluded. Group counts represent rendered edges for these distinct leaf pairs. The harness clones groups outside timing to measure differences, which can warm cache lines.

## Experiment 2 diagnostics

On Linux, run `sh diagnose.sh` to regenerate the matrix baseline, then
`python3 summary.py data2/diag.csv > data2/diag-summary.csv`.
`cargo run --release --bin locality -- matrix 100000 uniform locality 60 42 1`
prints one operation per line and construction figures on stderr. Arguments
are engine, leaves, distribution, trace, steps, seed and replicate. Locality
always uses 60 steps. Stage -1 is setup, 0/1/2/4/8 are ten probes each.
The disjoint control samples only within each root. The optional profile
separates proxy repair, matrix row processing including updates, and raw
correction or CSR traversal including updates. Plain disables these inner
counters. The original CLI remains the default.

`sh ranges.sh` runs the sparse cut and wavelet index benchmarks.
Use `range` for full resolution, `width` for 64 DFS slots per destination
bucket, or `volume` for up to 640 destination records per bucket except
indivisible hubs. These engines require unfiltered, loop-free leaf records
and visible internal toggles. Keep indexes and sessions bound to the same
immutable graph. Inspector pages use snapshot-specific index order.

`sh lookahead.sh` compares the exact index with `cache` (1 MiB of
on-demand counts) and `ahead` (same budget with bounded preparation).
The software generator needs at least one million leaves. It keeps all
2,000 repository roots, 5,000 services and 90% intra-service locality.
Use `python3 check_runs.py data2/diag.csv data2/ranges.csv data2/look.csv`
to compare shared trace prefixes and test disconnected work counts.

Run `sh replay.sh` for two target seeds with a 100-step mixed traversal,
its reverse and a warm repeat. See [Experiment 2](REPORT-2.md) for all
measurements and limitations.

## Experiment 3

Use Linux x86-64, release Rust and Python 3. Run `sh wide.sh` and
`python3 summary3.py wide` for the fanout sweep. The baseline uses
Cut::initial, split uses recursive reporting, and auto switches to
reporting at 32 children. The allocation-counting driver includes
instrumentation overhead. CSV durations are nanoseconds except *_us.

For the intermediate and filter sweeps use `sh intermediate.sh` and
`sh filters.sh`, then `python3 check3.py` to validate all three datasets.
[REPORT-3.md](REPORT-3.md) explains query semantics, costs and caveats.
Run one script at a time. The largest weighted case requires several GiB.
In data3, f denotes fanout for wide (zero for ordinary mixed navigation),
nominal container endpoint percentage for atoms, and actual selected edge
count for filters. The latency fields in summary files use _50, _95, _99
and _100 for nearest-rank percentiles and maximum.

## Experiment 5A

Remote exploration in a real browser, on synthetic graphs. The server is
`src/bin/lab5`, the client and drivers are in `web5/`, the measurements and
gallery in `data5a/`. It needs Node 24, Chromium, Playwright in `web5/`,
Python 3 and FFmpeg. [REPORT-5A.md](REPORT-5A.md#run-locally) has the
set-up commands.

```sh
cd experiments/alan-core
sh run5.sh test     # Rust tests, browser differential and adversarial checks
sh run5.sh all      # overwrites data5a, including the gallery
python3 summary5.py # recheck recorded samples and aggregate
```

## Experiment 5B

Real code instead of generated graphs. The scripts live in `real/`, the
measurements in `data5b/`, the committed sample in `real/sample/`. It needs
Node 22.18 or later and no browser. See [REPORT-5B.md](REPORT-5B.md).

```sh
cd experiments/alan-core
cargo build --release
(cd real && npm install)
sh real/extract.sh /some/work/dir            # clone, index, convert: about 15 minutes, 9 GiB
sh real/run.sh /some/work/dir/vscode-graph real/out vscode-10k 10000 vscode src/vs
sh real/run.sh /some/work/dir/vscode-graph real/out vscode-100k 100000 vscode src/vs
sh real/run.sh /some/work/dir/vscode-graph real/out vscode-full full vscode src/vs
```

`extract.sh` pins the vscode commit, installs its dependencies without
install scripts, splits `src/tsconfig.json` into three file lists and runs
scip-typescript once per list. `scip_to_graph.mjs` turns the SCIP files
into `nodes.tsv`, `edges.tsv` and `meta.json` (drop counts).
`export.mjs` writes the ALAN CSV, the Rust edge list, a node table and the
shape measurements for one size. `run.sh` then times the application code
through `bench.mjs` and the Rust engines through the `real` binary. Each
step has a time limit (`LIMIT_S`, default 900 seconds) and a failed step is
recorded instead of stopping the run.

The sample is derived from microsoft/vscode at commit f5b2b95f (MIT
licence). It holds paths and identifier names, no source text.

To import the sample by hand, load `real/sample/vscode-10k.csv` in the
app, pick `repo`, `dir1` to `dir10`, `file`, `class`, `function` in that
order as hierarchy columns, `connected_to` as the edge column and `;` as
separator.

`bench.mjs` loads `src/projection.ts`, `src/visibility.ts` and
`src/renderer.ts` unchanged, with Node 22.18 or later. Its Cytoscape mode
is headless, so it measures element bookkeeping and style writes, never
layout or paint. `real run` accepts `full`, `csr` and `range`. Range means
`Endpoints` (private leaves, wavelet index, sparse cut, full re-render of
the visible groups per toggle), because real edges touch containers. The
loader skips the static shadow pass. `Graph::new` still runs it for `full`
and `csr`, and that pass is quadratic on real data.
