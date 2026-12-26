// @vitest-environment jsdom
//
// Phase 4 integration tests — end-to-end rule management through App UI.
//
// The canonical data flow is:
//   click [+ Add…] → RulesPanel renders a row → click it → RuleEditor opens
//   → edit predicate / value → click Apply → rule persists in store and
//   re-renders everything, inc. RulesPanel, inspector, and (mocked) renderer.
//
// Mock scope: Cytoscape is mocked via MockCy so no real browser is needed;
// every other dependency (pipeline, rule evaluator, store, Zustand) runs
// against real implementations, since that's where the Phase 4 wiring lives.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, cleanup, fireEvent, within } from "@testing-library/react";
import App from "./App";
import { MockCy, MockElement, type MockEvent } from "./test-utils/mockCy";
import { viewFor, setDoc } from "./test-utils/cmDriver";
import { resetStoreForTesting, useBudaStore } from "./store";

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

let mockCy: MockCy;

vi.mock("./renderer", () => ({
  initCytoscape: () => mockCy,
  renderGraph: vi.fn(),
  applyRuleHighlight: vi.fn(),
  fitToContent: vi.fn(),
}));

beforeEach(() => { mockCy = new MockCy(); resetStoreForTesting(); });
afterEach(() => { cleanup(); });

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function addRootNode() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
  });
}

async function selectNodeInCy(id: string) {
  const evt: MockEvent = { target: new MockElement(id), originalEvent: {} };
  await act(async () => { mockCy.trigger("tap", evt); });
}

/** Click a tab in the inspector tab strip (Data / System / Style / Trace …).
 * The inspector now hides each section behind a tab, so most assertions
 * about override pickers / system vars / trace need a tab click first. */
async function clickInspectorTab(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("tab", { name }));
  });
}

function getActiveView() {
  const { views, activeViewId } = useBudaStore.getState();
  return views.find(v => v.id === activeViewId)!;
}

// ---------------------------------------------------------------------------
// Rule CRUD
// ---------------------------------------------------------------------------

describe("Phase 4 — rule CRUD", () => {
  it("adding a rule via [+ Add…] creates a rule and opens the editor", async () => {
    render(<App />);

    const addSelect = screen.getByLabelText("Add rule");
    await act(async () => {
      fireEvent.change(addSelect, { target: { value: "nodeColour" } });
    });

    // Rule appears in the rule set for the active view
    expect(getActiveView().ruleSets.nodeColour).toHaveLength(1);
    // Editor opens. The rule is already persisted when the editor opens,
    // so the heading shows "Edit Rule" rather than "New Rule".
    expect(screen.getByText("Edit Rule")).toBeTruthy();
  });

  it("applying a rule with a predicate and colour persists both", async () => {
    render(<App />);

    const addSelect = screen.getByLabelText("Add rule");
    await act(async () => { fireEvent.change(addSelect, { target: { value: "nodeColour" } }); });

    const view = viewFor(screen.getByLabelText("Predicate"));
    await act(async () => { setDoc(view, "TRUE"); });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "red" }));
    });

    await act(async () => {
      fireEvent.click(screen.getByText("Apply"));
    });

    const rule = getActiveView().ruleSets.nodeColour[0];
    expect(rule.predicate).toBe("TRUE");
    expect(rule.value).toBe("red");
  });

  it("deleting a rule removes it from the view", async () => {
    render(<App />);

    // Add a rule. The click drills into the RuleEditor (left-panel master-detail),
    // so we must navigate back to the list before locating the row.
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Add rule"), { target: { value: "nodeColour" } });
    });
    const ruleId = getActiveView().ruleSets.nodeColour[0].id;

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Back to Rules" }));
    });

    // Click the delete × inside that row
    const row = screen.getByTestId(`rule-row-${ruleId}`);
    await act(async () => {
      fireEvent.click(row.querySelector("button[aria-label='Delete rule']") as HTMLButtonElement);
    });

    expect(getActiveView().ruleSets.nodeColour).toHaveLength(0);
  });

  it("move up reorders rules within a property", async () => {
    render(<App />);

    // Each Add drills into the editor; Cancel or Back returns to the list.
    // RulesPanel unmounts during drill-down, so re-query "Add rule" each time.
    const addOne = async () => {
      await act(async () => {
        fireEvent.change(screen.getByLabelText("Add rule"), { target: { value: "nodeColour" } });
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Back to Rules" }));
      });
    };
    await addOne();
    await addOne();

    const [first, second] = getActiveView().ruleSets.nodeColour;

    const row2 = screen.getByTestId(`rule-row-${second.id}`);
    await act(async () => {
      fireEvent.click(row2.querySelector("button[aria-label='Move rule up']") as HTMLButtonElement);
    });

    const after = getActiveView().ruleSets.nodeColour;
    expect(after[0].id).toBe(second.id);
    expect(after[1].id).toBe(first.id);
  });
});

