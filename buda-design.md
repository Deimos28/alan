# BuDa — Bubble Diagram Tool
## Design Document

---

## 1. Rationale

Complex systems fail at boundaries. Not because individual components are poorly designed, but because **coupling between systems that should be independent** goes undetected until something breaks.

### The Airline Incident

A commercial aircraft was parked on a cold tarmac overnight. The water tank for the cabin coffee machine, physically located in the same compartment as the door pressure valve, froze and cracked. When the crew prepared for departure, the galley heater activated, thawed the tank, and water dripped onto the valve housing. The valve, still cold from contact with the fuselage, refroze the water instantly, jamming in the open position. The result was a cabin depressurisation event.

The proximate cause was a frozen valve. The systemic cause was invisible to everyone: two functionally independent systems — passenger comfort and aircraft safety — shared physical space. No single diagram showed both. No one was looking for that coupling because no one had a tool that could represent it.

### The Strait of Hormuz Supply Chain

A manufacturer sources electronic components from three suppliers in different countries, shipped via three logistics routes. One route passes through the Strait of Hormuz. In a spreadsheet, this is invisible. But if you pivot the component inventory by `(supplier → country → route → component)` and draw edges for "this component is required by this assembly", a different picture emerges: two redundant assemblies that are supposed to be independent both have critical components delivered via the same route. The redundancy is illusory. A single geopolitical event closes both supply lines simultaneously.

### The Software Analogue

In a codebase, the equivalent failure mode is **architectural coupling that the file system doesn't reveal**. Two subsystems that appear independent in the directory tree are tightly coupled through a shared internal module. A team boundary does not match the call graph. A "utility" module has become a hidden dependency for half the system.

BuDa makes these couplings visible by overlaying two graphs on the same set of nodes: a **containment hierarchy** (where things live) and a **relationship graph** (how things interact). When you collapse the hierarchy, the relationships propagate upward — and the invisible becomes visible.

---

## 2. Description of the Tool

### Core Concept

BuDa displays two graphs simultaneously on the same set of nodes:

1. **A containment tree** — rendered as nested boxes (node B is a child of node A if B's box is inside A's box). This represents physical, organisational, or logical hierarchy: where things *live*.

2. **A non-directed relationship graph** — rendered as edges between boxes. This represents how things *interact*: calls, dependencies, data flows, shared resources.

The key insight is **collapse propagation**: when a parent node is collapsed, its children disappear and any edge that connected to a child is "lifted" to the collapsed parent. Lifted edges are rendered with a distinct style (dashed) so you can tell that the connection is indirect. This allows you to zoom out to any level of abstraction while preserving the relational structure.

### Pivot-Based Graph Generation

Rather than drawing nodes manually, BuDa can derive the graph from a tabular data source. Given a table where each row represents an entity:

- The **hierarchy** is derived by grouping rows by a sequence of columns: `group by (col_A, col_B, col_C)` produces a three-level tree where level 1 = distinct values of col_A, level 2 = distinct values of col_B within each col_A, and so on.
- The **edges** are derived by a rule: "two nodes are connected if condition X holds between their underlying rows" — e.g. a foreign key relationship, a call reference, a shared route in the supply chain.

This means the same raw data can produce completely different graphs depending on the pivot chosen. A component inventory pivoted by `(manufacturer, country)` reveals geopolitical risk; pivoted by `(assembly, sub-assembly)` reveals structural dependencies.

### Styling

Nodes and edges can be styled by rule rather than manually:

- **Color** — assign color based on a condition: `color = red if test_coverage < 0.5`, `color = team_color where team = node.owner`
- **Visibility** — hide nodes matching a filter: `hide where is_test_file = true`
- **Size** — encode a metric: `size proportional to lines_of_code`
- **Edge style** — distinguish edge types: solid for direct calls, dashed for lifted (propagated) edges, dotted for data dependencies

Multiple named **views** can be defined over the same graph, each with its own formatting rules and layout. "Coupling view" and "ownership view" and "coverage view" are different perspectives on the same nodes and edges.

