# Experiment 2 · Local navigation on an immutable projection

## Executive summary

**Use an exact wavelet matrix over DFS endpoint pairs, with a sparse view per session.** The previous algorithm paid for every split block during a shallow toggle. The new one asks only about the toggled region, its own children and visible neighbors. On disconnected roots, opening eight distant blocks increased baseline raw visits from zero to 3,125,522 per toggle. The new expansion always visited 1,920 index nodes and no raw relationships. Collapse needed neither.

On 10 million leaves and 100 million distinct pairs, the original 100-step uniform mixed trace went from **99.66 ms to 1.67 ms p95** in these runs. The depth-2 median fell from 103.92 ms to 0.53 ms. A one-ID inspector query fell from 2.61 seconds to 3.4 microseconds. The trade was higher shared memory and build cost. The exact index exceeded ten seconds in some builds. The 300-step trace also exposed a 19.25 ms maximum without a cache, despite a 1.48 ms p95.

Keep prefetch optional. The tested predictor helped drill-down but spent more time preparing counts than it saved on general mixed navigation. These are native computation results for fixed, unfiltered leaf-only relationships. They do not establish end-to-end browser latency or performance for arbitrary graphs.

## 1. Reproduction and definitions

[Experiment 1](REPORT.md) and its [results](results.csv) remain the baseline. Full, CSR, matrix and immediate undo remain available through the original commands. We re-instrumented the matrix and its CSR fallback, which are the paths implicated in the review. The previous full and standalone CSR target probes cover eight steps and immediate undo covers repeated reversals. They are not 100-step mixed measurements.

From the repository root on Linux with Rust stable and Node 24, run the following sequentially. Run each script from the crate directory. They overwrite only their own experiment 2 measurements. Allow several minutes and at least 4 GiB free for a target process.

```sh
cd experiments/alan-core
cargo test --release
sh diagnose.sh
python3 summary.py data2/diag.csv > data2/diag-summary.csv
sh ranges.sh
sh lookahead.sh
sh replay.sh
python3 check_runs.py data2/{diag,ranges,look,replay}.csv
```

| Study | Operations | Builds and process memory | Aggregates |
|---|---|---|---|
| Baseline and control | [diag](data2/diag.csv) | [builds](data2/diag-build.csv) | [summary](data2/diag-summary.csv) |
| Exact and adaptive | [ranges](data2/ranges.csv) | [builds](data2/ranges-build.csv) | [summary](data2/ranges-summary.csv) |
| Locality, software and cache | [look](data2/look.csv) | [builds](data2/look-build.csv) | [summary](data2/look-summary.csv) |
| Cold and warm replay | [replay](data2/replay.csv) | [builds](data2/replay-build.csv) | [summary](data2/replay-summary.csv) |

**Environment.** Linux 6.18.64 x86-64, virtual AMD EPYC 9V74, two CPU equivalents, 8 GiB cgroup, Rust 1.101.0 release defaults. Each navigation and construction job uses one thread. Processes ran sequentially within each script. Some jobs shared the VM with compiler or repository checks, including during parts of the partition study and first extended range run. No CPU pinning, hardware cache flush, browser, network or concurrent-user test. Small timing differences and individual maxima deserve caution. Graphs and traces are seeded. Hash table order, cache collisions during insertion and scheduling can vary. Replicate numbers distinguish runs within a file.

**Inputs.** The original generator and traces are described in [README](README.md). The default seed is 42, with 43 for choices. Each process starts from the same all-closed view, without the two warm-up toggles in Experiment 1. Index construction and first view are separate. Cold means no prior session navigation. Immutable index pages may already be resident. Depth starts at zero. Length 100 on mixed is the exact original prefix. Locality and replay have prescribed lengths. The root at ordinal eight is the eighth DFS root, not node ID 8. Reopen alternates roots 1, 8 and 16 with two intervening changes. The random component of mixed can jump across the forest.

