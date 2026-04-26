# Out-of-stage notes

Items spotted during the staged UX refactor that are deliberately not fixed
in the current stage. Keep one-liners; the goal is to remember, not to plan.

## Domain invariants (always-on rules)

- **Edges are non-directional.** ALAN has no source/target semantics; no
  arrowheads on canvas, no source→target language in chrome or copy. A
  rendered edge represents a connection, not a directed relationship.
- **Node labels render below the node, always.** Leaves and compounds use
  the same anchor (text-valign:"bottom") so the canvas reads consistently.
  Don't move labels inside the rectangle or above the border.

## Fixtures

- `case-l-visual-leaves.csv` — exercises the Visual Leaves Only rule
  (ARCHITECTURE.md). Import settings: hierarchy = `group`, `leaf`; edge
  column = `connected_to`. Produces three of the four spec edges
  (`a1—b1`, `a1—groupB`, `groupA—b1`). The fourth, `groupA—groupB`,
  cannot come from the CSV — `buildGraphFromProjection` always uses the
  row's leaf as the edge source. Create it manually after import:
  shift-select the two group nodes on the canvas and click "Connect
  nodes". Then exercise the four collapse states from ARCHITECTURE.md's
  Visual Leaves Only worked example.

## From stage 2

- Inspector Reset buttons at `text-[11px]` are tertiary in spirit but
  bypass the Button component for density. The smallest Button size
  (`sm`) is `text-xs` (12 px), which loosens the dense inspector layout.
  Revisit if a third dense-tertiary use case appears — that's when an
  `xs` size or `density` prop earns its keep.

## From stage 1

- Cytoscape has no working `:hover` pseudo-class — the old `node:hover`
  stylesheet rule was invalid and silently misapplied as a plain `node`
  rule. Removed in stage 1. If we want a real cursor-hover state on canvas
  nodes, wire `cy.on('mouseover'/'mouseout')` to add/remove a `cy-hover`
  class, then style `node.cy-hover` in the stylesheet (mirrors the existing
  `node.tree-hovered` pattern).
- Canvas does not differentiate rule-driven from manual-override fills.
  Inspectors show the `◆` marker and `--color-override` token; the canvas
  treats both identically. If the design wants a canvas-level override
  marker (e.g., a small glyph or a different border treatment), it's a
  separate stage.
- `NodeTree.tsx` swatch uses `DEFAULT_NODE_COLOUR` (slate) so the chip
  stays visible against the panel background. The canvas now uses the
  near-white `DEFAULT_NODE_FILL`. If we ever want them to match, the tree
  chip will need a 1 px border so a near-white fill is still visible.