---

## 3. Invariants

These properties must hold at all times:

1. **Edge conservation under collapse**: if nodes `ca` (child of `a`) and `cb` (child of `b`) are connected, then collapsing `a` and `b` must produce a visible edge between `a` and `b`. No edge may silently disappear due to a collapse operation.

2. **Canonical graph is the source of truth**: the Cytoscape rendering layer is always derivable from the canonical graph plus the current view's formatting rules and app state. No information lives exclusively in the Cytoscape layer.

3. **Raw data immutability**: once imported, the source data is never modified by UI operations. All mutations happen on the derived canonical graph.

4. **View independence**: formatting rules and layout are per-view and do not affect the canonical graph. Multiple views can coexist over the same graph without interfering.

5. **Traceable provenance**: every graph node that was derived from source data carries a reference to the source row(s) it was generated from. Annotation nodes (user-created) are explicitly marked as such.

6. **Serialisable state**: the full state of a BuDa session (canonical graph + views + layouts) can be serialised to JSON and deserialised to an identical session. The source data is referenced by hash/URI, not embedded.

---

## 4. High-Level Design

### Three Layers

```
┌─────────────────────────────────────────────────────┐
│  Layer 1: Raw Data                                  │
│  Immutable table. One row per entity.               │
│  Exists only at import time.                        │
│  Lives client-side (small) or server-side (large).  │
│  Referenced by hash/URI after import.               │
└──────────────────────────┬──────────────────────────┘
                           │  Graph Building Rules
                           │  (pivot + edge rules)
                           ▼
┌─────────────────────────────────────────────────────┐
│  Layer 2: Canonical Graph (JS)                      │
│  Nodes: derived from rows + user annotations.       │
│  Edges: derived from rules + user connections.      │
│  Mutable: add annotations, reparent, add edges.     │
│  Serialisable: saved to JSON, committed to VCS.     │
└──────────────────────────┬──────────────────────────┘
                           │  Formatting Rules
                           │  + App State (per view)
                           ▼
┌─────────────────────────────────────────────────────┐
│  Layer 3: Cytoscape Views (ephemeral rendering)     │
│  Computed, never mutated directly.                  │
│  Rebuilt on any state change.                       │
│  Multiple named views over the same graph.          │
│  Viewport-culled at scale (future).                 │
└─────────────────────────────────────────────────────┘
```

### What Gets Saved

The persisted JSON contains:

```json
{
  "data_ref": {
    "uri": "path/to/source.csv",
    "hash": "sha256:abc123...",
    "connector": "csv",
    "imported_at": "2026-04-10T12:00:00Z"
  },
  "graph_rules": {
    "hierarchy": ["col_system", "col_subsystem", "col_component"],
    "edges": { "type": "foreign_key", "source_col": "calls", "target_col": "id" }
  },
  "graph": {
    "nodes": [ { "id": "n1", "label": "...", "parent": null, "source_rows": [42], "annotation": false } ],
    "edges": [ { "id": "e1", "source": "n1", "target": "n2" } ]
  },
  "views": [
    {
      "name": "coupling",
      "formatting": { "color_rule": "...", "visibility_rule": "..." },
      "layout": { "n1": { "x": 100, "y": 200 }, "n2": { "x": 300, "y": 200 } },
      "collapsed": ["n5", "n12"],
      "viewport": { "x": 0, "y": 0, "zoom": 1.2 }
    }
  ],
  "active_view": 0
}
```

### Connectors

A connector is a stateless adapter that reads a data source and produces a normalised table. Initial connectors:

- **CSV** — drag-and-drop or file picker. Data bundled alongside the JSON in a zip.
- **SQL** — connection string + query. Data fetched at import time, snapshot stored.
- **Repo crawler** — runs `analyze_repo.py` (or equivalent), produces a flat table of `(repo, package, module, class, function, loc)` with a call graph edge list.

