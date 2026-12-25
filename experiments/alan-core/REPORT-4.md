# Experiment 4 · Incremental exploration and projection coverage

## Method and reproduction

Starting point [0ba7356](https://github.com/Deimos28/alan/commit/0ba7356). See the [matrix](REPORT.md), [range index](REPORT-2.md) and [expressiveness](REPORT-3.md) experiments for baseline behavior. From experiments/alan-core on Linux x86-64 with Rust stable, Node 24 and Python 3, run sequentially. Scripts overwrite their own data4 CSVs. Allow at least 7 GiB free and several minutes.

```sh
cargo test --release
cargo run --release --bin coverage >data4/coverage.csv
sh cliff.sh
sh deltas.sh
python3 summary4.py
cargo run --release --bin layout >data4/layout.csv
cargo build --release --lib --target wasm32-unknown-unknown
```

The last command requires the wasm32-unknown-unknown standard library. Benchmarks use Rust 1.101.0 release, virtual AMD EPYC 9V74, Linux x86-64, two CPU equivalents and 8 GiB cgroup. Each engine runs single-threaded, without pinning. Processes are independent. In particular no fresh aggregate sweep runs before a cached one in the same process. Some runs overlapped repository checks or compilation, particularly the two baseline processes. Absolute times are sensitive to host contention. No simultaneous UI users, agent load, ingestion, network, browser paint or layout. Latencies are native wall time, nearest rank, no discarded initial steps. The first traversal is cold at session level. It does not imply cold CPU or OS pages.

[Baseline rows](data4/cliff.csv) · [Baseline builds](data4/cliff-build.csv) · [Incremental rows](data4/deltas.csv) · [Incremental builds](data4/deltas-build.csv) · [Quantiles and work](data4/explore-summary.csv)

Each operation records zero-based index, count-index work, changes, sums computed, active groups retained, thread CPU and wall ns, allocations and bytes. Allocation counters use the Experiment 3 system allocator wrapper. Freed bytes include released old state. Wire encoding, state-size estimation and validation are outside the toggle timer. Baseline nav_ns includes the whole structural toggle. Incremental nav_ns sums inner cut phases only, excluding journal reconciliation, node changes, classification and weight updates. Use ns for the complete comparison. Cells and rectangles refer to structural counts and shadow checks. Each sum computation also traverses its own rank tree, counted separately as one computation. Raw visits are canonical records read for navigation, excluding construction and optional inspection. Baseline zeros for node and wire fields mean unmeasured. Hash iteration can change exactly where the original cache clears.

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

At operation 298 the cut contained 70,378 groups. Exactly 70,090 persisted, 85 disappeared and 288 appeared. The cache missed 70,378 times. Structural work took 0.482 ms of 207.48 ms. The active engine computed 288 sums and took 0.634 ms including delta production. Across the 300 steps, 10,722,748 of 10,889,165 occurrences persisted (98.47%). A single clearing sweep can discard most of the preceding working set, including results inserted earlier in that same sweep. High prefix hit rates masked the cliff.

### Implementation

The [projection and session interface](src/explore.rs) borrows immutable endpoint and traffic indexes. Nodes use stable original DFS IDs within the snapshot, edges use original record ordinals. Private endpoint leaves follow Experiment 3B. The unchanged exhaustive and recursive rectangle strategies are still available. A session enables an optional [journal](src/cut.rs) at the cut's link and drain operations. Existing experiment callers leave it off.

1. Traverse only the opening or closing visible descendants for node additions or removals. Hidden descendant toggles update remembered state. Private leaves never reach the display.
2. Journal all touched latent keys. A restored branch can create and immediately refine intermediate keys. Coalesce on original unordered endpoint pair and resolve against the final latent map. The journal stores no historical aggregates.
3. Translate only these pairs. If a private endpoint is exposed, only unshadowed, exact direct records survive as solids. The full witness index in the rule-masked constructor includes hidden records and compares crossing multiplicity against all copies of the direct pair. Selected and full endpoint coordinate maps can differ. The selection supplies displayed counts and weights. Explicitly hidden endpoints and proxies are suppressed. Induced self-loops disappear inside the cut.
4. Retain the active map independently of history. A solid pair has exact-point membership, a dashed pair has subtree-pair membership. Within one immutable projection this fixes membership, even for equal-valued parallel records. Query traffic only for new or changed groups. A direct-mapped history table stores sums for departed pairs, checked against both IDs and style. Collisions evict a single slot. A complete flush leaves the active map untouched.
5. The same delta mutates the session display and an independent replica. Relationship replacements carry count, u64 sum and dashed flag. A version change rebuilds the selected view and replays remembered opens, invalidating all surviving pairs even when values coincide. This conservative slow path requires stable IDs and the same hierarchy. It is not a cheap filter toggle. Callers must assign distinct versions to different weights, selections and snapshots.

Canonical membership and TypeScript order are recoverable from the projection. IDs are not repeated on the wire. The active engine excludes canonical self-loops, repeated hierarchy membership and dynamic rule evaluation. Rule-hidden witnesses are distinct from a genuinely absent relationship in a new universe. The masked path keeps two complete indexes and was tested at small scale. Large cases use the unmasked path.

Let J be the number of latent link and drain events, D changed visible elements, Q actual count rectangles and A sum misses. In addition to the prior cut work, reconciliation costs expected O(J + D) map operations plus O((Q + A) log N) rank work including bounded byte-prefix fringes. Temporary staging is O(J + D). Active memory scales with remembered opens, cut adjacency and visible groups. There is no required visible-map pass. Worst cases include hash growth, broad restoration, dense output and expensive shadow tests. J can exceed D substantially. The result is local to affected latent regions, not a guarantee of work linear in final output changes.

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

[Array accounting](data4/layout.csv) for 10,599,184 nodes and 100M pairs, decimal MB. Logical parent and end arrays 84.79, bit planes 300.00, rank 150.00, offsets 42.40 and IDs 400.00. The exact index alone retained 1,292.40 MB of measured allocator storage including spare capacity. Byte traffic sums added 2,812.50 MB. An estimated packed structural-only subset is 577.19 MB before headers, private endpoint maps, masks and alignment. This is a leaf-only size calculation, not a working stripped implementation. Inspection needs ID recovery, and raw evidence for attributes. Even the structural subset is a substantial download. An entire weighted session plus projection exceeds wasm32's ordinary 4 GiB address space.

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

[Tests](tests/explore.rs) compare 4,800 randomized steps across 40 seeds against full recomputation and apply each delta to a second display. They check exact member order, uniqueness, sums, masks, reversed and parallel edges, remembered opens, history loss, collisions, and simultaneous changes of eligibility, version and traffic. Additional cases use actual TypeScript fixtures, a filtered shadow witness and a working set larger than cache capacity. Large runs check replica equality at the end and compare operation keys, group churn and traffic totals across common traces. They do not enumerate all IDs at target scale.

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
