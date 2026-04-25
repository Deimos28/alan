// ---------------------------------------------------------------------------
// RulesPanel — left panel section listing all style rules for the active view.
//
// Displays a flat list of every rule across all six target properties, in
// evaluation order per property. Each row shows the property name (bold,
// dark) followed by a truncated predicate (lighter), the token value, and
// reorder/delete controls.
//
// Visual choices:
//   • Property label dark + medium weight; predicate muted — primary/
//     secondary hierarchy that the eye can scan as columns.
//   • Soft hover background on every row; selected row has a faint accent
//     tint plus a 2 px accent left bar for "you are here".
//   • No inner borders on rows; vertical rhythm comes from spacing alone.
// ---------------------------------------------------------------------------

import type { ViewRuleSets, TargetProperty, StyleToken } from "./styling";
import type { StyleRule } from "./styling";
import { PALETTE } from "./styling";
import SectionHeader from "./ui/SectionHeader";

// ---------------------------------------------------------------------------
// Property icon helpers
// ---------------------------------------------------------------------------

const PROP_LABEL: Record<TargetProperty, string> = {
  nodeColour:     "Colour",
  nodeSize:       "Size",
  nodeVisibility: "Visibility",
  edgeColour:     "E.Colour",
  edgeWidth:      "E.Width",
  edgeVisibility: "E.Visibility",
};

const PROP_ORDER: TargetProperty[] = [
  "nodeColour", "nodeSize", "nodeVisibility",
  "edgeColour", "edgeWidth", "edgeVisibility",
];

/** Colour swatch or text token chip for the rule value column. */
function ValueChip({ property, value }: { property: TargetProperty; value: StyleToken }) {
  if (property === "nodeColour" || property === "edgeColour") {
    return (
      <span
        className="inline-block w-3 h-3 rounded-sm border border-black/15 shrink-0"
        style={{ background: PALETTE[value as keyof typeof PALETTE] ?? "#999" }}
      />
    );
  }
  return (
    <span className="text-[10px] italic text-(--color-fg-muted)">
      {value}
    </span>
  );
}

/** Truncate predicate for display: first 14 chars + "…" + last 6 chars if long. */
function truncatePredicate(pred: string, maxLen = 22): string {
  if (!pred.trim()) return "(always)";
  if (pred.length <= maxLen) return pred;
  return pred.slice(0, 14) + "…" + pred.slice(-6);
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  ruleSets: ViewRuleSets;
  selectedRuleId: string | null;
  onSelectRule: (id: string, property: TargetProperty) => void;
  onAddRule: (property: TargetProperty) => void;
  onDeleteRule: (id: string, property: TargetProperty) => void;
  onMoveRule: (id: string, property: TargetProperty, direction: "up" | "down") => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function RulesPanel({
  ruleSets,
  selectedRuleId,
  onSelectRule,
  onAddRule,
  onDeleteRule,
  onMoveRule,
}: Props) {
  const allRules: { rule: StyleRule; property: TargetProperty; index: number; total: number }[] = [];
  for (const prop of PROP_ORDER) {
    const rules = ruleSets[prop] ?? [];
    rules.forEach((rule, i) => allRules.push({ rule, property: prop, index: i, total: rules.length }));
  }

  return (
    <div className="flex flex-col min-h-0">
      <SectionHeader
        label="Formatting Rules"
        actions={
          <select
            aria-label="Add rule"
            className="self-start text-xs px-2.5 py-1.5 border border-(--color-border) rounded-(--radius-control) bg-white text-(--color-fg) cursor-pointer hover:border-(--color-border-strong) focus:outline-none focus:ring-2 focus:ring-(--color-accent)/30 focus:border-(--color-accent) transition-colors"
            value=""
            onChange={(e) => {
              if (e.target.value) onAddRule(e.target.value as TargetProperty);
              e.target.value = "";
            }}
          >
            <option value="">+ Add rule…</option>
            {PROP_ORDER.map(p => (
              <option key={p} value={p}>{PROP_LABEL[p]}</option>
            ))}
          </select>
        }
      />

      {allRules.length === 0 && (
        <div className="px-8 py-5 text-[11px] text-(--color-fg-subtle)">
          No rules yet. Use "Add…" to create one.
        </div>
      )}

      <div className="overflow-y-auto">
        {allRules.map(({ rule, property, index, total }) => {
          const isSelected = rule.id === selectedRuleId;
          return (
            <div
              key={rule.id}
              data-testid={`rule-row-${rule.id}`}
              onClick={() => onSelectRule(rule.id, property)}
              className={[
                "group flex items-center gap-3 pl-7 pr-5 py-2.5 cursor-pointer text-[11px] border-l-2 transition-colors",
                isSelected
                  ? "bg-(--color-panel-active) border-l-(--color-accent)"
                  : "border-l-transparent hover:bg-(--color-panel-hover)",
              ].join(" ")}
            >
              {/* Property label — primary in the row hierarchy */}
              <span className="w-14 shrink-0 text-[10px] font-medium text-(--color-fg) overflow-hidden text-ellipsis whitespace-nowrap">
                {PROP_LABEL[property]}
              </span>

              {/* Predicate — secondary, muted */}
              <span className="flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-(--color-fg-muted) font-mono">
                {truncatePredicate(rule.predicate)}
              </span>

              {/* Value chip */}
              <ValueChip property={property} value={rule.value} />

              {/* Reorder + delete: hidden until row is hovered/selected */}
              <div className={[
                "flex items-center gap-0.5 transition-opacity",
                isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100",
              ].join(" ")}>
                <button
                  type="button"
                  aria-label="Move rule up"
                  disabled={index === 0}
                  onClick={(e) => { e.stopPropagation(); onMoveRule(rule.id, property, "up"); }}
                  className="px-1 leading-none text-(--color-fg-subtle) hover:text-(--color-fg) disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                >↑</button>
                <button
                  type="button"
                  aria-label="Move rule down"
                  disabled={index === total - 1}
                  onClick={(e) => { e.stopPropagation(); onMoveRule(rule.id, property, "down"); }}
                  className="px-1 leading-none text-(--color-fg-subtle) hover:text-(--color-fg) disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                >↓</button>
                <button
                  type="button"
                  aria-label="Delete rule"
                  onClick={(e) => { e.stopPropagation(); onDeleteRule(rule.id, property); }}
                  className="px-1 leading-none text-(--color-fg-faint) hover:text-(--color-danger) cursor-pointer"
                >×</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
