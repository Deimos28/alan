// ---------------------------------------------------------------------------
// NodeInspector — inspector panel shown in the middle panel when a single
// node is selected.
//
// Layout:
//   • InspectorHeader   — large label + parent breadcrumb + ◆ override badge
//   • InspectorTabs     — Data | Aggregates | System | Style | Trace
//   • Tab body          — only one section visible at a time
//
// Tabs are filtered down to the ones that have something to say:
//   - Aggregates is hidden when the schema has no numeric columns
//   - Trace is hidden when no rule sets are populated for node properties
// Hiding (rather than disabling) keeps the strip honest — every tab shown
// promises content.
// ---------------------------------------------------------------------------

import { useState } from "react";
import type { BudaNode } from "./graph";
import type { TargetProperty, StyleToken, ColourToken, SizeToken, VisibilityToken, ManualOverrides, ViewRuleSets } from "./styling";
import type { ColumnAggs, NodeSystemVars } from "./aggregate";
import type { Schema } from "./expr/types";
import type { RawRow } from "./projection";
import type { RuleEvalResult } from "./ruleEval";
import { PALETTE } from "./styling";
import { RAW_ROW_ID_COL } from "./projection";
import RuleTracePanel from "./RuleTracePanel";
import { InspectorRow } from "./ui/InspectorSection";
import InspectorHeader from "./ui/InspectorHeader";
import InspectorTabs, { type InspectorTab } from "./ui/InspectorTabs";

// ---------------------------------------------------------------------------
// Tab identifiers
// ---------------------------------------------------------------------------

type TabId = "data" | "aggregates" | "system" | "style" | "trace";

// ---------------------------------------------------------------------------
// Token sets for the override pickers
// ---------------------------------------------------------------------------

const COLOUR_TOKENS: ColourToken[] = [
  "slate","grey","red","orange","amber","yellow",
  "lime","green","teal","cyan","blue","indigo",
  "violet","purple","pink","white",
];
const SIZE_TOKENS:   SizeToken[]       = ["xs","s","m","l","xl"];
const VIS_TOKENS:    VisibilityToken[] = ["visible","hidden"];

// ---------------------------------------------------------------------------
// Override picker sub-components
// ---------------------------------------------------------------------------

function OverrideColourPicker({
  current, active, onSet, onReset,
}: { current: ColourToken | undefined; active: boolean; onSet: (v: ColourToken) => void; onReset: () => void }) {
  return (
    <div>
      <div className="flex flex-wrap gap-1.5 mt-1">
        {COLOUR_TOKENS.map(tok => {
          const selected = current === tok;
          return (
            <button
              key={tok}
              type="button"
              aria-label={`Override colour ${tok}`}
              title={tok}
              onClick={() => onSet(tok)}
              className={[
                "w-5 h-5 rounded-sm cursor-pointer p-0 transition-shadow",
                selected
                  ? "ring-2 ring-(--color-accent) ring-offset-2 ring-offset-white"
                  : "ring-1 ring-black/10 hover:ring-2 hover:ring-(--color-border-strong)",
              ].join(" ")}
              style={{ background: PALETTE[tok] }}
            />
          );
        })}
      </div>
      {active && (
        <button
          type="button"
          onClick={onReset}
          className="mt-2 text-[11px] text-(--color-fg-muted) hover:text-(--color-fg) cursor-pointer transition-colors"
        >
          Reset
        </button>
      )}
    </div>
  );
}

