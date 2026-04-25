// ---------------------------------------------------------------------------
// CodeMirror 6 driver for jsdom integration tests.
//
// React Testing Library's `fireEvent.change` / `userEvent.type` don't work
// well against CM's contenteditable in jsdom — input handlers depend on real
// composition events. Instead we reach for the EditorView directly and
// dispatch transactions, which is exactly how CM's own tests run.
// ---------------------------------------------------------------------------

import { EditorView } from '@codemirror/view';
import {
  startCompletion,
  acceptCompletion,
  closeCompletion,
  moveCompletionSelection,
  currentCompletions,
  selectedCompletion,
  type Completion,
} from '@codemirror/autocomplete';
import { act } from 'react';

/**
 * Find the EditorView attached to a rendered ExprEditor. Pass any element
 * inside the editor (typically `screen.getByLabelText(...)` returns the
 * `.cm-content` element, which is inside the view).
 */
export function viewFor(domNode: Element | null | undefined): EditorView {
  if (!domNode) throw new Error('cmDriver.viewFor: null DOM node');
  const editorEl = domNode.closest('[data-testid="expr-editor"]');
  const view = editorEl instanceof HTMLElement ? EditorView.findFromDOM(editorEl) : null;
  if (!view) throw new Error('cmDriver.viewFor: no EditorView found for DOM node');
  return view;
}

/**
 * Replace the entire document with `text`, leaving the caret at the end.
 * Wraps the dispatch in `act` so React effects (parse + typecheck + onChange
 * propagation) flush before the test inspects the DOM.
 */
export function setDoc(view: EditorView, text: string): void {
  act(() => {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      selection: { anchor: text.length },
    });
  });
}

/**
 * Open the autocomplete popup explicitly. CM debounces source loading via
 * `setTimeout` AND gates move/accept commands behind a 75 ms
 * `interactionDelay` (a UX safety to prevent accidental Tab/Enter on a
 * just-appeared popup). Tests need to wait past both.
 */
export async function openCompletions(view: EditorView, timeoutMs = 250): Promise<void> {
  act(() => { startCompletion(view); });
  await waitForCompletions(view, timeoutMs);
  // Wait past the default interactionDelay (75 ms) so subsequent
  // moveCompletionSelection / acceptCompletion commands don't no-op.
  await new Promise(r => setTimeout(r, 100));
}

/**
 * Wait until `currentCompletions(view.state)` is non-empty, or until
 * `timeoutMs` elapses.
 */
export async function waitForCompletions(view: EditorView, timeoutMs = 200): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (currentCompletions(view.state).length > 0) return;
    await new Promise(r => setTimeout(r, 5));
  }
}

/** Move the highlight in the popup. `n > 0` = down, `n < 0` = up. */
export function moveCompletion(view: EditorView, n: number): void {
  act(() => {
    moveCompletionSelection(n > 0)(view);
    if (Math.abs(n) > 1) {
      for (let i = 1; i < Math.abs(n); i++) {
        moveCompletionSelection(n > 0)(view);
      }
    }
  });
}

/** Press Enter on the popup — accept the highlighted completion. */
export function acceptCompletion_(view: EditorView): boolean {
  let accepted = false;
  act(() => { accepted = acceptCompletion(view); });
  return accepted;
}

/** Press Escape on the popup. */
export function closeCompletions(view: EditorView): void {
  act(() => { closeCompletion(view); });
}

/** All currently visible completions (for assertions). */
export function visibleCompletions(view: EditorView): readonly Completion[] {
  return currentCompletions(view.state);
}

/** The currently highlighted completion, or null. */
export function highlightedCompletion(view: EditorView): Completion | null {
  return selectedCompletion(view.state);
}

/** Convenience: read the current document text. */
export function docText(view: EditorView): string {
  return view.state.doc.toString();
}

/** Convenience: read the current caret offset. */
export function caretPos(view: EditorView): number {
  return view.state.selection.main.head;
}

/** Synthesise input of a single character through CM's input pipeline. */
export function typeChar(view: EditorView, ch: string): void {
  act(() => {
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes:   { from, to, insert: ch },
      selection: { anchor: from + ch.length },
      userEvent: 'input.type',
    });
  });
}
