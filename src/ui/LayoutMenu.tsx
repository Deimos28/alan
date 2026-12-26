// ---------------------------------------------------------------------------
// LayoutMenu — status-bar dropdown that runs a Cytoscape layout against
// the current node selection (or the whole graph if nothing is selected).
//
// Same dropdown-menu pattern as ViewSwitcher's ⋯ menu: a single button
// opens an absolute-positioned menu of layout names; clicking an item
// fires onApply(name) and closes the menu. Click-outside via a document
// mousedown handler keyed on a wrapper ref.
//
// The menu hosts only Cytoscape's built-in layouts so we don't add any
// dependency. cose is the default first item — it's what most users mean
// when they say "auto-layout".
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState } from "react";

export type LayoutName =
  | "cose"
  | "breadthfirst"
  | "circle"
  | "concentric"
  | "grid"
  | "random";

interface LayoutDef {
  name: LayoutName;
  /** Display label — friendlier than the Cytoscape internal name. */
  label: string;
  /** One-line description for the title attribute. */
  hint: string;
}

const LAYOUTS: readonly LayoutDef[] = [
  { name: "cose",         label: "Force-directed", hint: "Spring-embedder; nodes repel, edges pull. Good general-purpose layout." },
  { name: "breadthfirst", label: "Hierarchical",   hint: "Tree-style top-down breadth-first arrangement." },
  { name: "circle",       label: "Circle",         hint: "Place every node on a single ring." },
  { name: "concentric",   label: "Concentric",     hint: "Concentric rings ordered by node degree." },
  { name: "grid",         label: "Grid",           hint: "Snap to a regular row/column grid." },
  { name: "random",       label: "Random",         hint: "Drop every node at a random position." },
];

interface Props {
  /** True when nodes are currently selected on the canvas. Drives the
   *  button's title attribute so the user knows whether the layout will
   *  affect the selection or the whole graph. */
  hasSelection: boolean;
  /** True when the app lays the graph out itself (a large graph: a nested
   *  grid of what is visible, recomputed on every render). A layout engine
   *  has nothing to arrange then, so the button is disabled and says why. */
  automatic?: boolean;
  onApply: (name: LayoutName) => void;
}

export default function LayoutMenu({ hasSelection, automatic = false, onApply }: Props) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={automatic}
        aria-haspopup="menu"
        aria-expanded={open}
        title={
          automatic
            ? "Large graphs are laid out automatically"
            : hasSelection
              ? "Auto-layout the selected nodes"
              : "Auto-layout the whole graph"
        }
        // Match the standard sm Button used by Save / Load — same
        // height, same padding, same border weight. Trailing ▾ is a
        // dropdown affordance picked up by every menu in the chrome.
        className={[
          "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs",
          "rounded-(--radius-control) border border-(--color-border)",
          "bg-transparent text-(--color-fg-strong)",
          "hover:border-(--color-border-strong) hover:bg-(--color-panel-hover)",
          "cursor-pointer transition-colors leading-none",
          // Same disabled treatment as ui/Button.
          "disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent",
        ].join(" ")}
      >
        <span>Layout</span>
        <span aria-hidden="true" className="text-(--color-fg-muted) text-[9px]">▾</span>
      </button>
      {open && !automatic && (
        <div
          role="menu"
          aria-label="Apply auto-layout"
          // bottom-full anchors the menu ABOVE the button so it doesn't
          // disappear off the bottom of the viewport (status bar lives
          // at the bottom edge). min-w-44 keeps the menu wide enough to
          // host the longest label without wrapping.
          className="absolute right-0 bottom-full mb-1 min-w-44 z-50 bg-white border border-(--color-border) rounded-(--radius-panel) shadow-lg p-1"
        >
          {LAYOUTS.map((l) => (
            <button
              key={l.name}
              type="button"
              role="menuitem"
              title={l.hint}
              onClick={() => {
                onApply(l.name);
                setOpen(false);
              }}
              className="block w-full text-left px-2.5 py-1.5 text-xs text-(--color-fg) hover:bg-(--color-panel-hover) rounded-sm cursor-pointer"
            >
              {l.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
