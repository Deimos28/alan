# ALAN — Roadmap

What's shipped, what's next, what's deliberately deferred. Phases are
ordered by dependency, not by size. See [DEVELOPPER.md](DEVELOPPER.md)
for the architecture that backs the order, and the commit history for
the detailed *why* behind each shipped item.

---

## Table of contents

1. [Status overview](#1-status-overview)
2. [Shipped](#2-shipped)
3. [In flight / next](#3-in-flight--next)
4. [Phase 4 — DuckDB as data backend](#4-phase-4--duckdb-as-data-backend)
5. [Phase 5+ — advanced import](#5-phase-5--advanced-import)
6. [Phase 6 — scale](#6-phase-6--scale)
7. [Phase 7 — search and authoring polish](#7-phase-7--search-and-authoring-polish)
8. [Known limitations](#8-known-limitations)
9. [Domain invariants](#9-domain-invariants)
10. [Test fixtures](#10-test-fixtures)
11. [Design notes — deferred or on hold](#11-design-notes--deferred-or-on-hold)
12. [Open questions](#12-open-questions)
13. [Out of scope](#13-out-of-scope)

---

## 1. Status overview

ALAN is a single-page React app at ~1.25 MB minified / 391 KB gzipped.
1176 tests pass; coverage is ~95% statements / ~97% lines.

The core product is **shipped and stable**: import CSV, edit data
inline, build hierarchies and edges via projection, write per-view
formatting rules over a SQL-flavoured expression language, save / load
the session as a single `.buda.zip`. Five sequential UX passes (commits
`0ced90f` → `4c69037`) shaped the current chrome — see
[DESIGN.md §7](DESIGN.md#7-pass-history--how-the-chrome-got-here).

What's *not* shipped: DuckDB-backed data sources for genuinely large
tables, the autocomplete grouping / type-aware ranking phases, the
search box (Phase 7), and the scale work for very large graphs (Phase
6). These have explicit decisions to make before they get built.

---

## 2. Shipped

### Phase 0 — Foundations

- **0-A** — styling type system, v3 schema, BudaNode.color removed
  (commit `3e96064`).
- **0-B** — Zustand store, Immer undo/redo, Cmd+Z / Cmd+Shift+Z
  (commit `c16bb1f`).
- **0.1** — App.tsx decomposed into focused hooks (`useSelection`,
  `useDragDrop`, `useKeyboard`) — commit `06c8cee`.
- **0.2** — stable row identity (UUID per row, propagated to
  `BudaNode.sourceRowId`), commit `ab05554`.
- **0.3** — schema validation on load (Zod, `UserFacingError` boundary,
  user-readable banner), commit `27f9386`.
- **0.4** — lint gate clean.
- **0.5** — import / export hardening: size guards, sanitised CSV
  cells (formula injection mitigation), worker fallback for CSV parse,
  delayed object URL revocation. Commits `fd355c0`, `b7dfa62`,
  `1e58a88`, `57d7734`, `57fb0c5`, `08e9f14`, `ff03a66`, `a119436`,
  `d67e78c`.

### Phase 1 — Quick UX wins

- Delete a link with the Delete key (commit `b529e30`).
- Group selected nodes into a parent (originally via right-click,
  commit `2c0c46e`; later promoted to a status-bar button when the
  context menu was removed).
- Sidebar tree section renamed (commit `3dba00e`).
- Virtual root node UI with a `+` to add a top-level node (commit
  `ec38618`).
- Space bar collapse / expand.

### Phase 2 — Data source / views split

- Initial Data / Views tab split (commit `a813c17`).
- Multiple views per graph, full per-view independence (commit
  `a08ec5a`). Save format v2.
- Direct CSV import without zip wrapper (commit `f997a95`).

### Phase 3 — Editable data

- Inline cell editing (commit `a663eca`).
- Add / delete rows (commit `831b461`).
- Add / rename / delete columns (commit `6f58361`).
- Table editing also works for derived (non-CSV) graphs (commit
  `91964d9`).

### Phase 4 — Rule-based styling and the expression language

- **Phase 4.1** — InMemoryDataSource / DataSource type scaffolding
  (commit `9fbdceb`).
- **Phase A** — expression language AST, Pratt parser, unparser
  (commit `dc4aca6`).
- **Phase B** — type system + inferencer + type-checker (commit
  `13bc9a4`).
- **Phase C** — evaluator with three-valued logic, RtDate / RtDatetime
  (commit `adeaa69`).
- **Phase D** — derived column dependency resolution + cycle detection
  (Phase D commit).
- **Phase E** — expression editor, schema panel with type pills,
  derived columns pipeline.
- **Rule evaluator** — last-match-wins, @-system-vars, batched
  per-rule warnings, manual override precedence (commit `6d6521f`).
- **Aggregation engine** — bottom-up rollup with SUM/COUNT/AVG/MIN/MAX/
  MEDIAN + system variables (commit `0506df6`).
- **Render pipeline integration** — Step 4 style → Step 5 cull → Step 6
  lift → Step 7 render (commit `bf1683a`).
- **Rule editing UI** — RulesPanel + RuleEditor + NodeInspector +
  three-panel layout (commit `aa1b9d2`).
- v3 schema with rule sets and manual overrides per view.

### Phase 5 — Edge rules and inspector polish

- **Edge context** — `a.col` / `b.col` prefixed env (commit `debc965`).
- **evaluateEdgeRuleSet** — symmetric f(a,b) OR f(b,a) with SQL 3VL
  (commit `3ef9bfa`).
- **Lexer extension** — `.` allowed inside identifiers (commit
  `7e5ce23`).
- **Edge pipeline** — colour / width / visibility evaluated per edge
  (commit `351f94a`).
- **Renderer integration** — runtimeRenderState drives edge styling
  (commit `b5ec1af`).
- **Lifted edge style inheritance** — homogeneous case (commit
  `91b4862`), heterogeneous stripe pair + ⚠ N badge (commit `a863ac5`).
- **CIEDE2000 palette colour distance** — precomputed 16×16 lookup
  (commit `c0d6814`).
- **Edge rules authorable in UI** (commit `276c1c5`).
- **EdgeInspector** — middle-panel inspector for selected edges
  (commit `6e4b9f4`).
- **Rule trace panel** — per-element trace on node + edge inspectors
  (commit `423008e`).
- **Predicate autocomplete on CodeMirror 6** — Phase 1 of the
  autocomplete spec: column / function / keyword suggestions in a
  flat ordered list (commit `636fb32`).
- **Search box** — status-bar input with name (substring) and
  expression (DSL) modes; matches replace selection; "Use as rule"
  promotes the predicate into a new nodeColour rule. Adds the
  `@label` system variable (`SYSTEM_VARS_SCHEMA`) so the canonical
  name-search expression `LOWER(@label) LIKE '%…%'` round-trips.
- **Auto-layout** — status-bar `Layout ▾` dropdown exposing Cytoscape's
  built-in layouts (`cose`, `breadthfirst`, `circle`, `concentric`,
  `grid`, `random`). Selection-aware: applies to the selected nodes
  when there's a selection, otherwise to the whole graph. After
  `layoutstop`, App.tsx reads the new positions out of Cy and
  persists them via `setGraph` — the third controlled Cy → Layer 2
  read-back path (alongside drag-end and selection batching).

### Stage / Pass — chrome redesigns

- **Stage 1** — clean canvas: single-shape nodes with near-white
  fills, edges without arrowheads, labels below the node (commits
  `28d291a`, `8ad78e9`, `5d70524`).
- **Stage 2** — four-tier button system applied across the app
  (commit `39db92b`).
- **Stage 3** — inspector surfaces RULE TRACE at top, @-prefixed
  fields renamed (commit `f90a04b`).
- **Stage 4a** — edges are undirected in storage too (commit
  `44a71ff`).
- **Stage 4b** — Visual Leaves Only: solve the compound-graph hairball
  (commit `004a89a`). Followed by the
  parent-edge-disappearing fix (commit `d1612d9`).
- **Pass 1** — Unify the left panel into a single Data → Projection →
  Rules pipeline (commit `0ced90f`).
- **Pass 2** — Anchor the middle panel as the selection-context
  column (commit `0e2130c`).
- **Pass 3** — Make rules debuggable: matches counter, overridden ◆,
  hover halo, applied-vs-overridden trace (commit `1333535`).
- **Pass 4** — Promote the header to a product wordmark (commit
  `989833c`).
- **Pass 5** — Density polish across all chrome (commit `4c69037`).

---

## 3. In flight / next

### Expression-editor autocomplete — Phases 2-5

Phase 1 ships (column / function / keyword in a single flat list with
auto-paren for functions and multi-word keyword fluency). Remaining
phases:

- **Phase 2** — Categorisation and badges. Group suggestions by
  category (Columns / System variables / Endpoint / Functions /
  Keywords / Literals); show a small coloured-pill badge per category;
  add a documentation panel for the highlighted suggestion (signature,
  description, examples).
- **Phase 3** — Type-aware ranking. Compute the expected type at the
  caret position from the surrounding AST; promote type-matching
  suggestions inside each group; subsequence fuzzy matching.
- **Phase 4** — Context-specific sources. System variables in
  predicate contexts; `a.` / `b.` endpoint prefixes in edge-rule
  contexts; literal palette tokens in rule-value contexts; topological
  ordering for derived-column suggestions.
- **Phase 5** — Polish. Examples in the documentation panel;
  context-sensitive keyword filtering (`WHEN` only after `CASE`, `AS`
  only after `CAST(`); colour swatches for palette literal
  suggestions.

The autocomplete ranker is already a pure function exported from
[autocompleteSources.ts](src/expr/autocompleteSources.ts), so phases
2-4 can be unit-tested without spinning up a CodeMirror view.

---

## 4. Phase 4 — DuckDB as data backend

Replaces the in-memory CSV table with DuckDB WASM. Enables:

- **Derived columns as SQL expressions** stored in the data source
  definition. Today's bespoke expression language stays — DuckDB
  doesn't replace it; it backs the *table* below it.
- **Larger datasets.** DuckDB handles tables that are impractical as
  plain JS arrays.
- **SQL edge rules.** Define connectivity as a SQL query rather than
  a single column reference. Currently edges come from one column with
  a separator.

### Decision to make first

DuckDB WASM (~6 MB gzipped) significantly increases bundle size, which
is already large (~1.25 MB / 391 KB gzipped). Three options:

1. **Code-split DuckDB.** Lazy-load it only when a data source is
   opened. Zero cost for users who just open `.buda.zip` files; modest
   first-load cost for analytical sessions.
2. **Accept the size.** ALAN is an internal tool; startup latency is
   acceptable.
3. **Local sidecar.** Thin Node / Python server, DuckDB runs natively.
   Changes the deployment model significantly — single-file
   distribution stops being possible.

The single-file distribution is currently a hard requirement (see
[DEVELOPPER.md §10](DEVELOPPER.md#10-expression-language) — it's why
the bespoke evaluator exists). Option 3 is therefore deferred unless a
user demand emerges. The choice between 1 and 2 should be made before
any DuckDB code lands.

### 4.1 — DuckDB WASM integration

- Replace `RawData.rows: Record<string, string>[]` with a DuckDB
  table reference. The `DataSource` union already has a `DuckDB`
  branch (commit `9fbdceb`); fill it in.
- `buildGraphFromProjection` becomes a SQL query against DuckDB.
- Derived columns stored as SQL expressions in the data source
  definition.

Compatibility with the bespoke language: derived columns continue to
use the ALAN expression language at the rule / predicate layer;
DuckDB's SQL is only used at the data layer. The two languages don't
need to interoperate inside a single expression.

---

## 5. Phase 5+ — advanced import

Most of Phase 5 (edge rules + lifted edges + inspector trace) is
shipped. The remaining items are about richer connectors:

- **SQL connector** — connection string + query, snapshot stored at
  import time.
- **Repo crawler** — `analyze_repo.py` pipeline (Python AST + pyan3
  call graph), produces a flat table ingested via the CSV path.
- **Complex edge rules** — path expressions, transitive closure, cross-
  table joins. Likely implemented on top of DuckDB after Phase 4.
- **Multiple data sources per graph** — join two CSVs.
- **Zip import** — JSON + bundled data files (multi-file source bundle,
  not the existing `.buda.zip` save).

---

## 6. Phase 6 — scale

Only triggered if real usage reveals a bottleneck. The trigger is
**any single subtree exceeding 10 000 leaves** in `MEDIAN`, which fires
a `console.warn` today. Until that fires repeatedly:

- **Visible-only rendering — shipped.** Cytoscape holds the visible
  graph and nothing else; hidden nodes and edges are not resident
  ([DEVELOPPER.md §5](DEVELOPPER.md#5-render-pipeline) ▸ "Visible-only
  rendering"). This is culling by *visibility* (collapse and rule
  state). Measurements: [bench/RESULTS.md](bench/RESULTS.md).
- **Style pass skipped when its inputs did not change — shipped.**
  Expanding, collapsing, selecting and hovering re-render from the styles
  already computed
  ([DEVELOPPER.md §5](DEVELOPPER.md#5-render-pipeline) ▸ "When the style
  pass runs").
- **A cheaper style pass** — the pass still runs in full on first render
  and on every edit, and grows faster than linearly. Find out why, then
  consider evaluating only what an edit can affect, and keeping
  positions out of its inputs so a drag does not trigger it.
- **Viewport culling** — additionally load only nodes within the visible
  viewport plus a margin. Same pattern as map tile engines. Not needed
  at the visible sizes measured so far; the canonical graph stays
  complete in JS and only Layer 3 is culled.
- **Server-side graph** — move Layer 2 to a backend; browser holds
  only the current viewport's worth of nodes. Streaming graph
  operations.
- **Rust / WASM graph operations** — compile traversal, edge lifting,
  pivot computation to WASM. Same binary for browser (WASM) and server
  (native), eliminating logic divergence. Worth pursuing once graph
  operations are well-understood and performance is measured.
- **t-digest for MEDIAN** — replaces the exact sort once the 10 000
  threshold becomes routine. Approximate but constant-memory.
- **Multi-user** — JSON file as a CRDT, or operational transforms over
  the VCS commit model. Each user works on a branch; merging resolves
  layout conflicts.

These extensions are all back-compatible with the three-layer
architecture (see [DEVELOPPER.md §2](DEVELOPPER.md#2-three-layer-architecture)).
Layer 1 / Layer 2 / Layer 3 separation is exactly what makes them
possible.

---

## 7. Phase 7 — authoring polish

- **Better authoring affordances** — autocomplete polish (§3 above),
  rule library / templates, rule grouping into named sets.
- **Search-box autocomplete** — the search input doesn't use
  CodeMirror today (it's a plain `<input>`); when expression mode
  matures, swap to `ExprEditor` with `context: "search"` so the same
  type-aware completion lands there. The autocomplete-context table
  in
  [DEVELOPPER.md §11](DEVELOPPER.md#11-expression-editor-autocomplete)
  already describes the search source mix.
<!-- The canvas right-click context menu was removed; its actions
     migrated to the bottom status-bar action group (Add node uses
     Cmd/Ctrl-click; Group into parent is a status-bar Button visible
     when canGroupSelectedNodes is true). No follow-up work here. -->

---

## 8. Known limitations

| Limitation                                                  | Where                              | Mitigated by                                    |
| ----------------------------------------------------------- | ---------------------------------- | ----------------------------------------------- |
| Bundle size ~1.25 MB minified / 391 KB gzipped              | build output                       | Code-split DuckDB (Phase 4) is the next big win |
| No undo/redo across CSV imports (intentional)               | `store.ts`                         | By design; revert via Load                      |
| Interaction tests requiring real browser timing             | App / Phase4 tests                 | MockCy covers most cases. `bench/features.mjs` drives the main features with real input in Chromium, by hand, not in CI |
| The style pipeline is super-linear in the graph (2.7 s per pass on a 10k-node import, 13.5 s at 30k, 199 s at 100k) and runs in full on first render and on every edit of the graph, the data or a rule — including a node drag, since positions live in the graph | `pipeline.ts`, `aggregate.ts`       | Partly. Expand, collapse, selection and hover no longer run it (3.7 s → 0.36 s per toggle on the 10k sample; [DEVELOPPER.md §5](DEVELOPPER.md#5-render-pipeline) ▸ "When the style pass runs", [bench/RESULTS.md §11](bench/RESULTS.md)). The pass itself is untouched and its growth was not investigated |
| The data table keeps every row and cell in the DOM (more than 100,000 cells on 9,065 rows): mounting it is paid once per import, and it sits in the left panel's single scroll above Projection and Rules | `TableView.tsx`                    | Partly. The table and its rows are memoised, so expand, collapse and hover no longer render it and a selection renders only the rows concerned ([DEVELOPPER.md §3](DEVELOPPER.md) ▸ "What the data table renders"). Windowing is not done: it changes column widths, find-in-page and scrolling, which are design decisions |
| Drawing cost grows with what is visible (164 ms for 1,005 nodes / 5,000 edges on a software canvas) | Cytoscape canvas renderer          | Large imports open collapsed; semantic zoom / expansion budgets are not built |
| Canvas does not differentiate rule-driven from manual-override fills | renderer.ts                | Inspector ◆ + tree row ◆ are the single source today; canvas-level differentiator possible later |
| `MEDIAN` exact-sort on > 10 000 leaves                      | `aggregate.ts`                     | `console.warn`; t-digest is the Phase 6 plan    |
| No real `:hover` state on canvas nodes                      | `renderer.ts`                      | Cytoscape doesn't support `:hover` as a state pseudo-class. If needed: wire `cy.on("mouseover" / "mouseout")` to add / remove a `cy-hover` class, then style `node.cy-hover` (mirrors the existing `node.tree-hovered` pattern). |
| No drop-zone visual feedback when reordering rules          | `RulesPanel.tsx`                   | Drag handle is hover-revealed; could add a drop indicator if the workflow gets heavier |
| Single-line predicate editor                                | `ExprEditor.tsx`                   | CM6 supports multi-line; UI doesn't expose it yet |
| No "duplicate projection" affordance — Add Projection is blank-only | `App.tsx` `handleAddBlankView` | Intentional — duplicating a styled view is rarely what users want; can be added if usage shifts |

---

## 9. Domain invariants

These are always-on rules. They are not stage-specific; they apply now
and apply forever (or at least until the rule is consciously revisited
in a commit body).

- **Edges are non-directional.** ALAN has no source / target semantics.
  No arrowheads on canvas, no source→target language in chrome or copy.
  A rendered edge represents a connection, not a directed relationship.
  Storage uses `{ a, b }`; predicates evaluate symmetrically. See
  [DEVELOPPER.md §8](DEVELOPPER.md#8-edges-are-undirected).
- **Node labels render below the node, always.** Leaves and compounds
  use `text-valign: "bottom"` so the canvas reads consistently. Don't
  move labels inside the rectangle or above the border.
- **Hidden overrides collapsed.** A rule-hidden endpoint causes edge
  REMOVAL, not lifting. A collapsed ancestor can't resurrect an
  explicitly-hidden edge.
- **Aggregates are view-invariant.** They depend on the canonical
  graph + raw data, not on the active view's rule set. Cache once per
  pipeline pass.
- **Manual overrides are tied to node identity.** When a node is
  deleted, its overrides are GC'd by the runtimeRenderState clear at
  Step 1 of the pipeline.
- **Save format is round-trip stable.** A loaded `.buda.zip` produces
  the same in-memory state as the one that wrote it (modulo viewport
  / collapsed snapshots which depend on the active view at save time).

---

## 10. Test fixtures

- **`case-l-visual-leaves.csv`** — exercises the Visual Leaves Only
  rule. Import settings: hierarchy = `group, leaf`; edge column =
  `connected_to`. Produces three of the four spec edges
  (`a1—b1`, `a1—groupB`, `groupA—b1`). The fourth, `groupA—groupB`,
  cannot come from the CSV (`buildGraphFromProjection` always uses
  the row's leaf as the edge source). Create it manually after
  import: shift-select the two group nodes on the canvas and click
  "Connect nodes". Then exercise the four collapse states from
  [DEVELOPPER.md §7](DEVELOPPER.md#7-visual-leaves-only--the-edge-cull-rule).

---

## 11. Design notes — deferred or on hold

Threads spotted during the staged UX refactor that are deliberately not
fixed yet. Keep one-liners; the goal is to remember, not to plan.

- **Large graphs are laid out automatically and cannot be rearranged.**
  Over the overview budget the canvas is a nested grid of what is
  visible, sorted by label; dragging and the Layout menu are off there
  ([DEVELOPPER.md §5](DEVELOPPER.md#5-render-pipeline) ▸ "Where nodes are
  placed"). Chosen as the quiet option for an explorer. Left open: after
  a toggle the viewport holds the toggled box in place and does not
  re-frame, so a big container opens partly off screen; children are
  sorted by label only (not by size, kind or connectivity); a collapsed
  box and a leaf differ only by 40 px; the room left for a label is
  estimated from its length (7.5 px per character), not measured, so a
  label in a wide script or with many wide letters can still touch its
  neighbour.
- **Inspector Reset buttons bypass the Button component for density.**
  They sit at `text-[11px]` (tertiary in spirit) but the smallest
  Button size (`sm`) is `text-xs` (12 px), which loosens the dense
  inspector layout. Revisit if a third dense-tertiary use case appears
  — that's when an `xs` size or `density` prop earns its keep.
- **`NodeTree` swatch uses `DEFAULT_NODE_COLOUR` (slate)** so the chip
  stays visible against the panel background. The canvas now uses the
  near-white `DEFAULT_NODE_FILL`. If we ever want them to match, the
  tree chip will need a 1 px border so a near-white fill is still
  visible.
- **Canvas-level marker for manual overrides.** The inspector `◆`
  marker and the tree row `◆` are the two places overrides are
  visible today. If users want to spot an override at canvas-glance
  distance, a small canvas glyph or different border treatment is the
  obvious next step.
- **Heterogeneous lifted-edge rendering.** Two parallel "stripe" lines
  in CIEDE2000-distinct palette colours plus a `⚠ N` badge. Tested
  visually; alternatives (single neutral colour + tooltip) lost too
  much information. If the badge cluttering becomes an issue at zoom,
  hiding it below a zoom threshold is reasonable.
- **Large imports open as an overview, on one fixed number.** Above
  2,000 canonical elements a fresh import (or a rebuilt projection)
  starts with every container collapsed and the single-child chain at
  the top opened ([DEVELOPPER.md §5](DEVELOPPER.md#5-render-pipeline) ▸
  "Initial state for large imports"). No viewport or density heuristic
  on purpose — the rule has to be explainable in one sentence. If users
  want the overview to open one level further when it is small, that is
  a second number and needs the visible edge count, which is not free.
- **A collapsed container is drawn at the centre of its hidden
  contents**, not at its own stored position, so it shrinks in place and
  reopens in place. Matches what Cytoscape showed within a session
  before; differs after a reload, where the old renderer fell back to
  the container's stored position. Dragging the box or laying it out
  moves the hidden contents with it as one block.
- **Auto-layout arranges what is visible.** Hidden subtrees are not
  rearranged; they travel with their collapsed box. The alternative —
  laying out hidden nodes too, as the old renderer did because they
  were all in Cytoscape — moves things the user cannot see and cannot
  work once hidden nodes are not resident. To arrange the inside of a
  container, expand it first.
- **No "edit rule order across properties".** Rules are reordered
  inside their property cascade; cross-property reordering isn't a
  thing the cascade respects, so the UI doesn't expose it. Don't add
  it without rethinking the cascade model.

---

## 12. Open questions

Genuinely unresolved. Make a decision before working in the relevant
area.

- **Auto-close paren on function insert?** Today: `SUM(` is inserted
  on accept and the caret lands between the parens. Typing `)` when
  one already exists at the caret is a no-op (matches VS Code). Does
  the user want explicit auto-close, or is "add the open paren" the
  whole job?
- **Multi-word keyword granularity in autocomplete.** Today: `IS NULL`,
  `IS NOT NULL`, `NOT LIKE` are emitted as single suggestion entries.
  If users want token-level granularity (`IS` then `NULL`), the
  autocomplete needs to split them, which is a phase-2 / phase-5 call.
- **Popup persistence while typing.** Today: stays open, filters in
  place, highlight resets to the top match. Acceptable, or should it
  close + reopen on each keystroke?
- **Inline rename on rule rows.** Currently rule predicates are edited
  in the master-detail editor. If users frequently tweak a single
  predicate, an inline edit could save clicks — but the typecheck
  feedback wants more space.

---

## 13. Out of scope

These are NOT going to happen. Listing them here so future RFCs don't
re-litigate.

- **Generic icon library.** Unicode glyphs are sufficient. See
  [DESIGN.md §3 ▸ Status icons](DESIGN.md#status-icons).
- **Theming engine.** Dark mode is supported via the token system but
  not exposed as a switch. If a user requests dark mode, the path is
  override the `--color-*` values inside `@media (prefers-color-scheme:
  dark)` once. No per-user theme picker.
- **Plugin / extension API.** ALAN is a closed application. Custom
  data connectors (Phase 5) are the only extension surface, and they
  ship as part of the app, not as user plugins.
- **Mobile / touch-first UI.** Desktop-shaped controls; touch is
  supported but not optimised. ALAN is a 30-minute analysis tool, not
  a phone app.
- **Slide / presentation export.** Aesthetic choices that look great
  in a screenshot but cost legibility in a 200-node session are wrong.
  See [DESIGN.md §6](DESIGN.md#6-what-this-product-is-not).
