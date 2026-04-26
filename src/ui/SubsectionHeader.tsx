// ---------------------------------------------------------------------------
// SubsectionHeader — header used by sub-sections nested *inside* a top-level
// pipeline stage (Data / Projection / Formatting Rules).
//
// Visual hierarchy:
//   • SectionHeader  — top-level pipeline stages: 14 px bold, fg-strong.
//   • SubsectionHeader — nested groupings inside a stage: 10 px uppercase,
//     muted. This matches DESIGN.md's section-header rule and lines up
//     with SchemaPanel's existing "Column types" treatment so every
//     subsection across the app reads the same way.
//
// Optional `actions` slot renders to the right of the title — used for
// trailing controls like "+ Add column" without forcing a second row.
// ---------------------------------------------------------------------------

import type { ReactNode } from "react";

interface Props {
  label: string;
  actions?: ReactNode;
}

export default function SubsectionHeader({ label, actions }: Props) {
  return (
    <div className="px-8 pt-5 pb-2 flex items-center justify-between gap-3">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-(--color-fg-muted)">
        {label}
      </span>
      {actions}
    </div>
  );
}
