import type { BudaNode } from "./graph";
import NodeTree from "./NodeTree";
import "./SidePanel.css";

interface Props {
  selectedIds: Set<string>;
  hoveredId: string | null;
  onHoverNode: (id: string) => void;
  onUnhoverNode: () => void;
  nodes: BudaNode[];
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

export default function SidePanel({ selectedIds, hoveredId, onHoverNode, onUnhoverNode, nodes, onConnect }: Props) {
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
        <NodeTree nodes={nodes} selectedIds={selectedIds} hoveredId={hoveredId} onHoverNode={onHoverNode} onUnhoverNode={onUnhoverNode} />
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
