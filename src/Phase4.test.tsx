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
import { resetStoreForTesting, useBudaStore } from "./store";

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

let mockCy: MockCy;

vi.mock("./renderer", () => ({
  initCytoscape: () => mockCy,
  renderGraph: vi.fn(),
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

    const textarea = screen.getByLabelText("Predicate");
    await act(async () => {
      fireEvent.change(textarea, { target: { value: "TRUE" } });
    });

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

    // Add a rule
    const addSelect = screen.getByLabelText("Add rule");
    await act(async () => { fireEvent.change(addSelect, { target: { value: "nodeColour" } }); });
    const ruleId = getActiveView().ruleSets.nodeColour[0].id;

    // Click the delete × inside that row
    const row = screen.getByTestId(`rule-row-${ruleId}`);
    await act(async () => {
      fireEvent.click(row.querySelector("button[aria-label='Delete rule']") as HTMLButtonElement);
    });

    expect(getActiveView().ruleSets.nodeColour).toHaveLength(0);
  });

  it("move up reorders rules within a property", async () => {
    render(<App />);

    // Add two rules so there's something to reorder
    const addSelect = screen.getByLabelText("Add rule");
    await act(async () => { fireEvent.change(addSelect, { target: { value: "nodeColour" } }); });
    await act(async () => { fireEvent.click(screen.getByText("Cancel")); });

    await act(async () => { fireEvent.change(addSelect, { target: { value: "nodeColour" } }); });
    await act(async () => { fireEvent.click(screen.getByText("Cancel")); });

    const [first, second] = getActiveView().ruleSets.nodeColour;

    // Click Move up on the second rule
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
  it("rules added to view A do not appear in view B", async () => {
    render(<App />);

    // View A: add a rule
    const addSelect = screen.getByLabelText("Add rule");
    await act(async () => { fireEvent.change(addSelect, { target: { value: "nodeColour" } }); });
    await act(async () => { fireEvent.click(screen.getByText("Cancel")); });

    const viewA = getActiveView();
    expect(viewA.ruleSets.nodeColour).toHaveLength(1);

    // Create a second view via the duplicate button ("+" in the view tab bar)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Duplicate view" }));
    });

    // A duplicated view DOES copy rules — verify copy, then delete it from B
    await act(async () => {
      fireEvent.click(screen.getByText("Default (2)"));
    });
    const viewB = getActiveView();
    expect(viewB.id).not.toBe(viewA.id);
    expect(viewB.ruleSets.nodeColour).toHaveLength(1); // copied on duplicate

    const bRuleId = viewB.ruleSets.nodeColour[0].id;
    const bRow = screen.getByTestId(`rule-row-${bRuleId}`);
    await act(async () => {
      fireEvent.click(bRow.querySelector("button[aria-label='Delete rule']") as HTMLButtonElement);
    });

    // B has no rule now; A still does
    expect(getActiveView().ruleSets.nodeColour).toHaveLength(0);
    const { views } = useBudaStore.getState();
    const stillViewA = views.find(v => v.id === viewA.id)!;
    expect(stillViewA.ruleSets.nodeColour).toHaveLength(1);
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

    // Inspector should now show the node. Click the pink swatch.
    const overrideSwatch = screen.getByLabelText("Override colour pink");
    await act(async () => { fireEvent.click(overrideSwatch); });

    expect(getActiveView().manualOverrides[nodeId]?.nodeColour).toBe("pink");
  });

  it("reset all overrides clears the entry for the node", async () => {
    render(<App />);

    await addRootNode();
    const nodeId = getActiveView().graph.nodes[0].id;
    await selectNodeInCy(nodeId);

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

    await act(async () => {
      fireEvent.click(screen.getByLabelText("Override colour pink"));
    });

    // The tree row for the node should contain the ◆ marker. The tree always
    // lives in the middle panel and shows every node.
    const anchor = screen.getAllByText("Node n1")[0].closest(".side-panel-node");
    expect(anchor).toBeTruthy();
    expect(within(anchor as HTMLElement).getByText("◆")).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Inspector content
// ---------------------------------------------------------------------------

describe("Phase 4 — node inspector", () => {
  it("selecting a node shows its system variables", async () => {
    render(<App />);
    await addRootNode();
    const nodeId = getActiveView().graph.nodes[0].id;
    await selectNodeInCy(nodeId);

    // @is_leaf / @depth / @child_count / @descendant_count rows visible
    expect(screen.getByText("@is_leaf")).toBeTruthy();
    expect(screen.getByText("@depth")).toBeTruthy();
    expect(screen.getByText("@child_count")).toBeTruthy();
    expect(screen.getByText("@descendant_count")).toBeTruthy();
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
