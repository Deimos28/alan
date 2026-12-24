# How far can ALAN navigate on a fixed projection?

**The two-level matrix plus CSR is the best candidate tested for broad navigation. It misses the latency goal on mixed-depth tails.** On 10M leaves and 100M distinct pairs the 100-step mixed trace had a 0.149 ms median, 101.54 ms p95 and 133.05 ms maximum. Computation alone can exhaust the entire interaction budget. The matrix occupied about 1.8 GB with the graph and one view. A repeated root toggle stayed below 5 ms, and caching the immediate inverse kept it below 1 ms. These results cover count updates with lazy identities and leaf-only relationships.

## Scope and model

A snapshot is a rooted forest over N entities and M undirected canonical relationships. A session supplies a set of collapsed nodes. Every endpoint maps to its highest collapsed ancestor, or itself if no ancestor is closed. Expanded parents remain visible. For distinct leaf pairs, the weight of a displayed edge equals the number of eligible relationships crossing the corresponding regions. Internal relationships remain in the snapshot and can reappear. Conservation in this sense depends on endpoint eligibility and the parent rules below.

The input begins after projection. ALAN’s projection code resolves row identities and path references, and the style pipeline supplies explicit visibility masks. This experiment assumes integer IDs in DFS preorder and keeps editing, reparenting, attributes, rollups, rules, styling and rendering outside the core. The roadmap's scale proposals include viewport culling and WASM. Neither alone removes the graph-wide work in the existing pipeline.

### Semantics pinned to commit 8478b06

The README’s high-level description and the visual-leaf comments omit exceptions. I used the final output of `src/visibility.ts` as the contract.

* Collapse hides descendants transitively. Explicit hiding applies to named nodes only in this function. A hidden endpoint or edge is ineligible for lifting. A hidden proxy cannot receive a lifted edge. Rules are fixed for the snapshot.
* Suppress a loop introduced by lifting. A lifted relationship can only land on two visual leaves. An unchanged direct relationship touching an expanded parent stays solid unless shadowed. Thus conservation does not imply a line for every possible intermediate endpoint.
* The shadow search uses **all** canonical edges, including rule-hidden ones. Subtrees include their roots, so a finer endpoint on just one side suffices. Another copy of the same undirected pair does not qualify. `graph.addEdge` rejects ancestor links, while the visibility function operates on the graph it receives.
* Canonical relationships at visual leaves with a collapsed endpoint join the dashed group. The first genuinely lifted ID precedes directly attached IDs even when the latter appear earlier in the file. The Rust key normalizes orientation. Parallel solid edges share a count but can be enumerated separately. There is no string render-ID generation. A canonical self-loop is distinct from a loop caused by lifting.
* `tests/oracle.mjs` imports the production module unchanged. The integration test checks hidden nodes, rendered solids (hence their hidden complement), dashed pairs, counts and ordered IDs in 512 states of one forest with reversed duplicates, parent links across trees and masks. The randomized CSR test checks 1,600 transitions against full, including hidden toggles, loops and arbitrary pairs. Six generated graphs exercise matrix refinement and reversal against full. Tests compare group content and proxies. They do not prove UI equivalence, validate malformed forests, or compare the full application on millions of rows.

### Where work accumulates

TypeScript propagates hidden IDs by repeated passes, walks endpoints up the tree, constructs string-keyed groups and identity arrays, and may scan all edges per shadow candidate. Cached descendant sets and queue shifts add overhead. The renderer still updates display styles for all nodes and edges. Numeric rollups concatenate arrays and sort for exact medians, and node contexts can search rows linearly. Accelerating visibility cannot remove those costs. No TypeScript speedup ratio is claimed.

## Algorithms

Let S denote the toggled subtree size, I its incident relationships, G the active group count, B the number of blocks and K the number of nonzero block pairs. Hash operations use expected constant time.

| Method | Preparation beyond base graph | Per toggle | Extra storage |
|---|---|---|---|
| full | None | O(N + M) | O(N + G) session |
| csr | O(N + M) | O(S + I) | O(N + M) shared |
| matrix | CSR plus O(N + M + B²) | CSR for deep toggles, shallow bound below | O(B + K) retained plus O(N + B²) scratch |
| undo | Matrix plus a saved previous cut | O(S) on reversal, otherwise matrix plus O(G) copy | O(G) session |

Every graph caches shadow flags once. With P edges touching intermediate nodes, the current exact preprocessing can cost O(PM) in addition to the linear layout pass. This is a serious remaining limitation. P is zero in performance runs. The shared classifier retains masks, dash state and shadow semantics in full and CSR. All methods retain the original edge array. Inspector expansion scans O(M) for one group and allocates its IDs on demand. Streaming all IDs or deriving heterogeneous styling per click would change these timings substantially.

DFS intervals make descendant tests and subtree iteration cheap. CSR stores canonical IDs in contiguous incidence lists. Remove old contributions, update only the subtree's proxies in preorder, then add new contributions. Process an internal relationship only at its first endpoint. This avoids an edge-sized visited set. It still pays twice for incident relationships even when the output barely changes.

### Lookahead and a hybrid index

