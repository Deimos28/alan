// ---------------------------------------------------------------------------
// EdgeInspector — inspector panel shown in the middle panel when a single
// edge is selected.
//
// Sections (top → bottom):
//   RULE TRACE      — collapsible; auto-hidden if no rules apply.
//                     Surfaces *why* the edge looks the way it does.
//   ENDPOINTS       — labels of the two connected nodes
//   STYLE OVERRIDE  — per-property colour/width/visibility pickers
// ---------------------------------------------------------------------------

import type { BudaEdge, BudaNode } from "./graph";
import type {
  TargetProperty, StyleToken,
  ColourToken, WidthToken, VisibilityToken,
  ManualOverrides, ViewRuleSets,
} from "./styling";
import type { RuleEvalResult } from "./ruleEval";
import { PALETTE } from "./styling";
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
const WIDTH_TOKENS: WidthToken[]      = ["hairline","thin","medium","thick","heavy"];
const VIS_TOKENS:   VisibilityToken[] = ["visible","hidden"];

// ---------------------------------------------------------------------------
// Local aliases — Section / Row are the shared inspector primitives.
// EdgeInspector's label column is narrower than NodeInspector's (60 vs 110)
// because edge endpoint labels (a, b) are short.
// ---------------------------------------------------------------------------

const Section = InspectorSection;

function Row({ label, value }: { label: string; value: import("react").ReactNode }) {
  return <InspectorRow label={label} value={value} labelWidth={60} />;
}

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
  edge: BudaEdge;
  aNode: BudaNode | undefined;
  bNode: BudaNode | undefined;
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
  edge, aNode, bNode,
  overrides, hasAnyOverride,
  onSetOverride, onClearOverride, onClearAllOverrides,
  trace, ruleSets,
}: Props) {
  const aLabel = aNode?.label ?? edge.a;
  const bLabel = bNode?.label ?? edge.b;

  return (
    <div className="flex-1 overflow-y-auto">
      {/* Header */}
      <div className="px-8 py-6 border-b border-(--color-divider) flex items-center gap-2">
        <span className="flex-1 text-sm font-semibold text-(--color-fg-strong) overflow-hidden text-ellipsis whitespace-nowrap">
          Edge: {aLabel} — {bLabel}
        </span>
        {hasAnyOverride && (
          <span title="Manual overrides active" className="text-sm text-(--color-override)">◆</span>
        )}
      </div>

      {/* RULE TRACE — at the top so the inspector explains *why* the edge
          looks the way it does. RuleTracePanel returns null when no rules
          apply, so this is invisible noise-free in the no-rules case. */}
      {trace && ruleSets && (
        <RuleTracePanel
          traceByProperty={trace}
          ruleSets={ruleSets}
          propertyOrder={["edgeColour", "edgeWidth", "edgeVisibility"]}
        />
      )}

      {/* ENDPOINTS — labels mirror the predicate language (a, b). Edges
          are undirected; the order is incidental, with no semantic. */}
      <Section title="Endpoints">
        <Row label="a" value={aLabel} />
        <Row label="b" value={bLabel} />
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
          current={overrides?.edgeColour as ColourToken | undefined}
          active={!!overrides?.edgeColour}
          onSet={(v) => onSetOverride("edgeColour", v)}
          onReset={() => onClearOverride("edgeColour")}
        />

        <div className="text-[11px] text-(--color-fg-muted) mt-2">Width</div>
        <OverrideTokenGroup
          tokens={WIDTH_TOKENS}
          current={overrides?.edgeWidth as WidthToken | undefined}
          active={!!overrides?.edgeWidth}
          onSet={(v) => onSetOverride("edgeWidth", v)}
          onReset={() => onClearOverride("edgeWidth")}
          padX="px-2.5"
        />

        <div className="text-[11px] text-(--color-fg-muted) mt-2">Visibility</div>
        <OverrideTokenGroup
          tokens={VIS_TOKENS}
          current={overrides?.edgeVisibility as VisibilityToken | undefined}
          active={!!overrides?.edgeVisibility}
          onSet={(v) => onSetOverride("edgeVisibility", v)}
          onReset={() => onClearOverride("edgeVisibility")}
          padX="px-3"
        />
      </Section>
    </div>
  );
}
