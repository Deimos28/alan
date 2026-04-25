// ---------------------------------------------------------------------------
// NodeInspector — inspector panel shown in the middle panel when a node is
// selected.
//
// Sections (top → bottom):
//   RULE TRACE     — collapsible; auto-hidden if no rules apply.
//                    Surfaces *why* the node looks the way it does.
//   DATA           — own source/derived column values
//   AGGREGATES     — SUM/COUNT/AVG/MIN/MAX/MEDIAN per numeric column
//   HIERARCHY      — is_leaf, depth, child_count, descendant_count.
//                    Internal keys remain @-prefixed (sysVars["@is_leaf"]
//                    etc.) and predicate expressions still reference @-form;
//                    only the display labels lose the @.
//   STYLE OVERRIDE — per-property colour/size/visibility pickers
// ---------------------------------------------------------------------------

import type { BudaNode } from "./graph";
import type { TargetProperty, StyleToken, ColourToken, SizeToken, VisibilityToken, ManualOverrides, ViewRuleSets } from "./styling";
import type { ColumnAggs, NodeSystemVars } from "./aggregate";
import type { Schema } from "./expr/types";
import type { RawRow } from "./projection";
import type { RuleEvalResult } from "./ruleEval";
import { PALETTE } from "./styling";
import { RAW_ROW_ID_COL } from "./projection";
import RuleTracePanel from "./RuleTracePanel";
import { InspectorSection, InspectorRow } from "./ui/InspectorSection";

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
// Local aliases — Section / Row are the shared inspector primitives.
// Kept short here so the rendering code below stays terse.
// ---------------------------------------------------------------------------

const Section = InspectorSection;
const Row = InspectorRow;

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

export default function NodeInspector({
  node, augRows, nodeAggs, sysVars, schema,
  overrides, hasAnyOverride,
  onSetOverride, onClearOverride, onClearAllOverrides,
  trace, ruleSets,
}: Props) {
  // For row-derived nodes use sourceRowId; for annotation nodes (no CSV
  // backing) graphToRawData keys the leaf row under node.id, so we fall back
  // to that. Without the fallback, the inspector shows "—" while the data
  // tab shows the real row values.
  const rowId = node.sourceRowId ?? node.id;
  const row = augRows.find(r => r[RAW_ROW_ID_COL] === rowId);

  const numericCols = Object.entries(schema)
    .filter(([, t]) => t === "number")
    .map(([col]) => col);

  const allCols = Object.keys(schema);

  return (
    <div className="flex-1 overflow-y-auto">
      {/* Header */}
      <div className="px-8 py-6 border-b border-(--color-divider) flex items-center gap-2">
        <span className="flex-1 text-sm font-semibold text-(--color-fg-strong) overflow-hidden text-ellipsis whitespace-nowrap">
          {node.label}
        </span>
        {hasAnyOverride && (
          <span title="Manual overrides active" className="text-sm text-(--color-override)">◆</span>
        )}
      </div>

      {/* RULE TRACE — at the top so the inspector explains *why* the node
          looks the way it does before showing what data it carries.
          RuleTracePanel returns null when no rules apply, so this is
          invisible noise-free in the no-rules case. */}
      {trace && ruleSets && (
        <RuleTracePanel
          traceByProperty={trace}
          ruleSets={ruleSets}
          propertyOrder={["nodeColour", "nodeSize", "nodeVisibility"]}
        />
      )}

      {/* DATA */}
      {allCols.length > 0 && (
        <Section title="Data">
          {allCols.map(col => (
            <Row key={col} label={col} value={row ? String(row[col] ?? "—") : "—"} />
          ))}
        </Section>
      )}

      {/* AGGREGATES */}
      {numericCols.length > 0 && (
        <Section title="Aggregates">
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
                    <Row key={fn} label={fn} labelWidth={80} value={v === null ? "—" : Number.isInteger(v) ? v : v.toFixed(2)} />
                  ))}
                </div>
              </div>
            );
          })}
        </Section>
      )}

      {/* HIERARCHY — display labels drop the @ prefix; internal keys on
          sysVars stay @-prefixed because predicate expressions reference
          them by that name. The @ was an implementation detail leaking
          into the user-facing label. */}
      <Section title="Hierarchy">
        <Row label="is_leaf"          value={sysVars ? String(sysVars["@is_leaf"]) : "—"} />
        <Row label="depth"            value={sysVars ? String(sysVars["@depth"]) : "—"} />
        <Row label="child_count"      value={sysVars ? String(sysVars["@child_count"]) : "—"} />
        <Row label="descendant_count" value={sysVars ? String(sysVars["@descendant_count"]) : "—"} />
      </Section>

      {/* STYLE OVERRIDE */}
      <Section title={`Style Override${hasAnyOverride ? " ◆" : ""}`}>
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
      </Section>
    </div>
  );
}