**Counters and time.** One row per toggle including setup. Durations ending in ns use nanoseconds. Summaries use microseconds and nearest rank, including the lower middle sample for even-length medians. Quantiles at 5 or 10 observations mostly describe particular clicks. Use the per-operation rows for distributions. The total starts before the toggle and ends after the sparse groups or original proxies and counts are current. Preparation is serialized separately and charged to prep_ns. For synchronous service, add that time. Generation includes the synthetic tree, edges and base flags. index_us excludes generation, trace planning and initial display. Memory columns are bytes.

* For a visible container X, let W be the sum of displayed weights touching the DFS interval of X, counting a pair once even if both endpoints are inside. Before and after a toggle, the smaller W is crossing weight C. The larger W is the number of canonical relationships whose displayed pair or suppression changes. The closed state hides all internal pairs, and every external endpoint in X moves on expansion. Incident relationships equal (degree sum + C) / 2. The degree prefix and group scans are independent measurement code. This formula assumes leaf endpoints and visible toggles.
* Matrix raw counts include both passes and duplicate incidence visits. Cells count sparse row entries before skipping. Proxy time is separate. update_ns includes the whole row pass and refine_ns includes the whole raw correction or CSR pass, including group changes there. For the new index, cells count nonempty wavelet nodes visited, even if subsequently pruned. Raw counts only terminal candidates checked individually. These cell types have different costs. Collapse combines existing groups. locate_ns covers frontier discovery or incident extraction including removal, refine_ns covers queries and staging, update_ns covers merging or insertion. Recursion, state changes and timers leave a residual. Zero denotes no work or no independent phase. Plain disables inner counters.
* metadata_ns measures the external before/after counts, sparse view size estimate and cut enumeration. It excludes CSV output, inspector selection and the one-time degree prefix. Full group scans warm memory and can exceed navigation time. On 300 target steps, metadata alone took 109.5 ms versus 134.9 ms of uncached range computation. The matrix profile versus plain control at 100k leaves ran three 300-step pairs. Their p95s in microseconds were 672/659, 713/835 and 610/576. The sign varied, so no stable timer correction was applied. No per-edge timers. The new method's timing includes its counters and phase clocks.
* The inspector samples the first singleton on mixed, with deterministic tie breaking. Other new-engine traces request up to 32 IDs from the largest final group. Page timing excludes group selection. Memory and counts omit serialization, layout, styling and materialization of the full ID list.

## 2. What caused the cliffs?

### The fixed boundary

Seed 42, target uniform, 100 operations. Times in milliseconds. The final column measures the exact range implementation on the same trace.

| Depth | Ops | Matrix p50 | Matrix max | Time share | Range p50 |
|---:|---:|---:|---:|---:|---:|
| 0 | 7 | 12.59 | 56.55 | 16.6% | 1.759 |
| 1 | 8 | 7.90 | 154.84 | 22.9% | 0.589 |
| 2 | 6 | 103.92 | 110.37 | 54.1% | 0.527 |
| 3 | 5 | 11.32 | 13.34 | 5.0% | 0.335 |
| 4 | 9 | 1.07 | 1.19 | 0.8% | 0.194 |
| 5 | 65 | 0.115 | 0.343 | 0.6% | 0.115 |

The six depth-2 operations made zero matrix-cell visits. Their 2,344,076 CSR visits took 629.39 ms of 629.54 ms, for 1,171,380 affected records. This reproduces the reviewer's mechanism and dominant share, with different absolute time. Depth 3 still uses CSR but covers much smaller intervals. At depth 5, splitting a handful of leaf relationships can be faster by CSR. Proxy repair accounted for only 6.58 ms across the entire matrix trace. The case for a sparse session is primarily memory and avoiding descendant walks during broad changes.

### Distant blocks

Expand root 1 and its first child, then progressively open that child's first 0, 1, 2, 4 and 8 blocks. Probe root 8 ten times each, five expansions and five collapses, without undo. Columns below use nearest-rank p50 across those ten. To expose asymmetry the final column also reports median expansion alone.

