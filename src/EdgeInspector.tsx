// ---------------------------------------------------------------------------
// EdgeInspector — inspector panel shown in the middle panel when a single
// edge is selected.
//
// Sections:
//   ENDPOINTS       — labels of the two connected nodes
//   STYLE OVERRIDE  — per-property colour/width/visibility pickers
//
// Rule trace (spec §5.8) lives in commit 11 and will be embedded below here.
// ---------------------------------------------------------------------------

import type { ReactNode } from "react";
import type { BudaEdge, BudaNode } from "./graph";
import type {
  TargetProperty, StyleToken,
  ColourToken, WidthToken, VisibilityToken,
  ManualOverrides, ViewRuleSets,
} from "./styling";
import type { RuleEvalResult } from "./ruleEval";
import { PALETTE } from "./styling";
import RuleTracePanel from "./RuleTracePanel";

// ---------------------------------------------------------------------------
// Token sets for the override pickers
// ---------------------------------------------------------------------------

const COLOUR_TOKENS: ColourToken[] = [
  "slate","grey","red","orange","amber","yellow",
  "lime","green","teal","cyan","blue","indigo",
  "violet","purple","pink","white",
];
const WIDTH_TOKENS: WidthToken[]      = ["hairline","thin","medium","thick","heavy"];
const VIS_TOKENS:   VisibilityToken[] = ["visible","hidden"];

// ---------------------------------------------------------------------------
// Section helpers (mirrors NodeInspector)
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
      <span style={{ color: "#9ca3af", flexShrink: 0, width: 60, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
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

function OverrideWidthPicker({
  current, active, onSet, onReset,
}: { current: WidthToken | undefined; active: boolean; onSet: (v: WidthToken) => void; onReset: () => void }) {
  return (
    <div>
      <div style={{ display: "flex", gap: 3, marginTop: 2 }}>
        {WIDTH_TOKENS.map(tok => (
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
  edge: BudaEdge;
  sourceNode: BudaNode | undefined;
  targetNode: BudaNode | undefined;
  overrides: ManualOverrides[string];
  hasAnyOverride: boolean;
  onSetOverride: (property: TargetProperty, value: StyleToken) => void;
  onClearOverride: (property: TargetProperty) => void;
  onClearAllOverrides: () => void;
  /** Per-property rule trace for this edge (spec §5.8). */
  trace?: Partial<Record<TargetProperty, RuleEvalResult>>;
  /** Rule sets from the active view, for rendering each rule's predicate
   * and value next to its trace status. */
  ruleSets?: ViewRuleSets;
}

// ---------------------------------------------------------------------------
// EdgeInspector
// ---------------------------------------------------------------------------

export default function EdgeInspector({
  edge, sourceNode, targetNode,
  overrides, hasAnyOverride,
  onSetOverride, onClearOverride, onClearAllOverrides,
  trace, ruleSets,
}: Props) {
  const aLabel = sourceNode?.label ?? edge.source;
  const bLabel = targetNode?.label ?? edge.target;

  return (
    <div style={{ overflowY: "auto", flex: 1 }}>
      {/* Header */}
      <div style={{ padding: "8px 12px 6px", borderBottom: "1px solid #f3f4f6", display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "#374151", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          Edge: {aLabel} → {bLabel}
        </span>
        {hasAnyOverride && (
          <span title="Manual overrides active" style={{ fontSize: 12, color: "#7c3aed" }}>◆</span>
        )}
      </div>

      {/* ENDPOINTS */}
      <Section title="Endpoints">
        <Row label="source" value={aLabel} />
        <Row label="target" value={bLabel} />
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
          current={overrides?.edgeColour as ColourToken | undefined}
          active={!!overrides?.edgeColour}
          onSet={(v) => onSetOverride("edgeColour", v)}
          onReset={() => onClearOverride("edgeColour")}
        />

        <div style={{ fontSize: 11, color: "#6b7280", marginTop: 8, marginBottom: 2 }}>Width</div>
        <OverrideWidthPicker
          current={overrides?.edgeWidth as WidthToken | undefined}
          active={!!overrides?.edgeWidth}
          onSet={(v) => onSetOverride("edgeWidth", v)}
          onReset={() => onClearOverride("edgeWidth")}
        />

        <div style={{ fontSize: 11, color: "#6b7280", marginTop: 8, marginBottom: 2 }}>Visibility</div>
        <OverrideVisPicker
          current={overrides?.edgeVisibility as VisibilityToken | undefined}
          active={!!overrides?.edgeVisibility}
          onSet={(v) => onSetOverride("edgeVisibility", v)}
          onReset={() => onClearOverride("edgeVisibility")}
        />
      </Section>

      {trace && ruleSets && (
        <RuleTracePanel
          traceByProperty={trace}
          ruleSets={ruleSets}
          propertyOrder={["edgeColour", "edgeWidth", "edgeVisibility"]}
        />
      )}
    </div>
  );
}
