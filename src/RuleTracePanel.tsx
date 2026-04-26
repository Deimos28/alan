// ---------------------------------------------------------------------------
// RuleTracePanel — shows, for the currently selected element, which rules
// fired, which didn't fire, and which errored (spec §5.8).
//
// For each property that has at least one rule, renders one row per rule
// in evaluation order, plus a summary line showing the final resolved
// value (and whether a manual override trumped the rule cascade).
//
// Visibility modes:
//   • Default — wrapped in a collapsible "Rule Trace" toggle so the trace
//     can sit inside a long-scroll inspector without dominating the
//     viewport.
//   • alwaysExpanded — render trace content directly with no toggle. Used
//     when a parent surface (e.g. the inspector's Trace tab) already
//     gates visibility, so an extra toggle would be redundant.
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
  /** Restrict which target properties are rendered. */
  propertyOrder: TargetProperty[];
  /** When true, render the trace body directly with no collapsible toggle.
   *  Use when a parent surface (e.g. an inspector tab) already gates
   *  visibility. */
  alwaysExpanded?: boolean;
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
      <span
        className="inline-block w-2.5 h-2.5 rounded-sm border border-black/15 shrink-0"
        style={{ background: PALETTE[value as ColourToken] ?? "#999" }}
      />
    );
  }
  return <span className="text-[10px] italic text-(--color-fg-muted)">{value}</span>;
}

type Status = "applied" | "overridden" | "not-fired" | "null" | "error";

/** Render the status icon for a single rule's trace entry. */
function StatusIcon({ status }: { status: Status }) {
  const styles: Record<Status, { char: string; colour: string; title: string }> = {
    applied:     { char: "✓", colour: "var(--color-success)",   title: "Applied (winning rule)" },
    overridden:  { char: "◆", colour: "var(--color-override)",  title: "Fired but overridden by a later rule" },
    "not-fired": { char: "·", colour: "var(--color-fg-subtle)", title: "Did not fire" },
    null:        { char: "∅", colour: "var(--color-fg-subtle)", title: "Null (skipped)" },
    error:       { char: "⚠", colour: "var(--color-warning)",   title: "Predicate error" },
  };
  const s = styles[status];
  return (
    <span
      title={s.title}
      style={{ color: s.colour }}
      className="font-semibold w-3 inline-block text-center"
    >
      {s.char}
    </span>
  );
}

/**
 * Classify a single trace entry inside a property's rule cascade.
 *
 * Last-match-wins: among all fired rules for a property, only the latest
 * one actually shapes the property; earlier fired rules were overridden.
 * Distinguishing applied vs overridden makes "this rule lit up but was
 * superseded" a one-glance read.
 *
 * Predicate-null and predicate-error remain separate from regular
 * not-fired so missing-data and authoring-error cases are visible.
 */
function classify(
  predicateResult: boolean | null | "error",
  fired: boolean,
  isLastFired: boolean,
): Status {
  if (predicateResult === "error") return "error";
  if (fired) return isLastFired ? "applied" : "overridden";
  if (predicateResult === null) return "null";
  return "not-fired";
}

/** Index of the last rule whose trace entry has `fired === true`. -1 if
 *  nothing fired. Caller passes per-property arrays. */
function lastFiredIndex(trace: RuleEvalResult["trace"]): number {
  for (let i = trace.length - 1; i >= 0; i--) {
    if (trace[i].fired) return i;
  }
  return -1;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

function TraceBody({
  visibleProps,
  traceByProperty,
  ruleSets,
}: {
  visibleProps: TargetProperty[];
  traceByProperty: Partial<Record<TargetProperty, RuleEvalResult>>;
  ruleSets: ViewRuleSets;
}) {
  return (
    <div className="px-6 py-3 flex flex-col gap-2.5">
      {visibleProps.map(prop => {
        const rules = ruleSets[prop] ?? [];
        const result = traceByProperty[prop];
        if (!result) return null;
        const lastIdx = lastFiredIndex(result.trace);
        return (
          <div key={prop}>
            <div className="text-[10px] font-semibold text-(--color-fg-muted) mb-1">
              {PROP_LABEL[prop]}
            </div>
            {rules.map((rule, i) => {
              const entry = result.trace[i];
              if (!entry) return null;
              const status = classify(entry.predicateResult, entry.fired, i === lastIdx);
              return (
                <div
                  key={rule.id}
                  className="flex items-center gap-2 text-[11px] py-px"
                >
                  <StatusIcon status={status} />
                  <span
                    className={[
                      "flex-1 overflow-hidden text-ellipsis whitespace-nowrap font-mono text-[10px]",
                      // Applied row reads at full strength; overridden /
                      // fired-but-superseded reads at muted strength so the
                      // eye lands on the winning rule first.
                      status === "applied"
                        ? "text-(--color-fg) font-semibold"
                        : "text-(--color-fg-subtle)",
                    ].join(" ")}
                  >
                    {truncatePredicate(rule.predicate)}
                  </span>
                  <ValueChip property={prop} value={rule.value} />
                  {entry.errorMessage && (
                    <span
                      title={entry.errorMessage}
                      className="text-[9px] text-(--color-warning) max-w-20 overflow-hidden text-ellipsis whitespace-nowrap"
                    >
                      {entry.errorMessage}
                    </span>
                  )}
                </div>
              );
            })}
            {/* Summary: final value + override marker */}
            <div className="text-[10px] text-(--color-fg-muted) pl-5 mt-px flex items-center gap-1">
              <span>→ final:</span>
              {result.value === null ? (
                <span className="text-(--color-fg-faint)">(default)</span>
              ) : (
                <>
                  <ValueChip property={prop} value={result.value} />
                  <span>{result.value}</span>
                </>
              )}
              {result.overrideApplied && (
                <span className="text-(--color-override)" title="Manual override applied">
                  ◆ override
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function RuleTracePanel({
  traceByProperty,
  ruleSets,
  propertyOrder,
  alwaysExpanded = false,
}: Props) {
  const [expanded, setExpanded] = useState(false);

  // Only render properties that have at least one rule.
  const visibleProps = propertyOrder.filter(p => (ruleSets[p] ?? []).length > 0);

  // Don't render the section header at all if there's nothing to show.
  if (visibleProps.length === 0) return null;

  if (alwaysExpanded) {
    return (
      <TraceBody
        visibleProps={visibleProps}
        traceByProperty={traceByProperty}
        ruleSets={ruleSets}
      />
    );
  }

  return (
    <div className="border-b border-(--color-divider) pb-2">
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        aria-expanded={expanded}
        aria-label="Toggle rule trace"
        className="w-full px-3 pt-2 pb-1 bg-transparent border-0 cursor-pointer flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-(--color-fg-subtle) text-left"
      >
        <span className="text-[9px]">{expanded ? "▼" : "▶"}</span>
        Rule Trace
      </button>
      {expanded && (
        <TraceBody
          visibleProps={visibleProps}
          traceByProperty={traceByProperty}
          ruleSets={ruleSets}
        />
      )}
    </div>
  );
}
