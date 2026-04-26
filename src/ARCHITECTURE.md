# ALAN Architecture Notes

## Unidirectional data flow: selection state

**Decision:** `appState.selected` is the single source of truth for selection.
Cytoscape is a pure output — the renderer calls `.select()`/`.unselect()` as a
side effect, exactly as it sets `display: none` for hidden nodes.

**What this means in practice:**
- Selection changes are written via `setAppState` — from tap handlers, keyboard
  shortcuts, drag events, etc.
- The renderer reads `appState.selected` and syncs Cytoscape to match.
- There are **no** `cy.on("select"/"unselect")` listeners writing back into React
  state. That bidirectional pattern caused bounce-back bugs and race conditions
  where Cytoscape re-selected nodes after `dragfree`, making the connect button
  reappear.

**Box selection:**
Cytoscape's rubber-band selection fires individual `select` events per element.
Under the unidirectional design these events are ignored. Instead, when Shift is
released (box selection ends), we batch-read `cy.$(':selected')` once and write
the full set to `appState.selected` in a single `setAppState` call. This avoids
N re-renders for N selected nodes.

**Warning for future contributors:**
Do not add `cy.on("select", ...)` or `cy.on("unselect", ...)` listeners that
write to `appState`. When the renderer calls `.select()` programmatically, it
fires those events, creating a loop. The current design is safe precisely because
those listeners don't exist.

## Visual Leaves Only

Edges only render between **visual leaves**. A node is a visual leaf when
it is the most concrete representation of itself currently visible on the
canvas:

- it has no children in the canonical graph (a true leaf), OR
- it has children but is collapsed (its descendants are hidden, so it
  stands in for them).

A node that is hidden (collapse-hidden, rule-hidden) is not a visual leaf.
A node with visible children — an *expanded parent* — is also not a visual
leaf, because the canvas already shows the more concrete representation of
its descendants.

This rule fixes the "compound graph hairball": an explicit edge between two
expanded parents (e.g. `GroupA → GroupB`) draws a high-level abstract line
on top of however many granular child-to-child edges already encode that
same relationship at higher fidelity. Culling the abstract edge lets the
fidelity speak for itself.

The rule has three sub-rules, executed in `computeVisibility`
(`src/visibility.ts`):

1. **Step 5 — canonical cull.** Render a canonical edge only if both
   endpoints are visual leaves. (Subsumes the legacy "endpoint hidden" cull
   because hidden nodes aren't visual leaves either.)

2. **Step 6 post-filter — drop lifted edges with expanded-parent endpoints.**
   The lifted-edge analogue of the canonical cull: a lifted edge that would
   land on an expanded parent is just as much hairball noise.

3. **Step 7 — canonical-wins-as-dashed merge.** For each surviving canonical
   edge whose endpoints involve at least one collapsed parent, the rendered
   visual is the dashed lifted style (signalling abstraction over hidden
   content). If a lifted edge already exists at the same `pairKey`, the
   canonical's id is absorbed into its `underlyingCanonicalIds` so the
   inspector can still reach it; otherwise a new lifted entry is synthesised
   from the canonical. Either way the canonical's direct render is
   suppressed. The leaf↔leaf case (no collapsed parent involved) skips this
   — those edges render solid.

### Worked example

Fixture (4 edges between two parents and their children — see
`case-l-visual-leaves.csv`):

```
groupA { a1 }   groupB { b1 }
edges:  a1—b1   groupA—b1   groupA—groupB   a1—groupB
```

| Collapse state | Visible edge | Style | Underlying canonical IDs |
|---|---|---|---|
| both expanded | `a1—b1` | solid | one |
| A expanded, B collapsed | `a1—groupB` | **dashed** | two (lift of `a1—b1` + canonical `a1—groupB`) |
| A collapsed, B expanded | `groupA—b1` | **dashed** | two (lift of `a1—b1` + canonical `groupA—b1`) |
| both collapsed | `groupA—groupB` | **dashed** | all four |

In every collapsed scenario the user sees one dashed edge; clicking it
opens the inspector and reveals every canonical edge it represents.
Heterogeneous styling (the existing `⚠ N` stripe for disagreeing rule
colours) carries over via the renderer's existing
`runtimeRenderState`-driven logic.

The pure algorithm is in `computeVisibility`; the four scenarios are pinned
in `visibility.test.ts` ("Visual Leaves Only (stage 4b)").

## Edges are undirected

`BudaEdge` stores its two endpoints as `{ a, b }`, not `{ source, target }`.
The order is incidental — it reflects whatever creation order the CSV import
or "Connect nodes" UI produced — and **no code is allowed to attach semantic
meaning to a-vs-b**. The predicate language already evaluates edge rules
symmetrically (`f(a, b) ∨ f(b, a)`), so a rule like `a.owner != b.owner`
fires regardless of which endpoint the canonical edge happens to list first.

For undirected equality between two edges, normalise via `pairKey` from
`visibility.ts`: `pairKey(x, y) === pairKey(y, x)`. This is used by
`computeLiftedEdges` so two canonical edges that lift to the same proxy
pair merge regardless of stored order.

**Cytoscape exception.** Cytoscape's edge data API requires `source` /
`target` keys. The renderer (`src/renderer.ts`) is the single translation
boundary that maps `(edge.a, edge.b)` → `{ source, target }` when adding
edges to the cy instance. No other file uses those names. If you find
yourself reaching for `edge.source` / `edge.target` outside renderer.ts,
you're either reading old code (rename it) or working at the wrong layer.

## Layer model

```
Layer 1 — Raw data (RawData, CSV rows)
    ↓  buildGraphFromProjection
Layer 2 — Canonical graph (Graph, AppState)
    ↓  renderGraph
Layer 3 — Cytoscape (pure render output)
```

Data flows downward only. Cytoscape events translate into Layer 2 mutations
via explicit handlers (tap, drag, dbltap). Layer 3 never writes to Layer 2
directly.
