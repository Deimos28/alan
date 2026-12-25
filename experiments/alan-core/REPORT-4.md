# Experiment 4 · Incremental exploration and projection coverage

## Executive summary

**Yes, with a boundary at the materialised selection.** On an immutable snapshot, one sparse session can combine exact rectangle subdivision, intermediate endpoints, ALAN shadowing and integer traffic sums. The display is maintained by deltas. A filter that changes the eligible universe currently requires a new selection and replay. The projection checker can often decide whether the evidence is already present, but that decision alone says nothing about whether recomputation will be fast.

* On the original 10M-leaf, 100M-pair trace, the 65,536-entry cache again lost all 70,378 answers at operation 298. Keeping active values reduced 300-step p95 from **113.84 to 6.08 ms**. At 600 operations the active map reached 169,910 relationships with p95 **7.68 ms**. Historical caching is optional.
* Work tracks changed **latent** links. A disconnected expansion elsewhere added zero count work. Randomly attaching endpoints across services made the root graph nearly complete and pushed p95 to **24.28 ms**. Immutable does not mean cheap to construct. Uniform structural and traffic indexes together took **20.33 seconds**.
* Query coverage, retained resolution and execution cost deserve separate checks. Bounds alone settled 96.26% of clustered groups at .9 and zero uniform groups. Broad ID lists could slow scans. Reuse depends on both selectivity and the information preserved.
* Start with native weighted projections and a thin client applying versioned deltas. The library compiles for bare WASM. The measured native projection footprint and the size of even a hypothetical navigation-only download argue for testing smaller fragments before committing to browser-side indexing.

## Method and reproduction

