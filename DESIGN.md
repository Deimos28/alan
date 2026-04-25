# ALAN — Design Principles

This document is the source of truth for visual and interaction decisions in
ALAN. When you're making a choice the codebase doesn't already constrain,
consult this document before inventing a pattern. When you're tempted to
deviate from it, log the tension to `NOTES.md` and ask.

The goal is a tool that is **clear and quietly beautiful**, not flashy.
Users live in this app for 30-minute analysis sessions. Beauty here means
*nothing fights for attention that doesn't deserve it*. If a choice is
between "elegant" and "obvious", choose obvious.

---

## 1. Principles, in priority order

When two principles conflict, the one listed first wins.

1. **Legibility before density before delight.** Every element must be
   readable at the chosen size. Density serves the analyst; delight serves
   no one if it costs a glance.
2. **Hierarchy through restraint, not emphasis.** Make the important thing
   stand out by making everything else quieter. Reach for *removing* visual
   weight before adding it.
3. **One signal per channel.** Colour means one thing. Weight means one
   thing. Border style means one thing. If you find yourself overloading a
   channel, you need a new channel or a simpler design.
4. **Predictability over cleverness.** Patterns repeat. A button looks like
   every other button at its tier. A section header looks like every other
   section header. Surprise is a bug.
5. **The canvas is the product.** Chrome supports the canvas. When chrome
   and canvas compete, chrome loses.

---

## 2. Visual language

### Colour

Two palettes, with strict separation of duties.

**Chrome palette (semantic tokens, defined in `index.css`)**
Used for everything that is not the graph itself: panels, borders, text,
buttons, selection states, focus rings.

| Token                    | Purpose                                                      |
| ------------------------ | ------------------------------------------------------------ |
| `--color-fg-strong`      | Primary text, headings.                                      |
| `--color-fg`             | Body text.                                                   |
| `--color-fg-muted`       | Secondary text, inactive labels.                             |
| `--color-fg-subtle`      | Tertiary text, hints.                                        |
| `--color-fg-faint`       | Disabled text, placeholders.                                 |
| `--color-panel-hover`    | Row/control hover background.                                |
| `--color-panel-active`   | Selected row background.                                     |
| `--color-divider`        | Hairline separators within a pane.                           |
| `--color-border`         | Default 1px borders (inputs, cards, default node fills).     |
| `--color-border-strong`  | Emphasized borders (focused inputs, hovered controls).       |
| `--color-accent`         | Selection, focus, primary action.                            |
| `--color-accent-soft`    | Tinted backgrounds for accent states.                        |
| `--color-override`       | Manual override indicator (violet).                          |
| `--color-danger`         | Destructive actions, error states.                           |

Components never hardcode hex. If you need a colour the tokens don't
provide, propose a new token before adding the colour inline.

**Graph palette (16 user-facing colours, used inside the canvas)**
slate · grey · red · orange · amber · yellow · lime · green · teal · cyan ·
blue · indigo · violet · purple · pink · white.

These appear in node fills, edge colours, rule chips, and inspector
swatches. They are *content*, not chrome. They never appear on buttons,
borders, or text.

The two palettes do not mix. A graph-palette blue is not the same blue as
`--color-accent`. They look similar by coincidence; they are not
interchangeable.

**Cytoscape stylesheet caveat.** Cytoscape cannot read CSS variables. JS
constants in `styling.ts` mirror token values for canvas use. Keep them
in sync manually; flag any drift.

### Typography

Sizes are deliberate. Don't introduce new ones without a reason.

| Class         | Size  | Use                                                       |
| ------------- | ----- | --------------------------------------------------------- |
| `text-[10px]` | 10 px | Dense table labels, metadata in inspector rows.           |
| `text-[11px]` | 11 px | Body text in dense panels (rule rows, tree, inspector).   |
| `text-xs`     | 12 px | Buttons, tabs, control labels.                            |
| `text-sm`     | 14 px | Inspector section headings, primary panel headings.       |
| `text-base`   | 16 px | App title, modal titles. Used sparingly.                  |

Weight: regular (400) is default. Use medium (500) for headings and
selected/active states. Avoid bold (700) entirely — it shouts.

Section headers use small-caps styling: `text-[10px] uppercase tracking-wide
text-(--color-fg-muted)`. This pattern is established; don't reinvent it.

Code, predicates, and identifiers (column names, predicate expressions,
`@`-prefixed system fields in raw form) use the mono font stack at the
same size as surrounding text.

### Shape

- **Radius.** Use `--radius-control` for everything that has a radius.
  Buttons, inputs, cards, swatches, node corners (in canvas styling).
  One radius across the system. Resist the urge to introduce a "smaller
  radius for small things" — it reads as inconsistency, not refinement.
- **Borders.** 1 px is default. 2 px is reserved for selection and focus
  affordances. Nothing else uses 2 px.
- **Shadows.** None, by default. The app is flat. If you genuinely need
  elevation (a popover, a dropdown menu), use the lightest possible shadow
  and propose a token for it.

### Spacing

Tailwind's default scale. Inside dense panels, prefer `gap-1` / `gap-1.5`;
between sections, `gap-3` / `gap-4`; pane padding is `p-3`. The density
target is intentional — the audience scans metadata, they don't browse.

When in doubt: tighter than feels comfortable on first impression. Loosen
only when something is genuinely unreadable.

---

## 3. Component patterns

### Buttons

Four tiers. Pick exactly one for any given button.

| Tier      | Visual                                                        | Use                                                  |
| --------- | ------------------------------------------------------------- | ---------------------------------------------------- |
| Primary   | Solid `--color-accent` fill, white text.                      | The single most important action in a context.       |
| Secondary | 1 px `--color-border` outline, transparent fill, fg-strong.   | Standard actions: Save, Load, Cancel.                |
| Tertiary  | No border, no fill, fg-muted text. Underline on hover.        | Navigation: "Back to Rules", inline links.           |
| Creation  | 1 px dashed `--color-border` outline, fg-muted text.          | Adding new things: "+ Add row", "+ Add column".      |

