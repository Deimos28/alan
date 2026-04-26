# ALAN

**A Layered Architecture Navigator.** A desktop-style analysis tool for
making coupling between systems visible. Two graphs live on the same
set of nodes — a **containment hierarchy** (where things live) and a
**non-directional relationship graph** (how things interact). Collapse a
node and its edges propagate upward to the visible ancestor; expand it
and the structure unfolds again. Couplings invisible at one level become
obvious at another.

## Why it exists

Complex systems fail at boundaries. Not because individual components are
poorly designed, but because **coupling between systems that should be
independent** goes undetected until something breaks.

A water tank for a galley coffee machine and a door pressure valve share
physical space inside an aircraft compartment. A redundant supply chain
turns out to route both critical components through the same shipping
lane. A "utility" module in a codebase has quietly become a hidden
dependency for half the system. None of these couplings are visible in the
diagrams the teams already have.

ALAN exists to put two graphs on the same nodes and let you collapse the
hierarchy. The picture changes; the relations stay drawn. The invisible
becomes visible.

## Quickstart

```sh
npm install
npm run dev          # open http://localhost:5173
```

Drag a `.csv` onto the canvas, pick the columns that define the
hierarchy, optionally pick a column for connectivity, and you have a
graph. Save the session as a `.buda.zip`; re-open later, or share with a
colleague.

## Documentation

- **[USER_MANUAL.md](USER_MANUAL.md)** — how to use ALAN end-to-end:
  UI tour, importing data, projections, formatting rules, manual
  overrides, save / load, keyboard shortcuts.
- **[DEVELOPPER.md](DEVELOPPER.md)** — architecture, render pipeline,
  expression language, save format, testing strategy, commit
  workflow, anti-patterns, decision log.
- **[DESIGN.md](DESIGN.md)** — visual and interaction principles:
  colour, typography, spacing, component patterns, canvas styling,
  the structural pass history that shaped the current chrome.
- **[ROADMAP.md](ROADMAP.md)** — what's shipped, what's next
  (DuckDB, autocomplete polish, scale work), known limitations,
  domain invariants, open questions.

## License & attribution

Internal tool. All commit history is public on the project's git
repository; the commit messages carry the *why* behind the code (see
[DEVELOPPER.md §15](DEVELOPPER.md#15-commit-workflow)). Contributions
follow the workflow in DEVELOPPER.md.
