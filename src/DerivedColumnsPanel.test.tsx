// @vitest-environment jsdom

import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import DerivedColumnsPanel from './DerivedColumnsPanel';
import type { DerivedColumnDef } from './expr/evalDerivedColumns';
import type { Schema } from './expr/types';

afterEach(() => { cleanup(); });

const SCHEMA: Schema = { price: 'number', name: 'string' };

function col(id: string, name: string, expression: string): DerivedColumnDef {
  return { id, name, expression };
}

describe('DerivedColumnsPanel — empty state', () => {
  it('shows empty-state message when no columns', () => {
    render(
      <DerivedColumnsPanel
        columns={[]}
        schema={SCHEMA}
        onAdd={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByText(/No derived columns yet/)).toBeTruthy();
  });

  it('calls onAdd when "+ Add" is clicked', () => {
    const onAdd = vi.fn();
    render(
      <DerivedColumnsPanel
        columns={[]}
        schema={SCHEMA}
        onAdd={onAdd}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId('add-derived-column'));
    expect(onAdd).toHaveBeenCalledOnce();
  });
});

describe('DerivedColumnsPanel — with columns', () => {
  it('renders a row for each derived column', () => {
    render(
      <DerivedColumnsPanel
        columns={[col('c1', 'total', 'price * 2'), col('c2', 'label', 'name')]}
        schema={SCHEMA}
        onAdd={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByTestId('derived-col-row-c1')).toBeTruthy();
    expect(screen.getByTestId('derived-col-row-c2')).toBeTruthy();
  });

  it('shows the column name in its name input', () => {
    render(
      <DerivedColumnsPanel
        columns={[col('c1', 'total', 'price * 2')]}
        schema={SCHEMA}
        onAdd={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByTestId<HTMLInputElement>('derived-col-name-c1').value).toBe('total');
  });

  it('calls onUpdate with the new name when the name input changes', () => {
    const onUpdate = vi.fn();
    render(
      <DerivedColumnsPanel
        columns={[col('c1', 'total', 'price * 2')]}
        schema={SCHEMA}
        onAdd={vi.fn()}
        onUpdate={onUpdate}
        onDelete={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByTestId('derived-col-name-c1'), {
      target: { value: 'revenue' },
    });
    expect(onUpdate).toHaveBeenCalledWith('c1', { name: 'revenue' });
  });

  it('calls onDelete when the × button is clicked', () => {
    const onDelete = vi.fn();
    render(
      <DerivedColumnsPanel
        columns={[col('c1', 'total', 'price * 2')]}
        schema={SCHEMA}
        onAdd={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={onDelete}
      />,
    );
    fireEvent.click(screen.getByTestId('delete-derived-col-c1'));
    expect(onDelete).toHaveBeenCalledWith('c1');
  });

  it('shows a pipeline-level error badge when externalErrors contains the column', () => {
    const errors = new Map([['total', 'Circular dependency detected: total → total']]);
    render(
      <DerivedColumnsPanel
        columns={[col('c1', 'total', 'total + 1')]}
        schema={SCHEMA}
        externalErrors={errors}
        onAdd={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByTestId('pipeline-error-c1')).toBeTruthy();
    expect(screen.getByTestId('pipeline-error-c1').textContent).toContain('Circular');
  });

  it('does not show a pipeline error when externalErrors is absent', () => {
    render(
      <DerivedColumnsPanel
        columns={[col('c1', 'total', 'price * 2')]}
        schema={SCHEMA}
        onAdd={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('pipeline-error-c1')).toBeNull();
  });
});
