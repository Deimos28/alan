import { useMemo, useState, type ReactNode } from "react";
import type { InMemoryDataSource } from "./projection";
import { PATH_SEP } from "./projection";
import "./ProjectionPanel.css";

interface Props {
  rawData: InMemoryDataSource;
  projection: string[];
  onApply: (projection: string[]) => void;
  onClose?: () => void;
  embedded?: boolean;
  /**
   * Slot rendered between the "Projection" title and the description.
   * Used in embedded mode to host the ViewSwitcher (projection picker +
   * Add Projection) so the user sees one unified "Projection" section
   * instead of a separate "CURRENT PROJECTION" block above.
   */
  headerSlot?: ReactNode;
}

interface ColItem {
  name: string;
  active: boolean;
}

function buildItems(rawData: InMemoryDataSource, projection: string[]): ColItem[] {
  const activeSet = new Set(projection);
  const active = projection.map((name) => ({ name, active: true }));
  const inactive = rawData.allColumns
    .filter((c) => !activeSet.has(c))
    .map((name) => ({ name, active: false }));
  return [...active, ...inactive];
}

export default function ProjectionPanel({ rawData, projection, onApply, onClose, embedded = false, headerSlot }: Props) {
  const [items, setItems] = useState<ColItem[]>(() => buildItems(rawData, projection));

  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  const handleDragStart = (i: number) => setDraggingIndex(i);

  const handleDragOver = (e: React.DragEvent, i: number) => {
    e.preventDefault();
    if (draggingIndex !== null && i !== draggingIndex) setDropIndex(i);
  };

  const handleDrop = (e: React.DragEvent, i: number) => {
    e.preventDefault();
    if (draggingIndex === null || draggingIndex === i) {
      setDraggingIndex(null);
      setDropIndex(null);
      return;
    }
    const next = [...items];
    const [moved] = next.splice(draggingIndex, 1);
    next.splice(i, 0, moved);
    setItems(next);
    if (embedded) {
      onApply(next.filter((item) => item.active).map((item) => item.name));
    }
    setDraggingIndex(null);
    setDropIndex(null);
  };

  const handleDragEnd = () => {
    setDraggingIndex(null);
    setDropIndex(null);
  };

  const toggle = (i: number) =>
    setItems((prev) => {
      const next = prev.map((item, idx) =>
        idx === i ? { ...item, active: !item.active } : item,
      );
      if (embedded) {
        onApply(next.filter((item) => item.active).map((item) => item.name));
      }
      return next;
    });

  const activeProjection = useMemo(
    () => items.filter((i) => i.active).map((i) => i.name),
    [items],
  );

  const panel = (
    <div className={["projection-panel", embedded ? "projection-panel--embedded" : ""].filter(Boolean).join(" ")}>
        <div className="projection-panel__header">
          <span>Projection</span>
          {!embedded && onClose && (
            <button className="projection-panel__close" onClick={onClose}>
              ×
            </button>
          )}
        </div>

        {headerSlot}

        <p className="projection-panel__desc">
          Drag to reorder. Toggle to include or exclude a column.
        </p>

        <div className="projection-panel__list">
          {items.map((item, i) => (
            <div
              key={item.name}
              className={[
                "projection-panel__item",
                draggingIndex === i ? "projection-panel__item--dragging" : "",
                dropIndex === i ? "projection-panel__item--drop" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              draggable
              onDragStart={() => handleDragStart(i)}
              onDragOver={(e) => handleDragOver(e, i)}
              onDrop={(e) => handleDrop(e, i)}
              onDragEnd={handleDragEnd}
            >
              <span className="projection-panel__handle">⠿</span>
              <input
                type="checkbox"
                id={`proj-col-${item.name}`}
                checked={item.active}
                onChange={() => toggle(i)}
              />
              <label htmlFor={`proj-col-${item.name}`}>{item.name}</label>
            </div>
          ))}
        </div>

        <div className="projection-panel__preview">
          <span className="projection-panel__preview-label">Preview:</span>
          {activeProjection.length > 0 ? (
            activeProjection.join(PATH_SEP)
          ) : (
            <span style={{ color: "#9ca3af" }}>No columns selected</span>
          )}
        </div>

        {!embedded && (
          <div className="projection-panel__footer">
            {onClose && (
              <button className="projection-panel__cancel toolbar-btn" onClick={onClose}>
                Cancel
              </button>
            )}
            <button
              className="projection-panel__apply"
              disabled={activeProjection.length === 0}
              onClick={() => {
                onApply(activeProjection);
                onClose?.();
              }}
            >
              Apply
            </button>
          </div>
        )}
    </div>
  );

  if (embedded) {
    return panel;
  }

  return (
    <div
      className="projection-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      {panel}
    </div>
  );
}
