// ---------------------------------------------------------------------------
// Lexer + Pratt (Top-Down Operator Precedence) parser for the ALAN expression
// language. Produces an AST as defined in ast.ts.
//
// Entry point: parse(input: string): Expr  — throws ParseError on failure.
// ---------------------------------------------------------------------------

import type {
  Expr, BinaryOpKind, TypeName, Span,
  Literal, ColumnRef, BinaryOp, UnaryOp,
  IsNullExpr, LikeExpr, CallExpr, CastExpr, CaseExpr,
} from './ast.js';

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class ParseError extends Error {
  readonly span: Span;
  constructor(message: string, span: Span) {
    super(message);
    this.name = 'ParseError';
    this.span = span;
  }
}

// ---------------------------------------------------------------------------
// Lexer
// ---------------------------------------------------------------------------

type TK =
  | 'STR' | 'NUM' | 'IDENT' | 'QIDENT'
  | 'LPAREN' | 'RPAREN' | 'COMMA'
  | 'PLUS' | 'MINUS' | 'STAR' | 'SLASH' | 'PERCENT'
  | 'CONCAT' | 'EQ' | 'NEQ' | 'LT' | 'GT' | 'LTE' | 'GTE'
  | 'EOF';

interface Token { kind: TK; value: string; start: number; end: number; }

// Keywords that may never appear as a bare column reference.
// Users must quote them: "CASE", "NULL", etc.
const RESERVED = new Set([
  'AND', 'OR', 'NOT', 'IS', 'NULL', 'TRUE', 'FALSE',
  'LIKE', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END',
  'CAST', 'AS',
]);

