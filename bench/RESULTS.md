# Results: original, visible-only, incremental

Three renderers on the same inputs and the same traces, measured with the
harness in this directory ([README.md](README.md) defines every field).

| | What it is | Commit |
| --- | --- | --- |
| **A** | The original renderer: every canonical element resident in Cytoscape, hidden ones `display: none`, every attribute rewritten on every render | `8478b06` (main) |
| **B** | Visible-only: Cytoscape holds the visible graph; every attribute of every *visible* element is still re-applied on every render | "Render only the visible graph in Cytoscape" |
| **C** | Visible-only, incremental: the renderer keeps the previous visible graph and writes only the difference | "Reconcile Cytoscape incrementally from the previous visible graph" |

Headless Chromium 159 (Playwright 1.63), 1440 × 900 at device scale
factor 1, `--disable-gpu`, WebGL reporting SwiftShader: **rendering is
not hardware accelerated**. A 4-CPU Linux container; A was measured on
two cores while B and C were measured on the other two. Production
builds. Milliseconds are **p50 / p95 / max**, nearest rank, with the
sample count `n`; where `n` is below 20, p95 is the maximum. A has few
samples on the large fixtures because one step costs it two renders of
many seconds each ([BASELINE.md](BASELINE.md) §5).

"Correct frame" is **input to correct frame**: from the `mouseup` of a
real click on a tree chevron to the first animation frame after
Cytoscape has redrawn the final state and React has committed.
"Writes" are elements touched by Cytoscape mutator calls during the
interaction.

Raw data: `results/{A,B,C}-plain.json` (unmodified builds),
`results/{A,B,C}-inst.json` (instrumented builds, for the phases).

## 1. The 10k sample (vscode, 10,203 nodes / 23,528 edges)

From the collapsed overview. The trace opens containers one at a time —
38 nodes and 72 edges visible after the first click, 233 / 462 after the
eighth, 318 / 589 after the sixteenth — and closes them again.

Same eight steps for all three (A cannot afford more):

| | n | Correct frame | Resident elements | Cytoscape calls p50 | Writes p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 8 | 28,363 / 30,953 / 30,953 | 33,803 – 34,113 | 129,845 | 140,040 |
| B | 8 | 3,159 / 3,876 / 3,876 | 110 – 695 | 2,597 | 2,782 |
| C | 16 | 3,087 / 3,548 / 3,548 | 110 – 695 | 6 | 19 |

Whole trace, open and close, repeated (B once, C twice):

| | n | Correct frame | Cytoscape calls p50 / p95 / max | Writes p50 / p95 / max | Time in Cytoscape calls | Frame work |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| B | 32 | 3,329 / 4,040 / 4,875 | 3,261 / 4,108 / 4,279 | 3,492 / 4,406 / 4,595 | 36 / 87 / 284 | 146 / 696 / 718 |
| C | 64 | 3,113 / 3,554 / 3,903 | 6 / 17 / 17 | 29 / 431 / 432 | 0.7 / 2.9 / 8.7 | 93 / 153 / 168 |

Where the time goes, per toggle (instrumented builds):

| Phase | A (n = 8) | B (n = 32) | C (n = 32) |
| --- | ---: | ---: | ---: |
| Style pipeline | 3,071 / 3,426 / 3,426 | 2,748 / 2,853 / 2,927 | 2,739 / 2,821 / 2,852 |
| Visibility (`computeVisibility`) | 7.0 / 10.2 / 10.2 | 6.9 / 10.8 / 11.8 | 7.0 / 9.9 / 11.5 |
| Deriving the visible graph (includes visibility) | – | 9.3 / 14.1 / 14.7 | 9.2 / 13.5 / 14.0 |
| Renderer reconciliation | 127 / 150 / 150 | 2.2 / 3.6 / 4.0 | 0.5 / 0.7 / 1.1 |
| Cytoscape mutation | 2,431 / 3,430 / 3,430 | 32.8 / 57.2 / 90.0 | 0.6 / 3.2 / 5.5 |
| `renderGraph`, everything included | 2,556 / 3,571 / 3,571 | 43.5 / 75.4 / 107 | 10.5 / 15.3 / 20.6 |
| React render, both commits | 161 / 543 / 543 | 157 / 233 / 253 | 180 / 335 / 484 |
| … data table | 154 / 515 / 515 | 144 / 224 / 242 | 173 / 325 / 477 |
| … tree | 3.8 / 32 / 32 | 4.0 / 33 / 33 | 4.2 / 30 / 33 |
| Cytoscape's frame (style recalculation + draw) | 19,963 / 22,750 / 22,750 | 127 / 175 / 199 | 90 / 161 / 371 |
| **Input to correct frame** | 26,272 / 29,294 / 29,294 | 3,321 / 3,538 / 3,784 | 3,298 / 3,563 / 3,641 |

