import { useState, useRef, useEffect } from "react";
import type { BudaNode } from "./graph";
import { DEFAULT_NODE_COLOUR } from "./styling";

// ---------------------------------------------------------------------------
// Chevron — small inline SVG used by tree rows + the virtual Root row to
// signal collapsed (›) vs expanded (⌄) state. Replaces the previous
// Unicode filled triangles (▸ / ▾), which read as solid blocks against
// the dense tree register and didn't match the chrome's overall stroke-
// only icon style. The shape mirrors the Wikimedia Codex
// `mw-ui-icon-wikimedia-expand` chevron — a 1.5 px stroke chevron that
// rotates 90° between states. CSS `transition` on the wrapper handles
// the rotation; the SVG itself stays mounted across state changes.
// ---------------------------------------------------------------------------

function Chevron({ expanded }: { expanded: boolean }) {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{
        transform: expanded ? "rotate(90deg)" : "rotate(0deg)",
        transition: "transform 120ms ease",
      }}
    >
      {/* Right-pointing chevron at rest; rotates 90° clockwise to point
          down when expanded. Centered on (8,8). */}
      <polyline points="6 4 10 8 6 12" />
    </svg>
  );
}

interface Props {
  nodes: BudaNode[];
  selectedIds: Set<string>;
  collapsedIds: Set<string>;
  hoveredId: string | null;
  /** Computed colour (hex) per node from runtimeRenderState. */
  computedColours?: Map<string, string>;
  /** Node IDs that have at least one manual override in the active view. */
  overriddenIds?: Set<string>;
  onAddRoot: () => void;
  onHoverNode: (id: string) => void;
  onUnhoverNode: () => void;
  onToggleCollapse: (id: string) => void;
  onAddChild: (parentId: string) => void;
  onReparent: (nodeId: string, newParentId: string | null) => void;
  onSelectNode: (id: string, additive: boolean) => void;
  onRename: (id: string, label: string) => void;
}

interface TreeNode {
  node: BudaNode;
  depth: number;
  children: TreeNode[];
}

type DropZone = "before" | "on" | "after";

interface DropTarget {
  id: string;
  zone: DropZone;
}

function buildTree(nodes: BudaNode[]): TreeNode[] {
  const byId = new Map<string, TreeNode>();
  for (const node of nodes) {
    byId.set(node.id, { node, depth: 0, children: [] });
  }
  const roots: TreeNode[] = [];
  for (const treeNode of byId.values()) {
    const parentId = treeNode.node.parent;
    if (parentId === null || !byId.has(parentId)) {
      roots.push(treeNode);
    } else {
      byId.get(parentId)!.children.push(treeNode);
    }
  }

  // Set depths.
  const assignDepth = (tn: TreeNode, d: number) => {
    tn.depth = d;
    tn.children.forEach((c) => assignDepth(c, d + 1));
  };
  roots.forEach((r) => assignDepth(r, 1));

  return roots;
}

function zoneFromEvent(e: React.DragEvent<HTMLDivElement>): DropZone {
  const rect = e.currentTarget.getBoundingClientRect();
  const relY = (e.clientY - rect.top) / rect.height;
  if (relY < 0.25) return "before";
  if (relY > 0.75) return "after";
  return "on";
}

