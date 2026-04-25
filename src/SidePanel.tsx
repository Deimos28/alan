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
    // label in the middle panel. 24 px top padding (pt-6) so the header
    // doesn't crowd the panel's top edge — anything tighter reads as
    // crammed against the toolbar divider.
    return (
      <div className="px-8 pt-7 pb-5 text-sm font-semibold text-(--color-fg-strong)">
        {label}
      </div>
    );
  }
  // Standalone (non-embedded) — uppercase muted label, matching SectionHeader.
  return (
    <div className="px-8 pt-6 pb-4 text-[11px] font-semibold uppercase tracking-wider text-(--color-fg-subtle)">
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