| Distant splits | Uniform raw / toggle | Max groups | Matrix ms | Exact ms | Exact expansion ms |
|---:|---:|---:|---:|---:|---:|
| 0 | 0 | 666 | 4.460 | 0.037 | 0.159 |
| 1 | 389,780 | 944 | 11.091 | 0.044 | 0.195 |
| 2 | 781,850 | 1,272 | 22.068 | 0.056 | 0.201 |
| 4 | 1,563,912 | 2,058 | 45.482 | 0.089 | 0.266 |
| 8 | 3,125,676 | 4,177 | 83.236 | 0.105 | 0.359 |

The raw counts and group maxima match the independent review exactly. Matrix latency grew about 19×. Its correction loop enters every split adjacency list before checking the other endpoint. The uniform graph really does connect the two regions. The new index visits 15,933 to 34,555 wavelet nodes per expansion as more neighbor groups require refinement, with zero raw visits. The same 12,060,115 canonical records change representation per toggle. Raw divided by affected rises from 0 to 0.259 for the matrix. This ratio alone hides amplification because coarse counts already represent so many records.

| Distant splits | Disconnected raw / toggle | Matrix ms | Exact expansion ms | Exact nodes / expansion |
|---:|---:|---:|---:|---:|
| 0 | 0 | 0.785 | 0.017 | 1,920 |
| 1 | 390,734 | 2.682 | 0.018 | 1,920 |
| 2 | 780,548 | 5.639 | 0.017 | 1,920 |
| 4 | 1,561,438 | 14.267 | 0.017 | 1,920 |
| 8 | 3,125,522 | 33.374 | 0.022 | 1,920 |

The control rewires targets within each root using independent forward half-rings. Every distant correction read is irrelevant, even though 5,469,418 relationships internal to the probe root change display. At eight splits the baseline performs 0.571 irrelevant visits per affected record. The sparse algorithm's logical work stays invariant. Wall time can still vary with allocation, global map growth and CPU caches. A permanent test asserts invariant operation counts, avoiding a fragile timing threshold.

Increasing the uniform graph from 10k through 100k, 1M and 10M leaves increased the eight-split mean time from 79 to 147, 197 and 250 microseconds. The cut also grew from 1,378 to 4,177 groups. This is sublinear scaling on those inputs, not evidence of constant time.

## 3. Pair refinement without a depth boundary

### Shared range index

Represent each relationship by (min DFS endpoint, max DFS endpoint, canonical ID). Retain duplicates, reversing endpoints as necessary. Counting sort by first coordinate produces a contiguous span for any source subtree. On the second coordinate build a wavelet matrix. At each bit, record the bit vector and cumulative ones per 64-bit word, then stably partition zeroes before ones. Keep only the final ID permutation. There is one ID per relationship across all levels.

```text
two disjoint subtrees A before B
          │
          ├── DFS offsets for A give source span [l,r)
          └── DFS boundaries of B give destination interval
                            │
              rank(l), rank(r) at each bit
                /                     \
        disjoint, skip          covered, take length
                      partial
                         │
              descend at the boundaries
```

[Range queries](src/range.rs) prune empty and disjoint spans. A fully enclosed span supplies an exact count with no canonical reads. A page request skips covered spans using their lengths and descends to IDs only where needed. A singleton took 3.405 µs on the 100-step run at the same operation as Graph::ids (2,613.6 ms). For a group of 784,307 records at the end of locality, the first 32 took 18.2 µs. These are individual samples. Order is deterministic within an index, not TypeScript insertion order. Sorting the complete result restores canonical order. Do not select the UI's first style donor using page order.

### Sparse cut

[Cut](src/cut.rs) stores open container IDs, visible pair weights, and incident neighbor sets. Expansion removes the old row and queries only child-to-neighbor rectangles and internal child pairs. The last marginal follows by conservation, and a zero remainder ends a row early. A previously open descendant recursively expands when its ancestor returns. At each step the opposite endpoint is exactly the current neighboring subtree, whatever its depth. Collapse traverses the visible frontier, drops internal connections and combines external weights. No index reads are necessary for collapse. This works because a zero-count external pair cannot acquire a nonempty child by refinement. Hidden toggles change only remembered state.

