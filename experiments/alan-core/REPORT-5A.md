# Experiment 5A · Can remote ALAN feel local?

[Phone gallery](data5a/gallery/README.md) · [Quantiles](data5a/summary.csv) · [Full-scale log](data5a/target.jsonl) · [Network log](data5a/network.jsonl)

Experiments 5A and 5B ran independently from the same starting revision. [Experiment 5B](REPORT-5B.md) runs the current application and the Rust engines on a graph extracted from microsoft/vscode. Its data is in `data5b/`, this report's in `data5a/`.

## Executive summary

**Only at smaller visible scales in this environment.** The 10M-leaf, 100M-pair software graph and a real browser ran together. At a 20 ms RTT setting, native p95 was 5.47 ms and input to the frame proxy was **428.5 ms p95** over 16 operations. A much smaller underlying graph with about 5,000 displayed links was slower still. Waiting for the browser to update and draw a mostly unchanged graph dominated these runs. With six root nodes the network became clearly visible in the results.

These are loopback experiments with Chromium network emulation and a software-rendered canvas. The native timings in [Experiment 4](REPORT-4.md) alone would have predicted the wrong user experience. The data do not establish hardware-accelerated desktop latency or real WAN performance.

## Run locally

Starting revision [c85f5cf](https://github.com/Deimos28/alan/commit/c85f5cf). From a checkout with the production dependencies installed (npm ci at repository root), use Linux, Rust stable, Node 24, Python 3, Chromium, Playwright and FFmpeg with libx264. No service is deployed. The runner spawns and stops its own loopback server. Stop the manual demo before running it.

```sh
cd experiments/alan-core
npm install --no-save --no-package-lock --prefix web5 playwright@1.62.1
export CHROMIUM=/usr/bin/chromium
rustup target add wasm32-unknown-unknown  # needed for the local kernel check
sh run5.sh demo small    # http://127.0.0.1:4317/
sh run5.sh test          # Rust, browser differential and adversarial checks
sh run5.sh short         # results in target/short.jsonl
sh run5.sh all           # overwrites data5a, including the gallery
sh run5.sh gallery       # only regenerate screenshots, trace and movies
python3 summary5.py      # recheck recorded samples and aggregate
```

The complete run needs several minutes, a free port 4317 and room for one full weighted projection plus Chromium. Use an isolated machine with at least 8 GiB available. The lab accepts one active tab. A new page starts a new session. Use the hierarchy buttons, double-tap containers, drag or wheel on the canvas, tap an edge to inspect it, or use **Next step** from the initial state to follow the trace. Reload to restart a trace after manual edits. Try `?mode=full`, `?mode=undo`, `?mode=history` or `?mode=hybrid`. Other server fixtures are `typical`, `wide`, `software` and `uniform`. Use `?layout=model` for uniform stress, which starts at 37,594 groups. The model diagnostic deliberately skips drawing.

## Architecture and data flow

1. [Rust server](src/bin/lab5/main.rs) constructs a versioned immutable [projection](src/explore.rs), exact endpoint index and byte traffic planes. One exploration session owns the sparse cut and active aggregate map. A bounded request channel serializes complete messages from loopback HTTP/1.1 connections. Persistent HTTP keeps request/reply boundaries explicit and works with browser throttling. There is no push stream, TLS, authentication, database or production hardening.
2. The browser POSTs an operation ID, projection, session, snapshot, base revision, action and arguments. Responses echo identity and include base and result revisions. JSON carries sorted node upserts with parent, compound and open flags, link upserts keyed by unordered endpoints, deletions and resulting cardinalities. Count, sum and dash state travel together. New and sync replies are complete snapshots. A bounded inspection request retrieves up to 16 IDs in index order. Browser memory never holds a target-scale index.
3. [Browser replica](web5/app.mjs) validates the envelope, applies the change, then [adapts the ALAN renderer](web5/view.mjs). Both paths import production [initCytoscape and its stylesheet](../../src/renderer.ts). Parents auto-size, lifted edges are dashed, and pan, zoom, selection and conditional traffic highlighting remain available. Full replacement rebuilds the Cytoscape collection. Delta mode batches changed elements. Both refresh the hierarchy list and compute deterministic synthetic preset positions. The adapter avoids a second lifting pass over an already lifted graph. It does not import React panels, editing, the DSL or heterogeneous stripes. Parallel solids share one counted link, with separate evidence IDs.
4. Production ALAN normally uses manual preset positions. The synthetic fixture supplies anchors, with grid repacking as a diagnostic. There is no automatic transition animation in this path. The graph and HTML tree remain separate. All links are sent and modeled. The explicit local count control displays how many links it shows.

## Environment and endpoints

Single user, Debian 13 x86-64, virtual AMD EPYC 9V74, two CPU equivalents and 8 GiB cgroup. Rust 1.101 release, Vite 8 production bundle, Node 24.22, Playwright 1.62.1, Chromium 156.0.8078.79 headless, 1160 × 760 CSS pixels, DPR 1. System Chromium launched through Playwright with its default automation flags, including headless, disabled background timer throttling, no sandbox and disabled shared-memory usage, plus explicit `--disable-gpu`. Cytoscape Canvas2D used software rendering. No claim about physical GPU availability or timings on a user's device.

[Harness](web5/bench.mjs) uses real mouse clicks on a deterministic trace button. Separate tests exercise individual tree buttons and select controls. Timing starts at pointerdown event time, or handler entry for programmatic selection. Every operation waits for its predecessor. Browser intervals use performance.now and DOM event timestamps. Server intervals use Instant. No clock epochs are subtracted across machines.

| Field in raw JSONL | What it measures |
|---|---|
| event, dispatch | Input to handler and fetch dispatch, including any client wait |
| feedback | Second animation callback after updating the status text. A paint opportunity proxy. Fast completions can supersede the busy state |
| queue, native, serialize | Complete request handed to owner until dequeue, then command computation and JSON formatting. Excludes HTTP framing and socket reads |
| ttfb, wait, transport | Fetch to headers, fetch to complete body, then residual wait after server phases. Residual includes browser scheduling, CDP and IPC |
| bytes, req, transfer | Actual uncompressed response and request body lengths, then Resource Timing transferSize where available. Chromium's header allowance is an estimate |
| decode, mutate, layout | UTF-8 and JSON decode, replica mutation, then anchor computation |
| render, draw, complete | Synchronous Cytoscape and tree update, wait to Cytoscape render event and cumulative input to that event |
| correct, stable | Elapsed time at the **next animation callback after the renderer event**. The update has reached the canvas drawing path. No physical display timestamp. Preset layout is synchronous, so stable uses the same proxy |
| gaps, tasks | Animation callback intervals and observed PerformanceObserver long-task durations overlapping the step. Gaps above 25 ms indicate delays. These are not compositor drop counts |
| model | Input through state-only application and coordinate calculation, without rendering |

A callback can be delayed by a second redraw. Keep complete and correct separate. The status proxy can likewise be blocked after a quick response. Long-task delivery may lag. Displacement counts compare common preset anchors, excluding automatic compound bounds and camera motion. Memory and cgroup CPU counters are sampled between steps, not continuously profiled. Recording and trace capture run separately. Some later controls overlapped repository checks, including the light-instrumentation run. They are unsuitable for precise overhead subtraction.

## End-to-end results

All times in ms. Nearest rank. In the short rows p95 and p99 are maxima, not reliable tail estimates. See [summary](data5a/summary.csv) for p50, p90, p95, p99, max, sample counts, open/close splits, repetitions and phase statistics. Serial phases have different maxima and their quantiles do not add.

| Rendered workload, 100 Mbps | RTT setting | n | Native p95 | Wait p50 | Update p50 | Draw p50 | Correct p50 | Correct p95 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Software delta | 20 | 16 | 5.47 | 26.7 | 45.5 | 269.3 | 367.7 | 428.5 |
| Software delta | 50 | 16 | 1.36 | 56.5 | 47.8 | 263.4 | 398.3 | 463.4 |
| Software full | 20 | 8 | 1.54 | 45.2 | 139.7 | 868.8 | 1,131.6 | 1,442.2 |
| Bounded delta | 0 | 8 | .43 | 10.8 | 34.0 | 459.1 | 1,053.1 | 1,138.4 |
| Bounded delta | 20 | 8 | .53 | 26.1 | 30.3 | 491.1 | 1,050.8 | 1,132.8 |
| Bounded delta | 50 | 8 | .94 | 56.9 | 30.7 | 480.0 | 1,076.3 | 1,237.2 |
| Bounded delta | 100 | 8 | .64 | 106.4 | 30.3 | 487.5 | 1,155.6 | 1,210.3 |
| Bounded delta | 200 | 8 | .37 | 207.6 | 30.7 | 490.4 | 1,269.4 | 1,336.2 |
| Bounded full | 50 | 8 | .85 | 69.2 | 157.2 | 1,485.6 | 2,333.0 | 2,813.6 |

**Full-scale end-to-end.** Seed 42, original software generator, 2,000 repositories, 5,000 services, 10M leaves and 100M relationships. All 2,000 roots and 4,000 initial links were rendered. The opening 16 operations of the original mixed trace were used for deltas, the first eight for full replacement. At 20 ms the median decode, mutation and layout costs for deltas were below 1 ms each. The 16-step trace registered 17 frame intervals above 25 ms and 23 long-task observations. Feedback p95 reached 377 ms versus 32 ms at the 50 ms setting. A reply landing before the status frame can delay even acknowledgement.

**Smaller end-to-end.** The bounded fixture uses Experiment 4 seed 73, 100k leaves, 1M relationships, local blocks and five partner blocks. After 144 server setup steps, 1,168 nodes and 5,120 links are already visible. The same eight steps drill down, visit siblings and a distant block and backtrack. Even the renderer-event endpoint alone was 549 ms median at 20 ms. The result is sensitive to visible geometry, density and styling. Fewer underlying records do not guarantee cheaper drawing.

## Network sensitivity and payloads

Only API traffic after startup was throttled. Chromium CDP Network.emulateNetworkConditions set one latency value, with symmetric throughput in decimal bytes/s. The server added no delay. For jitter we cycled 51, 76, 31, 111, 21, 61, 41 and 36 ms. A one-byte ping at each nominal rate measured actual wait. In the first small run, medians of five warm pings were 4.0, 24.4, 54.9, 104.6 and 204.5 ms. CDP can overlap the simulated delay with server work. The residual is not a physical wire-time measurement.

| Small commerce fixture | Correct p50, runs 1 / 2 | Correct p95, runs 1 / 2 | Feedback p95, runs 1 / 2 |
|---|---:|---:|---:|
| 0 ms | 45.6 / 46.9 | 47.3 / 79.6 | 38.6 / 60.3 |
| 20 ms | 47.3 / 47.5 | 62.0 / 63.8 | 39.3 / 44.0 |
| 50 ms | 80.0 / 80.2 | 197.6 / 90.8 | 58.2 / 31.1 |
| 100 ms | 130.2 / 130.7 | 134.0 / 147.1 | 30.3 / 31.0 |
| 200 ms | 230.1 / 230.8 | 240.5 / 249.6 | 30.3 / 30.3 |
| Jitter | 79.7 / 79.3 | 146.7 / 145.9 | 33.9 / 34.9 |

Each cell compares two fresh contexts of 32 operations each, 100 Mbps. These are repeated eight-step paths on one server process. Both runs passed the 20 and 100 ms navigation goals. One missed at 50 ms. The nominal 0 ms case still includes scheduling, transfer shaping and frame alignment.

| Bounded, 50 ms setting, 8 steps each | Full wait p50 | Delta wait p50 | Full correct p50 | Delta correct p50 |
|---|---:|---:|---:|---:|
| 100 Mbps | 69.2 | 56.9 | 2,333.0 | 1,076.3 |
| 20 Mbps | 117.8 | 57.7 | 2,444.2 | 1,052.1 |
| 5 Mbps | 299.8 | 61.3 | 2,581.7 | 1,140.0 |

One POST per normal remote toggle. At 100 Mbps p95 bodies were 153,410 versus 2,466 bytes on the bounded graph. Software p95 was 188,253 versus 2,944 bytes at 20 ms, over different prefix lengths. JSON includes metadata absent from the compact Experiment 4 binary format. There was no live compression. TransferSize generally added a conventional 300 bytes. It does not measure TCP overhead. Operation records include request body size. No packet capture was performed.

## Reversibility and state consistency

[History implementation](web5/history.mjs) · [Measurements](data5a/history.jsonl) · [Adversarial checks](data5a/checks.json)

A recorded transition retains both changed sets, prior node and link values, open flags and the two state tokens. Immutable snapshot, selection and session are implicit in the lifetime of the journal. Lookup requires an exact adjacent token and matching command. Returning by a different path is a safe miss. Limits are one or twelve transitions and two million ASCII JSON bytes measured over the entries. These are logical bytes, not a JS heap cap. No global branch cache is keyed solely by node ID.

A hit applies locally with a visible local status. The server revision remains unchanged. Pending inverse pairs cancel. Before a remote miss, inspection or explicit synchronization, remaining toggles replay serially against successive server revisions. The replay cost is in end-to-end time, with additional requests and bytes in extraRequests and extraBytes. No background reconciliation is hidden. Until a flush, disconnecting can discard a local path. Selection and camera are presentation state outside the inverse. The design assumes an immutable leased snapshot. A silent server replacement cannot be discovered offline.

| Small mixed trace at 100 ms | Hit rate | Hit p50 / p95 | All steps p50 / p95 | Replay requests | Peak logical bytes |
|---|---:|---:|---:|---:|---:|
| Immediate inverse | 8/64 | 30.6 / 77.3 | 132.5 / 247.8 | 8 | 410 |
| Bounded history | 16/64 | 28.6 / 43.7 | 130.4 / 362.2 | 16 | 4,168 |

The bounded strategy met the 50 ms hit goal in this small sample. Both strategies saved **zero net toggle requests** on this particular mixed path. The most expensive deferred replay took 228.8 ms. The one hit on the eight-step bounded 5k-link path still took 2,274 ms during a contended run. Drawing survives a successful lookup. These history runs overlapped validation jobs. Use the hit counts and work as stronger evidence than cross-run timing differences.

### Operations 144 and 145

Uniform 10M/100M, seed 42. A fresh server applied the first 144 original operations. Chromium received 37,594 groups, then issued two real clicks with a 50 ms setting at 20 Mbps. **State-only** measurements include browser application and coordinate computation. No frame or rendering claims apply.

| Toggle of node 2 | Added / removed | Native ms | Body bytes | Input to model ms |
|---|---:|---:|---:|---:|
| Remote collapse | 152 / 25,750 | 19.19 | 431,724 | 254.6 |
| Remote reopen | 25,750 / 152 | 74.59 | 602,334 | 353.3 |
| Record collapse | 152 / 25,750 | 21.73 | 431,739 | 276.0 |
| Local reopen | 25,750 / 152 | 0 | 0 | 16.0 |

One observation each. The 974,294-byte logical history entry restored both the original group count and traffic total of 12,305,119,681. The reopen was still pending at the end of that run. Another network action could pay for it later.

## Filtering and coverage

[Remote selections](data5a/filters.jsonl) · [Hybrid selections](data5a/hybrid.jsonl) · [Refinement code](web5/refine.mjs)

The commerce fixture contains 30 entities and 71 records, calls plus co-change ≥.5 within 30 days. It opens at co-change ≥.9 over seven days. The Experiment 4 catalog checks each declared scope before building seven weighted slices with full shadow witnesses. A remote filter replays the open cut on a prebuilt selection and returns its difference. It invalidates equal-valued survivors too, since membership can change. Coverage is evaluated against the materialisation. Lowering a threshold from .9 to .7 can be local even though it expands the current selection.

Hybrid mode uses the complete small fixture, including per-record membership bits for **whole supported conjunctions**. It derives current group membership once per cut with the production visibility function over all evidence. OR and AND summaries establish none or all. Mixed groups read member bits and sum selected weights. The browser sends the last pending selection before a later remote command. This is exact only with fixed structure, endpoint rules and a fixed witness universe. IDs for detailed inspection come from the server after reconciliation.

| From .9 and 7 days unless indicated | Remote p50 / p95 | Hybrid p50 / p95 | Mixed groups / records visited |
|---|---:|---:|---:|
| Increase to .95 | 54.1 / 57.3 | 22.3 / 30.8 | 8 / 66 |
| Relax to .7 | 56.4 / 67.9 | 25.3 / 27.3 | 8 / 66 |
| Extend to 14 days | 55.8 / 80.8 | 24.3 / 26.9 | 8 / 66 |
| Cross-team only | 54.8 / 66.2 | 23.7 / 28.4 | 5 / 42 |
| Calls only | 53.9 / 57.1 | 24.8 / 32.9 | 8 / 66 |

Ten transitions each, 20 ms setting. Filter time begins at the change handler. The first hybrid .95 step includes the membership build. Local computation p95 there was 1.6 ms. Subsequent measured selection p95s were at most .1 ms. The .7 case produced nine visible links. Cross-team removed three and retained five unchanged, while the remote transition resent the five. No request was necessary at the local display step. Both implementations downloaded the small oracle fixture for this test. Info occupied 2,767 bytes, 722 with offline gzip. The fixture is absent from large runs.

Lowering .7 to .3, extending 14 to 60 days and requesting ownership were rejected explicitly and left the selected state unchanged. They require additional evidence. A display threshold on group count only changes which groups are drawn. Traffic coloring changes appearance only. Neither recomputes eligibility. A rule-masked descendant still suppresses an expanded direct edge. Removing that record from the universe can instead expose the direct relationship. See the [hidden](tests/explore.rs) and [absent](tests/coverage.rs) controls. Deleting visible links alone cannot implement general restrictions.

Cold slice timings in the first small server log were 4–85 µs per masked endpoint construction. Weights and startup were measured only together in the server build. Sampled resident memory was about 1.6 MB for this tiny server. No transition peak was isolated. The large server already occupied over 5 GB, and two full weighted copies exceed this cgroup. Full-size dynamic selection, rebuild versus reuse on a large graph and a shared-witness index remain unmeasured.

## Rendering and spatial continuity

[Isolated controls](data5a/controls.jsonl) used fresh contexts on the bounded eight-step path, 20 ms, 100 Mbps. Separate runs capture host variation. In particular the repeated baseline median rose from 1,051 to 1,318 ms.

| Diagnostic | n | Anchor p50 | Update p50 | Draw p50 | Correct p50 / p95 |
|---|---:|---:|---:|---:|---:|
| Preset, instrumented | 8 | .3 | 33.3 | 551.6 | 1,318.4 / 1,571.8 |
| Same, fewer probes | 8 | .3 | 31.5 | 561.0 | 1,226.9 / 1,474.4 |
| Solid strokes on lifted links | 8 | .5 | 33.1 | 506.1 | 603.4 / 736.9 |
| Wide open | 6 | .1 | 182.2 | 98.5 | 450.2 / 880.1 |
| Wide close | 6 | <.1 | 11.9 | 2.1 | 54.9 / 62.4 |

The light pass disables long-task and continuous frame collection plus displacement comparison. Its zero counts for these fields mean unavailable. The 91.5 ms median difference is smaller than the variation between separate instrumented passes. No stable overhead estimate follows. The solid diagnostic retains every relationship and changes an important visual cue. Its much shorter post-render delay implicates stroke handling or subsequent canvas work. It still missed the goal. The experiment cannot attribute every delayed frame to rasterization. CPU scheduling, Cytoscape caches, bounds calculation and browser paint also affect this interval.

Preset navigation moved zero common anchors and left the camera fixed. Computing positions over all visible nodes was inexpensive. At the 0 ms setting, the alternate grid repositioned up to 1,031 common anchors and changed camera translation by up to 11.9 pixels, with 1,566 ms median to the frame proxy. Preset median was 1,053 ms. This coarse grid is a disruption control, not a proposal for a compound layout. No crossing or overlap optimizer was tested. The wide fixture alternates between a single root and 160 child containers with 1,200 clustered links. Its repeated fit changes the camera. All links remained in the open result. The opening and closing medians differ eightfold, making a single pooled number misleading.

### Startup, memory and bandwidth

The first target process reported 15.01 s to prepare the software fixture, indexes, weights, trace and server state. Process RSS was 5.25 GB at the first sample. During target runs the largest sampled whole-cgroup usage was 6.66 GB including the browser, page cache and other tasks. This is neither a private heap measurement nor a high-water mark. The 8 GiB limit allowed one target projection plus Chromium. It does not establish feasibility for 20 resident projections or 100 sessions.

Fresh software browser contexts reached initial graph readiness in 1.59–1.92 s from navigation start with the server already running and no added latency. Initial state alone was about 180 KB. The first bounded delta context at the 20 ms setting took 2.78 s to start, before applying throttling. Its visible snapshot was 148 KB. Setup includes JS and CSS loading, session bootstrap, tree generation and initial canvas work. Cold browser startup, index construction and warm clicks are different costs.

## Correctness and recovery

[Browser oracle](web5/runner.mjs) · [Failure injection](web5/extra.mjs) · [Validation data](data5a/checks.json)

Five modes ran the same 19 toggles, 12 filter choices and initial comparison, 160 small states including denied selections. The oracle computes eligibility from source attributes separately from the server masks, then calls production computeVisibility. Checks cover original node IDs, expansion flags, direct versus dashed pairs, counts, sums and correspondence with Cytoscape elements. A sampled inspection verifies canonical IDs 0, 1 and 7. Exact membership of every large edge was not enumerated. The retained Rust and TypeScript tests cover shadow witnesses, arbitrary exploration, conservation, duplicates and inverse changes. Browser tests do not exhaustively assert every selection or style pixel.

The client serializes submitted intents. It validates operation, session, projection, snapshot, base and result revisions before committing remote deltas. Sessions use a process-start microsecond epoch plus a counter to avoid ordinary restart collisions. A fresh page supersedes the previous session. The version rotation test changes snapshot identity and resets the view using the same evidence. It does not simulate ingestion. A stale base or command returns HTTP 409. A failed operation discards pending history and tries a full sync. If recovery is also interrupted the UI allows manual Sync. A lost intent before server receipt is not silently retried. A lost reply after commit is reconciled to authoritative state. Opening a new session requires reload if the previous one no longer exists.

Four discrete rapid clicks, two queued opens followed by filtering, neighbor changes, selection changes, rotation, committed response loss, stale response injection, interrupted request and recovery, and a 13th transition evicting the oldest of 12 were exercised. Delaying the first of two same-base requests made the later one succeed and the earlier one return 409. No incompatible delta was accepted in the retained checks. The browser's log, history, recorded frame and task arrays are capped. This does not bound the active graph, guarantee a bounded input backlog under arbitrary overload, or prove leak freedom.

## Additional controls and diagnosis

**Matched prefixes.** Comparing only the first eight software clicks at 20 ms, full replacement took 1,131.6 ms median versus 348.0 ms with deltas. Median bodies were 182,407 versus 718 bytes. The browser-side saving extends beyond transfer time. Both paths use the same positions and semantic groups but replacement rebuilds all Cytoscape elements. This experiment does not isolate a protocol-only effect from that update strategy.

**Connections.** The CDP close-connections command was unavailable. Values named cold in the navigation logs represent first probes, with closed=false. Even fresh browser contexts reported preconnected or reused sockets for ping. The [separate transport control](data5a/transport.json) therefore used 20 unshaped Node HTTP requests with pooling disabled and 20 with confirmed socket reuse. Median complete ping took .63 versus .33 ms. This is a local TCP control only. No cold WAN handshake or TLS estimate is warranted. Offline gzip of a separate eight-step bounded capture reduced median full responses from 150,333 to 46,287 bytes and deltas from 1,899 to 602 bytes. Session identifiers, operation numbers and map ordering affect exact byte counts. The first target and network runs preceded the session epoch addition, which adds about 15 ASCII bytes.

**When history pays.** In a separate same-branch 32-click control at 100 ms, 31 hits had p50 29.3 and p95 34.1 ms. One original request and one outstanding toggle replay were needed, avoiding 30 toggle requests. We then explicitly synchronized. That synchronization including replay took 247.3 ms. Post-GC JS heap over a further 200 toggles rose from 5.44 MB after 50 to 5.89 MB after 200. This short run still fills the capped event log. It cannot establish a memory plateau.

**Validation totals.** All 712 navigation operations and 340 selection or presentation operations in the completed timing logs finished without unexpected client errors. The 60 intentional coverage denials are included in those 340 and have no correct-frame percentile. [Reaggregation](summary5.py) checks 188 corresponding operations against Experiment 4's node target, visible node count and group cardinality, plus sampled exact traffic totals. These include the state-only pairs. The remaining small and wide operations exercise other fixtures. Failure injections are separate. During development the first gesture harness used one multi-click gesture and a context offline switch that did not reliably override CDP emulation. The retained checks use four individual mouse clicks and explicit network aborts. A process-switch race was corrected by waiting for listener binding and prior server exit. The interrupted control run was repeated in full.

## TypeScript versus WebAssembly

[TypeScript driver](web5/kernel.mts) · [Rust kernel](web5/local.rs) · [Raw batches](data5a/kernel.json) · [Quantiles](data5a/kernel-summary.csv)

Classify each visible link by minimum count and traffic ≥200, producing exactly the same u32 class vector. Synthetic input columns use deterministic modular sequences. Node counts describe nominal graph sizes only. No nodes are traversed. Five warmup batches precede 60 measured batches per size, alternating execution order. Table units are **µs per classification pass** from batch averages, p50 / p95. These are computation-only browser measurements.

| Nominal nodes / links | TypeScript | WASM with copies | WASM resident |
|---|---:|---:|---:|
| 100 / 500 | .9 / 5.9 | .6 / 1.2 | .5 / .8 |
| 1,000 / 5,000 | 8 / 10 | 6 / 7 | 4 / 6 |
| 5,000 / 25,000 | 35 / 50 | 25 / 35 | 20 / 30 |
| 10,000 / 100,000 | 162.5 / 225 | 125 / 225 | 87.5 / 137.5 |

The optional 15,832-byte module took 5.2 ms to fetch locally and 2.7 ms to instantiate once. The fixed workspace reserves 1.2 MB. Allocating JS buffers and views together took 0–.2 ms once per size at browser timer resolution. The copy path includes a typed input copy, one boundary call and copying results out. No per-call JSON, renderer handoff, scheduling or allocation. The resident column excludes both copies. WASM saved about two microseconds at 5k with copies. Neither implementation explains a multi-frame stall. Prefer TypeScript for this kernel. Workers, client wavelet fragments and WASM graph mutation were not evaluated.

## Decisions and limits

| Question | Recommendation from this experiment |
|---|---|
| Server exploration state? | Yes. Keep a versioned immutable index and authoritative sparse cut. |
| Browser replica? | Yes. Reconcile validated deltas, keep positions and selection, and support full resync. |
| Reversible history? | Optional for repeat navigation. Bound it by entries and bytes. Measure reconciliation separately and avoid a mandatory synchronous replay chain on the next miss. |
| Local filtering? | Restyle or threshold existing aggregates freely. Refine records only with certified coverage, fixed witness semantics and sufficient membership data. Otherwise request an exact server selection. |
| WASM? | No compelling case for simple visible classification. Reconsider for heavier proven CPU work. |
| Existing renderer sufficient? | For the small scene, usually. The adapted Cytoscape 3.33.2 canvas missed the navigation budget on every tested large overview. |
| Practical visible limit? | Six roots with eight links worked well. A 160-child, 1,200-link opening already missed. A 1,168-node, 5,120-link overview was consistently slow. There is no reliable universal cutoff from these three geometries. |
| Dominant latency? | Network on small remote changes at higher delays. Canvas and main-thread scheduling on large rendered cuts. Transfer and state copying matter for large reversible operations. |

The primary conclusion is limited to one simulated user, synthetic positions and connectivity, Chromium software rendering and these particular prefixes. The two full-scale software delta passes each exercised 16 of 300 steps. Short tails, one host and transient CPU contention constrain comparisons. State-only restoration cannot predict when 25,750 restored links would become usable. No multi-user or agent capacity, physical input-to-photon timing, stable frame rate under animation, real-network variance or mobile rendering was established. No production application changes or external deployment are involved.

**Next experiment.** Hold the Rust service, protocol and saved cuts constant. Replay small, wide, bounded and software changes on hardware-accelerated desktops. Cross actual pixel density, camera extent and compound depth with identical topology. Separate edge-path generation, compound bounds, canvas raster and compositor presentation. Compare a retained edge layer and localized invalidation with the current renderer while preserving lifted styling and exact counts. Measure the crossover at 100, 250, 500, 1,000 and 2,000 visible nodes with controlled link density. Require a clear, reversible indication of any level-of-detail reduction. This would test the highest-cost part of the measured path before investing further in transport or WASM.