function TreeRow({
  treeNode,
  selectedIds,
  collapsedIds,
  hoveredId,
  draggingId,
  dropTarget,
  computedColours,
  overriddenIds,
  onToggle,
  onHoverNode,
  onUnhoverNode,
  onAddChild,
  onSelectNode,
  editingId,
  onStartEdit,
  onCommitEdit,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  treeNode: TreeNode;
  selectedIds: Set<string>;
  collapsedIds: Set<string>;
  hoveredId: string | null;
  draggingId: string | null;
  dropTarget: DropTarget | null;
  computedColours?: Map<string, string>;
  overriddenIds?: Set<string>;
  onToggle: (id: string) => void;
  onHoverNode: (id: string) => void;
  onUnhoverNode: () => void;
  onAddChild: (parentId: string) => void;
  onSelectNode: (id: string, additive: boolean) => void;
  editingId: string | null;
  onStartEdit: (id: string) => void;
  onCommitEdit: (id: string, label: string) => void;
  onDragStart: (id: string) => void;
  onDragOver: (e: React.DragEvent<HTMLDivElement>, id: string) => void;
  onDrop: (e: React.DragEvent<HTMLDivElement>, id: string) => void;
  onDragEnd: () => void;
}) {
  const { node, children } = treeNode;
  const hasChildren = children.length > 0;
  const isExpanded = !collapsedIds.has(node.id);
  const isSelected = selectedIds.has(node.id);
  const isHovered = hoveredId === node.id && draggingId === null;
  const isDragging = draggingId === node.id;

  const isDropOn = dropTarget?.id === node.id && dropTarget.zone === "on";
  const isDropBefore = dropTarget?.id === node.id && dropTarget.zone === "before";
  const isDropAfter = dropTarget?.id === node.id && dropTarget.zone === "after";
  const isEditing = editingId === node.id;

  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (isEditing) {
      inputRef.current?.select();
    }
  }, [isEditing]);

  return (
    <>
      <div
        className={[
          "side-panel-node",
          isSelected ? "side-panel-node--selected" : "",
          isHovered && !isSelected ? "side-panel-node--hovered" : "",
          isDropOn ? "side-panel-node--drop-on" : "",
          isDropBefore ? "side-panel-node--drop-before" : "",
          isDropAfter ? "side-panel-node--drop-after" : "",
          isDragging ? "side-panel-node--dragging" : "",
        ].filter(Boolean).join(" ")}
        // Density (Pass 5): 6 + depth * 14 (was 8 + depth * 16). Tightened
        // base + per-depth offset so a 4-deep tree fits comfortably in
        // the column without losing scan-ability of the indent.
        style={{ paddingLeft: 6 + treeNode.depth * 14 }}
        draggable={!isEditing}
        onDragStart={(e) => { e.stopPropagation(); onDragStart(node.id); }}
        onDragOver={(e) => { e.stopPropagation(); onDragOver(e, node.id); }}
        onDrop={(e) => { e.stopPropagation(); onDrop(e, node.id); }}
        onDragEnd={(e) => { e.stopPropagation(); onDragEnd(); }}
        onMouseEnter={() => onHoverNode(node.id)}
        onMouseLeave={() => onUnhoverNode()}
        onClick={(e) => {
          if (isSelected && !e.shiftKey) {
            onStartEdit(node.id);
          } else {
            onSelectNode(node.id, e.shiftKey);
          }
        }}
      >
        <span
          className="side-panel-node__chevron"
          style={{ visibility: hasChildren ? "visible" : "hidden" }}
          onClick={(e) => { e.stopPropagation(); onToggle(node.id); }}
          aria-hidden="true"
        >
          <Chevron expanded={isExpanded} />
        </span>
        <span style={{
          width: 8,
          height: 8,
          borderRadius: 2,
          background: computedColours?.get(node.id) ?? DEFAULT_NODE_COLOUR,
          flexShrink: 0,
        }} />
        {isEditing ? (
          <input
            ref={inputRef}
            defaultValue={node.label}
            className="side-panel-node__edit-input"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Enter") onCommitEdit(node.id, e.currentTarget.value);
              if (e.key === "Escape") onCommitEdit(node.id, node.label);
            }}
            onBlur={(e) => onCommitEdit(node.id, e.currentTarget.value)}
          />
        ) : (
          <span style={{ flex: 1 }}>{node.label}</span>
        )}
        {overriddenIds?.has(node.id) && (
          <span title="Manual override active" style={{ fontSize: 10, color: "#7c3aed", lineHeight: 1 }}>◆</span>
        )}
        {isHovered && !isEditing && (
          <span
            className="side-panel-node__add-child"
            title="Add child node"
            onClick={(e) => { e.stopPropagation(); onAddChild(node.id); }}
          >
            +
          </span>
        )}
      </div>

      {isExpanded && children.map((child) => (
        <TreeRow
          key={child.node.id}
          treeNode={child}
          selectedIds={selectedIds}
          collapsedIds={collapsedIds}
          hoveredId={hoveredId}
          draggingId={draggingId}
          dropTarget={dropTarget}
          computedColours={computedColours}
          overriddenIds={overriddenIds}
          onToggle={onToggle}
          onHoverNode={onHoverNode}
          onUnhoverNode={onUnhoverNode}
          onAddChild={onAddChild}
          onSelectNode={onSelectNode}
          editingId={editingId}
          onStartEdit={onStartEdit}
          onCommitEdit={onCommitEdit}
          onDragStart={onDragStart}
          onDragOver={onDragOver}
          onDrop={onDrop}
          onDragEnd={onDragEnd}
        />
      ))}
    </>
  );
}

