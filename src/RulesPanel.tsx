// ---------------------------------------------------------------------------
// RulesPanel — left panel section listing all style rules for the active view.
//
// Displays a flat list of every rule across all six target properties, in
// evaluation order per property. Each row shows the property name (bold,
// dark) followed by a truncated predicate (lighter), the token value, a
// "matches N" counter, and reorder/delete controls.
//
// Stage 3 additions (rule-debuggability pass):
//   • "matches N" counter sits next to the value chip — answers
//     "is this rule reaching anything?" at a glance. Computed by the
//     style pipeline and passed in via `ruleStats`.
//   • A rule that fires for some elements but never wins for any of them
//     (every match is overridden by a later rule for the same property)
//     gets a muted "overridden" tag. This catches dead rules that were
//     promoted past by a later, broader rule.
//   • Hovering a row temporarily highlights the matching nodes/edges on
//     the canvas — onHoverRule / onUnhoverRule are wired upstream to a
//     renderer call that toggles a CSS class. State remains one-way
//     (React → Cytoscape); no listener writes back.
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
import type { RuleStats } from "./pipeline";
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
  /** Per-rule match / win counts from the latest pipeline run. Optional —
   *  rendered as "—" when absent (e.g. before the first pipeline run). */
  ruleStats?: RuleStats;
  onSelectRule: (id: string, property: TargetProperty) => void;
  onAddRule: (property: TargetProperty) => void;
  onDeleteRule: (id: string, property: TargetProperty) => void;
  onMoveRule: (id: string, property: TargetProperty, direction: "up" | "down") => void;
  /** Fired when the cursor enters / leaves a rule row. Upstream uses
   *  these to drive the canvas highlight; the panel itself is stateless
   *  with respect to hover. */
  onHoverRule?: (id: string) => void;
  onUnhoverRule?: () => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function RulesPanel({
  ruleSets,
  selectedRuleId,
  ruleStats,
  onSelectRule,
  onAddRule,
  onDeleteRule,
  onMoveRule,
  onHoverRule,
  onUnhoverRule,
}: Props) {
  const allRules: { rule: StyleRule; property: TargetProperty; index: number; total: number }[] = [];
  for (const prop of PROP_ORDER) {
    const rules = ruleSets[prop] ?? [];
    rules.forEach((rule, i) => allRules.push({ rule, property: prop, index: i, total: rules.length }));
  }

  /** Returns "matches N" + whether the rule is fully overridden by later
   *  rules in the same property cascade (matched something but never
   *  won). */
  function ruleMeta(ruleId: string): { matchCount: number; overridden: boolean } {
    if (!ruleStats) return { matchCount: 0, overridden: false };
    const matches = ruleStats.matches.get(ruleId)?.size ?? 0;
    const wins    = ruleStats.wins.get(ruleId)?.size ?? 0;
    return { matchCount: matches, overridden: matches > 0 && wins === 0 };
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
        <div className="px-6 py-3 text-[11px] text-(--color-fg-subtle)">
          No rules yet. Use "Add…" to create one.
        </div>
      )}

      <div className="overflow-y-auto">
        {allRules.map(({ rule, property, index, total }) => {
          const isSelected = rule.id === selectedRuleId;
          const { matchCount, overridden } = ruleMeta(rule.id);
          return (
            <div
              key={rule.id}
              data-testid={`rule-row-${rule.id}`}
              onClick={() => onSelectRule(rule.id, property)}
              onMouseEnter={() => onHoverRule?.(rule.id)}
              onMouseLeave={() => onUnhoverRule?.()}
              className={[
                // Density (Pass 5): pl-5 pr-3 py-1.5 (was pl-7 pr-5 py-2.5),
                // gap-2.5 (was gap-3). Rows are tabular metadata — they
                // belong tight together so the eye scans down the
                // property column without losing place. The 2 px accent
                // left bar on selection still sits inside pl-5 cleanly.
                "group flex items-center gap-2.5 pl-5 pr-3 py-1.5 cursor-pointer text-[11px] border-l-2 transition-colors",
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

              {/* Match count + overridden badge.
                  Faint when matchCount = 0 so the eye treats "this rule
                  isn't reaching anything" as low-priority info; bold
                  enough at >0 to read at a glance. The overridden badge
                  uses the violet override token to mirror the same
                  semantic anywhere it appears (tree marker, inspector
                  trace, here). */}
              <span
                data-testid={`rule-matches-${rule.id}`}
                title={
                  overridden
                    ? `Matches ${matchCount} but every match is overridden by a later rule`
                    : `Matches ${matchCount} elements`
                }
                className={[
                  "shrink-0 text-[10px] tabular-nums whitespace-nowrap",
                  matchCount === 0 ? "text-(--color-fg-faint)" : "text-(--color-fg-muted)",
                ].join(" ")}
              >
                {matchCount}
              </span>
              {overridden && (
                <span
                  data-testid={`rule-overridden-${rule.id}`}
                  title="Every match is overridden by a later rule for the same property"
                  className="shrink-0 text-[9px] uppercase tracking-wider text-(--color-override) leading-none"
                >
                  ◆
                </span>
              )}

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
