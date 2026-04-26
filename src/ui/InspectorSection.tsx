// ---------------------------------------------------------------------------
// InspectorRow — shared label/value row used by NodeInspector and
// EdgeInspector inside their tab bodies. The inspector previously stacked
// these inside an `InspectorSection` wrapper; that wrapper went away when
// the inspectors moved to a tab-strip layout (the tab itself is now the
// section anchor), but the row primitive is still shared so the two
// inspectors keep identical rhythm.
// ---------------------------------------------------------------------------

import type { ReactNode } from "react";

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
