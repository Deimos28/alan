// @vitest-environment jsdom
//
// Integration tests for App event wiring. Cytoscape is mocked at the module
// level so that renderGraph is a no-op and the cy instance is our MockCy.
// This lets us test the Cytoscape-event → React-state → DOM chain without a
// real browser and without the async race conditions of Playwright.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, cleanup, fireEvent } from "@testing-library/react";
import App from "./App";
import { MockCy, MockElement, type MockEvent } from "./test-utils/mockCy";
import JSZip from "jszip";
import { resetStoreForTesting } from "./store";

// ---------------------------------------------------------------------------
// Module mocks — must be at top level (vi.mock is hoisted)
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
  it("creates a parent from the selected nodes via the context menu", async () => {
    const { getByTestId } = render(<App />);
    await act(async () => {
      mockCy.trigger("tap", { target: mockCy, originalEvent: { ctrlKey: true }, position: { x: 100, y: 100 } });
      mockCy.trigger("tap", { target: mockCy, originalEvent: { ctrlKey: true }, position: { x: 200, y: 100 } });
      mockCy.trigger("tap", nodeTap("n1"));
      mockCy.trigger("tap", nodeTap("n2", { shiftKey: true }));
    });

    expect(screen.getByText("Connect nodes")).toBeTruthy();

    fireEvent.contextMenu(getByTestId("graph-canvas"), { clientX: 40, clientY: 50 });
    const menuItem = await screen.findByText("Group into parent");
    fireEvent.mouseDown(menuItem);

    expect(screen.queryByText("Connect nodes")).toBeNull();
    expect(screen.getByText(/Click on node in list to rename/)).toBeTruthy();
  });

  it("does not offer grouping when selected nodes have different parents", async () => {
    const { getByTestId } = render(<App />);
    await act(async () => {
      mockCy.trigger("tap", { target: mockCy, originalEvent: { ctrlKey: true }, position: { x: 100, y: 100 } });
      mockCy.trigger("tap", { target: mockCy, originalEvent: { ctrlKey: true }, position: { x: 200, y: 100 } });
      mockCy.trigger("tap", nodeTap("n1", { ctrlKey: true }));
      mockCy.trigger("tap", nodeTap("n2"));
      mockCy.trigger("tap", nodeTap("n3", { shiftKey: true }));
    });

    fireEvent.contextMenu(getByTestId("graph-canvas"), { clientX: 40, clientY: 50 });
    expect(screen.queryByText("Group into parent")).toBeNull();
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

    expect(screen.getByText("Node n1")).toBeTruthy();
  });


});