A replay test surfaced an early bug when a programmatic toggle targeted a node hidden by earlier exploration. The sparse implementation now checks the ancestor chain and defers all visible changes until the node returns. The normal benchmark traces target visible containers.

### Adaptive terminal buckets

Compare full-resolution rank, fixed destination widths of 64 DFS slots, and greedy contiguous buckets of up to 640 destination records. A destination exceeding the cap is indivisible. Partial terminal overlaps inspect IDs and filter by the original destination. The volume policy bounds one-sided boundary work, not total degree. A hub on the lower-coordinate side is already represented by a source span. The two coarse schemes approximate equal average occupancy on a uniform graph. Neither changes the user's hierarchy.

Target 100-step mixed run, seed 42. Preparation excludes generation. Latencies in ms.

| Engine | Index s | Ready RSS GB | p50 | p95 | p99 | Max | Raw checks across trace |
|---|---:|---:|---:|---:|---:|---:|---:|
| Original matrix | 6.72 | 1.80 | 0.140 | 99.66 | 110.37 | 154.84 | 15,581,003 |
| Exact range | 8.40 | 2.18 | 0.163 | 1.67 | 1.94 | 2.01 | 0 |
| Fixed width | 9.14 | 2.07 | 0.198 | 1.19 | 2.29 | 2.31 | 152,923 |
| Volume cap | 8.08 | 2.07 | 0.194 | 1.10 | 1.99 | 2.25 | 208,249 |

Each trace changed 98,212,688 canonical representations in total. The exact method visited 1,680,673 wavelet nodes. Smaller indexes saved about 112 MB. The volume policy did not consistently win. At one million pairs under skew, p99 was 1.019 ms for width, 0.603 for volume and 0.645 for exact. On the hub mixed trace it was 0.560, 0.455 and 0.435 respectively. The three methods ran the same mixed, drill and reopen traces across all six original distributions at that size. The evidence supports full resolution as a simple default when memory permits. No raw fallback is necessary there, even at depth 2.

### Complexity and failure modes

Let N and M count nodes and edges, B be destination buckets, H = ceil(log₂ B), R roots, f children of a node and d visible neighbors. Hash operations use expected constant time.

| Operation | Cost |
|---|---|
| Build | O(N + M H) time, O(N + M) temporary words plus retained index |
| Exact count | O(H + 1) rank operations, independent of weight |
| Coarse count | Same plus candidates from at most two partial destination buckets in the source span |
| Exact page of k IDs | O((k+1)(H+1)) upper bound, including range skipping |
| Initial sparse view | O(R²(H+1)) upper bound from testing every root pair |
| Single-level expansion | O((f² + fd)(H+1)) upper bound plus group insertion and ancestor check |
| Restore nested opens | Sum over reopened containers, including temporary intermediate rows |
| Collapse | Expected time linear in visited visible subtree and its incident group entries plus ancestor check |
| Session | O(open IDs including hidden history + visible incident rows + groups), with retained hash capacity |

Empty child cells are still queried, so the algorithm is not strictly output-sensitive. A 10,000-child container would trigger nearly 50 million internal queries. Sparse maps can resize or retain capacity after a very large cut. The number of remembered open IDs can grow toward N over a long session. A fast rank index cannot bound the number of required visible changes. Prefer reporting this explicitly to promising a constant-time interaction.

## 4. Cache and lookahead

[Cache](src/cache.rs) uses a direct-mapped table capped at 1 MiB per test session. Entries hold the exact normalized pair, count including zero and outstanding preparation time. Collisions replace entries. The key is sufficient for a single immutable projection with no rule filters. If reused elsewhere it would need projection and eligibility versioning.

After expansion, ahead predicts the first newly accessible closed container in child order. It enumerates internal child cells, then incident neighbor rows in DFS order. It limits work to 2,048 candidate queries and skips resident entries. The demand-only variant uses the same cache and no predictions. Both apply ordinary cut mutations, including asymmetric refinement. This prepares a subset of possible next clicks. Preparing every visible row was unattractive once exact counts were cheap. The 2,048 cap limits queries, not neighbor sorting or elapsed time.