function lex(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    // Skip whitespace.
    if (input[i] === ' ' || input[i] === '\t' || input[i] === '\n' || input[i] === '\r') {
      i++;
      continue;
    }

    const start = i;
    const ch = input[i];

    // String literal: 'text', with '' as an escaped single-quote.
    if (ch === "'") {
      i++;
      let value = '';
      let closed = false;
      while (i < input.length) {
        if (input[i] === "'") {
          if (input[i + 1] === "'") { value += "'"; i += 2; }
          else { i++; closed = true; break; }
        } else {
          value += input[i++];
        }
      }
      if (!closed) throw new ParseError('Unterminated string literal', { start, end: i });
      tokens.push({ kind: 'STR', value, start, end: i });
      continue;
    }

    // Quoted identifier: "name", with "" as an escaped double-quote.
    if (ch === '"') {
      i++;
      let value = '';
      let closed = false;
      while (i < input.length) {
        if (input[i] === '"') {
          if (input[i + 1] === '"') { value += '"'; i += 2; }
          else { i++; closed = true; break; }
        } else {
          value += input[i++];
        }
      }
      if (!closed) {
        throw new ParseError('Unterminated quoted identifier', { start, end: i });
      }
      if (value.length === 0) {
        throw new ParseError('Quoted identifier must not be empty', { start, end: i });
      }
      tokens.push({ kind: 'QIDENT', value, start, end: i });
      continue;
    }

    // Number literal.
    if (ch >= '0' && ch <= '9') {
      while (i < input.length && input[i] >= '0' && input[i] <= '9') i++;
      if (input[i] === '.' && input[i + 1] !== undefined && input[i + 1] >= '0' && input[i + 1] <= '9') {
        i++;
        while (i < input.length && input[i] >= '0' && input[i] <= '9') i++;
      }
      if (input[i] === 'e' || input[i] === 'E') {
        i++;
        if (input[i] === '+' || input[i] === '-') i++;
        while (i < input.length && input[i] >= '0' && input[i] <= '9') i++;
      }
      tokens.push({ kind: 'NUM', value: input.slice(start, i), start, end: i });
      continue;
    }

    // @-prefixed system variable (@is_leaf, @depth, …).
    // The @ is included in the token value so the evaluator can look it up
    // in the context under its full name.
    if (ch === '@') {
      i++;
      while (
        i < input.length &&
        ((input[i] >= 'A' && input[i] <= 'Z') ||
          (input[i] >= 'a' && input[i] <= 'z') ||
          (input[i] >= '0' && input[i] <= '9') ||
          input[i] === '_')
      ) i++;
      tokens.push({ kind: 'IDENT', value: input.slice(start, i), start, end: i });
      continue;
    }

    // Identifier or keyword.
    //
    // Dotted identifiers like `a.owner`, `b.@is_leaf`, `a.SUM` are supported
    // as single IDENT tokens so the evaluator, type-checker, and runtime env
    // can treat `a.owner` as one flat key (see Annex A.6 of the spec). A '.'
    // is consumed only when followed by another identifier-start char (letter,
    // underscore, or '@'), so number literals like `1.5` are unaffected (they
    // start with a digit and take a different branch above).
    if ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch === '_') {
      // Consume the leading identifier character, then zero or more segments
      // separated by '.'.
      i++;
      while (i < input.length) {
        const c = input[i];
        if (
          (c >= 'A' && c <= 'Z') ||
          (c >= 'a' && c <= 'z') ||
          (c >= '0' && c <= '9') ||
          c === '_'
        ) { i++; continue; }
        // Dotted continuation: '.' must be followed by a valid segment start.
        if (c === '.' && i + 1 < input.length) {
          const n = input[i + 1];
          const nIsSegmentStart =
            (n >= 'A' && n <= 'Z') ||
            (n >= 'a' && n <= 'z') ||
            n === '_' ||
            n === '@';
          if (nIsSegmentStart) {
            i++; // consume '.'
            if (input[i] === '@') i++; // allow a.@is_leaf
            continue;
          }
        }
        break;
      }
      tokens.push({ kind: 'IDENT', value: input.slice(start, i), start, end: i });
      continue;
    }

    // Two-character operators — must be checked before single-char.
    if (ch === '|' && input[i + 1] === '|') {
      tokens.push({ kind: 'CONCAT', value: '||', start, end: i + 2 }); i += 2; continue;
    }
    if (ch === '<' && input[i + 1] === '>') {
      tokens.push({ kind: 'NEQ', value: '<>', start, end: i + 2 }); i += 2; continue;
    }
    if (ch === '<' && input[i + 1] === '=') {
      tokens.push({ kind: 'LTE', value: '<=', start, end: i + 2 }); i += 2; continue;
    }
    if (ch === '>' && input[i + 1] === '=') {
      tokens.push({ kind: 'GTE', value: '>=', start, end: i + 2 }); i += 2; continue;
    }
    if (ch === '!' && input[i + 1] === '=') {
      tokens.push({ kind: 'NEQ', value: '!=', start, end: i + 2 }); i += 2; continue;
    }

    // Single-character operators.
    const single: Record<string, TK> = {
      '<': 'LT', '>': 'GT', '=': 'EQ',
      '(': 'LPAREN', ')': 'RPAREN', ',': 'COMMA',
      '+': 'PLUS', '-': 'MINUS', '*': 'STAR', '/': 'SLASH', '%': 'PERCENT',
    };
    if (ch in single) {
      tokens.push({ kind: single[ch], value: ch, start, end: i + 1 }); i++; continue;
    }

    throw new ParseError(`Unexpected character '${ch}'`, { start, end: start + 1 });
  }

  tokens.push({ kind: 'EOF', value: '', start: i, end: i });
  return tokens;
}

// ---------------------------------------------------------------------------
// Pratt parser
// ---------------------------------------------------------------------------

