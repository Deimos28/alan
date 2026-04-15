import { describe, it, expect } from 'vitest';
import { typecheck } from './typecheck.js';
import { parse } from './parser.js';
import type { Expr } from './ast.js';
import type { ExprType, Schema } from './types.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Build a schema from a name→type map.
function schema(...pairs: Array<[string, ExprType]>): Schema {
  return Object.fromEntries(pairs);
}

// Typecheck a parsed expression string and return the result.
function tc(src: string, sch: Schema = {}): ReturnType<typeof typecheck> {
  return typecheck(parse(src), sch);
}

// Expect success: no errors, specific return type.
function expectOk(src: string, expectedType: ExprType, sch: Schema = {}): void {
  const result = tc(src, sch);
  expect(result.errors, `errors for: ${src}`).toEqual([]);
  expect(result.type, `type for: ${src}`).toBe(expectedType);
}

// Expect at least one error whose message includes the given substring.
function expectError(src: string, msgSubstr: string, sch: Schema = {}): void {
  const result = tc(src, sch);
  expect(result.errors.length, `expected errors for: ${src}`).toBeGreaterThan(0);
  const found = result.errors.some(e => e.message.includes(msgSubstr));
  expect(found, `error message should include "${msgSubstr}" in: ${JSON.stringify(result.errors)}`).toBe(true);
}

// Expect a suggestion for the first error.
function expectSuggestion(src: string, substr: string, sch: Schema = {}): void {
  const result = tc(src, sch);
  expect(result.errors.length, `expected errors for: ${src}`).toBeGreaterThan(0);
  const sug = result.errors[0].suggestion;
  expect(sug, `expected suggestion containing "${substr}"`).toBeDefined();
  expect(sug).toContain(substr);
}

// ---------------------------------------------------------------------------
// Literals
// ---------------------------------------------------------------------------

describe('typecheck — literals', () => {
  it('string literal', () => expectOk("'hello'", 'string'));
  it('number literal', () => expectOk('42', 'number'));
  it('boolean TRUE', () => expectOk('TRUE', 'boolean'));
  it('boolean FALSE', () => expectOk('FALSE', 'boolean'));
  it('NULL literal returns null type', () => expectOk('NULL', 'null'));
});

// ---------------------------------------------------------------------------
// Column references
// ---------------------------------------------------------------------------

describe('typecheck — column refs', () => {
  it('resolves a known column', () => {
    expectOk('"name"', 'string', schema(['name', 'string']));
  });

  it('resolves a number column', () => {
    expectOk('"calls"', 'number', schema(['calls', 'number']));
  });

  it('errors on unknown column', () => {
    expectError('"xyz"', "Unknown column 'xyz'");
  });

  it('unknown column returns unknown type', () => {
    const result = tc('"xyz"');
    expect(result.type).toBe('unknown');
  });

  it('unknown-type column does not cascade errors in addition', () => {
    const result = tc('"bad" + 1', schema(['bad', 'unknown']));
    // The unknown column suppresses the type check — should produce no errors.
    expect(result.errors).toEqual([]);
    expect(result.type).toBe('number');
  });
});

// ---------------------------------------------------------------------------
// Arithmetic
// ---------------------------------------------------------------------------

describe('typecheck — arithmetic', () => {
  it('number + number = number', () => expectOk('1 + 2', 'number'));
  it('number - number = number', () => expectOk('10 - 3', 'number'));
  it('number * number = number', () => expectOk('4 * 5', 'number'));
  it('number / number = number', () => expectOk('8 / 2', 'number'));
  it('number % number = number', () => expectOk('7 % 3', 'number'));

  it('errors on string + number', () => {
    expectError('"name" + 1', "'+' expects numbers", schema(['name', 'string']));
  });

  it('suggests concat for string + string', () => {
    expectSuggestion('"a" + "b"', 'CONCAT', schema(['a', 'string'], ['b', 'string']));
  });

  it('NULL is silent in arithmetic', () => expectOk('NULL + 1', 'number'));

  it('unary minus on number', () => expectOk('-42', 'number'));
  it('unary minus errors on string', () => {
    expectError('-"name"', "Unary '-' expects a number", schema(['name', 'string']));
  });
});

// ---------------------------------------------------------------------------
// String concat (||)
// ---------------------------------------------------------------------------

describe('typecheck — string concat', () => {
  it("string || string = string", () => {
    expectOk('"a" || "b"', 'string', schema(['a', 'string'], ['b', 'string']));
  });

  it('errors on number || string', () => {
    expectError('1 || "x"', "'||' expects strings", schema(['x', 'string']));
  });

  it('suggests cast for number || string', () => {
    expectSuggestion('1 || "x"', 'CAST', schema(['x', 'string']));
  });
});