A hit is a demanded count already resident. The hit slice requires all requested counts to hit. Miss means at least one miss. No-query collapses belong to neither. A used prediction means at least one previously prefetched count was consumed. Waste is time spent computing prefetched counts never consumed before eviction or trace end. The final row carries this cumulative value, so only the whole-run sum is meaningful. It excludes prediction bookkeeping. All preparation, including bookkeeping, is timed separately. The experiment simulates idle preparation synchronously without real background threads, cancellation or a user arriving early.

### Mixed navigation at target, 300 steps, seed 42

| Policy | p50 ms | p95 | p99 | Max | Navigation total ms | Extra prep ms | Unused count work ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| Exact, no cache | 0.206 | 1.483 | 3.238 | 19.25 | 134.88 | 0 | 0 |
| Demand | 0.248 | 1.417 | 3.403 | 22.88 | 151.55 | 0 | 0 |
| Ahead | 0.241 | 1.846 | 4.884 | 20.52 | 176.56 | 37.24 | 25.90 |

Demand hit 16,570 of 433,404 queries. Ahead hit 38,414 and consumed 24,769 of 97,216 prepared counts. On 30 operations using predictions, p95 was 0.929 ms. On 260 with a miss it was 2.012 ms. Those sets overlap and differ in difficulty. Only one operation with queries hit on every lookup. The synchronous overall cost of ahead was 213.81 ms. Do not infer a causal speedup from successful predictions alone.

The picture changes on predictable paths. On 100 drill steps at 100k leaves with uniform connectivity, 827 of 983 prepared counts were used. p95 fell from 105 µs without caching to 67 µs on demand and 37 µs with lookahead. Navigation plus preparation took 3.04 ms with ahead versus 5.04 ms without a cache, essentially tied with demand alone. The following comparisons are p95 microseconds on the same size, with the hub row using the hub distribution.

| Workload | Exact | Demand | Ahead | Prepared counts consumed |
|---|---:|---:|---:|---:|
| Repeated root | 65 | 20 | 63 | 0 |
| Adjacent roots | 90 | 65 | 35 | 0 |
| Reopen distant roots | 128 | 203 | 130 | 0 |
| Hub container | 59 | 28 | 313 | 0 |

An apparent advantage with zero consumed predictions is a warning about run noise, hash order and cache effects. At 100k leaves the median of nine mixed-trace p95s across seeds 42, 73 and 101 and three independent process repetitions per seed was 0.564 ms uncached, 0.654 ms on demand and 0.654 ms ahead. Keep caching a workload-dependent choice.

### Matched cold and warm replay

Run 100 mixed operations from the initial cut, undo the entire path in reverse order using normal toggles, then repeat the same 100. No undo cache participates. Warm includes previously touched pages and hash capacity, and possibly cache entries. First is a whole first traversal, not 100 individually flushed operations. Times exclude separately reported preparation.

| Seed | Method | First p95 ms | Warm p50 | Warm p95 | Warm p99 | Warm max |
|---:|---|---:|---:|---:|---:|---:|
| 42 | Exact | 0.898 | 0.172 | 0.826 | 1.783 | 1.815 |
| 42 | Demand | 0.915 | 0.174 | 0.754 | 1.650 | 1.747 |
| 42 | Ahead | 1.391 | 0.186 | 0.784 | 1.744 | 2.220 |
| 73 | Exact | 2.379 | 0.160 | 1.343 | 2.735 | 7.570 |
| 73 | Demand | 1.206 | 0.162 | 1.240 | 2.114 | 6.374 |
| 73 | Ahead | 1.406 | 0.152 | 1.110 | 2.956 | 6.034 |

The exact variant met the proposed warm 5/16/50 ms percentile objectives and the 100 ms cold p95 objective on both replays. With only 100 observations per pass the p99 is one sample below the maximum. All three are fast enough here that preprocessing, output volume and memory deserve more attention than speculative prefetch.

