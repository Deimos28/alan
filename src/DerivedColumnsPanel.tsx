// ---------------------------------------------------------------------------
// DerivedColumnsPanel — manages the list of user-defined derived columns.
//
// Each row shows:
//   • An editable name field
//   • An ExprEditor (live parse + typecheck with error underlines)
//   • A delete button
//
// externalErrors (from evaluateDerivedColumns) are surfaced below the editor
// to show issues that can only be detected at the pipeline level, such as
// dependency cycles that aren't visible to a single-expression type-checker.
// ---------------------------------------------------------------------------

import ExprEditor from './ExprEditor';
import type { DerivedColumnDef } from './expr/evalDerivedColumns';
import type { Schema } from './expr/types';

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface DerivedColumnsPanelProps {
  columns: DerivedColumnDef[];
  /** Schema for live type-checking: source columns + resolved derived columns
   *  that appear earlier in the evaluation order. */
  schema: Schema;
  /** Errors that can only be detected at the pipeline level (cycles, etc.). */
  externalErrors?: Map<string, string>;
  onAdd:    () => void;
  onUpdate: (id: string, changes: Partial<Pick<DerivedColumnDef, 'name' | 'expression'>>) => void;
  onDelete: (id: string) => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function DerivedColumnsPanel({
  columns,
  schema,
  externalErrors,
  onAdd,
  onUpdate,
  onDelete,
}: DerivedColumnsPanelProps) {
  return (
    <div
      style={{
        padding:      '8px 12px',
        borderBottom: '1px solid #f3f4f6',
        display:      'flex',
        flexDirection:'column',
        gap:          1,
      }}
    >
      {/* Header */}
      <div
        style={{
          display:    'flex',
          alignItems: 'center',
          marginBottom: 6,
        }}
      >
        <span
          style={{
            flex:         1,
            fontSize:     11,
            fontWeight:   600,
            color:        '#6b7280',
            textTransform:'uppercase',
            letterSpacing:'0.06em',
          }}
        >
          Derived columns
        </span>
        <button
          data-testid="add-derived-column"
          onClick={onAdd}
          title="Add derived column"
          aria-label="Add derived column"
          style={{
            fontSize:     12,
            fontWeight:   500,
            padding:      '2px 8px',
            borderRadius: 4,
            border:       '1px solid #d1d5db',
            background:   '#fff',
            color:        '#374151',
            cursor:       'pointer',
          }}
        >
          + Add
        </button>
      </div>

      {columns.length === 0 && (
        <p
          style={{
            fontSize: 11,
            color:    '#9ca3af',
            margin:   0,
            padding:  '4px 0',
          }}
        >
          No derived columns yet. Click "+ Add" to create one.
        </p>
      )}

      {/* Column rows */}
      {columns.map(col => {
        const pipelineError = externalErrors?.get(col.name);
        return (
          <div
            key={col.id}
            data-testid={`derived-col-row-${col.id}`}
            style={{
              display:      'flex',
              flexDirection:'column',
              gap:          4,
              padding:      '6px 0',
              borderTop:    '1px solid #f3f4f6',
            }}
          >
            {/* Name + delete row */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <input
                data-testid={`derived-col-name-${col.id}`}
                type="text"
                value={col.name}
                onChange={e => onUpdate(col.id, { name: e.target.value })}
                placeholder="column_name"
                aria-label="Derived column name"
                style={{
                  flex:         1,
                  fontSize:     12,
                  fontFamily:   'ui-monospace, monospace',
                  padding:      '2px 6px',
                  border:       '1px solid #d1d5db',
                  borderRadius: 4,
                  outline:      'none',
                  color:        '#374151',
                }}
              />
              <button
                data-testid={`delete-derived-col-${col.id}`}
                onClick={() => onDelete(col.id)}
                title={`Delete ${col.name || 'column'}`}
                aria-label={`Delete derived column ${col.name || col.id}`}
                style={{
                  fontSize:   14,
                  lineHeight: 1,
                  padding:    '2px 4px',
                  background: 'none',
                  border:     'none',
                  cursor:     'pointer',
                  color:      '#9ca3af',
                  flexShrink: 0,
                }}
              >
                ×
              </button>
            </div>

            {/* Expression editor */}
            <ExprEditor
              value={col.expression}
              onChange={expr => onUpdate(col.id, { expression: expr })}
              schema={schema}
              context={{ kind: 'derived-column', columnName: col.name }}
              placeholder="e.g. price * qty"
              label={`Expression for ${col.name || col.id}`}
            />

            {/* Pipeline-level error (cycle, cross-column type issue, etc.) */}
            {pipelineError && (
              <span
                data-testid={`pipeline-error-${col.id}`}
                style={{ fontSize: 11, color: '#d97706' }}
              >
                ⚠ {pipelineError}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