export default function NodeTree({ nodes, selectedIds, collapsedIds, hoveredId, computedColours, overriddenIds, onAddRoot, onHoverNode, onUnhoverNode, onToggleCollapse, onAddChild, onReparent, onSelectNode, onRename }: Props) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const handleStartEdit = (id: string) => setEditingId(id);
  const handleCommitEdit = (id: string, label: string) => {
    const trimmed = label.trim();
    if (trimmed) onRename(id, trimmed);
    setEditingId(null);
  };

  const handleAddChild = (parentId: string) => {
    // Ensure parent is expanded when adding a child.
    if (collapsedIds.has(parentId)) onToggleCollapse(parentId);
    onAddChild(parentId);
  };

  const handleDragStart = (id: string) => {
    setDraggingId(id);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>, id: string) => {
    e.preventDefault();
    if (draggingId === id) return;
    setDropTarget({ id, zone: zoneFromEvent(e) });
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>, targetId: string) => {
    e.preventDefault();
    if (!draggingId || draggingId === targetId) {
      setDraggingId(null);
      setDropTarget(null);
      return;
    }

    const zone = zoneFromEvent(e);
    const targetNode = nodes.find((n) => n.id === targetId);
    if (!targetNode) return;

    const newParentId = zone === "on" ? targetId : targetNode.parent;
    onReparent(draggingId, newParentId);

    // Expand the drop target so the moved child is visible.
    if (zone === "on" && collapsedIds.has(targetId)) onToggleCollapse(targetId);

    setDraggingId(null);
    setDropTarget(null);
  };

  const handleDragEnd = () => {
    setDraggingId(null);
    setDropTarget(null);
  };

  const roots = buildTree(nodes);

  return (
    <div className="py-1">
      <div className="side-panel-root">
        <span className="side-panel-root__chevron" aria-hidden="true">
          {/* The virtual root is always "expanded" — its sole job is to
              communicate "this is the top of the tree" while matching
              the SVG chevron used by every real row below. */}
          <Chevron expanded={true} />
        </span>
        <span className="side-panel-root__label">Root</span>
        <button
          type="button"
          className="side-panel-root__add"
          aria-label="Add top-level node"
          title="Add top-level node"
          onClick={onAddRoot}
        >
          +
        </button>
      </div>
      {roots.map((treeNode) => (
        <TreeRow
          key={treeNode.node.id}
          treeNode={treeNode}
          selectedIds={selectedIds}
          collapsedIds={collapsedIds}
          hoveredId={hoveredId}
          draggingId={draggingId}
          dropTarget={dropTarget}
          computedColours={computedColours}
          overriddenIds={overriddenIds}
          onToggle={onToggleCollapse}
          onHoverNode={onHoverNode}
          onUnhoverNode={onUnhoverNode}
          onAddChild={handleAddChild}
          onSelectNode={onSelectNode}
          editingId={editingId}
          onStartEdit={handleStartEdit}
          onCommitEdit={handleCommitEdit}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          onDragEnd={handleDragEnd}
        />
      ))}
    </div>
  );
}
