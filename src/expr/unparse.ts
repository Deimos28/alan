// ---------------------------------------------------------------------------
// Unparser — converts an AST back to a canonical SQL expression string.
// Used for round-trip property tests and for displaying expressions in error
// messages. All column refs are quoted to avoid keyword conflicts.
// ---------------------------------------------------------------------------

import type { Expr } from './ast.js';

export function unparse(expr: Expr): string {
  switch (expr.kind) {
    case 'literal': {
      if (expr.value === null) return 'NULL';
      if (typeof expr.value === 'boolean') return expr.value ? 'TRUE' : 'FALSE';
      if (typeof expr.value === 'number') {
        // Normalise -0 to 0.
        return Object.is(expr.value, -0) ? '0' : String(expr.value);
      }
      // String: escape single-quotes by doubling them.
      return "'" + String(expr.value).replace(/'/g, "''") + "'";
    }

    case 'column':
      // Always quote: avoids keyword conflicts, preserves case exactly.
      return '"' + expr.name.replace(/"/g, '""') + '"';

    case 'binary':
      return `(${unparse(expr.left)} ${expr.op} ${unparse(expr.right)})`;

    case 'unary':
      return expr.op === 'NOT'
        ? `(NOT ${unparse(expr.operand)})`
        : `(-(${unparse(expr.operand)}))`;

    case 'isnull':
      return `(${unparse(expr.operand)} IS ${expr.negated ? 'NOT ' : ''}NULL)`;

    case 'like':
      return `(${unparse(expr.subject)} ${expr.negated ? 'NOT LIKE' : 'LIKE'} ${unparse(expr.pattern)})`;

    case 'call':
      return `${expr.name}(${expr.args.map(unparse).join(', ')})`;

    case 'cast':
      return `CAST(${unparse(expr.operand)} AS ${expr.targetType})`;

    case 'case': {
      const whens = expr.whens
        .map(w => `WHEN ${unparse(w.condition)} THEN ${unparse(w.result)}`)
        .join(' ');
      const else_ = expr.else_ !== null ? ` ELSE ${unparse(expr.else_)}` : '';
      return `CASE ${whens}${else_} END`;
    }
  }
}

// ---------------------------------------------------------------------------
// stripSpans — removes all span information for structural comparison.
// Used in round-trip tests where re-parsed spans differ from originals.
// ---------------------------------------------------------------------------

export function stripSpans(expr: Expr): Expr {
  const s: Span = { start: 0, end: 0 };
  switch (expr.kind) {
    case 'literal':   return { ...expr, span: s };
    case 'column':    return { ...expr, span: s };
    case 'binary':    return { ...expr, span: s, left: stripSpans(expr.left), right: stripSpans(expr.right) };
    case 'unary':     return { ...expr, span: s, operand: stripSpans(expr.operand) };
    case 'isnull':    return { ...expr, span: s, operand: stripSpans(expr.operand) };
    case 'like':      return { ...expr, span: s, subject: stripSpans(expr.subject), pattern: stripSpans(expr.pattern) };
    case 'call':      return { ...expr, span: s, args: expr.args.map(stripSpans) };
    case 'cast':      return { ...expr, span: s, operand: stripSpans(expr.operand) };
    case 'case':      return {
      ...expr, span: s,
      whens: expr.whens.map(w => ({ condition: stripSpans(w.condition), result: stripSpans(w.result) })),
      else_: expr.else_ !== null ? stripSpans(expr.else_) : null,
    };
  }
}

type Span = { start: number; end: number };
