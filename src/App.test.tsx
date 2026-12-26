// @vitest-environment jsdom
//
// Integration tests for App event wiring. Cytoscape is mocked at the module
// level so that renderGraph is a no-op and the cy instance is our MockCy.
// This lets us test the Cytoscape-event → React-state → DOM chain without a
// real browser and without the async race conditions of Playwright.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Profiler, type ReactElement } from "react";
import { render, screen, act, cleanup, fireEvent } from "@testing-library/react";
import App from "./App";
import { MockCy, MockElement, MockLayout, type MockEvent } from "./test-utils/mockCy";
import JSZip from "jszip";
import { resetStoreForTesting, useBudaStore } from "./store";
import { PALETTE } from "./styling";

// ---------------------------------------------------------------------------
// Module mocks — must be at top level (vi.mock is hoisted)
// ---------------------------------------------------------------------------

let mockCy: MockCy;

vi.mock("./renderer", () => ({
  initCytoscape: () => mockCy,
  renderGraph: vi.fn(),
  applyRuleHighlight: vi.fn(),
  fitToContent: vi.fn(),
}));

beforeEach(() => { mockCy = new MockCy(); MockLayout.recorded = []; resetStoreForTesting(); });
afterEach(() => { cleanup(); });

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A tap event targeting a node element with the given id. */
function nodeTap(id: string, mods: Partial<MouseEvent> = {}): MockEvent {
  return { target: new MockElement(id), originalEvent: mods };
}

/** A tap event targeting an edge element with the given id. */
function edgeTap(id: string, mods: Partial<MouseEvent> = {}): MockEvent {
  return { target: new MockElement(id, {}, "edge"), originalEvent: mods };
}

/** A tap event targeting the canvas background (cy itself). */
function backgroundTap(): MockEvent {
  return { target: mockCy, originalEvent: {}, position: { x: 100, y: 100 } };
}

/** A drag event targeting a node element with the given id. */
function nodeDrag(id: string): MockEvent {
  const el = new MockElement(id);
  return { target: el, originalEvent: {} };
}

// ---------------------------------------------------------------------------
// Selection wiring
// ---------------------------------------------------------------------------

