// ---------------------------------------------------------------------------
// Evaluator for the ALAN expression language.
//
// Takes a parsed Expr + a typed row environment and returns a RuntimeValue.
// Assumes the expression has already passed type-checking — it is robust
// (returns null rather than crashing) but does not re-emit type errors.
//
// Key behaviours (see DEVELOPPER.md §10 — Type system / Three-valued logic):
//   - SQL three-valued logic for AND / OR.
//   - AND / OR / CASE / IF / COALESCE are short-circuiting.
//   - Division by zero, NaN, and Infinity all produce null.
//   - NULL propagates through arithmetic and comparison operators.
//   - date ↔ datetime comparisons are allowed (date is coerced to midnight).
//   - TODAY() / NOW() are captured once per evaluation pass via the Clock param.
// ---------------------------------------------------------------------------

import type { Expr, BinaryOpKind, TypeName } from './ast.js';
import type { ExprType, Schema } from './types.js';

// ---------------------------------------------------------------------------
// Runtime value types
// ---------------------------------------------------------------------------

// Tagged wrappers distinguish dates from datetimes at runtime, since both are
// backed by JavaScript Date objects and ambiguity causes CAST / DATE_ADD bugs.
export type RtDate     = { readonly _tag: 'd';  readonly ms: number };
export type RtDatetime = { readonly _tag: 'dt'; readonly ms: number };

export type RuntimeValue = string | number | boolean | RtDate | RtDatetime | string[] | null;

export function mkDate(ms: number): RtDate     { return { _tag: 'd',  ms }; }
export function mkDatetime(ms: number): RtDatetime { return { _tag: 'dt', ms }; }

export function isRtDate(v: RuntimeValue): v is RtDate     { return v !== null && typeof v === 'object' && !Array.isArray(v) && (v as RtDate)._tag === 'd'; }
export function isRtDatetime(v: RuntimeValue): v is RtDatetime { return v !== null && typeof v === 'object' && !Array.isArray(v) && (v as RtDatetime)._tag === 'dt'; }

// Milliseconds from either date variant.
function msOf(v: RtDate | RtDatetime): number { return v.ms; }

// ---------------------------------------------------------------------------
// Clock — captures TODAY / NOW once per evaluation pass.
// ---------------------------------------------------------------------------

export interface Clock {
  today: RtDate;
  now: RtDatetime;
}

export function makeClock(at?: Date): Clock {
  const d = at ?? new Date();
  const local = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return {
    today: mkDate(local.getTime()),
    now:   mkDatetime(d.getTime()),
  };
}

// ---------------------------------------------------------------------------
// Row coercion — converts a raw CSV row (all strings) to RuntimeValues.
// Empty cells become null for typed columns; the string type keeps '' as-is.
// ---------------------------------------------------------------------------

export function coerceValue(raw: string, type: ExprType, separator = ';'): RuntimeValue {
  // Empty cell → null for every type (except string, which keeps '').
  if (raw === '' && type !== 'string') return null;

  switch (type) {
    case 'string':  return raw;
    case 'number': {
      const n = Number(raw);
      return isNaN(n) || !isFinite(n) ? null : n;
    }
    case 'boolean': {
      const l = raw.toLowerCase();
      if (l === 'true')  return true;
      if (l === 'false') return false;
      return null;
    }
    case 'date': {
      // Interpret as local midnight.
      const d = new Date(raw.includes('T') ? raw : raw + 'T00:00:00');
      if (isNaN(d.getTime())) return null;
      const local = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      return mkDate(local.getTime());
    }
    case 'datetime': {
      const d = new Date(raw);
      return isNaN(d.getTime()) ? null : mkDatetime(d.getTime());
    }
    case 'string[]': {
      return raw === '' ? null : raw.split(separator);
    }
    case 'null':
    case 'unknown':
      return null;
  }
}

