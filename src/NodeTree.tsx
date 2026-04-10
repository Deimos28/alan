import { useState } from "react";
import type { BudaNode } from "./graph";

interface Props {
  nodes: BudaNode[];
  selectedIds: Set<string>;
  hoveredId: string | null;
  onHoverNode: (id: string) => void;
  onUnhoverNode: () => void;
  onAddChild: (parentId: string) => void;
}

interface TreeNode {
  node: BudaNode;
  children: TreeNode[];
}

function buildTree(nodes: BudaNode[]): TreeNode[] {
  const byId = new Map<string, TreeNode>();
  for (const node of nodes) {
    byId.set(node.id, { node, children: [] });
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
  return roots;
}

function TreeRow({
  treeNode,
  depth,
  selectedIds,
  hoveredId,
  expandedIds,
  onToggle,
  onHoverNode,
  onUnhoverNode,
  onAddChild,
}: {
  treeNode: TreeNode;
  depth: number;
  selectedIds: Set<string>;
  hoveredId: string | null;
  expandedIds: Set<string>;
  onToggle: (id: string) => void;
  onHoverNode: (id: string) => void;
  onUnhoverNode: () => void;
  onAddChild: (parentId: string) => void;
}) {
  const { node, children } = treeNode;
  const hasChildren = children.length > 0;
  const isExpanded = expandedIds.has(node.id);
  const isSelected = selectedIds.has(node.id);
  const isHovered = hoveredId === node.id;

  return (
    <>
      <div
        className={
          "side-panel-node" +
          (isSelected ? " side-panel-node--selected" : "") +
          (isHovered && !isSelected ? " side-panel-node--hovered" : "")
        }
        style={{ paddingLeft: 8 + depth * 16 }}
        onMouseEnter={() => onHoverNode(node.id)}
        onMouseLeave={() => onUnhoverNode()}
      >
        <span
          className="side-panel-node__chevron"
          style={{ visibility: hasChildren ? "visible" : "hidden" }}
          onClick={() => onToggle(node.id)}
        >
          {isExpanded ? "▾" : "▸"}
        </span>
        <span style={{
          width: 8,
          height: 8,
          borderRadius: 2,
          background: node.color,
          flexShrink: 0,
        }} />
        <span style={{ flex: 1 }}>{node.label}</span>
        {isHovered && (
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
          depth={depth + 1}
          selectedIds={selectedIds}
          hoveredId={hoveredId}
          expandedIds={expandedIds}
          onToggle={onToggle}
          onHoverNode={onHoverNode}
          onUnhoverNode={onUnhoverNode}
          onAddChild={onAddChild}
        />
      ))}
    </>
  );
}

export default function NodeTree({ nodes, selectedIds, hoveredId, onHoverNode, onUnhoverNode, onAddChild }: Props) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const handleAddChild = (parentId: string) => {
    setExpandedIds((prev) => new Set([...prev, parentId]));
    onAddChild(parentId);
  };

  const toggle = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const roots = buildTree(nodes);

  if (roots.length === 0) {
    return (
      <div style={{ padding: "8px 16px", fontSize: 13, color: "#9ca3af" }}>
        No nodes yet
      </div>
    );
  }

  return (
    <div style={{ padding: "4px 0" }}>
      {roots.map((treeNode) => (
        <TreeRow
          key={treeNode.node.id}
          treeNode={treeNode}
          depth={0}
          selectedIds={selectedIds}
          hoveredId={hoveredId}
          expandedIds={expandedIds}
          onToggle={toggle}
          onHoverNode={onHoverNode}
          onUnhoverNode={onUnhoverNode}
          onAddChild={handleAddChild}
        />
      ))}
    </div>
  );
}
