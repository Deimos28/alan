# Baseline: the original renderer in a real browser

Milestone 1 of the visible-only rendering work. Everything here describes
`main` at commit `8478b06`, before any change, measured with the harness
in this directory ([README.md](README.md) explains the fields).

Earlier measurements (headless Cytoscape in Node, `REPORT-5B.md` on the
`research/real-dataset` branch) found that one `renderGraph` call takes
5.2 s on a 10k-node graph. They did not include a browser, the style
pipeline, or the React panels. This does.

## 1. One toggle, from input to Cytoscape mutation

A click on a tree chevron (`NodeTree.tsx`) toggles one container.

1. **Input.** `onClick` → `onToggle(id)` → `App.onToggleCollapse` →
   `setAppState(prev => ({ ...prev, collapsed: next }))`.
2. **React render #1** of `App` (one component, 1,670 lines) and all its
   children. Work that scans the canonical graph on every render:
   - `selectedNodeIds`: `graph.nodes.filter` — O(N).
   - `canGroupSelectedNodes`: O(N) plus `graph.nodes.find` per ancestor of
     each selected node.
   - `isAncestorOf` ×2 (builds a node map each time) when two elements are
     selected.
   - `NodeTree`: `buildTree(nodes)` — O(N) — then one `TreeRow` per
     *expanded* node.
   - `TableView`: one `<tr>` per data row and one `<td>` per cell, **all
     rows**, not virtualised and not memoised.
   - The memoised values keyed on `graph` or `appState.selected`
     (`selectedRowIds`, `rollupData`, traces, …) are not recomputed by a
     toggle.
3. **Passive effect** `[graph, appState, ruleSets, manualOverrides,
   augmentedData, effectiveSchema, effectiveProjection]` — the render
   pipeline. `appState` is a dependency, so it runs for every toggle,
   every selection change and **every hover**.
   1. `runStylePipeline` (pipeline.ts): `runtimeRenderState.clear()`;
      `computeRollup` (post-order walk of all nodes); a node map; then for
      **every node** `buildNodeContext` + three `evaluateRuleSet` + one
      `runtimeRenderState.set`; then for **every edge** two
      `buildEdgeContext` + three `evaluateEdgeRuleSet` + one set. None of
      its inputs depends on `appState`: a toggle recomputes the same
      styles.
   2. `renderGraph` (renderer.ts), in order:

      | Step | Loop over | Cytoscape calls per element |
      | --- | --- | --- |
      | node map, depth sort | all nodes (sort: N log N) | none |
      | current ids | all Cytoscape nodes | `id()` read |
      | target id sets | all nodes, all edges | none |
      | remove stale nodes / edges | all Cytoscape nodes, all Cytoscape edges | `id()` read; `remove()` if stale |
      | add or update nodes | **all nodes** | `getElementById`, `data("parent")` read, then **writes**: `data("label")`, `data("color")`, and for non-parents `position()`, `style("width", "")`, `style("height", "")` |
      | add or update edges | **all edges** | `getElementById` ×2, then **writes**: `style("line-color")`, `style("width")` |
      | selection | all Cytoscape elements | `selected()` read; `select()` / `unselect()` on mismatch |
      | hover | all Cytoscape nodes | one `removeClass("tree-hovered")` over the whole collection |
      | `computeVisibility` | see below | none |
      | hide nodes | **all nodes** | `getElementById`, **write** `style("display")` |
      | hide edges | **all edges** | `getElementById`, **write** `style("display")` |
      | lifted edges | lifted edges | `getElementById`, `remove()` + `add()` if new or re-routed, then **writes**: `style("line-color")`, `style("width")`, `removeClass`, `removeData` (stripe edge likewise) |
      | drop stale lifted edges | all Cytoscape edges | `id()` read; `remove()` if stale |

      So one render writes about **6 times per leaf node, 3 per container
      and 3 per canonical edge**, whether or not anything about that
      element changed, plus 4 per lifted edge. On the 10,140-node /
      20,300-edge synthetic graph that is 122,000 mutator calls touching
      132,000 elements for a toggle that changes 6 nodes and 40 edges on
      screen.

      `computeVisibility` (visibility.ts) loops: `computeHiddenIds` — a
      fixed point over all nodes, once per level of depth; a set union; a
      node map; `computeVisualLeaves` — all nodes twice; the lift filter
      and `computeLiftedEdges` — all edges, each walking up to its visible
      proxy; children index — all nodes; Step 5 — all edges, and for each
      edge that touches an *expanded* container, `hasShadow` scans **all
      edges** again (the quadratic term; near zero from a collapsed state,
      dominant when everything is expanded); Step 6 — lifted edges;
      Step 7 — all edges.
   3. `setRuleStats(nextStats)` and `setPipelineVersion(v + 1)`.
