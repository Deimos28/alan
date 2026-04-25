// ---------------------------------------------------------------------------
// InspectorSection / InspectorRow — primitives shared by NodeInspector and
// EdgeInspector to keep their internal rhythm identical.
//
// Padding: 16 px horizontal, 12 px top under the section label, 16 px under
// content. Section label is 11 px uppercase muted, the same treatment used
// by the left-panel SectionHeader so the two surfaces feel coherent.
// ---------------------------------------------------------------------------

import type { ReactNode } from "react";

export function InspectorSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-b border-(--color-divider) pb-5">
      <div className="px-8 pt-6 pb-3 text-[11px] font-semibold uppercase tracking-wider text-(--color-fg-subtle)">
        {title}
      </div>
      <div className="px-8 flex flex-col gap-2">
        {children}
      </div>
    </div>
  );
}

export function InspectorRow({
  label,
  value,
  labelWidth = 110,
}: {
  label: string;
  value: ReactNode;
  /** Override the default 110 px label column for inspectors with shorter
   *  identifiers (e.g. EdgeInspector uses 60). */
  labelWidth?: number;
}) {
  return (
    <div className="flex items-baseline gap-2 text-[11px] min-h-[20px]">
      <span
        className="shrink-0 text-(--color-fg-subtle) overflow-hidden text-ellipsis whitespace-nowrap"
        style={{ width: labelWidth }}
      >
        {label}
      </span>
      <span className="flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-(--color-fg)">
        {value ?? <span className="text-(--color-fg-faint)">—</span>}
      </span>
    </div>
  );
}
