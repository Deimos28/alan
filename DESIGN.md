# ALAN — Design Principles

Source of truth for visual and interaction decisions. When you're making a
choice the codebase doesn't already constrain, consult this document before
inventing a pattern. When you're tempted to deviate, log the tension to
[ROADMAP.md](ROADMAP.md) ▸ "Design notes" and ask.

For the architectural reasons behind these patterns — why selection lives
where it does, why the canvas can't read CSS variables, why the pipeline
splits into a renderGraph + applyRuleHighlight pair — see
[DEVELOPPER.md](DEVELOPPER.md). For end-user behaviour see
[USER_MANUAL.md](USER_MANUAL.md).

The goal is a tool that is **clear and quietly beautiful**, not flashy.
Users live in this app for 30-minute analysis sessions. Beauty here means
*nothing fights for attention that doesn't deserve it*. If a choice is
between "elegant" and "obvious", choose obvious.

---

## Table of contents

1. [Principles, in priority order](#1-principles-in-priority-order)
2. [Visual language](#2-visual-language)
3. [Component patterns](#3-component-patterns)
4. [Canvas (graph) styling](#4-canvas-graph-styling)
5. [Interaction principles](#5-interaction-principles)
6. [What this product is not](#6-what-this-product-is-not)
7. [Pass history — how the chrome got here](#7-pass-history--how-the-chrome-got-here)
8. [When this document is silent](#8-when-this-document-is-silent)

---

## 1. Principles, in priority order

When two principles conflict, the one listed first wins.

1. **Legibility before density before delight.** Every element must be
   readable at the chosen size. Density serves the analyst; delight serves
   no one if it costs a glance.
2. **Hierarchy through restraint, not emphasis.** Make the important thing
   stand out by making everything else quieter. Reach for *removing*
   visual weight before adding it.
3. **One signal per channel.** Colour means one thing. Weight means one
   thing. Border style means one thing. If you find yourself overloading
   a channel, you need a new channel or a simpler design.
4. **Predictability over cleverness.** Patterns repeat. A button looks
   like every other button at its tier. A section header looks like
   every other section header. Surprise is a bug.
5. **The canvas is the product.** Chrome supports the canvas. When chrome
   and canvas compete, chrome loses.

---

## 2. Visual language

### Colour

Two palettes, with strict separation of duties.

**Chrome palette** (semantic tokens, defined in
[src/index.css](src/index.css)) — used for everything that is not the graph
itself: panels, borders, text, buttons, selection states, focus rings.

| Token                    | Purpose                                                      |
| ------------------------ | ------------------------------------------------------------ |
| `--color-fg-strong`      | Primary text, headings (Section / Inspector).                |
| `--color-fg`             | Body text.                                                   |
| `--color-fg-muted`       | Secondary text, inactive labels.                             |
| `--color-fg-subtle`      | Tertiary text, hints.                                        |
| `--color-fg-faint`       | Disabled text, placeholders.                                 |
| `--color-wordmark`       | App wordmark only — one slate step lighter than fg-strong.   |
| `--color-canvas`         | Default white surface (right column, inspectors).            |
| `--color-panel`          | Faint left-panel background (chrome, slightly tinted).       |
| `--color-panel-hover`    | Row / control hover background.                              |
| `--color-panel-active`   | Selected row background.                                     |
| `--color-divider`        | Hairline separators within a pane.                           |
| `--color-border`         | Default 1px borders (inputs, cards, default node fills).     |
| `--color-border-strong`  | Emphasised borders (focused inputs, hovered controls).       |
| `--color-accent`         | Selection, focus, primary action.                            |
| `--color-accent-hover`   | Hover state for accent surfaces.                             |
| `--color-accent-soft`    | Tinted backgrounds for accent states.                        |
| `--color-override`       | Manual override indicator (violet).                          |
| `--color-danger`         | Destructive actions, error states.                           |
| `--color-warning`        | Predicate errors, ⚠ heterogeneous-edge badge.                |
| `--color-success`        | Trace ✓ "applied" status.                                    |

Components never hardcode hex. If you need a colour the tokens don't
provide, propose a new token in `index.css` before adding the colour
inline. The remaining hex values in
[src/styling.ts](src/styling.ts) are deliberate — Cytoscape can't read CSS
variables, so the canvas-side palette is mirrored as JS constants. Keep
them in sync manually.

**Graph palette** (16 user-facing colours, used inside the canvas):

```
slate · grey · red · orange · amber · yellow · lime · green ·
teal · cyan · blue · indigo · violet · purple · pink · white
```

These appear in node fills, edge colours, rule chips, and inspector
swatches. They are *content*, not chrome. They never appear on buttons,
borders, or text.

The two palettes do not mix. A graph-palette blue is not the same blue as
`--color-accent`. They look similar by coincidence; they are not
interchangeable.

### Typography

Sizes are deliberate. Don't introduce new ones without a reason.

| Class         | Size  | Use                                                           |
| ------------- | ----- | ------------------------------------------------------------- |
| `text-[10px]` | 10 px | SubsectionHeader, dense table labels, inspector tab labels, status badges, trace rows. |
| `text-[11px]` | 11 px | Body text in dense panels (rule rows, tree, inspector rows).  |
| `text-xs`     | 12 px | Buttons, control labels, table cells, header context.         |
| `text-sm`     | 14 px | SectionHeader, primary panel headings, inspector subtitle anchors. |
| `text-base`   | 16 px | Inspector header (selected element), modal titles.            |
| `text-2xl`    | 24 px | App wordmark "ALAN" — the only place this size appears.       |

Weight: regular (400) is default. **Medium (500)** for selected/active row
text. **Semibold (600)** for SectionHeader / SubsectionHeader / inspector
header / inspector tab labels. **Bold (700)** is reserved for the wordmark
and nothing else. Avoid bold elsewhere — it shouts.

**Font families.** Inter (system-ui fallback) for chrome.
`ui-monospace` for code, predicates, identifiers (column names,
predicate expressions, `@`-prefixed system fields in raw form). Same
size as surrounding text. The app wordmark uses
`--font-rounded` (Varela Round, self-hosted via
`@fontsource/varela-round`) — the only place a non-Inter font appears
in chrome. The full expansion ("ALAN is a Layered Architecture
Navigator") lives in the wordmark's `title` tooltip rather than as
visible chrome.

### Shape

- **Radius.** `--radius-control` (6 px) for buttons, inputs, swatches,
  tabs. `--radius-panel` (8 px) for surfaces. Tree rows use 5 px (visual
  consistency with the dense list — feels less like a control, more like
  a row of metadata). One radius per role; resist introducing a "smaller
  radius for small things".
- **Borders.** 1 px is default. **2 px is reserved for selection and
  focus** affordances — selected tree row left bar, selected inspector
  tab underline, focused input border. Nothing else uses 2 px.
- **Shadows.** None, by default. The app is flat. The only exceptions are
  the floating "Connect nodes" button (elevated above the canvas) and the
  modal `ProjectionPanel` (when used non-embedded, deferred to confirm
  dialogs).

### Spacing — three differentiated tiers

Pass 5 (commit `4c69037`) standardised the rhythm. Don't reach for
`gap-4` / `gap-6` without a reason.

| Tier   | Use                                          | Tailwind values                       |
| ------ | -------------------------------------------- | ------------------------------------- |
| Small  | Within rows / controls                       | `gap-1` · `gap-1.5` · `gap-2` · `gap-2.5` · `py-1.5` |
| Medium | Between related controls in a section        | `gap-3` · `pt-3` · `pb-2`             |
| Large  | Between major sections                       | `pt-5` + `border-t` (SectionHeader)   |

Horizontal padding is **always `px-6`** at the chrome level (header,
panel, inspector tabs, tab body, section / subsection headers, rule
rows). Inner content elements (e.g. SchemaPanel column rows) inherit the
same alignment. Tree rows use `margin: 0 12px` so the rounded-rect rows
read as inset from the column edges.

When in doubt: tighter than feels comfortable on first impression.
Loosen only when something is genuinely unreadable.

---

## 3. Component patterns

All components ship through [src/ui/](src/ui/) primitives or use the same
Tailwind utilities. Match an existing pattern before inventing one.

### Buttons (`src/ui/Button.tsx`)

Four tiers. Pick exactly one for any given button.

| Tier      | Visual                                                        | Use                                                  |
| --------- | ------------------------------------------------------------- | ---------------------------------------------------- |
| Primary   | Solid `--color-accent` fill, white text.                      | The single most important action in a context.       |
| Secondary | 1 px `--color-border` outline, transparent fill, fg-strong.   | Standard actions: Save, Load, Cancel.                |
| Tertiary  | No border, no fill, fg-muted text. Underline / panel-hover bg on hover. | Navigation: "Back to Rules", inline links. |
| Danger    | Transparent fill, `--color-danger` text.                      | Destructive actions (× delete, Dismiss banner).      |

Plus a `dashed` Creation escape that overrides any tier with a dashed
border on transparent fill — used for `+ Add row`, `+ Add column`,
`+ Add Projection`.

Sizes:
- `sm` — `px-3 py-1.5 text-xs`. The default for dense panels.
- `md` — `px-4 py-2 text-sm`. Prominent CTAs (Apply, Save, Confirm).

Rules:
- One Primary per visible context. If you have two, one is wrong.
- Destructive actions use Danger styling, not Primary.
- Disabled buttons drop to fg-faint and lose hover affordances. They do
  not change tier.
- Inline icon-only affordances (e.g. the 18 px `×` in the embedded
  ProjectionPanel header) bypass `Button` for density. Logged in
  [ROADMAP.md](ROADMAP.md) ▸ "Design notes" — revisit if a third dense
  use case appears.

### Inputs and selects

- 1 px `--color-border`, transparent fill, `--radius-control`.
- Focused state: border becomes `--color-accent`, no glow, no ring.
- Inputs do not use placeholder text as a label. Labels sit above the
  input in `text-xs text-(--color-fg-muted)`.

### Search box ([src/ui/SearchBox.tsx](src/ui/SearchBox.tsx))

A status-bar-only primitive: a small bordered field with the `⌕`
magnifier prefix, an `<input>`, an in-field clear `×`, and an
external mode-toggle button (`Aa` for name mode, `ƒ(x)` for
expression mode). The toggle's *current* state is shown — clicking
flips. When expression mode is active the input renders in
`font-mono` so DSL predicates read as code, and the toggle button
takes the accent-tinted "selected" treatment used elsewhere for
toggled-on controls (selected swatch, selected size token).

### Section headers

Three tiers across the app. Use the right primitive for each.

- **`SectionHeader`** ([src/ui/SectionHeader.tsx](src/ui/SectionHeader.tsx))
  — top-level pipeline-stage labels (Data, Projection, Formatting Rules,
  Tree, Inspector tabs as a strip). `text-sm font-semibold
  text-(--color-fg-strong)` with `border-t border-(--color-divider)`,
  `pt-5 pb-2 px-6 gap-2`. Optional `actions` slot below the title for
  +Add controls / inline help / the projection picker.

- **`SubsectionHeader`** ([src/ui/SubsectionHeader.tsx](src/ui/SubsectionHeader.tsx))
  — nested groupings inside a stage (Column types, Derived columns).
  `text-[10px] font-semibold uppercase tracking-wider
  text-(--color-fg-muted)` with `pt-3 pb-1.5 px-6 gap-2`. No top border
  — the parent SectionHeader's `pb-2` already provides air. Actions slot
  is inline-trailing.

- **`InspectorHeader`** ([src/ui/InspectorHeader.tsx](src/ui/InspectorHeader.tsx))
  — selected-element header in the middle panel. `text-base
  font-semibold` title + optional `text-[11px] text-(--color-fg-muted)`
  breadcrumb subtitle, `gap-0.5` between them. ◆ override marker on the
  right. `px-6 pt-4 pb-3 gap-2`.

### Inspector tabs (`src/ui/InspectorTabs.tsx`)

Underline-style strip below the InspectorHeader. `role="tablist"` /
`role="tab"` / `aria-selected` / `aria-controls`. Tabs marked `hidden`
are filtered out, not rendered as disabled — every visible tab promises
content.

`text-[10px] font-semibold uppercase tracking-wider`. Active tab carries
`border-b-2 border-(--color-accent) text-(--color-fg-strong)`. Inactive
tabs use `border-transparent text-(--color-fg-muted)` with
`hover:text-(--color-fg)`. `px-6 gap-3 py-2`.

### Rows (tree items, rule list items, table rows)

- **Default** — transparent background, fg text.
- **Hover** — `--color-panel-hover` background. Row action buttons
  (reorder, delete) fade in at this point — they are hidden by default
  to keep the row quiet. Implemented via Tailwind `group` /
  `group-hover:visible` (commit `39db92b`).
- **Selected** — `--color-panel-active` background, plus a 2 px
  `--color-accent` left bar via `inset box-shadow: 2px 0 0
  var(--color-accent)`. The shadow is reserved on every row in
  transparent form so the swap is purely visual — labels don't shift
  horizontally between selections (commit `0e2130c`).
- Selection takes precedence over hover. A selected + hovered row does
  not change.

The same selected-row treatment applies to the **data-table rows
backing the current node selection** (`TableView.__row--selected`), so
"selected on the canvas / tree" reads identically wherever the row
appears. The mapping is selection → leaf rows: a leaf maps to its row,
a parent maps to every leaf row in its subtree. See
[DEVELOPPER.md §3](DEVELOPPER.md#3-selection-model) for the wiring.

### Swatches (colour pickers, rule value chips)

20 px squares with `--radius-control` corners. 1 px `--color-border`
outline at rest. Selected swatch: `ring-2 ring-(--color-accent)
ring-offset-2`. Use the **graph palette only** — never chrome tokens.

### Status icons

Unicode glyphs only:

- ✓ — applied (winning rule in the trace cascade), `--color-success`
- ◆ — manual override, OR a fired-but-overridden rule in the trace,
  `--color-override`
- · — rule didn't fire (`--color-fg-subtle`)
- ∅ — null predicate (skipped, `--color-fg-subtle`)
- ⚠ — predicate error or heterogeneous lifted-edge badge,
  `--color-warning`
- ↑ ↓ × — reorder, delete (row-hover only)
- Tree expand/collapse — small inline-SVG chevron (1.75 px stroke,
  same shape as Wikimedia Codex `mw-ui-icon-wikimedia-expand`) that
  rotates 90° between collapsed (right) and expanded (down). Stroke
  glyph rather than a Unicode filled triangle so it matches the rest
  of the chrome's line-art icon set; the SVG lives inline in
  `NodeTree.tsx` to avoid pulling in an icon library.
- › — breadcrumb separator in the inspector header subtitle
- ⌕ — magnifier prefix in the status-bar search box (U+2315 SYSTEM
  MARK MAGNIFIER, line-art monochrome — no emoji)

Don't introduce an icon library. If a glyph doesn't exist for what you
need, use a text label.

### Density and tabular data

Inspector rows (`InspectorRow`) form a compact register: `min-h-[18px]`
between rows, label + value in a single line. Tabular metadata in the
RulesPanel uses `tabular-nums` for the matches counter so columns align
even when counts differ in width.

---

## 4. Canvas (graph) styling

Cytoscape is its own world; the canvas has its own visual rules.

- **Default node fill:** `DEFAULT_NODE_FILL` (#fafafa, near-white). The
  graph palette only applies when a rule or override sets it. Pre-Stage 1
  the canvas used 0.5 background-opacity + a 2 px dark border, which read
  as "outer frame around a faded inner shape" rather than one shape per
  node — replaced with full saturation + a 1 px border (commit `28d291a`).
- **Default node border:** 1 px `DEFAULT_NODE_BORDER` (slate-400,
  #94a3b8). Stage 1 fix-up (commit `5d70524`) bumped this from slate-200
  so nodes read as figures, not edges. Heavy borders (2+ px) are reserved
  for selection.
- **Compound parent labels:** anchored below the parent's border, same
  position as leaf labels (commit `8ad78e9`). Both use
  `text-valign: "bottom"` with `text-margin-y: 6` so leaf and compound
  labels stack uniformly below their shape.
- **Edges:** default 1 px, no arrowhead. ALAN edges have no source /
  target semantics (§8 of [DEVELOPPER.md](DEVELOPPER.md)); arrowheads
  would misrepresent the domain.
- **Lifted edges** (crossing a collapsed boundary): dashed line, no
  arrowhead. The `⚠ N` badge floats near the midpoint when the
  underlying canonical edges disagree on style.
- **Selection ring:** 3 px `--color-accent` (#3b82f6 in canvas RGB), no
  offset on the canvas. The chrome's accent-with-offset pattern doesn't
  fit — the canvas doesn't have room for it.
- **Rule-applied fills:** at full saturation. Manual overrides do not
  carry a canvas-level marker today; the inspector ◆ is the single
  source of truth. Logged in [ROADMAP.md](ROADMAP.md) ▸ "Design notes"
  in case the design wants a canvas-level override differentiator
  later.
- **Rule-hover halo** (`.rule-hover-match`): violet
  (`--color-override`) overlay at 0.18 opacity for nodes, 0.25 for
  edges. Picked over a colour swap so per-node fills stay legible
  underneath. Violet because the rest of the app codes "rule
  cause/effect" in violet (override badge, override-applied trace).
- **Tree-hover** (`.tree-hovered`): 2 px sky-blue border. Lighter than
  selection — the rule is "hovered ≠ selected".
- **Drop target during drag** (`.cy-drop-target`): 3 px amber border.
  Brief and obvious; the user is mid-action and needs immediate feedback.

- **Placement of large graphs:** over the overview budget the canvas
  arranges itself — a nested grid of what is visible, siblings in label
  order, each container wider than tall. Predictability over cleverness:
  the same data always gives the same picture, and a box is where its
  name says it is. Opening or closing a container reflows the grid and
  keeps that box where it is on screen. Nodes are not draggable there
  and the Layout menu is disabled with a tooltip, not hidden — the user
  should see that layout exists and why it is not on offer.

Hover and drag affordances on the canvas should be subtle. The canvas is
working space; it should not feel like a video game.

---

## 5. Interaction principles

### Selection is the spine

`appState.selected` is the single source of truth. Canvas, tree, rules
list, and inspector all derive from it. Never introduce a parallel
selection state. If a feature seems to need one, it probably needs to
re-think what "selected" means in that context, or use a transient hover
state instead. See [DEVELOPPER.md §3](DEVELOPPER.md#3-selection-model).

### Master-detail, in place

When the user drills into something (a rule, a node, an edge), the detail
view replaces the list view in the same pane with a "← Back" tertiary
button. **Don't open modals for editing structured content.** Modals are
reserved for genuinely modal decisions (confirm destructive action, load
file, CSV import column picker).

### Tabs over stacked sections

When a single context has more than ~3 stacked sections, prefer a tab
strip over a long scroll. The inspector demonstrates the pattern: Data /
Aggregates / System / Style / Trace. Tabs that have nothing to show are
filtered out, not disabled.

### Empty states are intentional

When a panel or section has nothing to show, say so plainly in
`text-xs text-(--color-fg-muted)` with a single sentence and, if
applicable, the button to create the missing thing. No illustrations,
no animations, no encouragement.

### Errors are quiet until they need to shout

Validation errors on inputs: red border, red helper text below the input.
Don't shake the field, don't pop a toast. The user knows what they typed.

System errors that block work: a banner at the top of the affected pane
in `--color-danger`, with a clear next action and a `Dismiss` button.
Toasts are for transient confirmation ("View saved"), not errors.

### Keyboard

Every primary action has a keyboard path. New features must define their
keyboard behaviour at design time, not as an afterthought.
[USER_MANUAL.md ▸ Keyboard shortcuts](USER_MANUAL.md#keyboard-shortcuts)
is the user-facing reference.

### Hover effects are one-way

Rule hover lights up matching nodes on the canvas via a CSS class. The
React side owns the hover state; the renderer paints. There are no
bidirectional listeners between Cytoscape and React state — see
[DEVELOPPER.md §3](DEVELOPPER.md#3-selection-model).

---

## 6. What this product is not

It helps to be specific about what ALAN deliberately is not, so future
features don't drift toward them.

- **Not Notion.** Generous whitespace, illustrations, and friendly
  empty states are wrong for this audience.
- **Not Figma.** Floating panels, infinite canvas chrome, and tool
  palettes that hover over content are not our model. We have three
  panes; use them.
- **Not a dashboard.** No KPI tiles, no sparklines in the chrome, no
  "good morning" greeting. The user came here to work.
- **Not a presentation tool.** The graph is for analysis, not export to
  a slide. Aesthetic choices that look great in a screenshot but cost
  legibility in a 200-node session are wrong.
- **Not a CRUD app.** The user is writing rules and rebuilding
  projections, not filling out forms. Forms are minimal and dense.
- **Not a video game.** Hover affordances on the canvas are subtle. No
  springy animations, no "delight" moments, no easter eggs in working
  surfaces.

---

## 7. Pass history — how the chrome got here

The current chrome is the result of five sequential structural / density
passes (commits `0ced90f` through `4c69037`). This section is the
short history; the commit bodies have the detailed *why*.

**Pass 1 — Unify the left panel** (commit `0ced90f`).
Replaced a Data/Graph tab toggle with a single scrollable Data → Projection
→ Formatting Rules pipeline. Tabs hid the causal flow between stages and
made cell-editing feel disconnected from rule authoring. The three
SectionHeaders (Data / Projection / Formatting Rules) are now visible
simultaneously, reading as a vertical pipeline rather than three peers.
Introduced `SubsectionHeader` for nested groupings (Column types, Derived
columns) so the rhythm Stage Heading → Subsection Heading → Content reads
at distinct visual weights.

**Pass 2 — Anchor the middle panel as the selection-context column**
(commit `0e2130c`). The middle panel used to feel like quiet sidebar
chrome next to the canvas. Three changes flipped that: a prominent
`InspectorHeader` (large title + breadcrumb subtitle + ◆), an
`InspectorTabs` strip with five tabs (Data / Aggregates / System / Style
/ Trace) replacing one long scroll, and a 2 px accent left bar on the
selected tree row that visually ties to the inspector. Left panel switched
from `bg-white` to `bg-(--color-panel)` (~1% luminance shift) so the middle
panel reads as the primary content surface and the left as editor chrome.

**Pass 3 — Make rules debuggable** (commit `1333535`). Three signals
added without touching rule evaluation: a "matches N" counter per rule
(faint at 0, muted otherwise), an overridden ◆ badge for fully-shadowed
rules (matches > 0 but wins = 0), and hover highlighting that lights up
matching elements on the canvas via a violet halo. The trace tab also
distinguishes ✓ applied (winning rule) from ◆ overridden (fired but
beaten). All four signals share the violet semantic with manual overrides.

**Pass 4 — Promote the header to a product wordmark** (commit `989833c`).
Replaced `text-sm font-semibold "ALAN"` (which read as another section
header) with `text-lg font-bold "ALAN"` + an inline subtitle "Layered
Architecture Navigator" + the active projection name on the right. Header
height shrunk from h-16 to h-14 (and Pass 5 took it down further to h-12)
— single-row layout makes the extra space unnecessary.

**Pass 5 — Density polish** (commit `4c69037`). Standardised the spacing
tiers (small / medium / large), unified horizontal padding on `px-6`
across all chrome, tightened section paddings (`pt-7 pb-3` → `pt-5
pb-2`), shrunk inspector tab body and tree rows, and migrated remaining
raw hex colours in `ProjectionPanel.css` and `TableView.css` to semantic
tokens. No typography sizes changed — the goal was rhythm, not legibility.
Header dropped to h-12; the canvas reclaimed the saved chrome height.

The combined effect across the five passes is a chrome that:

- reads top-down as a left-to-right pipeline
  (data → projection → rules → canvas → inspector)
- tabs into focused sections rather than scrolling through a long list
- exposes rule debugging signals in three places (rule list, hover halo,
  inspector trace) without inventing a new UI surface for it
- uses one design vocabulary for headers, rows, swatches, tabs, buttons.

---

## 8. When this document is silent

If you face a decision this document doesn't cover:

1. Look for an existing pattern in the codebase that solves a similar
   problem. Match it.
2. If no pattern exists, pick the simpler, quieter option. Add a brief
   note to [ROADMAP.md ▸ Design notes](ROADMAP.md#design-notes-deferred-or-on-hold) describing the
   decision and why.
3. If the choice feels load-bearing — affecting how users will think
   about the product, not just how one screen looks — stop and ask.

This document is meant to be amended, not worked around. If you find a
recurring need that contradicts a rule here, raise it. The rule is
probably wrong.
