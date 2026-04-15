# ALAN Roadmap

Phased plan. Phases are ordered by dependency, not by size. Complete a phase
fully — including tests — before starting the next. See `CONTRIBUTING.md` for
the rules that apply to all work.

---

## Phase 0 — Structural health (prerequisite for everything else)

Technical debt that will actively block the roadmap if left in place.

### 0.1 — Decompose App.tsx

`App.tsx` currently owns Cytoscape lifecycle, drag/drop, keyboard shortcuts,
save/load, projection, context menu, and selection UX. That concentration makes
it hard to test and hard to change safely.

Extract into focused custom hooks:

- `useSelection(cyRef, graphRef)` — tap, shift-tap, background-tap, box select
- `useDragDrop(cyRef, graphRef, appStateRef)` — drag, dragfree, drop target blink
- `useKeyboard(graphRef, appStateRef, ...)` — Delete, Cmd+C/X/V/S/O

Each hook gets its own test file using `MockCy`.

### 0.2 — Stable row identity

Node identity currently uses joined label-path strings (`"A › Aa › Aa1"`).
This breaks when:
- Two siblings share the same label (they collapse into one node)
- A label is renamed (saved layout/collapsed state can no longer match)

Fix: assign a stable UUID or row-index to each row at import time. Store it in
`RawData` and propagate it into `BudaNode.sourceRowId`. Use row ID (not label
path) as the stable key for layout persistence and collapsed-state preservation
across projection changes.

### 0.3 — Schema validation on load

`loadGraph` currently assumes `buda.json` is well-formed. A malformed or
version-skewed file produces a runtime crash surfaced only as `console.error`.

Add a minimal Zod schema for `BudaJson`. On validation failure, throw an error
with a user-readable message that the UI can display in a toast or modal.

### 0.4 — Fix lint gate

`npm run lint` currently reports unused-expression and react-hooks/refs
violations in `App.tsx`. These must be clean before Phase 1 work begins.

### 0.5 — Import/export hardening

Untrusted `.buda.zip` and `.csv` inputs can be used to hang the tab (zip bombs,
huge CSVs). The export path also writes raw user values into CSV, which can be
dangerous when opened in spreadsheet apps (formula injection).

- Add size/shape limits for load:
  - zip size preflight
  - uncompressed `data.csv` / `buda.json` caps
  - CSV row/column caps with user-visible errors
- Make `saveGraph()` download more reliable (don’t revoke object URLs too early)
- Sanitize exported CSV cells to mitigate formula injection
- Add regression tests for each failure mode

---

## Phase 1 — Quick UX wins

Low-risk features that don't touch the data model. Can be done in any order,
independently, by separate agents.

Each item is a self-contained task:

- **Delete a link** — select an edge, press Delete. Already works for nodes;
  extend `deleteElements` handling to edge-only selection in the UI.
- **Create parent of selected nodes** — right-click → "Group into parent". Creates
  a new parent node and reparents all selected nodes under it.
- **Rename sidebar section** — "Nodes" → "Tree".
- **Root node UI** — replace the "+ Add node" button with a virtual root node at
  the top of the tree that has a `+` affordance. Clicking it adds a top-level node.
- **Space bar collapse/expand** — spec'd in `buda-design.md` but not yet
  implemented.

---

## Phase 2 — Data source / views split

Introduces the architectural separation between data (what you imported) and
views (how you look at it). This is the foundation for multiple views and
DuckDB.

### 2.1 — Data source panel

Split the current single-panel UI into two tabs: **Data** and **Views**.

The Data tab shows:
- The imported table (the current table view, moved here)
- Import / re-import controls

The Views tab shows
- The projection configuration (the current projection panel, moved here)
- The tree
- Ultimately (once implemented), the node rendering rules.

### 2.2 — Multiple views

A view is: a projection, a layout (node positions), a collapsed set, and a
viewport. Views are independent — changing the layout in one view does not
affect another.

- Create, rename, duplicate, delete views
- Switching views is instant (no data reload)
- All views serialised in the save file

The save format will need a version bump. Implement a migration for v1 files
(single implicit view → views array with one entry).

### 2.3 — CSV import (direct, without zip)

Currently ALAN only opens its own `.zip` format. Add a separate CSV import
path: drag-and-drop a raw `.csv`, get the column picker, land in the editor.
The zip export format does not change.

---

## Phase 3 — Editable data source

Allows editing the underlying table directly in the UI, so ALAN can be used
to build a graph from scratch without exporting and re-importing.

- Edit cell values in the table view (inline editing)
- Add / delete rows
- Add / rename / delete columns
- Changes immediately re-project all active views
- Undo/redo for data edits (separate from graph undo/redo)

This phase also resolves the label-path identity issue fully, since rows will
have stable IDs from Phase 0.2.

---

## Phase 4 — DuckDB as data backend

Replaces the in-memory CSV table with DuckDB WASM. This enables:

- **Derived columns** — define a new column as a SQL expression over existing
  columns. Expression is stored in the data source definition.
- **Large datasets** — DuckDB handles tables that would be impractical to keep
  as plain JS arrays.
- **SQL edge rules** — define connectivity as a SQL query rather than a single
  column reference.

### Decision to make before starting Phase 4

DuckDB WASM (~6 MB gzipped) will significantly increase bundle size, which is
already large (241 kB gzipped). Options:

1. **Code-split DuckDB** — lazy-load it only when a data source is opened.
   Zero cost for users who just open `.buda.zip` files.
2. **Accept the size** — ALAN is an internal tool, startup latency is acceptable.
3. **Local sidecar** — thin Node/Python server, DuckDB runs natively. Changes
   deployment model significantly.

Decide before writing any DuckDB code.

### 4.1 — DuckDB WASM integration

- Replace `RawData.rows: Record<string, string>[]` with a DuckDB table reference
- `buildGraphFromProjection` becomes a SQL query against DuckDB
- Derived columns stored as SQL expressions in the data source definition

### 4.2 — Formatting rules

Per-view styling driven by SQL/expression conditions:

- Node color rule: `CASE WHEN loc > 500 THEN 'red' ELSE 'grey' END`
- Node visibility rule: `WHERE is_test = false`
- Edge style rule: `CASE WHEN type = 'dependency' THEN 'dashed' END`

Rule editor per view (not per graph). Live preview as rules are edited.

---

## Phase 5 — VCS integration (future)

See `buda-design.md` Section 4 for the full design. Out of scope until the
core model is validated at Phase 3/4.

---

## Known limitations (tracked, not blocking)

| Limitation | Where | Mitigated by |
|---|---|---|
| Label-path identity breaks on duplicate/renamed labels | `projection.ts`, `loadSave.ts` | Phase 0.2 (stable row IDs) |
| No user-visible error on bad file load | `App.tsx`, `loadSave.ts` | Phase 0.3 (schema validation) |
| Bundle size ~770 kB minified | build output | Code-split in Phase 4 |
| No undo/redo | `graph.ts` | Phase 1 (snapshot-based, optional) |
| Interaction tests (drag, collapse) require Playwright | `App.test.tsx` | `MockCy` covers most cases; Playwright deferred |
