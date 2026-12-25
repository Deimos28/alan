# ALAN Core laboratory

[Experiment 5 report and demo commands](REPORT-5.md) · [Screenshots and short videos](data5/gallery/README.md)

See [Experiment 4](REPORT-4.md) for incremental sessions, delta replay and materialisation coverage.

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
