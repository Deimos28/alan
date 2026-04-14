# ALAN — Claude Code Instructions

This file is loaded automatically by Claude Code at the start of every session.
Read `CONTRIBUTING.md` for the full development rules. This file contains only
the instructions that need to be active in every conversation.

---

## When the user says "commit"

Generate the commit autonomously — do not ask the user for a message.

1. Run `npm test`. If any test fails, fix the failure before committing.
2. Run `npm run lint`. Fix any lint errors before committing.
3. Stage all relevant changed files (be specific — avoid `git add -A` unless
   you have confirmed there are no unintended files).
4. Write the commit message:
   - **Title** — terse, verb-first, prefixed with a gitmoji (https://gitmoji.dev/).
     Derived from the work done, not a restatement of the user's prompt.
     Examples: `✨ Add projection panel`, `🐛 Fix connect button visibility during drag`,
     `♻️ Decompose App.tsx into focused hooks`.
   - **Body** — explains *why* things were implemented the way they were:
     alternatives that didn't work, constraints encountered, design decisions
     that aren't obvious from the diff. This is the most important part — future
     agents and contributors will rely on it.

---

## Testing rules

Every feature or fix must include tests in the same commit. See `CONTRIBUTING.md`
Section 1 for the test stack. The short version:

- Pure functions → Vitest (no DOM)
- Algorithms with edge cases → fast-check (property-based)
- Renderer structure → Vitest + Cytoscape headless
- React/Cytoscape event wiring → Vitest + jsdom + `src/test-utils/mockCy.ts`

---

## Architecture rules (short version)

- Data flows **downward**: Raw data → Graph → Cytoscape. Never the reverse.
- `appState.selected` is the source of truth for selection. Do **not** add
  `cy.on("select"/"unselect")` listeners that write back to React state.
- The renderer (`src/renderer.ts`) is the only file that calls Cytoscape APIs.
- See `src/ARCHITECTURE.md` for the full decisions with rationale.
