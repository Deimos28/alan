// ---------------------------------------------------------------------------
// SectionHeader — shared header used at the top of each vertical panel
// section ("PROJECTION", "FORMATTING RULES", "TREE", "INSPECTOR").
//
// Kept deliberately tiny so typography/spacing is identical everywhere. An
// optional `trailing` slot carries the section's primary affordance (e.g. the
// [+ Add…] control on the Formatting Rules header).
// ---------------------------------------------------------------------------

import type { ReactNode } from "react";

interface Props {
  label: string;
  trailing?: ReactNode;
}

export default function SectionHeader({ label, trailing }: Props) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "14px 16px 10px",
        fontSize: 11,
        fontWeight: 700,
        textTransform: "uppercase",
        letterSpacing: "0.07em",
        color: "#9ca3af",
        borderTop: "1px solid #f3f4f6",
      }}
    >
      <span>{label}</span>
      {trailing}
    </div>
  );
}
