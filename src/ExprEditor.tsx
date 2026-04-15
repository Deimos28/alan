// ---------------------------------------------------------------------------
// ExprEditor — single-line expression input with live type-checking feedback
// and wavy-underline error highlights.
//
// How the underline overlay works:
//   A <div> positioned exactly behind the <textarea> renders the same text
//   with `color: transparent`, so only the textDecoration on error spans is
//   visible through the transparent textarea background.  Both elements share
//   identical font / padding / border-width settings so character positions
//   align.  Scroll position is synced on every textarea scroll event.
// ---------------------------------------------------------------------------

import { useRef, useMemo, type CSSProperties } from 'react';
import { parse, ParseError } from './expr/parser';
import { typecheck } from './expr/typecheck';
import type { Schema, TypeCheckError, ExprType } from './expr/types';
import type { Span } from './expr/ast';

// ---------------------------------------------------------------------------
// Type badge colour map
// ---------------------------------------------------------------------------

const TYPE_COLOR: Record<ExprType, string> = {
  string:   '#4b5563',
  number:   '#2563eb',
  boolean:  '#7c3aed',
  date:     '#059669',
  datetime: '#0891b2',
  'string[]': '#d97706',
  null:     '#9ca3af',
  unknown:  '#ef4444',
};

// ---------------------------------------------------------------------------
// Overlay rendering — splits `text` at error spans and wraps them in red
// wavy-underline spans.  The surrounding text is left unstyled (still
// transparent because the overlay div itself has `color: transparent`).
// ---------------------------------------------------------------------------

function renderHighlighted(text: string, errorSpans: Span[]): React.ReactNode {
  if (errorSpans.length === 0) return text;

  const sorted = [...errorSpans].sort((a, b) => a.start - b.start);
  const parts: React.ReactNode[] = [];
  let pos = 0;

  for (const span of sorted) {
    const start = Math.min(Math.max(span.start, pos), text.length);
    const end   = Math.min(span.end, text.length);
    if (start > pos) parts.push(text.slice(pos, start));
    if (end > start) {
      parts.push(
        <span
          key={start}
          style={{
            textDecorationLine:  'underline',
            textDecorationStyle: 'wavy',
            textDecorationColor: '#ef4444',
          }}
        >
          {text.slice(start, end)}
        </span>,
      );
    }
    pos = Math.max(pos, end);
  }

  if (pos < text.length) parts.push(text.slice(pos));
  return parts;
}

// ---------------------------------------------------------------------------
// Shared styles for the overlay and the textarea so they align exactly.
// The overlay uses `inset: 1px` to compensate for the textarea's 1 px border.
// ---------------------------------------------------------------------------

const FONT_FAMILY = 'ui-monospace, "Cascadia Code", "Fira Code", monospace';
const FONT_SIZE   = 12;
const LINE_HEIGHT = '18px';
const PADDING     = '4px 8px';

const textareaStyle: CSSProperties = {
  position:   'relative',
  zIndex:     1,
  display:    'block',
  width:      '100%',
  boxSizing:  'border-box',
  fontFamily: FONT_FAMILY,
  fontSize:   FONT_SIZE,
  lineHeight: LINE_HEIGHT,
  padding:    PADDING,
  border:     '1px solid #d1d5db',
  borderRadius: 4,
  background: 'transparent',
  color:      '#111827',
  resize:     'none',
  outline:    'none',
  overflow:   'hidden',
  transition: 'border-color 0.15s',
};

