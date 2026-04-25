// @vitest-environment jsdom

import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import ExprEditor from './ExprEditor';
import type { Schema } from './expr/types';
import type { EditorContext } from './expr/autocompleteSources';
import {
  viewFor,
  setDoc,
  openCompletions,
  moveCompletion,
  acceptCompletion_,
  visibleCompletions,
  highlightedCompletion,
  docText,
  caretPos,
} from './test-utils/cmDriver';

afterEach(() => { cleanup(); });

const SCHEMA: Schema = { price: 'number', name: 'string', active: 'boolean' };
const CTX: EditorContext = { kind: 'rule-predicate-node' };
const DERIVED_CTX: EditorContext = { kind: 'derived-column' };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getView() {
  // The contenteditable carries the aria-label/role=textbox and lives inside
  // the editor wrapper; navigate up to the EditorView via `viewFor`.
  return viewFor(screen.getByRole('textbox'));
}

// ---------------------------------------------------------------------------
// Mount + value reflection (replaces the old textarea-based tests)
// ---------------------------------------------------------------------------

describe('ExprEditor (CodeMirror)', () => {
  it('renders the initial value into the editor', () => {
    render(<ExprEditor value="price * 2" onChange={vi.fn()} schema={SCHEMA} context={DERIVED_CTX} />);
    expect(docText(getView())).toBe('price * 2');
  });

  it('calls onChange when the document changes', () => {
    const onChange = vi.fn();
    render(<ExprEditor value="" onChange={onChange} schema={SCHEMA} context={DERIVED_CTX} />);
    setDoc(getView(), 'price');
    expect(onChange).toHaveBeenCalledWith('price');
  });

  it('shows the inferred type badge for a valid expression', () => {
    render(<ExprEditor value="price * 2" onChange={vi.fn()} schema={SCHEMA} context={DERIVED_CTX} />);
    expect(screen.getByTestId('type-badge').textContent).toContain('number');
  });

  it('shows a string-type badge for UPPER(name)', () => {
    render(<ExprEditor value="UPPER(name)" onChange={vi.fn()} schema={SCHEMA} context={DERIVED_CTX} />);
    expect(screen.getByTestId('type-badge').textContent).toContain('string');
  });

  it('shows a parse-error message for malformed input', () => {
    render(<ExprEditor value="1 + + 2" onChange={vi.fn()} schema={SCHEMA} context={DERIVED_CTX} />);
    expect(screen.getByTestId('parse-error')).toBeTruthy();
  });

  it('shows a type-error for a type mismatch', () => {
    render(<ExprEditor value="name + price" onChange={vi.fn()} schema={SCHEMA} context={DERIVED_CTX} />);
    expect(screen.getByTestId('type-error')).toBeTruthy();
  });

  it('shows no badge and no error for an empty expression', () => {
    render(<ExprEditor value="" onChange={vi.fn()} schema={SCHEMA} context={DERIVED_CTX} />);
    expect(screen.queryByTestId('type-badge')).toBeNull();
    expect(screen.queryByTestId('parse-error')).toBeNull();
    expect(screen.queryByTestId('type-error')).toBeNull();
  });

  it('shows no badge for whitespace-only input', () => {
    render(<ExprEditor value="   " onChange={vi.fn()} schema={SCHEMA} context={DERIVED_CTX} />);
    expect(screen.queryByTestId('type-badge')).toBeNull();
  });

  it('forwards aria-label to the contenteditable', () => {
    render(
      <ExprEditor value="" onChange={vi.fn()} schema={SCHEMA} context={DERIVED_CTX}
        label="Expression for total" />,
    );
    expect(screen.getByRole('textbox', { name: 'Expression for total' })).toBeTruthy();
  });

  it('updates the badge when the value prop changes', () => {
    const { rerender } = render(
      <ExprEditor value="price * 2" onChange={vi.fn()} schema={SCHEMA} context={DERIVED_CTX} />,
    );
    rerender(<ExprEditor value="active" onChange={vi.fn()} schema={SCHEMA} context={DERIVED_CTX} />);
    expect(screen.getByTestId('type-badge').textContent).toContain('boolean');
  });

  it('hides the inline feedback row when showInlineErrors=false', () => {
    render(
      <ExprEditor value="name + price" onChange={vi.fn()} schema={SCHEMA} context={CTX}
        showInlineErrors={false} />,
    );
    expect(screen.queryByTestId('type-error')).toBeNull();
    expect(screen.queryByTestId('parse-error')).toBeNull();
    expect(screen.queryByTestId('type-badge')).toBeNull();
  });

  it('strips newlines from pasted multi-line input (single-line guard)', () => {
    const onChange = vi.fn();
    render(<ExprEditor value="" onChange={onChange} schema={SCHEMA} context={DERIVED_CTX} />);
    const view = getView();
    // Simulate a multi-line paste via a transaction; the transactionFilter
    // should flatten newlines to spaces.
    setDoc(view, 'price\n+\n2');
    expect(docText(view)).not.toContain('\n');
    expect(onChange).toHaveBeenLastCalledWith('price + 2');
  });

  // -------------------------------------------------------------------------
  // Autocomplete — keyboard navigation + Enter insertion
  // -------------------------------------------------------------------------

  it('opens the popup with prefix-filtered suggestions when typing', async () => {
    render(<ExprEditor value="" onChange={vi.fn()} schema={SCHEMA} context={CTX} />);
    const view = getView();
    setDoc(view, 'UPP');
    await openCompletions(view);
    const labels = visibleCompletions(view).map(c => c.label);
    expect(labels).toContain('UPPER');
  });

  it('Enter accepts the highlighted suggestion and closes the popup', async () => {
    const onChange = vi.fn();
    render(<ExprEditor value="" onChange={onChange} schema={SCHEMA} context={CTX} />);
    const view = getView();
    setDoc(view, 'pri');           // → "price" prefix-matches
    await openCompletions(view);
    expect(highlightedCompletion(view)?.label).toBe('price');
    expect(acceptCompletion_(view)).toBe(true);
    expect(docText(view)).toBe('price');
    // onChange has been called with the final document text.
    expect(onChange).toHaveBeenLastCalledWith('price');
  });

  it('arrow-down moves the highlight to the next suggestion', async () => {
    render(<ExprEditor value="" onChange={vi.fn()} schema={SCHEMA} context={CTX} />);
    const view = getView();
    setDoc(view, 'ARRAY');
    await openCompletions(view);
    const first = highlightedCompletion(view)!.label;
    moveCompletion(view, +1);
    const second = highlightedCompletion(view)!.label;
    expect(second).not.toBe(first);
    // First three ARRAY_* in alpha order: ARRAY_CONTAINS, ARRAY_JOIN, ARRAY_LENGTH.
    expect([first, second]).toEqual(['ARRAY_CONTAINS', 'ARRAY_JOIN']);
  });

  it('selecting a function inserts NAME( with the caret between the parens', async () => {
    render(<ExprEditor value="" onChange={vi.fn()} schema={SCHEMA} context={CTX} />);
    const view = getView();
    // Use the unique prefix "SUM" so the highlighted entry is unambiguous —
    // alphabetically `SUBSTR` < `SUM`, so a "SU" prefix highlights SUBSTR
    // first (covered by the arrow-key test below).
    setDoc(view, 'SUM');
    await openCompletions(view);
    expect(highlightedCompletion(view)?.label).toBe('SUM');
    acceptCompletion_(view);
    expect(docText(view)).toBe('SUM()');
    // Caret between the parens — exactly after `SUM(`.
    expect(caretPos(view)).toBe(4);
  });

  it('arrow-down to a function suggestion still inserts with parens', async () => {
    render(<ExprEditor value="" onChange={vi.fn()} schema={SCHEMA} context={CTX} />);
    const view = getView();
    // `SU` → prefix matches SUBSTR (highlighted) and SUM. Move down once
    // to reach SUM, then accept.
    setDoc(view, 'SU');
    await openCompletions(view);
    expect(highlightedCompletion(view)?.label).toBe('SUBSTR');
    moveCompletion(view, +1);
    expect(highlightedCompletion(view)?.label).toBe('SUM');
    acceptCompletion_(view);
    expect(docText(view)).toBe('SUM()');
  });
});