4. **React render #2** of `App` and all its children, caused by those two
   `setState` calls. `computedColours` is rebuilt (all nodes), so the tree
   re-renders; the table re-renders again. The pipeline effect does not run
   again (its dependencies did not change), but the highlight effect
   `[hoveredRuleId, ruleStats]` does: `applyRuleHighlight(cy, ∅)` runs a
   class selector over all Cytoscape elements.
5. **Cytoscape's next animation frame**: style recalculation for every
   element whose style or position was written (all of them), then the
   canvas draw.

### Does one interaction trigger more than one render?

`renderGraph` and the style pipeline run **once per state change**, but a
gesture is usually several state changes, and every one of them pays the
full price. Measured with the instrumented build
([results/features-A.json](results/features-A.json)):

| Gesture | `renderGraph` | Style pipeline | React commits of `App` |
| --- | ---: | ---: | ---: |
| Move the mouse onto a tree row (hover) | 1 | 1 | 2 |
| Click a tree chevron | 1 | 1 | 2 |
| Click a node on the canvas | 1 | 1 | 2 |
| Double-click a container on the canvas | 2 to 3 | 2 to 3 | 3 to 4 |
| One keystroke in the search box | 1 | 1 | 2 |
| Drag a node (press, move, release) | 3 | 3 | 7 |

Reaching a chevron with the mouse is a hover first, so "open one folder"
is two full renders in practice, and moving the mouse across the tree is
one full render per row crossed. On the 10k sample each of those is
several seconds (section 4).

## 2. What assumed hidden elements exist in Cytoscape

Outside `renderGraph` itself:

| Where | Assumption |
| --- | --- |
| `App.handleApplyLayout` | The layout target `cy.elements()` (or `cy.$(":selected")`) contains hidden elements, so a layout also rearranges nodes nobody can see. On `layoutstop` it loops over **canonical** nodes and reads each one's position from Cytoscape, hidden ones included |
| `useSelection` (box select) | On Shift release, `cy.$(":selected")` is taken as the whole selection. Selected elements that are hidden are in it only because they are still in Cytoscape |
| `useDragDrop.handleDragFree` | `cy.getElementById(id).position()` for every selected node, hidden ones included; Cytoscape itself drags hidden selected nodes and the hidden children of a dragged container |
| `useDragDrop.handleDrag` | The drop-target search measures `boundingBox()` of every Cytoscape node, hidden ones included |
| `applyRuleHighlight` | Adds the highlight class to every matching element, visible or not |
| Position of a collapsed container | Not stored anywhere but Cytoscape: a collapsed compound stays wherever Cytoscape last placed it from its children. After a reload it is drawn at its own canonical position instead |
| `renderer.test.ts` | 13 assertions of the form `style("display") === "none"` on elements expected to stay resident |

Nothing in `loadSave.ts`, the inspectors, the tree, the table, the search
or the store reads Cytoscape for hidden elements; they all work from the
canonical graph and `appState`.

## 3. The features the app has

From the code, checked against USER_MANUAL.md. The "check" column is the
line of [features.mjs](features.mjs) that exercises the feature with real
input in Chromium; the unit and integration suites under `src/` cover the
same list without a browser.

| Area | Feature | Real-browser check |
| --- | --- | --- |
| Import | CSV through the column-picker dialog; `.buda.zip` session | import; load |
| Selection | Click, Shift-click, click empty canvas, Shift-drag box, tree row click; echoed in tree, inspector, table and status bar | select ×2; box select |
| Hover | Tree row ↔ canvas node highlight | hover |
| Collapse | Tree chevron; double-click on the canvas. Lifted edges are dashed; heterogeneous ones get a stripe and a badge | collapse ×2; expand |
| Search | Name and expression modes; matches replace the selection, hidden matches included; "Use as rule" | search |
| Rules | Colour / size / visibility rules for nodes and edges, last match wins; manual overrides; rule-hover highlight; trace in the inspector | rules |
| Drag | Move a node, a selection, a container; drop on a node to reparent | drag ×3 |
| Auto-layout | Six Cytoscape layouts over the selection or everything; positions written back; undoable | layout |
| Views | Several named projections with their own layout, rules, collapse state and viewport | App tests only |
| Inspectors | Node (data, aggregates, overrides, trace) and edge | select (shown); unit tests |
| Data table | Rows, cell edit, add/delete row and column, selection echo | unit tests only |
| Save / load | `.buda.zip` round trip, v1–v3 migration | save; load |
| Editing (frozen) | Add node/child, connect, rename, delete, cut/copy/paste, group, reparent, undo/redo | editing smoke |