## 5. Software hierarchy, memory and engineering choices

The [software generator](src/workloads.rs) has exactly 2,000 repository roots, alternating two and three services, with 5,000 service subtrees of seeded relative sizes 1–8. Beneath services it reuses the original recursive tree. Each function selects nine distinct peers on a forward half-ring within its service and one function in either of two partner repositories at cyclic offsets 1 and 137. This creates a sparse, deliberately structured repository graph. It excludes same-repository cross-service dependencies and is not fitted to production traces. The old matrix cannot support this many depth-2 blocks. No reshaping or old-matrix timing was attempted.

At 10M functions, 100M pairs and seed 42, generation took 1.76 s, exact indexing 7.23 s and cold view initialization 256 ms. The forest starts with 2,000 nodes and 4,000 groups. Over 200 mixed steps it reached 2,921 visible nodes and 10,629 groups, with p50/p95/p99/max of 0.042/0.133/0.253/0.659 ms. The largest uniform 300-step view reached 3,373 nodes and 70,588 groups. Neither workload enforces the proposed simultaneous 1,000/5,000 display budget. The software result suggests precomputing the initial root graph once, since testing two million root pairs on every session start misses 100 ms before display work.

### Comparative decision table

Times in ms except construction. Memory in decimal GB or MB. Shared is approximate ready process RSS with the estimated sparse session rounded away or the dense session subtracted. Memory is process-level, including the graph. Original matrix cold column uses the 100-step first traversal. The three exact rows use seed 42 replay, with warm p95 and p99. Coarse rows use first-traversal p95 and p99. Inspector values for new methods are individual singleton samples from the 100 or 300-step mixed traces. Dashes mean no matched measurement.

| Method | Index s | Shared GB | Session MB | First p95 | Warm p95 | Tail p99 | Unrelated splits | Inspector | Implementation |
|---|---:|---:|---:|---:|---:|---:|---|---:|---|
| Full | 0 | ~0.89 | ~53 | — | — | — | Always scans graph | 2,614¹ | Low |
| CSR | 4.77² | ~1.73 | ~53 | — | — | — | Local, volume-sensitive | 2,614¹ | Low |
| Original matrix | 6.72 | ~1.75 | 53.5 | 99.66 | — | 110.37 | All split blocks | 2,614 | Medium |
| Undo | Matrix | ~1.75 | 53.5 + saved groups | — | — | — | Same on miss | 2,614¹ | Medium |
| Fixed width | 9.14 | ~2.07 | 0.96 | 1.193 | — | 2.295 | Local | 0.0016 | Higher |
| Volume cap | 8.08 | ~2.07 | 0.96 | 1.102 | — | 1.990 | Local | 0.0010 | Higher |
| Exact | 10.50 | ~2.18 | 0.96 | 0.898 | 0.826 | 1.783 | Local | 0.0034 | Medium |
| Exact + demand | 9.61 | ~2.18 | 0.96 + 1.05 | 0.915 | 0.754 | 1.650 | Local, collisions | 0.0039 | Higher |
| Exact + ahead | 9.16 | ~2.18 | 0.96 + 1.05 | 1.391 | 0.784 | 1.744 | Local, collisions | 0.0038 | Higher |

¹ Same Graph::ids implementation, timed on the matrix view only. ² Experiment 1 target CSR build. There the eight-step full and CSR maxima were 31.9 s and 7.35 s, with contention on the full run. Immediate undo p95 on the repeated target trace was 0.760 ms. Neither number characterizes a warm mixed replay. The three exact methods build the same index, so differences in construction reflect run variation. Target uniform builds across studies took roughly 8.4–11.6 seconds for the exact structure. The 5–10 s objective for a complete attribute-driven projection remains unproven.

### Storage accounting

