import { useState } from "react";
import type { BudaNode } from "./graph";

interface Props {
  nodes: BudaNode[];
  selectedIds: Set<string>;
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
  expandedIds,
  onToggle,
}: {
  treeNode: TreeNode;
  depth: number;
  selectedIds: Set<string>;
  expandedIds: Set<string>;
  onToggle: (id: string) => void;
}) {
  const { node, children } = treeNode;
  const hasChildren = children.length > 0;
  const isExpanded = expandedIds.has(node.id);
  const isSelected = selectedIds.has(node.id);

  return (
    <>
      <div
        className={"side-panel-node" + (isSelected ? " side-panel-node--selected" : "")}
        style={{ paddingLeft: 8 + depth * 16 }}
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
        {node.label}
      </div>

      {isExpanded && children.map((child) => (
        <TreeRow
          key={child.node.id}
          treeNode={child}
          depth={depth + 1}
          selectedIds={selectedIds}
          expandedIds={expandedIds}
          onToggle={onToggle}
        />
      ))}
    </>
  );
}

export default function NodeTree({ nodes, selectedIds }: Props) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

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
          expandedIds={expandedIds}
          onToggle={toggle}
        />
      ))}
    </div>
  );
}
