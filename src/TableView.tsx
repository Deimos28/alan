import { useState } from "react";
import type { Graph, BudaNode } from "./graph";
import type { RawData } from "./projection";
import "./TableView.css";

interface Props {
  graph: Graph;
  rawData?: RawData | null;
  onEditCell?: (rowId: string, col: string, value: string) => void;
  onAddRow?: () => void;
  onDeleteRow?: (rowId: string) => void;
}

function buildPathMap(nodes: BudaNode[]): Map<string, string[]> {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const cache = new Map<string, string[]>();
  function getPath(id: string): string[] {
    if (cache.has(id)) return cache.get(id)!;
    const node = nodeMap.get(id)!;
    const path = node.parent ? [...getPath(node.parent), node.label] : [node.label];
    cache.set(id, path);
    return path;
  }
  for (const node of nodes) getPath(node.id);
  return cache;
}

export default function TableView({ graph, rawData, onEditCell, onAddRow, onDeleteRow }: Props) {
  // Prefer raw CSV rows when available — they show the original data directly.
  if (rawData) return <RawTable rawData={rawData} onEditCell={onEditCell} onAddRow={onAddRow} onDeleteRow={onDeleteRow} />;
  return <DerivedTable graph={graph} />;
}

// ---------------------------------------------------------------------------
// Raw CSV table — used when a file has been loaded.
// ---------------------------------------------------------------------------

function RawTable({
  rawData,
  onEditCell,
  onAddRow,
  onDeleteRow,
}: {
  rawData: RawData;
  onEditCell?: (rowId: string, col: string, value: string) => void;
  onAddRow?: () => void;
  onDeleteRow?: (rowId: string) => void;
}) {
  const cols = [...rawData.allColumns, rawData.connectedCol];
  const rows = rawData.rows;

  const [editCell, setEditCell] = useState<{ rowId: string; col: string; value: string } | null>(
    null,
  );

  const commit = () => {
    if (!editCell) return;
    onEditCell?.(editCell.rowId, editCell.col, editCell.value);
    setEditCell(null);
  };

  const cancel = () => setEditCell(null);

  if (rows.length === 0 && !onAddRow) {
    return <div className="table-view table-view--empty">No data.</div>;
  }

  return (
    <div className="table-view">
      <table className="table-view__table">
        <thead>
          <tr>
            {onDeleteRow && <th className="table-view__col--action" />}
            {cols.map((c) => <th key={c}>{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.__rowId}>
              {onDeleteRow && (
                <td className="table-view__col--action">
                  <button
                    className="table-view__delete-btn"
                    aria-label={`Delete row ${row.__rowId}`}
                    onClick={() => onDeleteRow(row.__rowId)}
                  >
                    ×
                  </button>
                </td>
              )}
              {cols.map((c) => {
                const isEditing = editCell?.rowId === row.__rowId && editCell?.col === c;
                return (
                  <td
                    key={c}
                    className={`${row[c] ? "" : "table-view__cell--empty"} ${onEditCell ? "table-view__cell--editable" : ""}`}
                    onClick={() => {
                      if (!onEditCell) return;
                      setEditCell({ rowId: row.__rowId, col: c, value: row[c] ?? "" });
                    }}
                  >
                    {isEditing ? (
                      <input
                        className="table-view__cell-input"
                        autoFocus
                        value={editCell.value}
                        onChange={(e) =>
                          setEditCell((prev) =>
                            prev ? { ...prev, value: e.target.value } : null,
                          )
                        }
                        onBlur={commit}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commit();
                          if (e.key === "Escape") cancel();
                        }}
                        onClick={(e) => e.stopPropagation()}
                      />
                    ) : (
                      row[c] || "—"
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {onAddRow && (
        <button className="table-view__add-row-btn" onClick={onAddRow}>
          + Add row
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Derived table — used when nodes were created manually (no raw data).
// ---------------------------------------------------------------------------

function DerivedTable({ graph }: { graph: Graph }) {
  if (graph.nodes.length === 0) {
    return (
      <div className="table-view table-view--empty">
        No nodes yet. Switch to graph view to add some.
      </div>
    );
  }

  const pathMap = buildPathMap(graph.nodes);
  const parentIds = new Set(graph.nodes.map((n) => n.parent).filter(Boolean) as string[]);
  const leafNodes = graph.nodes.filter((n) => !parentIds.has(n.id));
  const maxDepth = Math.max(...graph.nodes.map((n) => pathMap.get(n.id)!.length));
  const levelCols = Array.from({ length: maxDepth }, (_, i) => `Level ${i + 1}`);

  const idToLabel = new Map(graph.nodes.map((n) => [n.id, n.label]));
  const srcToTargets = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const list = srcToTargets.get(edge.source) ?? [];
    list.push(idToLabel.get(edge.target) ?? edge.target);
    srcToTargets.set(edge.source, list);
  }

  const rows = leafNodes.map((node) => ({
    levels: Array.from({ length: maxDepth }, (_, i) => pathMap.get(node.id)![i] ?? ""),
    connected: srcToTargets.get(node.id) ?? [],
  }));

  return (
    <div className="table-view">
      <table className="table-view__table">
        <thead>
          <tr>
            {levelCols.map((col) => <th key={col}>{col}</th>)}
            <th>Connected</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.levels.map((val, j) => (
                <td key={j} className={val ? "" : "table-view__cell--empty"}>{val || "—"}</td>
              ))}
              <td className={row.connected.length === 0 ? "table-view__cell--empty" : ""}>
                {row.connected.length > 0 ? row.connected.join(", ") : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