export function coerceRow(
  row: Record<string, string>,
  schema: Schema,
  separator = ';',
): Record<string, RuntimeValue> {
  const env: Record<string, RuntimeValue> = {};
  for (const [col, type] of Object.entries(schema)) {
    env[col] = coerceValue(row[col] ?? '', type, separator);
  }
  return env;
}

// ---------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------

// Local calendar date as Date at local midnight.
function localMidnight(ms: number): Date {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// Calendar-day difference (positive when a is later).
function calDiff(ams: number, bms: number): number {
  const MS_PER_DAY = 86_400_000;
  const aMid = localMidnight(ams).getTime();
  const bMid = localMidnight(bms).getTime();
  return Math.round((aMid - bMid) / MS_PER_DAY);
}

// Add n calendar days preserving local wall-clock time.
function addDays(ms: number, n: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n,
    d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()).getTime();
}

// Format a Date as YYYY-MM-DD in local time.
function fmtDate(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Format a Date as ISO 8601 string in local time (no timezone suffix).
function fmtDatetime(ms: number): string {
  const d = new Date(ms);
  const date = fmtDate(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${date}T${hh}:${mm}:${ss}`;
}

// ---------------------------------------------------------------------------
// LIKE pattern → RegExp conversion.
// SQL LIKE: % = any sequence, _ = any single character.  Case-sensitive.
// ---------------------------------------------------------------------------

function likeRegex(pattern: string): RegExp {
  let re = '^';
  for (const ch of pattern) {
    if (ch === '%') re += '.*';
    else if (ch === '_') re += '.';
    else re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  re += '$';
  return new RegExp(re, 's'); // 's' flag: '.' matches newlines
}

// ---------------------------------------------------------------------------
// SQL three-valued equality (for comparisons and NULLIF).
// Returns null when either operand is null.
// ---------------------------------------------------------------------------

function runtimeEq(a: RuntimeValue, b: RuntimeValue): boolean | null {
  if (a === null || b === null) return null;
  if (isRtDate(a) || isRtDatetime(a)) {
    if (isRtDate(b) || isRtDatetime(b)) return msOf(a) === msOf(b);
    return null;
  }
  if (isRtDate(b) || isRtDatetime(b)) return null;
  return a === b;
}

// ---------------------------------------------------------------------------
// Comparison helper for <, >, <=, >=.
// ---------------------------------------------------------------------------

function runtimeCmp(op: BinaryOpKind, a: RuntimeValue, b: RuntimeValue): boolean | null {
  if (a === null || b === null) return null;

  let av: number | string;
  let bv: number | string;

  if (isRtDate(a) || isRtDatetime(a)) {
    av = msOf(a);
  } else if (typeof a === 'string' || typeof a === 'number') {
    av = a;
  } else {
    return null; // booleans / arrays not ordered
  }

  if (isRtDate(b) || isRtDatetime(b)) {
    bv = msOf(b);
  } else if (typeof b === 'string' || typeof b === 'number') {
    bv = b;
  } else {
    return null;
  }

  // Mixed number/string (should not happen after type-checking).
  if (typeof av !== typeof bv) return null;

  switch (op) {
    case '<':  return av < bv;
    case '>':  return av > bv;
    case '<=': return av <= bv;
    case '>=': return av >= bv;
    case '+': case '-': case '*': case '/': case '%':
    case '||': case 'AND': case 'OR': case '=': case '!=':
      return null; // handled before reaching this function
  }
}

// ---------------------------------------------------------------------------
// CAST
// ---------------------------------------------------------------------------

function castTo(v: RuntimeValue, target: TypeName): RuntimeValue {
  if (v === null) return null;

  switch (target) {
    case 'TEXT': {
      if (typeof v === 'string')  return v;
      if (typeof v === 'number')  return Object.is(v, -0) ? '0' : String(v);
      if (typeof v === 'boolean') return v ? 'true' : 'false';
      if (isRtDate(v))     return fmtDate(v.ms);
      if (isRtDatetime(v)) return fmtDatetime(v.ms);
      return null;
    }
    case 'NUMBER': {
      if (typeof v === 'number')  return v;
      if (typeof v === 'boolean') return v ? 1 : 0;
      if (typeof v === 'string') {
        const n = Number(v);
        return isNaN(n) || !isFinite(n) ? null : n;
      }
      return null;
    }
    case 'BOOLEAN': {
      if (typeof v === 'boolean') return v;
      if (typeof v === 'number')  return v !== 0;
      if (typeof v === 'string') {
        const l = v.toLowerCase();
        if (l === 'true'  || l === '1') return true;
        if (l === 'false' || l === '0') return false;
        return null;
      }
      return null;
    }
    case 'DATE': {
      if (isRtDate(v)) return v; // identity
      if (isRtDatetime(v)) {
        // Truncate to local midnight.
        return mkDate(localMidnight(v.ms).getTime());
      }
      if (typeof v === 'string') {
        const raw = v.includes('T') ? v : v + 'T00:00:00';
        const d = new Date(raw);
        if (isNaN(d.getTime())) return null;
        return mkDate(localMidnight(d.getTime()).getTime());
      }
      return null;
    }
    case 'DATETIME': {
      if (isRtDatetime(v)) return v; // identity
      if (isRtDate(v)) return mkDatetime(v.ms); // promote: date is already at midnight
      if (typeof v === 'string') {
        const d = new Date(v);
        if (isNaN(d.getTime())) return null;
        return mkDatetime(d.getTime());
      }
      return null;
    }
  }
}

// ---------------------------------------------------------------------------
// Built-in function dispatch
// ---------------------------------------------------------------------------

type FnImpl = (args: RuntimeValue[], clock: Clock) => RuntimeValue;

const BUILTINS: Record<string, FnImpl> = {
  // String ---------------------------------------------------------------
  CONCAT(args) {
    let result = '';
    for (const a of args) {
      if (a === null) return null;
      result += a as string;
    }
    return result;
  },
  UPPER([s])   { return s === null ? null : (s as string).toUpperCase(); },
  LOWER([s])   { return s === null ? null : (s as string).toLowerCase(); },
  TRIM([s])    { return s === null ? null : (s as string).trim(); },
  LENGTH([s])  { return s === null ? null : (s as string).length; },
  SUBSTR([s, start, len]) {
    if (s === null || start === null) return null;
    const str = s as string;
    const i = (start as number) - 1; // 1-based → 0-based
    if (len === undefined || len === null) return str.slice(i);
    return str.slice(i, i + (len as number));
  },
  REPLACE([s, from, to]) {
    if (s === null || from === null || to === null) return null;
    return (s as string).split(from as string).join(to as string);
  },
  SPLIT([s, sep]) {
    if (s === null) return null;
    if (sep === null || (sep as string) === '') return null;
    return (s as string).split(sep as string);
  },

  // Numeric --------------------------------------------------------------
  ABS([n])   { return n === null ? null : Math.abs(n as number); },
  FLOOR([n]) { return n === null ? null : Math.floor(n as number); },
  CEIL([n])  { return n === null ? null : Math.ceil(n as number); },
  ROUND([n, places]) {
    if (n === null) return null;
    const p = places === null || places === undefined ? 0 : (places as number);
    const factor = Math.pow(10, p);
    return Math.round((n as number) * factor) / factor;
  },

  // Boolean / control flow -----------------------------------------------
  // IF is short-circuiting — handled inline in evaluate(); this entry is
  // a fallback that should never be reached in practice.
  IF([cond, then_, else_]) {
    if (cond === null || cond === false) return else_ ?? null;
    return then_ ?? null;
  },

  // Null handling --------------------------------------------------------
  // COALESCE is short-circuiting — handled inline in evaluate().
  COALESCE(args) {
    for (const a of args) if (a !== null) return a;
    return null;
  },
  NULLIF([a, b]) {
    if (a === null) return null;
    const eq = runtimeEq(a, b);
    return eq === true ? null : a;
  },

  // Array ----------------------------------------------------------------
  ARRAY_LENGTH([arr])      { return arr === null ? null : (arr as string[]).length; },
  ARRAY_CONTAINS([arr, v]) {
    if (arr === null || v === null) return null;
    return (arr as string[]).includes(v as string);
  },
  ARRAY_JOIN([arr, sep]) {
    if (arr === null || sep === null) return null;
    return (arr as string[]).join(sep as string);
  },
  FIRST([arr]) {
    if (arr === null) return null;
    const a = arr as string[];
    return a.length > 0 ? a[0] : null;
  },
  LAST([arr]) {
    if (arr === null) return null;
    const a = arr as string[];
    return a.length > 0 ? a[a.length - 1] : null;
  },
  NTH([arr, n]) {
    if (arr === null || n === null) return null;
    const a = arr as string[];
    const idx = (n as number) - 1; // 1-based
    return idx >= 0 && idx < a.length ? a[idx] : null;
  },

  // Date / datetime ------------------------------------------------------
  TODAY(_args, clock) { return clock.today; },
  NOW(_args, clock)   { return clock.now; },

  DATEDIFF([a, b]) {
    if (a === null || b === null) return null;
    if (!(isRtDate(a) || isRtDatetime(a))) return null;
    if (!(isRtDate(b) || isRtDatetime(b))) return null;
    return calDiff(msOf(a), msOf(b));
  },

  DATE_ADD([d, n]) {
    if (d === null || n === null) return null;
    if (!(isRtDate(d) || isRtDatetime(d))) return null;
    const resultMs = addDays(msOf(d), n as number);
    return isRtDate(d) ? mkDate(resultMs) : mkDatetime(resultMs);
  },

  DATE_TRUNC([d, unit]) {
    if (d === null || unit === null) return null;
    if (!(isRtDate(d) || isRtDatetime(d))) return null;
    const base = new Date(msOf(d));
    let result: Date;
    switch ((unit as string).toLowerCase()) {
      case 'day':   result = new Date(base.getFullYear(), base.getMonth(), base.getDate()); break;
      case 'month': result = new Date(base.getFullYear(), base.getMonth(), 1); break;
      case 'year':  result = new Date(base.getFullYear(), 0, 1); break;
      default: return null;
    }
    return mkDate(result.getTime());
  },
};

// ---------------------------------------------------------------------------
// Core evaluator
// ---------------------------------------------------------------------------

export function evaluate(
  expr: Expr,
  env: Record<string, RuntimeValue>,
  clock: Clock = makeClock(),
): RuntimeValue {

  function ev(e: Expr): RuntimeValue {
    switch (e.kind) {

      // Literals -------------------------------------------------------------
      case 'literal':
        return e.value as RuntimeValue;

      // Column reference -----------------------------------------------------
      case 'column': {
        const v = env[e.name];
        return v === undefined ? null : v;
      }

      // Unary ----------------------------------------------------------------
      case 'unary': {
        const v = ev(e.operand);
        if (v === null) return null;
        if (e.op === '-') {
          const n = v as number;
          const result = -n;
          return isNaN(result) || !isFinite(result) ? null : result;
        }
        // NOT — three-valued: NOT NULL = NULL
        if (typeof v === 'boolean') return !v;
        return null;
      }

      // IS NULL / IS NOT NULL ------------------------------------------------
      case 'isnull': {
        const v = ev(e.operand);
        const isNull = v === null;
        return e.negated ? !isNull : isNull;
      }

      // LIKE / NOT LIKE ------------------------------------------------------
      case 'like': {
        const s = ev(e.subject);
        const p = ev(e.pattern);
        if (s === null || p === null) return null;
        const result = likeRegex(p as string).test(s as string);
        return e.negated ? !result : result;
      }

      // Binary ---------------------------------------------------------------
      case 'binary': {
        const op = e.op;

        // Short-circuiting AND / OR.
        if (op === 'AND') {
          const l = ev(e.left);
          if (l === false) return false;
          const r = ev(e.right);
          // Three-valued: FALSE AND NULL = FALSE, already handled above.
          if (r === false) return false;
          if (l === null || r === null) return null;
          return true;
        }
        if (op === 'OR') {
          const l = ev(e.left);
          if (l === true) return true;
          const r = ev(e.right);
          if (r === true) return true;
          if (l === null || r === null) return null;
          return false;
        }

        const l = ev(e.left);
        const r = ev(e.right);

        // Arithmetic.
        if (op === '+' || op === '-' || op === '*' || op === '/' || op === '%') {
          if (l === null || r === null) return null;
          let result: number;
          switch (op) {
            case '+': result = (l as number) + (r as number); break;
            case '-': result = (l as number) - (r as number); break;
            case '*': result = (l as number) * (r as number); break;
            case '/': {
              if ((r as number) === 0) return null;
              result = (l as number) / (r as number);
              break;
            }
            case '%': {
              if ((r as number) === 0) return null;
              result = (l as number) % (r as number);
              break;
            }
          }
          return isNaN(result!) || !isFinite(result!) ? null : result!;
        }

        // String concatenation.
        if (op === '||') {
          if (l === null || r === null) return null;
          return (l as string) + (r as string);
        }

        // Equality.
        if (op === '=')  return runtimeEq(l, r);
        if (op === '!=') {
          const eq = runtimeEq(l, r);
          return eq === null ? null : !eq;
        }

        // Order comparisons.
        return runtimeCmp(op, l, r);
      }

      // CAST -----------------------------------------------------------------
      case 'cast':
        return castTo(ev(e.operand), e.targetType);

      // Function call --------------------------------------------------------
      case 'call': {
        // The parser (parseCall) already normalised: built-in names are fully
        // uppercase, and dotted edge-context calls preserve the prefix casing
        // with only the last segment uppercased (e.g. 'a.SUM', 'b.MAX'). So
        // we can use e.name directly without re-uppercasing here.
        const name = e.name;

        // Aggregate functions: SUM/COUNT/AVG/MIN/MAX/MEDIAN are pre-computed
        // by the rollup engine and stored in the environment under keys like
        // "SUM(calls)" for node contexts and "a.SUM(calls)" / "b.SUM(calls)"
        // for edge contexts. Intercept here before evaluating args so we can
        // construct the key from the original column name, not the resolved
        // value. The check matches on the *last segment* of the name so that
        // both bare and prefixed forms are recognised.
        const lastDot = name.lastIndexOf('.');
        const suffix = lastDot < 0 ? name : name.slice(lastDot + 1);
        if (
          (suffix === 'SUM' || suffix === 'COUNT' || suffix === 'AVG' ||
           suffix === 'MIN' || suffix === 'MAX'   || suffix === 'MEDIAN') &&
          e.args.length === 1 &&
          e.args[0].kind === 'column'
        ) {
          const colName = e.args[0].name;
          const key = `${name}(${colName})`;
          const precomputed = env[key];
          return precomputed !== undefined ? precomputed : null;
        }

        // Short-circuiting: IF and COALESCE need lazy arg evaluation.
        if (name === 'IF') {
          const cond = ev(e.args[0]);
          if (cond === null || cond === false) return e.args[2] ? ev(e.args[2]) : null;
          return ev(e.args[1]);
        }
        if (name === 'COALESCE') {
          for (const arg of e.args) {
            const v = ev(arg);
            if (v !== null) return v;
          }
          return null;
        }

        // All other functions: evaluate all args first.
        const args = e.args.map(ev);
        const fn = BUILTINS[name];
        return fn ? fn(args, clock) : null;
      }

      // CASE WHEN ------------------------------------------------------------
      case 'case': {
        for (const w of e.whens) {
          const cond = ev(w.condition);
          if (cond === true) return ev(w.result);
          // null or false → try next WHEN
        }
        return e.else_ !== null ? ev(e.else_) : null;
      }
    }
  }

  return ev(expr);
}