Not found in the code although the manual lists it: **Space** to toggle
the selected node (no handler in `useKeyboard.ts`), and an inspector for
lifted edges (selecting a lifted edge selects `lifted:<id>`, which no
inspector resolves). Neither is touched by this work.

Result of the checklist on the original build: **14 of 17 pass**
([results/features-A.json](results/features-A.json)). The three that do
not are behaviours of the original renderer that visible-only rendering
changes on purpose:

- *Drag a collapsed container, then expand it* — its children are not
  where the box was dropped. The drop is applied as an absolute canvas
  position against the container's own canonical position, which is not
  maintained.
- *Auto-layout with a container collapsed* — the hidden children are laid
  out individually, as if they were visible.
- *Save with a container collapsed, reload* — the collapsed box is drawn
  somewhere else (its position existed only in Cytoscape).

## 4. Measurements

Headless Chromium 159 (Playwright 1.63), 1440 × 900 at device scale
factor 1, `--disable-gpu`, WebGL reporting SwiftShader: **rendering is
not hardware accelerated**. Linux container with 4 CPUs; the runs were
pinned to two of them. Production builds of commit `8478b06`. All times
in milliseconds, **p50 / p95 / max**, nearest rank; with fewer than 20
samples p95 is the maximum. Raw data:
[results/A-plain.json](results/A-plain.json) (unmodified build) and
[results/A-inst.json](results/A-inst.json) (instrumented build).

"Correct frame" is input to correct frame as defined in the README: from
the `mouseup` of the click to the first animation frame after Cytoscape
has redrawn the final state and React has committed.

### The 10k sample, from the collapsed overview

10,203 nodes, 23,528 edges; the chain is open and its three children are
collapsed. Eight chevron clicks open eight containers, from 38 nodes /
72 edges visible to 233 / 462. Cytoscape holds 33,734 to 34,113 elements
throughout.

| | n | Correct frame | Cytoscape calls | Elements written |
| --- | ---: | ---: | ---: | ---: |
| Unmodified build | 8 | 28,363 / 30,953 / 30,953 | 129,845 / 130,393 / 130,393 | 140,040 / 140,312 / 140,312 |
| Instrumented build | 8 | 26,272 / 29,294 / 29,294 | same | same |

**One toggle takes about 28 seconds.** Opening the session takes 16 s.
Where it goes (instrumented build, per toggle):

| Phase | p50 / p95 / max | Share of p50 |
| --- | ---: | ---: |
| Style pipeline (`runStylePipeline`) | 3,071 / 3,426 / 3,426 | 12% |
| Visibility (`computeVisibility`) | 7.0 / 10.2 / 10.2 | 0.03% |
| Renderer reconciliation (its own loops) | 127 / 150 / 150 | 0.5% |
| Cytoscape mutation (inside `renderGraph`) | 2,431 / 3,430 / 3,430 | 9% |
| React render of the app, both commits | 161 / 543 / 543 | 0.6% |
| … of which the data table | 154 / 515 / 515 | |
| … of which the tree | 3.8 / 32 / 32 | |
| **Cytoscape's next frame** (style recalculation + draw) | 19,963 / 22,750 / 22,750 | **76%** |
| … of which the canvas `render()` | 19,320 / 22,165 / 22,165 | |

The first toggle of the trace (38 nodes visible) takes 14 s; the others,
with 175 to 233 nodes visible, 25 to 31 s.

The per-method breakdown of the 130,000 calls (median toggle, unmodified
build): `style()` 99,641 calls, `data()` 20,406, `position()` 9,065,
`removeClass()` 364 calls over 10,565 elements, `removeData()` 362, and
3 each of `add()` and `remove()`. **Three elements were added and three
removed; the other 140,000 writes re-applied what was already there.**

### Root cause, revised

