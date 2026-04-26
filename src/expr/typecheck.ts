// ---------------------------------------------------------------------------
// Expression type-checker for the ALAN expression language.
//
// Walks the AST bottom-up and assigns a static ExprType to every node.
// Emits TypeCheckErrors with source spans and optional suggestions.
//
// Key rules (see DEVELOPPER.md §10 — Type system, Function library):
//   - 'null' (the NULL literal) is compatible with any type.
//   - 'unknown' (upstream error) suppresses cascading errors.
//   - date and datetime are mutually comparable (implicit coercion).
//   - No other implicit coercions.
// ---------------------------------------------------------------------------

import type { Expr, BinaryOpKind, Span } from './ast.js';
import type { ExprType, Schema, TypeCheckError, TypeCheckResult } from './types.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Types on which arithmetic operators (+, -, *, /, %) are defined.
const NUMERIC_OPS = new Set(['+', '-', '*', '/', '%']);

// Types that may appear on either side of an order comparison (<, >, <=, >=).
const ORDERED: ReadonlySet<ExprType> = new Set(['string', 'number', 'date', 'datetime']);

// Types that may appear on either side of an equality comparison (=, !=).
const COMPARABLE: ReadonlySet<ExprType> = new Set(['string', 'number', 'boolean', 'date', 'datetime']);

// Whether a type is "silent" — null/unknown suppress error generation so we
// don't cascade a single unknown column into dozens of misleading messages.
function isSilent(t: ExprType): boolean {
  return t === 'null' || t === 'unknown';
}

// Resolve two types to a common type for IF/COALESCE/CASE branch unification.
// 'null' yields to the other; 'unknown' propagates.
function unify(a: ExprType, b: ExprType): ExprType {
  if (a === 'unknown' || b === 'unknown') return 'unknown';
  if (a === 'null') return b;
  if (b === 'null') return a;
  if (a === b) return a;
  return 'unknown';
}

// Unify a list of types (for variadic CASE / COALESCE).
function unifyAll(types: ExprType[]): ExprType {
  return types.reduce(unify, 'null' as ExprType);
}

