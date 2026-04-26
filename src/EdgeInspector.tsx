// ---------------------------------------------------------------------------
// EdgeInspector — inspector panel shown in the middle panel when a single
// edge is selected.
//
// Layout mirrors NodeInspector: prominent header (endpoint pair), tab strip,
// one tab body at a time. Edges have fewer dimensions of metadata so the
// tab set is smaller — Endpoints | Style | Trace.
// ---------------------------------------------------------------------------

import { useState } from "react";
import type { BudaEdge, BudaNode } from "./graph";
import type {
  TargetProperty, StyleToken,
  ColourToken, WidthToken, VisibilityToken,
  ManualOverrides, ViewRuleSets,
} from "./styling";
import type { RuleEvalResult } from "./ruleEval";
import { PALETTE } from "./styling";
import RuleTracePanel from "./RuleTracePanel";
import { InspectorRow } from "./ui/InspectorSection";
import InspectorHeader from "./ui/InspectorHeader";
import InspectorTabs, { type InspectorTab } from "./ui/InspectorTabs";

// ---------------------------------------------------------------------------
// Tab identifiers
// ---------------------------------------------------------------------------

type TabId = "endpoints" | "style" | "trace";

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
// Tab body wrapper
// ---------------------------------------------------------------------------

function TabPanel({ id, children }: { id: TabId; children: React.ReactNode }) {
  // Density (Pass 5): px-6 py-3 — see NodeInspector for rationale.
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

const EDGE_TRACE_PROPS: TargetProperty[] = ["edgeColour", "edgeWidth", "edgeVisibility"];

export default function EdgeInspector({
  edge, aNode, bNode,
  overrides, hasAnyOverride,
  onSetOverride, onClearOverride, onClearAllOverrides,
  trace, ruleSets,
}: Props) {
  const aLabel = aNode?.label ?? edge.a;
  const bLabel = bNode?.label ?? edge.b;

  const traceHasContent = !!ruleSets && EDGE_TRACE_PROPS.some(p => (ruleSets[p] ?? []).length > 0);

  const tabs: InspectorTab<TabId>[] = [
    { id: "endpoints", label: "Endpoints" },
    { id: "style",     label: "Style" },
    { id: "trace",     label: "Trace", hidden: !traceHasContent },
  ];

  const [active, setActive] = useState<TabId>("endpoints");
  const visibleIds = new Set(tabs.filter(t => !t.hidden).map(t => t.id));
  const effectiveActive: TabId = visibleIds.has(active) ? active : "endpoints";

  return (
    <div className="flex-1 overflow-y-auto custom-scrollbar">
      <InspectorHeader
        title={`Edge: ${aLabel} — ${bLabel}`}
        subtitle="Connection"
        overrideMarker={hasAnyOverride}
      />
      <InspectorTabs tabs={tabs} active={effectiveActive} onSelect={setActive} />

      {effectiveActive === "endpoints" && (
        // Edges are undirected; a/b labels mirror the predicate language
        // and are intentionally not directional.
        <TabPanel id="endpoints">
          <InspectorRow label="a" labelWidth={60} value={aLabel} />
          <InspectorRow label="b" labelWidth={60} value={bLabel} />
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
        </TabPanel>
      )}

      {effectiveActive === "trace" && trace && ruleSets && (
        <div role="tabpanel" id="inspector-panel-trace">
          <RuleTracePanel
            traceByProperty={trace}
            ruleSets={ruleSets}
            propertyOrder={EDGE_TRACE_PROPS}
            alwaysExpanded
          />
        </div>
      )}
    </div>
  );
}