describe("App — data source / views split", () => {
  it("shows projection controls and tree in the Views tab by default", () => {
    render(<App />);

    expect(screen.getByText("Projection")).toBeTruthy();
    expect(screen.getByText("Root")).toBeTruthy();
    expect(screen.queryByText("Data source")).toBeNull();
  });

  it("switches to the Data tab to show import controls and the table", async () => {
    render(<App />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Data" }));
    });

    expect(screen.getByText("Data source")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Import…" })).toBeTruthy();
    // Empty graph — table is now always editable, so shows "+ Add row" instead of "No data."
    expect(screen.getByRole("button", { name: /Add row/ })).toBeTruthy();
    expect(screen.queryByText("Projection")).toBeNull();
  });

  it("does not show projection in the title bar", () => {
    render(<App />);

    // Projection config moved to the sidebar Views tab; the title bar must not
    // contain any "View projection:" text regardless of graph state.
    expect(screen.queryByText(/View projection:/)).toBeNull();
  });

  it("projection panel in sidebar reflects columns when a node is created", async () => {
    render(<App />);

    // No columns yet — projection panel shows placeholder
    expect(screen.getByText("No columns selected")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });

    // After adding a node the derived column "level_1" should appear in the
    // sidebar projection panel, not in the title bar.
    expect(screen.queryByText(/View projection:/)).toBeNull();
    expect(screen.getAllByText("level_1").length).toBeGreaterThan(0);
  });

  it("editing a cell in the Data tab does not clear the graph when projection is empty", async () => {
    render(<App />);

    // Start with default empty projection; create a node to generate derived raw data.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });

    // Switch to Data tab.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Data" }));
    });

    // "Node n1" now appears in both the tree (always-visible middle panel)
    // and the TableView — scope the search to the TableView's <tbody>.
    const tableRow = Array.from(document.querySelectorAll("tbody tr"))
      .find(tr => tr.textContent?.includes("Node n1"));
    expect(tableRow).toBeTruthy();
    const emptyCell = tableRow!.querySelector("td.table-view__cell--editable");
    expect(emptyCell).toBeTruthy();

    await act(async () => {
      fireEvent.click(emptyCell!);
    });

    const input = screen.getByRole<HTMLInputElement>("textbox");
    await act(async () => {
      fireEvent.change(input, { target: { value: "eee" } });
      fireEvent.keyDown(input, { key: "Enter" });
    });

    // Switch back to Graph tab; graph should still exist and show edited label.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    });

    // The edited label appears in the tree (always visible).
    expect(screen.getAllByText("eee").length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Multi-view
// ---------------------------------------------------------------------------

describe("App — multiple views", () => {
  it("renders a single 'Default' tab on first load", () => {
    render(<App />);
    expect(screen.getByText("Default")).toBeTruthy();
  });

  it("duplicates the active view when '+' is clicked", async () => {
    render(<App />);
    expect(screen.queryByText("Default (2)")).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Duplicate view" }));
    });

    expect(screen.getByText("Default (2)")).toBeTruthy();
  });

  it("switching to the duplicate starts with the same node state", async () => {
    render(<App />);

    // Add a node in the Default view
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });
    expect(screen.getByText("Node n1")).toBeTruthy();

    // Duplicate
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Duplicate view" }));
    });

    // Switch to the duplicate
    await act(async () => {
      fireEvent.click(screen.getByText("Default (2)"));
    });

    // Duplicate has the same node
    expect(screen.getByText("Node n1")).toBeTruthy();
  });

  it("nodes added in one view are independent from other views", async () => {
    render(<App />);

    // Add node in Default
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });

    // Duplicate
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Duplicate view" }));
    });

    // Switch to duplicate and add another node
    await act(async () => {
      fireEvent.click(screen.getByText("Default (2)"));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add top-level node" }));
    });

    // Duplicate has n1 + n2
    expect(screen.getByText("Node n1")).toBeTruthy();
    expect(screen.getByText("Node n2")).toBeTruthy();

    // Switch back to Default — n2 must NOT be there
    await act(async () => {
      fireEvent.click(screen.getByText("Default"));
    });

    expect(screen.getByText("Node n1")).toBeTruthy();
    expect(screen.queryByText("Node n2")).toBeNull();
  });

  it("deletes a view and switches to the preceding one", async () => {
    render(<App />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Duplicate view" }));
    });

    // Both tabs visible; delete the second
    expect(screen.getByText("Default (2)")).toBeTruthy();

    await act(async () => {
      // The × button for "Default (2)" is the second delete button
      const deleteButtons = screen.getAllByTitle("Delete view");
      fireEvent.click(deleteButtons[1]);
    });

    expect(screen.queryByText("Default (2)")).toBeNull();
    expect(screen.getByText("Default")).toBeTruthy();
  });

  it("renames a view by double-clicking the tab label", async () => {
    render(<App />);

    const tab = screen.getByText("Default");
    await act(async () => {
      fireEvent.dblClick(tab);
    });

    const input = screen.getByDisplayValue("Default");
    await act(async () => {
      fireEvent.change(input, { target: { value: "My View" } });
      fireEvent.keyDown(input, { key: "Enter" });
    });

    expect(screen.getByText("My View")).toBeTruthy();
    expect(screen.queryByText("Default")).toBeNull();
  });

  it("does not show a delete button when only one view exists", () => {
    render(<App />);
    expect(screen.queryByTitle("Delete view")).toBeNull();
  });

  it("selection is cleared when switching views", async () => {
    render(<App />);
    await act(async () => { mockCy.trigger("tap", nodeTap("n1")); });
    expect(screen.getByText(/Click on node in list to rename/)).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Duplicate view" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByText("Default (2)"));
    });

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

    // Sidebar (Views tab = default) should show the imported nodes
    expect(screen.getByText("Eng")).toBeTruthy();
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByText("Bob")).toBeTruthy();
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