All connectors produce the same output schema: a list of rows (objects) and optionally an edge list.

### VCS Integration

BuDa saves to and loads from a git repository via the hosting provider's API (Gitlab, Github). Each save is a commit of the JSON file. No backend required — a personal access token stored in browser localStorage is sufficient for internal tooling.

Data files (CSV, analyzer output) are committed alongside the JSON when small enough, or referenced by URI/hash when large.

---

## 5. Crux and Extensions

### The Crux: Scale

The core design assumption is that the canonical graph fits in browser memory. This holds for:
- A single codebase at module granularity (hundreds of nodes)
- A supply chain of a few thousand components
- An organisational system breakdown structure

It breaks when:
- You need function-level granularity for a large codebase (tens of thousands of nodes)
- Multiple users need to collaborate on the same graph simultaneously
- The source data is too large to snapshot client-side

### Extensions at Scale

**Viewport culling** — load only the nodes visible in the current viewport plus a margin, evict the rest from Cytoscape memory. Identical to how mapping engines handle tile-based rendering. The canonical graph remains complete in JS; only the Cytoscape rendering layer is culled.

**Server-side graph** — move Layer 2 to a server (Node.js or Rust). The browser holds only the current view's worth of nodes. Graph operations (traversals, pivot computation, edge lifting) happen server-side and stream results to the client. The Cytoscape layer remains unchanged.

**Rust/WASM for graph operations** — compile graph algorithms (traversal, edge lifting, pivot, cycle detection) to WASM. Run the same binary in the browser (WASM) and on the server (native). Eliminates the risk of logic divergence between client and server implementations. Worth pursuing once the graph operations are well-understood and performance is measured.

**Multi-user** — treat the JSON file as a CRDT or use operational transforms over the VCS commit model. Each user works on a branch; merging resolves layout conflicts. This is a natural extension of the Git-backed save model.

---

## 6. Implementation Plan

### Phase 1 — Graph editing

The foundation. Get the interaction model right before anything else. No import, no views, no formatting rules — just a clean, well-architected graph editor.

**Architecture:**
- Canonical graph data structure in JS: a single `Graph` object holding nodes (with id, label, parent, color, position, annotation flag) and edges (with id, source, target)
- Cytoscape as a pure render function: `render(graph, appState) → cytoscape`. No data lives exclusively in Cytoscape.
- App state separate from graph: collapsed set, selection, viewport

**Graph operations:**
- Add node (root or child of selected node)
- Delete node (with subtree) and edge
- Rename node in-place
- Reparent by drag-and-drop (target flickers to confirm)
- Add edge between two selected nodes
- Collapse / expand with full edge lifting (lifted edges rendered distinctly)

**Editing:**
- Cut / copy / paste (preserving subtree structure and internal edges; external edges restored on paste)
- Undo / redo (snapshot-based, operates on the canonical graph)

**Persistence:**
- Save / load as JSON (canonical graph only, no raw data)

**Invariant to enforce throughout:** Cytoscape is never mutated directly. All mutations go through the canonical graph; Cytoscape is rebuilt from it.

---

### Phase 2 — CSV import

Introduce the data layer. The canonical graph becomes derivable from a data source via rules.

- Drag-and-drop a CSV file
- Column picker: select columns and their order to define the hierarchy (`group by col_A, col_B, col_C`)
- Connectivity definition: select a column pair (or write a simple condition) to derive edges
- The derived graph lands in the Phase 1 editor — fully editable as annotations from that point
- Source data referenced by filename and hash; not embedded in the save file
- Export as zip: `buda.json` + `data.csv` bundled together

---

### Phase 3 — Views

Introduce named perspectives over the same graph.

- Dedicated Views tab in the UI
- Each view has its own: layout (node positions), collapsed set, viewport (pan/zoom)
- Create a new view: starts from scratch (blank layout, all nodes expanded)
- Duplicate an existing view: copies layout, collapsed state, viewport as a starting point
- Rename, reorder, delete views
- Switching views is instant — no data reload
- Views serialised inside the save file

