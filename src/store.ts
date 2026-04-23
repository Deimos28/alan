// ---------------------------------------------------------------------------
// BudaStore — single Zustand store for all persistent/semantic state.
//
// Separation of concerns:
//   Persistent (here)  — views, activeViewId, rawData, schemaOverrides,
//                        derivedColumnDefs, undoStack, redoStack
//   Ephemeral (App.tsx) — collapsed, selected, hoveredId, sidebarTab,
//                         isResizing, dragState, contextMenu, loadError
//
// Undo/redo uses Immer's produceWithPatches. Only mutations routed through
// `mutate()` are undoable. Raw-data imports and loads are not undoable
// because reverting a CSV import is not a meaningful user action.
//
// The undoable slice deliberately excludes rawData and the undo/redo stacks
// themselves so that patches only describe semantic edits.
// ---------------------------------------------------------------------------

import { create } from "zustand";
import { enablePatches, produceWithPatches, applyPatches } from "immer";
import type { Patch } from "immer";
import { createView, emptyGraph, type View } from "./graph";
import type { InMemoryDataSource } from "./projection";
import type { DerivedColumnDef } from "./expr/evalDerivedColumns";
import type { ExprType } from "./expr/types";
import type { LoadResult } from "./loadSave";

enablePatches();

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** The portion of state that is versioned by the undo/redo stack. */
export interface UndoableState {
  views: View[];
  activeViewId: string;
  schemaOverrides: Record<string, ExprType>;
  derivedColumnDefs: DerivedColumnDef[];
}

/** A snapshot of forward + inverse Immer patches for one undoable action. */
export type PatchPair = [Patch[], Patch[]];

const MAX_UNDO_DEPTH = 100;

export interface BudaStoreState extends UndoableState {
  rawData: InMemoryDataSource | null;
  undoStack: PatchPair[];
  redoStack: PatchPair[];
}

export interface BudaStoreActions {
  /**
   * Apply an undoable mutation to the semantic state.
   * Pushes a patch pair onto undoStack and clears redoStack.
   * No-ops if the recipe produces no changes.
   */
  mutate: (recipe: (draft: UndoableState) => void) => void;

  /** Revert the last undoable mutation. */
  undo: () => void;

  /** Re-apply the last reverted mutation. */
  redo: () => void;

  /** Non-undoable: replace raw data (import / load). */
  setRawData: (data: InMemoryDataSource | null) => void;

  /**
   * Non-undoable: replace the entire undoable slice + rawData in one shot.
   * Used by loadGraph to restore a saved file; clears both stacks.
   */
  replaceAll: (next: Partial<BudaStoreState>) => void;
}

export type BudaStore = BudaStoreState & BudaStoreActions;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function extractUndoable(s: BudaStoreState): UndoableState {
  return {
    views: s.views,
    activeViewId: s.activeViewId,
    schemaOverrides: s.schemaOverrides,
    derivedColumnDefs: s.derivedColumnDefs,
  };
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

function makeInitialState(): Omit<BudaStoreState, keyof BudaStoreActions> {
  const view = createView("Default", [], emptyGraph());
  return {
    views: [view],
    activeViewId: view.id,
    rawData: null,
    schemaOverrides: {},
    derivedColumnDefs: [],
    undoStack: [],
    redoStack: [],
  };
}

export const useBudaStore = create<BudaStore>((set, get) => ({
  // ---- Initial state ----
  ...makeInitialState(),

  // ---- Undoable mutations ----

  mutate(recipe) {
    const current = get();
    const snapshot = extractUndoable(current);

    const [nextSnapshot, patches, inversePatches] = produceWithPatches(
      snapshot,
      (draft) => { recipe(draft as UndoableState); },
    );

    if (patches.length === 0) return; // no-op

    const patchPair: PatchPair = [patches, inversePatches];
    const undoStack = [...current.undoStack, patchPair].slice(-MAX_UNDO_DEPTH);

    set({
      ...nextSnapshot,
      undoStack,
      redoStack: [], // new action always clears redo
    });
  },

  undo() {
    const { undoStack, redoStack } = get();
    if (undoStack.length === 0) return;

    const patchPair = undoStack[undoStack.length - 1];
    const [, inversePatches] = patchPair;

    const current = extractUndoable(get());
    const reverted = applyPatches(current, inversePatches);

    set({
      ...reverted,
      undoStack: undoStack.slice(0, -1),
      redoStack: [...redoStack, patchPair],
    });
  },

  redo() {
    const { undoStack, redoStack } = get();
    if (redoStack.length === 0) return;

    const patchPair = redoStack[redoStack.length - 1];
    const [forwardPatches] = patchPair;

    const current = extractUndoable(get());
    const reapplied = applyPatches(current, forwardPatches);

    set({
      ...reapplied,
      undoStack: [...undoStack, patchPair],
      redoStack: redoStack.slice(0, -1),
    });
  },

  // ---- Non-undoable ----

  setRawData(data) {
    set({ rawData: data });
  },

  replaceAll(next) {
    set({ ...next, undoStack: [], redoStack: [] });
  },
}));

/** Reset to a blank initial state. Call in beforeEach when testing App. */
export function resetStoreForTesting(): void {
  useBudaStore.setState({ ...makeInitialState() });
}

// ---------------------------------------------------------------------------
// Selector helpers — stable references for common derived values.
// ---------------------------------------------------------------------------

export function selectActiveView(state: BudaStoreState): View {
  return state.views.find((v) => v.id === state.activeViewId) ?? state.views[0];
}

export function selectCanUndo(state: BudaStoreState): boolean {
  return state.undoStack.length > 0;
}

export function selectCanRedo(state: BudaStoreState): boolean {
  return state.redoStack.length > 0;
}

// ---------------------------------------------------------------------------
// loadResultToStoreState
//
// Converts a LoadResult into the BudaStoreState fields needed by replaceAll.
// Kept here so it can be tested without a full React environment.
// ---------------------------------------------------------------------------

export function loadResultToStoreState(
  result: LoadResult,
): Pick<BudaStoreState, "views" | "activeViewId" | "rawData" | "schemaOverrides" | "derivedColumnDefs"> {
  return {
    views: result.views,
    activeViewId: result.activeViewId,
    rawData: result.rawData,
    schemaOverrides: result.schemaOverrides as Record<string, ExprType>,
    derivedColumnDefs: result.derivedColumns.map((d) => ({
      id: crypto.randomUUID(),
      name: d.name,
      expression: d.expression,
    })),
  };
}
