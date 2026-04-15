// ---------------------------------------------------------------------------
// SchemaPanel — displays inferred column types with:
//   • A coloured type pill (inferred type or user override)
//   • An override <select> that lets the user force a different type
//   • A ⚠ warning badge when the 95%-threshold rule fired (anomalies exist)
// ---------------------------------------------------------------------------

import type { InferredSchema, ExprType } from './expr/types';

// ---------------------------------------------------------------------------
// Type pill colours — must stay in sync with ExprEditor's TYPE_COLOR map
// ---------------------------------------------------------------------------

const TYPE_COLOR: Record<ExprType, string> = {
  string:     '#4b5563',
  number:     '#2563eb',
  boolean:    '#7c3aed',
  date:       '#059669',
  datetime:   '#0891b2',
  'string[]': '#d97706',
  null:       '#9ca3af',
  unknown:    '#ef4444',
};

const OVERRIDE_TYPES: ExprType[] = [
  'string', 'number', 'boolean', 'date', 'datetime',
];

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export interface SchemaPanelProps {
  /** Full inferred schema (from inferSchema()). */
  schema: InferredSchema;
  /** Only these columns are shown, in this order. */
  columns: string[];
  /** User-selected type overrides (column name → forced type). */
  overrides: Record<string, ExprType>;
  onOverride: (column: string, type: ExprType) => void;
}

export default function SchemaPanel({
  schema,
  columns,
  overrides,
  onOverride,
}: SchemaPanelProps) {
  if (columns.length === 0) return null;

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
      <div
        style={{
          fontSize:     11,
          fontWeight:   600,
          color:        '#6b7280',
          textTransform:'uppercase',
          letterSpacing:'0.06em',
          marginBottom: 6,
        }}
      >
        Column types
      </div>

      {columns.map(col => {
        const inferred = schema[col];
        if (!inferred) return null;
        const effectiveType = overrides[col] ?? inferred.type;
        const hasAnomaly    = inferred.anomalies.length > 0;

        return (
          <div
            key={col}
            style={{
              display:    'flex',
              alignItems: 'center',
              gap:        6,
              padding:    '3px 0',
            }}
          >
            {/* Column name */}
            <span
              title={col}
              style={{
                flex:         1,
                fontSize:     11,
                color:        '#374151',
                overflow:     'hidden',
                textOverflow: 'ellipsis',
                whiteSpace:   'nowrap',
                fontFamily:   'ui-monospace, monospace',
              }}
            >
              {col}
            </span>

            {/* Warning badge — 95% threshold fired */}
            {hasAnomaly && (
              <span
                data-testid={`anomaly-badge-${col}`}
                title={`${inferred.anomalies.length} value(s) didn't match the inferred type and will be treated as null`}
                style={{
                  fontSize:   11,
                  cursor:     'default',
                  color:      '#d97706',
                  flexShrink: 0,
                }}
              >
                ⚠
              </span>
            )}

            {/* Type override dropdown */}
            <select
              data-testid={`type-select-${col}`}
              value={effectiveType}
              onChange={e => onOverride(col, e.target.value as ExprType)}
              style={{
                fontSize:     11,
                padding:      '1px 4px',
                borderRadius: 4,
                border:       '1px solid #d1d5db',
                background:   '#fff',
                color:        '#374151',
                cursor:       'pointer',
                flexShrink:   0,
              }}
            >
              {OVERRIDE_TYPES.map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>

            {/* Type pill */}
            <span
              data-testid={`type-pill-${col}`}
              style={{
                fontSize:     10,
                fontWeight:   600,
                padding:      '1px 6px',
                borderRadius: 4,
                background:   TYPE_COLOR[effectiveType] ?? '#6b7280',
                color:        '#fff',
                flexShrink:   0,
                fontFamily:   'ui-monospace, monospace',
              }}
            >
              {effectiveType}
            </span>
          </div>
        );
      })}
    </div>
  );
}