// ---------------------------------------------------------------------------
// View-specific rule isolation
// ---------------------------------------------------------------------------

describe("Phase 4 — rule isolation across views", () => {
  it("rules added to projection A do not appear in a new projection B", async () => {
    render(<App />);

    // Projection A: add a rule and return to the list
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Add rule"), { target: { value: "nodeColour" } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Back to Rules" }));
    });

    const viewA = getActiveView();
    expect(viewA.ruleSets.nodeColour).toHaveLength(1);

    // Add Projection — creates a blank projection B and switches to it.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add Projection" }));
    });
    const viewB = getActiveView();
    expect(viewB.id).not.toBe(viewA.id);
    // Blank: no rules copied.
    expect(viewB.ruleSets.nodeColour).toHaveLength(0);

    // Add a rule to B (distinct from A's rule).
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Add rule"), { target: { value: "nodeColour" } });
    });
    const bRules = getActiveView().ruleSets.nodeColour;
    expect(bRules).toHaveLength(1);
    expect(bRules[0].id).not.toBe(viewA.ruleSets.nodeColour[0].id);

    // A still has its own single rule.
    const { views } = useBudaStore.getState();
    const stillViewA = views.find(v => v.id === viewA.id)!;
    expect(stillViewA.ruleSets.nodeColour).toHaveLength(1);
    expect(stillViewA.ruleSets.nodeColour[0].id).not.toBe(bRules[0].id);
  });
});

// ---------------------------------------------------------------------------
// Manual override precedence
// ---------------------------------------------------------------------------

describe("Phase 4 — manual override precedence", () => {
  it("setting a colour override persists under the node id", async () => {
    render(<App />);

    // Add a node and select it
    await addRootNode();
    const { nodes } = getActiveView().graph;
    expect(nodes).toHaveLength(1);
    const nodeId = nodes[0].id;

    await selectNodeInCy(nodeId);

    // The override pickers live on the inspector's Style tab.
    await clickInspectorTab("Style");
    const overrideSwatch = screen.getByLabelText("Override colour pink");
    await act(async () => { fireEvent.click(overrideSwatch); });

    expect(getActiveView().manualOverrides[nodeId]?.nodeColour).toBe("pink");
  });

  it("reset all overrides clears the entry for the node", async () => {
    render(<App />);

    await addRootNode();
    const nodeId = getActiveView().graph.nodes[0].id;
    await selectNodeInCy(nodeId);

    await clickInspectorTab("Style");
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Override colour red"));
    });
    expect(getActiveView().manualOverrides[nodeId]).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByLabelText("Reset all overrides"));
    });

    expect(getActiveView().manualOverrides[nodeId]).toBeUndefined();
  });

  it("override appears in persisted view state (survives round-trip through store)", async () => {
    render(<App />);
    await addRootNode();
    const nodeId = getActiveView().graph.nodes[0].id;
    await selectNodeInCy(nodeId);
    await clickInspectorTab("Style");
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Override colour blue"));
    });

    // The store's view object is the same one loadSave would serialize.
    const { views } = useBudaStore.getState();
    const persisted = views.find(v => v.id === getActiveView().id)!;
    expect(persisted.manualOverrides[nodeId].nodeColour).toBe("blue");
  });
});

// ---------------------------------------------------------------------------
// Tree markers (◆ override, colour dot)
// ---------------------------------------------------------------------------

