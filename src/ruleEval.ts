// ---------------------------------------------------------------------------
// Rule Evaluator — Phase 1.
//
// Implements last-match-wins rule evaluation for a single target property:
//
//   value = default (null)
//   for each rule (top to bottom, no short-circuit):
//     if predicate(context) === true  →  value = rule.value
//   if manualOverride present          →  value = manualOverride
//   return value
//
// The caller is responsible for building the EvaluationContext (column values,
// system variables, aggregates) and for applying the default when value = null.
//
// Aggregates (@SUM, @COUNT, …) and edge dual-endpoint contexts (a./b.) are
// supported by this evaluator as plain EvaluationContext keys; it is the
// caller's responsibility to populate them (Phase 2 / Phase 5 respectively).
// ---------------------------------------------------------------------------

import { parse, ParseError } from "./expr/parser";
import { evaluate, makeClock } from "./expr/eval";
import type { RuntimeValue } from "./expr/eval";
import type { StyleRule, TargetProperty, StyleToken, ManualOverrides } from "./styling";
import { PALETTE } from "./styling";

// ---------------------------------------------------------------------------
// Token validation — maps each TargetProperty to its allowed token set.
// ---------------------------------------------------------------------------

const COLOUR_TOKENS = new Set(Object.keys(PALETTE));
const SIZE_TOKENS   = new Set(["xs", "s", "m", "l", "xl"]);
const WIDTH_TOKENS  = new Set(["hairline", "thin", "medium", "thick", "heavy"]);
const VIS_TOKENS    = new Set(["visible", "hidden"]);

const VALID_TOKENS: Record<TargetProperty, ReadonlySet<string>> = {
  nodeColour:     COLOUR_TOKENS,
  nodeSize:       SIZE_TOKENS,
  nodeVisibility: VIS_TOKENS,
  edgeColour:     COLOUR_TOKENS,
  edgeWidth:      WIDTH_TOKENS,
  edgeVisibility: VIS_TOKENS,
};

export function isValidTokenForProperty(value: string, property: TargetProperty): boolean {
  return VALID_TOKENS[property].has(value);
}

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

export interface RuleTrace {
  ruleId: string;
  /** Result of evaluating the predicate. 'error' = parse/runtime failure. */
  predicateResult: boolean | null | "error";
  /** True if the predicate returned true AND the value is a valid token. */
  fired: boolean;
  /** The rule's value when fired; null otherwise. */
  value: StyleToken | null;
  /** Present only when predicateResult === 'error'. */
  errorMessage?: string;
}

export interface RuleWarning {
  ruleId: string;
  property: TargetProperty;
  type: "PredicateError" | "InvalidToken";
  errorMessage: string;
}

export interface RuleEvalResult {
  /** Final value. null means no rule fired — caller applies the default. */
  value: StyleToken | null;
  /** True if the final value came from a manual override, not from rules. */
  overrideApplied: boolean;
  /** One entry per rule, in evaluation order. */
  trace: RuleTrace[];
  /** Batched warnings (one per erroring rule, not one per node). */
  warnings: RuleWarning[];
}

// ---------------------------------------------------------------------------
// EvaluationContext — see styling.ts for key conventions.
// ---------------------------------------------------------------------------

export type EvaluationContext = Record<string, RuntimeValue>;

// ---------------------------------------------------------------------------
// evaluateRuleSet
// ---------------------------------------------------------------------------

export function evaluateRuleSet(
  rules: StyleRule[],
  property: TargetProperty,
  context: EvaluationContext,
  manualOverride?: StyleToken,
): RuleEvalResult {
  const clock = makeClock();
  let currentValue: StyleToken | null = null;
  const trace: RuleTrace[] = [];
  const warnings: RuleWarning[] = [];

  for (const rule of rules) {
    // Invalid token for this property — skip silently but record in trace.
    if (!isValidTokenForProperty(rule.value, property)) {
      warnings.push({
        ruleId: rule.id,
        property,
        type: "InvalidToken",
        errorMessage: `'${rule.value}' is not a valid token for property '${property}'`,
      });
      trace.push({ ruleId: rule.id, predicateResult: null, fired: false, value: null });
      continue;
    }

    // Empty predicate never fires.
    if (!rule.predicate.trim()) {
      trace.push({ ruleId: rule.id, predicateResult: null, fired: false, value: null });
      continue;
    }

    // Parse + evaluate the predicate.
    let predicateResult: boolean | null | "error" = null;
    let errorMessage: string | undefined;

    try {
      const expr = parse(rule.predicate);
      const result = evaluate(expr, context, clock);
      // Only boolean true fires a rule; false and null both pass through.
      predicateResult = result === true ? true : result === null ? null : false;
    } catch (e) {
      predicateResult = "error";
      errorMessage = e instanceof ParseError ? e.message : (e instanceof Error ? e.message : String(e));
      warnings.push({
        ruleId: rule.id,
        property,
        type: "PredicateError",
        errorMessage,
      });
    }

    const fired = predicateResult === true;
    trace.push({
      ruleId: rule.id,
      predicateResult,
      fired,
      value: fired ? rule.value : null,
      ...(errorMessage ? { errorMessage } : {}),
    });

    // Last-match-wins: update current value for every rule that fires.
    if (fired) currentValue = rule.value;
  }

  // Manual override is the final layer — always wins over rules.
  const overrideApplied =
    manualOverride !== undefined && isValidTokenForProperty(manualOverride, property);
  if (overrideApplied) currentValue = manualOverride!;

  return { value: currentValue, overrideApplied, trace, warnings };
}

// ---------------------------------------------------------------------------
// evaluateAllProperties
//
// Convenience: evaluate all six property rule sets for one node/edge in one
// call. Returns a map of property → RuleEvalResult.
// ---------------------------------------------------------------------------

export type AllRuleSets = {
  nodeColour?:     StyleRule[];
  nodeSize?:       StyleRule[];
  nodeVisibility?: StyleRule[];
  edgeColour?:     StyleRule[];
  edgeWidth?:      StyleRule[];
  edgeVisibility?: StyleRule[];
};

export function evaluateAllProperties(
  ruleSets: AllRuleSets,
  context: EvaluationContext,
  overrides: ManualOverrides[string] = {},
): Partial<Record<TargetProperty, RuleEvalResult>> {
  const result: Partial<Record<TargetProperty, RuleEvalResult>> = {};
  for (const [prop, rules] of Object.entries(ruleSets) as [TargetProperty, StyleRule[]][]) {
    if (rules) {
      result[prop] = evaluateRuleSet(rules, prop, context, overrides[prop]);
    }
  }
  return result;
}