The earlier headless measurement put one toggle at 5.2 s and blamed the
per-element style and data writes inside `renderGraph`. In a browser
those writes cost 2.4 s — but they are not where most of the time goes.
Writing a style or a position on every element invalidates every element,
and Cytoscape then recalculates styles, compound bounds and edge
geometry and redraws for all 34,000 of them in its next animation frame,
although fewer than 700 are displayed. **That frame takes 20 s.** It is
invisible to a headless run, which has no renderer. The cause is the
same — everything is resident and everything is rewritten — but the cost
is four times what was measured without a browser, and most of it sits
in Cytoscape rather than in `renderGraph`.

The 13-level hierarchy of the real sample matters: the synthetic graph
below has the same size but 3 levels, and its frame costs 1.1 s, not
20 s.

### Same visible graph, growing hidden graph

140 nodes and 460 edges visible, at the same positions and zoom, in every
row. Each toggle collapses or re-expands one group (6 nodes, about 40
edges). Six samples per row.

| Canonical nodes / edges | Resident elements | Correct frame | Elements written | Time in Cytoscape calls | Frame work |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 340 / 700 | 1,200 | 139 / 159 / 159 | 5,055 | 36 / 41 / 41 | 71 / 78 / 78 |
| 1,140 / 2,300 | 3,600 | 348 / 428 / 428 | 15,455 | 101 / 123 / 123 | 138 / 154 / 154 |
| 3,140 / 6,300 | 9,600 | 951 / 1,165 / 1,165 | 41,455 | 300 / 331 / 331 | 339 / 387 / 387 |
| 10,140 / 20,300 | 30,600 | 3,535 / 3,977 / 3,977 | 132,455 | 1,034 / 1,304 / 1,304 | 1,082 / 1,145 / 1,145 |

Every column grows in proportion to the canonical graph while what is on
screen does not change. At 10,140 nodes (instrumented, n = 6): style
pipeline 1,197 ms, Cytoscape mutation 1,127 ms, frame work 1,205 ms,
React 86 ms, reconciliation 143 ms, visibility 7 ms.

### Same canonical graph, growing visible graph

11,005 nodes and 5,000 edges; each toggle opens or closes one unit
(10 leaves). Six samples per row.

| Visible nodes / edges | Resident elements | Correct frame | Elements written | Frame work |
| ---: | ---: | ---: | ---: | ---: |
| 35 / 100 | 16,105 | 2,004 / 2,173 / 2,173 | 89,429 | 574 / 617 / 617 |
| 105 / 500 | 16,505 | 2,137 / 2,329 / 2,329 | 91,029 | 768 / 840 / 840 |
| 305 / 1,000 | 17,005 | 3,186 / 3,336 / 3,336 | 93,029 | 1,675 / 1,877 / 1,877 |
| 655 / 3,500 | 19,505 | 7,333 / 7,607 / 7,607 | 103,029 | 5,842 / 6,084 / 6,084 |
| 1,005 / 5,000 | 21,005 | 11,504 / 12,764 / 12,764 | 109,029 | 10,133 / 11,101 / 11,101 |

The writes barely move (they follow the canonical graph), but the frame
grows steeply with what is displayed: at 1,005 / 5,000 it is 10 s, and
one toggle that adds ten leaves takes 11.5 s.

### The app's small examples

Imported through the CSV dialog, fully expanded.

| Fixture | Nodes / edges | n | Correct frame | Elements written |
| --- | ---: | ---: | ---: | ---: |
| `example-airline.csv` | 21 / 5 | 72 | 27.8 / 29.2 / 33.5 | 130 |
| `case-l-visual-leaves.csv` | 4 / 3 | 12 | 26.9 / 29.1 / 29.1 | 33 |

At this size the measurement is mostly the two animation frames it takes
to observe a frame at all. Even so, a toggle on a 21-node graph writes
130 elements.

## 5. Not measured

- The fully expanded state of a large graph. It is a known failure
  (`computeVisibility` alone: 0.9 s at 10k, more than ten minutes at
  100k) and every large fixture starts collapsed.
- The original renderer at 30,000 and 100,000 nodes. At 10,000 one toggle
  already takes seconds to half a minute.
- Hardware-accelerated rendering, other browsers, a real display.
- More than 6 to 8 samples per large fixture: a step costs the original
  renderer two renders (the hover, then the click), each of many seconds.
  An earlier run of both synthetic series with 40 samples per row, on a
  previous version of the fixture layout and not kept in `results/`,
  gave medians within 15% of these.
- Selection, hover and search on large graphs individually. Section 1
  shows each costs the same full render as a toggle.
