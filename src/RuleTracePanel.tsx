// ---------------------------------------------------------------------------
// RuleTracePanel — collapsible section rendered inside NodeInspector /
// EdgeInspector. Shows, for the currently selected element, which rules
// fired, which didn't fire, and which errored (spec §5.8).
//
// For each property that has at least one rule, we render one row per rule
// in evaluation order, plus a summary line showing the final resolved value
// (and whether a manual override trumped the rule cascade).
// ---------------------------------------------------------------------------

import { useState } from "react";
import type { TargetProperty, StyleToken, ColourToken, ViewRuleSets } from "./styling";
import type { RuleEvalResult } from "./ruleEval";
import { PALETTE } from "./styling";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  /** Trace data keyed by TargetProperty. Missing entries mean "no rules for
   * that property on the active view", and the property is skipped. */
  traceByProperty: Partial<Record<TargetProperty, RuleEvalResult>>;
  /** The active view's rule sets, so we can display each rule's predicate
   * and value next to its trace entry. */
  ruleSets: ViewRuleSets;
  /** Restrict which target properties are rendered. Defaults to the three
   * property families appropriate to the inspector kind (node or edge). */
  propertyOrder: TargetProperty[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const PROP_LABEL: Record<TargetProperty, string> = {
  nodeColour:     "Colour",
  nodeSize:       "Size",
  nodeVisibility: "Visibility",
  edgeColour:     "Colour",
  edgeWidth:      "Width",
  edgeVisibility: "Visibility",
};

/** Truncate a predicate like RulesPanel does for compact trace rows. */
function truncatePredicate(pred: string, maxLen = 28): string {
  const p = pred.trim();
  if (!p) return "(always)";
  if (p.length <= maxLen) return p;
  return p.slice(0, 18) + "…" + p.slice(-6);
}

/** Colour swatch for a colour token, text otherwise. */
function ValueChip({ property, value }: { property: TargetProperty; value: StyleToken }) {
  if (property === "nodeColour" || property === "edgeColour") {
    return (
      <span style={{
        display: "inline-block",
        width: 10, height: 10, borderRadius: 2,
        background: PALETTE[value as ColourToken] ?? "#999",
        border: "1px solid rgba(0,0,0,0.15)",
        flexShrink: 0,
      }} />
    );
  }
  return <span style={{ fontSize: 10, color: "#6b7280", fontStyle: "italic" }}>{value}</span>;
}

/** Render the status icon for a single rule's trace entry. */
function StatusIcon({ status }: { status: "fired" | "not-fired" | "null" | "error" }) {
  const styles: Record<typeof status, { char: string; colour: string; title: string }> = {
    fired:       { char: "✓", colour: "#16a34a", title: "Fired" },
    "not-fired": { char: "·", colour: "#9ca3af", title: "Did not fire" },
    null:        { char: "∅", colour: "#9ca3af", title: "Null (skipped)" },
    error:       { char: "⚠", colour: "#f59e0b", title: "Predicate error" },
  };
  const s = styles[status];
  return (
    <span
      title={s.title}
      style={{ color: s.colour, fontWeight: 600, width: 12, display: "inline-block", textAlign: "center" }}
    >
      {s.char}
    </span>
  );
}

/**
 * Classify a single trace entry. Distinguishes "not fired because predicate
 * returned false" (dot) from "not fired because predicate was null/empty"
 * (∅) so the reader can spot missing-data issues. Errors are kept separate
 * from invalid-token cases even though both surface as ⚠, because the
 * failure mode differs.
 */
function classify(
  predicateResult: boolean | null | "error",
  fired: boolean,
): "fired" | "not-fired" | "null" | "error" {
  if (predicateResult === "error") return "error";
  if (fired) return "fired";
  if (predicateResult === null) return "null";
  return "not-fired";
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function RuleTracePanel({ traceByProperty, ruleSets, propertyOrder }: Props) {
  const [expanded, setExpanded] = useState(false);

  // Only render properties that have at least one rule AND a trace.
  const visibleProps = propertyOrder.filter(p => {
    const rules = ruleSets[p] ?? [];
    return rules.length > 0;
  });

  // Don't render the section header at all if there's nothing to show.
  if (visibleProps.length === 0) return null;

  return (
    <div style={{ borderBottom: "1px solid #f3f4f6", paddingBottom: 8 }}>
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        aria-expanded={expanded}
        aria-label="Toggle rule trace"
        style={{
          width: "100%",
          padding: "8px 12px 4px",
          background: "none",
          border: "none",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          gap: 6,
          fontSize: 10,
          fontWeight: 700,
          textTransform: "uppercase",
          letterSpacing: "0.07em",
          color: "#9ca3af",
          textAlign: "left",
        }}
      >
        <span style={{ fontSize: 9 }}>{expanded ? "▼" : "▶"}</span>
        Rule Trace
      </button>

      {expanded && (
        <div style={{ padding: "0 12px", display: "flex", flexDirection: "column", gap: 8 }}>
          {visibleProps.map(prop => {
            const rules = ruleSets[prop] ?? [];
            const result = traceByProperty[prop];
            if (!result) return null;
            return (
              <div key={prop}>
                <div style={{ fontSize: 10, fontWeight: 600, color: "#6b7280", marginBottom: 2 }}>
                  {PROP_LABEL[prop]}
                </div>
                {rules.map((rule, i) => {
                  const entry = result.trace[i];
                  if (!entry) return null;
                  const status = classify(entry.predicateResult, entry.fired);
                  return (
                    <div
                      key={rule.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 11,
                        padding: "1px 0",
                      }}
                    >
                      <StatusIcon status={status} />
                      <span style={{
                        flex: 1,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        color: entry.fired ? "#374151" : "#9ca3af",
                        fontFamily: "monospace",
                        fontSize: 10,
                      }}>
                        {truncatePredicate(rule.predicate)}
                      </span>
                      <ValueChip property={prop} value={rule.value} />
                      {entry.errorMessage && (
                        <span
                          title={entry.errorMessage}
                          style={{ color: "#f59e0b", fontSize: 9, maxWidth: 80, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                        >
                          {entry.errorMessage}
                        </span>
                      )}
                    </div>
                  );
                })}
                {/* Summary: final value + override marker */}
                <div style={{
                  fontSize: 10,
                  color: "#6b7280",
                  paddingLeft: 18,
                  marginTop: 1,
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                }}>
                  <span>→ final:</span>
                  {result.value === null
                    ? <span style={{ color: "#d1d5db" }}>(default)</span>
                    : <><ValueChip property={prop} value={result.value} /><span>{result.value}</span></>
                  }
                  {result.overrideApplied && (
                    <span style={{ color: "#7c3aed" }} title="Manual override applied">◆ override</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
