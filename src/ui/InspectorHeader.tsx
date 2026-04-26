// ---------------------------------------------------------------------------
// InspectorHeader — the prominent "what is selected" header at the top of
// the NodeInspector / EdgeInspector. Anchors the middle panel as the
// selection-context column rather than a quiet sidebar.
//
// Two lines:
//   • title    — the element's primary identifier, large and bold
//   • subtitle — secondary context (parent breadcrumb for nodes, "Edge"
//                kind label for edges); muted, smaller
//
// The override marker (◆) sits on the right and stays vertically centered
// against the title so it's an unambiguous metadata badge rather than
// confusable with the subtitle.
// ---------------------------------------------------------------------------

import type { ReactNode } from "react";

interface Props {
  title: string;
  subtitle?: ReactNode;
  /** When true, render the ◆ override marker on the right. */
  overrideMarker?: boolean;
  overrideMarkerTitle?: string;
}

export default function InspectorHeader({
  title,
  subtitle,
  overrideMarker = false,
  overrideMarkerTitle = "Manual overrides active",
}: Props) {
  // Density (Pass 5): px-6 pt-4 pb-3 (was px-8 pt-6 pb-5). The header
  // anchors the middle column visually — it doesn't need to BE the
  // entire visible chrome. Inner gap-0.5 between title and subtitle keeps
  // them visually a unit; gap-2 between the title column and the ◆
  // marker.
  return (
    <div className="px-6 pt-4 pb-3 border-b border-(--color-divider) flex items-start gap-2">
      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
        <span className="text-base font-semibold text-(--color-fg-strong) leading-tight overflow-hidden text-ellipsis whitespace-nowrap">
          {title}
        </span>
        {subtitle !== undefined && subtitle !== "" && (
          <span className="text-[11px] text-(--color-fg-muted) leading-tight overflow-hidden text-ellipsis whitespace-nowrap">
            {subtitle}
          </span>
        )}
      </div>
      {overrideMarker && (
        <span
          title={overrideMarkerTitle}
          className="text-base text-(--color-override) leading-tight"
        >
          ◆
        </span>
      )}
    </div>
  );
}