describe("App — selection", () => {
  it("tapping a node selects it", async () => {
    render(<App />);
    await act(async () => { mockCy.trigger("tap", nodeTap("n1")); });
    // 1 selected → tip shows rename hint
    expect(screen.getByText(/Click on node in list to rename/)).toBeTruthy();
  });

  it("tapping a second node with Shift adds to selection", async () => {
    render(<App />);
    await act(async () => {
      mockCy.trigger("tap", nodeTap("n1"));
      mockCy.trigger("tap", nodeTap("n2", { shiftKey: true }));
    });
    expect(screen.getByText("Connect nodes")).toBeTruthy();
  });

  it("tapping the background clears selection", async () => {
    render(<App />);
    await act(async () => {
      mockCy.trigger("tap", nodeTap("n1"));
      mockCy.trigger("tap", nodeTap("n2", { shiftKey: true }));
    });
    expect(screen.getByText("Connect nodes")).toBeTruthy();

    await act(async () => { mockCy.trigger("tap", backgroundTap()); });
    expect(screen.queryByText("Connect nodes")).toBeNull();
  });

  it("plain tap on a node replaces the selection (not additive)", async () => {
    render(<App />);
    await act(async () => {
      mockCy.trigger("tap", nodeTap("n1"));
      mockCy.trigger("tap", nodeTap("n2", { shiftKey: true }));
    });
    expect(screen.getByText("Connect nodes")).toBeTruthy();

    // plain tap on n3 replaces selection with just {n3}
    await act(async () => { mockCy.trigger("tap", nodeTap("n3")); });
    expect(screen.queryByText("Connect nodes")).toBeNull();
    expect(screen.getByText(/Click on node in list to rename/)).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Connect button / drag interaction
// ---------------------------------------------------------------------------

describe("App — connect button visibility", () => {
  it("shows connect button when exactly 2 nodes are selected", async () => {
    render(<App />);
    await act(async () => {
      mockCy.trigger("tap", nodeTap("n1"));
      mockCy.trigger("tap", nodeTap("n2", { shiftKey: true }));
    });
    expect(screen.getByText("Connect nodes")).toBeTruthy();
  });

  it("hides connect button immediately when drag starts", async () => {
    render(<App />);
    await act(async () => {
      mockCy.trigger("tap", nodeTap("n1"));
      mockCy.trigger("tap", nodeTap("n2", { shiftKey: true }));
    });
    expect(screen.getByText("Connect nodes")).toBeTruthy();

    await act(async () => { mockCy.trigger("drag", nodeDrag("n1")); });
    expect(screen.queryByText("Connect nodes")).toBeNull();
  });

  it("connect button does not reappear after dragfree", async () => {
    render(<App />);
    await act(async () => {
      mockCy.trigger("tap", nodeTap("n1"));
      mockCy.trigger("tap", nodeTap("n2", { shiftKey: true }));
      mockCy.trigger("drag", nodeDrag("n1"));
      mockCy.trigger("dragfree", nodeDrag("n1"));
    });
    expect(screen.queryByText("Connect nodes")).toBeNull();
  });
});

describe("App — delete a link", () => {
  it("selects an edge and deletes it with Delete", async () => {
    render(<App />);
    await act(async () => {
      mockCy.trigger("tap", edgeTap("e1"));
    });

    expect(screen.getByText(/Delete to remove/)).toBeTruthy();

    await act(async () => {
      fireEvent.keyDown(window, { key: "Delete" });
    });

    expect(screen.queryByText(/Delete to remove/)).toBeNull();
  });
});

describe("App — group into parent", () => {
  it("creates a parent from the selected nodes via the status-bar button", async () => {
    render(<App />);
    await act(async () => {
      mockCy.trigger("tap", { target: mockCy, originalEvent: { ctrlKey: true }, position: { x: 100, y: 100 } });
      mockCy.trigger("tap", { target: mockCy, originalEvent: { ctrlKey: true }, position: { x: 200, y: 100 } });
      mockCy.trigger("tap", nodeTap("n1"));
      mockCy.trigger("tap", nodeTap("n2", { shiftKey: true }));
    });

    // Both transient CTAs show: Group into parent (sibling nodes share
    // a parent — the implicit root) and Connect nodes (2 non-ancestor-
    // related nodes selected). Both live in the status-bar action group.
    expect(screen.getByRole("button", { name: "Connect nodes" })).toBeTruthy();
    const groupBtn = screen.getByRole("button", { name: "Group into parent" });
    fireEvent.click(groupBtn);

    // After grouping, selection moves to the new parent node.
    expect(screen.queryByRole("button", { name: "Connect nodes" })).toBeNull();
    expect(screen.getByText(/Click on node in list to rename/)).toBeTruthy();
  });

  it("does not offer grouping when selected nodes have different parents", async () => {
    render(<App />);
    await act(async () => {
      mockCy.trigger("tap", { target: mockCy, originalEvent: { ctrlKey: true }, position: { x: 100, y: 100 } });
      mockCy.trigger("tap", { target: mockCy, originalEvent: { ctrlKey: true }, position: { x: 200, y: 100 } });
      mockCy.trigger("tap", nodeTap("n1", { ctrlKey: true }));
      mockCy.trigger("tap", nodeTap("n2"));
      mockCy.trigger("tap", nodeTap("n3", { shiftKey: true }));
    });

    // The Group button is conditional on canGroupSelectedNodes (all
    // top-level selections share a single parent); a mixed-parent
    // selection hides it entirely.
    expect(screen.queryByRole("button", { name: "Group into parent" })).toBeNull();
  });
});

describe("App — root node UI", () => {
  it("adds a top-level node from the virtual root row", async () => {
    render(<App />);

    expect(screen.getByText("Root")).toBeTruthy();
    expect(screen.queryByText("+ Add node")).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });

    // "Node n1" appears in the tree AND in the always-visible TableView
    // (derived raw data). The pipeline panel shows both surfaces at once.
    expect(screen.getAllByText("Node n1").length).toBeGreaterThan(0);
  });


});

describe("App — selection ↔ table highlight wiring", () => {
  it("selecting a leaf node highlights its backing row in the Data tab", async () => {
    render(<App />);
    // Add a top-level node so a row exists in the derived raw data.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });

    // Select that node via the canvas mock.
    const { views, activeViewId } = useBudaStore.getState();
    const view = views.find(v => v.id === activeViewId)!;
    const nodeId = view.graph.nodes[0].id;
    await act(async () => { mockCy.trigger("tap", nodeTap(nodeId)); });

    // graphToRawData keys annotation rows under node.id, so the row's
    // __rowId === nodeId. The row is the one tagged with the selected
    // class + aria-selected.
    const row = screen.getByTestId(`row-${nodeId}`);
    expect(row.className).toMatch(/table-view__row--selected/);
    expect(row.getAttribute("aria-selected")).toBe("true");
  });

  it("selecting a parent node highlights every leaf row in its subtree", async () => {
    render(<App />);
    // Build: parent (n1) → child (n2). Parent selection should
    // highlight n2's row, since parents have no row of their own and
    // map to the equivalence class of leaf rows underneath them.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });
    const { views: v1, activeViewId: a1 } = useBudaStore.getState();
    const parentId = v1.find(v => v.id === a1)!.graph.nodes[0].id;

    // Ctrl-tap on the parent adds a child of that node (useSelection.ts).
    await act(async () => {
      mockCy.trigger("tap", nodeTap(parentId, { ctrlKey: true }));
    });
    const { views: v2, activeViewId: a2 } = useBudaStore.getState();
    const view = v2.find(v => v.id === a2)!;
    const childId = view.graph.nodes.find(n => n.parent === parentId)!.id;

    // Now select the parent (plain tap).
    await act(async () => { mockCy.trigger("tap", nodeTap(parentId)); });

    // The leaf row (child) should be highlighted; the parent has no row.
    const childRow = screen.getByTestId(`row-${childId}`);
    expect(childRow.className).toMatch(/table-view__row--selected/);
  });
});

describe("App — unified pipeline panel", () => {
  it("renders the three pipeline sections (Data → Projection → Formatting Rules) in one scroll", () => {
    render(<App />);

    // All three SectionHeader labels are visible at once — no tab switching.
    expect(screen.getByText("Data")).toBeTruthy();
    expect(screen.getByText("Projection")).toBeTruthy();
    expect(screen.getByText("Formatting Rules")).toBeTruthy();
    // Tree (middle panel) is also always visible.
    expect(screen.getByText("Root")).toBeTruthy();
  });

  it("shows Save/Load workspace actions and the table in the same panel as Projection", () => {
    render(<App />);

    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Load…|^Reload…/ })).toBeTruthy();
    // Empty graph — table is always editable, so shows "+ Add row".
    expect(screen.getByRole("button", { name: /Add row/ })).toBeTruthy();
    // Projection content (its preview placeholder) and the Data table coexist.
    expect(screen.getByText("No columns selected")).toBeTruthy();
  });

  it("does not show projection in the title bar", () => {
    render(<App />);

    // Projection lives in the unified pipeline panel, not the title bar.
    expect(screen.queryByText(/View projection:/)).toBeNull();
  });

  it("projection panel reflects columns when a node is created", async () => {
    render(<App />);

    expect(screen.getByText("No columns selected")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });

    expect(screen.queryByText(/View projection:/)).toBeNull();
    expect(screen.getAllByText("level_1").length).toBeGreaterThan(0);
  });

  it("editing a cell in the table does not clear the graph when projection is empty", async () => {
    render(<App />);

    // Start with default empty projection; create a node to generate derived raw data.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });

    // "Node n1" now appears in both the tree and the TableView — scope the
    // edit to the TableView's <tbody> cell. Both surfaces are always visible
    // in the unified pipeline panel; no tab switch needed.
    const tableRow = Array.from(document.querySelectorAll("tbody tr"))
      .find(tr => tr.textContent?.includes("Node n1"));
    expect(tableRow).toBeTruthy();
    const emptyCell = tableRow!.querySelector("td.table-view__cell--editable");
    expect(emptyCell).toBeTruthy();

    await act(async () => {
      fireEvent.click(emptyCell!);
    });

    // The search box also renders an <input type="text">, so scope the
    // textbox query to the table-cell editor rather than relying on
    // getByRole("textbox") which would now be ambiguous.
    const input = document.querySelector(
      "input.table-view__cell-input",
    ) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { value: "eee" } });
      fireEvent.keyDown(input, { key: "Enter" });
    });

    // The edited label appears in the tree (always visible).
    expect(screen.getAllByText("eee").length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Multi-view
// ---------------------------------------------------------------------------

// Helpers scoped to the multi-projection tests.
function getProjectionDropdown(): HTMLSelectElement {
  return screen.getByLabelText<HTMLSelectElement>("Current Projection");
}
function clickAddProjection() {
  fireEvent.click(screen.getByRole("button", { name: "Add Projection" }));
}
function switchToProjection(name: string) {
  const select = getProjectionDropdown();
  const option = Array.from(select.options).find(o => o.text === name);
  if (!option) throw new Error(`No projection named "${name}"`);
  fireEvent.change(select, { target: { value: option.value } });
}

describe("App — multiple views", () => {
  it("renders a single 'Default' projection in the dropdown on first load", () => {
    render(<App />);
    const select = getProjectionDropdown();
    expect(select.options).toHaveLength(1);
    expect(select.options[0].text).toBe("Default");
  });

  it("Add Projection appends a new blank projection named 'Default (2)'", async () => {
    render(<App />);
    await act(async () => { clickAddProjection(); });
    const select = getProjectionDropdown();
    const names = Array.from(select.options).map(o => o.text);
    expect(names).toContain("Default (2)");
  });

  it("new projections start with the same nodes (same canonical graph) but blank rules", async () => {
    render(<App />);

    // Add a node in Default
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });
    // "Node n1" appears in tree + always-visible TableView.
    expect(screen.getAllByText("Node n1").length).toBeGreaterThan(0);

    // Add Projection creates a blank-rules projection and switches to it
    await act(async () => { clickAddProjection(); });

    // Same canonical graph → n1 is still visible
    expect(screen.getAllByText("Node n1").length).toBeGreaterThan(0);

    // But the ruleSets must be empty in the new projection
    const { views, activeViewId } = useBudaStore.getState();
    const active = views.find(v => v.id === activeViewId)!;
    expect(active.ruleSets.nodeColour).toHaveLength(0);
    expect(active.manualOverrides).toEqual({});
  });

  it("graph edits in one projection do not propagate to the other (per-view graph)", async () => {
    render(<App />);

    // n1 in Default
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });

    // Add Projection — switches to Default (2). At this instant both views
    // reference the same graph snapshot, so n1 is visible (tree + table).
    await act(async () => { clickAddProjection(); });
    expect(screen.getAllByText("Node n1").length).toBeGreaterThan(0);

    // Add a second node from the new projection — only its view.graph mutates.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });
    expect(screen.getAllByText("Node n2").length).toBeGreaterThan(0);

    // Switch back to Default — n2 is NOT there.
    await act(async () => { switchToProjection("Default"); });
    expect(screen.getAllByText("Node n1").length).toBeGreaterThan(0);
    expect(screen.queryByText("Node n2")).toBeNull();
  });

  it("deletes a projection via ⋯ menu > Delete and switches to the preceding one", async () => {
    render(<App />);

    await act(async () => { clickAddProjection(); });
    // Active projection is now "Default (2)"
    expect(getProjectionDropdown().value).toBe(
      Array.from(getProjectionDropdown().options).find(o => o.text === "Default (2)")!.value,
    );

    // Confirm the confirm() dialog
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Projection menu" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    });

    const names = Array.from(getProjectionDropdown().options).map(o => o.text);
    expect(names).toEqual(["Default"]);
    confirmSpy.mockRestore();
  });

  it("renames a projection via ⋯ menu > Rename", async () => {
    render(<App />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Projection menu" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    });

    const input = screen.getByLabelText<HTMLInputElement>("Rename projection");
    await act(async () => {
      fireEvent.change(input, { target: { value: "My View" } });
      fireEvent.keyDown(input, { key: "Enter" });
    });

    const names = Array.from(getProjectionDropdown().options).map(o => o.text);
    expect(names).toContain("My View");
    expect(names).not.toContain("Default");
  });

  it("Delete menuitem is disabled when only one projection exists", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Projection menu" }));
    const deleteBtn = screen.getByRole<HTMLButtonElement>("menuitem", { name: "Delete" });
    expect(deleteBtn.disabled).toBe(true);
  });

  it("selection is cleared when switching projections", async () => {
    render(<App />);
    await act(async () => { mockCy.trigger("tap", nodeTap("n1")); });
    expect(screen.getByText(/Click on node in list to rename/)).toBeTruthy();

    await act(async () => { clickAddProjection(); });
    // Active projection is now blank Default (2) — switch back to Default
    await act(async () => { switchToProjection("Default"); });

    // After switching, selection is cleared → no rename hint
    expect(screen.queryByText(/Click on node in list to rename/)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// CSV import
// ---------------------------------------------------------------------------

describe("App — CSV import", () => {
  it("shows the import dialog when a CSV file is dropped on the canvas", async () => {
    const { getByTestId } = render(<App />);

    const csvContent = "dept,name,reports_to\nEng,Alice,\nEng,Bob,\n";
    const csvFile = new File([csvContent], "org.csv", { type: "text/csv" });

    await act(async () => {
      fireEvent.drop(getByTestId("graph-canvas"), {
        dataTransfer: { files: [csvFile] },
      });
    });

    // Wait for file.text() promise to resolve
    await act(async () => {});

    expect(screen.getByRole("dialog", { name: "Import CSV" })).toBeTruthy();
    // All CSV columns should appear as available
    expect(screen.getByRole("button", { name: "Add dept to hierarchy" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add name to hierarchy" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add reports_to to hierarchy" })).toBeTruthy();
  });

  it("Cancel closes the dialog without changing the graph", async () => {
    const { getByTestId } = render(<App />);

    const csvFile = new File(["a,b\n1,2\n"], "x.csv", { type: "text/csv" });
    await act(async () => {
      fireEvent.drop(getByTestId("graph-canvas"), { dataTransfer: { files: [csvFile] } });
    });
    await act(async () => {});

    expect(screen.getByRole("dialog", { name: "Import CSV" })).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    });

    expect(screen.queryByRole("dialog", { name: "Import CSV" })).toBeNull();
    // Graph should still be empty — "Root" is still the only entry in the tree
    expect(screen.getByText("Root")).toBeTruthy();
  });

  it("Import button is disabled until at least one hierarchy column is selected", async () => {
    const { getByTestId } = render(<App />);

    const csvFile = new File(["col1,col2\na,b\n"], "data.csv", { type: "text/csv" });
    await act(async () => {
      fireEvent.drop(getByTestId("graph-canvas"), { dataTransfer: { files: [csvFile] } });
    });
    await act(async () => {});

    const importBtn = screen.getByRole<HTMLButtonElement>("button", { name: "Import" });
    expect(importBtn.disabled).toBe(true);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add col1 to hierarchy" }));
    });

    expect(importBtn.disabled).toBe(false);
  });

  it("builds a graph from the selected hierarchy columns and closes the dialog", async () => {
    const { getByTestId } = render(<App />);

    const csvContent = "dept,name,reports_to\nEng,Alice,\nEng,Bob,\n";
    const csvFile = new File([csvContent], "org.csv", { type: "text/csv" });

    await act(async () => {
      fireEvent.drop(getByTestId("graph-canvas"), { dataTransfer: { files: [csvFile] } });
    });
    await act(async () => {});

    // Select hierarchy: dept → name (order matters)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add dept to hierarchy" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add name to hierarchy" }));
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Import" }));
    });

    // Dialog closed
    expect(screen.queryByRole("dialog", { name: "Import CSV" })).toBeNull();

    // Sidebar tree + always-visible TableView both render imported nodes,
    // so each label appears more than once.
    expect(screen.getAllByText("Eng").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Alice").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Bob").length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// CSV worker fallback — guards the main-thread recovery path
//
// jsdom has no Worker global, so the "normal" CSV tests above already take
// the main-thread path. These tests install a mock Worker that simulates
// browser failure modes (Vite 8 CJS→ESM interop can trip module-worker
// onerror on some environments) to confirm that `handleCsvFile`:
//   1. falls back when the Worker constructor throws
//   2. falls back when the worker emits onerror before settling a result
//   3. does NOT double-fire the fallback when onerror arrives after a
//      successful message (the `settled` flag)
// ---------------------------------------------------------------------------

describe("App — CSV worker fallback", () => {
  afterEach(() => {
    // Clean up the mock Worker after each test.
    delete (globalThis as unknown as { Worker?: unknown }).Worker;
  });

  function installWorker(impl: new (...args: unknown[]) => unknown) {
    (globalThis as unknown as { Worker: unknown }).Worker = impl;
  }

  it("falls back to main-thread parsing when the Worker constructor throws", async () => {
    class ThrowingWorker {
      constructor() { throw new Error("cannot create worker"); }
    }
    installWorker(ThrowingWorker);

    const { getByTestId } = render(<App />);
    const csv = new File(["a,b\n1,2\n"], "x.csv", { type: "text/csv" });
    await act(async () => {
      fireEvent.drop(getByTestId("graph-canvas"), { dataTransfer: { files: [csv] } });
    });
    await act(async () => {});

    // Import dialog appears (main-thread path succeeded)
    expect(screen.getByRole("dialog", { name: "Import CSV" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add a to hierarchy" })).toBeTruthy();
    // No error banner surfaced
    expect(screen.queryByText(/Failed to parse CSV/)).toBeNull();
  });

  it("falls back silently when worker.onerror fires before any message", async () => {
    class FailingWorker {
      onmessage: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      constructor() {
        // Fire onerror asynchronously so the caller has time to attach handlers.
        queueMicrotask(() => this.onerror?.(new Event("error")));
      }
      postMessage() { /* no-op — error fires first */ }
      terminate() { /* no-op */ }
    }
    installWorker(FailingWorker);

    const { getByTestId } = render(<App />);
    const csv = new File(["col1,col2\nx,y\n"], "x.csv", { type: "text/csv" });
    await act(async () => {
      fireEvent.drop(getByTestId("graph-canvas"), { dataTransfer: { files: [csv] } });
    });
    // One extra tick for queueMicrotask + file.text() resolution
    await act(async () => {});
    await act(async () => {});

    expect(screen.getByRole("dialog", { name: "Import CSV" })).toBeTruthy();
    expect(screen.queryByText(/Failed to parse CSV/)).toBeNull();
  });

  it("does NOT double-fire the fallback when onerror arrives after a successful message", async () => {
    // A late onerror (e.g. from terminate()) must not re-parse. If it did,
    // the dialog would be dismissed and re-opened, or we'd see a duplicate
    // set of columns because setPendingCsv would fire twice.
    class LateErrorWorker {
      onmessage: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      postMessage(_msg: unknown) {
        // Reply with a successful parse first…
        queueMicrotask(() => {
          this.onmessage?.({
            data: { type: "ok", rows: [{ fromWorker: "1" }], columns: ["fromWorker"] },
          });
          // …then fire onerror as if the worker died afterwards.
          queueMicrotask(() => this.onerror?.(new Event("error")));
        });
      }
      terminate() { /* no-op */ }
    }
    installWorker(LateErrorWorker);

    const { getByTestId } = render(<App />);
    const csv = new File(["fallbackCol\nx\n"], "x.csv", { type: "text/csv" });
    await act(async () => {
      fireEvent.drop(getByTestId("graph-canvas"), { dataTransfer: { files: [csv] } });
    });
    // Let queueMicrotask chain and file.text() resolve
    await act(async () => {});
    await act(async () => {});
    await act(async () => {});

    // The worker's "fromWorker" column wins. If the late onerror had
    // re-parsed on the main thread, we'd instead see "fallbackCol".
    expect(screen.getByRole("button", { name: "Add fromWorker to hierarchy" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add fallbackCol to hierarchy" })).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Load errors
// ---------------------------------------------------------------------------

describe("App — load error UX", () => {
  it("shows an in-app error banner when a bad .buda.zip is dropped", async () => {
    const { getByTestId } = render(<App />);

    const zip = new JSZip();
    zip.file("data.csv", "level_1,connected\nA,");
    const blob = await zip.generateAsync({ type: "blob" });
    const badZip = new File([blob], "broken.zip", { type: "application/zip" });

    await act(async () => {
      fireEvent.drop(getByTestId("graph-canvas"), { dataTransfer: { files: [badZip] } });
    });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Failed to load BuDa file/i);
    expect(alert.textContent).toMatch(/missing data\.csv or buda\.json/i);
  });
});

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

function getSearchInput(): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>(/Search nodes/);
}

describe("App — search", () => {
  it("name mode: typing replaces selection with substring matches against node.label", async () => {
    render(<App />);
    // Build three nodes: Node n1, Node n2, Node n3.
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
      });
    }

    const input = getSearchInput();
    await act(async () => { fireEvent.change(input, { target: { value: "n2" } }); });

    // Selection is now exactly the node whose label contains "n2".
    const { views, activeViewId } = useBudaStore.getState();
    const view = views.find(v => v.id === activeViewId)!;
    const n2 = view.graph.nodes.find(n => n.label === "Node n2")!;
    // The inspector header reflects the selected node — single match.
    expect(screen.getAllByText("Node n2").length).toBeGreaterThan(0);
    // The selected row in the data table corresponds to n2.
    const row = screen.getByTestId(`row-${n2.id}`);
    expect(row.className).toMatch(/table-view__row--selected/);
  });

  it("clearing the search query clears the selection", async () => {
    render(<App />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });
    const input = getSearchInput();
    await act(async () => { fireEvent.change(input, { target: { value: "n1" } }); });
    // Confirm a selection exists.
    expect(screen.getByText(/Click on node in list to rename/)).toBeTruthy();
    // Clear → status-bar tip flips back to the no-selection variant.
    await act(async () => { fireEvent.change(input, { target: { value: "" } }); });
    expect(screen.getByText(/⌘\/Ctrl\+click to add a node/)).toBeTruthy();
  });

  it("toggling to expression mode converts the name query to LOWER(@label) LIKE …", async () => {
    render(<App />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });
    const input = getSearchInput();
    await act(async () => { fireEvent.change(input, { target: { value: "Alice" } }); });

    const toggle = screen.getByRole("switch", { name: /Click to switch to expression mode/ });
    await act(async () => { fireEvent.click(toggle); });

    // The input now carries the canonical expression form, lower-cased.
    const expr = screen.getByLabelText<HTMLInputElement>(/Search nodes/);
    expect(expr.value).toBe("LOWER(@label) LIKE '%alice%'");
  });

  it("toggling back from expression mode recovers the literal when the predicate has the canonical shape", async () => {
    render(<App />);
    const input = getSearchInput();
    // Start in expression mode and type the canonical form directly.
    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: /Click to switch to expression mode/ }));
    });
    await act(async () => {
      fireEvent.change(getSearchInput(), { target: { value: "LOWER(@label) LIKE '%alice%'" } });
    });
    // Flip back; the input shows the inner literal.
    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: /Click to switch to name mode/ }));
    });
    expect(getSearchInput().value).toBe("alice");
    // Same input shape as the original name form — round-trippable.
    expect(input).toBe(input); // (sanity)
  });

  it("expression mode: predicate evaluates against node context (e.g. @is_leaf)", async () => {
    render(<App />);
    // Build a parent → child structure so n1 is non-leaf and n2 is leaf.
    await act(async () => {
      mockCy.trigger("tap", { target: mockCy, originalEvent: { ctrlKey: true }, position: { x: 100, y: 100 } });
    });
    const { views: v1, activeViewId: a1 } = useBudaStore.getState();
    const parentId = v1.find(v => v.id === a1)!.graph.nodes[0].id;
    await act(async () => {
      mockCy.trigger("tap", nodeTap(parentId, { ctrlKey: true }));
    });
    const { views: v2, activeViewId: a2 } = useBudaStore.getState();
    const view = v2.find(v => v.id === a2)!;
    const childId = view.graph.nodes.find(n => n.parent === parentId)!.id;

    // Switch to expression mode and search for leaves.
    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: /Click to switch to expression mode/ }));
    });
    await act(async () => {
      fireEvent.change(getSearchInput(), { target: { value: "@is_leaf" } });
    });

    // Only the child is a visual leaf; the parent has children.
    const childRow = screen.getByTestId(`row-${childId}`);
    expect(childRow.className).toMatch(/table-view__row--selected/);
  });

  it("'Use as rule' appears once a query has matches, and clicking it seeds a new nodeColour rule", async () => {
    render(<App />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });
    await act(async () => {
      fireEvent.change(getSearchInput(), { target: { value: "n1" } });
    });

    // Promote to a rule.
    const useAsRule = screen.getByRole("button", { name: "Use as rule" });
    await act(async () => { fireEvent.click(useAsRule); });

    // A new nodeColour rule was added with the canonical predicate form.
    const { views, activeViewId } = useBudaStore.getState();
    const view = views.find(v => v.id === activeViewId)!;
    expect(view.ruleSets.nodeColour).toHaveLength(1);
    expect(view.ruleSets.nodeColour[0].predicate).toBe("LOWER(@label) LIKE '%n1%'");
    // Editor opens; the search box clears.
    expect(screen.getByText("Edit Rule")).toBeTruthy();
    expect(getSearchInput().value).toBe("");
  });
});

