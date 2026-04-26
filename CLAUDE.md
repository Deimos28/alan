# ALAN — Claude Code Instructions

This file is loaded automatically by Claude Code at the start of every
session. The full developer rules — architecture, testing, commit
workflow, anti-patterns — live in [DEVELOPPER.md](DEVELOPPER.md). Read
that first.

The rest of this file lists only the bits that need to be active in
**every** conversation, so context cost stays low.

---

## When the user says "commit"

Generate the commit autonomously — do not ask for a message. The full
checklist is in [DEVELOPPER.md §15](DEVELOPPER.md#15-commit-workflow).
Short version:

1. `npm test` — fix failures before committing.
2. `npm run test:coverage` — add missing tests or justify exclusions.
3. `npm run lint` — fix errors.
4. `npm run build` — fix errors.
5. Stage *specific* files (avoid `git add -A`); never commit
   `coverage/`.
6. Commit with a gitmoji-prefixed verb-first title and a body that
   explains *why*.

## Architecture (short version)

- Data flows **downward**: Raw data → Graph → Cytoscape. Never the
  reverse. See [DEVELOPPER.md §2](DEVELOPPER.md#2-three-layer-architecture).
- `appState.selected` is the source of truth for selection. Do **not**
  add `cy.on("select" / "unselect")` listeners that write back to React
  state. See [DEVELOPPER.md §3](DEVELOPPER.md#3-selection-model).
- `src/renderer.ts` is the only file that calls Cytoscape APIs (plus
  `applyRuleHighlight`, the focused hover-paint helper).

## Testing (short version)

Every feature or fix ships with tests in the same commit. Pure
functions → Vitest; algorithms with edge cases → fast-check; renderer
structure → Vitest + Cytoscape headless; React event wiring → Vitest +
jsdom + `MockCy`. See
[DEVELOPPER.md §14](DEVELOPPER.md#14-testing).

## Design

Before any visual or interaction decision, consult [DESIGN.md](DESIGN.md).
If it's silent on a choice, follow [DESIGN.md §8](DESIGN.md#8-when-this-document-is-silent).


## Documenting

Every time a new feature or bug fix is added, the corresponding documentation(s) should be amended or corrected.