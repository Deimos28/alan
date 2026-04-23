import type { BudaNode } from "./graph";
import NodeTree from "./NodeTree";
import "./SidePanel.css";

interface Props {
  selectedIds: Set<string>;
  collapsedIds: Set<string>;
  hoveredId: string | null;
  title?: string;
  embedded?: boolean;
  computedColours?: Map<string, string>;
  overriddenIds?: Set<string>;
  onHoverNode: (id: string) => void;
  onUnhoverNode: () => void;
  onToggleCollapse: (id: string) => void;
  nodes: BudaNode[];
  onAddNode: () => void;
  onAddChild: (parentId: string) => void;
  onReparent: (nodeId: string, newParentId: string | null) => void;
  onSelectNode: (id: string, additive: boolean) => void;
  onRename: (id: string, label: string) => void;
}

function SectionHeader({ label, embedded = false }: { label: string; embedded?: boolean }) {
  return (
    <div style={{
      padding: embedded ? "14px 16px 10px" : "12px 16px 8px",
      fontSize: embedded ? 14 : 11,
      fontWeight: 600,
      textTransform: embedded ? "none" : "uppercase",
      letterSpacing: embedded ? "0" : "0.06em",
      color: embedded ? "#111827" : "#9ca3af",
      borderBottom: embedded ? "1px solid #f3f4f6" : "none",
    }}>
      {label}
    </div>
  );
}

export default function SidePanel({ selectedIds, collapsedIds, hoveredId, title = "Tree", embedded = false, computedColours, overriddenIds, onHoverNode, onUnhoverNode, onToggleCollapse, nodes, onAddNode, onAddChild, onReparent, onSelectNode, onRename }: Props) {
  return (
    <div style={{
      width: embedded ? "100%" : 220,
      flexShrink: 0,
      borderRight: embedded ? "none" : "1px solid #e5e7eb",
      background: "#fff",
      display: "flex",
      flexDirection: "column",
      overflow: "hidden",
    }}>
      <SectionHeader label={title} embedded={embedded} />
      <div style={{ flex: 1, overflowY: "auto" }}>
        <NodeTree nodes={nodes} selectedIds={selectedIds} collapsedIds={collapsedIds} hoveredId={hoveredId} computedColours={computedColours} overriddenIds={overriddenIds} onAddRoot={onAddNode} onHoverNode={onHoverNode} onUnhoverNode={onUnhoverNode} onToggleCollapse={onToggleCollapse} onAddChild={onAddChild} onReparent={onReparent} onSelectNode={onSelectNode} onRename={onRename} />
      </div>
    </div>
  );
}
