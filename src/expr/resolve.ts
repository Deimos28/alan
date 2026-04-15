import type { Expr } from './ast';

export interface ColumnDefinition {
  name: string;
  expr: Expr;
}

export interface ResolveResult {
  /** The order in which columns should be evaluated/type-checked */
  order: string[];
  /** A user-friendly error message if a cycle is detected */
  error?: string;
  /** The location in the source text where the error occurred */
  location?: {
    start: number;
    end: number;
    columnName: string;
  };
}

interface DetailedRef {
  name: string;
  start: number;
  end: number;
}

function getDetailedReferences(node: Expr): DetailedRef[] {
  const refs: DetailedRef[] = [];

  function walk(n: Expr) {
    switch (n.kind) {
      case 'column':
        refs.push({ name: n.name, start: n.span.start, end: n.span.end });
        break;
      case 'binary':
        walk(n.left);
        walk(n.right);
        break;
      case 'unary':
      case 'isnull':
        walk(n.operand);
        break;
      case 'like':
        walk(n.subject);
        walk(n.pattern);
        break;
      case 'call':
        n.args.forEach(walk);
        break;
      case 'cast':
        walk(n.operand);
        break;
      case 'case':
        n.whens.forEach(w => {
          walk(w.condition);
          walk(w.result);
        });
        if (n.else_) walk(n.else_);
        break;
      case 'literal':
        break;
    }
  }

  walk(node);
  return refs;
}

/**
 * Resolves the evaluation order for derived columns and detects circular dependencies.
 *
 * Uses Kahn's topological sort. On cycle detection, a DFS over the "depends on"
 * graph reconstructs the full cycle path so the error message names every member.
 */
export function resolveDependencies(
  derivedColumns: ColumnDefinition[],
  sourceColumnNames: Set<string>
): ResolveResult {
  // adj: dependency → dependents (edge direction used by Kahn's)
  const adj = new Map<string, string[]>();
  // deps: column → derived columns it depends on (used for cycle path reconstruction)
  const deps = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  const derivedNames = new Set(derivedColumns.map(c => c.name));

  for (const col of derivedColumns) {
    adj.set(col.name, []);
    deps.set(col.name, []);
    inDegree.set(col.name, 0);
  }

  for (const col of derivedColumns) {
    const refs = getDetailedReferences(col.expr);
    for (const ref of refs) {
      if (derivedNames.has(ref.name)) {
        adj.get(ref.name)!.push(col.name);
        inDegree.set(col.name, inDegree.get(col.name)! + 1);
        deps.get(col.name)!.push(ref.name);
      } else if (!sourceColumnNames.has(ref.name)) {
        return {
          order: [],
          error: `Unknown column '${ref.name}' referenced in '${col.name}'`,
          location: { start: ref.start, end: ref.end, columnName: col.name }
        };
      }
    }
  }

  // Kahn's topological sort
  const queue: string[] = [];
  inDegree.forEach((degree, name) => {
    if (degree === 0) queue.push(name);
  });

  const order: string[] = [];
  while (queue.length > 0) {
    const u = queue.shift()!;
    order.push(u);
    for (const v of adj.get(u)!) {
      const d = inDegree.get(v)! - 1;
      inDegree.set(v, d);
      if (d === 0) queue.push(v);
    }
  }

  if (order.length < derivedColumns.length) {
    const inCycle = new Set(
      derivedColumns.map(c => c.name).filter(name => !order.includes(name))
    );

    // Reconstruct the cycle by DFS along the "depends on" edges so the path
    // reads in the natural "A depends on B depends on C ..." direction.
    const cyclePath: string[] = [];
    const start = inCycle.values().next().value as string;
    findCyclePath(start, deps, new Set(), new Set(), cyclePath);

    // Point to the first reference inside `start` that touches another cycle member.
    const startDef = derivedColumns.find(c => c.name === start)!;
    const refsInStart = getDetailedReferences(startDef.expr);
    const cycleTrigger = refsInStart.find(r => inCycle.has(r.name)) ?? refsInStart[0];

    return {
      order: [],
      error: `Circular dependency detected: ${cyclePath.join(' \u2192 ')}`,
      location: {
        start: cycleTrigger.start,
        end: cycleTrigger.end,
        columnName: start
      }
    };
  }

  return { order };
}

function findCyclePath(
  u: string,
  deps: Map<string, string[]>,
  visited: Set<string>,
  recStack: Set<string>,
  path: string[]
): boolean {
  visited.add(u);
  recStack.add(u);
  path.push(u);

  for (const v of (deps.get(u) ?? [])) {
    if (!visited.has(v)) {
      if (findCyclePath(v, deps, visited, recStack, path)) return true;
    } else if (recStack.has(v)) {
      path.push(v);
      const startIdx = path.indexOf(v);
      path.splice(0, startIdx);
      return true;
    }
  }

  path.pop();
  recStack.delete(u);
  return false;
}
