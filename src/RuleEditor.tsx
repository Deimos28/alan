// ---------------------------------------------------------------------------
// RuleEditor — inspector pane for creating or editing a single StyleRule.
//
// Shows:
//   • Target property picker (nodeColour / nodeSize / nodeVisibility)
//   • Predicate expression input with live boolean type-check on blur
//   • Value picker appropriate to the property
//   • Cancel and Apply buttons
// ---------------------------------------------------------------------------

import { useState, useCallback, useMemo } from "react";
import type { TargetProperty, StyleToken, ColourToken, SizeToken, VisibilityToken, WidthToken } from "./styling";
import type { StyleRule } from "./styling";
import { PALETTE } from "./styling";
import type { Schema } from "./expr/types";
import { parse, ParseError } from "./expr/parser";
import { typecheck } from "./expr/typecheck";
import { SYSTEM_VARS_SCHEMA, buildEdgeSchema } from "./aggregate";
import ExprEditor from "./ExprEditor";
import type { EditorContext } from "./expr/autocompleteSources";
import Button from "./ui/Button";

// ---------------------------------------------------------------------------
// Token sets
// ---------------------------------------------------------------------------

const COLOUR_TOKENS: ColourToken[] = [
  "slate","grey","red","orange","amber","yellow",
  "lime","green","teal","cyan","blue","indigo",
  "violet","purple","pink","white",
];
const SIZE_TOKENS:   SizeToken[]       = ["xs","s","m","l","xl"];
const WIDTH_TOKENS:  WidthToken[]      = ["hairline","thin","medium","thick","heavy"];
const VIS_TOKENS:    VisibilityToken[] = ["visible","hidden"];

const NODE_PROPS: { value: TargetProperty; label: string }[] = [
  { value: "nodeColour",     label: "Node Colour"     },
  { value: "nodeSize",       label: "Node Size"       },
  { value: "nodeVisibility", label: "Node Visibility" },
  { value: "edgeColour",     label: "Edge Colour"     },
  { value: "edgeWidth",      label: "Edge Width"      },
  { value: "edgeVisibility", label: "Edge Visibility" },
];

