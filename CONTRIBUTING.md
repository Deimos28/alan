# Contributing to ALAN

Rules for all contributors, human and agent alike. These are not style
preferences — they reflect real bugs and regressions that occurred when the
rules were absent. Read `src/ARCHITECTURE.md` for the architectural decisions
that back them up.

---

## 1. Every feature gets tests

No exceptions. Tests travel in the same commit as the feature. The test stack:

| What to test | Tool | Notes |
|---|---|---|
| Pure functions (`graph.ts`, `projection.ts`, `visibility.ts`) | Vitest | No DOM, runs in Node, fast |
| Algorithms with edge cases (empty cells, duplicate labels) | fast-check | Property-based, finds what hand-written tests miss |
| Renderer structure (which elements exist, which classes) | Vitest + Cytoscape headless | `headless: true`, no browser |
| React/Cytoscape event wiring | Vitest + jsdom + MockCy | See `src/test-utils/mockCy.ts` |
| Interaction requiring real browser timing | Playwright (not yet set up) | Only for cases the above can't cover |

Run the full suite before committing:

```sh
npm test
```

The suite must pass. A failing test is a build break.

---

## 2. Commit style

Every commit needs:

- **Title** — terse, derived from the work done (not from the prompt verbatim).
  Verb-first: `Add`, `Fix`, `Refactor`, `Remove`, not `Updated` or `Changes`.
- **Body** — explains *why* things were done the way they were: alternatives that
  didn't work, constraints encountered, non-obvious design decisions. Future
  readers will thank you.

Example:

```
Fix connect button visibility during drag

isDragging (React state) updates asynchronously, so the button leaked through
for one render cycle after drag started. Fixed by clearing appState.selected
via setAppState on the first drag event instead — this is synchronous from
React's perspective and the button condition directly depends on it.
```

Tests committed separately from features are a smell. If you're writing a
feature commit and a separate "add tests" commit, merge them.

---

## 3. The architecture rules

### Unidirectional data flow

```
Layer 1 — Raw data (RawData)
    ↓  buildGraphFromProjection
Layer 2 — Canonical graph (Graph + AppState)
    ↓  renderGraph
Layer 3 — Cytoscape (pure render output)
```

Data flows **downward only**. The renderer is a pure function of app state.
Cytoscape events translate into explicit `setGraph` / `setAppState` calls.
Layer 3 never writes to Layer 2 directly.

### Selection state

`appState.selected` is the single source of truth. The renderer calls
`.select()` / `.unselect()` as a side effect, like setting `display: none`.

**Do not add `cy.on("select", ...)` or `cy.on("unselect", ...)` listeners that
write back to React state.** The renderer triggers those events programmatically,
creating a loop. This caused a class of bounce-back bugs that took significant
effort to eliminate. See `src/ARCHITECTURE.md` for the full story.

### Canonical graph is the source of truth

No information lives exclusively in the Cytoscape layer. Any state that must
survive a re-render must live in `graph` or `appState`.

### Raw data is immutable

Once imported, `RawData` is never modified by UI operations. Projection changes
rebuild the graph from the frozen `RawData`. The raw data is the stable base;
the graph is the derived view.

---

## 4. File structure

```
src/
  graph.ts          # Graph data structure + pure mutation functions
  projection.ts     # RawData type, buildGraphFromProjection, graphToRawData
  visibility.ts     # computeHiddenIds, computeLiftedEdges, computeVisibility
  renderer.ts       # renderGraph — the only file that touches Cytoscape
  loadSave.ts       # zip-based persistence (save/load)
  App.tsx           # Top-level React component, event wiring
  test-utils/
    mockCy.ts       # Cytoscape mock for App integration tests
  ARCHITECTURE.md   # Architectural decisions with rationale
```

New files should fit this structure. If a file grows past ~300 lines, it is
probably doing too much — split it.
When adding a file, be sure to amend this section.

---

## 5. Things to avoid

- **Bidirectional Cytoscape/React state** — see Section 3.
- **`cy.elements().unselect()` to drive app state** — use `setAppState` instead.
- **Module-level mutable state** — caused React StrictMode double-increment bugs
  in `nextId`. Keep mutable state inside `Graph` or React state/refs.
- **String label-paths as stable identity** — node identity under projection uses
  joined label paths (`" › "`), which breaks if sibling labels are duplicated or
  renamed. This is a known limitation tracked in the roadmap. Do not build new
  features that deepen this assumption.
- **Untested error paths** — `loadGraph` can receive malformed files. All external
  input should fail loudly with a user-visible message, not a `console.error`.

---

## 6. Lint

```sh
npm run lint
```

The lint gate must pass. Unused expressions and ref-reads-during-render are
treated as real bugs, not style noise.

## 7. Update app

After checking your changes, run:

```sh
npm run build
```