// ---------------------------------------------------------------------------
// Auto-layout
// ---------------------------------------------------------------------------

describe("App — auto-layout", () => {
  it("Layout button opens a menu listing the built-in Cytoscape layouts", async () => {
    render(<App />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Layout/ }));
    });
    // Menu items by their friendly labels — every built-in we expose.
    expect(screen.getByRole("menuitem", { name: "Force-directed" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Hierarchical" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Circle" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Concentric" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Grid" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Random" })).toBeTruthy();
  });

  it("clicking a layout item runs the matching Cytoscape layout against the whole graph when nothing is selected", async () => {
    render(<App />);
    // Add a couple of nodes so cy.elements() is non-empty.
    for (let i = 0; i < 2; i++) {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
      });
    }

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Layout/ }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Grid" }));
    });

    // Layout was created with the right name and run() was called.
    // fit:false: Cytoscape's own animated fit is computed before the nodes
    // move, from compound boxes that still have their old size. The app
    // frames the result itself when the layout stops (next test).
    const last = MockLayout.recorded.at(-1);
    expect(last).toBeDefined();
    expect(last!.opts).toMatchObject({ name: "grid", animate: true, fit: false });
    expect(last!.ran).toBe(true);
  });

  it("frames what was laid out once the layout has stopped, not before", async () => {
    const { fitToContent } = await import("./renderer");
    vi.mocked(fitToContent).mockClear();
    render(<App />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Add top-level node" })); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Layout/ })); });
    await act(async () => { fireEvent.click(screen.getByRole("menuitem", { name: "Grid" })); });
    // Running: nodes are still on their way. Framing now would measure
    // the old arrangement.
    expect(fitToContent).not.toHaveBeenCalled();

    await act(async () => { mockCy.trigger("layoutstop", { target: mockCy, originalEvent: {} }); });
    expect(fitToContent).toHaveBeenCalledTimes(1);
    const [cy, options] = vi.mocked(fitToContent).mock.calls[0];
    expect(cy).toBe(mockCy);
    // The same framing the layout used to ask Cytoscape for: the laid-out
    // collection, 200 px of margin, free to zoom in on a small result.
    expect(options).toMatchObject({ padding: 200, maxZoom: Infinity, animate: true });
    expect(options!.eles).toBeDefined();
  });

  it("uses Cytoscape's cose layout with randomize:false so re-runs gently improve the existing arrangement", async () => {
    render(<App />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Layout/ }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Force-directed" }));
    });
    const last = MockLayout.recorded.at(-1);
    expect(last!.opts).toMatchObject({ name: "cose", randomize: false });
  });

  it("persists final positions back into the canonical graph on layoutstop", async () => {
    render(<App />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });
    const { views: v0, activeViewId: a0 } = useBudaStore.getState();
    const view0 = v0.find(v => v.id === a0)!;
    const nodeId = view0.graph.nodes[0].id;
    const oldPos = { ...view0.graph.nodes[0].position };

    // The renderer is mocked so MockCy never sees the canonical graph's
    // nodes registered automatically. Register the node here so the
    // applyLayout handler's cy.getElementById(...).position() lookup
    // returns a real element. Then move the cy-side position to mimic
    // what a real layout would have produced.
    const cyNode = new MockElement(nodeId);
    mockCy.registerElement(cyNode);
    cyNode.position({ x: oldPos.x + 100, y: oldPos.y + 50 });

    // Open menu, run any layout, then fire layoutstop manually to
    // exercise the post-layout write-back.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Layout/ }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Grid" }));
    });
    await act(async () => {
      mockCy.trigger("layoutstop", { target: mockCy, originalEvent: {} });
    });

    const { views: v1, activeViewId: a1 } = useBudaStore.getState();
    const view1 = v1.find(v => v.id === a1)!;
    const newPos = view1.graph.nodes.find(n => n.id === nodeId)!.position;
    expect(newPos).toEqual({ x: oldPos.x + 100, y: oldPos.y + 50 });
  });

  it("a collapsed container placed by the layout carries its hidden subtree with it", async () => {
    render(<App />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });
    const boxId = useBudaStore.getState().views[0].graph.nodes[0].id;
    // Cmd-click the box twice: two children, at (40, 60) relative to the
    // tapped element's position.
    const tapAt = (x: number, y: number) => {
      const el = new MockElement(boxId);
      el.position({ x, y });
      return { target: el, originalEvent: { metaKey: true } };
    };
    await act(async () => { mockCy.trigger("tap", tapAt(0, 0)); });
    await act(async () => { mockCy.trigger("tap", tapAt(200, 100)); });
    const before = useBudaStore.getState().views[0].graph.nodes;
    const [childA, childB] = before.filter((n) => n.parent === boxId);
    expect(childA.position).toEqual({ x: 40, y: 60 });
    expect(childB.position).toEqual({ x: 240, y: 160 });

    // Collapsed, the canvas holds only the box, drawn at the centre of its
    // children (140, 110). The layout moves it to (500, 400).
    const cyBox = mockCy.registerElement(new MockElement(boxId));
    cyBox.position({ x: 500, y: 400 });

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Layout/ })); });
    await act(async () => { fireEvent.click(screen.getByRole("menuitem", { name: "Grid" })); });
    await act(async () => { mockCy.trigger("layoutstop", { target: mockCy, originalEvent: {} }); });

    const after = useBudaStore.getState().views[0].graph.nodes;
    const at = (id: string) => after.find((n) => n.id === id)!.position;
    // Both children moved by the box's travel, (+360, +290); their
    // arrangement inside the box is untouched.
    expect(at(childA.id)).toEqual({ x: 400, y: 350 });
    expect(at(childB.id)).toEqual({ x: 600, y: 450 });
  });
});