Rules:
- One Primary per visible context. If you have two, one is wrong.
- Destructive actions use Secondary styling with `--color-danger` text and
  border. They are never Primary.
- Disabled buttons drop to fg-faint and lose hover affordances. They do
  not change tier.

### Inputs and selects

- 1 px `--color-border`, transparent fill, `--radius-control`.
- Focused state: border becomes `--color-accent`, no glow, no ring.
- Inputs do not use placeholder text as a label. Labels sit above the
  input in `text-xs text-(--color-fg-muted)`.

### Rows (tree items, rule list items, table rows)

- Default: transparent background, fg text.
- Hover: `--color-panel-hover` background. Action buttons (reorder,
  delete) fade in at this point — they are hidden by default to keep the
  row quiet.
- Selected: `--color-panel-active` background, plus a 2 px
  `--color-accent` left bar inset to the row.
- Selection takes precedence over hover. A selected row that is also
  hovered does not change.

### Section headers

`text-[10px] uppercase tracking-wide text-(--color-fg-muted)`, with a
hairline `--color-divider` border-bottom and `pb-1 mb-2` spacing. This is
the only acceptable section header pattern in panels.

### Swatches (colour pickers, rule value chips)

20 px squares with `--radius-control` corners. 1 px `--color-border`
outline at rest. Selected swatch: `ring-2 ring-(--color-accent)
ring-offset-2`. Use the graph palette only — never chrome tokens.

### Icons

Unicode glyphs only: ✓ (rule fired) · (rule didn't fire) ⚠ (error or
heterogeneous lifted edge) ◆ (manual override) ↑ ↓ × (reorder, delete).
Don't introduce an icon library. If a glyph doesn't exist for what you
need, use a text label.

---

## 4. Canvas (graph) styling

The canvas has its own visual rules because Cytoscape is its own world.

- **Default node fill:** `DEFAULT_NODE_FILL` (near-white). The graph
  palette only applies when a rule or override sets it.
- **Default node border:** 1 px `DEFAULT_NODE_BORDER`. Heavy borders
  (2+ px) are reserved for selection.
- **Compound parent labels:** anchored top-left inside the parent's
  border, in `--color-fg-muted` equivalent.
- **Leaf labels:** centered inside the node, in fg-strong equivalent.
- **Edges:** default 1 px, with a small `target-arrow-shape: triangle`.
  Direction is meaningful; show it.
- **Lifted edges** (crossing a collapsed boundary): dashed line, same
  arrowhead. The `⚠ N` badge floats near the midpoint when the
  underlying edges disagree on style.
- **Selection ring:** 2 px `--color-accent`, no offset on the canvas
  (offset is a chrome pattern; the canvas doesn't have room for it).
- **Rule-applied fills:** retain `background-opacity: 0.5` so they read
  as derived rather than intrinsic. Manual overrides render at full
  opacity and carry the `◆` glyph in `--color-override`. This visual
  distinction is load-bearing — do not flatten it.

Hover and drag affordances on the canvas should be subtle. The canvas is
working space; it should not feel like a video game.

---

## 5. Interaction principles

### Selection is the spine

`appState.selected` is the single source of truth. Canvas, tree, rules
list, and inspector all derive from it. Never introduce a parallel
selection state. If a feature seems to need one, it probably needs to
re-think what "selected" means in that context, or use a transient hover
state instead.

### Master-detail, in place

When the user drills into something (a rule, a node, an edge), the
detail view replaces the list view in the same pane with a "← Back" tertiary
button. Don't open modals for editing structured content. Modals are
reserved for genuinely modal decisions (confirm destructive action,
load file).

### Empty states are intentional

When a panel or section has nothing to show, say so plainly in
`text-xs text-(--color-fg-muted)` with a single sentence and, if
applicable, the button to create the missing thing. No illustrations,
no animations, no encouragement.

### Errors are quiet until they need to shout

Validation errors on inputs: red border, red helper text below the
input. Don't shake the field, don't pop a toast. The user knows what
they typed.

System errors that block work: a banner at the top of the affected pane
in `--color-danger`, with a clear next action. Toasts are for transient
confirmation ("View saved"), not errors.

### Keyboard

Every primary action has a keyboard path. Selection moves with arrows in
the tree; Enter drills in; Escape backs out. New features must define
their keyboard behaviour at design time, not as an afterthought.

---

## 6. What this product is not

It helps to be specific about the things ALAN deliberately is not, so
that future features don't drift toward them.

- **Not Notion.** Generous whitespace, illustrations, and friendly
  empty states are wrong for this audience.
- **Not Figma.** Floating panels, infinite canvas chrome, and tool
  palettes that hover over content are not our model. We have three
  panes; use them.
- **Not a dashboard.** No KPI tiles, no sparklines in the chrome, no
  "good morning" greeting. The user came here to work.
- **Not a presentation tool.** The graph is for analysis, not export to
  a slide. Aesthetic choices that would look great in a screenshot but
  cost legibility in a 200-node session are wrong.

---

## 7. When this document is silent

If you face a decision this document doesn't cover:

1. Look for an existing pattern in the codebase that solves a similar
   problem. Match it.
2. If no pattern exists, pick the simpler, quieter option. Add a brief
   note to `NOTES.md` describing the decision and why.
3. If the choice feels load-bearing — affecting how users will think
   about the product, not just how one screen looks — stop and ask.

This document is meant to be amended, not worked around. If you find a
recurring need that contradicts a rule here, raise it. The rule is
probably wrong.