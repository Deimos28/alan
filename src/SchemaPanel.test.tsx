// @vitest-environment jsdom

import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import SchemaPanel from './SchemaPanel';
import type { InferredSchema } from './expr/types';

afterEach(() => { cleanup(); });

function makeSchema(): InferredSchema {
  return {
    price:  { type: 'number',  anomalies: [] },
    name:   { type: 'string',  anomalies: [] },
    active: { type: 'boolean', anomalies: ['maybe', 'yes'] },  // anomalies → warning
    joined: { type: 'date',    anomalies: [] },
  };
}

const COLS = ['price', 'name', 'active', 'joined'];

describe('SchemaPanel', () => {
  it('renders a type pill for each column', () => {
    render(<SchemaPanel schema={makeSchema()} columns={COLS} overrides={{}} onOverride={vi.fn()} />);
    expect(screen.getByTestId('type-pill-price').textContent).toBe('number');
    expect(screen.getByTestId('type-pill-name').textContent).toBe('string');
    expect(screen.getByTestId('type-pill-joined').textContent).toBe('date');
  });

  it('renders a warning badge only for columns with anomalies', () => {
    render(<SchemaPanel schema={makeSchema()} columns={COLS} overrides={{}} onOverride={vi.fn()} />);
    // "active" has anomalies → badge
    expect(screen.getByTestId('anomaly-badge-active')).toBeTruthy();
    // others do not
    expect(screen.queryByTestId('anomaly-badge-price')).toBeNull();
    expect(screen.queryByTestId('anomaly-badge-name')).toBeNull();
  });

  it('renders a <select> for each column with the inferred type pre-selected', () => {
    render(<SchemaPanel schema={makeSchema()} columns={COLS} overrides={{}} onOverride={vi.fn()} />);
    const sel = screen.getByTestId<HTMLSelectElement>('type-select-price');
    expect(sel.value).toBe('number');
  });

  it('reflects an override in both the select and the type pill', () => {
    render(
      <SchemaPanel
        schema={makeSchema()}
        columns={COLS}
        overrides={{ price: 'string' }}
        onOverride={vi.fn()}
      />,
    );
    expect(screen.getByTestId<HTMLSelectElement>('type-select-price').value).toBe('string');
    expect(screen.getByTestId('type-pill-price').textContent).toBe('string');
  });

  it('calls onOverride with the column name and new type when select changes', () => {
    const onOverride = vi.fn();
    render(
      <SchemaPanel schema={makeSchema()} columns={COLS} overrides={{}} onOverride={onOverride} />,
    );
    fireEvent.change(screen.getByTestId('type-select-name'), {
      target: { value: 'number' },
    });
    expect(onOverride).toHaveBeenCalledWith('name', 'number');
  });

  it('renders nothing when columns array is empty', () => {
    const { container } = render(
      <SchemaPanel schema={makeSchema()} columns={[]} overrides={{}} onOverride={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('only renders the columns listed, in order', () => {
    render(
      <SchemaPanel
        schema={makeSchema()}
        columns={['name', 'price']}
        overrides={{}}
        onOverride={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('type-pill-active')).toBeNull();
    expect(screen.queryByTestId('type-pill-joined')).toBeNull();
    expect(screen.getByTestId('type-pill-name')).toBeTruthy();
    expect(screen.getByTestId('type-pill-price')).toBeTruthy();
  });
});