// ---------------------------------------------------------------------------
// Boolean logic
// ---------------------------------------------------------------------------

describe('typecheck — boolean logic', () => {
  it('boolean AND boolean = boolean', () => expectOk('TRUE AND FALSE', 'boolean'));
  it('boolean OR boolean = boolean', () => expectOk('TRUE OR NULL', 'boolean'));
  it('NOT boolean = boolean', () => expectOk('NOT TRUE', 'boolean'));

  it('errors on number AND boolean', () => {
    expectError('1 AND TRUE', "'AND' expects booleans");
  });

  it('NOT on number is an error', () => {
    expectError('NOT 42', 'NOT expects a boolean');
  });
});

// ---------------------------------------------------------------------------
// Comparisons
// ---------------------------------------------------------------------------

describe('typecheck — comparisons', () => {
  it('number = number', () => expectOk('1 = 1', 'boolean'));
  it('string = string', () => {
    expectOk('"a" = "b"', 'boolean', schema(['a', 'string'], ['b', 'string']));
  });
  it('boolean = boolean', () => expectOk('TRUE = FALSE', 'boolean'));
  it('date = date', () => {
    expectOk('"d1" = "d2"', 'boolean', schema(['d1', 'date'], ['d2', 'date']));
  });

  it('date = datetime is allowed (implicit coercion)', () => {
    expectOk('"d" = "dt"', 'boolean', schema(['d', 'date'], ['dt', 'datetime']));
  });

  it('number < number', () => expectOk('1 < 2', 'boolean'));
  it('string >= string', () => {
    expectOk('"a" >= "b"', 'boolean', schema(['a', 'string'], ['b', 'string']));
  });

  it('errors on number = string', () => {
    expectError('"n" = "s"', 'different types', schema(['n', 'number'], ['s', 'string']));
  });

  it('errors on array = array', () => {
    expectError('"a" = "b"', 'does not support', schema(['a', 'string[]'], ['b', 'string[]']));
  });

  it('errors on boolean < boolean (order comparison)', () => {
    expectError('TRUE < FALSE', 'does not support');
  });
});

// ---------------------------------------------------------------------------
// IS NULL / IS NOT NULL
// ---------------------------------------------------------------------------

describe('typecheck — IS NULL', () => {
  it('col IS NULL = boolean', () => {
    expectOk('"x" IS NULL', 'boolean', schema(['x', 'string']));
  });
  it('col IS NOT NULL = boolean', () => {
    expectOk('"x" IS NOT NULL', 'boolean', schema(['x', 'number']));
  });
  it('any type works with IS NULL', () => {
    expectOk('"arr" IS NULL', 'boolean', schema(['arr', 'string[]']));
  });
});

// ---------------------------------------------------------------------------
// LIKE / NOT LIKE
// ---------------------------------------------------------------------------

describe('typecheck — LIKE', () => {
  it('string LIKE string = boolean', () => {
    expectOk('"name" LIKE \'%alice%\'', 'boolean', schema(['name', 'string']));
  });
  it('string NOT LIKE string = boolean', () => {
    expectOk('"name" NOT LIKE \'%bob%\'', 'boolean', schema(['name', 'string']));
  });
  it('errors on number LIKE string', () => {
    expectError('"n" LIKE \'%\'', 'LIKE subject must be string', schema(['n', 'number']));
  });
});

// ---------------------------------------------------------------------------
// CAST
// ---------------------------------------------------------------------------

describe('typecheck — CAST', () => {
  it('CAST(string AS NUMBER) = number', () => {
    expectOk("CAST('42' AS NUMBER)", 'number');
  });
  it('CAST(number AS TEXT) = string', () => {
    expectOk('CAST(42 AS TEXT)', 'string');
  });
  it('CAST(string AS DATE) = date', () => {
    expectOk("CAST('2024-01-01' AS DATE)", 'date');
  });
  it('CAST(string AS DATETIME) = datetime', () => {
    expectOk("CAST('2024-01-01T00:00' AS DATETIME)", 'datetime');
  });
  it('CAST(string AS BOOLEAN) = boolean', () => {
    expectOk("CAST('true' AS BOOLEAN)", 'boolean');
  });
  it('walks the operand for column errors', () => {
    expectError('CAST("missing" AS NUMBER)', "Unknown column 'missing'");
  });
});

// ---------------------------------------------------------------------------
// CASE WHEN
// ---------------------------------------------------------------------------

