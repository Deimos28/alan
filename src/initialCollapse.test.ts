import { describe, it, expect, vi } from "vitest";
import fc from "fast-check";
import { initialCollapsed, exceedsOverviewBudget, OVERVIEW_ELEMENT_BUDGET } from "./initialCollapse";
import type { Graph, BudaNode, BudaEdge } from "./graph";
import * as visibility from "./visibility";
import { computeHiddenIds } from "./visibility";

function node(id: string, parent: string | null): BudaNode {
  return { id, label: id, parent, sourceRowId: null, position: { x: 0, y: 0 }, annotation: false };
}

function graphOf(nodes: BudaNode[], edges: BudaEdge[] = []): Graph {
  return { nodes, edges, nextId: nodes.length + edges.length + 1 };
}

/** `chain` single-child containers on top, then `groups` containers of
 *  `leaves` leaves each. */
function tree(chain: string[], groups: number, leaves: number): Graph {
  const nodes: BudaNode[] = [];
  let parent: string | null = null;
  for (const id of chain) {
    nodes.push(node(id, parent));
    parent = id;
  }
  for (let g = 0; g < groups; g++) {
    nodes.push(node(`g${g}`, parent));
    for (let l = 0; l < leaves; l++) nodes.push(node(`g${g}.l${l}`, `g${g}`));
  }
  return graphOf(nodes);
}

describe("initialCollapsed", () => {
  it("leaves a graph within the budget fully expanded", () => {
    const g = tree(["root"], 5, 10);
    expect(exceedsOverviewBudget(g)).toBe(false);
    expect(initialCollapsed(g).size).toBe(0);
  });

  it("counts edges towards the budget", () => {
    const nodes = [node("p", null), node("a", "p"), node("b", "p")];
    const edges: BudaEdge[] = Array.from({ length: OVERVIEW_ELEMENT_BUDGET }, (_, i) => ({ id: `e${i}`, a: "a", b: "b" }));
    const g = graphOf(nodes, edges);
    expect(exceedsOverviewBudget(g)).toBe(true);
    // The single root is the top chain; nothing else is a container.
    expect(initialCollapsed(g).size).toBe(0);
  });

  it("is unchanged exactly at the budget and collapses one element above it", () => {
    const at = graphOf([node("a", null), node("b", null), ...Array.from({ length: OVERVIEW_ELEMENT_BUDGET - 2 }, (_, i) => node(`a.${i}`, "a"))]);
    expect(at.nodes.length).toBe(OVERVIEW_ELEMENT_BUDGET);
    expect(initialCollapsed(at).size).toBe(0);
    const above = graphOf([...at.nodes, node("b.0", "b")]);
    expect([...initialCollapsed(above)].sort()).toEqual(["a", "b"]);
  });

  it("opens the single-child chain and collapses everything below it", () => {
    const g = tree(["vscode", "src", "vs"], 30, 100);
    const collapsed = initialCollapsed(g);
    for (const id of ["vscode", "src", "vs"]) expect(collapsed.has(id)).toBe(false);
    expect(collapsed.size).toBe(30);
    // The overview is the chain plus the children of its last container.
    const hidden = computeHiddenIds(g.nodes, collapsed);
    expect(g.nodes.length - hidden.size).toBe(3 + 30);
  });

  it("stops the chain at a leaf", () => {
    // root > only > leaf, plus enough edges to exceed the budget.
    const nodes = [node("root", null), node("only", "root"), node("leaf", "only")];
    const edges: BudaEdge[] = Array.from({ length: OVERVIEW_ELEMENT_BUDGET }, (_, i) => ({ id: `e${i}`, a: "leaf", b: "leaf" }));
    expect(initialCollapsed(graphOf(nodes, edges)).size).toBe(0);
  });

  it("collapses every root container when there are several roots", () => {
    const nodes: BudaNode[] = [];
    for (let r = 0; r < 4; r++) {
      nodes.push(node(`r${r}`, null));
      nodes.push(node(`r${r}.only`, `r${r}`));
      for (let l = 0; l < 600; l++) nodes.push(node(`r${r}.l${l}`, `r${r}.only`));
    }
    const collapsed = initialCollapsed(graphOf(nodes));
    expect(collapsed.has("r0")).toBe(true);
    const hidden = computeHiddenIds(nodes, collapsed);
    expect(nodes.length - hidden.size).toBe(4);
  });

  it("keeps the containers it is told to keep expanded", () => {
    const g = tree(["root"], 30, 100);
    const collapsed = initialCollapsed(g, new Set(["g3", "g7"]));
    expect(collapsed.has("g3")).toBe(false);
    expect(collapsed.has("g7")).toBe(false);
    expect(collapsed.size).toBe(28);
  });

  it("treats a node whose parent is missing as a root", () => {
    const g = graphOf([node("orphan", "gone"), ...Array.from({ length: OVERVIEW_ELEMENT_BUDGET + 1 }, (_, i) => node(`o${i}`, "orphan"))]);
    // One visible root that is a container: it is the top chain.
    expect(initialCollapsed(g).size).toBe(0);
  });

  it("never calls computeVisibility", () => {
    const spy = vi.spyOn(visibility, "computeVisibility");
    initialCollapsed(tree(["a", "b"], 50, 100));
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("property: over the budget, only containers are collapsed and the overview shows more than one node or a leaf", () => {
    const arb = fc.array(fc.integer({ min: 0, max: 30 }), { minLength: 1, maxLength: 60 }).map((parents) => {
      // parents[i] picks the parent of node i+1 among earlier nodes (or root when out of range).
      const nodes: BudaNode[] = [node("n0", null)];
      parents.forEach((p, i) => nodes.push(node(`n${i + 1}`, p <= i ? `n${p}` : null)));
      const edges: BudaEdge[] = Array.from({ length: OVERVIEW_ELEMENT_BUDGET }, (_, i) => ({ id: `e${i}`, a: "n0", b: "n0" }));
      return graphOf(nodes, edges);
    });
    fc.assert(fc.property(arb, (g) => {
      const collapsed = initialCollapsed(g);
      const containers = new Set(g.nodes.map((n) => n.parent).filter((p): p is string => p !== null));
      for (const id of collapsed) expect(containers.has(id)).toBe(true);
      const hidden = computeHiddenIds(g.nodes, collapsed);
      const visible = g.nodes.filter((n) => !hidden.has(n.id));
      // Visible nodes: the opened chain, then a frontier that is either
      // several nodes or a single leaf.
      const expandedVisible = visible.filter((n) => containers.has(n.id) && !collapsed.has(n.id));
      const frontier = visible.filter((n) => !expandedVisible.includes(n));
      expect(frontier.length).toBeGreaterThanOrEqual(1);
      if (frontier.length === 1) expect(containers.has(frontier[0].id)).toBe(false);
      // Every expanded container is on the chain: it is the only node at its level.
      for (const c of expandedVisible) {
        const siblings = visible.filter((n) => n.parent === c.parent);
        expect(siblings.length).toBe(1);
      }
    }));
  });
});