const overlayStyle: CSSProperties = {
  position:   'absolute',
  // inset: 1px offsets the textarea's 1 px border so text positions align.
  top:  1, left: 1, right: 1, bottom: 1,
  zIndex:     0,
  fontFamily: FONT_FAMILY,
  fontSize:   FONT_SIZE,
  lineHeight: LINE_HEIGHT,
  padding:    PADDING,
  color:      'transparent',
  pointerEvents: 'none',
  overflow:   'hidden',
  whiteSpace: 'pre-wrap',
  wordBreak:  'break-word',
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export interface ExprEditorProps {
  value: string;
  onChange: (text: string) => void;
  /** Schema visible to the expression — source columns + already-resolved
   *  derived columns earlier in the evaluation order. */
  schema: Schema;
  placeholder?: string;
  /** aria-label forwarded to the textarea. */
  label?: string;
}

type ParseResult =
  | { kind: 'empty' }
  | { kind: 'ok'; type: ExprType; errors: TypeCheckError[] }
  | { kind: 'parse-error'; message: string; span: Span };

export default function ExprEditor({
  value,
  onChange,
  schema,
  placeholder = 'Enter expression…',
  label,
}: ExprEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const overlayRef  = useRef<HTMLDivElement>(null);

  // -----------------------------------------------------------------------
  // Live parse + typecheck
  // -----------------------------------------------------------------------

  const result = useMemo<ParseResult>(() => {
    if (!value.trim()) return { kind: 'empty' };
    try {
      const expr = parse(value);
      const tc   = typecheck(expr, schema);
      return { kind: 'ok', type: tc.type, errors: tc.errors };
    } catch (e) {
      if (e instanceof ParseError) {
        return { kind: 'parse-error', message: e.message, span: e.span };
      }
      return {
        kind: 'parse-error',
        message: String(e),
        span: { start: 0, end: value.length },
      };
    }
  }, [value, schema]);

  const errorSpans: Span[] =
    result.kind === 'ok'
      ? result.errors.map(e => e.span)
      : result.kind === 'parse-error'
      ? [result.span]
      : [];

  // -----------------------------------------------------------------------
  // Scroll sync (keeps underlines aligned with textarea viewport)
  // -----------------------------------------------------------------------

  const syncScroll = () => {
    if (textareaRef.current && overlayRef.current) {
      overlayRef.current.scrollTop  = textareaRef.current.scrollTop;
      overlayRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
  };

  // -----------------------------------------------------------------------
  // Border colour signals validity
  // -----------------------------------------------------------------------

  const borderColor =
    result.kind === 'empty'                          ? '#d1d5db'
    : result.kind === 'ok' && result.errors.length === 0 ? '#10b981'
    : '#ef4444';

  // -----------------------------------------------------------------------
  // Render
  // -----------------------------------------------------------------------

  return (
    <div>
      {/* ------------------------------------------------------------------ */}
      {/* Editor area                                                         */}
      {/* ------------------------------------------------------------------ */}
      <div style={{ position: 'relative' }}>
        {/* Overlay: renders error underlines behind the textarea */}
        <div
          ref={overlayRef}
          aria-hidden
          style={overlayStyle}
        >
          {renderHighlighted(value, errorSpans)}
          {/* Trailing non-breaking space prevents height collapse */}
          {'\u00a0'}
        </div>

        {/* The actual textarea */}
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          onChange={e => onChange(e.target.value)}
          onScroll={syncScroll}
          placeholder={placeholder}
          aria-label={label}
          style={{ ...textareaStyle, borderColor }}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
        />
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Feedback row                                                        */}
      {/* ------------------------------------------------------------------ */}
      <div style={{ minHeight: 18, marginTop: 3, display: 'flex', alignItems: 'center', gap: 6 }}>
        {result.kind === 'ok' && result.errors.length === 0 && (
          <span
            data-testid="type-badge"
            style={{
              fontSize:     10,
              fontWeight:   600,
              lineHeight:   '14px',
              padding:      '1px 6px',
              borderRadius: 4,
              background:   TYPE_COLOR[result.type] ?? '#6b7280',
              color:        '#fff',
              fontFamily:   'ui-monospace, monospace',
            }}
          >
            → {result.type}
          </span>
        )}

        {result.kind === 'ok' && result.errors.length > 0 && (
          <span
            data-testid="type-error"
            style={{ fontSize: 11, color: '#ef4444', lineHeight: '14px' }}
          >
            {result.errors[0].message}
            {result.errors[0].suggestion
              ? ` · ${result.errors[0].suggestion}`
              : ''}
          </span>
        )}

        {result.kind === 'parse-error' && (
          <span
            data-testid="parse-error"
            style={{ fontSize: 11, color: '#ef4444', lineHeight: '14px' }}
          >
            {result.message}
          </span>
        )}
      </div>
    </div>
  );
}