describe('typecheck — CASE WHEN', () => {
  it('all string branches = string', () => {
    expectOk("CASE WHEN TRUE THEN 'a' ELSE 'b' END", 'string');
  });

  it('all number branches = number', () => {
    expectOk('CASE WHEN TRUE THEN 1 ELSE 2 END', 'number');
  });

  it('NULL branch is compatible with any type', () => {
    expectOk("CASE WHEN TRUE THEN 'x' ELSE NULL END", 'string');
  });

  it('errors on mixed-type branches', () => {
    expectError("CASE WHEN TRUE THEN 1 ELSE 'x' END", 'different types');
  });

  it('non-boolean condition is an error', () => {
    expectError("CASE WHEN 1 THEN 'a' END", 'WHEN condition must be boolean');
  });
});

// ---------------------------------------------------------------------------
// String functions
// ---------------------------------------------------------------------------

describe('typecheck — string functions', () => {
  it('UPPER(string) = string', () => {
    expectOk("UPPER('hello')", 'string');
  });
  it('LOWER(string) = string', () => {
    expectOk("LOWER('hello')", 'string');
  });
  it('TRIM(string) = string', () => {
    expectOk("TRIM(' x ')", 'string');
  });
  it('LENGTH(string) = number', () => {
    expectOk("LENGTH('abc')", 'number');
  });
  it('CONCAT(string, string) = string', () => {
    expectOk("CONCAT('a', 'b')", 'string');
  });
  it('CONCAT variadic', () => {
    expectOk("CONCAT('a', 'b', 'c', 'd')", 'string');
  });
  it('errors on CONCAT with number arg', () => {
    expectError('CONCAT(1, 2)', 'CONCAT() expects string');
  });
  it('REPLACE(string, string, string) = string', () => {
    expectOk("REPLACE('hello', 'e', 'a')", 'string');
  });
  it('SUBSTR(string, number) = string', () => {
    expectOk("SUBSTR('hello', 2)", 'string');
  });
  it('SUBSTR(string, number, number) = string', () => {
    expectOk("SUBSTR('hello', 2, 3)", 'string');
  });
  it('SPLIT(string, string) = string[]', () => {
    expectOk("SPLIT('a;b', ';')", 'string[]');
  });
  it('errors on SPLIT with wrong arg types', () => {
    expectError('SPLIT(1, 2)', 'must be string');
  });
});

// ---------------------------------------------------------------------------
// Numeric functions
// ---------------------------------------------------------------------------

describe('typecheck — numeric functions', () => {
  it('ABS(number) = number', () => expectOk('ABS(-1)', 'number'));
  it('FLOOR(number) = number', () => expectOk('FLOOR(3.7)', 'number'));
  it('CEIL(number) = number', () => expectOk('CEIL(3.2)', 'number'));
  it('ROUND(number) = number', () => expectOk('ROUND(3.14)', 'number'));
  it('ROUND(number, number) = number', () => expectOk('ROUND(3.14, 2)', 'number'));
  it('errors on ABS with string', () => {
    expectError("ABS('x')", 'must be number');
  });
});

// ---------------------------------------------------------------------------
// IF / COALESCE / NULLIF
// ---------------------------------------------------------------------------

describe('typecheck — IF / COALESCE / NULLIF', () => {
  it('IF(boolean, number, number) = number', () => expectOk('IF(TRUE, 1, 2)', 'number'));
  it('IF(boolean, string, NULL) = string', () => expectOk("IF(TRUE, 'x', NULL)", 'string'));
  it('errors on IF with non-boolean condition', () => {
    expectError("IF(1, 'a', 'b')", 'condition must be boolean');
  });
  it('errors on IF with mismatched branches', () => {
    expectError("IF(TRUE, 1, 'x')", 'different types');
  });

  it('COALESCE(string, string) = string', () => {
    expectOk("COALESCE('a', 'b')", 'string');
  });
  it('COALESCE(NULL, number) = number', () => {
    expectOk('COALESCE(NULL, 42)', 'number');
  });
  it('errors on COALESCE with mixed types', () => {
    expectError("COALESCE('x', 42)", 'incompatible types');
  });

  it('NULLIF(number, number) = number', () => expectOk('NULLIF(1, 2)', 'number'));
  it('errors on NULLIF with mixed types', () => {
    expectError("NULLIF(1, 'x')", 'same type');
  });
  it('errors on NULLIF with arrays', () => {
    expectError('NULLIF("a", "b")', 'NULLIF() does not support arrays', schema(['a', 'string[]'], ['b', 'string[]']));
  });
});

// ---------------------------------------------------------------------------
// Array functions
// ---------------------------------------------------------------------------

