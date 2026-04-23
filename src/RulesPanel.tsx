// ---------------------------------------------------------------------------
// RulesPanel — left panel section listing all style rules for the active view.
//
// Displays a flat list of every rule across all six target properties, in
// evaluation order per property. Each row shows a property icon, a truncated
// predicate, the token value, and ↑↓/× controls.
// Clicking a row opens the RuleEditor in the inspector.
// ---------------------------------------------------------------------------

import type { ViewRuleSets, TargetProperty, StyleToken } from "./styling";
import type { StyleRule } from "./styling";
import { PALETTE } from "./styling";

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
      <span style={{
        display: "inline-block",
        width: 12,
        height: 12,
        borderRadius: 2,
        background: PALETTE[value as keyof typeof PALETTE] ?? "#999",
        border: "1px solid rgba(0,0,0,0.15)",
        flexShrink: 0,
      }} />
    );
  }
  return (
    <span style={{ fontSize: 10, color: "#6b7280", fontStyle: "italic" }}>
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
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
      <div style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "8px 12px 4px",
        borderTop: "1px solid #f3f4f6",
      }}>
        <span style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em", color: "#9ca3af" }}>
          Rules
        </span>
        <select
          aria-label="Add rule"
          style={{ fontSize: 11, padding: "1px 4px", border: "1px solid #d1d5db", borderRadius: 4, cursor: "pointer" }}
          value=""
          onChange={(e) => {
            if (e.target.value) onAddRule(e.target.value as TargetProperty);
            e.target.value = "";
          }}
        >
          <option value="">+ Add…</option>
          {PROP_ORDER.filter(p => !p.startsWith("edge")).map(p => (
            <option key={p} value={p}>{PROP_LABEL[p]}</option>
          ))}
        </select>
      </div>

      {allRules.length === 0 && (
        <div style={{ padding: "8px 12px", fontSize: 11, color: "#9ca3af" }}>
          No rules yet. Use "Add…" to create one.
        </div>
      )}

      <div style={{ overflowY: "auto" }}>
        {allRules.map(({ rule, property, index, total }) => {
          const isSelected = rule.id === selectedRuleId;
          return (
            <div
              key={rule.id}
              data-testid={`rule-row-${rule.id}`}
              onClick={() => onSelectRule(rule.id, property)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                padding: "4px 8px 4px 12px",
                cursor: "pointer",
                background: isSelected ? "#eff6ff" : "transparent",
                borderLeft: isSelected ? "2px solid #3b82f6" : "2px solid transparent",
                fontSize: 11,
              }}
            >
              {/* Property label */}
              <span style={{
                width: 50,
                flexShrink: 0,
                fontSize: 10,
                color: "#9ca3af",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}>
                {PROP_LABEL[property]}
              </span>

              {/* Predicate (truncated) */}
              <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#374151" }}>
                {truncatePredicate(rule.predicate)}
              </span>

              {/* Value chip */}
              <ValueChip property={property} value={rule.value} />

              {/* Reorder buttons */}
              <button
                type="button"
                aria-label="Move rule up"
                disabled={index === 0}
                onClick={(e) => { e.stopPropagation(); onMoveRule(rule.id, property, "up"); }}
                style={{ fontSize: 9, padding: "0 2px", border: "none", background: "none", cursor: "pointer", color: "#9ca3af", lineHeight: 1 }}
              >↑</button>
              <button
                type="button"
                aria-label="Move rule down"
                disabled={index === total - 1}
                onClick={(e) => { e.stopPropagation(); onMoveRule(rule.id, property, "down"); }}
                style={{ fontSize: 9, padding: "0 2px", border: "none", background: "none", cursor: "pointer", color: "#9ca3af", lineHeight: 1 }}
              >↓</button>

              {/* Delete */}
              <button
                type="button"
                aria-label="Delete rule"
                onClick={(e) => { e.stopPropagation(); onDeleteRule(rule.id, property); }}
                style={{ fontSize: 11, padding: "0 2px", border: "none", background: "none", cursor: "pointer", color: "#d1d5db", lineHeight: 1 }}
              >×</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
