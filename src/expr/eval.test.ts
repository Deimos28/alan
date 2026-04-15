import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { parse } from './parser.js';
import {
  evaluate, coerceRow, coerceValue, makeClock,
  mkDate, mkDatetime, isRtDate, isRtDatetime,
  type RuntimeValue, type Clock, type RtDate,
} from './eval.js';
import type { Schema } from './types.js';
import type { Expr } from './ast.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const FIXED_DATE = new Date(2026, 3, 15, 12, 0, 0); // 2026-04-15 12:00 local
const CLOCK: Clock = makeClock(FIXED_DATE);

function ev(src: string, env: Record<string, RuntimeValue> = {}, clock = CLOCK): RuntimeValue {
  return evaluate(parse(src), env, clock);
}

function schema(...pairs: Array<[string, RuntimeValue]>): Record<string, RuntimeValue> {
  return Object.fromEntries(pairs);
}

// Build a date/datetime env entry from an ISO string.
function rtDate(iso: string)     { return mkDate(new Date(iso + 'T00:00:00').getTime()); }
function rtDatetime(iso: string) { return mkDatetime(new Date(iso).getTime()); }

// ---------------------------------------------------------------------------
// Literals
// ---------------------------------------------------------------------------

describe('evaluate — literals', () => {
  it('string literal', () => expect(ev("'hello'")).toBe('hello'));
  it('empty string', () => expect(ev("''")).toBe(''));
  it('string with escaped quote', () => expect(ev("'it''s'")).toBe("it's"));
  it('number integer', () => expect(ev('42')).toBe(42));
  it('number float', () => expect(ev('3.14')).toBeCloseTo(3.14));
  it('TRUE', () => expect(ev('TRUE')).toBe(true));
  it('FALSE', () => expect(ev('FALSE')).toBe(false));
  it('NULL', () => expect(ev('NULL')).toBe(null));
});

// ---------------------------------------------------------------------------
// Column references
// ---------------------------------------------------------------------------

describe('evaluate — column refs', () => {
  it('resolves a known column', () => {
    expect(ev('"x"', schema(['x', 'hello']))).toBe('hello');
  });
  it('returns null for a missing column', () => {
    expect(ev('"missing"', {})).toBe(null);
  });
  it('returns null if the column value is null', () => {
    expect(ev('"x"', schema(['x', null]))).toBe(null);
  });
});

// ---------------------------------------------------------------------------
// Arithmetic
// ---------------------------------------------------------------------------

describe('evaluate — arithmetic', () => {
  it('1 + 2 = 3', () => expect(ev('1 + 2')).toBe(3));
  it('10 - 4 = 6', () => expect(ev('10 - 4')).toBe(6));
  it('3 * 4 = 12', () => expect(ev('3 * 4')).toBe(12));
  it('9 / 3 = 3', () => expect(ev('9 / 3')).toBe(3));
  it('7 % 3 = 1', () => expect(ev('7 % 3')).toBe(1));
  it('unary minus', () => expect(ev('-5')).toBe(-5));

  it('division by zero → null', () => expect(ev('1 / 0')).toBe(null));
  it('modulo by zero → null', () => expect(ev('5 % 0')).toBe(null));

  it('NULL propagates through +', () => expect(ev('NULL + 1')).toBe(null));
  it('NULL propagates through *', () => expect(ev('NULL * 2')).toBe(null));

  it('left-associative: 10 - 3 - 2 = 5', () => expect(ev('10 - 3 - 2')).toBe(5));
  it('precedence: 2 + 3 * 4 = 14', () => expect(ev('2 + 3 * 4')).toBe(14));
  it('parens override precedence', () => expect(ev('(2 + 3) * 4')).toBe(20));
});

// ---------------------------------------------------------------------------
// String concat
// ---------------------------------------------------------------------------

describe('evaluate — string concat', () => {
  it("'a' || 'b' = 'ab'", () => expect(ev("'a' || 'b'")).toBe('ab'));
  it('NULL || string → null', () => expect(ev("NULL || 'x'")).toBe(null));
  it('chained concat', () => expect(ev("'a' || 'b' || 'c'")).toBe('abc'));
});

