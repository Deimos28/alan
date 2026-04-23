// ---------------------------------------------------------------------------
// RuleEditor — inspector pane for creating or editing a single StyleRule.
//
// Shows:
//   • Target property picker (nodeColour / nodeSize / nodeVisibility)
//   • Predicate expression input with live boolean type-check on blur
//   • Value picker appropriate to the property
//   • Cancel and Apply buttons
// ---------------------------------------------------------------------------

import { useState, useCallback } from "react";
import type { TargetProperty, StyleToken, ColourToken, SizeToken, VisibilityToken } from "./styling";
import type { StyleRule } from "./styling";
import { PALETTE } from "./styling";
import type { Schema } from "./expr/types";
import { parse, ParseError } from "./expr/parser";
import { typecheck } from "./expr/typecheck";
import { SYSTEM_VARS_SCHEMA } from "./aggregate";

// ---------------------------------------------------------------------------
// Token sets
// ---------------------------------------------------------------------------

const COLOUR_TOKENS: ColourToken[] = [
  "slate","grey","red","orange","amber","yellow",
  "lime","green","teal","cyan","blue","indigo",
  "violet","purple","pink","white",
];
const SIZE_TOKENS:   SizeToken[]       = ["xs","s","m","l","xl"];
const VIS_TOKENS:    VisibilityToken[] = ["visible","hidden"];

const NODE_PROPS: { value: TargetProperty; label: string }[] = [
  { value: "nodeColour",     label: "Node Colour"     },
  { value: "nodeSize",       label: "Node Size"       },
  { value: "nodeVisibility", label: "Node Visibility" },
];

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
  if (prop === "nodeSize"   || prop === "edgeWidth")  return "m";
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

  const handlePropertyChange = (newProp: TargetProperty) => {
    setProperty(newProp);
    setValue(defaultValueForProperty(newProp));
  };

  const validatePredicate = useCallback((text: string): string | null => {
    if (!text.trim()) return null; // empty = always-false, not an error
    try {
      const expr = parse(text);
      // Merge the data schema with the system-variable schema so predicates
      // like `@depth = 0` or `@is_leaf AND SUM(calls) > 0` validate.
      const fullSchema: Schema = { ...schema, ...SYSTEM_VARS_SCHEMA };
      const result = typecheck(expr, fullSchema);
      if (result.errors.length > 0) return result.errors[0].message;
      if (result.type !== "boolean") return `Expected boolean, got ${result.type}`;
      return null;
    } catch (e) {
      return e instanceof ParseError ? e.message : String(e);
    }
  }, [schema]);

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
    if (property === "nodeSize" || property === "edgeWidth") {
      return <SizePicker value={value as SizeToken} onChange={v => setValue(v)} />;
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
        <textarea
          aria-label="Predicate"
          value={predicate}
          onChange={(e) => { setPredicate(e.target.value); setPredicateError(null); }}
          onBlur={handlePredicateBlur}
          rows={2}
          placeholder="e.g. owner = 'platform'"
          style={{
            width: "100%", fontSize: 12, fontFamily: "monospace",
            padding: "4px 6px", border: predicateError ? "1px solid #ef4444" : "1px solid #d1d5db",
            borderRadius: 4, resize: "vertical", boxSizing: "border-box",
          }}
        />
        {predicateError && (
          <div style={{ fontSize: 11, color: "#ef4444", marginTop: 2 }}>{predicateError}</div>
        )}
        {!predicateError && !predicate.trim() && (
          <div style={{ fontSize: 11, color: "#9ca3af", marginTop: 2 }}>Empty = never fires</div>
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
