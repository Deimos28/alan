// @vitest-environment jsdom

import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import ExprEditor from './ExprEditor';
import type { Schema } from './expr/types';

afterEach(() => { cleanup(); });

const SCHEMA: Schema = { price: 'number', name: 'string', active: 'boolean' };

describe('ExprEditor', () => {
  it('renders the textarea with the provided value', () => {
    render(<ExprEditor value="price * 2" onChange={vi.fn()} schema={SCHEMA} />);
    expect(screen.getByRole('textbox')).toHaveProperty('value', 'price * 2');
  });

  it('calls onChange when the user types', () => {
    const onChange = vi.fn();
    render(<ExprEditor value="" onChange={onChange} schema={SCHEMA} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'price' } });
    expect(onChange).toHaveBeenCalledWith('price');
  });

  it('shows the inferred type badge for a valid expression', () => {
    render(<ExprEditor value="price * 2" onChange={vi.fn()} schema={SCHEMA} />);
    const badge = screen.getByTestId('type-badge');
    expect(badge.textContent).toContain('number');
  });

  it('shows a type badge for a string expression', () => {
    render(<ExprEditor value="UPPER(name)" onChange={vi.fn()} schema={SCHEMA} />);
    expect(screen.getByTestId('type-badge').textContent).toContain('string');
  });

  it('shows a parse-error message for malformed input', () => {
    render(<ExprEditor value="1 + + 2" onChange={vi.fn()} schema={SCHEMA} />);
    expect(screen.getByTestId('parse-error')).toBeTruthy();
  });

  it('shows a type-error message for a type mismatch', () => {
    render(<ExprEditor value="name + price" onChange={vi.fn()} schema={SCHEMA} />);
    expect(screen.getByTestId('type-error')).toBeTruthy();
  });

  it('shows no badge and no error for an empty expression', () => {
    render(<ExprEditor value="" onChange={vi.fn()} schema={SCHEMA} />);
    expect(screen.queryByTestId('type-badge')).toBeNull();
    expect(screen.queryByTestId('parse-error')).toBeNull();
    expect(screen.queryByTestId('type-error')).toBeNull();
  });

  it('shows no badge and no error for whitespace-only expression', () => {
    render(<ExprEditor value="   " onChange={vi.fn()} schema={SCHEMA} />);
    expect(screen.queryByTestId('type-badge')).toBeNull();
  });

  it('uses the placeholder when provided', () => {
    render(
      <ExprEditor value="" onChange={vi.fn()} schema={SCHEMA} placeholder="Type here…" />,
    );
    expect(screen.getByRole('textbox')).toHaveProperty('placeholder', 'Type here…');
  });

  it('applies aria-label when label prop is provided', () => {
    render(
      <ExprEditor value="" onChange={vi.fn()} schema={SCHEMA} label="Expression for total" />,
    );
    expect(screen.getByRole('textbox', { name: 'Expression for total' })).toBeTruthy();
  });

  it('updates the badge when the value changes to a boolean expression', () => {
    const { rerender } = render(
      <ExprEditor value="price * 2" onChange={vi.fn()} schema={SCHEMA} />,
    );
    rerender(<ExprEditor value="active" onChange={vi.fn()} schema={SCHEMA} />);
    expect(screen.getByTestId('type-badge').textContent).toContain('boolean');
  });
});