function OverrideTokenGroup<T extends string>({
  tokens, current, active, onSet, onReset, padX,
}: {
  tokens: readonly T[];
  current: T | undefined;
  active: boolean;
  onSet: (v: T) => void;
  onReset: () => void;
  padX: string;
}) {
  return (
    <div>
      <div className="flex flex-wrap gap-1 mt-1">
        {tokens.map(tok => {
          const selected = current === tok;
          return (
            <button
              key={tok}
              type="button"
              onClick={() => onSet(tok)}
              className={[
                padX, "py-1 text-[11px] rounded-(--radius-control) cursor-pointer transition-colors",
                selected
                  ? "border border-(--color-accent) bg-(--color-accent-soft) text-(--color-fg-strong) font-semibold"
                  : "border border-(--color-border) bg-white text-(--color-fg) hover:border-(--color-border-strong) hover:bg-(--color-panel-hover)",
              ].join(" ")}
            >
              {tok}
            </button>
          );
        })}
      </div>
      {active && (
        <button
          type="button"
          onClick={onReset}
          className="mt-2 text-[11px] text-(--color-fg-muted) hover:text-(--color-fg) cursor-pointer transition-colors"
        >
          Reset
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tab body — small wrapper to keep padding/scroll consistent across tabs.
// ---------------------------------------------------------------------------

function TabPanel({ id, children }: { id: TabId; children: React.ReactNode }) {
  // Density (Pass 5): px-6 py-3 (was px-8 py-5) — the tab strip above
  // already provides a strong section anchor, so the tab body doesn't
  // need extra cushioning. Tightens the inspector's vertical footprint
  // by 16 px without compromising legibility.
  return (
    <div
      role="tabpanel"
      id={`inspector-panel-${id}`}
      className="px-6 py-3 flex flex-col gap-2"
    >
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  node: BudaNode;
  augRows: readonly RawRow[];
  nodeAggs: Map<string, ColumnAggs> | undefined;
  sysVars: NodeSystemVars | undefined;
  schema: Schema;
  overrides: ManualOverrides[string];
  hasAnyOverride: boolean;
  /** Ancestor labels root → immediate parent. Empty when the node is a root. */
  parentPath?: string[];
  /** Active projection columns root → leaf. Lets the Data tab populate
   *  hierarchy values for intermediate (parent) nodes, which don't have
   *  rows in augRows: a parent at depth d "owns" the first d projection
   *  columns and inherits their values from its full path. */
  projection?: readonly string[];
  onSetOverride: (property: TargetProperty, value: StyleToken) => void;
  onClearOverride: (property: TargetProperty) => void;
  onClearAllOverrides: () => void;
  /** Per-property rule trace for this node (spec §5.8). Optional for
   * backward compat with tests that don't need trace rendering. */
  trace?: Partial<Record<TargetProperty, RuleEvalResult>>;
  /** Rule sets from the active view, so RuleTracePanel can render each
   * rule's predicate/value alongside its trace status. */
  ruleSets?: ViewRuleSets;
}

// ---------------------------------------------------------------------------
// NodeInspector
// ---------------------------------------------------------------------------

const NODE_TRACE_PROPS: TargetProperty[] = ["nodeColour", "nodeSize", "nodeVisibility"];

export default function NodeInspector({
  node, augRows, nodeAggs, sysVars, schema,
  overrides, hasAnyOverride, parentPath = [], projection = [],
  onSetOverride, onClearOverride, onClearAllOverrides,
  trace, ruleSets,
}: Props) {
  // For row-derived nodes use sourceRowId; for annotation nodes (no CSV
  // backing) graphToRawData keys the leaf row under node.id, so we fall back
  // to that. Without the fallback, the inspector shows "—" while the data
  // tab shows the real row values.
  const rowId = node.sourceRowId ?? node.id;
  const row = augRows.find(r => r[RAW_ROW_ID_COL] === rowId);

  // For intermediate (parent) nodes there is no row in augRows — graphToRawData
  // emits one row per leaf only. The Data tab still has *some* sensible values
  // to show: the hierarchy levels the parent occupies. A parent at depth d
  // owns projection[0..d-1] (its full path root → self); deeper projection
  // columns plus any non-hierarchy columns (CSV data, derived) genuinely have
  // no value at the parent level and stay "—".
  const fullPath = [...parentPath, node.label];
  function dataValue(col: string): string {
    if (row) return String(row[col] ?? "—");
    const idx = projection.indexOf(col);
    if (idx >= 0 && idx < fullPath.length) {
      return fullPath[idx];
    }
    return "—";
  }

  const numericCols = Object.entries(schema)
    .filter(([, t]) => t === "number")
    .map(([col]) => col);

  const allCols = Object.keys(schema);

  const traceHasContent = !!ruleSets && NODE_TRACE_PROPS.some(p => (ruleSets[p] ?? []).length > 0);

  const tabs: InspectorTab<TabId>[] = [
    { id: "data",       label: "Data" },
    { id: "aggregates", label: "Aggregates", hidden: numericCols.length === 0 },
    { id: "system",     label: "System" },
    { id: "style",      label: "Style" },
    { id: "trace",      label: "Trace", hidden: !traceHasContent },
  ];

  const [active, setActive] = useState<TabId>("data");
  // Active tab can become hidden (e.g. user was on Trace, then deleted the
  // last rule) — fall back to Data so the body is never blank.
  const visibleIds = new Set(tabs.filter(t => !t.hidden).map(t => t.id));
  const effectiveActive: TabId = visibleIds.has(active) ? active : "data";

  return (
    <div className="flex-1 overflow-y-auto custom-scrollbar">
      <InspectorHeader
        title={node.label}
        subtitle={parentPath.length > 0 ? parentPath.join(" › ") : undefined}
        overrideMarker={hasAnyOverride}
      />
      <InspectorTabs tabs={tabs} active={effectiveActive} onSelect={setActive} />

      {effectiveActive === "data" && (
        <TabPanel id="data">
          {allCols.length === 0 && (
            <span className="text-[11px] text-(--color-fg-subtle)">No columns.</span>
          )}
          {allCols.map(col => (
            <InspectorRow key={col} label={col} value={dataValue(col)} />
          ))}
        </TabPanel>
      )}

      {effectiveActive === "aggregates" && (
        <TabPanel id="aggregates">
          {numericCols.map(col => {
            const agg = nodeAggs?.get(col);
            if (!agg) return null;
            return (
              <div key={col} className="mb-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-(--color-fg-muted) mb-1">{col}</div>
                <div className="flex flex-col gap-1 pl-1">
                  {([
                    ["SUM", agg.sum],
                    ["COUNT", agg.count],
                    ["AVG", agg.avg],
                    ["MIN", agg.min],
                    ["MAX", agg.max],
                    ["MEDIAN", agg.median],
                  ] as [string, number | null][]).map(([fn, v]) => (
                    <InspectorRow key={fn} label={fn} labelWidth={80} value={v === null ? "—" : Number.isInteger(v) ? v : v.toFixed(2)} />
                  ))}
                </div>
              </div>
            );
          })}
        </TabPanel>
      )}

      {effectiveActive === "system" && (
        // Display labels drop the @ prefix; internal keys on sysVars remain
        // @-prefixed because predicate expressions reference them by that
        // name. The @ was an implementation detail leaking into the
        // user-facing label.
        <TabPanel id="system">
          <InspectorRow label="is_leaf"          value={sysVars ? String(sysVars["@is_leaf"]) : "—"} />
          <InspectorRow label="depth"            value={sysVars ? String(sysVars["@depth"]) : "—"} />
          <InspectorRow label="child_count"      value={sysVars ? String(sysVars["@child_count"]) : "—"} />
          <InspectorRow label="descendant_count" value={sysVars ? String(sysVars["@descendant_count"]) : "—"} />
        </TabPanel>
      )}

      {effectiveActive === "style" && (
        <TabPanel id="style">
          {hasAnyOverride && (
            <button
              type="button"
              onClick={onClearAllOverrides}
              aria-label="Reset all overrides"
              className="self-start text-[11px] text-(--color-fg-muted) hover:text-(--color-fg) cursor-pointer transition-colors"
            >
              Reset all
            </button>
          )}

          <div className="text-[11px] text-(--color-fg-muted) mt-1">Colour</div>
          <OverrideColourPicker
            current={overrides?.nodeColour as ColourToken | undefined}
            active={!!overrides?.nodeColour}
            onSet={(v) => onSetOverride("nodeColour", v)}
            onReset={() => onClearOverride("nodeColour")}
          />

          <div className="text-[11px] text-(--color-fg-muted) mt-2">Size</div>
          <OverrideTokenGroup
            tokens={SIZE_TOKENS}
            current={overrides?.nodeSize as SizeToken | undefined}
            active={!!overrides?.nodeSize}
            onSet={(v) => onSetOverride("nodeSize", v)}
            onReset={() => onClearOverride("nodeSize")}
            padX="px-2.5"
          />

          <div className="text-[11px] text-(--color-fg-muted) mt-2">Visibility</div>
          <OverrideTokenGroup
            tokens={VIS_TOKENS}
            current={overrides?.nodeVisibility as VisibilityToken | undefined}
            active={!!overrides?.nodeVisibility}
            onSet={(v) => onSetOverride("nodeVisibility", v)}
            onReset={() => onClearOverride("nodeVisibility")}
            padX="px-3"
          />
        </TabPanel>
      )}

      {effectiveActive === "trace" && trace && ruleSets && (
        <div role="tabpanel" id="inspector-panel-trace">
          <RuleTracePanel
            traceByProperty={trace}
            ruleSets={ruleSets}
            propertyOrder={NODE_TRACE_PROPS}
            alwaysExpanded
          />
        </div>
      )}
    </div>
  );
}
