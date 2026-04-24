import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { parse, ParseError } from './parser.js';
import { unparse, stripSpans } from './unparse.js';
import type { Expr, BinaryOpKind, TypeName } from './ast.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Parse and strip spans for concise structural comparison. */
function p(input: string): Expr { return stripSpans(parse(input)); }

const S = { start: 0, end: 0 };

function lit(value: string | number | boolean | null): Expr {
  return { kind: 'literal', value, span: S };
}
function col(name: string): Expr {
  return { kind: 'column', name, span: S };
}
function bin(op: BinaryOpKind, left: Expr, right: Expr): Expr {
  return { kind: 'binary', op, left, right, span: S };
}
function unary(op: 'NOT' | '-', operand: Expr): Expr {
  return { kind: 'unary', op, operand, span: S };
}
function isNull(operand: Expr, negated = false): Expr {
  return { kind: 'isnull', negated, operand, span: S };
}
function like(subject: Expr, pattern: Expr, negated = false): Expr {
  return { kind: 'like', negated, subject, pattern, span: S };
}
function call(name: string, ...args: Expr[]): Expr {
  return { kind: 'call', name, args, span: S };
}
function cast(operand: Expr, targetType: TypeName): Expr {
  return { kind: 'cast', operand, targetType, span: S };
}
function caseWhen(
  whens: Array<[Expr, Expr]>,
  else_: Expr | null = null,
): Expr {
  return { kind: 'case', whens: whens.map(([condition, result]) => ({ condition, result })), else_, span: S };
}

// ---------------------------------------------------------------------------
// Literals
// ---------------------------------------------------------------------------

describe('literals', () => {
  it('parses an integer', () => {
    expect(p('42')).toEqual(lit(42));
  });

  it('parses a decimal number', () => {
    expect(p('3.14')).toEqual(lit(3.14));
  });

  it('parses scientific notation', () => {
    expect(p('1e3')).toEqual(lit(1000));
  });

  it('parses TRUE', () => {
    expect(p('TRUE')).toEqual(lit(true));
  });

  it('parses FALSE (case-insensitive)', () => {
    expect(p('false')).toEqual(lit(false));
  });

  it('parses NULL', () => {
    expect(p('NULL')).toEqual(lit(null));
  });

  it('parses a simple string', () => {
    expect(p("'hello'")).toEqual(lit('hello'));
  });

  it("parses a string with '' as an escaped single-quote", () => {
    expect(p("'it''s'")).toEqual(lit("it's"));
  });

  it('parses an empty string', () => {
    expect(p("''")).toEqual(lit(''));
  });
});

// ---------------------------------------------------------------------------
// Column references
// ---------------------------------------------------------------------------

