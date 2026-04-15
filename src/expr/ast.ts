// ---------------------------------------------------------------------------
// AST node types for the ALAN expression language.
// Every node carries a Span so the type-checker and UI can underline errors.
// ---------------------------------------------------------------------------

export type TypeName = 'TEXT' | 'NUMBER' | 'BOOLEAN' | 'DATE' | 'DATETIME';

export interface Span { start: number; end: number; }

export type Expr =
  | Literal
  | ColumnRef
  | BinaryOp
  | UnaryOp
  | IsNullExpr
  | LikeExpr
  | CallExpr
  | CastExpr
  | CaseExpr;

// String, number, boolean, or null literal.
export interface Literal {
  kind: 'literal';
  value: string | number | boolean | null;
  span: Span;
}

// Column reference — bare (`name`) or quoted (`"Lines of Code"`).
export interface ColumnRef {
  kind: 'column';
  name: string;
  span: Span;
}

export type BinaryOpKind =
  | '+' | '-' | '*' | '/' | '%' | '||'
  | 'AND' | 'OR'
  | '=' | '!=' | '<' | '>' | '<=' | '>=';

export interface BinaryOp {
  kind: 'binary';
  op: BinaryOpKind;
  left: Expr;
  right: Expr;
  span: Span;
}

export type UnaryOpKind = 'NOT' | '-';

export interface UnaryOp {
  kind: 'unary';
  op: UnaryOpKind;
  operand: Expr;
  span: Span;
}

// `expr IS NULL` or `expr IS NOT NULL`.
export interface IsNullExpr {
  kind: 'isnull';
  negated: boolean; // true = IS NOT NULL
  operand: Expr;
  span: Span;
}

// `subject LIKE pattern` or `subject NOT LIKE pattern`.
export interface LikeExpr {
  kind: 'like';
  negated: boolean;
  subject: Expr;
  pattern: Expr;
  span: Span;
}

// Function call: `CONCAT(a, b)`, `TODAY()`, etc.
// `name` is stored as-is (parser upper-cases it for known keywords like CAST,
// CASE but leaves function names in the caller's casing; the type-checker
// normalises to uppercase before lookup).
export interface CallExpr {
  kind: 'call';
  name: string;
  args: Expr[];
  span: Span;
}

// `CAST(expr AS TYPE)`.
export interface CastExpr {
  kind: 'cast';
  operand: Expr;
  targetType: TypeName;
  span: Span;
}

export interface WhenClause {
  condition: Expr; // always a boolean expression after simple-CASE desugaring
  result: Expr;
}

// `CASE WHEN cond THEN val … [ELSE val] END`.
// Simple CASE (`CASE expr WHEN val THEN …`) is desugared to searched CASE
// during parsing; this node type only represents the searched form.
export interface CaseExpr {
  kind: 'case';
  whens: WhenClause[];
  else_: Expr | null;
  span: Span;
}
