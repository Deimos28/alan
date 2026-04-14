import { useState } from "react";

export interface CsvImportOptions {
  hierarchy: string[];
  edgeCol: string;     // empty string = no edge column
  separator: string;
}

interface Props {
  columns: string[];   // all columns from the CSV (excluding __rowId)
  onImport: (opts: CsvImportOptions) => void;
  onCancel: () => void;
}

export default function CsvImportDialog({ columns, onImport, onCancel }: Props) {
  const [hierarchy, setHierarchy] = useState<string[]>([]);
  const [edgeCol, setEdgeCol] = useState("");
  const [separator, setSeparator] = useState(";");

  const available = columns.filter((c) => !hierarchy.includes(c));

  const addCol = (col: string) => setHierarchy((prev) => [...prev, col]);
  const removeCol = (col: string) => setHierarchy((prev) => prev.filter((c) => c !== col));

  const moveUp = (i: number) => {
    if (i === 0) return;
    setHierarchy((prev) => {
      const next = [...prev];
      [next[i - 1], next[i]] = [next[i], next[i - 1]];
      return next;
    });
  };

  const moveDown = (i: number) => {
    setHierarchy((prev) => {
      if (i >= prev.length - 1) return prev;
      const next = [...prev];
      [next[i + 1], next[i]] = [next[i], next[i + 1]];
      return next;
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import CSV"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,0.4)",
      }}
    >
      <div
        style={{
          background: "#fff",
          borderRadius: 10,
          padding: 24,
          width: 480,
          maxWidth: "90vw",
          boxShadow: "0 8px 32px rgba(0,0,0,0.18)",
        }}
      >
        <h2 style={{ margin: "0 0 16px", fontSize: 16, fontWeight: 600 }}>Import CSV</h2>

        <div style={{ display: "flex", gap: 16, marginBottom: 16 }}>
          {/* Available columns */}
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: "#374151", marginBottom: 6 }}>
              Available columns
            </div>
            <div
              style={{
                border: "1px solid #e5e7eb",
                borderRadius: 6,
                minHeight: 80,
                padding: 4,
              }}
            >
              {available.length === 0 ? (
                <div style={{ fontSize: 12, color: "#9ca3af", padding: "4px 8px" }}>
                  All columns selected
                </div>
              ) : (
                available.map((col) => (
                  <button
                    key={col}
                    onClick={() => addCol(col)}
                    aria-label={`Add ${col} to hierarchy`}
                    style={{
                      display: "block",
                      width: "100%",
                      textAlign: "left",
                      padding: "4px 8px",
                      fontSize: 12,
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      borderRadius: 4,
                    }}
                  >
                    {col} →
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Hierarchy columns */}
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: "#374151", marginBottom: 6 }}>
              Hierarchy (in order)
            </div>
            <div
              style={{
                border: "1px solid #e5e7eb",
                borderRadius: 6,
                minHeight: 80,
                padding: 4,
              }}
            >
              {hierarchy.length === 0 ? (
                <div style={{ fontSize: 12, color: "#9ca3af", padding: "4px 8px" }}>
                  ← Select columns
                </div>
              ) : (
                hierarchy.map((col, i) => (
                  <div
                    key={col}
                    style={{ display: "flex", alignItems: "center", gap: 2, padding: "2px 4px" }}
                  >
                    <span style={{ flex: 1, fontSize: 12 }}>{col}</span>
                    <button
                      onClick={() => moveUp(i)}
                      disabled={i === 0}
                      aria-label={`Move ${col} up`}
                      style={{ fontSize: 10, padding: "1px 4px", cursor: "pointer" }}
                    >
                      ↑
                    </button>
                    <button
                      onClick={() => moveDown(i)}
                      disabled={i === hierarchy.length - 1}
                      aria-label={`Move ${col} down`}
                      style={{ fontSize: 10, padding: "1px 4px", cursor: "pointer" }}
                    >
                      ↓
                    </button>
                    <button
                      onClick={() => removeCol(col)}
                      aria-label={`Remove ${col} from hierarchy`}
                      style={{ fontSize: 10, padding: "1px 4px", cursor: "pointer", color: "#ef4444" }}
                    >
                      ×
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 12, marginBottom: 16 }}>
          <div style={{ flex: 2 }}>
            <label
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: "#374151",
                display: "block",
                marginBottom: 4,
              }}
            >
              Edge column (optional)
            </label>
            <select
              value={edgeCol}
              onChange={(e) => setEdgeCol(e.target.value)}
              style={{
                width: "100%",
                fontSize: 12,
                padding: "4px 8px",
                borderRadius: 4,
                border: "1px solid #e5e7eb",
              }}
            >
              <option value="">None</option>
              {columns.map((col) => (
                <option key={col} value={col}>
                  {col}
                </option>
              ))}
            </select>
          </div>
          <div style={{ flex: 1 }}>
            <label
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: "#374151",
                display: "block",
                marginBottom: 4,
              }}
            >
              Separator
            </label>
            <input
              value={separator}
              onChange={(e) => setSeparator(e.target.value)}
              style={{
                width: "100%",
                fontSize: 12,
                padding: "4px 8px",
                borderRadius: 4,
                border: "1px solid #e5e7eb",
                boxSizing: "border-box",
              }}
            />
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button onClick={onCancel} className="toolbar-btn">
            Cancel
          </button>
          <button
            onClick={() => onImport({ hierarchy, edgeCol, separator })}
            disabled={hierarchy.length === 0}
            className="toolbar-btn"
            style={{
              background: hierarchy.length > 0 ? "#3b82f6" : undefined,
              color: hierarchy.length > 0 ? "#fff" : undefined,
            }}
          >
            Import
          </button>
        </div>
      </div>
    </div>
  );
}