/** True for the three edge-scoped target properties. */
function isEdgeProperty(p: TargetProperty): boolean {
  return p === "edgeColour" || p === "edgeWidth" || p === "edgeVisibility";
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  /** null = new rule being created */
  rule: StyleRule | null;
  property: TargetProperty;
  schema: Schema;
  onApply: (rule: StyleRule) => void;
  onCancel: () => void;
  /**
   * If provided, renders a "< Back to Rules" button at the top of the editor
   * body. Used by the master-detail drill-down in the left panel.
   */
  onBack?: () => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function defaultValueForProperty(prop: TargetProperty): StyleToken {
  if (prop === "nodeColour" || prop === "edgeColour") return "slate";
  if (prop === "nodeSize")    return "m";
  if (prop === "edgeWidth")   return "medium";
  return "visible";
}

// ---------------------------------------------------------------------------
// ValuePicker sub-components
//
// Selected token: 2 px accent ring outside the swatch (or a tinted
// background for text tokens) — visible without colliding with hover.
// ---------------------------------------------------------------------------

function ColourPicker({ value, onChange }: { value: ColourToken; onChange: (v: ColourToken) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5 mt-1.5">
      {COLOUR_TOKENS.map(tok => {
        const selected = value === tok;
        return (
          <button
            key={tok}
            type="button"
            aria-label={tok}
            title={tok}
            onClick={() => onChange(tok)}
            className={[
              "w-5 h-5 rounded-sm cursor-pointer p-0 transition-shadow",
              selected
                ? "ring-2 ring-(--color-accent) ring-offset-2 ring-offset-white"
                : "ring-1 ring-black/15 hover:ring-2 hover:ring-(--color-border-strong)",
            ].join(" ")}
            style={{ background: PALETTE[tok] }}
          />
        );
      })}
    </div>
  );
}

function TokenButtonGroup<T extends string>({
  tokens, value, onChange, padX = "px-2.5",
}: {
  tokens: readonly T[];
  value: T;
  onChange: (v: T) => void;
  padX?: string;
}) {
  return (
    <div className="flex flex-wrap gap-1 mt-1.5">
      {tokens.map(tok => {
        const selected = value === tok;
        return (
          <button
            key={tok}
            type="button"
            onClick={() => onChange(tok)}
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
  );
}

// ---------------------------------------------------------------------------
// RuleEditor
// ---------------------------------------------------------------------------

export default function RuleEditor({ rule, property: initialProp, schema, onApply, onCancel, onBack }: Props) {
  const [property, setProperty] = useState<TargetProperty>(initialProp);
  const [predicate, setPredicate] = useState(rule?.predicate ?? "");
  const [value, setValue] = useState<StyleToken>(
    rule?.value ?? defaultValueForProperty(initialProp),
  );
  const [predicateError, setPredicateError] = useState<string | null>(null);

  // Schema visible to ExprEditor's autocomplete and to validatePredicate.
  // Mirrors the merge logic in validatePredicate so the popup, the type
  // checker, and the apply-time validator all see the same set of names.
  const editorSchema = useMemo<Schema>(() => {
    const baseSchema: Schema = { ...schema, ...SYSTEM_VARS_SCHEMA };
    return isEdgeProperty(property) ? buildEdgeSchema(baseSchema) : baseSchema;
  }, [schema, property]);

  const editorContext = useMemo<EditorContext>(
    () => isEdgeProperty(property)
      ? { kind: "rule-predicate-edge" }
      : { kind: "rule-predicate-node" },
    [property],
  );

  const handlePropertyChange = (newProp: TargetProperty) => {
    setProperty(newProp);
    setValue(defaultValueForProperty(newProp));
  };

  const validatePredicate = useCallback((text: string): string | null => {
    if (!text.trim()) return null; // empty = always-false, not an error
    try {
      const expr = parse(text);
      const result = typecheck(expr, editorSchema);
      if (result.errors.length > 0) return result.errors[0].message;
      if (result.type !== "boolean") return `Expected boolean, got ${result.type}`;
      return null;
    } catch (e) {
      return e instanceof ParseError ? e.message : String(e);
    }
  }, [editorSchema]);

  const handlePredicateBlur = useCallback(() => {
    setPredicateError(validatePredicate(predicate));
  }, [predicate, validatePredicate]);

  const handleApply = () => {
    const err = validatePredicate(predicate);
    if (err) { setPredicateError(err); return; }
    onApply({
      id: rule?.id ?? crypto.randomUUID(),
      predicate,
      property,
      value,
    });
  };

  const renderValuePicker = () => {
    if (property === "nodeColour" || property === "edgeColour") {
      return <ColourPicker value={value as ColourToken} onChange={v => setValue(v)} />;
    }
    if (property === "nodeSize") {
      return <TokenButtonGroup tokens={SIZE_TOKENS} value={value as SizeToken} onChange={v => setValue(v)} />;
    }
    if (property === "edgeWidth") {
      return <TokenButtonGroup tokens={WIDTH_TOKENS} value={value as WidthToken} onChange={v => setValue(v)} />;
    }
    return <TokenButtonGroup tokens={VIS_TOKENS} value={value as VisibilityToken} onChange={v => setValue(v)} padX="px-3" />;
  };

  return (
    // Density (Pass 5): px-6 py-4 gap-3 (was px-8 py-6 gap-4). The rule
    // editor is a focused form — tightening its rhythm matches the
    // rest of the left-panel chrome and reduces vertical scroll on
    // shorter viewports.
    <div className="px-6 py-4 flex flex-col gap-3">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to Rules"
          className="self-start text-[11px] text-(--color-fg-muted) hover:text-(--color-fg) cursor-pointer pb-0.5 transition-colors"
        >
          ← Back to Rules
        </button>
      )}
      <div className="text-xs font-semibold text-(--color-fg-strong)">
        {rule ? "Edit Rule" : "New Rule"}
      </div>

      {/* Property picker */}
      <div>
        <label className="block text-[11px] text-(--color-fg-muted) mb-1">
          Target property
        </label>
        <select
          value={property}
          onChange={(e) => handlePropertyChange(e.target.value as TargetProperty)}
          className="w-full text-xs px-2 py-1.5 border border-(--color-border) rounded-(--radius-control) bg-white text-(--color-fg) cursor-pointer hover:border-(--color-border-strong) focus:outline-none focus:ring-2 focus:ring-(--color-accent)/30 focus:border-(--color-accent) transition-colors"
        >
          {NODE_PROPS.map(p => (
            <option key={p.value} value={p.value}>{p.label}</option>
          ))}
        </select>
      </div>

      {/* Predicate */}
      <div>
        <label className="block text-[11px] text-(--color-fg-muted) mb-1">
          Predicate (boolean expression)
        </label>
        <ExprEditor
          value={predicate}
          onChange={(text) => { setPredicate(text); setPredicateError(null); }}
          onBlur={handlePredicateBlur}
          schema={editorSchema}
          context={editorContext}
          label="Predicate"
          placeholder={isEdgeProperty(property)
            ? "e.g. a.owner = b.owner"
            : "e.g. owner = 'platform'"}
          showInlineErrors={false}
        />
        {predicateError && (
          <div className="text-[11px] text-(--color-danger) mt-1">{predicateError}</div>
        )}
        {!predicateError && !predicate.trim() && (
          <div className="text-[11px] text-(--color-fg-subtle) mt-1">Empty = never fires</div>
        )}
        {!predicateError && isEdgeProperty(property) && (
          <div className="text-[11px] text-(--color-fg-subtle) mt-1">
            Edge predicates refer to endpoints as <code className="font-mono">a.</code> and <code className="font-mono">b.</code>.
            Evaluated symmetrically: matches if true in either orientation.
          </div>
        )}
      </div>

      {/* Value picker */}
      <div>
        <label className="block text-[11px] text-(--color-fg-muted)">
          Value
        </label>
        {renderValuePicker()}
      </div>

      {/* Buttons */}
      <div className="flex gap-2 justify-end mt-1">
        <Button size="md" onClick={onCancel}>Cancel</Button>
        <Button size="md" variant="primary" onClick={handleApply}>Apply</Button>
      </div>
    </div>
  );
}
