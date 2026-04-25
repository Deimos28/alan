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
// ---------------------------------------------------------------------------

function ColourPicker({ value, onChange }: { value: ColourToken; onChange: (v: ColourToken) => void }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
      {COLOUR_TOKENS.map(tok => (
        <button
          key={tok}
          type="button"
          aria-label={tok}
          title={tok}
          onClick={() => onChange(tok)}
          style={{
            width: 20, height: 20, borderRadius: 3,
            background: PALETTE[tok],
            border: value === tok ? "2px solid #3b82f6" : "2px solid transparent",
            outline: value === tok ? "2px solid #bfdbfe" : "none",
            cursor: "pointer", padding: 0,
          }}
        />
      ))}
    </div>
  );
}

function SizePicker({ value, onChange }: { value: SizeToken; onChange: (v: SizeToken) => void }) {
  return (
    <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
      {SIZE_TOKENS.map(tok => (
        <button
          key={tok}
          type="button"
          onClick={() => onChange(tok)}
          style={{
            padding: "3px 8px", fontSize: 11,
            border: value === tok ? "2px solid #3b82f6" : "1px solid #d1d5db",
            borderRadius: 4, cursor: "pointer",
            background: value === tok ? "#eff6ff" : "#fff",
            fontWeight: value === tok ? 600 : 400,
          }}
        >
          {tok}
        </button>
      ))}
    </div>
  );
}

function WidthPicker({ value, onChange }: { value: WidthToken; onChange: (v: WidthToken) => void }) {
  return (
    <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
      {WIDTH_TOKENS.map(tok => (
        <button
          key={tok}
          type="button"
          onClick={() => onChange(tok)}
          style={{
            padding: "3px 8px", fontSize: 11,
            border: value === tok ? "2px solid #3b82f6" : "1px solid #d1d5db",
            borderRadius: 4, cursor: "pointer",
            background: value === tok ? "#eff6ff" : "#fff",
            fontWeight: value === tok ? 600 : 400,
          }}
        >
          {tok}
        </button>
      ))}
    </div>
  );
}

function VisPicker({ value, onChange }: { value: VisibilityToken; onChange: (v: VisibilityToken) => void }) {
  return (
    <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
      {VIS_TOKENS.map(tok => (
        <button
          key={tok}
          type="button"
          onClick={() => onChange(tok)}
          style={{
            padding: "3px 10px", fontSize: 11,
            border: value === tok ? "2px solid #3b82f6" : "1px solid #d1d5db",
            borderRadius: 4, cursor: "pointer",
            background: value === tok ? "#eff6ff" : "#fff",
            fontWeight: value === tok ? 600 : 400,
          }}
        >
          {tok}
        </button>
      ))}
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
      // Node-rule predicates see the data schema + system vars.
      // Edge-rule predicates see the same keys, each additionally available
      // as `a.<key>` / `b.<key>` (spec §2.4). The bare forms stay in scope
      // so aggregate call args like `calls` in `a.SUM(calls)` still resolve.
      const baseSchema: Schema = { ...schema, ...SYSTEM_VARS_SCHEMA };
      const fullSchema: Schema = isEdgeProperty(property)
        ? buildEdgeSchema(baseSchema)
        : baseSchema;
      const result = typecheck(expr, fullSchema);
      if (result.errors.length > 0) return result.errors[0].message;
      if (result.type !== "boolean") return `Expected boolean, got ${result.type}`;
      return null;
    } catch (e) {
      return e instanceof ParseError ? e.message : String(e);
    }
  }, [schema, property]);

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
      return <SizePicker value={value as SizeToken} onChange={v => setValue(v)} />;
    }
    if (property === "edgeWidth") {
      return <WidthPicker value={value as WidthToken} onChange={v => setValue(v)} />;
    }
    return <VisPicker value={value as VisibilityToken} onChange={v => setValue(v)} />;
  };

  return (
    <div style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: 10 }}>
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to Rules"
          style={{
            alignSelf: "flex-start",
            fontSize: 11,
            color: "#6b7280",
            background: "none",
            border: "none",
            padding: "0 0 2px 0",
            cursor: "pointer",
          }}
        >
          ← Back to Rules
        </button>
      )}
      <div style={{ fontSize: 12, fontWeight: 600, color: "#374151" }}>
        {rule ? "Edit Rule" : "New Rule"}
      </div>

      {/* Property picker */}
      <div>
        <label style={{ fontSize: 11, color: "#6b7280", display: "block", marginBottom: 3 }}>
          Target property
        </label>
        <select
          value={property}
          onChange={(e) => handlePropertyChange(e.target.value as TargetProperty)}
          style={{ fontSize: 12, width: "100%", padding: "3px 6px", border: "1px solid #d1d5db", borderRadius: 4 }}
        >
          {NODE_PROPS.map(p => (
            <option key={p.value} value={p.value}>{p.label}</option>
          ))}
        </select>
      </div>

      {/* Predicate */}
      <div>
        <label style={{ fontSize: 11, color: "#6b7280", display: "block", marginBottom: 3 }}>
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
          <div style={{ fontSize: 11, color: "#ef4444", marginTop: 2 }}>{predicateError}</div>
        )}
        {!predicateError && !predicate.trim() && (
          <div style={{ fontSize: 11, color: "#9ca3af", marginTop: 2 }}>Empty = never fires</div>
        )}
        {!predicateError && isEdgeProperty(property) && (
          <div style={{ fontSize: 11, color: "#9ca3af", marginTop: 2 }}>
            Edge predicates refer to endpoints as <code>a.</code> and <code>b.</code>.
            Evaluated symmetrically: matches if true in either orientation.
          </div>
        )}
      </div>

      {/* Value picker */}
      <div>
        <label style={{ fontSize: 11, color: "#6b7280", display: "block" }}>
          Value
        </label>
        {renderValuePicker()}
      </div>

      {/* Buttons */}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
        <button
          type="button"
          onClick={onCancel}
          style={{ fontSize: 12, padding: "4px 12px", border: "1px solid #d1d5db", borderRadius: 4, cursor: "pointer", background: "#fff" }}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleApply}
          style={{ fontSize: 12, padding: "4px 12px", border: "none", borderRadius: 4, cursor: "pointer", background: "#3b82f6", color: "#fff", fontWeight: 600 }}
        >
          Apply
        </button>
      </div>
    </div>
  );
}