Starting point [0ba7356](https://github.com/Deimos28/alan/commit/0ba7356). See the [matrix](REPORT.md), [range index](REPORT-2.md) and [expressiveness](REPORT-3.md) experiments for baseline behavior. From experiments/alan-core on Linux x86-64 with Rust stable, Node 24 and Python 3, run sequentially. Scripts overwrite their own data4 CSVs. Allow at least 7 GiB free and several minutes.

```sh
cargo test --release
cargo run --release --bin coverage >data4/coverage.csv
cargo run --release --bin refine >data4/refine.csv
cargo run --release --bin probes >data4/probes.csv
python3 probes4.py
sh cliff.sh
sh deltas.sh
python3 summary4.py
cargo run --release --bin layout >data4/layout.csv
cargo build --release --lib --target wasm32-unknown-unknown
```

The last command requires the wasm32-unknown-unknown standard library. Benchmarks use Rust 1.101.0 release, virtual AMD EPYC 9V74, Linux x86-64, two CPU equivalents and 8 GiB cgroup. Each engine runs single-threaded, without pinning. Processes are independent. In particular no fresh aggregate sweep runs before a cached one in the same process. Some runs overlapped repository checks or compilation, particularly the two baseline processes. Absolute times are sensitive to host contention. No simultaneous UI users, agent load, ingestion, network, browser paint or layout. Latencies are native wall time, nearest rank, no discarded initial steps. The first traversal is cold at session level. It does not imply cold CPU or OS pages.

[Baseline rows](data4/cliff.csv) · [Baseline builds](data4/cliff-build.csv) · [Incremental rows](data4/deltas.csv) · [Incremental builds](data4/deltas-build.csv) · [Quantiles and work](data4/explore-summary.csv)

Each operation records zero-based index, count-index work, changes, sums computed, active groups retained, thread CPU and wall ns, allocations and bytes. Allocation counters use the Experiment 3 system allocator wrapper. Freed bytes include released old state. Wire encoding, state-size estimation and validation are outside the toggle timer. Baseline nav_ns includes the whole structural toggle. Incremental nav_ns sums inner cut phases only, excluding journal reconciliation, node changes, classification and weight updates. Use ns for the complete comparison. Cells and rectangles refer to structural counts and shadow checks. Each sum computation also traverses its own rank tree, counted separately as one computation. Raw visits are canonical records read for navigation, excluding construction and optional inspection. Baseline zeros for node and wire fields mean unmeasured. Baseline raw hits are also placeholders. The summary derives clear-cache hits from groups minus computations. Hash iteration can change exactly where the original cache clears.

## 4A · Active state versus a cache

**Hypothesis.** When a snapshot, eligibility, cut endpoints and presentation class are unchanged, the exact member set and its traffic sum are unchanged. Cache eviction should only affect the cost of returning to a region. A cache entry cannot substitute for the visible state.

### Reproducing the regression

10M leaves, 100M distinct uniform relationships, seed 42, original mixed trace. The [isolated baseline](src/bin/cliff.rs) preserves the 65,536-entry clear-on-capacity policy and avoids the preceding full sweep in Experiment 3. Hit rates are weighted by group occurrences.

| Prefix | Cache hits | p95 ms | Max ms |
|---:|---:|---:|---:|
| 100 | 97.27% | 6.71 | 13.25 |
| 150 | 98.00% | 13.25 | 72.97 |
| 200 | 97.57% | 14.86 | 123.28 |
| 300 | 86.55% | 113.84 | 220.44 |

At operation 298 the cut contained 70,378 groups. Exactly 70,090 persisted, 85 disappeared and 288 appeared. The cache missed 70,378 times. Structural work took 0.482 ms of 207.48 ms. The active engine computed 288 sums and took 0.634 ms including delta production. Across the 300 steps, 10,722,748 of 10,889,165 occurrences persisted (98.47%). The independent reviewer measured 215.79 ms p95 over 300 steps and a 646.78 ms maximum. We reproduced the work cliff at a lower absolute latency. A single clearing sweep can discard most of the preceding working set, including results inserted earlier in that same sweep. High prefix hit rates masked the cliff.

### Implementation

The [projection and session interface](src/explore.rs) borrows immutable endpoint and traffic indexes. Nodes use stable original DFS IDs within the snapshot, edges use original record ordinals. Private endpoint leaves follow Experiment 3B. The unchanged exhaustive and recursive rectangle strategies are still available. A session enables an optional [journal](src/cut.rs) at the cut's link and drain operations. Existing experiment callers leave it off.

1. Traverse only the opening or closing visible descendants for node additions or removals. Hidden descendant toggles update remembered state. Private leaves never reach the display.
2. Journal all touched latent keys. A restored branch can create and immediately refine intermediate keys. Coalesce on original unordered endpoint pair and resolve against the final latent map. The journal stores no historical aggregates.
3. Translate only these pairs. If a private endpoint is exposed, only unshadowed, exact direct records survive as solids. The full witness index in the rule-masked constructor includes hidden records and compares crossing multiplicity against all copies of the direct pair. Selected and full endpoint coordinate maps can differ. The selection supplies displayed counts and weights. Explicitly hidden endpoints and proxies are suppressed. Induced self-loops disappear inside the cut.
4. Retain the active map independently of history. A solid pair has exact-point membership, a dashed pair has subtree-pair membership. Within one immutable projection this fixes membership, even for equal-valued parallel records. Query traffic only for new or changed groups. A direct-mapped history table stores sums for departed pairs, checked against both IDs and style. Collisions evict a single slot. A complete flush leaves the active map untouched.
5. The same delta mutates the session display and an independent replica. Relationship replacements carry count, u64 sum and dashed flag. A version change rebuilds the selected view and replays remembered opens, invalidating all surviving pairs even when values coincide. This conservative slow path requires stable IDs and the same hierarchy. It is not a cheap filter toggle. Callers must assign distinct versions to different weights, selections and snapshots.

Canonical membership and TypeScript order are recoverable from the projection. IDs are not repeated on the wire. The active engine excludes canonical self-loops, repeated hierarchy membership and dynamic rule evaluation. Rule-hidden witnesses are distinct from a genuinely absent relationship in a new universe. The masked path keeps two complete indexes and was tested at small scale. Large cases use the unmasked path.

Let J be the number of latent link and drain events, D changed visible elements, Q actual count rectangles and A sum misses. In addition to the prior cut work, reconciliation costs expected O(J + D) map operations plus O((Q + A) log N) rank work including bounded byte-prefix fringes. Temporary staging is O(J + D). Active memory scales with remembered opens, cut adjacency and visible groups. There is no required visible-map pass. Worst cases include hash growth, broad restoration, dense output and expensive shadow tests. J can exceed D substantially. This localizes work to affected latent regions. It cannot guarantee work linear in final display changes.

### Matched navigation measurements

| Workload and strategy | Steps | p50 ms | p95 | p99 | Max | Sum computations |
|---|---:|---:|---:|---:|---:|---:|
| Uniform, fresh | 300 | 121.814 | 250.581 | 285.681 | 306.744 | 10,889,165 |
| Uniform, clear | 300 | 3.123 | 113.842 | 206.157 | 220.443 | 1,464,877 |
| Uniform, active | 300 | 0.556 | 6.080 | 15.424 | 64.396 | 166,417 |
| Uniform, active + history | 300 | 0.496 | 4.929 | 9.944 | 52.646 | 133,292 |
| Uniform, active | 600 | 0.627 | 7.683 | 13.680 | 64.396 | 368,887 |
| Uniform, active + history | 600 | 0.643 | 7.865 | 14.332 | 52.646 | 302,526 |
| Uniform, active, 10% intermediate | 300 | 0.458 | 5.421 | 10.407 | 49.858 | 162,807 |

The 600-step run reached 169,910 groups and 6,804 visible nodes. The first 300 steps are a prefix, not independent samples. No unchanged visible relationship needed reclassification on the leaf-only trace. Both baselines revisited every persistent group. Occasional large changes still exceeded 16 ms. At 100k leaves with 10% intermediate records and seed 73, 600 operations included 120 in-place modifications, reaching 89,223 groups. All compared variants agree on group counts, changes and total visible traffic at each common step. Baseline runs produce no UI delta.

The 600-step active trace issued 947,807 structural rectangles, 93,945 allocations and 368,887 sum queries, with 209,770 deletions and 47,758,489 retained group occurrences. Across the first 300 operations it allocated 62.36 MB versus 22.61 MB for the clear-cache loop. Allocating a journal, dirty map and explicit output trades allocation traffic for fewer rank traversals.

### Bounded navigation, locality and replay

At 100k leaves the bounded trace uses the uniform hierarchy but rewires each leaf to nine successors inside one of 1,024 blocks and one destination among five partner blocks. After opening 144 ancestors it cycles through adjacent blocks, a deeper child, backtracking and distant branches. Up to 1,192 nodes and 5,349 relationships. Replay uses 100 mixed steps, their reverse and the same 100 steps again with 10% intermediate endpoints. Results exclude setup and the reverse here. See CSV for all windows.

| Trace | History slots | Steps | p50 ms | p95 | p99 | Max | Sums |
|---|---:|---:|---:|---:|---:|---:|---:|
| Bounded steady, 73 | 0 | 1,056 | .098 | .172 | .235 | .414 | 56,740 |
| Bounded steady, 73 | 65,536 | 1,056 | .093 | .146 | .221 | .486 | 48,026 |
| Replay cold, 42 | 0 | 100 | .174 | .799 | 1.045 | 1.406 | 20,298 |
| Replay warm, 42 | 0 | 100 | .154 | .598 | .836 | 1.136 | 20,298 |
| Replay cold, 42 | 65,536 | 100 | .175 | .753 | .989 | .999 | 19,534 |
| Replay warm, 42 | 65,536 | 100 | .144 | .407 | .672 | .770 | 2,667 |

History saved 17,631 sums on warm replay, but added 1.57 MB per session and failed to improve 600-step p95 at either scale. Leave it off by default. In the disconnected control, 0, 1, 2, 4 and 8 distant splits gave identical work across ten toggles per stage. Every expansion used 28 rectangles, 1,159 index visits and 28 additions. Collapse used zero rectangles and 28 removals. All incrementally timed traces had zero raw edge visits.

### Memory and payloads

[Array accounting](data4/layout.csv) for 10,599,184 nodes and 100M pairs, decimal MB. Logical parent and end arrays 84.79, bit planes 300.00, rank 150.00, offsets 42.40 and IDs 400.00. The exact index alone retained 1,292.40 MB of measured allocator storage including spare capacity. Byte traffic sums added 2,812.50 MB. An estimated packed structural-only subset is 577.19 MB before headers, private endpoint maps, masks and alignment. This is a leaf-only estimate. No stripped implementation was built. Inspection needs ID recovery, and raw evidence for attributes. Even the structural subset is a substantial download. An entire weighted session plus projection exceeds wasm32's ordinary 4 GiB address space.

The unmasked uniform engine built in 14.83 + 5.50 s (endpoints and counts, then sums), missing the projection goal. RSS and process peak at that checkpoint were 5.35 GB, including the graph and owner maps. Build timings exclude source generation, session bootstrap and initial group sums. Peak includes prior generation. Baseline fresh RSS was 5.21 GB. Capacity-based active session estimates peaked at 13.25 MB for 600 steps, 0.71 MB bounded, excluding the validation replica. Map control bytes, spare buckets and allocator fragmentation make these estimates approximate. Total allocations in those two traces were 133.08 and 23.36 MB including temporary work and growth. Per-step freed bytes also include retired persistent entries.

The little-endian delta has an 8-byte version, five u32 lengths, 4 bytes per changed node, 8 per deletion and 21 per new or modified relationship. Measured p50/p95/max sizes for 600 steps were 6,960/57,664/548,234 bytes, with p95 encoding 15.45 µs. Bounded steady state used 1,268/2,612/2,633 bytes and 1.00 µs. Ordered delivery and a synchronized base are assumed. No compression, framing, checksums or retransmit costs.

### Sensitivity to endpoint placement

Same 10M/100M software hierarchy, 2,000 repositories, 5,000 services, seed 42, 300 mixed operations per row. The original software workload puts nine of ten relationships inside each service. The service control moves the first local destination per source to its own parent. The Experiment 3 random replacement instead chooses arbitrary containers with probability 0.1 per record.

| Destinations | Max groups | p50 ms | p95 | p99 | Max | Peak session MB |
|---|---:|---:|---:|---:|---:|---:|
| Leaves | 14,243 | .106 | .609 | 1.049 | 2.344 | 1.67 |
| Local parents, 10% | 14,179 | .108 | .650 | 1.150 | 2.651 | 1.68 |
| Random containers, 10% | 2,006,379 | .372 | 24.284 | 33.638 | 45.067 | 188.46 |

Random rewiring essentially fills the root-pair matrix. It changes the workload as well as endpoint category. The local variant stayed close to leaves. Output and incident degree matter even when unrelated relationships retain their values. These stress tests do not include initial display creation in the latency percentiles.

### Correctness

[Tests](tests/explore.rs) compare 4,800 randomized steps across 40 seeds against full recomputation and apply each delta to a second display. They check exact member order, uniqueness, sums, masks, reversed and parallel edges, remembered opens, history loss, collisions, and simultaneous changes of eligibility, version and traffic. Additional cases use actual TypeScript fixtures (16 unmasked states plus [384 masked states](tests/masked.mjs) across 24 mask combinations), a filtered shadow witness and a working set larger than cache capacity. Large runs check replica equality at the end and compare operation keys, group churn and traffic totals across common traces. They do not enumerate all IDs at target scale.

## 4B · Projection coverage

**Hypothesis.** Containment of record sets suffices to decide coverage. Answerability also depends on the statistics and the exact operation. [Checker](src/coverage.rs) · [136 decisions](data4/coverage.csv) · [adversarial tests](tests/coverage.rs).

The contract is deliberately small. A query asks for a count, integer weight sum or IDs over the same fixed disjoint endpoint rectangle. A catalog certifies a complete base selection, an exact current selection within it and the available representations. A row store, if present, contains one row per base record already assigned to its rectangle. IDs alone do not imply access to attributes. The optional count index is over the base. The current summary is over the view. Neither certifies a new rendered graph.

* **Coverage** uses conjunction intersection. Type and repository bitsets intersect, floors take max, days take min, restrictions on source team (payments) and unequal teams accumulate. Both endpoints must belong to the repository set. Time is age in whole days in [0, days) at one snapshot anchor. Scores are frozen integers in thousandths, inclusive lower bound, applicable only to co-change. Directions use original stored source even though structural pairs are unordered. Coverage requires the query to equal its intersection with the base, and the same snapshot. Invalid scopes and recomputed correlations return unknown.
* **Resolution** checks hierarchy, policy and cut, then tries a current answer, base count index or a row scan with every required column. A current exact frequency table can tighten a pure co-change floor. Width-100 histograms allow aligned boundaries. Marginal histograms do not answer joint predicates. Missing fields are a bit mask defined in the module. Changed hierarchy, policy or cut conservatively requests another materialisation even if a more general executor could recover.
* **Cost** is a separate choice. Metadata checks are constant work. Reading counts costs O(1) per group, frequency tails up to 1,001 bins, a base rectangle O(log N), scans O(base rows) and IDs at least their output length. Routes make no latency promise. Sections 4C and 4D time fixed-group implementations. This is a capability checker, without a general dispatcher for executing arbitrary combinations.

Base is calls plus co-change ≥.5 over 30 days at V. View is co-change ≥.9 over seven days. The three right columns have the base count index.

| Request relative to view | Rows, full attributes and current count + sum | Rows missing team, current count | Current frequency only |
|---|---|---|---|
| Current count | Visible | Visible | Visible |
| ≥.95 | Scan | Scan | Visible |
| ≥.7, 14 days or calls only, separately | Scan | Scan | Different |
| ≥.3, 60 days, ownership or V+1 | Data | Data | Data |
| Cross-team | Scan | Different | Different |
| Exclude a repository | Scan | Scan | Different |
| Exact base count | Index | Index | Index |
| Current traffic | Visible | Scan | Different |
| Current members | Scan | Scan | Different |
| New hierarchy | Different | Different | Different |
| Recompute correlation | Unknown | Unknown | Unknown |

Across eight catalogs the routes were 12 visible, 7 index, 17 scan, 32 missing data, 60 different materialisation and 8 unknown. Tests compare 500 random scope and column combinations on 4,000 generated facts, checking intersection and row collisions. Fifty pairs of indistinguishable three-record summaries have equal bounds, histogram and count yet different ≥.95 counts. Swapping the team assignments of two scores preserves both marginals and changes a joint query. No such tested ambiguity was classified as exact. This does not prove arbitrary catalog soundness. A lying completeness declaration or a changed time anchor under the same version breaks the premise.

A new universe removing a descendant witness can **reveal** a previously shadowed direct relationship. Masking that witness under ALAN's rules still suppresses the direct relationship. An aggregate display threshold can also drop a whole group after one deletion. Restricting records is therefore insufficient justification for deleting display edges in place. Use the replacement path when eligibility or witness semantics change.

## 4C · Retaining evidence

**Hypothesis.** Bounds avoid refinement when groups are homogeneous. Test the distribution of values *within* groups rather than relying on global selectivity.

[Implementation](src/evidence.rs) · [Raw](data4/refine.csv) · [Quantiles](data4/refine-summary.csv) · [Tests](tests/evidence.rs)

Scores are stored integers from 0 to 1,000. For [.95, .85, .75] the count is three, but only one member passes .9. Bounds prove that at least one and at most two pass. A bin starting at .9 gives the exact answer. Changing the population or observation window and **recomputing** the scores is outside this algebra. Pearson correlation, for example, needs aligned observation counts, sums, squared sums and cross-products over the requested population, plus an explicit missing-data policy. Filtering stored scores is a different operation.

Seed 42, 5,000 fixed disjoint groups of 200 records, 1M scores. Each method builds once per distribution. Each of 100 timed queries per threshold produces all 5,000 exact counts. Partial intervals always trigger refinement using the external contiguous score range or stored member IDs. The first result per configuration is compared group by group with a scan after timing. We also merge 50 pairs of neighboring summaries per step, varying their positions. This models the aggregation portion of merging disjoint groups. It excludes structural discovery and shadow changes. It does **not** time full navigation for each representation or recover child summaries from a parent. Scores occupy another 2 MB if retained. Entries use u32 slots including sorted scores. Live memory includes the per-group vectors and spare capacity.

| Uniform, ≥.900 | Payload / live MB | Build ms | Query p50 / p95 / p99 / max µs | Merge 50 p50 µs | Exact without external records |
|---|---:|---:|---:|---:|---|
| Count | .02 / .18 | .17 | 252 / 338 / 406 / 508 | 1.41 | Empty or trivial threshold |
| Count + bounds | .06 / .24 | 1.18 | 335 / 415 / 453 / 466 | 2.16 | All pass, all fail or interval resolves |
| Histogram | .24 / .40 | 2.08 | 31 / 36 / 76 / 128 | 1.87 | Aligned or empty boundary bin |
| Frequencies | 20.04 / 20.20 | 11.70 | 156 / 458 / 902 / 962 | 27.07 | Every discrete score threshold |
| Sorted | 4.02 / 4.18 | 9.21 | 95 / 246 / 324 / 593 | 169.44 | Every score threshold |
| Member references | 4.02 / 4.18 | .45 | 473 / 636 / 795 / 862 | 5.68 | Identity, no nontrivial score test |
| Threshold slices | .08 / .24 | 1.41 | 35 / 105 / 142 / 209 | 2.11 | .7, .9, .95 or equal bracketing counts |

Bounds use min and max. A width-100 histogram has 11 bins including 1,000. Partial bins give an interval by excluding or including the whole boundary bin. Slices use neighboring cumulative counts as bounds. No interpolation is reported as exact. Frequency and histogram merges add bins in O(bins), sorted queries use O(log group size) after sorting, sorted merges concatenate and re-sort here, IDs concatenate in linear time. Bounds and fixed slices merge in constant space. None alone recovers a conditional weight sum. Dedicated byte-sum indexes in 4A support the selected universe only. An average needs a matching denominator. Marginal scores lose associations with other fields.

| Distribution | All pass | None pass | Bounds refine | Raw visits | Bounds p50 µs |
|---|---:|---:|---:|---:|---:|
| Uniform | 0 | 0 | 5,000 | 1,000,000 | 335 |
| 0.1% at .999, rest below .6 | 0 | 4,098 | 902 | 180,400 | 95 |
| Random group center ±.02, clipped | 410 | 4,403 | 187 | 37,400 | 41 |
| Uniform .88–.92 | 0 | 0 | 5,000 | 1,000,000 | 335 |

At .900 a schema-only bounds checker without rows would decline all 20,000 tightening requests from a pure co-change universe starting at zero. Actual bounds suffice for 8,911 (44.56% of requests, all of the locally resolvable cases here). This measures avoidable refusals only for this constructed workload. Use a second, data-dependent interval check. At .913 the uniform histogram needed every score again, median 359 µs instead of 31 µs at .900. Even on clustered groups it read 119,400 scores versus 41,000 with bounds. Histogram resolution and grouping matter more than the global fraction that passes.

## 4D · Reuse across probes

**Hypothesis.** A broader result can save both construction and record visits only if it preserves relevant attributes or sufficient conditional statistics.

[Implementation](src/reuse.rs) · [Raw](data4/probes.csv) · [Quantiles](data4/probes-summary.csv)

All three queries use co-change and unequal teams over the base window. Q1 requires ≥.7, Q2 ≥.9 and Q3 ≥.8 with source team payments. Typed intersections canonicalize predicate order, duplicate constraints and irrelevant call floors. A Q1 ID list plus dereferenceable scores and source teams answers both refinements. A count alone answers neither in general. Sorted Q1 scores answer Q2. A second sorted list for payments also answers Q3. The latter plan declines changes to repositories and time. The complete prefix without Q1's tightened floor also supports lower floors down to .5.

1M directed facts from BASE, 5,000 runs of 200, seed 73. Mixed uses equiprobable kinds, independent teams among five and uniform [.5, 1] scores. Broad makes every record pass Q1. Each method returns an owned 5,000-count vector, 100 repeats per query in Q1/Q2/Q3 order with alternating conjunction order. Exact cache pays for three full scans at build and copies the matching vector on a hit. Builds shown once, with extra live allocations excluding input and returned vectors. No wavelet index is built for these fixed groups.

| Mixed method | Build ms | Extra MB | Rows per query | Q1 / Q2 / Q3 p50 ms | Q2 p95 / p99 / max ms |
|---|---:|---:|---:|---:|---:|
| Independent | <.001 | 0 | 1,000,000 | 5.279 / 4.518 / 5.541 | 5.551 / 18.972 / 19.339 |
| Exact cache | 16.62 | .060 | 0 | .00045 / .00046 / .00046 | .00049 / .00055 / .00224 |
| Q1 IDs | 8.20 | 1.049 | 240,696 | .623 / 1.144 / 1.239 | 2.120 / 3.409 / 3.652 |
| Prefix IDs | 9.68 | 2.097 | 399,838 | 2.031 / 1.222 / 2.080 | 1.979 / 2.783 / 3.207 |
| Conditional sorted tails | 9.96 | 1.012 | 0 | .032 / .031 / .024 | .047 / .066 / .069 |

Q1 membership avoids 759,304 record visits per mixed request. One ID build or conditional summary supports both refinements without building additional selection indexes. The eager cache computed three vectors once instead of 300 times, avoiding 297 evaluations for this deliberately repetitive sequence. A novel key misses. The broad control actually slowed median Q3 from 3.790 to 5.101 ms using Q1 IDs. The indirect scan saved no visits and allocated another 4.19 MB. A cheap sequential scan belongs in the candidate set. Sorted tails cost 17.10 ms to prepare on that control. An isolated request is unlikely to amortize this.

Raw, ID and conditional plans cost O(records), O(selected IDs) and O(groups × log group size) respectively. Cached output still costs O(groups) to copy. Invalidate on snapshot, row order or population, grouping, cut, time anchor, policy, selected attributes or statistic changes. The prototype uses an immutable borrow, context equality, typed scope and statistic. Missing context matches fall back to replanning. Only the exact cache is keyed by full query. Fixed-group results cannot safely be reused across arbitrary structural changes without stable group identities and evidence.

## Local computation and WASM

| Operation | With display and prior deltas | Additional information for independent computation |
|---|---|---|
| Apply next delta, restyle or threshold by visible count | Exact on a synchronized base | Ordered stream and version transitions |
| Open an unexplored branch | Insufficient | Hierarchy slice, incident partition and internal counts, endpoint maps and witness tests, matching sum planes or equivalent cells |
| Collapse | Possible for simple disjoint leaf groups with known parent mapping | General case needs latent links, including suppressed relationships, plus direct identity and shadow information |
| Reopen | Replay from the identical base only | Remembered descendant opens and current neighbor partition, or versioned evidence for re-refinement |
| Restrict records | Only when retained summaries resolve every affected group and policy is invariant | Compatible score summaries or rows, plus full witness coverage when masks apply |
| Relax selection | Current display generally insufficient | Check broader materialisation, then refine or rebuild |
| Weighted sums | Existing totals and proven disjoint unions | Conditional sum index or members with weights |
| Inspect canonical evidence | Counts and traffic do not identify records | ID permutation, original endpoint association and evidence store |

The computational modules operate on borrowed in-memory snapshots. Native benchmark binaries use Linux clocks, allocator instrumentation and RSS. Bare WASM disables the cut's phase clock. The release library compiled for wasm32-unknown-unknown. No browser timing, bindings, serialized index or fragment delivery was tested. Deltas update presentation, excluding a full latent cut, hidden toggles and previous values of removed groups. A client cannot invert every operation from that stream alone. A consumer must enforce sequencing and version checks externally.

## Recommendation, limits and next experiment

Use **immutable versioned projections, incremental active state and explicit coverage**. Keep stable evidence IDs and original source orientation outside the projection-local DFS order. Derive compact count indexes per useful grouping. Add sum planes only for frequently explored combinations. Maintain current groups and their presentation class per session. Keep historical values disposable. Route fixed-group questions through coverage and resolution checks before selecting exact vectors, sufficient conditional summaries, a range index or a sequential scan. Ensure shared UI and agent caches include the witness policy and never assume the displayed graph is complete evidence.

A simple multiplication of the uniform 5.35 GB process footprint by 20 gives roughly 107 GB without sharing. The measured sum arrays alone would cost about 56 GB across 20 projections. A hundred bounded sessions at the sampled active capacity would add about 71 MB before runtime overhead, compared with about 1.33 GB at the growing uniform maximum or 18.85 GB at the dense software maximum. These are sizing illustrations. They exclude builds in flight, shared storage savings, user concurrency, replicas and caches. No 300 QPS throughput claim follows from single-thread measurements.

The chief unresolved costs are constructing and refreshing weighted selections, memory for the second witness index, and initialising dense cuts. The masked constructor takes a reference graph whose static shadow preprocessing can itself be quadratic for intermediate endpoints. Only small cases exercised it. The benchmarked all-record constructor converts endpoints before that check. Direct solids are grouped by pair with canonical multiplicity, whereas TypeScript can emit separate parallel solids. Inspection reconstructs the individual IDs. Classification here covers dashed or solid, not arbitrary formatting rules. Forest preorder, one location per entity, valid u32 coordinates and stable identity assignment are caller contracts. A replacement across regrouped hierarchies needs a new session or an explicit mapping.

The bounded and fixed-group studies were smaller than target. The long native traces have one process per configuration, correlated steps, scheduling noise and limited tail samples. The validating replica and memory sampling touch session data between operations. The isolated cache loop avoids deliberate prewarming but validation itself may affect subsequent locality. This experiment measured no concurrent readers, full filtered navigation at target scale, cross-version rebuild latency, browser execution or network costs. No general implication solver, distinct-count engine or recomputation of correlations was attempted.

**Next experiment.** Measure exact filter transitions on a changing cut. Hold one full witness index fixed, alternate .7 and .9 co-change selections, then change team and time independently. Compare rebuilding each selected snapshot, reusing two indexed threshold slices and refining only unresolved groups using canonical evidence. Include an absent-versus-hidden witness control and verify each emitted delta against the TypeScript oracle. Record cold build and peak coexistence memory, p95 including replay, bytes needed to refine each incident region and the fraction of resolved groups. Those measurements can determine whether a browser should receive summary fragments or only presentation deltas.
