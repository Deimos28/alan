import { memo, useCallback, useMemo, useRef, useState } from "react";
import type { Graph, BudaNode } from "./graph";
import type { InMemoryDataSource, RawRow } from "./projection";
import Button from "./ui/Button";
import "./TableView.css";

// Hover-revealed × delete affordances. The Tailwind `group-hover:` mechanism
// swaps in for the old `tr:hover .table-view__delete-btn` CSS selector;
// every <tr> below carries `group` so this works at row scope.
const DELETE_ICON_BTN =
  "invisible group-hover:visible bg-transparent border-0 px-0.5 leading-none " +
  "text-sm text-(--color-fg-subtle) hover:text-(--color-danger) " +
  "cursor-pointer transition-colors";

interface Props {
  graph: Graph;
  rawData?: InMemoryDataSource | null;
  onEditCell?: (rowId: string, col: string, value: string) => void;
  onAddRow?: () => void;
  onDeleteRow?: (rowId: string) => void;
  onAddColumn?: () => void;
  onRenameColumn?: (oldName: string, newName: string) => void;
  onDeleteColumn?: (name: string) => void;
  /** Columns that cannot be edited (e.g. computed derived columns). */
  readOnlyColumns?: Set<string>;
  /** Row ids backing the current canvas/tree node selection. Renders
   *  matching rows with the same accent left bar + tinted background as
   *  selected tree rows / rule rows so "this is what's selected" reads
   *  consistently across surfaces. Computed by the caller via the
   *  selection → leaf-rows mapping (a parent maps to every leaf row in
   *  its subtree). */
  highlightedRowIds?: Set<string>;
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

// The table is by far the largest piece of DOM in the app: one <tr> per data
// row, one <td> per column (more than 100,000 cells on a 9,000-row import). App
// re-renders on every expand, collapse, hover and selection, and none of
// the first three changes anything the table shows. Two memo boundaries
// keep that work out of those interactions:
//
//   - TableView itself: skipped when its props are the ones it last saw.
//     That only works if the caller passes stable props — App memoises the
//     data, the read-only column set, the highlighted row ids and every
//     handler.
//   - Each row (RawTableRow): when the table does render — a selection, a
//     keystroke in a cell, an edit — only the rows whose own props changed
//     render again.
//
// Rows are NOT windowed: every row is still in the DOM, so column widths,
// find-in-page and scroll position behave as before.
const TableView = memo(function TableView({ graph, rawData, onEditCell, onAddRow, onDeleteRow, onAddColumn, onRenameColumn, onDeleteColumn, readOnlyColumns, highlightedRowIds }: Props) {
  // Prefer raw CSV rows when available — they show the original data directly.
  if (rawData) return <RawTable rawData={rawData} onEditCell={onEditCell} onAddRow={onAddRow} onDeleteRow={onDeleteRow} onAddColumn={onAddColumn} onRenameColumn={onRenameColumn} onDeleteColumn={onDeleteColumn} readOnlyColumns={readOnlyColumns} highlightedRowIds={highlightedRowIds} />;
  return <DerivedTable graph={graph} />;
});

export default TableView;

interface EditCell { rowId: string; col: string; value: string }

// ---------------------------------------------------------------------------
// Raw CSV table — used when a file has been loaded.
// ---------------------------------------------------------------------------

function RawTable({
  rawData,
  onEditCell,
  onAddRow,
  onDeleteRow,
  onAddColumn,
  onRenameColumn,
  onDeleteColumn,
  readOnlyColumns,
  highlightedRowIds,
}: {
  rawData: InMemoryDataSource;
  onEditCell?: (rowId: string, col: string, value: string) => void;
  onAddRow?: () => void;
  onDeleteRow?: (rowId: string) => void;
  onAddColumn?: () => void;
  onRenameColumn?: (oldName: string, newName: string) => void;
  onDeleteColumn?: (name: string) => void;
  readOnlyColumns?: Set<string>;
  highlightedRowIds?: Set<string>;
}) {
  // Omit empty connectedCol (e.g. when user chose "None" during CSV import).
  // Memoised: rows are memo components and take this array as a prop.
  const { allColumns, connectedCol } = rawData;
  const cols = useMemo(
    () => (connectedCol ? [...allColumns, connectedCol] : [...allColumns]),
    [allColumns, connectedCol],
  );
  const rows = rawData.rows;

  // The cell being edited. The state drives rendering; the ref holds the
  // same value for the handlers, so that they keep one identity for the
  // life of the table and do not defeat the rows' memo. The ref is written
  // in event handlers only.
  const [editCell, setEditCell] = useState<EditCell | null>(null);
  const editRef = useRef<EditCell | null>(null);
  const [renamingCol, setRenamingCol] = useState<{ name: string; value: string } | null>(null);

  const startEdit = useCallback((rowId: string, col: string, value: string) => {
    const next = { rowId, col, value };
    editRef.current = next;
    setEditCell(next);
  }, []);

  const changeEdit = useCallback((value: string) => {
    if (!editRef.current) return;
    const next = { ...editRef.current, value };
    editRef.current = next;
    setEditCell(next);
  }, []);

  const commit = useCallback(() => {
    const edit = editRef.current;
    if (!edit) return;
    editRef.current = null;
    onEditCell?.(edit.rowId, edit.col, edit.value);
    setEditCell(null);
  }, [onEditCell]);

  const cancel = useCallback(() => {
    editRef.current = null;
    setEditCell(null);
  }, []);

  const commitRename = () => {
    if (!renamingCol) return;
    onRenameColumn?.(renamingCol.name, renamingCol.value);
    setRenamingCol(null);
  };

  const cancelRename = () => setRenamingCol(null);

  if (rows.length === 0 && !onAddRow) {
    return <div className="table-view table-view--empty">No data.</div>;
  }

  return (
    <div className="table-view">
      <table className="table-view__table">
        <thead>
          <tr className="group">
            {onDeleteRow && <th className="table-view__col--action" />}
            {cols.map((c) => {
              const isReadOnly = readOnlyColumns?.has(c) ?? false;
              return (
                <th
                  key={c}
                  className={!isReadOnly && (onRenameColumn || onDeleteColumn) ? "table-view__col--editable-header" : ""}
                  style={isReadOnly ? { color: "#6b7280", fontStyle: "italic" } : undefined}
                  title={isReadOnly ? "Derived column (read-only)" : undefined}
                >
                  {!isReadOnly && renamingCol?.name === c ? (
                    <input
                      className="table-view__cell-input"
                      autoFocus
                      value={renamingCol.value}
                      onChange={(e) =>
                        setRenamingCol((prev) => prev ? { ...prev, value: e.target.value } : null)
                      }
                      onBlur={commitRename}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitRename();
                        if (e.key === "Escape") cancelRename();
                      }}
                      onClick={(e) => e.stopPropagation()}
                    />
                  ) : (
                    <span
                      onDoubleClick={() => {
                        if (!onRenameColumn || isReadOnly) return;
                        setRenamingCol({ name: c, value: c });
                      }}
                    >
                      {c}
                    </span>
                  )}
                  {onDeleteColumn && !isReadOnly && (
                    <button
                      type="button"
                      className={`${DELETE_ICON_BTN} absolute top-1/2 right-0.5 -translate-y-1/2`}
                      aria-label={`Delete column ${c}`}
                      onClick={() => onDeleteColumn(c)}
                    >
                      ×
                    </button>
                  )}
                </th>
              );
            })}
            {onAddColumn && (
              <th className="table-view__col--action">
                <Button
                  dashed
                  size="sm"
                  aria-label="Add column"
                  onClick={onAddColumn}
                >
                  +
                </Button>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <RawTableRow
              key={row.__rowId}
              row={row}
              cols={cols}
              readOnlyColumns={readOnlyColumns}
              highlighted={highlightedRowIds?.has(row.__rowId) ?? false}
              // Only the row being edited receives the edit, so a keystroke
              // re-renders that row and no other.
              editing={editCell?.rowId === row.__rowId ? editCell : null}
              editable={onEditCell !== undefined}
              onStartEdit={startEdit}
              onChangeEdit={changeEdit}
              onCommitEdit={commit}
              onCancelEdit={cancel}
              onDeleteRow={onDeleteRow}
            />
          ))}
        </tbody>
      </table>
      {onAddRow && (
        <div className="mt-1.5 text-left">
          <Button dashed fullWidth onClick={onAddRow}>
            + Add row
          </Button>
        </div>
      )}
    </div>
  );
}