Use every grandchild of a root as a block (1,024 here). Accumulate the upper triangle of a temporary dense array, then retain weighted sparse rows in both directions. Each cell represents a child-to-child count. Mapping row and column endpoints to current proxies gives a cell, a marginal or a grand total as needed. Internal block edges need no entry while that block is closed. The initial all-closed view uses the same rows.

When a root or its child toggles, subtract and restore the affected rows, skipping cells touching a split block. Recover those contributions from raw adjacency lists of split blocks with an endpoint inside the affected subtree. The correction scans even unrelated split blocks. For R incident row entries, T nodes in split blocks and J adjacency visits there, a conservative time bound is O(S + B + R + T + J log B). The logarithm comes from binary search for block ownership. Lower toggles use CSR directly. This handles mixed depths without allocating a matrix for every ancestor pair.

The fast path explicitly requires unfiltered, loop-free leaf relationships, internal roots and first-level children, and at most 4,096 blocks. It assumes toggles on containers. Arbitrary static parent links and rule masks require full or CSR. Sparse rows are useful for locality but expensive when nearly all cells exist. A dense retained triangle is a plausible improvement for uniform graphs. A bitmap of neighbor presence alone would lose multiplicity and identities.

Preparation runs synchronously on one thread. The matrix_us column isolates the extra work a background builder would need after CSR. This is a shared two-level prefetch experiment. It does not measure overlap, cancellation or contention of asynchronous tasks. The undo cache swaps group maps on an immediate reversal and still repairs every proxy in the subtree. It must own the complete mutation sequence for its session.

## Measurements

Linux 6.18.64 x86-64, virtual AMD EPYC 9V74, two CPU equivalents and 8 GiB cgroup memory, Rust 1.101.0 release defaults, single-threaded, Node 24.22.3 for differential tests. No pinning or control over host neighbors. One process per row, deterministic input and trace, standard randomized Rust hash tables. See [commands, distributions and timer definitions](README.md) and [raw measurements](results.csv). Two warm-up operations precede each trace. Each percentile describes variation across that sequence, not uncertainty across independent runs.

### Uniform mixed navigation

Milliseconds per toggle. The 24-operation large run has only one sample above p95. For eight operations p95, p99 and max coincide.

| Leaves / pairs | Steps | Method | p50 | p95 | p99 | Max |
|---|---:|---|---:|---:|---:|---:|
| 10k / 100k | 120 | full | 3.33 | 7.13 | 8.47 | 15.36 |
| | | CSR | 0.022 | 0.619 | 1.16 | 2.07 |
| | | matrix | 0.020 | 0.193 | 0.749 | 0.825 |
| 100k / 1M | 100 | full | 34.70 | 38.70 | 56.12 | 95.38 |
| | | CSR | 0.035 | 2.39 | 17.88 | 20.60 |
| | | matrix | 0.029 | 0.727 | 2.67 | 2.67 |
| 1M / 10M | 24 | full | 440 | 541 | 561 | 561 |
| | | CSR | 0.265 | 305 | 308 | 308 |
| | | matrix | 0.310 | 5.24 | 8.51 | 8.51 |
| 10M / 100M | 8 | full¹ | 24,485 | 31,931 | 31,931 | 31,931 |
| | | CSR | 1,002 | 7,346 | 7,346 | 7,346 |
| | | matrix | 3.83 | 119.12 | 119.12 | 119.12 |
| 10M / 100M | 100 | matrix | 0.149 | 101.54 | 108.15 | 133.05 |

¹ The full target row came from the initial feasibility run while other jobs shared the CPU. Treat it as an order-of-magnitude observation only. The remaining published rows ran serially. Raw CSV includes zeroes for the two inapplicable cache and matrix fields on this earlier full run.

The eight-step prefix reaches only 80 nodes and 2,231 groups. CSR examined 3.64M distinct incident relationships per toggle on average. The hybrid reported 76,484 raw work units on average, in addition to processing matrix rows. Both changed 348 visible elements per step on average. See the README for different counting conventions. The longer mixed trace reaches 1,282 nodes and 24,899 groups, changing 545 elements per step on average. Many cheap deep toggles pull the median down. The expensive clicks remain. Separate per-phase profiling would be needed to attribute those tails between proxy repair, cell processing and split correction.

On the same target graph, 100 repeated toggles of one root had matrix p50/p95/p99/max of 3.59/4.00/4.65/4.81 ms. With undo these were 0.659/0.760/0.833/0.913 ms. All 100 toggles hit after warm-up, and the cut never exceeded 24 nodes and 253 groups. This meets the repeated-computation objective for a narrow case.

### Sensitivity at one million relationships

Each row holds input and trace constant across columns. These are p95 milliseconds over 100 steps. Do not isolate a distribution effect by comparing different rows, since the trace also changes.

