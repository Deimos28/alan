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

// ---------------------------------------------------------------------------
// Module mocks — must be at top level (vi.mock is hoisted)
// ---------------------------------------------------------------------------

let mockCy: MockCy;

vi.mock("./renderer", () => ({
  initCytoscape: () => mockCy,
  renderGraph: vi.fn(),
}));

beforeEach(() => { mockCy = new MockCy(); });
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
    expect(screen.getByText("No data.")).toBeTruthy();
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
});