describe('typecheck — array functions', () => {
  const sch = schema(['arr', 'string[]']);

  it('ARRAY_LENGTH(string[]) = number', () => {
    expectOk('ARRAY_LENGTH("arr")', 'number', sch);
  });
  it('ARRAY_JOIN(string[], string) = string', () => {
    expectOk("ARRAY_JOIN(\"arr\", ',')", 'string', sch);
  });
  it('FIRST(string[]) = string', () => {
    expectOk('FIRST("arr")', 'string', sch);
  });
  it('LAST(string[]) = string', () => {
    expectOk('LAST("arr")', 'string', sch);
  });
  it('NTH(string[], number) = string', () => {
    expectOk('NTH("arr", 2)', 'string', sch);
  });
  it('ARRAY_CONTAINS(string[], string) = boolean', () => {
    expectOk("ARRAY_CONTAINS(\"arr\", 'x')", 'boolean', sch);
  });

  it('errors on ARRAY_CONTAINS with non-array first arg', () => {
    expectError("ARRAY_CONTAINS(\"name\", 'x')", 'must be string[]', schema(['name', 'string']));
  });

  it('suggests SPLIT in ARRAY_CONTAINS error', () => {
    expectSuggestion("ARRAY_CONTAINS(\"name\", 'x')", 'SPLIT', schema(['name', 'string']));
  });
});

// ---------------------------------------------------------------------------
// Date / datetime functions
// ---------------------------------------------------------------------------

describe('typecheck — date functions', () => {
  it('TODAY() = date', () => expectOk('TODAY()', 'date'));
  it('NOW() = datetime', () => expectOk('NOW()', 'datetime'));

  it('DATEDIFF(date, date) = number', () => {
    expectOk('DATEDIFF("a", "b")', 'number', schema(['a', 'date'], ['b', 'date']));
  });
  it('DATEDIFF(datetime, datetime) = number', () => {
    expectOk('DATEDIFF("a", "b")', 'number', schema(['a', 'datetime'], ['b', 'datetime']));
  });
  it('DATEDIFF(date, datetime) is a type error', () => {
    expectError('DATEDIFF("a", "b")', 'same type', schema(['a', 'date'], ['b', 'datetime']));
  });
  it('DATEDIFF error suggests CAST', () => {
    expectSuggestion('DATEDIFF("a", "b")', 'CAST', schema(['a', 'date'], ['b', 'datetime']));
  });

  it('DATE_ADD(date, number) = date', () => {
    expectOk('DATE_ADD("d", 7)', 'date', schema(['d', 'date']));
  });
  it('DATE_ADD(datetime, number) = datetime', () => {
    expectOk('DATE_ADD("dt", 1)', 'datetime', schema(['dt', 'datetime']));
  });
  it('DATE_ADD errors on non-number offset', () => {
    expectError("DATE_ADD(\"d\", 'x')", 'must be number', schema(['d', 'date']));
  });

  it('DATE_TRUNC(date, string) = date', () => {
    expectOk("DATE_TRUNC(\"d\", 'month')", 'date', schema(['d', 'date']));
  });
  it('DATE_TRUNC(datetime, string) = date', () => {
    expectOk("DATE_TRUNC(\"dt\", 'day')", 'date', schema(['dt', 'datetime']));
  });
});

// ---------------------------------------------------------------------------
// Unknown function
// ---------------------------------------------------------------------------

describe('typecheck — unknown function', () => {
  it('errors on an unknown function name', () => {
    expectError('FOOBAR(1)', "Unknown function 'FOOBAR'");
  });
});

// ---------------------------------------------------------------------------
// Span preservation
// ---------------------------------------------------------------------------

describe('typecheck — error spans', () => {
  it('unknown column error span covers the column ref', () => {
    const expr: Expr = {
      kind: 'column',
      name: 'missing',
      span: { start: 5, end: 12 },
    };
    const result = typecheck(expr, {});
    expect(result.errors[0].span).toEqual({ start: 5, end: 12 });
  });
});

// ---------------------------------------------------------------------------
// Formatting rule return type contracts (§5.7)
// ---------------------------------------------------------------------------

describe('typecheck — formatting contracts', () => {
  it('colour rule returning string is fine', () => {
    expectOk("CASE WHEN TRUE THEN '#ff0000' ELSE NULL END", 'string');
  });

  it('visibility rule returning boolean is fine', () => {
    expectOk('"calls" > 0', 'boolean', schema(['calls', 'number']));
  });

  it('size rule returning number is fine', () => {
    expectOk('"calls" * 2', 'number', schema(['calls', 'number']));
  });

  it('colour rule returning number is a detectable type', () => {
    // The UI can check result.type === 'number' to flag the mismatch.
    const result = tc('"calls" + 1', schema(['calls', 'number']));
    expect(result.type).toBe('number');
    expect(result.errors).toEqual([]);
  });
});