// Left binding power for infix operators.
// Returns null if the token cannot start an infix position.
// IS, LIKE, and NOT-LIKE are handled as special cases in parseExpr.
function infixBP(t: Token): number | null {
  if (t.kind === 'IDENT') {
    switch (t.value.toUpperCase()) {
      case 'OR':  return 10;
      case 'AND': return 20;
    }
  }
  switch (t.kind) {
    case 'EQ': case 'NEQ': case 'LT': case 'GT': case 'LTE': case 'GTE': return 30;
    case 'CONCAT': return 40;
    case 'PLUS': case 'MINUS': return 50;
    case 'STAR': case 'SLASH': case 'PERCENT': return 60;
    case 'STR': case 'NUM': case 'IDENT': case 'QIDENT':
    case 'LPAREN': case 'RPAREN': case 'COMMA': case 'EOF':
      return null;
  }
}

// Right binding power for left-associative infix — one higher than the left bp.
function rightBP(lbp: number): number {
  return lbp + 1;
}

class Parser {
  private readonly tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token { return this.tokens[this.pos]; }
  private advance(): Token { return this.tokens[this.pos++]; }

  private at(kind: TK): boolean { return this.peek().kind === kind; }

  private atKw(kw: string): boolean {
    const t = this.peek();
    return t.kind === 'IDENT' && t.value.toUpperCase() === kw;
  }

  // Peek at the token `offset` positions ahead (0 = current).
  private peekAt(offset: number): Token {
    const idx = this.pos + offset;
    return this.tokens[Math.min(idx, this.tokens.length - 1)];
  }

  private expect(kind: TK): Token {
    const t = this.peek();
    if (t.kind !== kind) {
      throw new ParseError(
        `Expected '${kind}' but found '${t.value || t.kind}'`,
        { start: t.start, end: t.end },
      );
    }
    return this.advance();
  }

  private expectKw(kw: string): Token {
    if (!this.atKw(kw)) {
      const t = this.peek();
      throw new ParseError(
        `Expected '${kw}' but found '${t.value || t.kind}'`,
        { start: t.start, end: t.end },
      );
    }
    return this.advance();
  }

  // Main Pratt expression parser.
  // minBP: the minimum binding power the next infix operator must have to be consumed.
  parseExpr(minBP = 0): Expr {
    let left = this.parsePrefix();

    for (;;) {
      const t = this.peek();

      // ── IS NULL / IS NOT NULL ─────────────────────────────────────────────
      if (t.kind === 'IDENT' && t.value.toUpperCase() === 'IS') {
        if (30 < minBP) break;
        const start = left.span.start;
        this.advance(); // consume IS
        let negated = false;
        if (this.atKw('NOT')) { this.advance(); negated = true; }
        const end = this.expectKw('NULL').end;
        const node: IsNullExpr = {
          kind: 'isnull', negated, operand: left, span: { start, end },
        };
        left = node;
        continue;
      }

      // ── LIKE ──────────────────────────────────────────────────────────────
      if (t.kind === 'IDENT' && t.value.toUpperCase() === 'LIKE') {
        if (30 < minBP) break;
        const start = left.span.start;
        this.advance(); // consume LIKE
        const pattern = this.parseExpr(31);
        const node: LikeExpr = {
          kind: 'like', negated: false, subject: left, pattern,
          span: { start, end: pattern.span.end },
        };
        left = node;
        continue;
      }

      // ── NOT LIKE (two-token infix) ────────────────────────────────────────
      if (
        t.kind === 'IDENT' && t.value.toUpperCase() === 'NOT' &&
        this.peekAt(1).kind === 'IDENT' &&
        this.peekAt(1).value.toUpperCase() === 'LIKE'
      ) {
        if (30 < minBP) break;
        const start = left.span.start;
        this.advance(); // consume NOT
        this.advance(); // consume LIKE
        const pattern = this.parseExpr(31);
        const node: LikeExpr = {
          kind: 'like', negated: true, subject: left, pattern,
          span: { start, end: pattern.span.end },
        };
        left = node;
        continue;
      }

      // ── Standard infix operators ──────────────────────────────────────────
      const lbp = infixBP(t);
      if (lbp === null || lbp < minBP) break;

      this.advance();

      let op: BinaryOpKind;
      if (t.kind === 'IDENT') {
        op = t.value.toUpperCase() === 'AND' ? 'AND' : 'OR';
      } else {
        const opMap: Partial<Record<TK, BinaryOpKind>> = {
          EQ: '=', NEQ: '!=', LT: '<', GT: '>', LTE: '<=', GTE: '>=',
          CONCAT: '||', PLUS: '+', MINUS: '-', STAR: '*', SLASH: '/', PERCENT: '%',
        };
        op = opMap[t.kind]!;
      }

      const right = this.parseExpr(rightBP(lbp));
      const node: BinaryOp = {
        kind: 'binary', op, left, right,
        span: { start: left.span.start, end: right.span.end },
      };
      left = node;
    }

    return left;
  }