describe('column references', () => {
  it('parses a bare identifier', () => {
    expect(p('calls')).toEqual(col('calls'));
  });

  it('parses a quoted identifier', () => {
    expect(p('"Lines of Code"')).toEqual(col('Lines of Code'));
  });

  it('parses a quoted identifier with a leading digit', () => {
    expect(p('"2024_calls"')).toEqual(col('2024_calls'));
  });

  it('parses a quoted identifier with a hyphen', () => {
    expect(p('"team-name"')).toEqual(col('team-name'));
  });

  it('parses "" as an escaped double-quote inside a quoted identifier', () => {
    expect(p('"col""x"')).toEqual(col('col"x'));
  });

  it('parses a keyword as a column when quoted', () => {
    expect(p('"NULL"')).toEqual(col('NULL'));
    expect(p('"CASE"')).toEqual(col('CASE'));
  });

  it('throws when a reserved keyword is used as a bare identifier', () => {
    expect(() => parse('AND')).toThrow(ParseError);
    expect(() => parse('WHEN')).toThrow(ParseError);
    expect(() => parse('ELSE')).toThrow(ParseError);
    expect(() => parse('AS')).toThrow(ParseError);
  });

  // Edge-context dotted identifiers (Phase 5). a.owner / b.@is_leaf /
  // a.SUM parse as single IDENT tokens whose `.name` contains a dot.
  describe('dotted identifiers (edge context)', () => {
    it('parses a.owner as a single column reference', () => {
      expect(p('a.owner')).toEqual(col('a.owner'));
    });

    it('parses b.team_name with underscore in the segment', () => {
      expect(p('b.team_name')).toEqual(col('b.team_name'));
    });

    it('parses a.@is_leaf (dotted @-prefixed system var)', () => {
      expect(p('a.@is_leaf')).toEqual(col('a.@is_leaf'));
    });

    it('parses b.@depth in a comparison', () => {
      // The left side is a dotted column, the right side a number literal.
      expect(p('b.@depth > 0')).toEqual(bin('>', col('b.@depth'), lit(0)));
    });

    it('parses a.SUM(calls) as a call expression with dotted function name', () => {
      // Prefix casing is preserved; the last segment is uppercased so the
      // built-in function dispatcher can match case-insensitively.
      expect(p('a.SUM(calls)')).toEqual(call('a.SUM', col('calls')));
      expect(p('a.sum(calls)')).toEqual(call('a.SUM', col('calls')));
    });

    it('does not consume a trailing dot if the next char is not identifier-like', () => {
      // "a." followed by space — the '.' must not be absorbed into the
      // identifier. The remaining '.' then becomes an unexpected character.
      expect(() => parse('a. owner')).toThrow(ParseError);
    });

    it('still parses a decimal number (leading digit takes the number branch)', () => {
      const ast = parse('1.5') as { kind: string; value: number };
      expect(ast.kind).toBe('literal');
      expect(ast.value).toBe(1.5);
    });

    it('a.owner = b.owner parses as a binary comparison of two dotted columns', () => {
      expect(p('a.owner = b.owner')).toEqual(bin('=', col('a.owner'), col('b.owner')));
    });
  });
});

// ---------------------------------------------------------------------------
// Arithmetic — precedence and associativity
// ---------------------------------------------------------------------------

describe('arithmetic', () => {
  it('parses addition', () => {
    expect(p('a + b')).toEqual(bin('+', col('a'), col('b')));
  });

  it('parses subtraction', () => {
    expect(p('a - b')).toEqual(bin('-', col('a'), col('b')));
  });

  it('parses multiplication', () => {
    expect(p('a * b')).toEqual(bin('*', col('a'), col('b')));
  });

  it('parses division', () => {
    expect(p('a / b')).toEqual(bin('/', col('a'), col('b')));
  });

  it('parses modulo', () => {
    expect(p('a % b')).toEqual(bin('%', col('a'), col('b')));
  });

  it('* binds tighter than +', () => {
    // a + b * c  →  a + (b * c)
    expect(p('a + b * c')).toEqual(
      bin('+', col('a'), bin('*', col('b'), col('c'))),
    );
  });

  it('* binds tighter than -', () => {
    // a - b * c  →  a - (b * c)
    expect(p('a - b * c')).toEqual(
      bin('-', col('a'), bin('*', col('b'), col('c'))),
    );
  });

  it('addition is left-associative', () => {
    // a + b + c  →  (a + b) + c
    expect(p('a + b + c')).toEqual(
      bin('+', bin('+', col('a'), col('b')), col('c')),
    );
  });

  it('parentheses override precedence', () => {
    // (a + b) * c
    expect(p('(a + b) * c')).toEqual(
      bin('*', bin('+', col('a'), col('b')), col('c')),
    );
  });

  it('parses unary minus', () => {
    expect(p('-a')).toEqual(unary('-', col('a')));
  });

  it('unary minus binds tighter than multiplication', () => {
    // -a * b  →  (-a) * b
    expect(p('-a * b')).toEqual(bin('*', unary('-', col('a')), col('b')));
  });

  it('parses string concat ||', () => {
    expect(p("a || ' ' || b")).toEqual(
      bin('||', bin('||', col('a'), lit(' ')), col('b')),
    );
  });

  it('|| binds tighter than comparison', () => {
    expect(p("a || b = 'x'")).toEqual(
      bin('=', bin('||', col('a'), col('b')), lit('x')),
    );
  });
});

// ---------------------------------------------------------------------------
// Comparisons
// ---------------------------------------------------------------------------

