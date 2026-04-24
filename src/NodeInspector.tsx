// ---------------------------------------------------------------------------
// NodeInspector — inspector panel shown in the middle panel when a node is
// selected.
//
// Sections:
//   DATA       — own source/derived column values
//   AGGREGATES — SUM/COUNT/AVG/MIN/MAX/MEDIAN per numeric column
//   SYSTEM     — @is_leaf, @depth, @child_count, @descendant_count
//   STYLE OVERRIDE — per-property colour/size/visibility pickers
// ---------------------------------------------------------------------------

import type { ReactNode } from "react";
import type { BudaNode } from "./graph";
import type { TargetProperty, StyleToken, ColourToken, SizeToken, VisibilityToken, ManualOverrides, ViewRuleSets } from "./styling";
import type { ColumnAggs, NodeSystemVars } from "./aggregate";
import type { Schema } from "./expr/types";
import type { RawRow } from "./projection";
import type { RuleEvalResult } from "./ruleEval";
import { PALETTE } from "./styling";
import { RAW_ROW_ID_COL } from "./projection";
import RuleTracePanel from "./RuleTracePanel";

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
// Section helpers
// ---------------------------------------------------------------------------

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ borderBottom: "1px solid #f3f4f6", paddingBottom: 8 }}>
      <div style={{ padding: "8px 12px 4px", fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.07em", color: "#9ca3af" }}>
        {title}
      </div>
      <div style={{ padding: "0 12px" }}>
        {children}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: 6, fontSize: 11, padding: "2px 0", minHeight: 20 }}>
      <span style={{ color: "#9ca3af", flexShrink: 0, width: 110, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {label}
      </span>
      <span style={{ color: "#374151", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {value ?? <span style={{ color: "#d1d5db" }}>—</span>}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Override picker sub-components
// ---------------------------------------------------------------------------

function OverrideColourPicker({
  current, active, onSet, onReset,
}: { current: ColourToken | undefined; active: boolean; onSet: (v: ColourToken) => void; onReset: () => void }) {
  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 3, marginTop: 2 }}>
        {COLOUR_TOKENS.map(tok => (
          <button
            key={tok}
            type="button"
            aria-label={`Override colour ${tok}`}
            title={tok}
            onClick={() => onSet(tok)}
            style={{
              width: 16, height: 16, borderRadius: 2, padding: 0,
              background: PALETTE[tok],
              border: current === tok ? "2px solid #3b82f6" : "1px solid rgba(0,0,0,0.1)",
              cursor: "pointer",
            }}
          />
        ))}
      </div>
      {active && (
        <button
          type="button"
          onClick={onReset}
          style={{ fontSize: 10, marginTop: 3, color: "#6b7280", border: "none", background: "none", cursor: "pointer", padding: 0 }}
        >
          Reset
        </button>
      )}
    </div>
  );
}

function OverrideSizePicker({
  current, active, onSet, onReset,
}: { current: SizeToken | undefined; active: boolean; onSet: (v: SizeToken) => void; onReset: () => void }) {
  return (
    <div>
      <div style={{ display: "flex", gap: 3, marginTop: 2 }}>
        {SIZE_TOKENS.map(tok => (
          <button
            key={tok}
            type="button"
            onClick={() => onSet(tok)}
            style={{
              padding: "2px 6px", fontSize: 10,
              border: current === tok ? "2px solid #3b82f6" : "1px solid #d1d5db",
              borderRadius: 3, cursor: "pointer",
              background: current === tok ? "#eff6ff" : "#fff",
            }}
          >
            {tok}
          </button>
        ))}
      </div>
      {active && (
        <button type="button" onClick={onReset} style={{ fontSize: 10, marginTop: 3, color: "#6b7280", border: "none", background: "none", cursor: "pointer", padding: 0 }}>
          Reset
        </button>
      )}
    </div>
  );
}

function OverrideVisPicker({
  current, active, onSet, onReset,
}: { current: VisibilityToken | undefined; active: boolean; onSet: (v: VisibilityToken) => void; onReset: () => void }) {
  return (
    <div>
      <div style={{ display: "flex", gap: 3, marginTop: 2 }}>
        {VIS_TOKENS.map(tok => (
          <button
            key={tok}
            type="button"
            onClick={() => onSet(tok)}
            style={{
              padding: "2px 8px", fontSize: 10,
              border: current === tok ? "2px solid #3b82f6" : "1px solid #d1d5db",
              borderRadius: 3, cursor: "pointer",
              background: current === tok ? "#eff6ff" : "#fff",
            }}
          >
            {tok}
          </button>
        ))}
      </div>
      {active && (
        <button type="button" onClick={onReset} style={{ fontSize: 10, marginTop: 3, color: "#6b7280", border: "none", background: "none", cursor: "pointer", padding: 0 }}>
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
  const row = node.sourceRowId
    ? augRows.find(r => r[RAW_ROW_ID_COL] === node.sourceRowId)
    : undefined;

  const numericCols = Object.entries(schema)
    .filter(([, t]) => t === "number")
    .map(([col]) => col);

  const allCols = Object.keys(schema);

  return (
    <div style={{ overflowY: "auto", flex: 1 }}>
      {/* Header */}
      <div style={{ padding: "8px 12px 6px", borderBottom: "1px solid #f3f4f6", display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "#374151", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {node.label}
        </span>
        {hasAnyOverride && (
          <span title="Manual overrides active" style={{ fontSize: 12, color: "#7c3aed" }}>◆</span>
        )}
      </div>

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
              <div key={col} style={{ marginBottom: 4 }}>
                <div style={{ fontSize: 10, fontWeight: 600, color: "#6b7280", marginBottom: 1 }}>{col}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0 12px", paddingLeft: 4 }}>
                  {([
                    ["SUM", agg.sum],
                    ["COUNT", agg.count],
                    ["AVG", agg.avg],
                    ["MIN", agg.min],
                    ["MAX", agg.max],
                    ["MEDIAN", agg.median],
                  ] as [string, number | null][]).map(([fn, v]) => (
                    <Row key={fn} label={fn} value={v === null ? "—" : Number.isInteger(v) ? v : v.toFixed(2)} />
                  ))}
                </div>
              </div>
            );
          })}
        </Section>
      )}

      {/* SYSTEM */}
      <Section title="System">
        <Row label="@is_leaf"          value={sysVars ? String(sysVars["@is_leaf"]) : "—"} />
        <Row label="@depth"            value={sysVars ? String(sysVars["@depth"]) : "—"} />
        <Row label="@child_count"      value={sysVars ? String(sysVars["@child_count"]) : "—"} />
        <Row label="@descendant_count" value={sysVars ? String(sysVars["@descendant_count"]) : "—"} />
      </Section>

      {/* STYLE OVERRIDE */}
      <Section title={`Style Override${hasAnyOverride ? " ◆" : ""}`}>
        {hasAnyOverride && (
          <button
            type="button"
            onClick={onClearAllOverrides}
            aria-label="Reset all overrides"
            style={{ fontSize: 10, color: "#6b7280", border: "none", background: "none", cursor: "pointer", padding: 0, marginBottom: 4 }}
          >
            Reset all
          </button>
        )}

        <div style={{ fontSize: 11, color: "#6b7280", marginBottom: 2 }}>Colour</div>
        <OverrideColourPicker
          current={overrides?.nodeColour as ColourToken | undefined}
          active={!!overrides?.nodeColour}
          onSet={(v) => onSetOverride("nodeColour", v)}
          onReset={() => onClearOverride("nodeColour")}
        />

        <div style={{ fontSize: 11, color: "#6b7280", marginTop: 8, marginBottom: 2 }}>Size</div>
        <OverrideSizePicker
          current={overrides?.nodeSize as SizeToken | undefined}
          active={!!overrides?.nodeSize}
          onSet={(v) => onSetOverride("nodeSize", v)}
          onReset={() => onClearOverride("nodeSize")}
        />

        <div style={{ fontSize: 11, color: "#6b7280", marginTop: 8, marginBottom: 2 }}>Visibility</div>
        <OverrideVisPicker
          current={overrides?.nodeVisibility as VisibilityToken | undefined}
          active={!!overrides?.nodeVisibility}
          onSet={(v) => onSetOverride("nodeVisibility", v)}
          onReset={() => onClearOverride("nodeVisibility")}
        />
      </Section>

      {trace && ruleSets && (
        <RuleTracePanel
          traceByProperty={trace}
          ruleSets={ruleSets}
          propertyOrder={["nodeColour", "nodeSize", "nodeVisibility"]}
        />
      )}
    </div>
  );
}