  // Handle prefix operators and primary expressions.
  private parsePrefix(): Expr {
    const t = this.peek();

    // Unary minus.
    if (t.kind === 'MINUS') {
      this.advance();
      const operand = this.parseExpr(70); // tightest binding
      const node: UnaryOp = {
        kind: 'unary', op: '-', operand,
        span: { start: t.start, end: operand.span.end },
      };
      return node;
    }

    // NOT (prefix).
    if (t.kind === 'IDENT' && t.value.toUpperCase() === 'NOT') {
      this.advance();
      const operand = this.parseExpr(25);
      const node: UnaryOp = {
        kind: 'unary', op: 'NOT', operand,
        span: { start: t.start, end: operand.span.end },
      };
      return node;
    }

    return this.parsePrimary();
  }

  // Parse a primary expression: literal, column ref, function call, CAST, CASE, or paren group.
  private parsePrimary(): Expr {
    const t = this.advance();

    switch (t.kind) {
      // String literal.
      case 'STR': {
        const node: Literal = { kind: 'literal', value: t.value, span: { start: t.start, end: t.end } };
        return node;
      }

      // Number literal.
      case 'NUM': {
        const node: Literal = {
          kind: 'literal', value: Number(t.value),
          span: { start: t.start, end: t.end },
        };
        return node;
      }

      // Quoted identifier → column reference.
      case 'QIDENT': {
        const node: ColumnRef = { kind: 'column', name: t.value, span: { start: t.start, end: t.end } };
        return node;
      }

      // Parenthesised expression.
      case 'LPAREN': {
        const inner = this.parseExpr(0);
        const rp = this.expect('RPAREN');
        // Preserve the outer parens in the span but keep the inner node structure.
        return { ...inner, span: { start: t.start, end: rp.end } };
      }

      // Identifier: keyword literal, CAST, CASE, function call, or column reference.
      case 'IDENT': {
        const kw = t.value.toUpperCase();

        if (kw === 'TRUE')  return { kind: 'literal', value: true,  span: { start: t.start, end: t.end } };
        if (kw === 'FALSE') return { kind: 'literal', value: false, span: { start: t.start, end: t.end } };
        if (kw === 'NULL')  return { kind: 'literal', value: null,  span: { start: t.start, end: t.end } };

        if (kw === 'CAST') return this.parseCast(t.start);
        if (kw === 'CASE') return this.parseCase(t.start);

        // Reject reserved words as bare column references.
        if (RESERVED.has(kw)) {
          throw new ParseError(
            `'${t.value}' is a reserved keyword — wrap it in double-quotes to use it as a column name: "${t.value}"`,
            { start: t.start, end: t.end },
          );
        }

        // Function call: identifier immediately followed by '('.
        if (this.at('LPAREN')) {
          return this.parseCall(t);
        }

        // Bare column reference.
        const node: ColumnRef = { kind: 'column', name: t.value, span: { start: t.start, end: t.end } };
        return node;
      }

      case 'RPAREN': case 'COMMA':
      case 'PLUS': case 'MINUS': case 'STAR': case 'SLASH': case 'PERCENT':
      case 'CONCAT': case 'EQ': case 'NEQ': case 'LT': case 'GT': case 'LTE': case 'GTE':
      case 'EOF':
      default:
        throw new ParseError(
          `Unexpected token '${t.value || t.kind}'`,
          { start: t.start, end: t.end },
        );
    }
  }

