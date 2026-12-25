// ---------------------------------------------------------------------------
// Initial collapse state for large graphs.
//
// A graph built from a fresh import (or from a new projection) is normally
// shown fully expanded. Past a certain size that state is unusable: the
// canvas would have to draw every node and edge, and computeVisibility's
// shadow scan is quadratic in it (0.9 s at 10k nodes, more than ten minutes
// at 100k — see DEVELOPPER.md §5 ▸ "Initial state for large imports").
//
// So above a fixed element budget the graph opens as an overview instead:
// every container collapsed, except the single-child chain at the top, which
// is opened so the user starts on the first level that has a choice in it.
//
// Pure functions over the canonical graph. They never call
// computeVisibility — the decision has to be cheap exactly when the
// expanded state is not.
// ---------------------------------------------------------------------------

import type { Graph } from "./graph";

/**
 * A graph with more canonical elements (nodes + edges) than this opens
 * collapsed to an overview. At or below it, behaviour is unchanged: nothing
 * is collapsed.
 *
 * Fully expanded, every canonical element is on the canvas, so this is also
 * a budget for what the canvas is asked to draw at once. 2,000 keeps the
 * expanded state of the small examples and of hand-built graphs, and stays
 * well below the sizes where the expanded state was measured to hurt
 * (computeVisibility: 12 ms at 917 nodes / 1,736 edges, 90 ms at 3,152 /
 * 6,254; browser drawing: about 550 ms for 1,000 nodes / 5,000 edges).
 */
export const OVERVIEW_ELEMENT_BUDGET = 2000;

export function exceedsOverviewBudget(graph: Graph): boolean {
  return graph.nodes.length + graph.edges.length > OVERVIEW_ELEMENT_BUDGET;
}

/**
 * The collapse state a freshly built graph should open in.
 *
 * Within the budget: the empty set (fully expanded, as before).
 *
 * Over the budget: every container is collapsed, except
 *   - the top chain: while exactly one node is showing and it is a
 *     container, it is opened. For a repository tree `vscode / src / vs`
 *     this opens all three and stops at the children of `vs`;
 *   - the containers in `keepExpanded` (and nothing else is inferred from
 *     them — a kept container under a collapsed one stays hidden until the
 *     user opens its ancestors).
 */
export function initialCollapsed(
  graph: Graph,
  keepExpanded: ReadonlySet<string> = new Set(),
): Set<string> {
  if (!exceedsOverviewBudget(graph)) return new Set();

  const childrenByParent = new Map<string, string[]>();
  const roots: string[] = [];
  const ids = new Set<string>();
  for (const n of graph.nodes) ids.add(n.id);
  for (const n of graph.nodes) {
    if (n.parent === null || !ids.has(n.parent)) {
      roots.push(n.id);
    } else {
      const siblings = childrenByParent.get(n.parent);
      if (siblings) siblings.push(n.id);
      else childrenByParent.set(n.parent, [n.id]);
    }
  }

  const collapsed = new Set<string>();
  for (const id of childrenByParent.keys()) {
    if (!keepExpanded.has(id)) collapsed.add(id);
  }

  // Open the top chain.
  let frontier = roots;
  while (frontier.length === 1 && childrenByParent.has(frontier[0])) {
    collapsed.delete(frontier[0]);
    frontier = childrenByParent.get(frontier[0])!;
  }

  return collapsed;
}