describe('comparisons', () => {
  it.each([
    ['=',  '='],
    ['!=', '!='],
    ['<>', '!='],  // <> normalises to !=
    ['<',  '<'],
    ['>',  '>'],
    ['<=', '<='],
    ['>=', '>='],
  ] as [string, BinaryOpKind][])('parses %s as %s', (op, expected) => {
    expect(p(`a ${op} b`)).toEqual(bin(expected, col('a'), col('b')));
  });

  it('parses IS NULL', () => {
    expect(p('a IS NULL')).toEqual(isNull(col('a'), false));
  });

  it('parses IS NOT NULL', () => {
    expect(p('a IS NOT NULL')).toEqual(isNull(col('a'), true));
  });

  it('parses LIKE', () => {
    expect(p("a LIKE '%foo%'")).toEqual(like(col('a'), lit('%foo%'), false));
  });

  it('parses NOT LIKE', () => {
    expect(p("a NOT LIKE '%foo%'")).toEqual(like(col('a'), lit('%foo%'), true));
  });

  it('LIKE accepts an expression as the pattern', () => {
    expect(p("name LIKE '%' || suffix")).toEqual(
      like(col('name'), bin('||', lit('%'), col('suffix')), false),
    );
  });

  it('IS NULL binds tighter than AND', () => {
    // a IS NULL AND b  →  (a IS NULL) AND b
    expect(p('a IS NULL AND b')).toEqual(
      bin('AND', isNull(col('a')), col('b')),
    );
  });
});

// ---------------------------------------------------------------------------
// Boolean logic
// ---------------------------------------------------------------------------

describe('boolean logic', () => {
  it('parses AND', () => {
    expect(p('a AND b')).toEqual(bin('AND', col('a'), col('b')));
  });

  it('parses OR', () => {
    expect(p('a OR b')).toEqual(bin('OR', col('a'), col('b')));
  });

  it('AND binds tighter than OR', () => {
    // a OR b AND c  →  a OR (b AND c)
    expect(p('a OR b AND c')).toEqual(
      bin('OR', col('a'), bin('AND', col('b'), col('c'))),
    );
  });

  it('parses NOT', () => {
    expect(p('NOT a')).toEqual(unary('NOT', col('a')));
  });

  it('NOT binds tighter than AND', () => {
    // NOT a AND b  →  (NOT a) AND b
    expect(p('NOT a AND b')).toEqual(
      bin('AND', unary('NOT', col('a')), col('b')),
    );
  });

  it('NOT a LIKE b parses as NOT (a LIKE b)', () => {
    expect(p("NOT a LIKE '%x'")).toEqual(
      unary('NOT', like(col('a'), lit('%x'))),
    );
  });

  it('case-insensitive keywords', () => {
    expect(p('a and b or c')).toEqual(
      bin('OR', bin('AND', col('a'), col('b')), col('c')),
    );
  });
});

// ---------------------------------------------------------------------------
// Function calls
// ---------------------------------------------------------------------------

describe('function calls', () => {
  it('parses a zero-argument call', () => {
    expect(p('TODAY()')).toEqual(call('TODAY'));
  });

  it('parses a single-argument call', () => {
    expect(p('UPPER(name)')).toEqual(call('UPPER', col('name')));
  });

  it('parses a multi-argument call', () => {
    expect(p("SUBSTR(name, 1, 3)")).toEqual(
      call('SUBSTR', col('name'), lit(1), lit(3)),
    );
  });

  it('normalises function names to uppercase', () => {
    expect(p('upper(name)')).toEqual(call('UPPER', col('name')));
  });

  it('parses nested function calls', () => {
    expect(p("TRIM(UPPER(name))")).toEqual(
      call('TRIM', call('UPPER', col('name'))),
    );
  });

  it('parses SPLIT producing an array', () => {
    expect(p("SPLIT(path, '/')")).toEqual(
      call('SPLIT', col('path'), lit('/')),
    );
  });

  it('parses FIRST / LAST / NTH on arrays', () => {
    expect(p("FIRST(SPLIT(path, '/'))")).toEqual(
      call('FIRST', call('SPLIT', col('path'), lit('/'))),
    );
    expect(p("LAST(SPLIT(path, '/'))")).toEqual(
      call('LAST', call('SPLIT', col('path'), lit('/'))),
    );
    expect(p("NTH(SPLIT(path, '/'), 2)")).toEqual(
      call('NTH', call('SPLIT', col('path'), lit('/')), lit(2)),
    );
  });
});