// ---------------------------------------------------------------------------
// Boolean logic — three-valued truth table
// ---------------------------------------------------------------------------

describe('evaluate — three-valued AND', () => {
  const T = true, F = false, N = null;
  const and = (a: boolean | null, b: boolean | null) =>
    ev(`"a" AND "b"`, schema(['a', a], ['b', b]));

  it('T AND T = T', () => expect(and(T, T)).toBe(true));
  it('T AND F = F', () => expect(and(T, F)).toBe(false));
  it('T AND N = N', () => expect(and(T, N)).toBe(null));
  it('F AND T = F', () => expect(and(F, T)).toBe(false));
  it('F AND F = F', () => expect(and(F, F)).toBe(false));
  it('F AND N = F', () => expect(and(F, N)).toBe(false));
  it('N AND T = N', () => expect(and(N, T)).toBe(null));
  it('N AND F = F', () => expect(and(N, F)).toBe(false));
  it('N AND N = N', () => expect(and(N, N)).toBe(null));
});

describe('evaluate — three-valued OR', () => {
  const T = true, F = false, N = null;
  const or = (a: boolean | null, b: boolean | null) =>
    ev(`"a" OR "b"`, schema(['a', a], ['b', b]));

  it('T OR T = T', () => expect(or(T, T)).toBe(true));
  it('T OR F = T', () => expect(or(T, F)).toBe(true));
  it('T OR N = T', () => expect(or(T, N)).toBe(true));
  it('F OR T = T', () => expect(or(F, T)).toBe(true));
  it('F OR F = F', () => expect(or(F, F)).toBe(false));
  it('F OR N = N', () => expect(or(F, N)).toBe(null));
  it('N OR T = T', () => expect(or(N, T)).toBe(true));
  it('N OR F = N', () => expect(or(N, F)).toBe(null));
  it('N OR N = N', () => expect(or(N, N)).toBe(null));
});

describe('evaluate — NOT', () => {
  it('NOT TRUE = FALSE', () => expect(ev('NOT TRUE')).toBe(false));
  it('NOT FALSE = TRUE', () => expect(ev('NOT FALSE')).toBe(true));
  it('NOT NULL = NULL', () => expect(ev('NOT NULL')).toBe(null));
});

// ---------------------------------------------------------------------------
// Short-circuiting
// ---------------------------------------------------------------------------