| Distribution / trace | Full | CSR | Matrix | Undo | Hits / 100 |
|---|---:|---:|---:|---:|---:|
| Uniform / mixed | 38.70 | 2.39 | 0.73 | 0.59 | 5 |
| Local / random | 9.37 | 1.52 | 0.24 | 0.23 | 1 |
| Skew / drill | 37.37 | 32.17 | 7.00 | 7.70 | 25 |
| Hub / first root | 36.22 | 19.11 | 2.69 | 0.007 | 100 |
| Uneven / adjacent | 37.38 | 92.29 | 3.09 | 3.10 | 50 |
| Dense / repeat | 40.89 | 10.92 | 2.58 | 0.007 | 100 |

CSR sometimes loses to full. On uneven adjacent navigation it reclassified an average 407,822 incident pairs twice, with indirect edge reads and hash deletions. The matrix visited no raw relationships there. Both changed just 202 visible elements on average. A hub under a split block can still force expensive refinement. Repeated reversal is a particularly favorable cache workload. On the drill trace, even 25 hits failed to improve p95.

At 10M relationships the mixed trace reached 267 visible nodes and 5,258 groups. The medium trace reached 1,015 nodes and 15,338 groups. Roughly 1,000 visible nodes do not imply 5,000 visible relationships. With 1,000 mutually connected regions there can be 499,500 distinct displayed pairs. A rendering budget needs an explicit policy for such dense cuts.
### Memory and construction

Before scaling up, the two u32 endpoints cost 8 bytes per relationship and CSR adds two u32 IDs (8 more). Two byte-wide flags for filtering and shadowing bring the logical total to 18 bytes per relationship. Per entity, parent and interval end take 8 bytes, explicit hiding 1, CSR offsets 4 plus a sentinel, and each view 5 for proxy and closed state. At 10.6M nodes and 100M pairs this predicts about 2.0 GB including one view before block rows, group tables and scratch. The largest temporary arrays add tens of MB at this block count. The 10M-pair CSR process stayed below 180 MB resident, consistent with proceeding under the 8 GiB limit.

Measured matrix RSS at 100M pairs was 1.803 GB (decimal), about 18.0 bytes per relationship including all entity overhead or 170 bytes per node including all relationships. These two normalizations describe the same memory. All-false masks can share zero pages. Peak and final RSS were indistinguishable at this scale. At 1M pairs the uniform matrix took 39.7 MB final and 41.9 MB peak versus CSR's 20.4 MB final. Local matrix storage was cheaper at 20.8 MB final. These measurements omit labels, original rows and external ID maps.

In the eight-step target matrix run, synthetic generation including the DFS tree and static flags took 5.059 s. Indexing took 7.917 s, including 2.071 s of block preparation. The initial view then took 64 ms. This yields 13.04 s from synthetic start. A prebuilt integer graph puts indexing within the 5–10 s objective on that run. Reconstructing a projection from attributes would require grouping, stable ID remapping and edge resolution, none measured. There is no demonstrated 10-second projection build. Even preparing only the shared matrix took seconds, too long to start on each click.

A single shared snapshot fits here. As arithmetic estimates, 20 independent copies at 1.8 GB approach 36 GB. An additional 100 views at 53 MB each add about 5.3 GB before group tables, and refreshing snapshots creates overlap. These are sizing estimates without load testing. The synthetic forest's 16 roots and 128 first-level children do not reproduce the proposed 2,000 repositories or 5,000 services. The fixed block cap alone precludes assuming the same matrix layout will work there.
## Recommendation and next experiments

1. Keep the immutable snapshot and canonical IDs native at target scale. Share adjacency and summaries across sessions. Build replacements off the interaction path, publish a version atomically and retain the prior version for pinned readers. A one-to-two-minute refresh window seems useful for batching. Actual refresh time, memory overlap and throughput at 300 queries/s remain open.
2. Keep CSR as the exact fallback. Prioritize a **cost-based choice of block boundaries** using incidence volume and output cardinality, with smaller blocks around hubs. Test indexing the raw IDs by block pair so a shallow toggle that touches a split block scans only relevant cells. Compare that extra storage against selectively caching child matrices for hot pairs. Prefetch under a fixed byte budget and measure useful hits, discarded work and latency during builds. A global hierarchy of all ancestor pairs can generate O(M depth²) contributions.
3. Replace per-session dense proxy repair with a sparse cut over DFS intervals if session memory or broad-toggle latency dominates. Test lookup costs on the deep fallback. Build a static subtree-pair existence index for shadows before benchmarking many intermediate links. Validate eligibility, direct-edge merging, style homogeneity and lazy ID pagination against production fixtures.
4. Send versioned visible differences and fetch inspector IDs separately. At target scale a WASM32 worker would devote a large share of its 4 GiB address space to one graph before temporary copies, rendering or other application state. The portable Rust library uses integer arrays and no system calls. The Linux benchmark reads procfs. Browser/WASM compilation, memory limits, transfer, serialization, layout, paint and network latency remain unmeasured. Try a worker with smaller snapshots or bounded tiles first.
5. Collect representative regroupings and interaction traces with about 1,000 visible nodes and 5,000 edges simultaneously. Run a crossed distribution/trace study over multiple seeds, include heavily split cuts and high-degree proxies, and measure server queueing and end-to-end browser latency separately. Neither the 100 ms end-to-end objective nor concurrency follows from single-threaded kernel timings.
