// ---------------------------------------------------------------------------
// ViewSwitcher — renders the "Current Projection" dropdown, the
// [+ Add Projection] button, and a [⋯] menu with Rename / Delete.
//
// A "View" is the code-level concept (own projection, layout, rules,
// overrides); the UI exposes it under the friendlier label "Projection".
// ---------------------------------------------------------------------------

import { useState, useRef, useEffect } from "react";
import type { View } from "./graph";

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
    <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "10px 12px" }}>
      {/* Dropdown (or inline input during rename) */}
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
          style={{
            flex: 1,
            fontSize: 12,
            padding: "3px 6px",
            border: "1px solid #3b82f6",
            borderRadius: 4,
            outline: "none",
          }}
        />
      ) : (
        <select
          aria-label="Current Projection"
          value={activeViewId}
          onChange={(e) => onSwitch(e.target.value)}
          style={{
            flex: 1,
            fontSize: 12,
            padding: "3px 6px",
            border: "1px solid #d1d5db",
            borderRadius: 4,
            cursor: "pointer",
            background: "#fff",
          }}
        >
          {views.map((v) => (
            <option key={v.id} value={v.id}>{v.name}</option>
          ))}
        </select>
      )}

      {/* Add */}
      <button
        type="button"
        onClick={onAdd}
        aria-label="Add Projection"
        title="Add Projection"
        style={{
          fontSize: 11,
          padding: "3px 8px",
          border: "1px dashed #d1d5db",
          borderRadius: 4,
          background: "none",
          color: "#6b7280",
          cursor: "pointer",
          whiteSpace: "nowrap",
        }}
      >
        + Add Projection
      </button>

      {/* ⋯ menu */}
      <div ref={menuRef} style={{ position: "relative" }}>
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-label="Projection menu"
          aria-expanded={menuOpen}
          style={{
            fontSize: 14,
            lineHeight: 1,
            padding: "2px 6px",
            border: "1px solid transparent",
            borderRadius: 4,
            background: "none",
            cursor: "pointer",
            color: "#6b7280",
          }}
        >
          ⋯
        </button>
        {menuOpen && (
          <div
            role="menu"
            style={{
              position: "absolute",
              right: 0,
              top: "100%",
              marginTop: 4,
              minWidth: 140,
              background: "#fff",
              border: "1px solid #e5e7eb",
              borderRadius: 6,
              boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
              zIndex: 100,
              padding: 4,
            }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={startRename}
              style={menuItemStyle()}
            >
              Rename
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={confirmDelete}
              disabled={views.length <= 1}
              style={{
                ...menuItemStyle(),
                color: views.length <= 1 ? "#d1d5db" : "#ef4444",
                cursor: views.length <= 1 ? "not-allowed" : "pointer",
              }}
            >
              Delete
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function menuItemStyle(): React.CSSProperties {
  return {
    display: "block",
    width: "100%",
    textAlign: "left",
    padding: "6px 10px",
    fontSize: 12,
    border: "none",
    background: "none",
    cursor: "pointer",
    borderRadius: 3,
    color: "#374151",
  };
}
