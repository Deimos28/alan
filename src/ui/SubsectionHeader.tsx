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
  // Density (Pass 5): pt-3 / pb-1.5 / gap-2 / px-6 — the subsection sits
  // *inside* a section header's pb-2, so its own pt-3 produces the medium
  // spacing tier between related groups (Data → Column types →
  // Derived columns) without competing with the strong section break.
  return (
    <div className="px-6 pt-3 pb-1.5 flex items-center justify-between gap-2">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-(--color-fg-muted) leading-tight">
        {label}
      </span>
      {actions}
    </div>
  );
}