// Are two types compatible as operands of a comparison operator?
// Allows date↔datetime implicit coercion; null/unknown are always OK.
function comparableWith(a: ExprType, b: ExprType): boolean {
  if (isSilent(a) || isSilent(b)) return true;
  if (a === b) return true;
  if ((a === 'date' && b === 'datetime') || (a === 'datetime' && b === 'date')) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Suggestion helpers
// ---------------------------------------------------------------------------

function suggestForBinaryArith(op: BinaryOpKind, lt: ExprType, rt: ExprType): string | undefined {
  if (op === '+' || op === '-' || op === '*' || op === '/' || op === '%') {
    if (lt === 'string' || rt === 'string') {
      if (op === '+') return "Did you mean '||' or CONCAT() for string concatenation?";
      return `Cast to number first: CAST(col AS NUMBER) ${op} …`;
    }
  }
  if (op === '||') {
    if (lt === 'number' || rt === 'number') {
      return 'Cast to text first: CAST(n AS TEXT) || …';
    }
  }
  return undefined;
}

function suggestForComparison(op: BinaryOpKind, lt: ExprType, rt: ExprType): string | undefined {
  if (lt === 'string[]' || rt === 'string[]') {
    return 'Arrays cannot be compared with = — use ARRAY_CONTAINS() instead.';
  }
  if ((lt === 'date' || lt === 'datetime') && (rt === 'date' || rt === 'datetime')) {
    // Already allowed by comparableWith — this branch won't be reached.
    return undefined;
  }
  if ((lt === 'date' || lt === 'datetime') && rt === 'string') {
    return `Cast the string to a date: CAST(col AS ${lt.toUpperCase()})`;
  }
  if (lt === 'string' && (rt === 'date' || rt === 'datetime')) {
    return `Cast the string to a date: CAST(col AS ${rt.toUpperCase()})`;
  }
  const orderOps = new Set(['<', '>', '<=', '>=']);
  if (orderOps.has(op) && (lt === 'boolean' || rt === 'boolean')) {
    return 'Boolean values cannot be ordered — use = or != instead.';
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Function signature table
// ---------------------------------------------------------------------------

type FnCheck = (args: ExprType[], span: Span) => { type: ExprType; error?: TypeCheckError };

const FN: Record<string, FnCheck> = {
  // --- String ---
  CONCAT(args, span) {
    const bad = args.filter(t => !isSilent(t) && t !== 'string');
    if (bad.length > 0) {
      return { type: 'string', error: { message: `CONCAT() expects string arguments — got ${bad[0]}`, span } };
    }
    return { type: 'string' };
  },
  UPPER:   requireArgs(['string'], 'string'),
  LOWER:   requireArgs(['string'], 'string'),
  TRIM:    requireArgs(['string'], 'string'),
  LENGTH:  requireArgs(['string'], 'number'),
  SUBSTR(args, span) {
    const [s, start, len] = args;
    const errors: TypeCheckError[] = [];
    if (!isSilent(s)     && s !== 'string')  errors.push({ message: "SUBSTR() first argument must be string",        span });
    if (!isSilent(start) && start !== 'number') errors.push({ message: "SUBSTR() second argument (start) must be number", span });
    if (len !== undefined && !isSilent(len) && len !== 'number') errors.push({ message: "SUBSTR() third argument (len) must be number", span });
    if (errors.length > 0) return { type: 'string', error: errors[0] };
    return { type: 'string' };
  },
  REPLACE: requireArgs(['string', 'string', 'string'], 'string'),
  SPLIT:   requireArgs(['string', 'string'], 'string[]'),

  // --- Numeric ---
  ABS:   requireArgs(['number'], 'number'),
  FLOOR: requireArgs(['number'], 'number'),
  CEIL:  requireArgs(['number'], 'number'),
  ROUND(args, span) {
    const [n, places] = args;
    if (!isSilent(n) && n !== 'number') return { type: 'number', error: { message: "ROUND() first argument must be number", span } };
    if (places !== undefined && !isSilent(places) && places !== 'number') return { type: 'number', error: { message: "ROUND() second argument (places) must be number", span } };
    return { type: 'number' };
  },

  // --- Polymorphic ---
  IF(args, span) {
    const [cond, then_, else_] = args;
    const errors: TypeCheckError[] = [];
    if (!isSilent(cond) && cond !== 'boolean') errors.push({ message: `IF() condition must be boolean — got ${cond}`, span });
    const unified = unify(then_ ?? 'null', else_ ?? 'null');
    if (!isSilent(then_) && !isSilent(else_) && unified === 'unknown') {
      errors.push({ message: `IF() branches return different types: ${then_} vs ${else_} — use CAST() to align them`, span });
    }
    return { type: unified === 'unknown' ? 'unknown' : unified, error: errors[0] };
  },
  COALESCE(args, span) {
    if (args.length < 1) return { type: 'unknown', error: { message: 'COALESCE() requires at least one argument', span } };
    const unified = unifyAll(args);
    if (unified === 'unknown') {
      const nonSilent = args.filter(t => !isSilent(t));
      const types = [...new Set(nonSilent)];
      return { type: 'unknown', error: { message: `COALESCE() arguments have incompatible types: ${types.join(', ')}`, span } };
    }
    return { type: unified };
  },
  NULLIF(args, span) {
    const [a, b] = args;
    if (a === 'string[]' || b === 'string[]') {
      return { type: 'unknown', error: { message: 'NULLIF() does not support arrays (array equality is undefined)', span } };
    }
    const unified = unify(a ?? 'null', b ?? 'null');
    if (!isSilent(a) && !isSilent(b) && unified === 'unknown') {
      return { type: 'unknown', error: { message: `NULLIF() arguments must have the same type — got ${a} and ${b}`, span } };
    }
    return { type: unified === 'unknown' ? 'unknown' : unified };
  },

  // --- Array ---
  ARRAY_LENGTH:   requireArgs(['string[]'], 'number'),
  ARRAY_JOIN:     requireArgs(['string[]', 'string'], 'string'),
  FIRST:          requireArgs(['string[]'], 'string'),
  LAST:           requireArgs(['string[]'], 'string'),
  NTH:            requireArgs(['string[]', 'number'], 'string'),
  ARRAY_CONTAINS(args, span) {
    const [arr, val] = args;
    const errors: TypeCheckError[] = [];
    if (!isSilent(arr) && arr !== 'string[]') {
      errors.push({
        message: `ARRAY_CONTAINS() first argument must be string[] — got ${arr}`,
        span,
        suggestion: arr === 'string' ? `Use ARRAY_CONTAINS(SPLIT(col, sep), val) to split first` : undefined,
      });
    }
    if (!isSilent(val) && val !== 'string') errors.push({ message: `ARRAY_CONTAINS() second argument must be string — got ${val}`, span });
    return { type: 'boolean', error: errors[0] };
  },

  // --- Aggregates (Phase 2) ---
  // Values are precomputed by the rollup engine and looked up via the
  // environment at evaluation time (keys like "SUM(calls)"). Here we
  // only validate the call shape: exactly one argument that references a
  // numeric column.
  SUM:    aggCheck(),
  COUNT:  aggCheck(/*count accepts any column*/ true),
  AVG:    aggCheck(),
  MIN:    aggCheck(),
  MAX:    aggCheck(),
  MEDIAN: aggCheck(),

  // --- Date/datetime ---
  TODAY(_args, _span) { return { type: 'date' }; },
  NOW(_args, _span)   { return { type: 'datetime' }; },
  DATEDIFF(args, span) {
    const [a, b] = args;
    if (isSilent(a) || isSilent(b)) return { type: 'number' };
    const ok = (a === b && (a === 'date' || a === 'datetime'));
    if (!ok) {
      return {
        type: 'number',
        error: {
          message: `DATEDIFF() expects both arguments to be the same type (date or datetime) — got ${a} and ${b}`,
          span,
          suggestion: `Use CAST(… AS DATE) or CAST(… AS DATETIME) to align them.`,
        },
      };
    }
    return { type: 'number' };
  },
  DATE_ADD(args, span) {
    const [d, n] = args;
    if (!isSilent(n) && n !== 'number') return { type: d === 'datetime' ? 'datetime' : 'date', error: { message: `DATE_ADD() second argument must be number — got ${n}`, span } };
    if (!isSilent(d) && d !== 'date' && d !== 'datetime') return { type: 'date', error: { message: `DATE_ADD() first argument must be date or datetime — got ${d}`, span } };
    const retType: ExprType = d === 'datetime' ? 'datetime' : 'date';
    return { type: retType };
  },
  DATE_TRUNC(args, span) {
    const [d] = args;
    if (!isSilent(d) && d !== 'date' && d !== 'datetime') {
      return { type: 'date', error: { message: `DATE_TRUNC() first argument must be date or datetime — got ${d}`, span } };
    }
    return { type: 'date' };
  },
};

// Build a simple FnCheck for functions with a fixed signature.
function requireArgs(expected: ExprType[], returns: ExprType): FnCheck {
  return (args, span) => {
    for (let i = 0; i < expected.length; i++) {
      const got = args[i];
      const exp = expected[i];
      if (got === undefined) return { type: returns, error: { message: `Expected ${expected.length} argument(s) but got ${i}`, span } };
      if (!isSilent(got) && got !== exp) {
        return { type: returns, error: { message: `Argument ${i + 1} must be ${exp} — got ${got}`, span } };
      }
    }
    return { type: returns };
  };
}

/**
 * Signature for SUM/COUNT/AVG/MIN/MAX/MEDIAN.
 * Accepts one argument: a numeric column (or any column if `anyType` is true
 * for COUNT). Returns number. Actual values are precomputed by the rollup
 * engine and injected into the runtime env under "SUM(col)" style keys.
 */
function aggCheck(anyType = false): FnCheck {
  return (args, span) => {
    if (args.length !== 1) {
      return { type: 'number', error: { message: `Aggregate functions take exactly one argument — got ${args.length}`, span } };
    }
    const [t] = args;
    if (!anyType && !isSilent(t) && t !== 'number') {
      return { type: 'number', error: { message: `Aggregate expects a number column — got ${t}`, span } };
    }
    return { type: 'number' };
  };
}

// ---------------------------------------------------------------------------
// Core type-checker
// ---------------------------------------------------------------------------

export function typecheck(expr: Expr, schema: Schema): TypeCheckResult {
  const errors: TypeCheckError[] = [];

  function push(e: TypeCheckError | undefined): void {
    if (e) errors.push(e);
  }

  function check(e: Expr): ExprType {
    switch (e.kind) {
      // Literals -----------------------------------------------------------------
      case 'literal': {
        if (e.value === null) return 'null';
        if (typeof e.value === 'string')  return 'string';
        if (typeof e.value === 'number')  return 'number';
        if (typeof e.value === 'boolean') return 'boolean';
        return 'unknown';
      }

      // Column reference ---------------------------------------------------------
      case 'column': {
        if (!(e.name in schema)) {
          errors.push({ message: `Unknown column '${e.name}'`, span: e.span });
          return 'unknown';
        }
        return schema[e.name];
      }

      // Unary operators ----------------------------------------------------------
      case 'unary': {
        const t = check(e.operand);
        if (e.op === '-') {
          if (!isSilent(t) && t !== 'number') {
            errors.push({ message: `Unary '-' expects a number — got ${t}`, span: e.span });
          }
          return 'number';
        }
        // NOT
        if (!isSilent(t) && t !== 'boolean') {
          errors.push({ message: `NOT expects a boolean — got ${t}`, span: e.span });
        }
        return 'boolean';
      }

      // IS NULL / IS NOT NULL ----------------------------------------------------
      case 'isnull': {
        check(e.operand); // walk children for column resolution errors
        return 'boolean';
      }

      // LIKE / NOT LIKE ----------------------------------------------------------
      case 'like': {
        const st = check(e.subject);
        const pt = check(e.pattern);
        if (!isSilent(st) && st !== 'string') {
          errors.push({ message: `LIKE subject must be string — got ${st}`, span: e.subject.span });
        }
        if (!isSilent(pt) && pt !== 'string') {
          errors.push({ message: `LIKE pattern must be string — got ${pt}`, span: e.pattern.span });
        }
        return 'boolean';
      }

      // Binary operators ---------------------------------------------------------
      case 'binary': {
        const lt = check(e.left);
        const rt = check(e.right);
        return checkBinary(e.op, lt, rt, e.span);
      }

      // CAST ---------------------------------------------------------------------
      case 'cast': {
        check(e.operand); // walk for column errors
        const castTarget: ExprType =
          e.targetType === 'TEXT'     ? 'string'   :
          e.targetType === 'NUMBER'   ? 'number'   :
          e.targetType === 'BOOLEAN'  ? 'boolean'  :
          e.targetType === 'DATE'     ? 'date'     :
          /* DATETIME */                'datetime';
        return castTarget;
      }

      // Function call ------------------------------------------------------------
      case 'call': {
        const argTypes = e.args.map(check);
        // The parser preserves dotted prefixes and only uppercases the last
        // segment (see parseCall). For built-in lookup, use the suffix when
        // the name is dotted — only aggregates (SUM/COUNT/AVG/MIN/MAX/MEDIAN)
        // accept a prefix; any other prefixed call is a user error.
        const name = e.name;
        const lastDot = name.lastIndexOf('.');
        let lookupKey = name;
        if (lastDot >= 0) {
          const suffix = name.slice(lastDot + 1);
          const isAggregate =
            suffix === 'SUM'   || suffix === 'COUNT' || suffix === 'AVG' ||
            suffix === 'MIN'   || suffix === 'MAX'   || suffix === 'MEDIAN';
          if (!isAggregate) {
            errors.push({
              message: `Unknown function '${e.name}' — only aggregate functions (SUM, COUNT, AVG, MIN, MAX, MEDIAN) accept an a./b. prefix`,
              span: e.span,
            });
            return 'unknown';
          }
          lookupKey = suffix;
        }
        const fn = FN[lookupKey];
        if (!fn) {
          errors.push({ message: `Unknown function '${e.name}'`, span: e.span });
          return 'unknown';
        }
        const result = fn(argTypes, e.span);
        push(result.error);
        return result.type;
      }

      // CASE WHEN ----------------------------------------------------------------
      case 'case': {
        const branchTypes: ExprType[] = [];
        for (const w of e.whens) {
          const ct = check(w.condition);
          if (!isSilent(ct) && ct !== 'boolean') {
            errors.push({ message: `WHEN condition must be boolean — got ${ct}`, span: w.condition.span });
          }
          branchTypes.push(check(w.result));
        }
        if (e.else_ !== null) branchTypes.push(check(e.else_));

        const unified = unifyAll(branchTypes);
        if (unified === 'unknown') {
          const nonSilent = branchTypes.filter(t => !isSilent(t));
          const distinct = [...new Set(nonSilent)];
          if (distinct.length > 1) {
            errors.push({
              message: `CASE branches return different types: ${distinct.join(', ')} — use CAST() to align them`,
              span: e.span,
            });
          }
        }
        return unified;
      }
    }
  }

  function checkBinary(op: BinaryOpKind, lt: ExprType, rt: ExprType, span: Span): ExprType {
    // Arithmetic
    if (NUMERIC_OPS.has(op)) {
      if (!isSilent(lt) && lt !== 'number') {
        errors.push({ message: `'${op}' expects numbers — left operand is ${lt}`, span, suggestion: suggestForBinaryArith(op, lt, rt) });
      }
      if (!isSilent(rt) && rt !== 'number') {
        errors.push({ message: `'${op}' expects numbers — right operand is ${rt}`, span, suggestion: suggestForBinaryArith(op, lt, rt) });
      }
      return 'number';
    }

    // String concat
    if (op === '||') {
      if (!isSilent(lt) && lt !== 'string') {
        errors.push({ message: `'||' expects strings — left operand is ${lt}`, span, suggestion: suggestForBinaryArith(op, lt, rt) });
      }
      if (!isSilent(rt) && rt !== 'string') {
        errors.push({ message: `'||' expects strings — right operand is ${rt}`, span, suggestion: suggestForBinaryArith(op, lt, rt) });
      }
      return 'string';
    }

    // Boolean logic
    if (op === 'AND' || op === 'OR') {
      if (!isSilent(lt) && lt !== 'boolean') errors.push({ message: `'${op}' expects booleans — left operand is ${lt}`, span });
      if (!isSilent(rt) && rt !== 'boolean') errors.push({ message: `'${op}' expects booleans — right operand is ${rt}`, span });
      return 'boolean';
    }

    // Equality (= and !=): any comparable type; not string[]
    if (op === '=' || op === '!=') {
      if (!isSilent(lt) && !COMPARABLE.has(lt)) {
        errors.push({ message: `'${op}' does not support ${lt}`, span, suggestion: suggestForComparison(op, lt, rt) });
      } else if (!isSilent(rt) && !COMPARABLE.has(rt)) {
        errors.push({ message: `'${op}' does not support ${rt}`, span, suggestion: suggestForComparison(op, lt, rt) });
      } else if (!comparableWith(lt, rt)) {
        errors.push({ message: `'${op}' operands have different types: ${lt} and ${rt}`, span, suggestion: suggestForComparison(op, lt, rt) });
      }
      return 'boolean';
    }

    // Order comparisons (<, >, <=, >=)
    if (!isSilent(lt) && !ORDERED.has(lt)) {
      errors.push({ message: `'${op}' does not support ${lt}`, span, suggestion: suggestForComparison(op, lt, rt) });
    } else if (!isSilent(rt) && !ORDERED.has(rt)) {
      errors.push({ message: `'${op}' does not support ${rt}`, span, suggestion: suggestForComparison(op, lt, rt) });
    } else if (!comparableWith(lt, rt)) {
      errors.push({ message: `'${op}' operands have different types: ${lt} and ${rt}`, span, suggestion: suggestForComparison(op, lt, rt) });
    }
    return 'boolean';
  }

  const type = check(expr);
  return { type, errors };
}
