// ---------------------------------------------------------------------------
// SidePanel — section header + the NodeTree, used inside the middle panel.
// The visible "Tree" header here is intentionally bigger than a generic
// SectionHeader because this section has only one occupant (the tree)
// rather than a stack of sub-sections.
// ---------------------------------------------------------------------------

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

function PanelHeader({ label, embedded = false }: { label: string; embedded?: boolean }) {
  if (embedded) {
    // "Tree" / "Inspector" headline above the NodeTree — the most prominent
    // label in the middle panel. Density (Pass 5): pt-4 pb-2 / px-6 (was
    // pt-7 pb-5 / px-8). The header anchors the column without dominating;
    // pt-4 still keeps it clear of the toolbar divider.
    return (
      <div className="px-6 pt-4 pb-2 text-sm font-semibold text-(--color-fg-strong) leading-tight">
        {label}
      </div>
    );
  }
  // Standalone (non-embedded) — uppercase muted label, matching SectionHeader.
  return (
    <div className="px-6 pt-4 pb-2 text-[11px] font-semibold uppercase tracking-wider text-(--color-fg-subtle) leading-tight">
      {label}
    </div>
  );
}

export default function SidePanel({
  selectedIds, collapsedIds, hoveredId, title = "Tree", embedded = false,
  computedColours, overriddenIds,
  onHoverNode, onUnhoverNode, onToggleCollapse,
  nodes, onAddNode, onAddChild, onReparent, onSelectNode, onRename,
}: Props) {
  return (
    <div
      className={[
        "flex flex-col flex-1 min-h-0 bg-white",
        embedded ? "" : "border-r border-(--color-divider)",
      ].join(" ")}
      style={{ width: embedded ? "100%" : 220, flexShrink: 0 }}
    >
      <PanelHeader label={title} embedded={embedded} />
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pb-2">
        <NodeTree
          nodes={nodes}
          selectedIds={selectedIds}
          collapsedIds={collapsedIds}
          hoveredId={hoveredId}
          computedColours={computedColours}
          overriddenIds={overriddenIds}
          onAddRoot={onAddNode}
          onHoverNode={onHoverNode}
          onUnhoverNode={onUnhoverNode}
          onToggleCollapse={onToggleCollapse}
          onAddChild={onAddChild}
          onReparent={onReparent}
          onSelectNode={onSelectNode}
          onRename={onRename}
        />
      </div>
    </div>
  );
}