---

### Phase 4 — Formatting rules

Introduce rule-based styling, per view.

- Rule editor per view (not per graph — rules are a view concern)
- Node rules: condition → color, size, visibility, label override
- Edge rules: condition → color, thickness, line style, visibility
- Conditions expressed as simple expressions over node/edge attributes (e.g. `loc > 500`, `type == "annotation"`)
- Live preview as rules are edited
- Default styles fall through when no rule matches

---

### Phase 5 — Advanced import

Richer connectors and edge rules once the core model is validated.

- SQL connector: connection string + query, snapshot stored at import time
- Repo crawler: `analyze_repo.py` pipeline (Python AST + pyan3 call graph), producing a flat table ingested via the CSV path
- Complex edge rules: path expressions, transitive closure, cross-table joins
- Multiple data sources per graph (join two CSVs)
- Zip import (JSON + bundled data files)

---

### Phase 6 — Scale (if needed, driven by measurement)

Only if real usage reveals a bottleneck.

- Viewport culling: only load Cytoscape nodes within the visible viewport plus margin; evict the rest. Same pattern as map tile engines.
- Server-side graph: move the canonical graph to a backend; browser holds only the current view's nodes. Streaming graph operations.
- Rust/WASM graph operations: compile traversal, edge lifting, pivot computation to WASM for browser; same binary as native for server. Eliminates logic divergence between client and server.


---

## 7. UI Specification

### Canvas Interactions

| Interaction | Action |
|---|---|
| Click node | Select (deselect others) |
| Shift+Click node | Add to / remove from selection |
| Click empty canvas | Deselect all |
| Double-click node | Collapse / expand |
| Drag node | Move (reposition) |
| Drag node onto another | Reparent (target flickers to confirm) |
| Cmd/Ctrl+Click canvas | Create new root node at cursor (or child of single selection) |
| Cmd/Ctrl+Click node | Create child node |
| Right-click node | Context menu |
| Scroll | Zoom |
| Drag canvas (empty) | Pan |

### Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Space` | Collapse / expand selected node |
| `Delete` / `Backspace` | Delete selected nodes or edges |
| `Cmd/Ctrl+C` | Copy selected nodes (with subtree) |
| `Cmd/Ctrl+X` | Cut selected nodes (with subtree) |
| `Cmd/Ctrl+V` | Paste into selected node (or root) |
| `Cmd/Ctrl+Z` | Undo (Phase 1) |
| `Cmd/Ctrl+S` | Save (commit to VCS or export JSON) |
| `Enter` | Confirm modal / rename |
| `Escape` | Cancel modal / deselect |

### Side Panel

**Selection section** — shows currently selected nodes. When exactly two nodes are selected, a "connect" button appears to add an edge between them.

**Node list** — flat list of all visible nodes with collapse toggles (▶/▼). Clicking navigates to the node in the canvas. Useful for large graphs where nodes are off-screen.

### Context Menu (right-click node)

- Collapse / Expand
- Add child node
- Rename
- Change color
- Delete

### Node Styling

Each node has:
- **Label** — derived from source data or user-defined for annotations
- **Color** — manually set, or driven by a formatting rule
- **Border style** — solid (normal), dashed (collapsed), highlighted (drop target during drag)
- **Badge** — LOC count, or other metric from source data

Lifted (propagated) edges are rendered dashed in accent color to distinguish from direct edges.

### Tree Panel vs Canvas Sync

The side panel node list and the Cytoscape canvas are always in sync:
- Collapsing a node in the panel collapses it in the canvas and vice versa
- Selecting a node in the panel selects it in the canvas and centres the viewport on it
- The panel always shows the current visibility state (collapsed nodes shown with ▶, expanded with ▼)

### Views UI (Phase 2)

A view switcher in the header bar allows creating, naming, and switching between views. Each view remembers its own formatting rules, layout, collapsed state, and viewport. Switching views is instant — no data is reloaded.
