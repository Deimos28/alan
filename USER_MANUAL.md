# ALAN — User Manual

ALAN is **A Layered Architecture Navigator**. It's a desktop-style
analysis tool for making *coupling* between systems visible. Two graphs
live on the same set of nodes:

1. A **containment hierarchy** — nested boxes representing where things
   live (physical, organisational, logical).
2. A **non-directed relationship graph** — edges between boxes
   representing how things interact (calls, dependencies, data flows,
   shared resources).

When you collapse the hierarchy, edges propagate upward to the visible
ancestor. The result: you can zoom out to any level of abstraction and the
relational structure stays visible. Couplings that were invisible at one
level become obvious at another.

This guide describes how to use ALAN end-to-end. For why it works the way
it does, see [DEVELOPPER.md](DEVELOPPER.md). For visual rules see
[DESIGN.md](DESIGN.md). For what's coming see [ROADMAP.md](ROADMAP.md).

---

## Table of contents

1. [Tour of the app](#1-tour-of-the-app)
2. [Importing data](#2-importing-data)
3. [Working with the graph](#3-working-with-the-graph)
4. [Editing the data table](#4-editing-the-data-table)
5. [Projections (named views)](#5-projections-named-views)
6. [Derived columns](#6-derived-columns)
7. [Formatting rules](#7-formatting-rules)
8. [Manual overrides](#8-manual-overrides)
9. [Search](#9-search)
10. [Saving and loading](#10-saving-and-loading)
11. [Keyboard shortcuts](#11-keyboard-shortcuts)
12. [Mouse and touch reference](#12-mouse-and-touch-reference)

---

## 1. Tour of the app

ALAN has four visible regions, top-to-bottom and left-to-right:

```
┌────────────────────────────────────────────────────────────────────┐
│  Header — wordmark · subtitle · active projection name             │
├──────────────┬─────────────────┬──────────────────────────────────┤
│              │                 │                                  │
│  Pipeline    │  Tree           │                                  │
│  panel       │  (always        │  Canvas                          │
│  (Data →     │  visible)       │  (Cytoscape graph)               │
│  Projection  │                 │                                  │
│  → Rules)    │  ┌───────────┐  │                                  │
│              │  │ Inspector │  │                                  │
│              │  │ (when     │  │                                  │
│              │  │ selected) │  │                                  │
│              │  └───────────┘  │                                  │
└──────────────┴─────────────────┴──────────────────────────────────┘
```

### Header

`ALAN` (bold wordmark) · `LAYERED ARCHITECTURE NAVIGATOR` (small-caps
subtitle) · the active **projection** name on the right. The bar is 48 px
tall — compact, on purpose.

### Pipeline panel (left)

Three stacked sections, separated by hairline dividers. They mirror the
data flow:

1. **Data** — column types, derived columns, the underlying table.
2. **Projection** — projection picker (with rename / duplicate / delete
   menu), column ordering with drag-to-reorder, "+ Add Projection".
3. **Formatting Rules** — the rule list, with a "+ Add rule…" picker
   that lets you choose which target property the rule styles.

The whole panel scrolls as one. **Save** and **Load…** sit anchored above
the scroll region so they stay reachable from any section. The panel is
slightly tinted (`--color-panel`) so the middle column reads as the
primary content surface — the left is editor chrome.

A 5 px resize handle separates the pipeline panel from the middle column;
drag it to widen / narrow.

### Tree + Inspector (middle)

The **tree** is always visible. It mirrors the canonical hierarchy: nodes
indent under their parent, chevrons (▸ / ▾) collapse / expand a subtree,
the row colour dot reflects the node's currently-rendered fill, and a
small ◆ badge appears on rows whose node has at least one manual style
override.

When something is selected, the **inspector** appears below the tree,
capped at half the panel's height with its own scroll. It's the
selection-context column — it answers "what did I just click and why
does it look this way?".

The inspector header shows the selected element's identifier (large,
bold) and a breadcrumb subtitle of the parent path. Below the header, a
tab strip shows only the tabs that have content:

| Tab        | When visible                       | What's inside                                        |
| ---------- | ---------------------------------- | ---------------------------------------------------- |
| Data       | always                             | The selected element's source-row column values.     |
| Aggregates | the schema has ≥1 numeric column   | SUM / COUNT / AVG / MIN / MAX / MEDIAN per numeric col rolled up over the subtree. |
| System     | always                             | `is_leaf`, `depth`, `child_count`, `descendant_count`. |
| Style      | always                             | Per-property override pickers (colour / size / visibility). Reset all. |
| Trace      | the active projection has ≥1 rule  | Rule cascade for this element: ✓ applied, ◆ overridden, · didn't fire, ∅ null, ⚠ predicate error. |

Edges show a smaller set of tabs: **Endpoints** (a / b labels) ·
**Style** (colour / width / visibility) · **Trace** (when applicable).

### Canvas (right)

The Cytoscape graph. Nodes are rounded rectangles, parents are compound
boxes around their children, edges are non-directional lines. A small
contextual hint floats at the bottom showing what your current selection
lets you do next ("⌘/Ctrl+click to add a node · Shift+drag to box-select",
"Click on node in list to rename · ⌘/Ctrl+click to add a child", etc.).

A 5 px resize handle separates the middle panel from the canvas; drag to
widen / narrow.

---

## 2. Importing data

### From a CSV file

Drag-and-drop a `.csv` onto the canvas, or click **Load…** above the
pipeline panel and pick the file. ALAN parses the CSV in a Web Worker so
large files don't freeze the tab; if the worker fails to start it falls
back to main-thread parsing silently.

A column-picker dialog appears:

- **Hierarchy columns** — pick the sequence of columns that defines the
  containment tree. The first column is level 1, the second is level 2,
  and so on. `(group, sub-group, component)` produces a three-level tree.
  Order matters; you can reorder before importing.
- **Edge column** — the column that defines connectivity. Each cell can
  be a single id or a list (use the **separator** field to set the
  delimiter — comma, semicolon, etc.). Pick **None** for a hierarchy-only
  graph.
- **Import** is enabled once you've picked at least one hierarchy
  column.

After import, the canonical graph is built and rendered. The Data section
shows the imported rows; the Projection section reflects the hierarchy you
chose; the Formatting Rules section is empty.

#### Large imports open as an overview

A small import opens fully expanded: every node and every edge is on the
canvas. A large one would be unreadable that way, and slow, so it opens
**collapsed to an overview** instead.

- **Where the line is.** More than **2,000 elements** (nodes plus edges)
  in the imported graph. At or below that, nothing changes.
- **What you see.** Every container starts collapsed, except the chain of
  single-child containers at the top, which is opened for you. For a
  repository imported as `vscode / src / vs / …` the three outer folders
  are opened and you start on the children of `vs`, each one a collapsed
  box, with dashed edges between them.
- **From there** expand what you care about: chevrons in the tree, or
  double-click a box on the canvas (see
  [Collapsing and expanding](#collapsing-and-expanding)).
- **Changing the projection** of a large graph follows the same rule:
  containers that already existed keep the state you left them in, and
  containers that are new start collapsed.

The overview is only a starting state. Nothing is removed from the data,
and a saved session reopens exactly as you saved it, however much was
expanded.

#### Where the nodes are placed

A CSV has no positions, so ALAN places an imported graph itself and
frames it on the canvas. The arrangement is a **nested grid**: inside
each container the children are sorted by label and laid out left to
right in rows, like words in a paragraph, in a block that is wider than
tall. It is deterministic — the same data always gives the same picture.

- **A small import** gets this grid once, as its starting positions.
  From there the positions are yours: drag nodes, run
  [Auto-layout](#auto-layout), save.
- **A large import** (over the same 2,000-element line) is laid out
  **automatically, all the time**. Only what is on the canvas is placed,
  with a collapsed container as one box, so the picture stays compact
  and legible however much is hidden. When you open or close a
  container the grid reflows around it, and the box you toggled stays
  where it is on screen. Because positions are computed and not stored:
  - nodes cannot be dragged;
  - the **Layout ▾** menu is disabled (its tooltip says why).

The original file is **not embedded** in the app state — it is parsed
into an in-memory data source, which becomes the source of truth for
projection rebuilds.

### From a saved `.buda.zip`

Drag-and-drop or **Load…** the `.zip`. ALAN restores the full session:
data, schema, derived columns, projections, rules, manual overrides,
layouts, viewports, and which containers were collapsed. A saved session
always reopens in the collapse state it was saved in; the large-import
overview above applies to fresh CSV imports only.

If the file is corrupt or version-skewed, a dismissible banner appears at
the top of the workspace with a user-readable error. The app remains in
its previous state until you load something valid.

There are size guards on imports: oversized zips and CSVs are rejected
with a clear error rather than hanging the tab. See
[DEVELOPPER.md §12](DEVELOPPER.md#12-save--load-format).

### From scratch

If you don't have a CSV, you can still build a graph manually:

- Click the `+` next to the **Root** entry at the top of the tree to
  add a top-level node.
- Hover any tree row and click its `+` to add a child.
- Cmd/Ctrl-click the canvas background to drop a new node at that
  position; Cmd/Ctrl-click an existing node to add a child.
- Connect two selected nodes with the floating **Connect nodes**
  button (visible when exactly two nodes are selected and they're not
  ancestor-related).

A graph built this way still has a derived data table — the Data tab
shows one row per leaf with `level_1`, `level_2`, … columns synthesised
from the labels.

---

## 3. Working with the graph

### Selecting

- **Click a node or edge** — select it (replaces the current selection).
- **Shift+Click** — add to / remove from the selection.
- **Click empty canvas** — clear the selection.
- **Shift+drag empty canvas** — box-select. All elements inside the
  rectangle become selected when you release.
- The tree mirrors the canvas selection. Click a tree row to select that
  node on the canvas; the row gets a 2 px accent left bar.

When exactly two non-ancestor-related nodes are selected, a floating
**Connect nodes** button appears at the bottom of the canvas.

### Collapsing and expanding

- **Chevron in the tree** — click ▸ / ▾ on any tree row to collapse /
  expand its subtree.
- **Space** — collapse / expand the currently-selected node.
- **Double-click a parent node on the canvas** — toggles collapse.

When you collapse a node, its descendants disappear from the canvas and
the tree, and any edge that connected to a descendant is **lifted** to
the collapsed parent. Lifted edges render dashed to signal "abstraction
over hidden content".

A collapsed container is drawn as a single box **at the centre of the
area its contents occupy**, so it shrinks in place. Expanding it again
puts every descendant back exactly where it was: positions, colours,
sizes and selection all survive a collapse, and nothing else on the
canvas moves.

You can drag a collapsed box like any node. Its hidden contents travel
with it: expand it afterwards and they appear around the new spot, in
the same arrangement as before.

Selection can include nodes you cannot currently see (pick a row in the
tree and then collapse its parent, or run a search that matches nodes
inside collapsed containers). They stay selected and are highlighted
again as soon as they are back on the canvas.

If multiple canonical edges lift to the same proxy pair, they merge into
a single dashed edge. Clicking it opens the edge inspector and shows
every underlying canonical edge it represents. If those underlying edges
disagree on colour or width (e.g. different rule values fired on
different children), a `⚠ N` badge appears on the lifted edge, and a
second "stripe" line is painted in the most distinct palette colour to
hint at the disagreement.

### Adding nodes

- **Cmd/Ctrl + Click** the canvas background — adds a root node at the
  cursor position.
- **Cmd/Ctrl + Click** an existing node — adds a child of that node.
- **Tree row hover → +** — adds a child of that row's node.
- **Root + button** — adds a new top-level node.

Node labels default to `Node n1`, `Node n2`, … (counter shared with
edges). Click a selected node's tree row to inline-rename. **Enter**
commits, **Escape** cancels.

### Connecting nodes

- Select exactly two nodes (Click + Shift+Click).
- The **Connect nodes** button appears in the bottom status bar.
- Click it; a new edge is added and both endpoints are deselected.

Edges are **undirected**. ALAN does not draw arrowheads. The order in
which you selected the two nodes is incidental and has no semantic
meaning.

### Grouping nodes into a parent

- Select two or more nodes that share a parent (top-level siblings,
  or siblings under the same compound parent).
- The **Group into parent** button appears in the bottom status bar.
- Click it; a new parent node wraps the selection, and selection
  moves to the new parent.

When the selected nodes have different parents the button is hidden —
ALAN refuses to silently restructure unrelated branches. Re-parent
nodes (drag them under a common ancestor) first if you need to group
across branches.

### Deleting

- **Delete / Backspace** — deletes the current selection. Works for
  nodes, edges, and multi-selections of either. Deleting a node also
  deletes its subtree.

### Auto-layout

The status bar has a **Layout ▾** dropdown that runs a Cytoscape
layout algorithm against the current selection — or everything on the
canvas if nothing is selected. Click the button, pick a layout from the
menu:

| Menu item        | Cytoscape name | Best for                                                |
| ---------------- | -------------- | ------------------------------------------------------- |
| Force-directed   | `cose`         | General-purpose. Spring-embedder; nodes repel, edges pull. The default-feeling option. Re-runs gently improve the existing arrangement (no random restart). |
| Hierarchical     | `breadthfirst` | Trees / parent-child structures. Top-down breadth-first arrangement. |
| Circle           | `circle`       | A single ring of every node — useful for small graphs or when you want the relationships drawn as chords. |
| Concentric       | `concentric`   | Rings ordered by node degree; the most-connected nodes land at the centre. |
| Grid             | `grid`         | Snap to a regular grid. Good for "I just want them spaced apart". |
| Random           | `random`       | Drop everything at random positions — handy as a reset before trying another layout. |

The button's tooltip changes based on selection: with nodes selected
it says "Auto-layout the selected nodes"; otherwise "Auto-layout the
whole graph". Selection-only layout uses Cytoscape's collection
behaviour: only the selected nodes (and any selected edges between
them) are repositioned; the rest of the graph stays put.

**Auto-layout arranges what you can see.** Collapsed containers take
part as single boxes, and the dashed lifted edges count as their
connections. Whatever is hidden inside a collapsed container is not
rearranged: it moves with its box as one block, so when you expand the
container later its contents are next to where the layout put the box,
laid out among themselves as you left them. To arrange the inside of a
container, expand it first (and select its children to limit the layout
to them).

On a large graph the menu is disabled: those are laid out automatically
(see [Where the nodes are placed](#where-the-nodes-are-placed)).

After the algorithm finishes, the camera animates to **frame the
laid-out region** with a small padding margin. Selection-only layout
centres on just the selected nodes; whole-graph layout centres on
the whole graph. You get "ask for a layout, see the result framed"
in one click — no separate recentre step.

The new positions are written back into the canonical graph after
the layout finishes, so `Cmd/Ctrl+S` preserves them and undo
(`Cmd/Ctrl+Z`) takes you back to the pre-layout positions in one
step. That includes the block moves of collapsed containers.

### Reparenting

Drag any node onto another node in the tree or on the canvas. The drop
target flickers to confirm. When you release:

- **Onto a node** — the dragged node becomes a child of the target.
- **Above / below a node in the tree** — the dragged node becomes a
  sibling, ordered before / after.
- A drop onto a descendant of the dragged node is rejected (would
  create a cycle).

Multi-selection drag is supported: drag any selected node and the whole
selection moves together. Selected nodes that are hidden inside a
collapsed container are not on the canvas and do not move.

### Cut / copy / paste

- **Cmd/Ctrl + C** — copy the current selection.
- **Cmd/Ctrl + X** — cut.
- **Cmd/Ctrl + V** — paste.

The clipboard captures the **subtree** — any descendants of selected
nodes come along, and edges entirely internal to the subtree are
preserved. Edges crossing the boundary are dropped on cut, restored on
paste only if both endpoints land back in the graph.

### Undo / redo

- **Cmd/Ctrl + Z** — undo.
- **Cmd/Ctrl + Shift + Z** — redo.

Undo applies to graph edits, projection changes, rule edits, and manual
overrides. **CSV imports are not undoable** — reverting a "load a new
data source" isn't a meaningful UX. The undo depth is capped at 100
steps.

---

## 4. Editing the data table

The Data section's table view is editable, whether the graph came from a
CSV or was drawn manually:

- **Click a cell** — inline editor; Enter commits, Escape cancels.
- **+ Add row** at the bottom of the table — adds a new row with empty
  values. Generates a stable row id (the leaf node will be created the
  next time the projection is rebuilt).
- **× on a row hover** — deletes the row (and the leaf node that
  references it).
- **Click a column header** — rename the column.
- **+ Add column** in the header — adds a new column.
- **× on a column header hover** — deletes the column.

Edits propagate immediately: every active projection rebuilds against
the new data and the canvas updates.

**Derived columns** (see §6) are read-only in the table — they're
evaluated, not stored. The cell shows the current evaluated value.

### Selection echo

When you select a node on the canvas or in the tree, the row(s) backing
that node light up in the data table with the same 2 px accent left bar
and tinted background you see on selected tree rows and rule rows.

- **Leaf node selected** — its single backing row is highlighted.
- **Parent node selected** — every leaf row in its subtree is
  highlighted. A parent represents an equivalence class of rows; the
  table shows the whole class.
- **Multi-selection** — the union of all selected nodes' subtree leaf
  rows is highlighted.
- **Edge selected** — no rows are highlighted. Edges aren't rows.

The highlight is read-only: it follows selection, it doesn't drive it.
Clicking a row still opens the cell editor exactly as before. To clear
the highlight, click empty canvas to deselect, or select a different
element.

---

## 5. Projections (named views)

A **projection** is a named perspective over the same canonical graph.
Each projection bundles:

- **Hierarchy columns** — the sequence of columns that defines its tree.
- **Layout** — node positions on the canvas.
- **Collapsed set** — which subtrees are collapsed.
- **Viewport** — current pan / zoom.
- **Rule sets** — six independent rule lists (one per target property).
- **Manual overrides** — per-element style overrides.

Projections are independent. Reordering a rule in projection A doesn't
affect projection B. Switching projections is instant — no data reload.

> **Naming note.** The code calls this concept a `View` (see
> [DEVELOPPER.md §13](DEVELOPPER.md#13-store-undo--redo-immutability)).
> The user-facing label is **Projection** because that better reflects
> the user's mental model: "what's my current data projection?". The
> two terms refer to the same thing.

### Projection picker

Inside the Projection section, the picker row shows:

- A **dropdown** (`Current Projection`) listing every projection by name.
- A **⋯ menu** with `Rename` and `Delete`. Delete is disabled when only
  one projection exists. Both prompt for confirmation.
- A dashed **+ Add Projection** button.

### Adding a projection

`+ Add Projection` creates a blank projection: same canonical graph,
same projection columns, same layout — but empty rule sets and empty
manual overrides. The new projection becomes active immediately so you
can start editing it.

The intentional choice was **blank, not duplicate**: a "duplicate" would
copy the rule cascade, which is rarely what users want. Forking a styled
projection is two steps (Add → manually copy a few rules); making
divergent projections from a shared canvas is the common path.

### Reordering projection columns

Inside the Projection section, every column appears as a row with a
checkbox and a drag handle (`⠿`). Drag to reorder; toggle to include
/ exclude from the active projection. The change applies live.

A preview line at the bottom of the section shows the resulting
hierarchy as `level_1 › level_2 › …`.

---

## 6. Derived columns

A **derived column** is a column whose value is computed from existing
columns by an ALAN expression. Use them to clean / partition / enrich
data without modifying the source CSV.

Inside the Data section:

- Click **+ Add column** under "Derived columns".
- Set a column name (must be a valid identifier; quote it if it
  contains spaces or is a keyword: `"My Column"`).
- Type an expression in the editor. Type-checking runs live as you type;
  errors underline in red and the editor shows the inferred return type
  in a small badge.

Examples:

```sql
-- Display path
CONCAT(department, ' / ', team, ' / ', name)

-- Filename without extension
FIRST(SPLIT(LAST(SPLIT(file_path, '/')), '.'))

-- Bucketise
CASE
  WHEN calls > 100 THEN 'high'
  WHEN calls > 10  THEN 'medium'
  ELSE                  'low'
END

-- Boolean column for "touched recently"
last_commit > DATE_ADD(TODAY(), -30)
```

Derived columns can reference other derived columns. ALAN computes a
topological order and evaluates them in dependency order; cycles are
caught at authoring time and shown with the full cycle path.

The full expression-language reference (types, grammar, function
catalogue, semantic notes) lives in
[DEVELOPPER.md §10](DEVELOPPER.md#10-expression-language). The same
language drives derived columns and rule predicates.

---

## 7. Formatting rules

A rule pairs a **predicate** (a boolean expression) with a discrete
**value token** for one **target property**. When the predicate is true
for an element, that element's property gets that value.

**Six target properties:**

- Node: **colour**, **size**, **visibility**.
- Edge: **colour**, **width**, **visibility**.

Tokens are fixed sets:

- Colour — 16 graph-palette tokens (slate, grey, red, …, white).
- Node size — `xs`, `s`, `m`, `l`, `xl`.
- Edge width — `hairline`, `thin`, `medium`, `thick`, `heavy`.
- Visibility — `visible`, `hidden`.

### Adding a rule

In the Formatting Rules section, click **+ Add rule…** and pick a target
property. ALAN switches the section into the rule editor, with:

- **Target property** selector — change the property without losing the
  predicate.
- **Predicate** editor — same expression language as derived columns,
  with autocomplete for column names, system variables, functions, and
  keywords. Type-check runs on blur; an error blocks Apply.
- **Value picker** — colour swatches, size buttons, or
  visible/hidden toggle.
- **Cancel / Apply** plus **← Back to Rules** to leave without changes.

An **empty predicate** is allowed and **never fires**. Use this when you
want a placeholder rule. A predicate of `TRUE` fires for everything —
useful as a default that downstream rules then override.

### How rules combine: last-match-wins

Rules in the list are evaluated **top-to-bottom** for every element.
Every fired rule overrides the running value. The **last** firing rule
wins.

Authoring guideline: **broad / default rules first, narrow / exception
rules last.**

```
predicate "TRUE"               → colour: slate    ← fires for every node, default
predicate "owner = 'product'"  → colour: green    ← overrides for product nodes
predicate "owner = 'platform'" → colour: indigo   ← overrides for platform nodes
```

Three layers in order:

1. **Default token** from the base stylesheet.
2. **Rule cascade** (last match wins).
3. **Manual overrides** (see §8) — trump everything.

### Edge rules — symmetric evaluation

Edges are undirected. An edge predicate sees the two endpoints as `a` and
`b`, and the rule fires if the predicate is true for `a→b` OR for `b→a`.
A rule like `a.owner != b.owner` fires regardless of which endpoint was
stored first.

In the predicate editor for an edge rule, an inline hint reminds you that
endpoints are referenced as `a.column` / `b.column`.

### Reordering, deleting

Hover any rule row to reveal **↑ ↓ ×** affordances at the right:

- ↑ — move the rule one slot up.
- ↓ — move it one slot down.
- × — delete the rule.

The first rule's ↑ is disabled; the last rule's ↓ is disabled.

Reordering matters: it directly changes which rule wins.

### Debugging rules — three signals

Rules used to be a black box. Three signals make their behaviour visible:

**1. Per-rule "matches N" counter.** Each rule row shows how many
elements its predicate fires on, in the active projection. The counter
uses tabular numbers and reads faint at 0, muted at non-zero — so
non-firing rules feel low-priority at a glance.

**2. Overridden ◆ badge.** A rule with `matches > 0` but `wins = 0` —
every element it fires on is shadowed by a later rule for the same
property — gets a violet ◆ next to the counter. That's dead-code
warning: the rule is doing nothing visible, even though its predicate is
matching things.

A rule with `matches = 0` does NOT get the badge — it's not "overridden",
it just isn't firing.

**3. Hover halo.** Hover any rule row in the Rules section. The matching
nodes / edges on the canvas get a soft violet halo. Move the cursor away
to clear. The halo doesn't change selection, doesn't mutate the graph,
and isn't selectable — it's a transient affordance for "show me what this
rule is doing".

### Inspecting why an element looks a certain way

Select any node or edge. The **Trace** tab in the inspector shows the
rule cascade for that element, per relevant property:

| Glyph | Meaning                                                       |
| ----- | ------------------------------------------------------------- |
| ✓     | Applied — this rule fired and is the **winning** rule for the property. |
| ◆     | Overridden — this rule fired but a later rule won.            |
| ·     | Did not fire — the predicate evaluated to false.              |
| ∅     | Skipped — the predicate evaluated to null (e.g. comparison against missing data). |
| ⚠     | Predicate error — the expression failed at runtime; the row also shows the error message. |

Below the rule list per property, a summary line shows the **final
resolved value** with a colour swatch / token. If a manual override won
over the cascade, the summary shows `◆ override` in violet.

The Trace tab itself is hidden when no property in the active projection
has any rule.

---

## 8. Manual overrides

Per-element style overrides trump the rule cascade. Use them for
exceptions that don't deserve a rule.

In the inspector's **Style** tab:

- **Colour** picker — 16 graph-palette swatches. Click to set; click
  the small `Reset` link below to clear that property's override.
- **Size** / **Width** picker — token buttons.
- **Visibility** picker — `visible` / `hidden`.
- **Reset all** — top of the Style tab when any override is active;
  clears every override on this element in one click.

When an element has at least one override, the inspector header shows a
violet ◆ marker. The same ◆ appears on the element's tree row.

Overrides are scoped to the **active projection**. The same node in
projection A and projection B can have different overrides (or none).
Save / load preserves them per projection.

---

## 9. Search

The bottom status bar has a search input (with a magnifying glass
prefix `⌕`). Typing in it replaces the canvas / tree / inspector
selection with the matching nodes — every keystroke recomputes.

### Two modes

A small toggle to the right of the input switches between two modes:

- **Aa — name (default).** Case-insensitive substring match against
  each node's label. Type `alice` to find every node whose label
  contains "alice", "Alice", "ALICE", etc.
- **ƒ(x) — expression.** Full DSL predicate (the same language used
  for derived columns and rule predicates — see §6). Each node's
  evaluation context is available, including data columns, system
  variables (`@is_leaf`, `@depth`, `@child_count`,
  `@descendant_count`, and `@label`), and aggregates (`SUM(col)`,
  `MEDIAN(col)`, …). A node matches when the predicate evaluates to
  `TRUE`. Examples:
  - `@is_leaf AND @depth = 2` — leaves at depth 2.
  - `LOWER(@label) LIKE '%alice%'` — same as the default name
    search, written explicitly.
  - `SUM(loc) > 1000` — parents whose subtree has more than 1000
    lines of code.
  - `@child_count = 0 AND owner = 'platform'` — leaves owned by
    the platform team.

When you flip modes the query is converted automatically:

- **Name → expression.** The literal becomes
  `LOWER(@label) LIKE '%<query>%'`. Lower-cased + single quotes
  doubled per the DSL escaping rules.
- **Expression → name.** If the predicate has the canonical
  `LOWER(@label) LIKE '%X%'` shape, the inner literal `X` becomes
  the new name query. Anything more elaborate clears the input —
  expression-only predicates can't round-trip into a name search.

### Selection-replace semantics

Matches replace the current selection on every keystroke and on every
mode flip. The same downstream behaviour kicks in as for a normal
click-select:

- The middle-panel inspector shows the matched node (when there's
  exactly one).
- The data table rows backing the matches light up (see §4 ▸
  "Selection echo").
- The canvas shows the matches as Cytoscape-selected.

Clearing the input — typing through the value or pressing the `×`
button — clears the selection. Pressing `Escape` while the input is
focused both clears the field and unfocuses it.

Errors in expression mode are silent: a parse error or runtime error
on a per-node evaluation just suppresses the match for that node, so
the search box stays usable while you're mid-expression. The full
type-checker error surface is reserved for the rule editor (§7).

### Use as rule

When the search produces at least one match, a **Use as rule** button
appears in the action group (left of Save / Load / Connect). Click it
to:

1. Promote the current query into a new node-colour rule. Name-mode
   queries auto-convert to their `LOWER(@label) LIKE '%…%'` form
   first; expression-mode queries are used as-is.
2. The rule defaults to `colour = slate` and the editor opens with
   the predicate already filled in. Pick a colour and Apply.
3. The search box clears — you're now in the rule editor; the
   selection it produced is no longer the focus.

This is the fastest path from "I can describe these nodes" to "those
nodes are now styled". Rules created this way live in the active
projection and follow the same last-match-wins cascade as any other
rule (see §7).

---

## 10. Saving and loading

- **Save** (button in the workspace-actions row, or **Cmd/Ctrl + S**)
  — downloads a `.buda.zip` containing the data, schema overrides,
  derived columns, all projections, all rule sets, and all overrides.
  The bundle round-trips losslessly.
- **Load…** — opens a file picker. Drag-and-drop also works (drop the
  `.zip` or `.csv` onto the canvas).
- **Reload…** — when a file is already loaded, the button becomes
  Reload. Same behaviour as Load.

The `.buda.zip` format is human-readable: a `data.csv` plus a `buda.json`
metadata file. See [DEVELOPPER.md §12](DEVELOPPER.md#12-save--load-format)
for the schema.

Older files (v1, v2 of the format) are auto-migrated on load. The next
save writes the current format unconditionally.

---

## 11. Keyboard shortcuts

| Shortcut                         | Action                                                            |
| -------------------------------- | ----------------------------------------------------------------- |
| **Cmd/Ctrl + S**                 | Save the current state as `.buda.zip`.                            |
| **Cmd/Ctrl + O**                 | Open file picker for `.buda.zip` or `.csv` import.                |
| **Cmd/Ctrl + Z**                 | Undo last change.                                                 |
| **Cmd/Ctrl + Shift + Z**         | Redo.                                                             |
| **Cmd/Ctrl + C / X / V**         | Copy / Cut / Paste selection (subtree-aware).                     |
| **Cmd/Ctrl + Click canvas**      | Add a root node at cursor.                                        |
| **Cmd/Ctrl + Click node**        | Add a child of the clicked node.                                  |
| **Click**                        | Select (replaces).                                                |
| **Shift + Click**                | Add to / remove from selection.                                   |
| **Shift + Drag empty canvas**    | Box-select.                                                       |
| **Click empty canvas**           | Clear selection.                                                  |
| **Click selected node in tree**  | Inline rename. Enter commits, Escape cancels.                     |
| **Drag node**                    | Move (canvas) or reparent (tree).                                 |
| **Drag node onto another**       | Reparent the dragged node under the target.                       |
| **Double-click parent on canvas**| Collapse / expand.                                                |
| **Space**                        | Collapse / expand selected node.                                  |
| **Delete / Backspace**           | Delete selected nodes / edges.                                    |
| **Enter**                        | Confirm rename, modal, or expression edit.                        |
| **Escape**                       | Cancel rename, modal, expression edit, or close overlay.          |
| **Scroll**                       | Zoom in / out on the canvas.                                      |
| **Drag empty canvas**            | Pan.                                                              |

The five tab strips in the inspector are also keyboard-accessible — Tab
into the tab strip and use arrows to switch tabs.

---

## 12. Mouse and touch reference

| Interaction                         | Effect                                                  |
| ----------------------------------- | ------------------------------------------------------- |
| **Hover tree row**                  | Highlights the matching node on the canvas (transient). |
| **Hover rule row**                  | Highlights matching nodes / edges with a violet halo.   |
| **Select a node**                   | Highlights the row(s) backing that node in the Data table — leaf rows for a leaf, every subtree leaf for a parent. |
| **Hover canvas node** (during drag) | Indicates a drop target with an amber border.           |
| **Drag pipeline panel divider**     | Resize the left column.                                 |
| **Drag tree/inspector divider**     | Resize the middle column.                               |
| **Drag inspector edge**             | The inspector caps at half the middle panel; tree gets the rest.|
| **Drop a `.csv` on the canvas**     | Open the import dialog.                                 |
| **Drop a `.buda.zip` on the canvas**| Load the saved session.                                 |

That's the whole tool. If something in the chrome surprises you,
[DESIGN.md §6](DESIGN.md#6-what-this-product-is-not) lists the things
ALAN deliberately is *not* — that's usually where the surprise comes
from.