// One data row. A memo component: it renders again only when one of its own
// props changes, which for almost every row is never. Everything it is
// given must therefore keep its identity across renders of the table — the
// row object (rows are immutable), `cols`, the read-only set and the
// handlers.
const RawTableRow = memo(function RawTableRow({
  row,
  cols,
  readOnlyColumns,
  highlighted,
  editing,
  editable,
  onStartEdit,
  onChangeEdit,
  onCommitEdit,
  onCancelEdit,
  onDeleteRow,
}: {
  row: RawRow;
  cols: readonly string[];
  readOnlyColumns?: Set<string>;
  highlighted: boolean;
  /** The edit in progress if it is in this row, else null. */
  editing: EditCell | null;
  editable: boolean;
  onStartEdit: (rowId: string, col: string, value: string) => void;
  onChangeEdit: (value: string) => void;
  onCommitEdit: () => void;
  onCancelEdit: () => void;
  onDeleteRow?: (rowId: string) => void;
}) {
  return (
    <tr
      data-testid={`row-${row.__rowId}`}
      className={[
        "group",
        highlighted ? "table-view__row--selected" : "",
      ].filter(Boolean).join(" ")}
      aria-selected={highlighted || undefined}
    >
      {onDeleteRow && (
        <td className="table-view__col--action">
          <button
            type="button"
            className={DELETE_ICON_BTN}
            aria-label={`Delete row ${row.__rowId}`}
            onClick={() => onDeleteRow(row.__rowId)}
          >
            ×
          </button>
        </td>
      )}
      {cols.map((c) => {
        const isReadOnly = readOnlyColumns?.has(c) ?? false;
        const isEditing  = !isReadOnly && editing?.col === c;
        return (
          <td
            key={c}
            className={`${row[c] ? "" : "table-view__cell--empty"} ${editable && !isReadOnly ? "table-view__cell--editable" : ""}`}
            style={isReadOnly ? { background: "#f9fafb", color: "#6b7280" } : undefined}
            onClick={() => {
              if (!editable || isReadOnly) return;
              onStartEdit(row.__rowId, c, row[c] ?? "");
            }}
          >
            {isEditing ? (
              <input
                className="table-view__cell-input"
                autoFocus
                value={editing.value}
                onChange={(e) => onChangeEdit(e.target.value)}
                onBlur={onCommitEdit}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onCommitEdit();
                  if (e.key === "Escape") onCancelEdit();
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
  );
});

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
    // Edges are undirected; for the derived "Connected" column we list
    // the b-endpoint label against the a-endpoint's row, mirroring the
    // CSV serialisation convention used by graphToRawData.
    const list = srcToTargets.get(edge.a) ?? [];
    list.push(idToLabel.get(edge.b) ?? edge.b);
    srcToTargets.set(edge.a, list);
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