**The expected target — toggle to correct frame under 100 ms p95 on the
10k sample — is missed: 3,554 ms p95.** The renderer is no longer the
reason. Its whole share (`renderGraph`) is 10.5 ms p50, of which 7 ms is
`computeVisibility`; reconciliation and Cytoscape mutation together are
1.1 ms. **83% of the remaining time is the style pipeline**, which
re-evaluates every rule context for all 10,203 nodes and 23,528 edges on
every toggle, although nothing it depends on changed.

Residency alone (A → B) removed 25 of 28 seconds, almost all of it
Cytoscape's own frame: 20 s → 0.13 s. Incremental reconciliation (B → C)
then cut the writes from 3,492 to 29 and the renderer from 43.5 to
10.5 ms; end to end that is 6%, because both builds sit under the same
2.7 s pipeline.

## 2. Renderer time against hidden size

The same visible graph — 140 nodes, 460 edges, same positions, same
zoom — over a growing hidden graph. Each toggle collapses or re-expands
one group (6 nodes, about 40 edges).

| Canonical nodes / edges | | Resident | Writes p50 | Time in Cytoscape calls | Frame work | Correct frame | n |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 340 / 700 | A | 1,200 | 5,055 | 36 / 41 / 41 | 71 / 78 / 78 | 139 / 159 / 159 | 6 |
| | B | 600 | 2,807 | 12.8 / 17.9 / 19.4 | 52 / 66 / 68 | 112 / 133 / 136 | 20 |
| | C | 600 | 80 | 0.9 / 2.0 / 4.7 | 36 / 47 / 50 | 93 / 112 / 112 | 20 |
| 1,140 / 2,300 | A | 3,600 | 15,455 | 101 / 123 / 123 | 138 / 154 / 154 | 348 / 428 / 428 | 6 |
| | B | 600 | 2,807 | 10.7 / 12.9 / 13.3 | 46 / 59 / 66 | 158 / 168 / 237 | 20 |
| | C | 600 | 80 | 0.9 / 1.5 / 2.3 | 34 / 41 / 51 | 139 / 158 / 214 | 20 |
| 3,140 / 6,300 | A | 9,600 | 41,455 | 300 / 331 / 331 | 339 / 387 / 387 | 951 / 1,165 / 1,165 | 6 |
| | B | 600 | 2,807 | 10.0 / 12.1 / 12.5 | 46 / 51 / 57 | 350 / 385 / 414 | 20 |
| | C | 600 | 80 | 0.9 / 1.1 / 2.1 | 34 / 42 / 44 | 331 / 340 / 343 | 20 |
| 10,140 / 20,300 | A | 30,600 | 132,455 | 1,034 / 1,304 / 1,304 | 1,082 / 1,145 / 1,145 | 3,535 / 3,977 / 3,977 | 6 |
| | B | 600 | 2,807 | 10.0 / 11.6 / 15.3 | 46 / 61 / 62 | 1,274 / 1,311 / 1,313 | 20 |
| | C | 600 | 80 | 1.0 / 1.4 / 2.7 | 37 / 52 / 63 | 1,294 / 1,404 / 1,426 | 20 |
| 30,140 / 60,300 | B | 600 | 2,807 | 9.3 / 13.5 / 13.5 | 46 / 74 / 74 | 12,934 / 13,128 / 13,128 | 6 |
| | C | 600 | 80 | 1.2 / 2.0 / 2.0 | 39 / 62 / 62 | 13,238 / 13,535 / 13,535 | 6 |

For B and C the resident elements, the writes, the time in Cytoscape
and Cytoscape's frame are **flat** from 340 to 30,140 canonical nodes.
For A every one of them grows in proportion.

Renderer phases of C over the same series (instrumented, n = 20 each unless stated):

| Canonical nodes | Reconciliation | Cytoscape mutation | Deriving the visible graph | … of which `computeVisibility` | Style pipeline |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 340 | 0.6 / 1.0 / 1.0 | 0.9 / 1.5 / 2.1 | 0.6 / 0.9 / 4.6 | 0.3 / 0.5 / 4.4 | 23.8 / 30.8 / 39.3 |
| 3,140 | 0.5 / 0.7 / 1.0 | 0.9 / 1.7 / 1.9 | 2.9 / 3.6 / 3.9 | 2.0 / 2.7 / 2.7 | 247 / 259 / 274 |
| 10,140 | 0.6 / 0.9 / 1.0 | 0.9 / 1.1 / 2.0 | 8.1 / 9.0 / 12.5 | 6.0 / 6.7 / 7.3 | 1,094 / 1,233 / 1,246 |
| 30,140 (n = 2) | 1.2 / 1.5 / 1.5 | 1.2 / 2.8 / 2.8 | 45.5 / 46.5 / 46.5 | 32.6 / 35.3 / 35.3 | 13,526 / 13,817 / 13,817 |

Reconciliation and mutation do not move. Deriving the visible graph
still grows with the canonical graph, because it calls
`computeVisibility` and filters the node and edge lists; optimising
visibility was out of scope. The end-to-end time still grows too, and
that is the style pipeline — which is **not linear**: 1.1 s at 10k
nodes, 13.5 to 13.8 s at 30k (three renders of the instrumented build).

