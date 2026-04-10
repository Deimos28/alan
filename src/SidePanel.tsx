import type { BudaNode } from "./graph";

interface Props {
  selectedIds: Set<string>;
  nodes: BudaNode[];
  onConnect: (sourceId: string, targetId: string) => void;
}

export default function SidePanel({ selectedIds, nodes, onConnect }: Props) {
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
      <div style={{
        padding: "12px 16px",
        fontSize: 11,
        fontWeight: 600,
        textTransform: "uppercase",
        letterSpacing: "0.06em",
        color: "#9ca3af",
        borderBottom: "1px solid #e5e7eb",
      }}>
        Selection
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "8px 0" }}>
        {selectedNodes.length === 0 ? (
          <div style={{
            padding: "8px 16px",
            fontSize: 13,
            color: "#9ca3af",
          }}>
            No nodes selected
          </div>
        ) : (
          selectedNodes.map((node) => (
            <div
              key={node.id}
              style={{
                padding: "6px 16px",
                fontSize: 13,
                color: "#111827",
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <span style={{
                width: 10,
                height: 10,
                borderRadius: 2,
                background: node.color,
                flexShrink: 0,
              }} />
              {node.label}
            </div>
          ))
        )}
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
