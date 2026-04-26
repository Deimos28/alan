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
//
// Density (Pass 5): pt-5 / pb-2 / gap-2 instead of the previous pt-7 / pb-3
// / gap-3. The earlier values targeted Notion-style generous breathing
// room; ALAN reads more like a desktop analysis tool and benefits from
// tighter rhythm. Top still > bottom because the top border anchors the
// section and the title needs air above it. Horizontal trimmed from
// px-8 to px-6 to match the rest of the panel chrome.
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
    <div className="px-6 pt-5 pb-2 border-t border-(--color-divider) flex flex-col gap-2">
      <span className="text-sm font-semibold text-(--color-fg-strong) leading-tight">
        {label}
      </span>
      {actions}
    </div>
  );
}