* **Potentially shared across projections.** 100M pairs of u32 stable entity IDs would take 800 MB, with edge ordinal as canonical ID. Currently Graph stores DFS endpoints and thus belongs to a projection. Stable entity IDs, forward/inverse DFS maps and a shared relationship array would avoid that duplication. Two dense 10M-entry maps would cost about 80 MB per projection. Real metadata, strings and rule state are excluded.
* **Per projection.** Parent and end arrays take 8 bytes per node. The exact index adds one u32 offset per node plus sentinel, one u32 ID per pair and 12 bytes per 64 records per bit plane. At 24 planes this is about 42.4 + 400 + 450 = 892.4 MB of payload. Measured ready RSS rose from 0.886 GB to 2.178 GB. The extra roughly 400 MB is consistent with the final tuple-to-ID collection retaining allocation capacity and allocator effects. Budget using measured RSS until allocation reuse is verified. Zero-filled rule flags may also share physical pages.
* **Per session.** Dense proxies and closed flags previously cost 53 MB before groups. Sparse storage is estimated from hash capacities and approximate entry sizes, excluding allocator rounding. The largest estimate was 0.96 MB on seed 42's 100-step uniform trace, 3.16 MB on 300 steps and 0.60 MB on software. Optional cache storage is 1,048,560 bytes. These are estimates, not measured 100-user residency.
* **Temporary.** Two 8-byte arrays per pair during partitioning, destination codes, tree-generation scratch and staged group deltas. Exact target peak RSS was about 2.98 GB, versus about 2.18 GB ready. The benchmark separately allocates a 42 MB degree prefix after readiness. Linux peak includes all phases. The original matrix process reached about 1.85 GB including that prefix.
* **Capacity planning.** Twenty independent snapshots at 2.18 GB would approach 44 GB before refresh overlap. A hundred sessions at 0.96 MB would add about 96 MB before caches, compared with about 5.3 GB of dense state. These arithmetic scenarios assume equal cuts and no extra application state. Stable storage sharing and right-sized allocations need a separate measurement.

## 6. Correctness, limitations and recommendation

Release tests use both the existing TypeScript oracle and full Rust rebuild. The original 512 states cover masks, shadows and intermediate endpoints. A second TypeScript fixture compares rendered pair style and ID membership across 16 asymmetric transitions, including duplicate reversed records. Small generated walks compare every operation across exact, width and volume variants. Tests also cover empty adjacency, repeated pairs with distinct IDs, pagination boundaries, conservation including suppressed internal edges, hidden state restoration, one-slot cache churn, full-size cache reuse, disconnected work invariance and replay after 100 intervening reversals. [Cross-run checks](check_runs.py) validate common state metrics and replay inverses across 24,340 operation records. Those checks do not compare every large-graph ID.

The range methods require valid preorder forests, immutable unfiltered leaf-only records, distinct endpoints per record and u32 offsets. Parallel records have distinct canonical ordinals. Graph::new retains the baseline shadow pass, which can be quadratic for intermediate endpoints. Styling, rule changes, direct parent edges, shadowing and string render IDs remain outside the new index. The old baseline remains the oracle for those cases. Inspector membership is preserved, but reproducing the first canonical ID in insertion order without scanning a large group remains open.

**Rejected or deferred.** A table for every ancestor pair could create quadratic-in-depth contributions per relationship. A finer fixed global matrix risks a quadratic block array and moves the original boundary. An index of raw IDs per block pair would fix the disconnected scan but still pay for large connected cells. The wavelet representation tests the pair hypothesis directly without either limitation. Presence bitmaps alone discard multiplicity. Additional immediate reversal optimization has low expected value for mixed traces. The observed cost of one-child predictions gives little reason to precompute the entire next frontier on every click.

**Recommendation.** Share a versioned immutable exact index across sessions and use the sparse cut without prefetch by default. Keep the current implementation experimental. Cache the initial root view once, measure stable-ID remapping, and bound inactive snapshots during eventual refresh. A useful next test would compare a sparse enumeration of nonempty child pairs against the current quadratic child loop on wide, skewed real repository hierarchies. Profile initialization, canonical-order inspection, eligibility masks, group rehashing and actual delta delivery separately. Test 100 independent sessions before inferring throughput or freshness. No service, browser integration, production code change or CI change was made.
