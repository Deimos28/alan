import type { BudaNode } from "./graph";
import NodeTree from "./NodeTree";
import "./SidePanel.css";

interface Props {
  selectedIds: Set<string>;
  collapsedIds: Set<string>;
  hoveredId: string | null;
  onHoverNode: (id: string) => void;
  onUnhoverNode: () => void;
  onToggleCollapse: (id: string) => void;
  nodes: BudaNode[];
  onAddNode: () => void;
  onAddChild: (parentId: string) => void;
  onReparent: (nodeId: string, newParentId: string | null) => void;
  onSelectNode: (id: string, additive: boolean) => void;
  onRename: (id: string, label: string) => void;
  onConnect: (sourceId: string, targetId: string) => void;
}

function SectionHeader({ label }: { label: string }) {
  return (
    <div style={{
      padding: "12px 16px 8px",
      fontSize: 11,
      fontWeight: 600,
      textTransform: "uppercase",
      letterSpacing: "0.06em",
      color: "#9ca3af",
    }}>
      {label}
    </div>
  );
}

export default function SidePanel({ selectedIds, collapsedIds, hoveredId, onHoverNode, onUnhoverNode, onToggleCollapse, nodes, onAddNode, onAddChild, onReparent, onSelectNode, onRename, onConnect }: Props) {
  const selectedNodes = nodes.filter((n) => selectedIds.has(n.id));

  return (
    <div style={{
      width: 220,
      flexShrink: 0,
      borderRight: "1px solid #e5e7eb",
      background: "#fff",
      display: "flex",
      flexDirection: "column",
      overflow: "hidden",
    }}>
      <SectionHeader label="Nodes" />
      <div style={{ flex: 1, overflowY: "auto" }}>
        <NodeTree nodes={nodes} selectedIds={selectedIds} collapsedIds={collapsedIds} hoveredId={hoveredId} onHoverNode={onHoverNode} onUnhoverNode={onUnhoverNode} onToggleCollapse={onToggleCollapse} onAddChild={onAddChild} onReparent={onReparent} onSelectNode={onSelectNode} onRename={onRename} />
        <div style={{ padding: "4px 8px 8px" }}>
          <button
            onClick={onAddNode}
            style={{
              width: "100%",
              padding: "5px 0",
              fontSize: 12,
              color: "#6b7280",
              background: "none",
              border: "1px dashed #d1d5db",
              borderRadius: 6,
              cursor: "pointer",
            }}
            className="add-node-btn"
          >
            + Add node
          </button>
        </div>
      </div>

      {selectedNodes.length === 2 && (
        <div style={{ padding: "10px 16px", borderTop: "1px solid #e5e7eb" }}>
          <button
            onClick={() => onConnect(selectedNodes[0].id, selectedNodes[1].id)}
            style={{
              width: "100%",
              padding: "6px 0",
              fontSize: 13,
              fontWeight: 500,
              color: "#fff",
              background: "#3b82f6",
              border: "none",
              borderRadius: 6,
              cursor: "pointer",
            }}
          >
            Connect nodes
          </button>
        </div>
      )}
    </div>
  );
}