// ---------------------------------------------------------------------------
// CAST
// ---------------------------------------------------------------------------

describe('CAST', () => {
  it.each(['TEXT', 'NUMBER', 'BOOLEAN', 'DATE', 'DATETIME'] as TypeName[])(
    'parses CAST(expr AS %s)',
    (typeName) => {
      expect(p(`CAST(col AS ${typeName})`)).toEqual(cast(col('col'), typeName));
    },
  );

  it('is case-insensitive for the type name', () => {
    expect(p('CAST(col AS text)')).toEqual(cast(col('col'), 'TEXT'));
  });

  it('throws on an unknown type name', () => {
    expect(() => parse('CAST(col AS INTEGER)')).toThrow(ParseError);
  });
});

// ---------------------------------------------------------------------------
// CASE WHEN
// ---------------------------------------------------------------------------

describe('CASE WHEN — searched form', () => {
  it('parses a single WHEN with ELSE', () => {
    expect(p("CASE WHEN calls > 5 THEN 'hot' ELSE 'cold' END")).toEqual(
      caseWhen(
        [[bin('>', col('calls'), lit(5)), lit('hot')]],
        lit('cold'),
      ),
    );
  });

  it('parses multiple WHEN clauses', () => {
    expect(p("CASE WHEN a THEN 1 WHEN b THEN 2 END")).toEqual(
      caseWhen(
        [[col('a'), lit(1)], [col('b'), lit(2)]],
        null,
      ),
    );
  });

  it('parses without an ELSE clause', () => {
    expect(p("CASE WHEN a THEN 1 END")).toEqual(
      caseWhen([[col('a'), lit(1)]], null),
    );
  });
});

describe('CASE WHEN — simple form (desugaring)', () => {
  it('desugars to searched CASE', () => {
    // CASE owner WHEN 'x' THEN 1 ELSE 0 END
    // → CASE WHEN owner = 'x' THEN 1 ELSE 0 END
    expect(p("CASE owner WHEN 'x' THEN 1 ELSE 0 END")).toEqual(
      caseWhen(
        [[bin('=', col('owner'), lit('x')), lit(1)]],
        lit(0),
      ),
    );
  });

  it('desugars multiple branches', () => {
    expect(p("CASE status WHEN 'a' THEN 1 WHEN 'b' THEN 2 ELSE 0 END")).toEqual(
      caseWhen(
        [
          [bin('=', col('status'), lit('a')), lit(1)],
          [bin('=', col('status'), lit('b')), lit(2)],
        ],
        lit(0),
      ),
    );
  });

  it('throws if CASE has no WHEN clauses', () => {
    expect(() => parse('CASE ELSE 0 END')).toThrow(ParseError);
  });
});

// ---------------------------------------------------------------------------
// Error positions
// ---------------------------------------------------------------------------

describe('error positions', () => {
  it('reports the span of an unexpected token', () => {
    let err: ParseError | null = null;
    try { parse('1 + + 2'); } catch (e) { err = e as ParseError; }
    expect(err).toBeInstanceOf(ParseError);
    // The second + is at position 4.
    expect(err!.span.start).toBe(4);
  });

  it('reports the position of an unterminated string', () => {
    let err: ParseError | null = null;
    try { parse("'hello"); } catch (e) { err = e as ParseError; }
    // We reach EOF — the error span starts at position 0 (opening quote).
    expect(err).toBeInstanceOf(ParseError);
  });

  it('reports the span for an unterminated quoted identifier', () => {
    let err: ParseError | null = null;
    try { parse('"Lines of Code'); } catch (e) { err = e as ParseError; }
    expect(err).toBeInstanceOf(ParseError);
    expect(err!.span.start).toBe(0);
  });

  it('reports the position of a reserved keyword used as a column', () => {
    let err: ParseError | null = null;
    try { parse('WHEN + 1'); } catch (e) { err = e as ParseError; }
    expect(err).toBeInstanceOf(ParseError);
    expect(err!.span.start).toBe(0);
  });

  it('reports the position of trailing tokens', () => {
    let err: ParseError | null = null;
    try { parse('a + b c'); } catch (e) { err = e as ParseError; }
    expect(err).toBeInstanceOf(ParseError);
    expect(err!.span.start).toBe(6);
  });

  it('reports missing RPAREN', () => {
    expect(() => parse('(a + b')).toThrow(ParseError);
  });

  it('reports missing END for CASE', () => {
    expect(() => parse("CASE WHEN a THEN 1")).toThrow(ParseError);
  });
});