The original renderer was not run at 30k. The 100k fixture
(100,140 nodes / 200,300 edges) was opened once on C and then stopped:
the session took 251 s to open, of which the style pipeline was 199 s,
`computeVisibility` 0.12 s and all of `renderGraph` 0.2 s
([results/large-graphs.txt](results/large-graphs.txt)). Neither size is
a renderer limit; Cytoscape held 600 elements in both.

## 3. Renderer time against visible size

One canonical graph (11,005 nodes, 5,000 edges) in five collapse states.
Each toggle opens or closes one unit (10 leaves): the same change in
every state.

| Visible nodes / edges | | Resident | Writes p50 | Time in Cytoscape calls | Frame work | Correct frame | n |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 35 / 100 | A | 16,105 | 89,429 | 734 / 917 / 917 | 574 / 617 / 617 | 2,004 / 2,173 / 2,173 | 6 |
| | B | 135 | 666 | 3.3 / 4.2 / 6.0 | 12 / 19 / 26 | 513 / 553 / 601 | 20 |
| | C | 135 | 17 | 0.4 / 1.3 / 1.9 | 11 / 15 / 18 | 521 / 638 / 645 | 20 |
| 105 / 500 | A | 16,505 | 91,029 | 762 / 809 / 809 | 768 / 840 / 840 | 2,137 / 2,329 / 2,329 | 6 |
| | B | 605 | 2,755 | 7.8 / 9.6 / 10.4 | 42 / 58 / 58 | 533 / 614 / 618 | 20 |
| | C | 605 | 17 | 0.4 / 0.6 / 1.0 | 21 / 27 / 33 | 543 / 601 / 626 | 20 |
| 305 / 1,000 | A | 17,005 | 93,029 | 793 / 820 / 820 | 1,675 / 1,877 / 1,877 | 3,186 / 3,336 / 3,336 | 6 |
| | B | 1,305 | 6,154 | 16.2 / 22.3 / 26.8 | 103 / 132 / 143 | 631 / 786 / 800 | 20 |
| | C | 1,305 | 17 | 0.4 / 0.9 / 1.0 | 40 / 49 / 49 | 587 / 652 / 678 | 20 |
| 655 / 3,500 | A | 19,505 | 103,029 | 870 / 897 / 897 | 5,842 / 6,084 / 6,084 | 7,333 / 7,607 / 7,607 | 6 |
| | B | 4,155 | 18,603 | 47.8 / 57.0 / 68.5 | 328 / 418 / 472 | 875 / 1,038 / 1,046 | 20 |
| | C | 4,155 | 17 | 0.4 / 1.1 / 1.2 | 111 / 132 / 133 | 712 / 854 / 866 | 20 |
| 1,005 / 5,000 | A | 21,005 | 109,029 | 956 / 1,107 / 1,107 | 10,133 / 11,101 / 11,101 | 11,504 / 12,764 / 12,764 | 6 |
| | B | 6,005 | 27,052 | 67.7 / 103 / 104 | 467 / 509 / 534 | 1,050 / 1,258 / 1,293 | 20 |
| | C | 6,005 | 17 | 0.4 / 0.9 / 1.0 | 169 / 184 / 193 | 780 / 940 / 1,206 | 20 |

B's writes and Cytoscape time grow with the visible graph (it re-applies
everything visible). C's are flat: 17 elements written whether 135 or
6,005 are on the canvas.

What does grow in C with the visible graph (instrumented, n = 20 each):

| Visible nodes / edges | Reconciliation | Cytoscape mutation | Cytoscape's frame | … of which canvas draw |
| ---: | ---: | ---: | ---: | ---: |
| 35 / 100 | 0.2 / 0.4 / 0.4 | 0.4 / 0.8 / 1.1 | 10.9 / 14.6 / 17.3 | 5.6 / 8.4 / 9.0 |
| 305 / 1,000 | 0.6 / 0.8 / 0.9 | 0.3 / 0.8 / 1.1 | 39.4 / 52.4 / 59.0 | 34.4 / 43.4 / 44.2 |
| 1,005 / 5,000 | 2.3 / 2.8 / 2.9 | 0.4 / 0.7 / 1.2 | 170 / 204 / 211 | 164 / 197 / 205 |

- **Reconciliation** grows with the visible graph, as designed: the
  difference is found by scanning both visible graphs. 2.3 ms at 6,005
  elements.
- **Canvas drawing** grows with the visible graph and is the cost that
  remains inside Cytoscape: any change redraws the canvas, 164 ms for
  1,005 nodes and 5,000 dashed edges on this software canvas. (The
  research lab renderer measured about 550 ms for a similar cut; this
  build draws the same amount in about a third of that, in a different
  environment — the two are not comparable beyond the order of
  magnitude.)

**1,000 nodes and 5,000 edges visible under 100 ms: not met, as
expected.** Input to correct frame is 780 / 940 / 1,206 ms. Drawing alone
is 164 ms p50; the style pipeline is 380 ms and React 93 ms on top.

