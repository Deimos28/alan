// ---------------------------------------------------------------------------
// ViewSwitcher — left-panel header for the projection model.
//
// Layout (per design pass):
//   • Section label ("Current Projection") + ⋯ menu, stacked above the
//     dropdown so the affordances aren't squeezed inline.
//   • Native <select> for the active projection (renamed inline when the
//     user picks Rename).
//   • Full-width dashed "+ Add Projection" button below — visually clearly
//     subordinate to the dropdown, consistent with every other "+ Add"
//     pattern in the app.
//
// A "View" is the code-level concept (own projection, layout, rules,
// overrides); the UI exposes it under the friendlier label "Projection".
// ---------------------------------------------------------------------------

import { useState, useRef, useEffect } from "react";
import type { View } from "./graph";
import Button from "./ui/Button";

interface Props {
  views: View[];
  activeViewId: string;
  onSwitch: (id: string) => void;
  onAdd: () => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}

export default function ViewSwitcher({
  views,
  activeViewId,
  onSwitch,
  onAdd,
  onRename,
  onDelete,
}: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);

  // Close menu on outside click
  useEffect(() => {
    if (!menuOpen) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [menuOpen]);

  const activeView = views.find((v) => v.id === activeViewId) ?? views[0];

  const commitRename = () => {
    const trimmed = renameValue.trim();
    if (trimmed && activeView) onRename(activeView.id, trimmed);
    setRenaming(false);
  };

  const startRename = () => {
    setRenameValue(activeView?.name ?? "");
    setRenaming(true);
    setMenuOpen(false);
  };

  const confirmDelete = () => {
    if (views.length <= 1) return;
    if (window.confirm(`Delete projection "${activeView?.name}"? This cannot be undone.`)) {
      onDelete(activeView.id);
    }
    setMenuOpen(false);
  };

  return (
    <div className="flex flex-col gap-2 px-4 py-4">
      {/* Section label + ⋯ menu */}
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-(--color-fg-subtle)">
          Current Projection
        </span>
        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Projection menu"
            aria-expanded={menuOpen}
            className="text-(--color-fg-muted) hover:text-(--color-fg) hover:bg-(--color-panel-hover) rounded-(--radius-control) px-1.5 py-0.5 text-sm leading-none cursor-pointer transition-colors"
          >
            ⋯
          </button>
          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-full mt-1 min-w-36 z-50 bg-white border border-(--color-border) rounded-(--radius-panel) shadow-lg p-1"
            >
              <button
                type="button"
                role="menuitem"
                onClick={startRename}
                className="block w-full text-left px-2.5 py-1.5 text-xs text-(--color-fg) hover:bg-(--color-panel-hover) rounded-sm cursor-pointer"
              >
                Rename
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={confirmDelete}
                disabled={views.length <= 1}
                className="block w-full text-left px-2.5 py-1.5 text-xs hover:bg-(--color-panel-hover) rounded-sm cursor-pointer text-(--color-danger) disabled:text-(--color-fg-faint) disabled:hover:bg-transparent disabled:cursor-not-allowed"
              >
                Delete
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Active projection — dropdown or inline rename input */}
      {renaming ? (
        <input
          autoFocus
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onBlur={commitRename}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitRename();
            if (e.key === "Escape") setRenaming(false);
          }}
          aria-label="Rename projection"
          className="w-full text-xs px-2 py-1.5 border border-(--color-accent) rounded-(--radius-control) outline-none focus:ring-2 focus:ring-(--color-accent)/30"
        />
      ) : (
        <select
          aria-label="Current Projection"
          value={activeViewId}
          onChange={(e) => onSwitch(e.target.value)}
          className="w-full text-xs px-2 py-1.5 border border-(--color-border) rounded-(--radius-control) bg-white text-(--color-fg) cursor-pointer hover:border-(--color-border-strong) focus:outline-none focus:ring-2 focus:ring-(--color-accent)/30 focus:border-(--color-accent) transition-colors"
        >
          {views.map((v) => (
            <option key={v.id} value={v.id}>{v.name}</option>
          ))}
        </select>
      )}

      {/* Full-width Add Projection */}
      <Button
        type="button"
        onClick={onAdd}
        aria-label="Add Projection"
        title="Add Projection"
        dashed
        fullWidth
      >
        + Add Projection
      </Button>
    </div>
  );
}
