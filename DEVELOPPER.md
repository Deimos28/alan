# ALAN — Developer Guide

The contract every contributor (human or agent) is expected to honour. If
you can read git, this file plus the commit history are the source of truth
for *why* the code looks the way it does. For visual / interaction rules
see [DESIGN.md](DESIGN.md). For end-user behaviour see
[USER_MANUAL.md](USER_MANUAL.md). For what's next see
[ROADMAP.md](ROADMAP.md).

---

## Table of contents

1. [Quickstart](#1-quickstart)
2. [Three-layer architecture](#2-three-layer-architecture)
3. [Selection model](#3-selection-model)
4. [File map](#4-file-map)
5. [Render pipeline](#5-render-pipeline)
6. [Rule evaluation](#6-rule-evaluation)
7. [Visual Leaves Only — the edge cull rule](#7-visual-leaves-only--the-edge-cull-rule)
8. [Edges are undirected](#8-edges-are-undirected)
9. [Aggregation engine](#9-aggregation-engine)
10. [Expression language](#10-expression-language)
11. [Expression-editor autocomplete](#11-expression-editor-autocomplete)
12. [Save / load format](#12-save--load-format)
13. [Store, undo / redo, immutability](#13-store-undo--redo-immutability)
14. [Testing](#14-testing)
15. [Commit workflow](#15-commit-workflow)
16. [Anti-patterns](#16-anti-patterns)
17. [Decision log](#17-decision-log)

---

## 1. Quickstart

```sh
npm install
npm run dev          # Vite dev server with HMR
npm test             # Full Vitest suite (must pass before commit)
npm run test:coverage  # Coverage gate (scoped logic layers in vite.config.ts)
npm run lint         # ESLint (must pass before commit)
npm run build        # TypeScript build + Vite production bundle
```

ALAN is a single-page React app that ships as one self-contained HTML
bundle. No backend, no auth, no database. The persisted format is a
`.buda.zip` file (see §12).

**Stack.** React + TypeScript + Vite, Tailwind v4 utility classes (no
component library), Cytoscape headless+browser for the graph canvas, Zustand
for the persistent store, Immer for undo/redo patches, Zod for save-file
validation, JSZip for bundle I/O, PapaParse for CSV import (in a worker),
CodeMirror 6 for the expression editor.

---

## 2. Three-layer architecture

Data flows downward only. The renderer is a pure function of app state.
Layer 3 never writes to Layer 2 directly.

```
┌─────────────────────────────────────────────────────┐
│  Layer 1 — Raw data (InMemoryDataSource)            │
│  Immutable. Imported from CSV or built from         │
│  manually-drawn nodes via graphToRawData(). Stays   │
│  identical across projection / view changes.        │
└──────────────────────────┬──────────────────────────┘
                           │  buildGraphFromProjection
                           ▼
┌─────────────────────────────────────────────────────┐
│  Layer 2 — Canonical graph + AppState               │
│  Graph: nodes (id, label, parent, sourceRowId,      │
│         position, annotation) and edges (id, a, b). │
│  AppState: { selected, collapsed, hoveredId }.      │
│  Mutated through pure functions in graph.ts.        │
└──────────────────────────┬──────────────────────────┘
                           │  runStylePipeline
                           │  + renderGraph
                           ▼
┌─────────────────────────────────────────────────────┐
│  Layer 3 — Cytoscape (pure render output)           │
│  Holds the VISIBLE graph and nothing else (§5).     │
│  Computed, never mutated by callers other than      │
│  renderer.ts / applyRuleHighlight().                │
└─────────────────────────────────────────────────────┘
```

**Invariants** (these have all caused bugs when violated; do not relax):

1. **Edge conservation under collapse.** If `ca` (child of `a`) and `cb`
   (child of `b`) are connected, collapsing `a` and `b` must produce a
   visible edge between `a` and `b`. No edge silently disappears under
   collapse.
2. **Canonical graph is the source of truth.** No information lives
   exclusively in Cytoscape. Anything that must survive a re-render lives
   in `graph` or `appState` (or the Zustand store; see §13). Since
   visible-only rendering (§5) this is enforced by construction: a hidden
   node or edge is not in Cytoscape at all, so nothing about it — its
   position, its selection, the canonical edges a lifted edge stands
   for — can be read from there.
3. **Raw data immutability.** Once imported, raw data is never modified by
   UI operations. Projection / table / cell edits all rebuild the graph
   from the (possibly newly mutated) raw data; raw data never holds
   anything derived.
4. **View independence.** Per-view formatting rules and layout do not
   affect the canonical graph. Multiple views (projections in user-facing
   language; see §13) coexist over the same graph without interfering.
5. **Traceable provenance.** Every row-derived node carries
   `sourceRowId`. Annotation nodes (manually created) have
   `sourceRowId === null` and `annotation: true`.
6. **Serialisable state.** A `.buda.zip` round-trips losslessly through
   `saveGraph` / `loadGraph` (§12).

The layer model is enforced by code, not just convention. Layer 3 has
exactly one writer module — [src/renderer.ts](src/renderer.ts) — and one
ancillary writer for ephemeral hover paint
([applyRuleHighlight](src/renderer.ts)). Cytoscape events translate into
Layer 2 mutations through explicit handlers in
[src/useSelection.ts](src/useSelection.ts),
[src/useDragDrop.ts](src/useDragDrop.ts), and
[src/useKeyboard.ts](src/useKeyboard.ts).

The auto-layout handler (`handleApplyLayout` in App.tsx) is the third
event-driven Cy → Layer 2 path: when the user picks a layout from
the status-bar menu, App.tsx asks Cytoscape to run the algorithm,
listens for `layoutstop` once, then reads the final position of every
box drawn without children out of Cy and writes it back to the
canonical graph via `setGraph` (`moveDisplayedNodes`, §5 ▸ "Auto-layout
sees the visible graph"). Same pattern as `useDragDrop` after
`dragfree` — a controlled, user-initiated, one-shot read-back, not a
continuous listener.

---

## 3. Selection model

`appState.selected` is the single source of truth for selection. The canvas,
tree, rules list, and inspector all derive from it. The renderer calls
`.select()` / `.unselect()` on Cytoscape elements as a side effect, exactly
the way it adds and removes elements as they become visible or hidden.
`appState.selected` may hold ids that are not on the canvas (hidden under
a collapsed container, or rule-hidden): they stay selected in app state
and are selected in Cytoscape again when they return.

**There are no `cy.on("select"/"unselect")` listeners that write back to
React state.** When the renderer calls `.select()` programmatically,
Cytoscape fires those events; a listener writing back would close a loop and
re-select / bounce-back nodes after `dragfree`. This pattern caused a class
of bugs that took significant effort to eliminate. Do not reintroduce it.
Instead:

- Selection changes are written via `setAppState` from tap handlers,
  keyboard shortcuts, and drag events.
- Box selection (Shift + drag) fires `select` per element. Under the
  unidirectional design those events are ignored. When Shift is released,
  `useSelection` reads `cy.$(':selected')` once and writes the full set to
  `appState.selected` in a single `setAppState` call. This avoids
  `O(N)` re-renders for `N` selected nodes. Cytoscape only knows the
  visible elements, so previously selected ids that are not on the canvas
  are carried over from `appState` rather than read from Cytoscape.

The same one-way contract holds for the rule-hover highlight (see §6 ▸
"Hover highlighting"): React owns `hoveredRuleId`; renderer paints. No
Cytoscape listener writes back.

### Selection echo in the data table

`TableView` accepts a `highlightedRowIds: Set<string>` prop and adds the
selected-row treatment (accent left bar + `--color-panel-active` bg) to
matching `<tr>` elements. The set is computed in `App.tsx` from
`appState.selected`:

- A leaf node maps to its own row id (`sourceRowId ?? node.id` —
  matches the key `graphToRawData` uses).
- A parent node maps to every leaf row in its subtree (DFS over
  `childrenByParent`). A parent represents an equivalence class of
  rows; the table shows the whole class.
- Edge selections contribute nothing — edges aren't rows.

Computation is `O(nodes)` for the children index plus `O(subtree)` per
selected node. Re-runs only when selection or graph changes.

### What the data table renders

The table is the largest piece of DOM in the app: one `<tr>` per data
row and one `<td>` per column, more than 100,000 cells on a 9,000-row
import. `App` re-renders on every expand, collapse, hover and selection.
Two memo boundaries in `TableView.tsx` keep the table out of them:

| Interaction | Table | Rows that render |
| --- | --- | --- |
| Expand, collapse, hover | skipped | none |
| Selection | renders | those whose highlight changed |
| Opening a cell, each keystroke, commit, cancel | renders | the row being edited (two when the edit moves) |
| An edit that replaces one row object | renders | that row |
| New data, new columns | renders | all |

- **`TableView` is a `memo` component.** It is skipped when every prop
  is the object it last received. That is `App`'s half of the contract:
  the data (`augmentedData`), the read-only column set, the highlighted
  row ids and all six handlers come out of `useMemo` / `useCallback`.
  An inline `() => …` or a `new Set(…)` in that JSX silently brings back
  a full render of the table on every toggle.
- **Each row (`RawTableRow`) is a `memo` component.** When the table does
  render, a row renders again only if one of its own props changed. The
  table therefore gives every row the same `cols` array and the same
  handlers each time, and passes the edit in progress only to the row it
  is in. The handlers keep one identity by reading the current edit from
  a ref that is written in event handlers only.

Rows are **not windowed**: every row is in the DOM. See §17 ▸ "Data
table memoised, not windowed" for why.

This is a pure render-side echo: the table never writes to selection.
The same node-vs-row mapping is also what the
[load/save format](#12-save--load-format) uses to anchor stable
identity through projection rebuilds.

### Search drives selection

The status-bar search box (`SearchBox` primitive in
[src/ui/SearchBox.tsx](src/ui/SearchBox.tsx)) writes to
`appState.selected` on every keystroke and on every mode flip.
Architecturally this is the same pattern as a click-select — the
search expression resolves to an id set, and `setAppState` sets
`selected` to that set. No new dimension of state.

Two modes (`SearchMode = "name" | "expression"`):

- **Name** — `node.label.toLowerCase().includes(query.toLowerCase())`.
  O(nodes).
- **Expression** — parse the predicate once, then per node call
  `buildNodeContext` and `evaluate(ast, ctx, clock)`. A node matches
  iff the predicate returns `true`. Per-node parse / runtime errors
  are silenced (no match for that node) so the search input stays
  forgiving while the user is typing.

Mode flip in App.tsx converts the query string in either direction:

- `nameToExpr(s)` → `LOWER(@label) LIKE '%<lower(s)>%'` with single
  quotes doubled per the DSL escape rule.
- `exprToName(s)` extracts the inner literal when the expression has
  the canonical `^LOWER\(@label\)\s+LIKE\s+'%(.*)%'$` shape;
  otherwise returns `""` (the user typed something elaborate that
  doesn't round-trip).

The DSL `@label` system variable (added to `NodeSystemVars` and
`SYSTEM_VARS_SCHEMA` in `aggregate.ts`) is what makes the canonical
expression shape work — no other column reliably resolves to "the
node's display label" because the label is the value of the
projection column at the node's depth, which differs per node.

`handleUseSearchAsRule` promotes the current query into a new
`nodeColour` rule. Name-mode queries auto-convert via `nameToExpr`
first so the new rule's predicate is always a real DSL expression.
The user lands in the RuleEditor with the predicate pre-filled.

---

## 4. File map

```
src/
  App.tsx                  Top-level orchestration; wires the three custom hooks,
                           the pipeline effect, the highlight effect, and the
                           three-column layout. ~150 lines of glue + handlers.
  main.tsx                 Vite entry point.

  graph.ts                 BudaNode / BudaEdge / Graph / AppState / View types,
                           pure mutation functions (addNode, addEdge,
                           reparentNode, copyElements, pasteElements,
                           createParentNode, deleteElements, …).
  store.ts                 Zustand store + Immer undo/redo. All semantic
                           mutations route through store.mutate(); graph edits
                           are undoable. setRawData / replaceAll skip the stack.
  projection.ts            InMemoryDataSource / DataSource union types,
                           buildGraphFromProjection, graphToRawData,
                           buildStableNodeKeyMap, withRowIds, RAW_ROW_ID_COL.
  visibility.ts            computeHiddenIds, computeVisualLeaves,
                           computeLiftedEdges, computeVisibility (steps 5/6/7
                           of the render pipeline; see §5 + §7).
  initialCollapse.ts       initialCollapsed, OVERVIEW_ELEMENT_BUDGET — the
                           collapse state a freshly built graph opens in
                           (§5 ▸ "Initial state for large imports").
  pipeline.ts              runStylePipeline — orchestrates aggregation, rule
                           evaluation, and runtimeRenderState writes. Returns
                           ruleHidden* sets and ruleStats (§6).
                           createStylePipelineMemo — the same, skipped when
                           none of its inputs changed (§5).
  packLayout.ts            Nested-grid placement, pure. packLayout: a whole
                           imported graph. packTree: the visible boxes of a
                           large graph, on every render (§5).
  styling.ts               PALETTE (16 colours), token sets, StyleRule,
                           ViewRuleSets, RuntimeRenderState singleton, palette
                           hex tables.
  visibleGraph.ts          buildVisibleGraph — the explicit, Cytoscape-free
                           value between visibility and the renderer: exactly
                           the nodes and edges that are on the canvas, with
                           parents, positions and visual attributes.
                           diffVisibleGraphs / VisibleGraphDelta — what
                           changed between two of them. displayPosition,
                           moveDisplayedNodes (§5).
  renderer.ts              The ONLY file that calls Cytoscape APIs (except for
                           the hooks reading state via cyRef in event handlers).
                           Exports renderGraph, applyRuleHighlight, STYLESHEET.
                           Keeps Cytoscape equal to the VisibleGraph by
                           applying only the difference from the last render
                           (applyVisibleDelta).
  ruleEval.ts              Pure rule evaluator. evaluateRuleSet (node) and
                           evaluateEdgeRuleSet (edge, symmetric). Last-match-
                           wins; predicate errors batched per rule.
  aggregate.ts             computeRollup, buildNodeContext, buildEdgeContext,
                           buildEdgeSchema. Bottom-up subtree aggregation +
                           system variables (@is_leaf, @depth, …).
  colourDistance.ts        CIEDE2000 distance for the 16-colour palette,
                           precomputed at module load. Used by the
                           heterogeneous lifted-edge stripe pair.
  visibility.ts (re-listed) See above.

  useSelection.ts          tap / shift-tap / background tap / box-select →
                           appState.selected.
  useDragDrop.ts           drag / dragfree / drop-target blink → reparent +
                           position writes.
  useKeyboard.ts           Delete, Cmd+C/X/V/S/O, Cmd+Z / Cmd+Shift+Z, Space.

  loadSave.ts              v1/v2/v3 schemas (Zod), saveGraph (zip with
                           data.csv + buda.json), loadGraph (auto-migrates v1
                           and v2 to v3 in memory). UserFacingError boundary.
  fileLimits.ts            Centralised size/shape caps for zip / CSV / JSON
                           inputs and the UserFacingError type.
  csvParse.worker.ts       PapaParse in a Web Worker; falls back to main thread
                           when the worker fails to instantiate or errors out
                           before settling.

  expr/
    ast.ts                 AST node kinds (Literal, ColumnRef, BinaryOp,
                           UnaryOp, IsNullExpr, LikeExpr, CallExpr, CastExpr,
                           CaseExpr) each carrying a Span.
    parser.ts              Pratt parser + integrated lexer.
    unparse.ts             Canonical serialiser; quotes column refs.
    types.ts               ExprType union, Schema, InferredSchema with
                           anomalies, TypeCheckError.
    inferSchema.ts         95% threshold rule: number → boolean → date →
                           datetime → string. Edge column is string[].
    typecheck.ts           Bottom-up type inference with suggestion table.
    eval.ts                Recursive evaluator with three-valued logic,
                           short-circuiting, RtDate / RtDatetime tagged
                           wrappers, captured Clock for TODAY() / NOW().
    evalDerivedColumns.ts  Resolve order + per-row evaluation of the
                           derived-column list, threading errors per column.
    resolve.ts             Topological sort + cycle detection over the
                           column dependency graph.
    autocompleteSources.ts Pure ranker for the CodeMirror autocomplete layer.

  ui/
    Button.tsx             Four-tier button system (primary / secondary /
                           tertiary / danger) with `dashed` Creation escape.
                           DESIGN.md §3 is the authoritative spec.
    SectionHeader.tsx      Top-level pipeline-stage header (Data / Projection
                           / Formatting Rules / etc.).
    SubsectionHeader.tsx   Sub-section header (Column types / Derived columns)
                           inside a stage.
    InspectorHeader.tsx    Selected-element header (large title, breadcrumb
                           subtitle, ◆ override marker).
    InspectorTabs.tsx      Underline tab strip; tabs marked `hidden` are
                           filtered out instead of disabled.
    InspectorSection.tsx   Shared InspectorRow primitive (label + value).

  App.test.tsx             Integration tests using MockCy.
  Phase4.test.tsx          End-to-end Phase 4 / Phase 5 rule-edit + override
                           flows through the App.
  *.test.ts / *.test.tsx   Per-module unit + property tests.

  test-utils/
    mockCy.ts              Stateful Cytoscape stub for unit-testing event
                           wiring without a browser. Tracks elements,
                           selected state, pan/zoom.
    cmDriver.ts            Helpers for driving the CodeMirror editor in tests
                           (viewFor, setDoc).
    cyInspect.ts           describeCanvas / describeVisible (element-by-element
                           comparison of a headless Cytoscape with a
                           VisibleGraph) and countMutations (which Cytoscape
                           mutator calls a render made — the basis of the
                           work-counter tests in renderer.work.test.ts).

bench/                     Playwright + Chromium benchmark of the production
                           build. Not part of the app, of `npm test` or of CI.
                           See bench/README.md.
```

A file growing past ~300 lines is usually doing too much. Split before
adding to it. When you add a file, amend this map.

---

## 5. Render pipeline

`runStylePipeline` (`src/pipeline.ts`) followed by `renderGraph`
(`src/renderer.ts`) executes the seven-step pipeline from the styling spec,
in order:

```
Step 1  Clear runtimeRenderState   (orphaned-override GC)
Step 2  Aggregate rollup           (bottom-up subtree aggregates + sysVars)
Step 3  Layout                     (positions live in Layer 2; no-op here)
Step 4  Style                      (evaluateRuleSet per element per property,
                                    write colour / size / hidden to
                                    runtimeRenderState; populate ruleStats)
Step 5  Cull canonical edges       (Visual Leaves Only — §7)
Step 6  Lift edges                 (collapse-hidden endpoints proxy to visible
                                    ancestors; drop lifted edges that would
                                    land on an expanded parent)
Step 7  Render                     (buildVisibleGraph turns the answers of
                                    steps 4-6 into a VisibleGraph; renderGraph
                                    makes Cytoscape equal to it)
```

Step order matters. Visibility is computed AFTER style because rule-driven
visibility (`nodeVisibility = "hidden"`) feeds into the cull as
`ruleHiddenNodeIds`. Lifting must happen AFTER cull because rule-hidden
endpoints make an edge ineligible for lifting (hidden overrides collapsed —
spec §4.2). The canonical-as-dashed merge must run AFTER lift so it can
absorb canonical ids into existing lifted entries via `pairKey` (§7).

`renderGraph` is the single Cytoscape mutator. It asks
`buildVisibleGraph` what should be on the canvas, compares that with the
visible graph it applied last time, and writes only the difference.

### When the style pass runs

Steps 1-4 and steps 5-7 do not have the same inputs.

| | Reads | Changes when the user… |
| --- | --- | --- |
| Steps 1-4 (`runStylePipeline`) | graph, rule sets, manual overrides, rows, schema, separator, projection | edits the graph or the data, edits a rule or an override, changes the projection, switches view |
| Steps 5-7 (`renderGraph`) | the above, plus `appState` (collapsed, selected, hovered) | does any of that, or expands, collapses, selects, hovers |

Aggregates and rule contexts are structural (spec §4): a collapsed
subtree aggregates exactly as an expanded one. So an expand, a collapse,
a selection or a hover cannot change a computed style, and **the style
pass is skipped for them**. `App.tsx` calls it through
`createStylePipelineMemo()` (`pipeline.ts`), which returns its previous
result when none of the seven inputs changed, and `renderGraph` then
re-renders from the `runtimeRenderState` already computed.

The pass is the most expensive part of a render and grows faster than
linearly with the canonical graph: 2.7 s per call on a 10k-node import,
13.5 s at 30k. Before the memo it ran on every one of those
interactions, and on the 10k sample it was 83% of a toggle
([bench/RESULTS.md §11](bench/RESULTS.md)).

Three things to know when you touch this:

- **Inputs are compared by identity** (the projection by content). That
  is sound only because every input is immutable: the store is edited
  through Immer and the derived data comes out of `useMemo`. Mutating a
  graph, a rule set or a row in place would now also leave stale styles
  on the canvas.
- **`runtimeRenderState` is one module-level map that every pass
  overwrites.** "My inputs did not change" is therefore not enough to
  reuse a result: the map must still hold that pass. `pipeline.ts` keeps
  a pass counter, and a memo re-runs if anyone else has run the pipeline
  since. Call `runStylePipeline` directly from new code and the app
  stays correct; it only loses the skip once.
- **React state is set only after a fresh pass.** `ruleStats` and the
  pipeline version feed the Rules panel, the tree colours and the
  inspector. Setting them after every render committed the whole tree a
  second time per interaction, the data table included.

A new input to the style pass must be added to `StylePipelineInputs` and
to `sameInputs`; `pipeline.test.ts` has one case per input and a property
test that compares the memo with an unmemoised pass over random
sequences. If a rule ever needs to read `appState` (a rule on "is
collapsed", say), `appState` becomes an input of the pass and this skip
goes away for the interactions concerned — decide that deliberately.

What still runs the pass: anything that produces a new `graph` object.
That includes moving a node, because positions live in the graph, although
no rule reads a position. On a large graph a drag therefore still pays
for a full pass on drop.

### Visible-only rendering

**Cytoscape holds the current visible graph and nothing else.** Before
this, `renderGraph` added every canonical node and edge and set
`display: none` on the hidden ones, so the cost of one toggle grew with
the whole graph (33,731 elements resident with one shown, on a 10k-node
import). Now a hidden element is simply not in Cytoscape.

What is resident:

- every node that is not hidden and has no hidden ancestor — which
  includes the expanded ancestors of anything visible, as compounds;
- every canonical edge that `computeVisibility` does not cull, when both
  endpoints are resident;
- every lifted edge whose two proxies are resident (plus its stripe
  sibling when it is heterogeneous).

`computeVisibility` is still the semantic reference for hiding, culling
and lifting; none of its rules changed.

**The VisibleGraph value** ([src/visibleGraph.ts](src/visibleGraph.ts))
sits between visibility and Cytoscape. It is plain data — ids, parents,
endpoints, positions, colours, sizes, labels, selection, and for each
edge the canonical edges it stands for (`members`) — with no Cytoscape
types, so it can be built, compared and tested in Node.
`buildVisibleGraph` lists parents before children; the renderer relies
on that order to create a parent before its children.

**Positions.** A leaf is drawn at its canonical position. A container
with visible children is a Cytoscape compound, placed and sized from
those children. A container drawn *without* children (collapsed, or all
children hidden) is drawn at `displayPosition`: the centre of the
bounding box of its descendant leaves' positions. So a box collapses in
place, and the answer depends on canonical state only — a container's
own `position` field is never used for display. (Before, Cytoscape
remembered where the compound had last been, which was state that lived
only in Cytoscape and was lost on reload.)

**A collapsed container still looks like a container.** While hidden
children were resident, a collapsed container remained a Cytoscape
compound and was drawn with the compound padding: 120 × 48 plus 20 px on
every side. Now it has no children in Cytoscape, so the renderer gives it
the `collapsed` class, whose only rule is that same padding. The box is
the same size as before and is still told apart from a leaf.
One thing does differ: stacking. Cytoscape draws childless nodes above
everything else, so an unrelated edge that happens to pass over a
collapsed box is now drawn behind it instead of across it.

**Coming and going.** Because positions, selection, collapse state and
lifted membership are all canonical, an element can leave Cytoscape and
come back identical. Removing a compound from Cytoscape removes its
children with it; the renderer moves any child that survives to its new
parent first, and writes positions only after the removals (a container
is still a compound, and ignores its position, until its last child is
gone).

**Auto-layout sees the visible graph.** `handleApplyLayout` runs the
layout over what is in Cytoscape: visible nodes, with collapsed
containers as single boxes and lifted edges as their connections. On
`layoutstop` it reads back every box drawn without children and calls
`moveDisplayedNodes`: a leaf takes its new position; a collapsed
container moves **rigidly**, its whole hidden subtree shifted by the
distance the box travelled. Hidden nodes are never rearranged by a
layout they took no part in, and re-expanding a container shows its
contents where the box was put. Expanded compounds are skipped, as
before — their children are read instead.

**Dragging.** `useDragDrop` records, on `grab`, where each dragged box
was on the canvas and in the canonical graph, and applies the drop as
"canonical start + distance travelled". An absolute canvas position
would be wrong for a collapsed container (drawn at `displayPosition`,
not at its own position) and for an expanded compound (placed by
Cytoscape). A selected node that is not on the canvas does not move.

### Incremental reconciliation

`renderGraph` is three steps:

```
next  = buildVisibleGraph(graph, appState, ruleHidden…, runtimeRenderState)
delta = diffVisibleGraphs(rendered(cy), next)      // pure, one scan of each
applyVisibleDelta(cy, delta)                       // the only Cytoscape writes
```

- **The record.** For each Cytoscape instance the renderer keeps the
  visible elements it has put there, by id (a `WeakMap` keyed by the
  instance). It is a record of the renderer's own output, kept so the
  next render can be a difference; it is not a source of truth. If it is
  missing (a canvas the renderer has not drawn on) or is found not to
  match the canvas, the canvas is rebuilt from the visible graph.
  `renderedGraph(cy)` exposes it, including what Cytoscape is never
  given — the canonical edges each lifted edge stands for.
- **The delta.** `VisibleGraphDelta` is `{ nodes: { upsert, remove },
  edges: { upsert, remove } }`. An upsert is the complete new element; a
  removal is an id. `diffVisibleGraphs` finds it by scanning the previous
  and the next visible graph once each, so the comparison costs what is
  *visible*, never what is hidden. A delta does not have to be minimal:
  `applyVisibleDelta` compares every upsert with the record and writes
  only the attributes that differ. That makes the delta the seam for a
  future engine that produces changes directly instead of whole states.
  No such engine exists.
- **Guarantees, pinned by work-counter tests**
  ([src/renderer.work.test.ts](src/renderer.work.test.ts)): rendering an
  identical state makes **zero** Cytoscape mutations; changing one node's
  colour writes one node; collapsing one subtree touches no unrelated
  element; a toggle costs the same number of writes on a 3-group canvas
  and on a 40-group one; growing a hidden subtree changes nothing on the
  canvas.
- **Same id, different element.** A node that changes parent is moved in
  place (`ele.move`), keeping its children, edges and selection. A lifted
  edge that keeps its id but lands on other proxies is moved, not
  replaced. Label, colour, size, width and the heterogeneous badge are
  each written only when they change. Membership of a lifted edge can
  change without anything visible changing; then only the record is
  updated.
- **Cytoscape is a second writer of two things.** It selects on tap and
  box-select, and it moves nodes during a drag or a layout animation,
  before the app has reacted. So *selection* is the one attribute checked
  against the canvas itself on every render (reads; a write only on a
  mismatch — `syncSelection`), and *positions* are written only when the
  canonical position changed, never "to be sure": a render in the middle
  of a drag must not snap the dragged node back.
- **Order inside `applyVisibleDelta`**: add new nodes (parents first) and
  move re-parented ones; add and move edges; remove; then positions and
  sizes; then selection. Removals come after moves because Cytoscape
  removes a compound's children with it. Positions come after removals
  because a container that has just lost its last visible child is still
  a compound, and ignores its position, until that child is gone.

Cytoscape-specific choices, each measured with
[bench/micro.mjs](bench/micro.mjs) and the browser benchmark before being
kept — see [bench/RESULTS.md](bench/RESULTS.md) ▸ "Optimisations that did
and did not help":

- New elements are added with one `cy.add([...])` per group.
- Removed nodes go as one collection and take their edges with them.
- Sizes, edge colours and widths stay **inline style overrides**. A
  data-driven stylesheet (`width: data(w)`) was measured and is not
  cheaper once Cytoscape's deferred style recalculation is counted, and
  an inline style in the element definition makes Cytoscape log a
  warning per element, so overrides are applied right after the add.
  Node fill and labels were already data-driven and stay so.

**What no longer goes through Cytoscape.** Code outside the renderer
must not expect a canonical id to resolve to a Cytoscape element:

| Was | Now |
| --- | --- |
| Layout read-back looped over canonical nodes and looked each up in Cytoscape | Loops over Cytoscape's nodes; hidden subtrees follow their container canonically |
| Box-select read the whole selection from `cy.$(":selected")`, hidden elements included | Reads the visible part from Cytoscape and carries hidden selected ids over from `appState` |
| Drop position was the element's absolute canvas position | Start position + travel, per grabbed box |
| `applyRuleHighlight` could tag hidden elements | Matches that are not on the canvas are skipped |

### Initial state for large imports

A graph built by a fresh CSV import used to open with nothing collapsed.
That state does not scale: every canonical element is on the canvas, and
`computeVisibility`'s Step 5 shadow check tests each container-touching
edge against every edge. Measured on a graph extracted from vscode (Node,
headless): 12 ms at 917 nodes / 1,736 edges, 90 ms at 3,152 / 6,254,
0.9 s at 10,203 / 23,528, and no result after ten minutes at 102,868 /
375,947.

So `initialCollapsed(graph)` in
[src/initialCollapse.ts](src/initialCollapse.ts) decides the opening state:

- **Budget.** `OVERVIEW_ELEMENT_BUDGET = 2000` canonical elements (nodes +
  edges). At or below it the function returns the empty set and behaviour
  is exactly what it was. It is one fixed number on purpose — no viewport
  or density heuristics.
- **Overview.** Above the budget every container is collapsed, except the
  **top chain**: while exactly one node is showing and it is a container,
  it is opened. `vscode › src › vs` opens all three; the overview is the
  children of `vs`.
- **No visibility pass.** The decision is made from node and edge counts
  and the parent links alone. It must never call `computeVisibility` on
  the expanded graph — that call is the failure it exists to avoid. A test
  pins this.

Call sites, both in App.tsx:

- `handleCsvImport` — the collapse state of a new import.
- `handleApplyProjection` — when the rebuilt graph is over the budget,
  containers that survive the change (same stable key) keep their state
  and every other container starts collapsed
  (`initialCollapsed(graph, keepExpanded)`). Under the budget the old
  rule applies: only what was collapsed stays collapsed.

Loading a `.buda.zip` does **not** go through this: a saved session
restores its saved `collapsed` set verbatim (§12), including a fully
expanded one.

### Where nodes are placed

A graph built from a CSV has no positions. `buildGraphFromProjection`
hands out a staircase (one node every 80 px down), which nobody wants
and which puts a 10,000-node import on a strip 800,000 px tall. Two
things replace it, both built on [src/packLayout.ts](src/packLayout.ts)
— a nested grid: siblings sorted by label, laid out in rows, each
container roughly a landscape rectangle, no layout engine.

| | Small graph | Large graph (`usesPackedLayout`) |
| --- | --- | --- |
| Line | at or under `OVERVIEW_ELEMENT_BUDGET` | over it — the same line as the overview |
| At import | `packLayout(graph)` once, every container open: starting positions | same call; the result is not used for display |
| On each render | stored positions (`VisibleGraph.layout: "free"`) | `packTree` over the **visible** nodes, collapsed containers as single boxes (`"packed"`) |
| Positions | stored in the graph, dragged, laid out, saved | derived; never written to the graph |
| Dragging, Layout ▾ | as before | off: `cy.autoungrabify(true)`, menu disabled |

Why two modes and not one:

- **Packing everything once does not scale.** Each container needs room
  for its whole contents, so the 10k vscode sample comes out 24,000 ×
  37,000 px with its three overview boxes up to 18,000 px apart — 3 px
  wide when framed. Packing only what is visible keeps the overview at
  three boxes side by side at 100% zoom.
- **Deriving positions on a small graph would take editing away.** Under
  the line, positions belong to the user.

What follows from "derived":

- **`buildVisibleGraph` is where it happens** (`visibleGraph.ts`), so it
  is pure and needs no flag in the store or in a saved session: the mode
  is a function of the canonical graph. It costs one sort per open
  container, over visible nodes only.
- **Nothing is written to the graph on a toggle.** That matters: a new
  `graph` object re-runs the style pass (§5 ▸ "When the style pass
  runs"), 2.7 s at 10k nodes. It is also why dragging is off rather than
  ignored — a drop writes a position.
- **A toggle reflows.** Opening a container makes it grow, and rows wrap
  differently all the way up. `renderGraph` keeps the toggled box where
  it is on screen: it reads the box's top-left corner before and after
  applying the delta and pans by the difference. Only for a single
  toggle; a first render or several containers changing at once has no
  one box to hold.
- **More position writes per toggle** (178 against 29 at the median on
  the 10k sample), with no measurable cost
  ([bench/RESULTS.md §13](bench/RESULTS.md)).

### Framing

`fitToContent(cy, …)` in `renderer.ts` pans and zooms so that the given
elements are in view. Two callers, both in `App.tsx`:

- **After an import.** Nothing else points the viewport at a new graph.
  `handleCsvImport` sets a ref; the render effect frames once, after
  `renderGraph`, and clears it. Zoom is capped at 100% so a handful of
  boxes are not blown up. A loaded session keeps its saved viewport.
- **When an automatic layout stops.** `handleApplyLayout` runs the
  layout with `fit: false` and frames the laid-out collection itself on
  `layoutstop`. Cytoscape's own animated fit is computed before the
  nodes move, and measures a compound that contains another compound
  around the inner one's *old* box (`boundingBoxAt` updates outer
  compounds first). The result was a viewport fitted to a mix of the old
  and new arrangement: slightly too far out on a small graph, zoom
  0.0003 on a 10,000-row import.

`applyRuleHighlight(cy, ids)` is a SEPARATE renderer entry point that
toggles the `.rule-hover-match` class on the elements matching the
currently-hovered rule row. It is intentionally NOT inside renderGraph — a
hover change does not touch the canonical graph and re-running the full
reconcile would be wasteful. The two render paths are independent: a
pipeline re-run during hover does not clear the highlight class
([renderer.test.ts](src/renderer.test.ts) pins this contract).

---

## 6. Rule evaluation

Rules are bound to **target properties**:

- **Node:** `nodeColour`, `nodeSize`, `nodeVisibility`
- **Edge:** `edgeColour`, `edgeWidth`, `edgeVisibility`

A rule has the shape `{ predicate: <expr>, property, value: <token> }`.
`value` is always a discrete token from a fixed set (see `styling.ts`); free
text is rejected at authoring time. This is intentional — it lets the rule
editor be a picker, not a free-form input, and keeps validation trivial
(membership check).

### Last-match-wins

Rules are evaluated **top-to-bottom**. All rules are always evaluated (no
short-circuit). Each fired rule overrides the current value with its
literal. The final value after the cascade is applied. A `TRUE` predicate is
the canonical "default rule" — it always fires.

Authoring guideline: write broad / default rules first, narrow / exception
rules last.

### Three layers in order

1. **Default token** from the base stylesheet. Used when no rule fires.
2. **Rule cascade.** Last firing rule's value wins.
3. **Manual override.** If `manualOverrides[elementId][property]` is set
   and is a valid token for that property, it trumps the cascade.

The trace UI surfaces all three layers. See §11.4 of
[USER_MANUAL.md](USER_MANUAL.md).

### Edge rules — symmetric evaluation

Edges are undirected (§8). A rule like `a.owner != b.owner` should fire
regardless of which endpoint is stored as `a` vs `b`. `evaluateEdgeRuleSet`
evaluates each predicate in **two orientations** (`a→b` and `b→a`) and ORs
the results using SQL three-valued logic:

```
fired iff result(a,b) === TRUE OR result(b,a) === TRUE
```

Errors in one orientation are normalised to `null` for OR purposes;
an erroring orientation still emits one `RuleWarning` per rule (so authoring
mistakes surface) but never per edge.

### Predicate errors are batched

A predicate that errors at runtime (parse failure, type error from
unexpected null data) is treated as "no fire" and emits exactly **one**
warning per rule per evaluation pass — never one per node. Per-node warnings
would lock the React render cycle on a realistically-sized graph. The
warning shape is:

```ts
{ ruleId, property, type: "PredicateError", errorMessage }
```

### ruleStats (matches / wins)

`runStylePipeline` records two maps:

- `ruleStats.matches: Map<ruleId, Set<elementId>>` — every element where
  the predicate fired.
- `ruleStats.wins: Map<ruleId, Set<elementId>>` — elements where this
  rule's value WON the cascade (i.e. it was the last firing rule for that
  property on that element).

Both are computed as a side-effect of the existing per-element evaluation
loop — same parses, same evaluations, just two `Map.add` calls per fired
rule. Cost is negligible at the dataset sizes ALAN targets.

The Rules panel reads `ruleStats` to render the "matches N" counter and the
overridden ◆ badge (a rule with `matches > 0` and `wins.size === 0` is
*fully overridden* — every match is shadowed by a later rule; it's dead
code).

### Hover highlighting

Hovering a rule row in the Rules panel lights up matching elements on the
canvas. The contract is one-way:

1. `RulesPanel` emits `onHoverRule(ruleId)` / `onUnhoverRule()`.
2. `App.tsx` stores `hoveredRuleId` in local state.
3. A `useEffect([hoveredRuleId, ruleStats, appState.collapsed])` looks up
   `ruleStats.matches.get(hoveredRuleId)` and calls
   `applyRuleHighlight(cy, ids)`. `collapsed` is a dependency because the
   canvas holds visible elements only: a match that a toggle has just
   brought into view has no class yet, and a toggle does not produce new
   `ruleStats` (§5 ▸ "When the style pass runs"). The effect is declared
   after the render effect, so it paints after `renderGraph` in the same
   commit.
4. `applyRuleHighlight` adds the `.rule-hover-match` class to those
   elements and only that class. No `select()`, no data mutation, no
   listener registration.

Visual treatment: violet halo via `overlay-color` / `overlay-opacity`, not a
line-color swap, so per-node fills stay legible underneath. Violet because
the rest of the app already codes "rule cause/effect" in violet (override
badge, override-applied trace marker).

---

## 7. Visual Leaves Only — the edge cull rule

**A node is a visual leaf iff** it is the most concrete representation of
itself currently visible on the canvas:

- it has no children (true leaf), OR
- it has children but is collapsed (its descendants are hidden, so it
  stands in for them).

Hidden nodes are not visual leaves. **Expanded parents are not visual
leaves either** — the canvas already shows the more concrete representation
of their descendants.

Three sub-rules in `computeVisibility` (`src/visibility.ts`):

### Step 5 — canonical cull (with shadow check)

A canonical edge `e = (a, b)` renders solid when both endpoints are visual
leaves. If at least one endpoint is hidden (collapse-hidden ∪ rule-hidden),
the edge is culled and lifting takes over. If at least one endpoint is an
expanded parent, the edge is culled **only when a more granular replacement
exists** — an edge (s, t) where s ∈ subtree(a) and t ∈ subtree(b),
(s, t) ≠ (a, b). With no shadow the canonical survives. (See commit
`d1612d9` for why the shadow check matters: the original Stage 4b cull was
unconditional and made parent-level edges disappear when a child was added,
even though no granular replacement existed.)

### Step 6 — lifted-edge filter

After computing lifted edges through `computeLiftedEdges`, drop any whose
proxy lands on an expanded parent. The hairball analogue of Step 5: a lifted
edge to an expanded compound box is just as much noise as a canonical edge
would have been.

### Step 7 — canonical-wins-as-dashed merge

For each surviving canonical edge whose endpoints involve at least one
collapsed parent, the rendered visual is the dashed lifted style (signalling
abstraction over hidden content). If a lifted edge already exists at the
same `pairKey`, the canonical's id is absorbed into its
`underlyingCanonicalIds` (so the inspector can still reach it); otherwise a
new lifted entry is synthesised from the canonical. Step 7 skips the rewrite
when one endpoint is an expanded parent — synthesising there would just be
dropped by the Step 6 filter, leaving the user with no visible edge. The
canonical stays solid as the sole signal.

### Worked example

Fixture (`case-l-visual-leaves.csv`):

```
groupA { a1 }   groupB { b1 }
edges:  a1—b1    groupA—b1    groupA—groupB    a1—groupB
```

| Collapse state          | Visible edge      | Style  | Underlying canonical IDs       |
| ----------------------- | ----------------- | ------ | ------------------------------ |
| both expanded           | `a1 — b1`         | solid  | one                            |
| A expanded, B collapsed | `a1 — groupB`     | dashed | two (lift of `a1—b1` + canonical `a1—groupB`) |
| A collapsed, B expanded | `groupA — b1`     | dashed | two (lift of `a1—b1` + canonical `groupA—b1`) |
| both collapsed          | `groupA — groupB` | dashed | all four                       |

In every collapsed scenario the user sees one dashed edge; clicking it
opens the inspector and reveals every canonical edge it represents.

The four scenarios are pinned in `visibility.test.ts` ("Visual Leaves Only
(stage 4b)"). The fixture lives at the repo root; CSV import settings:
hierarchy = `group, leaf`; edge column = `connected_to`. Three of the four
spec edges come from the CSV; the fourth (`groupA—groupB`) requires manual
"Connect nodes" UI because `buildGraphFromProjection` always uses the row's
leaf as the edge source.

---

## 8. Edges are undirected

`BudaEdge` stores its endpoints as `{ a, b }`. The order is incidental — it
reflects whatever creation order the CSV import or "Connect nodes" UI
produced. **No code is allowed to attach semantic meaning to a-vs-b.**

The predicate language matches: edge rules are evaluated symmetrically
(§6 ▸ "Edge rules"), so a rule like `a.owner != b.owner` fires regardless
of stored order. The names `a` / `b` deliberately mirror the predicate
language to keep the mental model consistent.

For undirected equality between two edges, normalise via `pairKey` from
`visibility.ts`: `pairKey(x, y) === pairKey(y, x)`. This is used by
`computeLiftedEdges` so two canonical edges that lift to the same proxy pair
merge regardless of stored order.

**Cytoscape exception.** Cytoscape's edge data API requires `source` /
`target` keys. The renderer (`src/renderer.ts`) is the single translation
boundary that maps `(edge.a, edge.b) → { source, target }` when adding edges
to the cy instance. No other file uses those names. If you find yourself
reaching for `edge.source` / `edge.target` outside renderer.ts, you're
either reading old code (rename it) or working at the wrong layer.

The canvas has no arrowheads (commit `8ad78e9`) — they would misrepresent
the domain.

---

## 9. Aggregation engine

`computeRollup` (`src/aggregate.ts`) does a post-order DFS over the
canonical graph. Per-leaf, non-null cell values feed two accumulators:

> System variables (per node): `@is_leaf`, `@depth`, `@child_count`,
> `@descendant_count`, `@label`. The first four describe the node's
> place in the hierarchy; `@label` carries its display label and is
> used by the search-box expression mode (`LOWER(@label) LIKE '…'`).
> The full list lives in `SYSTEM_VARS_SCHEMA` and is merged into the
> node-rule type-check schema by `RuleEditor`.

- `anyCount` — count of non-null values of any type, used for `COUNT`.
- `numericValues` — every numeric value in the subtree, source for
  `SUM` / `AVG` / `MIN` / `MAX` / `MEDIAN`.

Intermediate nodes merge their children's accumulators. The result is a
`RollupCache: Map<nodeId, Map<colName, ColumnAggs>>` plus a
`SysVarCache: Map<nodeId, NodeSystemVars>` carrying:

```
@is_leaf   @depth   @child_count   @descendant_count
```

`MEDIAN` uses an exact sort over all leaf numeric values in the subtree.
Simple, correct, zero approximation error for ALAN's target dataset
(<10k nodes). `console.warn` fires when any subtree exceeds 10 000
leaves — that's the Phase 6 trigger to consider t-digest (see
[ROADMAP.md](ROADMAP.md)).

`buildNodeContext` assembles the flat `EvaluationContext` per node:

- own column values (null for intermediate / annotation nodes)
- system variables (`@is_leaf`, `@depth`, `@child_count`,
  `@descendant_count`)
- aggregate keys `"SUM(col)"`, `"COUNT(col)"`, `"AVG(col)"`, `"MIN(col)"`,
  `"MAX(col)"`, `"MEDIAN(col)"` for every numeric column.

`buildEdgeContext` produces the dual-endpoint env for edge rules: every key
is additionally exposed as `a.<k>` / `b.<k>`. The bare form stays in scope
because aggregate call arguments (e.g. `calls` in `a.SUM(calls)`) are always
bare.

`buildEdgeSchema` is the type-checker counterpart: takes the node schema and
prefixes every entry with `a.` / `b.` for the edge-rule type-check pass.

Aggregates are **view-invariant** — they're a property of the canonical
graph, not a view. Caching them once per pipeline pass and reading them
from every per-element evaluation is the dominant performance optimisation.

---

## 10. Expression language

ALAN evaluates user-authored expressions in two contexts:

- **Derived columns** — e.g. `CONCAT(directory, '/', module)`,
  `SPLIT(tags, ';')`. Definitions live in the data source and feed the
  schema for downstream rules.
- **Formatting-rule predicates** — boolean expressions evaluated against
  per-element contexts.

The language is SQL-flavoured but bespoke. The full rationale (alternatives
considered, type model, grammar, function library) is folded into this
section; commit `dc4aca6` introduced the AST + Pratt parser, `13bc9a4`
added types and inference, and `adeaa69` added the evaluator.

### Why bespoke (alternatives rejected)

- **DuckDB WASM** — ~6 MB binary, breaks the single-file distribution.
  Scale advantage never materialises at ALAN's dataset sizes.
- **AlaSQL** — pure JS, ~200 KB. Doesn't know about the `string[]`
  separator convention. Mediocre error messages.
- **jexl / expr-eval** — not SQL syntax; loses the "same language
  everywhere" argument.
- **Pratt parser + bespoke evaluator (chosen)** — exact source-position
  errors, first-class `string[]`, date/datetime types, full control over
  the function library, ~zero bundle cost.

### Type system

Seven concrete runtime types:

| Type        | Description                          | Example values                |
| ----------- | ------------------------------------ | ----------------------------- |
| `string`    | UTF-8 text                           | `"Alice"`, `""`               |
| `number`    | 64-bit float                         | `42`, `3.14`, `-0.5`          |
| `boolean`   | True / false                         | `true`, `false`               |
| `date`      | Calendar date, no time               | `2024-01-15`                  |
| `datetime`  | Date with time, local timezone       | `2024-01-15T09:32:00`         |
| `null`      | Missing / empty cell                 | empty string in source CSV    |
| `string[]`  | Ordered list of strings              | `["Alice", "Bob"]`            |

Plus `unknown` for cascading from broken upstream columns; this never
appears in user code.

**Column type inference (95% threshold rule).** Each column is scanned at
load time. The first match in the order (`number`, `boolean`, `date`,
`datetime`) wins if ≥95% of non-empty values match; else `string`. The
edge column is always `string[]`. Cells that didn't match are stored as
anomalies on the schema and shown as a ⚠ badge in the schema panel; in
expressions they normalise to `null`. The user can override the inferred
type per column.

**Three-valued logic.** `AND`/`OR`/`NOT` follow SQL truth tables, not naive
null propagation. `IS NULL` and `IS NOT NULL` are designated safe-inspection
operators (always boolean, never null). `NULL` in a `CASE WHEN` is treated
as non-matching, falling through to the next branch.

**No implicit coercion.** Mixed-type ops are caught at type-check time.
JavaScript coercion never leaks into expression results. `CAST(x AS T)`
returns `null` on failure; the evaluator tracks parse failures separately
from source nulls and reports them per `CAST` call site after the
evaluation pass: *"CAST(calls AS NUMBER) failed for 12 rows (examples:
'N/A', 'pending')"*.

**Numeric edge cases.** Division by zero, `NaN`, `Infinity` all normalise
to `null`. No JS special values are observable.

### Grammar (EBNF)

```
expression      = or_expr ;
or_expr         = and_expr { 'OR' and_expr } ;
and_expr        = not_expr { 'AND' not_expr } ;
not_expr        = 'NOT' not_expr | comparison ;
comparison      = additive [ cmp_op additive ]
                | additive 'IS' 'NULL'
                | additive 'IS' 'NOT' 'NULL'
                | additive ['NOT'] 'LIKE' additive ;
cmp_op          = '=' | '!=' | '<>' | '<' | '>' | '<=' | '>=' ;
additive        = multiplicative { ('+' | '-' | '||') multiplicative } ;
multiplicative  = unary { ('*' | '/' | '%') unary } ;
unary           = '-' unary | primary ;
primary         = literal | column_ref | function_call | cast_expr
                | case_expr | '(' expression ')' ;
column_ref      = identifier | '"' dquote_body '"' ;
literal         = string_literal | number_literal | boolean_literal | null_literal ;
function_call   = identifier '(' [ expression { ',' expression } ] ')' ;
cast_expr       = 'CAST' '(' expression 'AS' type_name ')' ;
type_name       = 'TEXT' | 'NUMBER' | 'BOOLEAN' | 'DATE' | 'DATETIME' ;
case_expr       = 'CASE' [ expression ] when_clause+ [ 'ELSE' expression ] 'END' ;
when_clause     = 'WHEN' expression 'THEN' expression ;
identifier      = [A-Za-z_] [A-Za-z0-9_.]* ;
```

Notes:
- Keywords are case-insensitive. A column whose name is also a keyword
  must be quoted: `"date"`, `"null"`.
- Bare identifiers are case-sensitive.
- Quoted identifiers (`"Lines of Code"`) accept any UTF-8; literal `"`
  inside is escaped as `""`.
- `||` is string concatenation, equivalent to `CONCAT(a, b)`.
- `<>` is an alias for `!=`.
- `NOT LIKE` is a first-class operator (not `NOT (a LIKE b)`).
- Simple CASE (`CASE expr WHEN val THEN …`) desugars to searched CASE
  during parsing; the AST has one `CaseExpr` node kind.
- `.` is allowed inside identifiers so `a.owner`, `b.@is_leaf`, and
  `a.SUM(calls)` parse as single tokens (commit `7e5ce23`).

### Function library

| Family    | Functions                                                                              |
| --------- | -------------------------------------------------------------------------------------- |
| String    | `\|\|`, `CONCAT`, `UPPER`, `LOWER`, `TRIM`, `LENGTH`, `SUBSTR`, `REPLACE`, `LIKE`, `NOT LIKE`, `SPLIT` |
| Numeric   | `+ - * / %`, unary `-`, `ABS`, `ROUND`, `FLOOR`, `CEIL`                                |
| Boolean   | `AND`, `OR`, `NOT`, `=`, `!=`, `<>`, `<`, `>`, `<=`, `>=`, `IS NULL`, `IS NOT NULL`, `IF` |
| Null      | `COALESCE`, `NULLIF`                                                                   |
| Array     | `ARRAY_LENGTH`, `ARRAY_CONTAINS`, `ARRAY_JOIN`, `FIRST`, `LAST`, `NTH` (all 1-based)   |
| Date      | `TODAY`, `NOW`, `DATEDIFF` (calendar days), `DATE_ADD` (same-local-time), `DATE_TRUNC` (returns DATE), `CAST` |
| Aggregate | `SUM(col)`, `COUNT(col)`, `AVG(col)`, `MIN(col)`, `MAX(col)`, `MEDIAN(col)`. Only column refs as arguments — see §9. |
| System    | `@is_leaf`, `@depth`, `@child_count`, `@descendant_count`, `@label` (predicates only — derived columns can't see them) |

Detailed semantic notes (precise definitions for the non-obvious
functions):

- **`SPLIT(s, sep)`** — `sep` non-empty (else runtime error → null). No
  whitespace trimming; empty elements preserved. `SPLIT('a;;b', ';')` =
  `['a', '', 'b']`. `SPLIT('', sep)` = `['']`. Null in → null out.
- **`DATEDIFF(a, b)`** — calendar-day difference, not elapsed
  duration. Truncate both operands to local-time calendar dates, subtract.
  `DATEDIFF('2026-04-15T23:59'::dt, '2026-04-14T00:01'::dt)` = 1.
- **`DATE_ADD(d, n)`** — "same local clock time, n calendar days later".
  Adding 1 to `2026-03-28T02:00` gives `2026-03-29T02:00` (not "+24h
  elapsed").
- **`DATE_TRUNC(dt, unit)`** — always returns `date`. `unit` ∈ `'day'`,
  `'month'`, `'year'`. Diverges from many SQL systems where truncating a
  timestamp returns a timestamp; the simplification matches the
  data-analysis context.
- **`NTH` / `FIRST` / `LAST`** — 1-based; return `null` on empty array
  or out-of-bounds index, never throw.
- **`COALESCE`, `IF`, `CASE WHEN`, `AND`, `OR`** — all short-circuiting
  in the natural way. `IF(x IS NOT NULL, LENGTH(x), 0)` is safe.
- **Date ↔ datetime comparisons** — allowed; `date` coerces to local
  midnight for the comparison only. `DATEDIFF` requires both args same
  type.

### Time-varying expressions

Expressions calling `TODAY()` / `NOW()` produce different results on
different days. This is intentional. Rules:

- Results are never cached across sessions.
- A saved `.buda.zip` is a *live view*, not a frozen snapshot —
  formatting rules using `TODAY()` reflect the current date when the file
  is opened. The UI shows a note near any such rule.
- Within one evaluation pass, `TODAY()` and `NOW()` are captured once via
  the `Clock` parameter and reused for all rows.
- The evaluator checks on `visibilitychange` events whether the date has
  changed since the last pass and re-triggers if so. **Polling for
  freshness while foregrounded is an explicit non-goal** — adds complexity
  for marginal benefit in ALAN's interactive session-oriented usage.

### Runtime values (RtDate / RtDatetime)

JavaScript can't distinguish a calendar date from a datetime — both are
`Date` objects. Two tagged wrappers carry the distinction through
evaluation:

```ts
type RtDate     = { _tag: 'd';  ms: number };
type RtDatetime = { _tag: 'dt'; ms: number };
```

All other runtime values are native JS primitives or `string[]`.

### Derived column resolution

Derived columns can reference each other; the dependency graph is built by
collecting `ColumnRef` nodes per expression. `resolve.ts` does Kahn's
topological sort; type inference runs in topological order; evaluation runs
in the same order at query time.

Cycles are reported with the full cycle path:

```
Circular dependency detected: 'full_path' -> 'short_name' -> 'full_path'
Remove one of these references to break the cycle.
```

A draft column (currently in the editor) is included in the schema during
editing — forward references within a single editing session are valid as
long as no cycle forms. A draft with no name has no schema entry and can't
be referenced.

### Examples

```sql
-- Display path
CONCAT(department, ' / ', team, ' / ', name)
-- equivalent: department || ' / ' || team || ' / ' || name

-- Filename without extension
FIRST(SPLIT(LAST(SPLIT(file_path, '/')), '.'))

-- Bucketise
CASE
  WHEN calls > 100 THEN 'high'
  WHEN calls > 10  THEN 'medium'
  ELSE                  'low'
END

-- Nodes touched in the last 30 days (boolean column)
last_commit > DATE_ADD(TODAY(), -30)

-- Stale-node colour rule
CASE
  WHEN DATEDIFF(TODAY(), DATE_TRUNC(last_commit, 'day')) > 180 THEN 'red'
  WHEN DATEDIFF(TODAY(), DATE_TRUNC(last_commit, 'day')) > 90  THEN 'orange'
  ELSE NULL
END
```

---

## 11. Expression-editor autocomplete

The expression editor uses CodeMirror 6 (~110 KB gzip). Considered a
bare textarea + portal popup (would need to re-implement caret measurement,
in-string-literal detection, keyboard nav — CM6 gives all three for free)
and Monaco (~3 MB gzip — overkill for one-line predicates).

`ExprEditor` is used in three places that all share the same component:

- Derived-column editor — Data tab schema panel
- Rule predicate editor — RuleEditor
- Search box — Phase 7 (planned, see ROADMAP)

A `context: EditorContext` prop drives which suggestion sources are active:

| Context             | Columns        | System vars     | Endpoint | Functions | Keywords | Literals |
| ------------------- | -------------- | --------------- | -------- | --------- | -------- | -------- |
| derived-column      | ✓ (topo order) | ✗               | ✗        | ✓         | ✓        | ✗        |
| rule-predicate-node | ✓              | ✓               | ✗        | ✓         | ✓        | ✗        |
| rule-predicate-edge | ✓ (with `a.`/`b.`) | ✓ (with prefix) | ✓ | ✓ | ✓ | ✗ |
| rule-value          | ✗              | ✗               | ✗        | ✗         | ✗        | ✓        |
| search              | ✓              | ✓               | ✗        | ✓         | ✓        | ✗        |

Currently shipped (commit `636fb32`): Phase 1 — column / function / keyword
suggestions in a single flat ordered list, single-word identifier insert
with auto-paren for functions (`SUM` → `SUM(|)`), multi-word keywords
(`IS NULL`, `IS NOT NULL`, `NOT LIKE`) emitted as single entries. Later
phases add grouping with category badges, type-aware ranking, and the
remaining suggestion sources. See [ROADMAP.md](ROADMAP.md).

The autocomplete ranker is exported as a pure function from
`autocompleteSources.ts` so the ranking logic is unit-testable without a
CodeMirror view.

`ExprEditor` accepts `showInlineErrors?: boolean`. RuleEditor passes
`false` because it already shows its own validate-on-blur error message;
duplicate inline errors would be confusing.

---

## 12. Save / load format

Bundle format: a `.buda.zip` containing two files.

### data.csv

One row per leaf node, stable row id + hierarchy + connected:

```
__rowId,level_1,level_2,level_3,connected
r-uuid-1,System A,A.core,A.core.rx,
r-uuid-2,System A,A.core,A.core.tx,r-uuid-7;r-uuid-3
r-uuid-3,System A,A.iface,,
r-uuid-4,System B,B.engine,,
```

- `__rowId` is a stable UUID assigned at row-introduction time. Used as
  `BudaNode.sourceRowId` so layout / collapsed state survives label
  renames and duplicate labels (commit `ab05554`). Without stable ids,
  joining label paths (`"A › Aa › Aa1"`) would have been the identity —
  which breaks when two siblings share a label or when a label is
  renamed.
- The number of `level_*` columns equals the maximum hierarchy depth.
- Intermediate nodes are *implied* by shared level values across rows;
  they don't get their own row.
- `connected` is a semicolon-separated list of target row ids for edges
  originating from this row.
- Node positions live in `buda.json`, not the CSV.

### buda.json (v3 — current)

```json
{
  "version": 3,
  "activeViewId": "v1",
  "schema": { "callerCount": "number" },
  "derivedColumns": [
    { "id": "dc1", "name": "depth", "expression": "ARRAY_LENGTH(SPLIT(path, '/'))" }
  ],
  "views": [
    {
      "id": "v1",
      "name": "Default",
      "projection": {
        "hierarchy": ["level_1", "level_2"],
        "edge_rule": { "type": "column", "col": "connected", "separator": ";" }
      },
      "layout": { "n1": { "x": 100, "y": 200 } },
      "collapsed": ["n5"],
      "viewport": { "x": 0, "y": 0, "zoom": 1.0 },
      "ruleSets": {
        "nodeColour": [{ "id": "r1", "predicate": "calls > 100", "property": "nodeColour", "value": "red" }],
        "nodeSize": [], "nodeVisibility": [],
        "edgeColour": [], "edgeWidth": [], "edgeVisibility": []
      },
      "manualOverrides": { "n3": { "nodeColour": "blue" } }
    }
  ]
}
```

### Earlier versions — auto-migrated on load

- **v1** — flat structure with a single projection, layout, collapsed,
  viewport rather than a views array. Migrated to v3 by wrapping into a
  single-element `views` and synthesising an empty schema and empty rule
  sets.
- **v2** — same `data.csv`; `buda.json` had `version: 2`, `activeViewId`,
  `views[]` without schema overrides, derived columns, ruleSets, or
  manualOverrides. Migrated to v3 by injecting empty fields.

Migration runs in memory at load time; the next save writes v3 unconditionally.
Zod schemas live in [src/loadSave.ts](src/loadSave.ts) and reject malformed
input with a `UserFacingError` that surfaces in the UI as a banner.

### Hardening

`fileLimits.ts` centralises caps for zip size (`MAX_ZIP_BYTES`),
uncompressed JSON / CSV byte counts, and CSV row / column counts. Imports
beyond these limits fail fast with a user-facing error rather than
attempting to decompress unbounded data. `saveGraph` sanitises CSV cells
that begin with `=`, `+`, `-`, `@` to mitigate spreadsheet formula injection.

Cell values, projection definitions, and rule predicates are NOT sanitised
inside expressions — they're never evaluated as anything but ALAN
expressions (no `eval`, no shell-out). The evaluator is a pure interpreter
over a closed AST.

---

## 13. Store, undo / redo, immutability

All persistent / semantic state lives in a single Zustand store
(`src/store.ts`):

- `views: View[]` (per-view: graph, projection, layout, collapsed,
  viewport, ruleSets, manualOverrides)
- `activeViewId: string`
- `rawData: InMemoryDataSource | null`
- `schemaOverrides: Record<string, ExprType>`
- `derivedColumnDefs: DerivedColumnDef[]`

App-level ephemeral state (selection, hover, sidebar widths, hovered rule
id, pendingCsv) is local React state in `App.tsx`.

**Mutations route through `store.mutate(draftFn)`** (Immer
`produceWithPatches`), which records a `[forward, inverse]` patch pair on
the undo stack. `MAX_UNDO_DEPTH = 100`. Cmd+Z / Cmd+Shift+Z (in
`useKeyboard`) call `undo()` / `redo()` which `applyPatches` the appropriate
direction.

Non-undoable operations (`setRawData`, `replaceAll`) skip the patch stack
entirely — reverting a CSV import is not a meaningful UX. `UndoableState` is
a TypeScript type that excludes `rawData` and the stack itself, so patches
only describe semantic graph/view edits.

`resetStoreForTesting()` is exported for `beforeEach` in test files;
without it the singleton store would bleed state between tests.

### "View" vs "Projection" terminology

The code calls the bundle of (projection columns + layout + rules +
overrides) a **View**. The user-facing label is **Projection** (commit
`9d351ac`). Don't rename the type to match the UI label — the label was
chosen to reflect the user's mental model ("what's my current data
projection?"), but internally a View is also a viewport, a layout, and a
rule set; "View" captures all of that. The mismatch is paid for by a single
section in [USER_MANUAL.md](USER_MANUAL.md).

---

## 14. Testing

Every feature or fix ships with tests in the same commit. The stack:

| What to test                                                  | Tool                                | Notes                                                                |
| ------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------- |
| Pure functions (`graph.ts`, `projection.ts`, `visibility.ts`) | Vitest                              | No DOM, runs in Node, fast                                           |
| Algorithms with edge cases                                    | fast-check                          | Property-based; finds what hand-written tests miss                   |
| Renderer structure (which elements exist, which classes)      | Vitest + Cytoscape headless         | `headless: true`, no browser                                         |
| Renderer equals a fresh visible state after any history       | fast-check + Cytoscape headless     | [src/renderer.diff.test.ts](src/renderer.diff.test.ts): random toggles, selections, style changes and edits; element-by-element comparison |
| How much the renderer writes                                  | Vitest + Cytoscape headless + `countMutations` | [src/renderer.work.test.ts](src/renderer.work.test.ts): exact mutation counts. Assert work, not time — timings belong to `bench/` |
| Which interactions run the style pass                         | Vitest + jsdom + `MockCy`; fast-check for the memo | [src/App.test.tsx](src/App.test.tsx) ▸ "the style pass runs only when one of its inputs changed" (a pass creates new rule-hidden sets, so their identity across `renderGraph` calls says whether one ran; React commits are counted with a `Profiler`), [src/pipeline.test.ts](src/pipeline.test.ts) ▸ `createStylePipelineMemo` |
| How much of the data table renders                           | Vitest + jsdom; counted rows                   | [src/TableView.test.tsx](src/TableView.test.tsx) ▸ "how much renders": row objects count their own reads, the row list counts its walks. [src/App.table.test.tsx](src/App.table.test.tsx): which interactions change which of the table's props |
| Where nodes are placed, and what the canvas does about it     | Vitest (+ fast-check); Cytoscape headless      | [src/packLayout.test.ts](src/packLayout.test.ts): the packing — no overlap, label order, independence from input order. [src/packedLayout.test.ts](src/packedLayout.test.ts): which graphs are packed, grab lock, the toggled box held in place, `fitToContent` |
| React / Cytoscape event wiring                                | Vitest + jsdom + `MockCy`           | Stateful Cy stub at [src/test-utils/mockCy.ts](src/test-utils/mockCy.ts) |
| Expression editor + autocomplete                              | Vitest + jsdom + CodeMirror driver  | [src/test-utils/cmDriver.ts](src/test-utils/cmDriver.ts)             |
| Interaction requiring real browser timing                     | Playwright (not yet set up)         | Only for cases the above can't cover                                 |
| Performance in a real browser                                 | Playwright + Chromium, `bench/`     | Run by hand against a production build; never in CI. See [bench/README.md](bench/README.md) |

Run before every commit:

```sh
npm test                 # whole suite
npm run test:coverage    # coverage gate (scoped layers in vite.config.ts)
npm run lint
npm run build
```

A failing test or coverage gate is a build break. The lint gate is
strict — unused expressions and `react-hooks/exhaustive-deps` violations
are real bugs in this codebase, not style noise.

The four App-level tests use `vi.mock("./renderer", () => ({ initCytoscape: () => mockCy, renderGraph: vi.fn(), applyRuleHighlight: vi.fn() }))` so renderer
calls become assertable spies and `mockCy` provides a stateful Cytoscape stand-in
for event wiring.

Expressing tests as semantic assertions (`role`, `aria-*`, `data-testid`,
visible text) rather than spacing values is what made the Pass 5 density
sweep possible without test changes — every padding/margin tweak passed the
suite as written. Continue that pattern.

---

## 15. Commit workflow

When the user asks an agent to "commit", the workflow is:

1. Run `npm test`. If any test fails, fix the failure before committing.
2. Run `npm run test:coverage`. If coverage fails, either add the missing
   tests or explain why the changed files should be excluded.
3. Run `npm run lint`. Fix any errors.
4. Run `npm run build`. Fix any errors.
5. Stage *specific* changed files (avoid `git add -A` unless you've
   confirmed there are no unintended files). Never commit generated
   `coverage/` output.
6. Write the commit message:
   - **Title** — terse, verb-first, prefixed with a gitmoji
     (https://gitmoji.dev/). Derived from the work done, not a restatement
     of the user's prompt.
     Examples: `✨ Add projection panel`,
     `🐛 Fix connect button visibility during drag`,
     `♻️ Decompose App.tsx into focused hooks`.
   - **Body** — explains *why* things were implemented the way they
     were: alternatives that didn't work, constraints encountered,
     design decisions that aren't obvious from the diff.
     **The body is the most important part** — future agents and
     contributors rely on it. Many of the cross-references in this
     document point at commits, not files, for that reason.

Do NOT skip hooks (`--no-verify`) or bypass signing
(`--no-gpg-sign`) unless the user explicitly asks for it.

Tests committed separately from features are a smell. If you're writing a
"feature" commit and a separate "add tests" commit, merge them.

Both `CLAUDE.md` and `AGENTS.md` are auto-loaded by the respective agent
runtimes (Claude Code, Codex). They point at this section.

---

## 16. Anti-patterns

- **Bidirectional Cytoscape ↔ React state** — adding `cy.on("select", ...)`
  / `cy.on("unselect", ...)` listeners that write to `appState`. Closes a
  loop with the renderer's programmatic `.select()` calls and produces
  bounce-back bugs. See §3.
- **Reaching for `cy.elements().unselect()` to drive app state** — write
  to `appState.selected` instead. The renderer will sync.
- **Module-level mutable state** — caused React StrictMode
  double-increment bugs in the early `nextId`. Keep mutable state inside
  `Graph` or React state / refs / the Zustand store.
- **Treating labels as stable identity** — row-backed nodes use
  `sourceRowId` for persistence. Do not introduce features that key saved
  state or projection reconciliation off display labels alone.
- **Untested error paths** — `loadGraph` can receive malformed files. All
  external input fails loudly with a user-visible message via
  `UserFacingError`, never a silent `console.error`.
- **Raw hex in components** — every colour goes through a semantic token
  in `index.css` ([DESIGN.md §2](DESIGN.md#2-visual-language)). The only
  exceptions are the canvas-side constants in `styling.ts` (Cytoscape can't
  read CSS variables) and the 16-token graph palette.
- **Per-row warning emission for predicate errors** — locks the React
  render cycle on realistic-sized graphs. Batch one warning per rule per
  pass. See `ruleEval.ts`.
- **Looking a canonical id up in Cytoscape and assuming it is there** —
  Cytoscape holds visible elements only. `cy.getElementById(id)` is empty
  for anything hidden. If you need a position, a parent or a selection
  flag for an arbitrary node, read the canonical graph / `appState`; if
  you need what is on the canvas, iterate Cytoscape. See §5 ▸
  "Visible-only rendering".
- **Hiding with `display: none`** — do not keep an element resident and
  hide it with a style. Leave it out of the VisibleGraph.
- **Writing to Cytoscape "to be sure"** — re-applying an attribute that
  did not change is how one toggle came to cost 130,000 writes. Every
  write in `applyVisibleDelta` is guarded by a comparison with the
  record. If you add an attribute to `VisibleNode` / `VisibleEdge`, add
  it to `sameVisibleNode` / `sameVisibleEdge` and write it only on
  change; a work-counter test will tell you if you did not.
- **Asserting timings in CI** — assert mutation counts instead.
- **Writing positions to the graph on a large graph** — its layout is
  derived on every render (§5 ▸ "Where nodes are placed"). A stored
  position is never read there, and writing one re-runs the style pass.
- **`fit: true` on an animated Cytoscape layout** — it mis-measures
  nested compounds. Frame with `fitToContent` on `layoutstop`.
- **Checking a large-graph feature only on a saved session** — the
  timing harness loads sessions with positions of its own, which is how
  a 10,000-row CSV import that showed an empty canvas went unnoticed.
  `bench/features.mjs` now imports the 10k sample through the dialog.
- **Putting the style pass back on the `appState` path** — calling
  `runStylePipeline` from an effect that depends on `appState`, or
  setting `ruleStats` / the pipeline version after every render, brings
  back seconds per toggle on a large graph. Go through the memo
  (§5 ▸ "When the style pass runs").
- **Mutating a pipeline input in place** — the memo compares identities;
  an in-place edit is invisible to it.
- **Unstable props on `TableView` or on its rows** — an inline callback,
  a `new Set(...)` or a rebuilt array in the JSX defeats the memo and
  re-renders more than 100,000 cells per interaction on a large import, with no
  visible symptom on a small one. `App.table.test.tsx` and the work
  counters in `TableView.test.tsx` fail if you do (§3 ▸ "What the data
  table renders").
- **Reaching for `edge.source` / `edge.target`** — `BudaEdge` has `a` /
  `b`. The translation to Cytoscape's `source` / `target` happens
  *only* in `renderer.ts`. Reading `.source` / `.target` outside that file
  is a bug.

---

## 17. Decision log

The following decisions are load-bearing — changing any of them touches
multiple files and likely several invariants. Recorded so future readers
know they were considered, not accidental.

### State management — Zustand + Immer (commit `c16bb1f`)

Chosen over Redux Toolkit (heavier, more ceremony for a single-store app)
and pure `useState` (would force prop-drilling through the component tree
or a custom event bus). Immer's `produceWithPatches` gives undo/redo
near-free; the alternative (snapshot-and-restore on the whole state) was
expensive at the granularity we wanted.

### Undo/redo — patch-based, not snapshot-based

Patches scale with edit size, not state size. A 100-deep stack costs
roughly the same regardless of how big each view's graph is.

### MEDIAN — exact sort, not approximate (commit `0506df6`)

Simple, correct, zero approximation error. Switch trigger: any single
subtree exceeds 10 000 leaves (Phase 6 — see ROADMAP). Until then, the
console warning fires and the sort still runs.

### Colour distance — CIEDE2000, precomputed at startup (commit `c0d6814`)

Used for the heterogeneous lifted-edge stripe pair. CIE76 / CIE94 produce
visibly worse pairs at the saturated end of the palette. Computing at
startup is cheap (16×16=256 entries) and avoids per-render distance
calculations.

### Volatile cache strategy (`runtimeRenderState`) — Map, cleared each pass

A `Map<elementId, CachedStyle>` populated by `runStylePipeline` and read by
`renderGraph`. Cleared at the start of each pipeline pass so orphaned
overrides (from deleted nodes) GC themselves naturally. Not stored in the
canonical graph because it's purely a render-layer optimisation; not
stored in Cytoscape because Cytoscape isn't the source of truth.

### Data table memoised, not windowed

After the style pass was taken off the toggle path, rendering the table
was the largest part of what remained in React: 97 ms of a 502 ms toggle
on the 10k sample (9,065 rows), every row and cell, although a toggle
changes nothing the table shows.

- **Memoise the table and its rows** — chosen. No row renders unless its
  own props change; the DOM, the column widths and the scroll behaviour
  are exactly what they were. On the 10k sample a toggle went from
  359 to 238 ms p50 and React's share from 105 to under 4 ms
  ([bench/RESULTS.md §12](bench/RESULTS.md)).
- **Window the rows** (render only those in view) — not done, on
  purpose. It would not make a toggle faster than the memo already does;
  what it would buy is the cost of mounting the table once per import
  and the memory of that many cells. What it would cost is visible:
  the table uses automatic column widths, which would change as rows
  scroll in unless the layout is fixed; browser find-in-page would stop
  finding rows that are not rendered; and the table has no scroll
  container of its own — it sits in the left panel's single scroll,
  above Projection and Rules — so windowing would have to follow that
  panel's scroll. Those are design decisions (DESIGN.md), not a
  performance patch. Worth revisiting together with where a
  9,000-row table should live in that panel.
### Large graphs are laid out by the app, from what is visible

Found by importing the 10k sample through the dialog instead of loading
it as a session: the canvas was empty, and stayed empty after Layout ▾.

- **Lay out the whole hierarchy once at import** — tried first. Tidy on
  a small graph, unusable on a large one: 24,000 × 37,000 px for 10,000
  nodes, because every container reserves room for everything in it.
- **Draw a collapsed container at the size of its contents** (a zoomable
  treemap) — would make the once-only packing readable, but labels are
  in model units and vanish at the zoom needed to see the whole; it also
  changes how a collapsed box looks on every graph.
- **Run the layout engine on every expand** — slower, not deterministic
  for `cose`, and it writes positions to the graph.
- **Derive a nested grid from the visible graph on every render** —
  chosen, for graphs over the overview budget. Compact at every state,
  deterministic, no engine, nothing written to the graph. The price is
  that positions cannot be edited there: no drag, no Layout menu. ALAN
  is an explorer first; under the budget, where arranging by hand is
  practical, nothing changed.

Open: the viewport after a toggle is held on the toggled box, not
re-framed, so a large container opens partly off screen. Sorting is by
label only. Both are easy to change and were left as the quiet default.

Labels are drawn below their box and are often wider than it (module
and file names). The packing leaves each box the width of its label,
estimated from its length, and centres the box over it. Without that,
Cytoscape — which sizes a container around its children's labels too —
grows a container over its neighbour; found on the first real graph
tried after the vscode sample (xdyn, a module called
`boost_program_options_descriptions`).

### Style pass memoised on its own inputs

The pass used to share one React effect, and one dependency list, with
`renderGraph`, so it ran whenever `appState` changed. Considered:

- **Two effects, the second reading the first's result from a ref** (the
  prototype measured in bench/RESULTS.md §8). Works, but correctness then
  rests on two dependency lists staying in step and on effect order.
- **`useMemo` around the pass.** It writes a module-level map; a render
  that React discards would leave that map describing a state that was
  never committed.
- **One effect, and a memo that owns the comparison** — chosen. The
  effect and its dependency list are unchanged; `createStylePipelineMemo`
  is a plain function with its own tests; and the shared-map hazard is
  handled in one place by the pass counter.

Not done: making the pass itself cheaper or incremental. It is still
super-linear, and it still runs in full on first render and on every
edit (§5 ▸ "When the style pass runs").

### Edge-context lexer syntax — `a.col` / `b.col` (commit `7e5ce23`)

Allowed `.` inside identifiers so the prefix names are single tokens. The
alternative (operator parsing of `.`) would have introduced a precedence
ambiguity with arithmetic. Endpoint prefixes are the only place `.` appears
in valid expressions today; if generic `.`-paths are ever needed, the
ambiguity gets revisited.

### Heterogeneous lifted-edge rendering (commit `a863ac5`)

When the canonical edges underneath a single lifted edge disagree on colour
or width, Cytoscape can't render multiple line styles on one edge. The
chosen approach: paint two parallel "stripe" edges in the most distinct
palette pair (CIEDE2000) and stamp a `⚠ N` badge on the primary. Tested
visually; alternatives (single neutral colour + tooltip) lost too much
information.

### Master-detail rule editing — in-place, no modal (commit `9d351ac`)

A rule edit replaces the rule list inside the same panel section. The
SectionHeader stays mounted so the section anchor persists. Reasoning: a
modal would be wrong for "edit a single line of structured data";
in-place keeps the user oriented in the pipeline they're editing.

### Tabs in the inspector (commit `0e2130c`)

Hidden rather than disabled when empty (no numeric columns → no Aggregates
tab; no rules → no Trace tab). Hiding keeps the strip honest — every
visible tab promises content. Active tab falls back to "Data" when the
previously-selected tab becomes hidden.

### Visible-only rendering

Cytoscape used to hold the whole canonical graph with most of it hidden.
One toggle then cost time proportional to the graph, not to the screen:
in Chromium, the same 140 visible nodes and 460 edges took 0.13 s per
toggle over a 340-node graph and 3.9 s over a 10,140-node one
([bench/BASELINE.md](bench/BASELINE.md)). Alternatives considered:

- *Keep everything resident, write less* (skip unchanged style writes).
  Cheaper to build, but Cytoscape's own per-element work — style
  application, bounds, hit testing, the element count itself — still
  scales with the hidden graph, and the first render still inserts
  everything (it did not finish in ten minutes at 100k nodes).
- *A different renderer.* Out of scope, and the measurements say
  Cytoscape copes with the visible sizes ALAN needs.
- *Visible elements only (chosen).* The canonical layer already held
  everything that must survive; the work was to stop the few places that
  read hidden state back out of Cytoscape (§5).

The collapsed-box position rule (`displayPosition`) and the rigid move of
hidden subtrees (`moveDisplayedNodes`) follow from it: with hidden nodes
absent from Cytoscape, both had to be defined on canonical state.

### Incremental reconciliation against a retained visible graph

Visible-only rendering made the cost follow the canvas. It still
re-applied every attribute of every visible element on every render,
hover and selection included. The renderer now keeps the last visible
graph and applies the difference (§5 ▸ "Incremental reconciliation").

- *Diff against Cytoscape itself* (read each attribute back and compare)
  was rejected: reads are cheaper than writes but still one per attribute
  per element, bypass styles cannot be read back cleanly, and it keeps
  Cytoscape in the role of a store.
- *Diff two plain values (chosen).* `VisibleGraph` is data, so the
  comparison is a pure function that is tested without Cytoscape, and the
  delta it yields is a value another producer could supply.
- The cost of retaining state is the risk of the record and the canvas
  drifting apart. Three things contain it: nothing but the renderer
  mutates elements (§2); the two things Cytoscape changes on its own are
  handled explicitly; and every render counts the canvas and rebuilds it
  if the count or an id does not match. The differential test replays
  thousands of random histories and never reaches that rebuild.

### Hover highlight kept separate from `renderGraph` (commit `1333535`)

Pipeline re-runs are not free; running the full reconcile diff on every
mouse move would be wasteful. More importantly: a pipeline re-run during
hover must NOT clear the highlight class, so the two render paths are
intentionally orthogonal. A renderer test pins this contract.

### Pass 1–5 chrome redesign (commits `0ced90f`, `0e2130c`, `1333535`, `989833c`, `4c69037`)

Five sequential structural / density passes shaped the current chrome.
Pass 1 unified the left panel from Data/Graph tabs into a single Data →
Projection → Rules pipeline. Pass 2 turned the middle panel into the
selection-context anchor (header + tabs + selection bar). Pass 3 made
rules debuggable (matches counter, overridden ◆, hover highlight, applied
vs overridden trace). Pass 4 promoted the header to a product wordmark.
Pass 5 tightened spacing across all chrome and migrated the remaining
hex colours to semantic tokens. See [DESIGN.md](DESIGN.md) ▸ "Pass
history" for the user-facing rationale.