## 4. Mutation cost against the size of the change

The same graph with everything on show (1,005 nodes / 5,000 edges), and
one whole stage collapsed or re-expanded per toggle.

| Change (expand) | | n | Cytoscape calls | Writes | Time in Cytoscape calls | Frame work | Correct frame |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 30 units, 100 edges | A | 1 | 98,218 | 109,121 | 1,117 | 10,601 | 12,411 |
| | B | 1 | 26,098 | 27,101 | 90 | 491 | 1,302 |
| | C | 3 | 4 | 131 | 0.9 | 204 | 900 |
| 70 units, 400 edges | A | 1 | 98,818 | 109,421 | 1,294 | 9,888 | 11,903 |
| | B | 1 | 26,358 | 27,361 | 99 | 532 | 1,119 |
| | C | 3 | 4 | 471 | 2.2 | 244 | 893 |
| 200 units, 500 edges | A | 1 | 99,018 | 109,521 | 1,576 | 11,771 | 14,103 |
| | B | 1 | 26,328 | 27,331 | 138 | 462 | 1,081 |
| | C | 3 | 4 | 701 | 3.5 | 264 | 881 |
| 350 units, 2,500 edges | B | 1 | 28,178 | 29,181 | 307 | 530 | 1,351 |
| | C | 3 | 4 | 2,851 | 13.7 | 524 | 1,095 |
| 350 units, 1,500 edges | B | 1 | 53,206 | 55,212 | 361 | 1,154 | 2,643 |
| | C | 3 | 7 | 1,853 | 8.1 | 551 | 1,743 |

The toggles that re-expand a stage; medians where n = 3. Collapsing the
same stage is cheaper for C (0.6, 1.7, 2.0, 7.6 and 4.5 ms in Cytoscape).
A was run on the first three stages only, and A and B have a single
sample per row: their figures are indications, not statistics.

C's writes are the size of the change — 131 elements for a stage of 30
units and 100 edges, 2,851 for 350 units and 2,500 edges — in **four to
seven** Cytoscape calls regardless: one `add` for the nodes, one for the
edges, one `remove`, class and position changes on the stage box. B
writes 27,000 elements or more and A 109,000 whatever the change. The
frame that follows a large change is not free in any renderer: adding
2,851 elements costs 524 ms of Cytoscape frame work, most of it drawing
them.

## 5. Identical state, one element changed

Asserted exactly, in CI, by
[src/renderer.work.test.ts](../src/renderer.work.test.ts) (headless
Cytoscape, deterministic):

| Case | Cytoscape mutations in C |
| --- | --- |
| Render the same state twice | 0 |
| An equal state built from fresh objects | 0 |
| Grow a hidden subtree by 300 nodes and 300 edges | 0, and the element count is unchanged |
| Change one node's colour | 1 `data` write on that node |
| Change one node's size | 2 `style` writes on that node |
| Rename one node, move one node | 1 write each |
| Select one node, unselect another, move the hover | 4 writes on 3 elements |
| Collapse one group of 6 leaves | 12 removed, 6 lifted edges added, 1 class and 1 position on the box; nothing unrelated touched |
| The same collapse on a 3-group and a 40-group canvas | identical counts |

In the browser, with the real app
([results/features-C.json](results/features-C.json), 21-node example):
a click on a node writes 2 elements (A: 128, B: 157), a tree hover 1
(A: 131, B: 156), a chevron click 8 (A: 136, B: 142), a search keystroke
4 (A: 140, B: 140), dragging a leaf 2 (A: 393, B: 468).

## 6. Same canvas

After every step of the first cycle of every fixture, the visible
elements were compared between A and B and between A and C: ids,
endpoints, visible parent, compound or not, label, colours, sizes, dashed
state, selection, and the positions of every node that is not a
container. **0 of 152 compared steps differ**, for either renderer
(`node bench/report.mjs A-plain B-plain C-plain`).