// ---------------------------------------------------------------------------
// Property test: round-trip parse(unparse(ast)) ≡ ast
// ---------------------------------------------------------------------------

describe('round-trip', () => {
  // Build an arbitrary that generates structurally valid Expr trees.
  // We use letrec to allow recursive expressions with bounded depth.
  const exprArb: fc.Arbitrary<Expr> = fc.letrec<{ e: Expr }>(tie => ({
    e: fc.oneof(
      // Terminals (high weight to keep trees manageable).
      { weight: 5, arbitrary: fc.oneof(
        // String literals — printable ASCII, avoid control characters.
        fc.string({ unit: fc.integer({ min: 0x20, max: 0x7E }).map(n => String.fromCharCode(n)) }).map(s => lit(s)),
        // Non-negative integers only: negative numbers parse as unary('-', lit(n))
        // so lit(-1) is not in the image of parse() and can't round-trip.
        fc.integer({ min: 0, max: 1_000_000 }).map(n => lit(n)),
        fc.constant(lit(true)),
        fc.constant(lit(false)),
        fc.constant(lit(null)),
      )},
      // Column refs — use a constrained alphabet so names don't clash with keywords.
      { weight: 4, arbitrary:
        fc.stringMatching(/^[a-z][a-z0-9_]{0,9}$/).filter(s => s.length > 0).map(n => col(n))
      },
      // Binary ops.
      { weight: 3, arbitrary: fc.tuple(
        tie('e'), tie('e'),
        fc.constantFrom<BinaryOpKind>('+', '-', '*', '/', '||', 'AND', 'OR', '=', '!=', '<', '>'),
      ).map(([l, r, op]) => bin(op, l, r)) },
      // Unary NOT.
      { weight: 1, arbitrary: tie('e').map(e => unary('NOT', e)) },
      // IS NULL / IS NOT NULL.
      { weight: 1, arbitrary: fc.tuple(tie('e'), fc.boolean()).map(([e, neg]) => isNull(e, neg)) },
      // LIKE.
      { weight: 1, arbitrary: fc.tuple(tie('e'), tie('e'), fc.boolean()).map(([s, p, neg]) => like(s, p, neg)) },
      // Function call with 0–2 args.
      { weight: 2, arbitrary: fc.tuple(
        fc.constantFrom('UPPER', 'LOWER', 'TRIM', 'COALESCE', 'ABS'),
        fc.array(tie('e'), { minLength: 0, maxLength: 2 }),
      ).map(([name, args]) => call(name, ...args)) },
      // CAST.
      { weight: 1, arbitrary: fc.tuple(
        tie('e'),
        fc.constantFrom<TypeName>('TEXT', 'NUMBER', 'BOOLEAN', 'DATE', 'DATETIME'),
      ).map(([e, t]) => cast(e, t)) },
      // CASE WHEN with 1–2 branches.
      { weight: 1, arbitrary: fc.tuple(
        fc.array(fc.tuple(tie('e'), tie('e')), { minLength: 1, maxLength: 2 }),
        fc.option(tie('e')),
      ).map(([whens, else_]) => caseWhen(whens, else_ ?? null)) },
    ),
  })).e;

  it('parse(unparse(ast)) is structurally identical to ast', () => {
    fc.assert(
      fc.property(exprArb, (ast) => {
        const text = unparse(ast);
        const reparsed = parse(text);
        expect(stripSpans(reparsed)).toEqual(stripSpans(ast));
      }),
      { numRuns: 200 },
    );
  });
});
