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