Where a collapsed container is drawn is excluded from that comparison,
on purpose: A leaves it wherever Cytoscape last drew the compound, the
new renderer derives it from the canonical graph
([DEVELOPPER.md §5](../DEVELOPPER.md#5-render-pipeline)). The size of a
collapsed box (120 × 48 plus 20 px of padding) is checked separately by
[features.mjs](features.mjs) and is the same in all three.

One known pixel-level difference: Cytoscape draws childless nodes above
everything, so an unrelated edge that passes over a collapsed box is now
behind the box instead of across it.

Before and after, the 10k sample with the first eight containers of the
trace open (233 nodes, 462 edges visible):
[original](results/shots/vscode-10k-A-plain.png),
[incremental](results/shots/vscode-10k-C-plain.png).

The feature checklist with real input ([features.mjs](features.mjs)):
A 14 / 17, B 17 / 17, C 17 / 17. The three lines A does not pass are the
behaviours listed in [BASELINE.md](BASELINE.md) §3.

## 7. Targets

| Target | Status | Result |
| --- | --- | --- |
| No hidden elements resident in Cytoscape | Required | **Met.** 13 to 695 elements resident on the 10k sample (A: 33,734 to 34,113). Checked element by element against `computeVisibility` after every step of the differential test |
| No mutations for an identical state | Required | **Met.** 0, asserted in CI |
| Renderer time flat as the hidden graph grows | Required | **Met** for reconciliation and Cytoscape mutation: 0.6 and 0.9 ms p50 at 340 and at 10,140 nodes; 80 writes at 340 and at 30,140. Deriving the visible graph is not flat (0.6 → 8.1 ms): it contains `computeVisibility`, out of scope |
| 10k sample: toggle to correct frame under 100 ms p95 | Expected | **Missed: 3,554 ms p95** (n = 64). The renderer accounts for 10.5 ms p50 of it. See section 8 |
| Reconciliation alone under 16 ms p95 | Stretch | **Met.** 0.7 ms p95 on the 10k sample, 2.8 ms at 1,005 / 5,000 visible. Cytoscape mutation on the 10k sample: 3.2 ms p95. All of `renderGraph`, visibility included: 15.3 ms p95 |
| 1,000 nodes and 5,000 edges visible under 100 ms | Not expected | **Not met**: 780 / 940 / 1,206 ms. Canvas drawing alone is 164 ms p50 |
| 100k and full graphs interactive | Not expected | **Not met, and not for the predicted reason.** From a collapsed state the style pipeline dominates, not visibility: at 30,140 nodes a toggle takes 13 s (pipeline 13.5 s, `computeVisibility` 30 ms); at 100,140 nodes the first render takes 251 s (pipeline 199 s, `computeVisibility` 0.12 s, `renderGraph` 0.2 s). No full graph was run |

## 8. What dominates now

On the 10k sample, per toggle, C:

| | p50 ms | Share |
| --- | ---: | ---: |
| Style pipeline | 2,739 | 83% |
| React render (two commits), of which the data table 173 | 180 | 5.5% |
| Cytoscape's frame, of which canvas draw 71 | 90 | 2.7% |
| Deriving the visible graph, of which `computeVisibility` 7.0 | 9.2 | 0.3% |
| Reconciliation + Cytoscape mutation | 1.1 | 0.03% |
| Not attributed (React commit, browser, waiting for the frame) | about 280 | 8.5% |

1. **Style pipeline.** It runs inside the same React effect as
   `renderGraph`, whose dependencies include `appState`, so it re-runs on
   every toggle, selection and hover. Its own inputs (graph, rules,
   overrides, data, schema, projection) do not change on any of those.
   It is also super-linear in the graph: 24 ms at 340 nodes, 247 ms at
   3,140, 1,094 ms at 10,140, 13.5 s at 30,140 and 199 s at 100,140
   (synthetic, 3 hierarchy columns); 2,739 ms on the vscode sample
   (10,203 nodes, 13 columns). Its cause was not investigated.
2. **The data table.** Every row and cell is rendered, not virtualised
   and not memoised, twice per interaction: 173 ms of React render on
   the 10k sample.
3. **Canvas drawing.** Proportional to what is visible; 71 ms for a few
   hundred elements, 164 ms for 1,005 / 5,000, on a software canvas.
4. **Visibility.** 7 ms at 10k from a collapsed state; it is O(nodes +
   edges) per render and quadratic when much is expanded. Small today,
   next in line after the three above.

### Measured, not included: skipping the style pipeline when its inputs did not change

To size the first item, the pipeline effect was split in a throw-away
build (`D`): the pipeline runs when one of its own inputs changes, and a
change of `appState` alone re-renders with the styles already computed.
That also removes the second React commit. **It was not part of that
branch** — the brief was to report and stop if the expected target was
missed. It has since been built properly, with tests, and measured
again: section 11. The throw-away patch is no longer in the repository
(it does not apply to the current `App.tsx`); `results/D-*.json` are its
raw data.

| 10k sample | n | Correct frame | Frame work | Writes p50 |
| --- | ---: | ---: | ---: | ---: |
| C | 64 | 3,113 / 3,554 / 3,903 | 93 / 153 / 168 | 29 |
| D = C + pipeline skipped | 64 | 286 / 398 / 435 | 98 / 148 / 212 | 29 |

With the pipeline out of the way the toggle is 286 ms p50: React render
86 ms (the table 83), Cytoscape's frame 109 ms (draw 76), `renderGraph`
10 ms, the rest browser and frame alignment (instrumented D, n = 32).
At 10,140 synthetic nodes D gives 175 / 203 / 212 ms, and 411 / 426 / 449
at 1,005 / 5,000 visible. So even then the 100 ms target is not reached
in this environment; the table and the canvas draw are what is left.
Raw data: `results/D-plain.json`, `results/D-inst.json`.

## 9. Optimisations that did and did not help

Measured with [micro.mjs](micro.mjs) (headless Cytoscape, 1,000 nodes
and 5,000 edges, median of 7) and in the browser.

**Kept**

| Choice | Evidence |
| --- | --- |
| Write only what changed | The point of milestone 4. Headless: re-applying unchanged attributes to 6,000 elements costs 88 ms, not writing them 2 ms. Browser, 1,005 / 5,000 visible: 27,052 writes and 68 ms in Cytoscape per toggle (B) against 17 writes and 0.4 ms (C). Cytoscape's frame drops from 445 to 170 ms: drawing is the same (158 and 164 ms), the rest of the frame — recalculating what was written — falls from 287 to 6 ms |
| One `cy.add([...])` per group for new elements | Browser, expanding 350 units and 2,500 edges: 13.7 ms in Cytoscape calls against 28.7 ms with one `add` per element (`results/Cpa-plain.json`, n = 2). Headless shows no difference once style resolution is included (306 against 273 ms): the saving is in notifying the canvas, which a headless instance does not have |
| Removed nodes go as one collection and take their edges with them | Headless, 350 nodes and the 2,500 edges touching them: 58 ms, against 301 ms removing each element and 276 ms removing one collection that lists the edges too |
| `cy.batch()` around one delta | Small. Browser, same large expand: 13.7 ms against 17.2 ms without it (`results/Cnb-plain.json`, n = 2); no difference on the 10k sample (3,113 against 3,123 ms p50) or in Cytoscape's frame. Headless it is slightly slower. Kept because it is the documented way to group mutations and costs nothing measurable |

**Tried and not adopted**

| Idea | Why not |
| --- | --- |
| Data-driven stylesheet rules for size, edge colour and edge width (`width: data(w)`, `line-color: data(lineColor)`) instead of inline style overrides | Not cheaper. Headless, recolouring 1,000 edges: 20.2 ms through `data()` and a mapper against 13.5 ms through `style()`, once Cytoscape's deferred style recalculation is charged to the case (a first version of the micro-benchmark did not charge it and showed a 25× win that was not real). Adding 6,000 styled elements: 327 ms against 306 ms. Node fill and labels were already data-driven and stay so |
| Inline style in the element definition, to add a styled element in one call | Cytoscape logs a console warning for every element created that way. Overrides are applied right after the add instead |
| Tearing the canvas down and re-adding the visible graph on every render (the literal "rebuild") as the non-incremental version | Removing an element the user is dragging breaks the drag. B instead re-applies every attribute of every visible element without removing anything, which is also the cleaner comparison with A: same strategy, different residency |

**Did not help the number that matters**

Incremental reconciliation is 6% end to end on the 10k sample (3,329 →
3,113 ms p50) because both builds wait for the same 2.7 s style
pipeline. Its effect shows where the pipeline is small or removed: at
1,005 / 5,000 visible, 1,050 → 780 ms.

## 10. Not measured

Sections 1 to 9 describe A, B and C as they were measured. Section 11
was added later and supersedes two lines below: selection and hover no
longer take the pipeline path.

- Hardware-accelerated rendering, other browsers, a physical display.
- The fully expanded state of a large graph (a known failure; large
  imports now open collapsed).
- A at 30,000 nodes and above; any renderer at 100,000 nodes to
  completion.
- Run-to-run variation beyond what is stated: the 10k sample was run
  twice per build for C (64 samples) and an earlier complete run of C on
  an idle machine gave 3,046 / 3,323 / 3,498 ms; other fixtures ran once.
- Selection, hover and search timings on large graphs. They take the
  same path as a toggle: the pipeline, then `renderGraph` with a handful
  of writes.
- Memory.

## 11. The style pass skipped when its inputs did not change (E)

**E** is C plus one change: `App.tsx` calls the style pipeline through a
memo (`createStylePipelineMemo` in `src/pipeline.ts`), which returns its
previous result when the graph, the rules, the overrides, the data, the
schema and the projection are the objects it last saw. Expand, collapse,
selection and hover change none of them. React state fed by the pass
(`ruleStats`, the pipeline version) is set only after a fresh pass, which
removes the second commit. The renderer is untouched. Design and
contract: DEVELOPPER.md §5 ▸ "When the style pass runs".

E was measured on a **different machine** from sections 1 to 9: a 2-CPU
Linux container, same Chromium 159 / Playwright 1.63, same flags,
software rendering. C was therefore measured again there (`C-ref`), on
the 10k sample only; it is slower than in section 1 (3,670 against
3,113 ms p50), so compare E with C-ref, not with the C rows above.

### The 10k sample

Whole trace, open and close (C-ref once, E twice):

| | n | Correct frame | Writes p50 / p95 / max | Frame work |
| --- | ---: | ---: | ---: | ---: |
| C-ref | 32 | 3,670 / 4,685 / 4,802 | 29 / 431 / 432 | 103 / 210 / 231 |
| E | 64 | 359 / 555 / 636 | 29 / 431 / 432 | 128 / 202 / 227 |

One toggle is ten times shorter. The canvas after each of the 32 steps is
identical in both builds (`report.mjs C-ref E-plain`: 0 steps differ),
and the feature checklist passes 17 / 17 on E (`results/features-E.json`).

**The 100 ms target is still missed: 555 ms p95.** What is left is what
section 8 lists after the pipeline: the data table's React render,
canvas drawing, and `computeVisibility`. E was not run instrumented, so
there is no phase split for it; the prototype's split in section 8 is
the nearest thing.

### Against hidden size and visible size

Same fixtures as sections 2 and 3, n = 20 each. The C column is copied
from those sections — other machine, so read it for the shape, not the
ratio.

| Canonical nodes / edges | Visible nodes / edges | C correct frame (sections 2, 3) | E correct frame |
| ---: | ---: | ---: | ---: |
| 340 / 700 | 140 / 460 | 93 / 112 / 112 | 58 / 84 / 86 |
| 1,140 / 2,300 | 140 / 460 | 139 / 158 / 214 | 63 / 83 / 98 |
| 3,140 / 6,300 | 140 / 460 | 331 / 340 / 343 | 76 / 102 / 106 |
| 10,140 / 20,300 | 140 / 460 | 1,294 / 1,404 / 1,426 | 138 / 170 / 171 |
| 30,140 / 60,300 | 140 / 460 | 13,238 / 13,535 / 13,535 (n = 6) | 341 / 405 / 555 |
| 11,005 / 5,000 | 35 / 100 | 521 / 638 / 645 | 117 / 141 / 147 |
| 11,005 / 5,000 | 105 / 500 | 543 / 601 / 626 | 141 / 180 / 185 |
| 11,005 / 5,000 | 305 / 1,000 | 587 / 652 / 678 | 154 / 182 / 186 |
| 11,005 / 5,000 | 655 / 3,500 | 712 / 854 / 866 | 274 / 304 / 314 |
| 11,005 / 5,000 | 1,005 / 5,000 | 780 / 940 / 1,206 | 410 / 483 / 494 |

- With the same 140 / 460 on screen, a toggle is at most 102 ms p95 up
  to 3,140 canonical nodes, and 341 ms p50 at 30,140, where it was 13 s.
- It is **still not flat** in the hidden graph (58 → 341 ms). The
  renderer's writes are (80 at every size); what grows was not split by
  phase here. Section 2 measured `computeVisibility` at 33 ms at 30,140
  nodes, and the data table renders every row.
- 1,005 nodes and 5,000 edges visible: 410 ms. The target of 100 ms is
  not met; section 3 puts canvas drawing alone at 164 ms on a software
  canvas.

### What E does not change

- **The first render of an import or a loaded session** runs the pass
  once, in full: about 2.7 s on the 10k sample, 13.5 s at 30,140 nodes,
  199 s at 100,140 (section 8). Opening collapsed does not help there:
  the pass styles every canonical node and edge, visible or not.
- **Every edit** of the graph, the data, a rule or an override runs it
  again. That includes dropping a dragged node, because positions are
  part of the graph object although no rule reads them.
- The pass is as super-linear as before. Why was not investigated.

Not measured for E: selection, hover and search on large graphs (they
now take the same path as a toggle, without the pass, but were not
timed); hardware-accelerated rendering; C-ref on the synthetic families.

Raw data: `results/E-plain.json`, `results/C-ref.json`,
`results/features-E.json`.

## 12. The data table memoised (F)

**F** is E plus one change: `TableView` and each of its rows are `memo`
components, and `App` passes the table the same props across renders
that do not concern it. A toggle or a hover no longer renders the table
at all; a selection renders the rows whose highlight changed. Rows are
not windowed: every row is still in the DOM. Design and contract:
DEVELOPPER.md §3 ▸ "What the data table renders".

Same machine and settings as E (section 11), so E and F compare
directly.

### The 10k sample (9,065 table rows)

Whole trace, open and close, twice:

| | n | Correct frame | Writes p50 | Frame work |
| --- | ---: | ---: | ---: | ---: |
| E | 64 | 359 / 555 / 636 | 29 | 128 / 202 / 227 |
| F | 64 | 238 / 372 / 530 | 29 | 142 / 244 / 301 |

Where the time goes, per toggle (instrumented builds, n = 32 each; the
instrumented build is slower than the plain one, most visibly for E):

| Phase | E | F |
| --- | ---: | ---: |
| React render | 105 / 216 / 287 | 3.6 / 7.2 / 8.0 |
| … data table | 97 / 204 / 282 | 0.0 / 0.0 / 0.0 |
| … tree | 3.3 / 41 / 42 | 2.7 / 4.6 / 6.9 |
| `renderGraph`, everything included | 13.6 / 54 / 59 | 12.5 / 33 / 70 |
| … of which `computeVisibility` | 9.0 / 15 / 17 | 8.4 / 13 / 15 |
| Frame work (Cytoscape's frame and the browser's) | 144 / 257 / 269 | 115 / 229 / 246 |
| **Input to correct frame** | 502 / 830 / 839 | 219 / 340 / 367 |

The table's Profiler sits outside its memo
([vite.bench.config.mjs](vite.bench.config.mjs) was extended for a
component exported by name), so the zeros are measured: App rendered,
the table was asked, and it did nothing.

The canvas is identical to E's after every step of every fixture
(232 steps), and the feature checklist passes 17 / 17
(`results/features-F.json`).

**The 100 ms target is still missed on the 10k sample: 372 ms p95.**
What is left is no longer React: frame work is 115 of the 219 ms, on a
software canvas, and about 90 ms is not attributed (browser, waiting for
the frame). Nothing in `src/` above the renderer is on the list any
more.

### Against hidden size and visible size

n = 20 each.

| Canonical nodes / edges | Visible nodes / edges | E correct frame | F correct frame |
| ---: | ---: | ---: | ---: |
| 340 / 700 | 140 / 460 | 58 / 84 / 86 | 62 / 97 / 110 |
| 1,140 / 2,300 | 140 / 460 | 63 / 83 / 98 | 74 / 87 / 91 |
| 3,140 / 6,300 | 140 / 460 | 76 / 102 / 106 | 73 / 102 / 117 |
| 10,140 / 20,300 | 140 / 460 | 138 / 170 / 171 | 105 / 145 / 153 |
| 30,140 / 60,300 | 140 / 460 | 341 / 405 / 555 | 203 / 283 / 292 |
| 11,005 / 5,000 | 35 / 100 | 117 / 141 / 147 | 55 / 76 / 103 |
| 11,005 / 5,000 | 105 / 500 | 141 / 180 / 185 | 107 / 124 / 128 |
| 11,005 / 5,000 | 305 / 1,000 | 154 / 182 / 186 | 148 / 165 / 189 |
| 11,005 / 5,000 | 655 / 3,500 | 274 / 304 / 314 | 288 / 346 / 366 |
| 11,005 / 5,000 | 1,005 / 5,000 | 410 / 483 / 494 | 379 / 462 / 470 |

- The gain grows with the number of table rows: nothing at 340 nodes
  (the differences in the first three rows are run-to-run variation),
  341 → 203 ms at 30,140.
- With little on the canvas the 100 ms target is met for the first time
  on an 11,005-node graph: 76 ms p95 at 35 / 100 visible.
- With much on the canvas nothing changes: 1,005 / 5,000 visible is
  still about 380 ms, and that is canvas drawing.
- A toggle is still not flat in the hidden graph (62 → 203 ms).
  `computeVisibility` and deriving the visible graph are what is known
  to grow (section 2: 46 ms at 30,140 nodes); the rest was not split.

Not measured for F: selection and cell editing on large tables (covered
by work counters in `src/TableView.test.tsx`, not timed); mounting the
table on import; memory; hardware-accelerated rendering.

Raw data: `results/F-plain.json`, `results/F-inst.json`,
`results/E-inst.json`, `results/features-F.json`.
## 13. Packed layout of large graphs (G)

Not a performance change. It is recorded here because it changes what
the harness draws and because of what the harness had missed.

**What was missed.** Every large fixture is loaded as a saved session
whose positions were packed by `lib/fixtures.mjs`. A 10,000-row CSV
imported through the dialog, which is what a user does, had never been
looked at in a browser. It showed an empty canvas: the projection puts
leaves on a staircase, so the three boxes of the overview were between
y = 141,704 and y = 639,933, and nothing framed them. Layout ▸ Grid
moved them into 1,038 × 549 px and left the zoom at 0.0003.

**G** is F plus this change: a graph over the overview
budget is laid out by the app on every render, as a nested grid of what
is visible; an import is framed; Layout frames its result itself.
DEVELOPPER.md §5 ▸ "Where nodes are placed".

Checklist (`features.mjs`), 23 checks, six of them new:

| | main (E) | G |
| --- | --- | --- |
| The 17 existing checks | 17 pass | 17 pass |
| Example import is on screen without being framed by hand | fail: elements down to y = 1,828 on an 804 px canvas | pass: zoom 0.70 |
| Layout ▸ Grid frames its result | fail: 178 × 180 px in a 430 × 404 px frame | pass |
| 10k import: overview on screen, legible | fail: elements at y = 141,704 to 639,933 | pass: zoom 1.00, boxes 163 px wide |
| 10k import: no drag, Layout disabled | fail | pass |
| 10k import: opening a box shows a grid and holds the box | fail | pass: 28 children in 1,163 × 635 px, label order |
| 10k import: closing restores the overview | pass | pass |

Timing, 10k sample, whole trace twice, both builds one after the other
on the 2-CPU container:

| | n | Correct frame | Cytoscape writes p50 |
| --- | ---: | ---: | ---: |
| F | 64 | 182 / 290 / 340 | 29 |
| G | 64 | 150 / 262 / 306 | 178 |

A toggle now moves the boxes after the toggled one, hence the extra
position writes. They cost nothing measurable. Do not read the 30 ms as
a gain: the container was faster during this run than during section
12's (F: 182 ms here, 238 ms there), and two runs of one build differ by
that much.

Not measured: the synthetic families on G; a toggle with hundreds of
boxes visible, where the reflow moves most of them.

Raw data: `results/G-plain.json`, `results/features-G.json`.