  private parseCall(nameTok: Token): CallExpr {
    this.expect('LPAREN');
    const args: Expr[] = [];
    if (!this.at('RPAREN')) {
      args.push(this.parseExpr(0));
      while (this.at('COMMA')) {
        this.advance();
        args.push(this.parseExpr(0));
      }
    }
    const rp = this.expect('RPAREN');
    // For dotted function names (edge context: a.SUM, b.MAX, ...) preserve the
    // prefix casing — it's a runtime env key like "a." whose lookup is
    // case-sensitive — and only uppercase the last segment so the built-in
    // function dispatcher still matches case-insensitively.
    const raw = nameTok.value;
    const lastDot = raw.lastIndexOf('.');
    const name = lastDot < 0
      ? raw.toUpperCase()
      : raw.slice(0, lastDot + 1) + raw.slice(lastDot + 1).toUpperCase();
    const node: CallExpr = {
      kind: 'call',
      name,
      args,
      span: { start: nameTok.start, end: rp.end },
    };
    return node;
  }

  private parseCast(start: number): CastExpr {
    this.expect('LPAREN');
    const operand = this.parseExpr(0);
    this.expectKw('AS');

    const typeTok = this.peek();
    const typeKw = typeTok.kind === 'IDENT' ? typeTok.value.toUpperCase() : '';
    const validTypes: ReadonlySet<string> = new Set(['TEXT', 'NUMBER', 'BOOLEAN', 'DATE', 'DATETIME']);
    if (!validTypes.has(typeKw)) {
      throw new ParseError(
        `Expected a type name (TEXT, NUMBER, BOOLEAN, DATE, DATETIME) but found '${typeTok.value}'`,
        { start: typeTok.start, end: typeTok.end },
      );
    }
    this.advance();

    const rp = this.expect('RPAREN');
    const node: CastExpr = {
      kind: 'cast', operand, targetType: typeKw as TypeName,
      span: { start, end: rp.end },
    };
    return node;
  }

  private parseCase(start: number): CaseExpr {
    // Determine if this is a simple CASE (has a subject expression before WHEN).
    let subject: Expr | null = null;
    if (!this.atKw('WHEN')) {
      subject = this.parseExpr(0);
    }

    const whens: CaseExpr['whens'] = [];
    while (this.atKw('WHEN')) {
      this.advance(); // consume WHEN
      let condition = this.parseExpr(0);

      // Desugar simple CASE: `WHEN val THEN` → `WHEN subject = val THEN`.
      if (subject !== null) {
        const desugar: BinaryOp = {
          kind: 'binary', op: '=',
          left: subject, right: condition,
          span: condition.span,
        };
        condition = desugar;
      }

      this.expectKw('THEN');
      const result = this.parseExpr(0);
      whens.push({ condition, result });
    }

    if (whens.length === 0) {
      const t = this.peek();
      throw new ParseError('CASE requires at least one WHEN clause', { start: t.start, end: t.end });
    }

    let else_: Expr | null = null;
    if (this.atKw('ELSE')) {
      this.advance();
      else_ = this.parseExpr(0);
    }

    const endTok = this.peek();
    this.expectKw('END');

    const node: CaseExpr = {
      kind: 'case', whens, else_,
      span: { start, end: endTok.end },
    };
    return node;
  }

  parse(): Expr {
    const expr = this.parseExpr(0);
    const t = this.peek();
    if (t.kind !== 'EOF') {
      throw new ParseError(
        `Unexpected token '${t.value || t.kind}'`,
        { start: t.start, end: t.end },
      );
    }
    return expr;
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function parse(input: string): Expr {
  const tokens = lex(input);
  return new Parser(tokens).parse();
}
