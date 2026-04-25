// ---------------------------------------------------------------------------
// SectionHeader — uppercase, semibold, muted label for vertical panel sections
// ("PROJECTION", "FORMATTING RULES", "TREE", "INSPECTOR").
//
// Kept tiny so typography/spacing is identical everywhere. An optional
// `trailing` slot carries the section's primary affordance.
// ---------------------------------------------------------------------------

import type { ReactNode } from "react";

interface Props {
  label: string;
  trailing?: ReactNode;
}

export default function SectionHeader({ label, trailing }: Props) {
  return (
    <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2 border-t border-(--color-divider)">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-(--color-fg-subtle)">
        {label}
      </span>
      {trailing}
    </div>
  );
}
