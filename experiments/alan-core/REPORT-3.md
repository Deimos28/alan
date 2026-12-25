# Experiment 3 · Expressiveness and output-sensitive navigation

## What we tested

1. Can DFS interval counts skip empty child pairs without storing another index?
2. Can direct relationships on open containers coexist with that optimization under ALAN's actual shadow rules?
3. Which predicates and aggregate queries need more information than the count index?

Starting point [9204bd6](https://github.com/Deimos28/alan/commit/9204bd6), [Experiment 1](REPORT.md) and [Experiment 2](REPORT-2.md). Native single-threaded release measurements, fixed preorder snapshots. All durations below exclude networking, serialization, layout, styling in Cytoscape, and UI paint.

## Method and reproduction

Run sequentially from experiments/alan-core on Linux x86-64 with stable Rust, Python 3 and Node 24. The scripts replace the associated experiment 3 CSVs. The target processes need several GiB free.

```sh
cargo test --release
sh wide.sh
python3 summary3.py wide
sh intermediate.sh
sh filters.sh
```

* Host reports AMD EPYC 9V74, two CPU equivalents and 8 GiB cgroup memory, Rust 1.101.0. No pinning or cache flush. Each case is a fresh process. Some runs overlapped repository checks or compilation. Time differences near a crossover and short-run maxima are particularly noisy.
* Seed 42 for the main comparisons, 73 for additional mixed traces. Mixed uses the original seed + 1 trace planner and starts all closed. No discarded warmups. Wide measurements alternate real expand and collapse without undo or prefetch. The sparse maps can retain capacity between operations. Percentiles use nearest rank. Each summary has sample size, p50, p95, p99 and max in ns, plus means of counters. In a three-operation sample the last three quantiles are the same observation.
* Wall time encloses state mutation. CPU time uses Linux thread CPU clock. Instrumentation is included. The benchmark allocator counts requested bytes and events, including reallocations implemented via allocate/copy/free. Bytes deallocated during a toggle include old state. They are an allocation traffic measure, not a pure scratch high-water mark. VmHWM at build completion includes generation. RSS includes allocator retention. The session estimate uses hash capacities as in Experiment 2. Compare process memory separately from logical array sizes.

## 3A · Sparse reporting

[Implementation](src/reporting.rs) · [Operations](data3/wide.csv) · [Summary](data3/wide-summary.csv) · [Builds](data3/wide-build.csv)

The baseline is the original exact Cut loop with counters. A child pair needs a wavelet query even if no record exists. On a closed root with f children it asks f(f−1)/2 questions. For an external neighbor it counts children until the known mass is exhausted, inferring the final marginal. This is quadratic again when both the fanout and the number of neighbors grow together.

**Subdivision.** A contiguous run of siblings is one DFS interval. Split the sibling array in half. Recurse on each diagonal triangle, then query the rectangle crossing the halves. A zero rectangle finishes immediately. Otherwise bisect its longer dimension, count one half and subtract from the known total to obtain the other. Recurse only into positive mass. Emit a group at a single cell. External rows start with a known total from the old visible group and use the same search in either endpoint order. Root initialization uses the triangle procedure too.

The diagonal partition assigns every inter-child pair to exactly one cross rectangle. Descendants within a single child contribute nowhere. Disjoint sibling intervals, canonical upper-triangle storage and additive counts justify subtraction, including parallel records. For d old neighbors and k emitted groups, a conservative bound is O(f + d + k log f) count operations or bookkeeping steps, capped by the exhaustive cell budget for internal pairs. Each count visits O(log N) wavelet nodes. Staging and insertion take O(k) expected time, with O(f + d + k) buffers and logarithmic recursion. No new persistent pair table. The sparse Cut gains a strategy setting. A wide collapse still processes its visible incident groups.

### One million consecutive leaves in a chain

One root, f equal-as-possible consecutive containers, every consecutive leaf pair linked. Intra-container edges remain suppressed. These are median expansion milliseconds and actual rectangle requests.

| f | Expansions | Emitted | Baseline queries | Split queries | Baseline ms | Split ms |
|---:|---:|---:|---:|---:|---:|---:|
| 16 | 30 | 15 | 120 | 37 | 0.0087 | 0.0094 |
| 32 | 30 | 31 | 496 | 83 | 0.024 | 0.019 |
| 64 | 30 | 63 | 2,016 | 177 | 0.077 | 0.041 |
| 128 | 30 | 127 | 8,128 | 367 | 0.283 | 0.091 |
| 256 | 30 | 255 | 32,640 | 749 | 0.974 | 0.227 |
| 512 | 10 | 511 | 130,816 | 1,515 | 4.07 | 0.521 |
| 1,000 | 10 | 999 | 499,500 | 2,978 | 14.61 | 1.92 |
| 2,000 | 3 | 1,999 | 1,999,000 | 5,976 | 53.93 | 2.54 |
| 5,000 | 3 | 4,999 | 12,497,500 | 14,972 | 327.83 | 9.80 |

This reproduces the reviewer's work counts and scaling. At 1,000 children, empty requests fell from 498,501 to 989. Wavelet visits fell from 1,525,283 to 62,479. Neither method reads individual canonical records during navigation. Both allocated about 107 kB per expansion on average including staged output. The improvement comes from finding the same keys with less work.

### Crossover and negative results

Other fixtures have one million leaves but use the first leaf of each child as a representative. Sparse random draws 3f inter-child pairs with replacement, star links child one to all others, cluster fills groups of 16, dense fills all pairs. External assigns each child its own already visible singleton neighbor. Disjoint adds f unrelated linked singleton pairs. These last two add leaves outside the wide root. No edges are generated in empty. Densities refer to visible cells. Dense stops at 1,000 children to bound memory and time.

| 1,000 children | Emitted | Base ms | Split ms | Split discovery ms | Split insertion ms |
|---|---:|---:|---:|---:|---:|
| Empty | 0 | 4.54 | 0.023 | 0.010 | <0.001 |
| Disjoint | 0 | 3.55 | 0.025 | 0.012 | <0.001 |
| Chain | 999 | 14.61 | 1.92 | 1.69 | 0.212 |
| Star | 999 | 4.18 | 0.91 | 0.72 | 0.145 |
| Random | 2,993 | 23.56 | 4.76 | 4.16 | 0.543 |
| Cluster | 7,468 | 15.35 | 3.62 | 2.45 | 1.15 |
| External | 1,000 | 64.18 | 2.41 | 2.14 | 0.164 |
| Dense | 499,500 | 404.15 | 361.93 | 165.55 | 192.51 |

Discovery includes staging. Insertion includes both neighbor sets and group counts. Old-row extraction, frontier work and timers are additional costs. Separate medians need not sum. At 5,000 children, external took 16.96 ms and random 31.95 ms median. The target is not guaranteed. At 1,000 dense children both algorithms made 499,500 requests and allocated 45.2 MB per expansion. Even perfect discovery would leave the current materialization too slow. Sparse reporting is not a solution to excessive output.

On the chain the measured crossover was between 16 and 32. Star still favored exhaustive at 64 because most source spans were trivially empty. Dense subdivision often added overhead. External benefited even at 16. Auto uses 32 as a provisional threshold, not a fitted optimum. On 300 uniform mixed steps at 100k leaves with seed 73, base/split/auto p95 was 0.668/0.626/0.716 ms. At 10M leaves and 100M pairs, auto took 9.23 s to index, used 2.39 GB resident after indexing, and returned 0.186/1.201/2.371/2.675 ms p50/p95/p99/max on the original 100 steps. Most small child lists still use the baseline. This is a regression check, not proof of speedup on ordinary fanout.

## 3B · Container endpoints and identity

[Implementation](src/endpoints.rs) · [Operations](data3/atoms.csv) · [Summary](data3/atoms-summary.csv) · [Builds](data3/atoms-build.csv) · [Shadow scaling](data3/shadow.csv)

### Reference semantics

The contract is the final result of [computeVisibility](../../src/visibility.ts), including exceptions to the visual-leaf comments.

* Collapse hides descendants transitively and retains nested expansion state. Explicitly hidden endpoints and edges cannot lift. Explicit hiding alone does not recursively mark descendants. Hidden proxies cannot receive lifted edges.
* A changed endpoint lifts to the visible collapsed ancestor. Drop induced loops and lifts landing on an expanded container. Deduplicate unordered lifted pairs. Direct canonical IDs at a collapsed pair join after genuinely lifted IDs, in input order within each category. Uncollapsed solid parallels retain separate identities.
* A direct edge touching an expanded parent survives solid only when unshadowed. A witness can refine just one endpoint. Search both inclusive subtrees, in either orientation, ignoring all copies of the same pair. Even a rule-hidden witness counts in the existing code. The graph editor rejects ancestor links, but the pure visibility function defines behavior for such input.
* This optimized experiment supports static unfiltered endpoints, parallel and reversed records and ancestor links. It excludes canonical self-loops and repeated hierarchy membership. Rule masks and intermediate endpoints are not combined here. A prefiltered snapshot can lose a hidden shadow witness and therefore is not generally equivalent to ALAN rules.

### Why private leaves alone fail

Suppose expanded service S has a direct edge to hidden function f under closed T. A synthetic leaf for S would produce a dashed S–T line. ALAN removes that lift because S is expanded. Conversely, an unshadowed direct S–T edge must survive solid. We must also remember suppressed contributions for a future collapse.

Give each incident internal node a private first leaf. Map original endpoints to these points and retain canonical ordinals. Keep a **latent cut** over this leaf graph. When both regions are ordinary leaves or closed containers, its group is already correct. When either region is a private leaf, the corresponding endpoint is open. Count only the two exact endpoint points. A zero removes the group. Otherwise compare this count to the crossing count of the original inclusive subtrees. Equality proves there is no finer witness. Emit those direct IDs solid. This second step also prevents a shadowed edge from reappearing through a direct-point overlay.

For disjoint subtrees the witness count is one rectangle. For nested D inside A, upper-triangle storage partitions it into [start(A), start(D)) × D and D × [start(D), end(A)). This includes D × D once and handles either orientation. Step 7 order is available through ordered(), which fully materializes and sorts IDs. The timed page is index order, not insertion order. Consumers needing the first style donor must account for that distinction.

This replaces the baseline Graph::new scan of up to M records for each of P intermediate candidates. Build a leaf-only graph in linear remapping time and the usual O(M log N) wavelet pass. The current correctness-first renderer rescans G latent groups on each interaction with up to three counts per exposed-point group. This reintroduces dependence on total **visible** state. Keep the latent cut local and incrementally classify touched rows in a follow-up. The prototype measures that extra pass in update_ns, with latent navigation in refine_ns. Session estimates include both maps.

### Shadow cost and differential checks

A worst-case fixture alternates copies of the same unshadowed container–leaf pair. Every duplicate must be excluded as a witness. Across five builds each, the old median for 1k/2k/4k/8k/16k records was 0.739/3.06/10.35/82.78/243.98 ms. Remapping and indexing took 0.010/0.020/0.040/0.120/0.219 ms. This isolates an adversarial case with three nodes, not a forecast of the graph-wide speedup.

[Tests](tests/intermediate.rs) use an independent [Node fixture](tests/intermediate.mjs) calling the unchanged TypeScript module. They compare ordered memberships for 16 collapse states, inclusive descendant witnesses, direct-only links, within-subtree records, parallel copies, reversals and ancestor pairs. A further 4,800 randomized toggles compare groups and ordered IDs against full Rust recomputation. Generated mixed paths and their inverses check groups, ID uniqueness and membership at all five proportions. Reporting tests compare every transition to full or original Cut on wide and random graphs and assert invariant work on the disconnected control.

The ratio sweep replaces a seeded fraction of second endpoints in the original uniform generator by uniformly chosen containers, rejecting repeated targets per source. Each source remains a leaf, so the percentage means records touching **at least one** container. Container–container links are tested for correctness but not represented in these timings. The zero-percent case still performs remapping and translation. Inspector samples take up to 32 IDs from the lexicographically first displayed group after each operation. The group selection pass is outside both timers. This sample favors the same region repeatedly.

| Target intermediate % | Build s | Ready GB | Peak GB | p50 ms | p95 | p99 | Max | Page p95 µs |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | 15.03 | 2.54 | 3.63 | 0.737 | 3.09 | 4.07 | 6.96 | 16.12 |
| 1 | 12.94 | 2.55 | 3.63 | 0.698 | 1.80 | 2.97 | 3.13 | 7.02 |
| 10 | 12.34 | 2.55 | 3.64 | 0.829 | 1.76 | 3.61 | 3.64 | 7.65 |
| 50 | 15.33 | 2.55 | 3.64 | 1.269 | 4.02 | 5.37 | 5.39 | 6.11 |
| 100 | 13.42 | 2.55 | 3.64 | 1.160 | 3.47 | 4.90 | 14.93 | 4.84 |

100 steps each, seed 42, 10M leaves and 100M distinct pairs. Build includes consuming and remapping input plus constructing the transformed graph and index. Input generation is additional. Session estimates were 1.40–1.45 MB. These builds exceeded the 5–10 s objective. Navigation met 16 ms p95 on these samples. Do not infer a linear cost in the endpoint fraction. Eligibility and visible cardinality change too. At 100k leaves on the longer seed 42 trace, translation alone took 3.73 ms p95 with all records intermediate, versus 0.74 ms for latent navigation. The same 300-step sweep was run with seed 73. A change log for the translated view would be the first improvement to try.