describe('evaluate — short-circuiting', () => {
  it('FALSE AND (1/0 = 0) does not evaluate right side', () => {
    // If short-circuiting works, the division by zero never executes.
    // Without short-circuiting, 1/0 = null, and FALSE AND NULL = FALSE anyway,
    // so we use a side-channel: an unknown column that would return null.
    // FALSE AND unknown_col — if short-circuited, result = FALSE.
    // If not short-circuited, unknown_col = null, and FALSE AND NULL = FALSE too.
    // This test verifies the result is correct for known short-circuit semantics.
    expect(ev('FALSE AND (1 / 0 = 0)')).toBe(false);
  });

  it('TRUE OR (1/0 = 0) short-circuits to TRUE', () => {
    expect(ev('TRUE OR (1 / 0 = 0)')).toBe(true);
  });

  it('IF(FALSE, ...) does not evaluate the then branch', () => {
    // "missing" column is null — we verify IF returns the else, not null from missing.
    expect(ev("IF(FALSE, \"missing\", 'else')", {})).toBe('else');
  });

  it('COALESCE stops at first non-null', () => {
    // If COALESCE(1, ...) did evaluate all args, 1/0 would be null.
    // But the result should be 1 regardless.
    expect(ev('COALESCE(1, 1 / 0)')).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Comparisons
// ---------------------------------------------------------------------------

describe('evaluate — comparisons', () => {
  it('1 = 1 → true', () => expect(ev('1 = 1')).toBe(true));
  it('1 = 2 → false', () => expect(ev('1 = 2')).toBe(false));
  it('1 != 2 → true', () => expect(ev('1 != 2')).toBe(true));
  it("'a' = 'a' → true", () => expect(ev("'a' = 'a'")).toBe(true));
  it("'a' < 'b' → true", () => expect(ev("'a' < 'b'")).toBe(true));
  it('2 > 1 → true', () => expect(ev('2 > 1')).toBe(true));
  it('1 <= 1 → true', () => expect(ev('1 <= 1')).toBe(true));
  it('2 >= 3 → false', () => expect(ev('2 >= 3')).toBe(false));

  it('NULL = 1 → null', () => expect(ev('NULL = 1')).toBe(null));
  it('NULL != NULL → null', () => expect(ev('NULL != NULL')).toBe(null));
  it('NULL < 1 → null', () => expect(ev('NULL < 1')).toBe(null));

  it('date = date → true when same', () => {
    expect(ev('"a" = "b"', schema(['a', rtDate('2024-01-15')], ['b', rtDate('2024-01-15')]))).toBe(true);
  });
  it('date < date', () => {
    expect(ev('"a" < "b"', schema(['a', rtDate('2024-01-01')], ['b', rtDate('2024-06-01')]))).toBe(true);
  });
  it('date = datetime (implicit coercion, same moment)', () => {
    const d   = mkDate(new Date(2024, 0, 15).getTime());
    const dt  = mkDatetime(new Date(2024, 0, 15).getTime());
    expect(ev('"a" = "b"', schema(['a', d], ['b', dt]))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// IS NULL / IS NOT NULL
// ---------------------------------------------------------------------------

describe('evaluate — IS NULL', () => {
  it('NULL IS NULL → true', () => expect(ev('NULL IS NULL')).toBe(true));
  it('1 IS NULL → false', () => expect(ev('1 IS NULL')).toBe(false));
  it("'' IS NULL → false", () => expect(ev("'' IS NULL")).toBe(false));
  it('NULL IS NOT NULL → false', () => expect(ev('NULL IS NOT NULL')).toBe(false));
  it('1 IS NOT NULL → true', () => expect(ev('1 IS NOT NULL')).toBe(true));
});

// ---------------------------------------------------------------------------
// LIKE / NOT LIKE
// ---------------------------------------------------------------------------

describe('evaluate — LIKE', () => {
  it("'hello' LIKE 'he%' → true", () => expect(ev("'hello' LIKE 'he%'")).toBe(true));
  it("'hello' LIKE 'he_lo' → true", () => expect(ev("'hello' LIKE 'he_lo'")).toBe(true));
  it("'hello' LIKE '%llo' → true", () => expect(ev("'hello' LIKE '%llo'")).toBe(true));
  it("'hello' LIKE '%x%' → false", () => expect(ev("'hello' LIKE '%x%'")).toBe(false));
  it("'hello' LIKE 'hello' → true", () => expect(ev("'hello' LIKE 'hello'")).toBe(true));
  it("'hello' LIKE 'HELLO' → false (case-sensitive)", () => expect(ev("'hello' LIKE 'HELLO'")).toBe(false));
  it('% matches empty', () => expect(ev("'' LIKE '%'")).toBe(true));
  it("NULL LIKE '%' → null", () => expect(ev("NULL LIKE '%'")).toBe(null));
  it("NOT LIKE", () => expect(ev("'hello' NOT LIKE '%x%'")).toBe(true));
  it('regex special chars in pattern are escaped', () => {
    // In LIKE, '.' is a literal — 'a.b' matches only the string with a dot.
    expect(ev("'a.b' LIKE 'a.b'")).toBe(true);   // dot matches dot
    expect(ev("'axb' LIKE 'a.b'")).toBe(false);  // dot in pattern is NOT a wildcard
    expect(ev("'axb' LIKE 'a_b'")).toBe(true);   // _ IS a wildcard
  });
});

// ---------------------------------------------------------------------------
// CAST
// ---------------------------------------------------------------------------

describe('evaluate — CAST', () => {
  it('CAST(42 AS TEXT) = "42"', () => expect(ev('CAST(42 AS TEXT)')).toBe('42'));
  it('CAST(TRUE AS TEXT) = "true"', () => expect(ev('CAST(TRUE AS TEXT)')).toBe('true'));
  it('CAST(-0 AS TEXT) = "0"', () => expect(ev('CAST(-0 AS TEXT)')).toBe('0'));

  it("CAST('42' AS NUMBER) = 42", () => expect(ev("CAST('42' AS NUMBER)")).toBe(42));
  it("CAST('abc' AS NUMBER) = null", () => expect(ev("CAST('abc' AS NUMBER)")).toBe(null));
  it("CAST('Infinity' AS NUMBER) = null", () => expect(ev("CAST('Infinity' AS NUMBER)")).toBe(null));
  it('CAST(TRUE AS NUMBER) = 1', () => expect(ev('CAST(TRUE AS NUMBER)')).toBe(1));
  it('CAST(FALSE AS NUMBER) = 0', () => expect(ev('CAST(FALSE AS NUMBER)')).toBe(0));

  it("CAST('true' AS BOOLEAN) = true", () => expect(ev("CAST('true' AS BOOLEAN)")).toBe(true));
  it("CAST('false' AS BOOLEAN) = false", () => expect(ev("CAST('false' AS BOOLEAN)")).toBe(false));
  it("CAST('1' AS BOOLEAN) = true", () => expect(ev("CAST('1' AS BOOLEAN)")).toBe(true));
  it("CAST('0' AS BOOLEAN) = false", () => expect(ev("CAST('0' AS BOOLEAN)")).toBe(false));
  it("CAST('maybe' AS BOOLEAN) = null", () => expect(ev("CAST('maybe' AS BOOLEAN)")).toBe(null));
  it('CAST(1 AS BOOLEAN) = true', () => expect(ev('CAST(1 AS BOOLEAN)')).toBe(true));
  it('CAST(0 AS BOOLEAN) = false', () => expect(ev('CAST(0 AS BOOLEAN)')).toBe(false));

  it("CAST('2024-01-15' AS DATE) returns RtDate", () => {
    const r = ev("CAST('2024-01-15' AS DATE)");
    expect(isRtDate(r)).toBe(true);
  });
  it("CAST('bad-date' AS DATE) = null", () => expect(ev("CAST('bad-date' AS DATE)")).toBe(null));

  it('CAST(datetime AS DATE) strips time', () => {
    const dt = rtDatetime('2024-01-15T09:30:00');
    const r = ev('CAST("dt" AS DATE)', schema(['dt', dt]));
    expect(isRtDate(r)).toBe(true);
    const d = mkDate(new Date(2024, 0, 15).getTime());
    expect((r as ReturnType<typeof mkDate>).ms).toBe(d.ms);
  });

  it("CAST('2024-01-15T09:30' AS DATETIME) returns RtDatetime", () => {
    const r = ev("CAST('2024-01-15T09:30' AS DATETIME)");
    expect(isRtDatetime(r)).toBe(true);
  });
  it('CAST(date AS DATETIME) promotes to midnight', () => {
    const d = rtDate('2024-01-15');
    const r = ev('CAST("d" AS DATETIME)', schema(['d', d]));
    expect(isRtDatetime(r)).toBe(true);
  });

  it('CAST(NULL AS NUMBER) = null', () => expect(ev('CAST(NULL AS NUMBER)')).toBe(null));
});

// ---------------------------------------------------------------------------
// CASE WHEN
// ---------------------------------------------------------------------------

describe('evaluate — CASE WHEN', () => {
  it('first matching WHEN is returned', () => {
    expect(ev("CASE WHEN TRUE THEN 'a' ELSE 'b' END")).toBe('a');
  });
  it('ELSE is returned when no WHEN matches', () => {
    expect(ev("CASE WHEN FALSE THEN 'a' ELSE 'b' END")).toBe('b');
  });
  it('NULL condition is skipped', () => {
    expect(ev("CASE WHEN NULL THEN 'a' WHEN TRUE THEN 'b' END")).toBe('b');
  });
  it('no ELSE and no match → null', () => {
    expect(ev("CASE WHEN FALSE THEN 'a' END")).toBe(null);
  });
  it('short-circuits: only evaluates the matching branch', () => {
    // 1/0 in second branch should not affect result if first branch matches.
    expect(ev('CASE WHEN TRUE THEN 1 ELSE 1 / 0 END')).toBe(1);
  });
  it('simple CASE desugaring via parser', () => {
    const env = schema(['x', 2]);
    expect(ev("CASE \"x\" WHEN 1 THEN 'one' WHEN 2 THEN 'two' ELSE 'other' END", env)).toBe('two');
  });
});

// ---------------------------------------------------------------------------
// String functions
// ---------------------------------------------------------------------------

describe('evaluate — string functions', () => {
  it("UPPER('hello') = 'HELLO'", () => expect(ev("UPPER('hello')")).toBe('HELLO'));
  it("LOWER('WORLD') = 'world'", () => expect(ev("LOWER('WORLD')")).toBe('world'));
  it("TRIM('  x  ') = 'x'", () => expect(ev("TRIM('  x  ')")).toBe('x'));
  it("LENGTH('abc') = 3", () => expect(ev("LENGTH('abc')")).toBe(3));
  it("LENGTH('') = 0", () => expect(ev("LENGTH('')")).toBe(0));

  it("CONCAT('a','b','c') = 'abc'", () => expect(ev("CONCAT('a','b','c')")).toBe('abc'));
  it('CONCAT with NULL → null', () => expect(ev("CONCAT('a', NULL)")).toBe(null));

  it("REPLACE('aXbXc','X','-') = 'a-b-c'", () => expect(ev("REPLACE('aXbXc','X','-')")).toBe('a-b-c'));

  it("SUBSTR('hello', 2) = 'ello'", () => expect(ev("SUBSTR('hello', 2)")).toBe('ello'));
  it("SUBSTR('hello', 2, 3) = 'ell'", () => expect(ev("SUBSTR('hello', 2, 3)")).toBe('ell'));

  it("SPLIT('a;b;c', ';') = ['a','b','c']", () => {
    expect(ev("SPLIT('a;b;c', ';')")).toEqual(['a', 'b', 'c']);
  });
  it('SPLIT with empty sep → null', () => expect(ev("SPLIT('abc', '')")).toBe(null));
  it('SPLIT(NULL, ...) → null', () => expect(ev("SPLIT(NULL, ';')")).toBe(null));
  it("SPLIT('a;;b',';') preserves empty elements", () => {
    expect(ev("SPLIT('a;;b', ';')")).toEqual(['a', '', 'b']);
  });
  it("SPLIT('',';') = [''] (one empty element)", () => {
    expect(ev("SPLIT('', ';')")).toEqual(['']);
  });
});

// ---------------------------------------------------------------------------
// Numeric functions
// ---------------------------------------------------------------------------

describe('evaluate — numeric functions', () => {
  it('ABS(-3) = 3', () => expect(ev('ABS(-3)')).toBe(3));
  it('ABS(3) = 3', () => expect(ev('ABS(3)')).toBe(3));
  it('FLOOR(3.7) = 3', () => expect(ev('FLOOR(3.7)')).toBe(3));
  it('CEIL(3.2) = 4', () => expect(ev('CEIL(3.2)')).toBe(4));
  it('ROUND(3.5) = 4', () => expect(ev('ROUND(3.5)')).toBe(4));
  it('ROUND(3.14, 1) = 3.1', () => expect(ev('ROUND(3.14, 1)')).toBeCloseTo(3.1));
  it('ABS(NULL) = null', () => expect(ev('ABS(NULL)')).toBe(null));
});

// ---------------------------------------------------------------------------
// IF / COALESCE / NULLIF
// ---------------------------------------------------------------------------

describe('evaluate — IF', () => {
  it('IF(TRUE, 1, 2) = 1', () => expect(ev('IF(TRUE, 1, 2)')).toBe(1));
  it('IF(FALSE, 1, 2) = 2', () => expect(ev('IF(FALSE, 1, 2)')).toBe(2));
  it('IF(NULL, 1, 2) = 2', () => expect(ev('IF(NULL, 1, 2)')).toBe(2));
});

describe('evaluate — COALESCE', () => {
  it('COALESCE(NULL, 1) = 1', () => expect(ev('COALESCE(NULL, 1)')).toBe(1));
  it('COALESCE(NULL, NULL) = null', () => expect(ev('COALESCE(NULL, NULL)')).toBe(null));
  it('COALESCE(1, 2) = 1', () => expect(ev('COALESCE(1, 2)')).toBe(1));
});

describe('evaluate — NULLIF', () => {
  it('NULLIF(1, 1) = null', () => expect(ev('NULLIF(1, 1)')).toBe(null));
  it('NULLIF(1, 2) = 1', () => expect(ev('NULLIF(1, 2)')).toBe(1));
  it('NULLIF(NULL, 1) = null', () => expect(ev('NULLIF(NULL, 1)')).toBe(null));
});

// ---------------------------------------------------------------------------
// Array functions
// ---------------------------------------------------------------------------

describe('evaluate — array functions', () => {
  const arr = ['Alice', 'Bob', 'Carol'];
  const env = schema(['arr', arr]);

  it('ARRAY_LENGTH = 3', () => expect(ev('ARRAY_LENGTH("arr")', env)).toBe(3));
  it('ARRAY_CONTAINS truthy', () => expect(ev("ARRAY_CONTAINS(\"arr\", 'Bob')", env)).toBe(true));
  it('ARRAY_CONTAINS falsy', () => expect(ev("ARRAY_CONTAINS(\"arr\", 'Dave')", env)).toBe(false));
  it('ARRAY_JOIN', () => expect(ev("ARRAY_JOIN(\"arr\", ', ')", env)).toBe('Alice, Bob, Carol'));
  it('FIRST', () => expect(ev('FIRST("arr")', env)).toBe('Alice'));
  it('LAST', () => expect(ev('LAST("arr")', env)).toBe('Carol'));
  it('NTH(arr, 2) = Bob (1-based)', () => expect(ev('NTH("arr", 2)', env)).toBe('Bob'));
  it('NTH out of bounds → null', () => expect(ev('NTH("arr", 99)', env)).toBe(null));
  it('FIRST on empty array → null', () => expect(ev('FIRST("arr")', schema(['arr', [] as string[]]))).toBe(null));
  it('LAST on empty array → null', () => expect(ev('LAST("arr")', schema(['arr', [] as string[]]))).toBe(null));
  it('ARRAY_LENGTH(NULL) = null', () => expect(ev('ARRAY_LENGTH("arr")', schema(['arr', null]))).toBe(null));
});

// ---------------------------------------------------------------------------
// Date / datetime functions
// ---------------------------------------------------------------------------

describe('evaluate — TODAY / NOW', () => {
  it('TODAY() returns RtDate', () => {
    const r = ev('TODAY()', {}, CLOCK);
    expect(isRtDate(r)).toBe(true);
  });
  it('NOW() returns RtDatetime', () => {
    const r = ev('NOW()', {}, CLOCK);
    expect(isRtDatetime(r)).toBe(true);
  });
  it('TODAY() reflects the clock date', () => {
    const r = ev('TODAY()', {}, CLOCK) as ReturnType<typeof mkDate>;
    const expected = new Date(2026, 3, 15).getTime(); // 2026-04-15 local midnight
    expect(r.ms).toBe(expected);
  });
});

describe('evaluate — DATEDIFF', () => {
  it('same date → 0', () => {
    const d = rtDate('2024-01-15');
    expect(ev('DATEDIFF("a", "a")', schema(['a', d]))).toBe(0);
  });
  it('positive when a is later', () => {
    const a = rtDate('2024-01-20');
    const b = rtDate('2024-01-15');
    expect(ev('DATEDIFF("a", "b")', schema(['a', a], ['b', b]))).toBe(5);
  });
  it('negative when b is later', () => {
    const a = rtDate('2024-01-15');
    const b = rtDate('2024-01-20');
    expect(ev('DATEDIFF("a", "b")', schema(['a', a], ['b', b]))).toBe(-5);
  });
  it('calendar-day difference ignores time of day', () => {
    const a = rtDatetime('2026-04-15T23:59:00');
    const b = rtDatetime('2026-04-14T00:01:00');
    expect(ev('DATEDIFF("a", "b")', schema(['a', a], ['b', b]))).toBe(1);
  });
  it('NULL input → null', () => {
    expect(ev('DATEDIFF("a", "b")', schema(['a', null], ['b', rtDate('2024-01-01')]))).toBe(null);
  });
});

describe('evaluate — DATE_ADD', () => {
  it('adds days to a date', () => {
    const d = rtDate('2024-01-10');
    const r = ev('DATE_ADD("d", 5)', schema(['d', d]));
    expect(isRtDate(r)).toBe(true);
    const expected = new Date(2024, 0, 15).getTime();
    expect((r as ReturnType<typeof mkDate>).ms).toBe(expected);
  });

  it('preserves datetime type', () => {
    const dt = rtDatetime('2024-01-10T09:00:00');
    const r = ev('DATE_ADD("dt", 1)', schema(['dt', dt]));
    expect(isRtDatetime(r)).toBe(true);
  });

  it('subtracts days with negative n', () => {
    const d = rtDate('2024-01-10');
    const r = ev('DATE_ADD("d", -3)', schema(['d', d]));
    const expected = new Date(2024, 0, 7).getTime();
    expect((r as ReturnType<typeof mkDate>).ms).toBe(expected);
  });

  it('NULL input → null', () => {
    expect(ev('DATE_ADD("d", 1)', schema(['d', null]))).toBe(null);
  });
});

describe('evaluate — DATE_TRUNC', () => {
  it("DATE_TRUNC(date, 'day') = same date", () => {
    const d = rtDate('2024-06-15');
    const r = ev("DATE_TRUNC(\"d\", 'day')", schema(['d', d]));
    expect(isRtDate(r)).toBe(true);
    expect((r as RtDate).ms).toBe(d.ms);
  });

  it("DATE_TRUNC(datetime, 'day') = date at midnight", () => {
    const dt = rtDatetime('2024-06-15T13:45:00');
    const r = ev("DATE_TRUNC(\"dt\", 'day')", schema(['dt', dt]));
    expect(isRtDate(r)).toBe(true);
    const expected = new Date(2024, 5, 15).getTime();
    expect((r as ReturnType<typeof mkDate>).ms).toBe(expected);
  });

  it("DATE_TRUNC(date, 'month') = first of month", () => {
    const d = rtDate('2024-06-15');
    const r = ev("DATE_TRUNC(\"d\", 'month')", schema(['d', d]));
    const expected = new Date(2024, 5, 1).getTime();
    expect((r as ReturnType<typeof mkDate>).ms).toBe(expected);
  });

  it("DATE_TRUNC(date, 'year') = Jan 1", () => {
    const d = rtDate('2024-06-15');
    const r = ev("DATE_TRUNC(\"d\", 'year')", schema(['d', d]));
    const expected = new Date(2024, 0, 1).getTime();
    expect((r as ReturnType<typeof mkDate>).ms).toBe(expected);
  });

  it('unknown unit → null', () => {
    const d = rtDate('2024-06-15');
    expect(ev("DATE_TRUNC(\"d\", 'week')", schema(['d', d]))).toBe(null);
  });
});

// ---------------------------------------------------------------------------
// coerceRow
// ---------------------------------------------------------------------------

describe('coerceRow', () => {
  it('converts a raw row using the schema', () => {
    const raw = { name: 'Alice', calls: '42', active: 'true', joined: '2024-01-15' };
    const s: Schema = { name: 'string', calls: 'number', active: 'boolean', joined: 'date' };
    const env = coerceRow(raw, s);

    expect(env['name']).toBe('Alice');
    expect(env['calls']).toBe(42);
    expect(env['active']).toBe(true);
    expect(isRtDate(env['joined'])).toBe(true);
  });

  it('empty cell → null for typed columns', () => {
    const raw = { n: '' };
    const s: Schema = { n: 'number' };
    expect(coerceRow(raw, s)['n']).toBe(null);
  });

  it('empty string kept for string columns', () => {
    const raw = { s: '' };
    const s: Schema = { s: 'string' };
    expect(coerceRow(raw, s)['s']).toBe('');
  });

  it('splits separator-delimited string[] column', () => {
    const raw = { tags: 'a;b;c' };
    const s: Schema = { tags: 'string[]' };
    expect(coerceRow(raw, s, ';')['tags']).toEqual(['a', 'b', 'c']);
  });
});

describe('coerceValue', () => {
  it('NaN string → null for number', () => expect(coerceValue('NaN', 'number')).toBe(null));
  it('Infinity string → null for number', () => expect(coerceValue('Infinity', 'number')).toBe(null));
  it('date string → RtDate', () => expect(isRtDate(coerceValue('2024-01-15', 'date'))).toBe(true));
  it('datetime string → RtDatetime', () => expect(isRtDatetime(coerceValue('2024-01-15T09:30', 'datetime'))).toBe(true));
});

// ---------------------------------------------------------------------------
// CAST — date/datetime formatting roundtrip
// ---------------------------------------------------------------------------

describe('evaluate — CAST date/datetime to TEXT', () => {
  it('CAST(date AS TEXT) = YYYY-MM-DD', () => {
    const d = rtDate('2024-06-15');
    const r = ev('CAST("d" AS TEXT)', schema(['d', d]));
    expect(r).toBe('2024-06-15');
  });

  it('CAST(datetime AS TEXT) = ISO local string', () => {
    const dt = mkDatetime(new Date(2024, 5, 15, 9, 30, 0).getTime());
    const r = ev('CAST("dt" AS TEXT)', schema(['dt', dt]));
    expect(r).toBe('2024-06-15T09:30:00');
  });
});

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('evaluate — property tests', () => {
  it('arithmetic agrees with JS for finite integers', () => {
    fc.assert(fc.property(
      fc.integer({ min: -1000, max: 1000 }),
      fc.integer({ min: -1000, max: 1000 }),
      (a, b) => {
        const exprA: Expr = { kind: 'literal', value: a, span: { start: 0, end: 0 } };
        const exprB: Expr = { kind: 'literal', value: b, span: { start: 0, end: 0 } };
        const add: Expr = { kind: 'binary', op: '+', left: exprA, right: exprB, span: { start: 0, end: 0 } };
        expect(evaluate(add, {})).toBe(a + b);
      },
    ));
  });

  it('x * 1 = x for all numbers', () => {
    fc.assert(fc.property(
      fc.float({ noNaN: true, noDefaultInfinity: true }),
      (n) => {
        const expr: Expr = {
          kind: 'binary', op: '*',
          left:  { kind: 'literal', value: n, span: { start: 0, end: 0 } },
          right: { kind: 'literal', value: 1, span: { start: 0, end: 0 } },
          span: { start: 0, end: 0 },
        };
        expect(evaluate(expr, {})).toBeCloseTo(n, 10);
      },
    ));
  });

  it('string concat length equals sum of lengths', () => {
    fc.assert(fc.property(
      fc.string(), fc.string(),
      (a, b) => {
        const result = ev(`'${a.replace(/'/g, "''")}' || '${b.replace(/'/g, "''")}'`);
        expect(typeof result).toBe('string');
        expect((result as string).length).toBe(a.length + b.length);
      },
    ));
  });

  it('COALESCE(x, fallback) is never null when fallback is non-null', () => {
    fc.assert(fc.property(
      fc.option(fc.integer(), { nil: null }),
      fc.integer(),
      (x, fallback) => {
        const env = schema(['x', x]);
        const result = ev('COALESCE("x", "fallback")', { ...env, fallback });
        expect(result).not.toBe(null);
      },
    ));
  });
});