describe("Phase 4 — tree indicators", () => {
  it("node with an active override shows ◆ marker in the tree", async () => {
    render(<App />);
    await addRootNode();
    const nodeId = getActiveView().graph.nodes[0].id;
    await selectNodeInCy(nodeId);

    await clickInspectorTab("Style");
    await act(async () => {
      fireEvent.click(screen.getByLabelText("Override colour pink"));
    });

    // The tree row for the node should contain the ◆ marker. The tree always
    // lives in the middle panel and shows every node. Since the unified
    // pipeline panel made the TableView always visible too, "Node n1" can
    // appear in both surfaces — pick the one inside .side-panel-node.
    const anchor = screen
      .getAllByText("Node n1")
      .map(el => el.closest(".side-panel-node"))
      .find((el): el is HTMLElement => el !== null);
    expect(anchor).toBeTruthy();
    expect(within(anchor as HTMLElement).getByText("◆")).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Inspector content
// ---------------------------------------------------------------------------

describe("Phase 4 — node inspector", () => {
  it("selecting a node shows its system variables on the System tab", async () => {
    render(<App />);
    await addRootNode();
    const nodeId = getActiveView().graph.nodes[0].id;
    await selectNodeInCy(nodeId);

    // System variables live on the System tab.
    await clickInspectorTab("System");
    // is_leaf / depth / child_count / descendant_count rows visible
    // (display labels lost the @ prefix in stage 3 — internal sysVars
    // keys still use @-form for predicate-expression compatibility).
    expect(screen.getByText("is_leaf")).toBeTruthy();
    expect(screen.getByText("depth")).toBeTruthy();
    expect(screen.getByText("child_count")).toBeTruthy();
    expect(screen.getByText("descendant_count")).toBeTruthy();
  });

  it("header shows the node's label", async () => {
    render(<App />);
    await addRootNode();
    const nodeId = getActiveView().graph.nodes[0].id;
    await selectNodeInCy(nodeId);

    // The node label appears both in the tree and the inspector header. Both are "Node n1".
    expect(screen.getAllByText("Node n1").length).toBeGreaterThanOrEqual(2);
  });
});

// ---------------------------------------------------------------------------
// Phase 5 — edge inspector
// ---------------------------------------------------------------------------

describe("Phase 5 — edge inspector", () => {
  async function addTwoNodesAndEdge() {
    await addRootNode();
    await addRootNode();
    const nodes = getActiveView().graph.nodes;
    const [a, b] = [nodes[0].id, nodes[1].id];
    // Drive an edge add through the store, since App.tsx doesn't expose a
    // UI-only path to create canonical edges from the Phase 4 test rig.
    const { mutate } = useBudaStore.getState();
    await act(async () => {
      mutate(draft => {
        const view = draft.views.find(v => v.id === draft.activeViewId);
        if (!view) return;
        view.graph.edges.push({ id: "e-test", a, b });
        view.graph.nextId = view.graph.nextId + 1;
      });
    });
    return "e-test";
  }

  it("selecting an edge shows the EdgeInspector with endpoint labels", async () => {
    render(<App />);
    const edgeId = await addTwoNodesAndEdge();
    await selectNodeInCy(edgeId); // Cy tap handler routes by id, same helper works for edges
    // Header format: "Edge: <aLabel> — <bLabel>". Labels are "Node n1" /
    // "Node n2" (default). The em-dash uniquely identifies the
    // EdgeInspector header since Cy labels don't contain " — ".
    expect(screen.getByText(/Edge: .* — .*/)).toBeTruthy();
  });

  it("EdgeInspector override pickers write to manualOverrides keyed by edge id", async () => {
    render(<App />);
    const edgeId = await addTwoNodesAndEdge();
    await selectNodeInCy(edgeId);
    // Override pickers live on the Style tab; Endpoints is the default.
    await clickInspectorTab("Style");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Override colour red" }));
    });
    expect(getActiveView().manualOverrides[edgeId]?.edgeColour).toBe("red");
  });
});

// ---------------------------------------------------------------------------
// Phase 5 — rule trace panel (spec §5.8)
// ---------------------------------------------------------------------------

describe("Phase 5 — rule trace panel", () => {
  it("NodeInspector omits the Trace tab when the view has no rules", async () => {
    render(<App />);
    await addRootNode();
    const nodeId = getActiveView().graph.nodes[0].id;
    await selectNodeInCy(nodeId);
    // The Trace tab is hidden (rather than disabled) when no node-property
    // rules exist — the strip's promise is "every visible tab has content".
    expect(screen.queryByRole("tab", { name: "Trace" })).toBeNull();
  });

  it("NodeInspector exposes the Trace tab when the view has at least one rule, and clicking it reveals the trace", async () => {
    render(<App />);
    await addRootNode();

    // Create a node rule via the Add dropdown, then go back to see the
    // RulesPanel (not necessary — adding is enough).
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Add rule"), { target: { value: "nodeColour" } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Back to Rules" }));
    });

    const nodeId = getActiveView().graph.nodes[0].id;
    await selectNodeInCy(nodeId);

    const traceTab = screen.getByRole("tab", { name: "Trace" });
    expect(traceTab).toBeTruthy();
    expect(traceTab.getAttribute("aria-selected")).toBe("false");

    await clickInspectorTab("Trace");
    expect(traceTab.getAttribute("aria-selected")).toBe("true");
    // The default new rule has predicate "" which renders as "(always)".
    // It also appears in the left-panel RulesPanel row, so there are >=2 matches.
    expect(screen.getAllByText("(always)").length).toBeGreaterThanOrEqual(1);
  });
});
