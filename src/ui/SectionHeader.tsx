// ---------------------------------------------------------------------------
// SectionHeader — left-panel section heading.
//
// One look across all left-panel sections: 14 px dark bold, the same
// treatment as the "Projection" / "Tree" titles. The previous uppercase
// muted style turned out to read as a footnote rather than a heading,
// hard to scan when stacked.
//
// Actions (e.g. "+ Add…" controls) render on their own row below the title
// rather than inline trailing — gives the +Add affordance proper
// breathing room and matches the design pass per the design feedback.
// ---------------------------------------------------------------------------

import type { ReactNode } from "react";

interface Props {
  label: string;
  /** Rendered below the title on its own row. Use for +Add controls,
   *  inline help text, etc. */
  actions?: ReactNode;
}

export default function SectionHeader({ label, actions }: Props) {
  return (
    <div className="px-8 pt-7 pb-3 border-t border-(--color-divider) flex flex-col gap-3">
      <span className="text-sm font-semibold text-(--color-fg-strong)">
        {label}
      </span>
      {actions}
    </div>
  );
}
