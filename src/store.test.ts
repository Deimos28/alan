import { describe, it, expect, beforeEach } from "vitest";
import { useBudaStore, resetStoreForTesting, selectActiveView, selectCanUndo, selectCanRedo } from "./store";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function get() {
  return useBudaStore.getState();
}

function mutate(recipe: Parameters<ReturnType<typeof useBudaStore.getState>["mutate"]>[0]) {
  useBudaStore.getState().mutate(recipe);
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  resetStoreForTesting();
});

// ---------------------------------------------------------------------------
// Initial state
// ---------------------------------------------------------------------------

describe("initial state", () => {
  it("starts with one default view", () => {
    expect(get().views).toHaveLength(1);
    expect(get().views[0].name).toBe("Default");
  });

  it("activeViewId matches the sole view", () => {
    expect(get().activeViewId).toBe(get().views[0].id);
  });

  it("has empty undo and redo stacks", () => {
    expect(get().undoStack).toHaveLength(0);
    expect(get().redoStack).toHaveLength(0);
  });

  it("selectCanUndo is false initially", () => {
    expect(selectCanUndo(get())).toBe(false);
  });

  it("selectCanRedo is false initially", () => {
    expect(selectCanRedo(get())).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// mutate
// ---------------------------------------------------------------------------

describe("mutate", () => {
  it("applies the recipe to the undoable state", () => {
    mutate((draft) => { draft.views[0].name = "Renamed"; });
    expect(get().views[0].name).toBe("Renamed");
  });

  it("pushes a patch pair to undoStack", () => {
    mutate((draft) => { draft.views[0].name = "Renamed"; });
    expect(get().undoStack).toHaveLength(1);
  });

  it("clears redoStack on new mutation", () => {
    mutate((draft) => { draft.views[0].name = "A"; });
    get().undo();
    expect(get().redoStack).toHaveLength(1);

    mutate((draft) => { draft.views[0].name = "B"; });
    expect(get().redoStack).toHaveLength(0);
  });

  it("is a no-op when recipe changes nothing", () => {
    mutate(() => { /* no-op */ });
    expect(get().undoStack).toHaveLength(0);
  });

  it("accumulates multiple mutations as separate stack entries", () => {
    mutate((draft) => { draft.views[0].name = "A"; });
    mutate((draft) => { draft.views[0].name = "B"; });
    expect(get().undoStack).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// undo
// ---------------------------------------------------------------------------

describe("undo", () => {
  it("reverts the most recent mutation", () => {
    const originalName = get().views[0].name;
    mutate((draft) => { draft.views[0].name = "Changed"; });
    get().undo();
    expect(get().views[0].name).toBe(originalName);
  });

  it("moves the patch pair from undoStack to redoStack", () => {
    mutate((draft) => { draft.views[0].name = "X"; });
    get().undo();
    expect(get().undoStack).toHaveLength(0);
    expect(get().redoStack).toHaveLength(1);
  });

  it("is a no-op when undoStack is empty", () => {
    expect(() => get().undo()).not.toThrow();
    expect(get().undoStack).toHaveLength(0);
  });

  it("reverts multiple mutations in LIFO order", () => {
    mutate((draft) => { draft.views[0].name = "A"; });
    mutate((draft) => { draft.views[0].name = "B"; });
    get().undo();
    expect(get().views[0].name).toBe("A");
    get().undo();
    expect(get().views[0].name).toBe("Default");
  });

  it("selectCanUndo becomes false after undoing all mutations", () => {
    mutate((draft) => { draft.views[0].name = "X"; });
    get().undo();
    expect(selectCanUndo(get())).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// redo
// ---------------------------------------------------------------------------

describe("redo", () => {
  it("re-applies the most recently undone mutation", () => {
    mutate((draft) => { draft.views[0].name = "Changed"; });
    get().undo();
    get().redo();
    expect(get().views[0].name).toBe("Changed");
  });

  it("moves the patch pair from redoStack to undoStack", () => {
    mutate((draft) => { draft.views[0].name = "X"; });
    get().undo();
    get().redo();
    expect(get().undoStack).toHaveLength(1);
    expect(get().redoStack).toHaveLength(0);
  });

  it("is a no-op when redoStack is empty", () => {
    expect(() => get().redo()).not.toThrow();
  });

  it("re-applies multiple undos in LIFO order", () => {
    mutate((draft) => { draft.views[0].name = "A"; });
    mutate((draft) => { draft.views[0].name = "B"; });
    get().undo();
    get().undo();
    get().redo();
    expect(get().views[0].name).toBe("A");
    get().redo();
    expect(get().views[0].name).toBe("B");
  });

  it("selectCanRedo becomes false after redoing all undone mutations", () => {
    mutate((draft) => { draft.views[0].name = "X"; });
    get().undo();
    get().redo();
    expect(selectCanRedo(get())).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Non-undoable operations
// ---------------------------------------------------------------------------

describe("setRawData", () => {
  it("updates rawData without touching the undo stack", () => {
    const fakeData = {
      kind: "inmemory" as const,
      rows: [],
      allColumns: ["a"],
      connectedCol: "b",
      separator: ",",
    };
    get().setRawData(fakeData);
    expect(get().rawData).toBe(fakeData);
    expect(get().undoStack).toHaveLength(0);
  });
});

describe("replaceAll", () => {
  it("resets both stacks and replaces state", () => {
    mutate((draft) => { draft.views[0].name = "Dirty"; });
    expect(get().undoStack).toHaveLength(1);

    get().replaceAll({ views: get().views, activeViewId: get().activeViewId });
    expect(get().undoStack).toHaveLength(0);
    expect(get().redoStack).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// selectActiveView
// ---------------------------------------------------------------------------

describe("selectActiveView", () => {
  it("returns the view matching activeViewId", () => {
    const active = selectActiveView(get());
    expect(active.id).toBe(get().activeViewId);
  });

  it("falls back to the first view when activeViewId is stale", () => {
    // Simulate a stale id by direct state override (not possible via mutate).
    useBudaStore.setState({ activeViewId: "nonexistent-id" });
    const active = selectActiveView(get());
    expect(active).toBe(get().views[0]);
  });
});