// ---------------------------------------------------------------------------
// Initial state for large imports (initialCollapse.ts)
//
// renderGraph is mocked, so the collapse state the app settled on is read
// from the AppState argument of its last call.
// ---------------------------------------------------------------------------

describe("App — initial collapse state", () => {
  /** repo › g<i> › s<i> › leaf, with enough edges to exceed the element
   *  budget without a large table: 10 groups × 30 leaves, 8 links each. */
  function largeCsv(): string {
    const lines = ["__rowId,repo,grp,sub,leaf,links"];
    for (let g = 0; g < 10; g++) {
      for (let l = 0; l < 30; l++) {
        const targets = Array.from({ length: 8 }, (_, k) => `rows:r${(g + 1 + k) % 10}_${(l + k) % 30}`);
        lines.push(`r${g}_${l},repo,g${g},s${g},leaf${g}_${l},${targets.join(";")}`);
      }
    }
    return lines.join("\n") + "\n";
  }

  async function importCsv(csv: string, hierarchy: string[], edgeCol: string | null) {
    const utils = render(<App />);
    await act(async () => {
      fireEvent.drop(utils.getByTestId("graph-canvas"), { dataTransfer: { files: [new File([csv], "data.csv", { type: "text/csv" })] } });
    });
    await act(async () => {});
    for (const col of hierarchy) {
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: `Add ${col} to hierarchy` })); });
    }
    if (edgeCol) {
      const dialog = screen.getByRole("dialog", { name: "Import CSV" });
      await act(async () => { fireEvent.change(dialog.querySelector("select")!, { target: { value: edgeCol } }); });
    }
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Import" })); });
    return utils;
  }

  async function lastRender() {
    const { renderGraph } = await import("./renderer");
    const call = vi.mocked(renderGraph).mock.calls.at(-1)!;
    return { graph: call[1], appState: call[2] };
  }

  const idOf = (graph: { nodes: { id: string; label: string }[] }, label: string) => graph.nodes.find((n) => n.label === label)!.id;

  it("a small import opens fully expanded, as before", async () => {
    await importCsv("dept,name\nEng,Alice\nEng,Bob\nOps,Carol\n", ["dept", "name"], null);
    const { appState } = await lastRender();
    expect(appState.collapsed.size).toBe(0);
  });

  it("an import above the element budget opens as a collapsed overview with the top chain opened", async () => {
    await importCsv(largeCsv(), ["repo", "grp", "sub", "leaf"], "links");
    const { graph, appState } = await lastRender();
    expect(graph.nodes.length + graph.edges.length).toBeGreaterThan(2000);
    // The single root is opened; its ten children are the overview.
    expect(appState.collapsed.has(idOf(graph, "repo"))).toBe(false);
    for (let g = 0; g < 10; g++) {
      expect(appState.collapsed.has(idOf(graph, `g${g}`))).toBe(true);
      expect(appState.collapsed.has(idOf(graph, `s${g}`))).toBe(true);
    }
    // The tree shows the root and the overview, not the 300 leaves.
    expect(document.querySelectorAll(".side-panel-node").length).toBe(11);
  });

  it("an import starts from a nested grid, not from the projection's staircase", async () => {
    await importCsv("dept,name\nEng,Bob\nEng,Alice\nOps,Carol\n", ["dept", "name"], null);
    const { graph } = await lastRender();
    const at = (label: string) => graph.nodes.find((n) => n.label === label)!.position;
    // Siblings side by side in label order, although Bob comes first in
    // the file; the staircase put every node 80 px below the previous one.
    expect(at("Alice").y).toBe(at("Bob").y);
    expect(at("Alice").x).toBeLessThan(at("Bob").x);
    // Containers in label order too (to the right, or on the next row),
    // each around its own children.
    const eng = at("Eng"), ops = at("Ops");
    expect(ops.y > eng.y || (ops.y === eng.y && ops.x > eng.x)).toBe(true);
    expect(Math.abs(at("Carol").x - ops.x)).toBeLessThan(1);
    expect(eng.x).toBeCloseTo((at("Alice").x + at("Bob").x) / 2);
    // These are ordinary stored positions: what was imported is what is
    // in the store, for the user to rearrange.
    expect(useBudaStore.getState().views[0].graph.nodes).toEqual(graph.nodes);
  });

  it("frames the canvas once after an import, after the graph is rendered", async () => {
    const { fitToContent, renderGraph } = await import("./renderer");
    vi.mocked(fitToContent).mockClear();
    await importCsv("dept,name\nEng,Alice\nEng,Bob\nOps,Carol\n", ["dept", "name"], null);
    expect(fitToContent).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fitToContent).mock.calls[0][0]).toBe(mockCy);
    // After the render that put the imported graph on the canvas: framing
    // an empty or stale canvas would show nothing.
    const rendersOfImport = vi.mocked(renderGraph).mock.calls
      .map((call, i) => ({ nodes: call[1].nodes.length, order: vi.mocked(renderGraph).mock.invocationCallOrder[i] }))
      .filter((r) => r.nodes === 5);
    expect(rendersOfImport.length).toBeGreaterThan(0);
    expect(vi.mocked(fitToContent).mock.invocationCallOrder[0]).toBeGreaterThan(rendersOfImport[0].order);

    // And only then: later renders leave the viewport to the user.
    await act(async () => { mockCy.trigger("tap", { target: new MockElement("x"), originalEvent: {} }); });
    expect(fitToContent).toHaveBeenCalledTimes(1);
  });

  it("a large import is framed too", async () => {
    const { fitToContent } = await import("./renderer");
    vi.mocked(fitToContent).mockClear();
    await importCsv(largeCsv(), ["repo", "grp", "sub", "leaf"], "links");
    expect(fitToContent).toHaveBeenCalledTimes(1);
  });

  it("the Layout menu is disabled on a large graph, and says why", async () => {
    await importCsv(largeCsv(), ["repo", "grp", "sub", "leaf"], "links");
    const button = screen.getByRole<HTMLButtonElement>("button", { name: /Layout/ });
    expect(button.disabled).toBe(true);
    expect(button.title).toBe("Large graphs are laid out automatically");
    const layoutsBefore = MockLayout.recorded.length;
    await act(async () => { fireEvent.click(button); });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(MockLayout.recorded.length).toBe(layoutsBefore);
  });

  it("the Layout menu stays available on a small graph", async () => {
    await importCsv("dept,name\nEng,Alice\nEng,Bob\nOps,Carol\n", ["dept", "name"], null);
    const button = screen.getByRole<HTMLButtonElement>("button", { name: /Layout/ });
    expect(button.disabled).toBe(false);
    await act(async () => { fireEvent.click(button); });
    expect(screen.getByRole("menuitem", { name: "Grid" })).toBeTruthy();
  });

  it("a projection change on a large graph keeps what was expanded and collapses the rest", async () => {
    await importCsv(largeCsv(), ["repo", "grp", "sub", "leaf"], "links");
    // Open g3 from the tree.
    const row = [...document.querySelectorAll(".side-panel-node")].find((el) => el.textContent?.includes("g3"))!;
    await act(async () => { fireEvent.click(row.querySelector(".side-panel-node__chevron")!); });
    expect((await lastRender()).appState.collapsed.has(idOf((await lastRender()).graph, "g3"))).toBe(false);

    // Drop the "sub" level: every container is rebuilt, groups keep their identity.
    await act(async () => { fireEvent.click(screen.getByRole("checkbox", { name: "sub" })); });
    const { graph, appState } = await lastRender();
    expect(graph.nodes.some((n) => n.label === "s3")).toBe(false);
    expect(appState.collapsed.has(idOf(graph, "repo"))).toBe(false);
    expect(appState.collapsed.has(idOf(graph, "g3"))).toBe(false);
    for (const g of [0, 1, 2, 4, 5, 6, 7, 8, 9]) expect(appState.collapsed.has(idOf(graph, `g${g}`))).toBe(true);
  });

  it("a saved session keeps its saved collapse state, however large", async () => {
    const zip = new JSZip();
    zip.file("data.csv", largeCsv());
    zip.file("buda.json", JSON.stringify({
      version: 3,
      activeViewId: "v1",
      schema: {},
      derivedColumns: [],
      views: [{
        id: "v1", name: "Default",
        projection: { hierarchy: ["repo", "grp", "sub", "leaf"], edge_rule: { type: "column", col: "links", separator: ";" } },
        layout: {}, collapsed: [], viewport: { x: 0, y: 0, zoom: 1 },
        ruleSets: { nodeColour: [], nodeSize: [], nodeVisibility: [], edgeColour: [], edgeWidth: [], edgeVisibility: [] },
        manualOverrides: {},
      }],
    }));
    const blob = await zip.generateAsync({ type: "blob" });
    const { getByTestId } = render(<App />);
    await act(async () => {
      fireEvent.drop(getByTestId("graph-canvas"), { dataTransfer: { files: [new File([blob], "big.buda.zip", { type: "application/zip" })] } });
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    const { graph, appState } = await lastRender();
    expect(graph.nodes.length + graph.edges.length).toBeGreaterThan(2000);
    // Saved with nothing collapsed → opens with nothing collapsed.
    expect(appState.collapsed.size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Style pass and appState
//
// The style pass (rules, aggregates) reads the graph, the rules, the
// overrides and the data. Expanding, collapsing, selecting and hovering
// change appState only, so they must re-render the canvas from the styles
// already computed instead of evaluating every rule again — that pass was
// 83% of a toggle on a 10k-node import.
//
// renderGraph is mocked. Whether a pass ran is read from its arguments: the
// rule-hidden id sets are created by each pass, so the same Set objects in
// two calls mean no pass ran in between.
// ---------------------------------------------------------------------------

describe("App — the style pass runs only when one of its inputs changed", () => {
  async function renderCalls() {
    const { renderGraph } = await import("./renderer");
    return vi.mocked(renderGraph).mock.calls;
  }
  async function highlightCalls() {
    const { applyRuleHighlight } = await import("./renderer");
    return vi.mocked(applyRuleHighlight).mock.calls;
  }

  /** box › (a, b), plus a root leaf c; one colour rule matching everything. */
  async function setup(ui: ReactElement = <App />) {
    const utils = render(ui);
    await act(async () => {
      useBudaStore.getState().mutate((draft) => {
        const view = draft.views[0];
        const at = { x: 0, y: 0 };
        view.graph = {
          nodes: [
            { id: "box", label: "box", parent: null,  sourceRowId: null, position: at, annotation: false },
            { id: "a",   label: "a",   parent: "box", sourceRowId: "ra", position: at, annotation: false },
            { id: "b",   label: "b",   parent: "box", sourceRowId: "rb", position: at, annotation: false },
            { id: "c",   label: "c",   parent: null,  sourceRowId: "rc", position: at, annotation: false },
          ],
          edges: [{ id: "e1", a: "a", b: "c" }],
          nextId: 10,
        };
        view.ruleSets.nodeColour.push({ id: "blue", predicate: "TRUE", property: "nodeColour", value: "blue" });
      });
    });
    (await renderCalls()).length = 0;
    (await highlightCalls()).length = 0;
    return utils;
  }

  /** Runs `action` and reports the renders it caused and whether a style
   *  pass ran, judged against the last render before it. */
  async function during(action: () => void) {
    const calls = await renderCalls();
    // setup() clears the log, so take the baseline from a harmless render.
    await act(async () => { mockCy.trigger("tap", backgroundTap()); });
    const before = calls.at(-1)!;
    const from = calls.length;
    await act(async () => { action(); });
    const caused = calls.slice(from);
    const last = caused.at(-1);
    return {
      renders: caused.length,
      appState: last?.[2],
      styled: last !== undefined && (last[3] !== before[3] || last[4] !== before[4]),
    };
  }

  const chevronOf = (label: string) => {
    const row = [...document.querySelectorAll(".side-panel-node")].find((el) => el.textContent?.includes(label))!;
    return row.querySelector(".side-panel-node__chevron")!;
  };

  it("collapsing and expanding a container re-renders without a style pass", async () => {
    await setup();
    const collapse = await during(() => { fireEvent.click(chevronOf("box")); });
    expect(collapse.renders).toBe(1);
    expect(collapse.appState!.collapsed.has("box")).toBe(true);
    expect(collapse.styled).toBe(false);

    const expand = await during(() => { fireEvent.click(chevronOf("box")); });
    expect(expand.renders).toBe(1);
    expect(expand.appState!.collapsed.has("box")).toBe(false);
    expect(expand.styled).toBe(false);
  });

  it("selecting a node re-renders without a style pass", async () => {
    await setup();
    const r = await during(() => { mockCy.trigger("tap", nodeTap("a")); });
    expect(r.renders).toBe(1);
    expect(r.appState!.selected.has("a")).toBe(true);
    expect(r.styled).toBe(false);
  });

  it("hovering a node re-renders without a style pass", async () => {
    await setup();
    const r = await during(() => { mockCy.trigger("mouseover", { target: new MockElement("c"), originalEvent: {} }); });
    expect(r.appState!.hoveredId).toBe("c");
    expect(r.styled).toBe(false);
  });

  it("a toggle is one React commit, not two", async () => {
    // The old effect set ruleStats and bumped the pipeline version after
    // every render, which committed the whole tree — data table included —
    // a second time per interaction.
    let commits = 0;
    await setup(<Profiler id="app" onRender={() => { commits++; }}><App /></Profiler>);
    const before = commits;
    await act(async () => { fireEvent.click(chevronOf("box")); });
    expect(commits - before).toBe(1);

    // A rule change still needs the second commit: it is how the new match
    // counts and tree colours reach the panels.
    const beforeRule = commits;
    await act(async () => {
      useBudaStore.getState().mutate((draft) => {
        draft.views[0].ruleSets.nodeColour.push({ id: "red", predicate: "TRUE", property: "nodeColour", value: "red" });
      });
    });
    expect(commits - beforeRule).toBe(2);
  });

  it("changing a rule runs a style pass and renders its result", async () => {
    await setup();
    const r = await during(() => {
      useBudaStore.getState().mutate((draft) => {
        draft.views[0].ruleSets.nodeVisibility.push({ id: "hide-c", predicate: "@label = 'c'", property: "nodeVisibility", value: "hidden" });
      });
    });
    expect(r.styled).toBe(true);
    const last = (await renderCalls()).at(-1)!;
    expect(last[3]).toEqual(new Set(["c"]));
  });

  it("editing the graph runs a style pass", async () => {
    await setup();
    const r = await during(() => {
      useBudaStore.getState().mutate((draft) => { draft.views[0].graph.nodes[3].label = "renamed"; });
    });
    expect(r.styled).toBe(true);
  });

  it("a manual override runs a style pass", async () => {
    await setup();
    const r = await during(() => {
      useBudaStore.getState().mutate((draft) => { draft.views[0].manualOverrides["c"] = { nodeVisibility: "hidden" }; });
    });
    expect(r.styled).toBe(true);
    expect((await renderCalls()).at(-1)![3]).toEqual(new Set(["c"]));
  });

  it("a style pass that follows a toggle sees the toggled state", async () => {
    // The skipped pass must not leave a stale closure behind: collapse,
    // then change a rule, and the render that follows has both.
    await setup();
    await during(() => { fireEvent.click(chevronOf("box")); });
    await during(() => {
      useBudaStore.getState().mutate((draft) => {
        draft.views[0].ruleSets.nodeVisibility.push({ id: "hide-c", predicate: "@label = 'c'", property: "nodeVisibility", value: "hidden" });
      });
    });
    const last = (await renderCalls()).at(-1)!;
    expect(last[2].collapsed.has("box")).toBe(true);
    expect(last[3]).toEqual(new Set(["c"]));
  });

  it("rule match counts survive interactions that skip the pass", async () => {
    await setup();
    const count = () => screen.getByTestId("rule-matches-blue").textContent;
    const before = count();
    expect(before).toMatch(/4/);
    await during(() => { fireEvent.click(chevronOf("box")); });
    await during(() => { mockCy.trigger("tap", nodeTap("a")); });
    expect(count()).toBe(before);
  });

  it("tree colours survive interactions that skip the pass", async () => {
    await setup();
    // Each tree row has a dot painted with the node's computed colour.
    const dots = () => [...document.querySelectorAll<HTMLElement>(".side-panel-node__chevron + span")].map((el) => el.style.background);
    const before = dots();
    // The rule paints every node blue; jsdom reports the hex as rgb().
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(PALETTE.blue.slice(i, i + 2), 16));
    expect(before).toEqual(Array(4).fill(`rgb(${r}, ${g}, ${b})`));
    await during(() => { mockCy.trigger("tap", nodeTap("a")); });
    expect(dots()).toEqual(before);
  });

  it("re-applies the hovered rule's highlight after a toggle", async () => {
    // The canvas holds visible elements only. A match that has just been
    // expanded into view was not there when the highlight was painted, and
    // the toggle no longer produces new rule statistics to trigger it.
    await setup();
    await act(async () => { fireEvent.mouseEnter(screen.getByTestId("rule-row-blue")); });
    const calls = await highlightCalls();
    expect(calls.at(-1)![1]).toEqual(new Set(["box", "a", "b", "c"]));

    const n = calls.length;
    await act(async () => { fireEvent.click(chevronOf("box")); });
    expect(calls.length).toBe(n + 1);
    expect(calls.at(-1)![1]).toEqual(new Set(["box", "a", "b", "c"]));

    // Painted after the render of the same commit, not before it.
    const { renderGraph, applyRuleHighlight } = await import("./renderer");
    const lastRender = vi.mocked(renderGraph).mock.invocationCallOrder.at(-1)!;
    const lastHighlight = vi.mocked(applyRuleHighlight).mock.invocationCallOrder.at(-1)!;
    expect(lastHighlight).toBeGreaterThan(lastRender);
  });

  it("selection alone does not repaint the rule highlight", async () => {
    await setup();
    await act(async () => { fireEvent.mouseEnter(screen.getByTestId("rule-row-blue")); });
    const calls = await highlightCalls();
    const n = calls.length;
    await act(async () => { mockCy.trigger("tap", nodeTap("a")); });
    expect(calls.length).toBe(n);
  });
});
