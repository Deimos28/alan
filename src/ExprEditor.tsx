// ---------------------------------------------------------------------------
// ExprEditor — single-line expression editor, CodeMirror 6 backed.
//
// Three responsibilities:
//   1. Edit a one-line expression and emit `onChange` on every doc change.
//   2. Live-validate via parse + typecheck and surface either a green type
//      pill (`type-badge`) or a red error message (`parse-error` / `type-error`).
//      Callers that own their own error display (e.g. RuleEditor) can pass
//      `showInlineErrors={false}` to hide the inline feedback row.
//   3. Surface autocomplete suggestions sourced from `buildCompletionSource`.
//      The popup opens on every keystroke (per spec §2.1); function entries
//      insert `NAME(` with the caret left between the parens, and a small
//      key handler makes typing `)` a no-op when the caret already sits
//      before a matching close paren (spec §8 resolved decisions).
//
// The component is a thin React shell over a CodeMirror EditorView. The
// view is created once on mount, and React `value` / `schema` / `context`
// changes are reflected via `dispatch` rather than recreating the view —
// keeping the popup open and the caret stable across re-renders.
// ---------------------------------------------------------------------------

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { EditorState, Compartment, type Extension } from '@codemirror/state';
import {
  EditorView,
  keymap,
  placeholder as cmPlaceholder,
} from '@codemirror/view';
import {
  autocompletion,
  completionKeymap,
  closeBracketsKeymap,
} from '@codemirror/autocomplete';
import { defaultKeymap } from '@codemirror/commands';
import { parse, ParseError } from './expr/parser';
import { typecheck } from './expr/typecheck';
import type { Schema, TypeCheckError, ExprType } from './expr/types';
import type { Span } from './expr/ast';
import { buildCompletionSource, type EditorContext } from './expr/autocompleteSources';

// ---------------------------------------------------------------------------
// Type badge colour map (kept identical to the previous textarea-based
// implementation so `SchemaPanel` keeps matching).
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
// CodeMirror extension: prevent a duplicate `)` when one already sits at
// the caret. This is what makes `SUM(` insertion + the user typing `)` feel
// natural (spec §8).
// ---------------------------------------------------------------------------

function skipDuplicateClose(): Extension {
  return EditorView.inputHandler.of((view, from, to, text) => {
    if (text !== ')') return false;
    if (from !== to) return false; // user has a selection; default behaviour
    const next = view.state.doc.sliceString(from, from + 1);
    if (next !== ')') return false;
    view.dispatch({ selection: { anchor: from + 1 } });
    return true;
  });
}

// ---------------------------------------------------------------------------
// Single-line guard: filter out newlines from any input transaction.
// We render in a one-line shell, and Enter is reserved for accepting
// completions — but the user could still paste multi-line text.
// ---------------------------------------------------------------------------

function singleLine(): Extension {
  return EditorState.transactionFilter.of(tr => {
    if (!tr.docChanged) return tr;
    const text = tr.newDoc.toString();
    if (!text.includes('\n')) return tr;
    // Specs returned from a transactionFilter are interpreted relative to
    // the start state, so the change must replace the start-state document
    // with the flattened content (not the new-doc length).
    const flat = text.replace(/\n+/g, ' ');
    return [{
      changes: { from: 0, to: tr.startState.doc.length, insert: flat },
      selection: { anchor: flat.length },
    }];
  });
}

// ---------------------------------------------------------------------------
// Theme — matches the previous look (1 px border, monospace, 12 px).
// ---------------------------------------------------------------------------

const editorTheme = EditorView.theme({
  '&': {
    fontFamily: 'ui-monospace, "Cascadia Code", "Fira Code", monospace',
    fontSize:   '12px',
    border:     '1px solid #d1d5db',
    borderRadius: '4px',
    background: '#fff',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-content':  { padding: '4px 8px', caretColor: '#111827' },
  '.cm-line':     { padding: 0 },
  '.cm-scroller': { overflow: 'hidden' },
  '.cm-tooltip.cm-tooltip-autocomplete': {
    fontFamily: 'ui-monospace, "Cascadia Code", "Fira Code", monospace',
    fontSize:   '12px',
    border:     '1px solid #d1d5db',
    borderRadius: '4px',
    background: '#fff',
    boxShadow:  '0 2px 8px rgba(0,0,0,0.08)',
  },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    background: '#eff6ff',
    color:      '#111827',
  },
});

// ---------------------------------------------------------------------------
// Underline overlay — render error spans as a wavy red underline.
// CodeMirror exposes decoration via the Decoration API; for Phase 1 we keep
// this lightweight by using a plain `EditorView.decorations` field.
// ---------------------------------------------------------------------------

import { Decoration, type DecorationSet } from '@codemirror/view';
import { StateEffect, StateField } from '@codemirror/state';

const setErrorSpansEffect = StateEffect.define<Span[]>();

const errorMark = Decoration.mark({
  attributes: {
    style:
      'text-decoration-line: underline;' +
      'text-decoration-style: wavy;' +
      'text-decoration-color: #ef4444;',
  },
});

const errorSpansField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(prev, tr) {
    let deco = prev.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setErrorSpansEffect)) {
        const len = tr.state.doc.length;
        const ranges = e.value
          .map(s => ({ from: Math.max(0, Math.min(s.start, len)), to: Math.max(0, Math.min(s.end, len)) }))
          .filter(r => r.to > r.from)
          .sort((a, b) => a.from - b.from)
          .map(r => errorMark.range(r.from, r.to));
        deco = Decoration.set(ranges, /*sort*/ true);
      }
    }
    return deco;
  },
  provide: f => EditorView.decorations.from(f),
});

// ---------------------------------------------------------------------------
// Live parse + typecheck (pulled into a pure helper so React + CM share it).
// ---------------------------------------------------------------------------

type ParseResult =
  | { kind: 'empty' }
  | { kind: 'ok'; type: ExprType; errors: TypeCheckError[] }
  | { kind: 'parse-error'; message: string; span: Span };

function evaluateExpr(text: string, schema: Schema): ParseResult {
  if (!text.trim()) return { kind: 'empty' };
  try {
    const expr = parse(text);
    const tc   = typecheck(expr, schema);
    return { kind: 'ok', type: tc.type, errors: tc.errors };
  } catch (e) {
    if (e instanceof ParseError) {
      return { kind: 'parse-error', message: e.message, span: e.span };
    }
    return {
      kind: 'parse-error',
      message: String(e),
      span: { start: 0, end: text.length },
    };
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export interface ExprEditorProps {
  value: string;
  onChange: (text: string) => void;
  /** Schema visible to the expression — source columns + already-resolved
   *  derived columns earlier in the evaluation order, plus any extras the
   *  caller wants to expose to autocomplete (e.g. system variables for
   *  predicate contexts, edge prefixes for edge rules). */
  schema: Schema;
  /** Autocomplete context — see EditorContext. */
  context: EditorContext;
  placeholder?: string;
  /** aria-label forwarded to the contenteditable. */
  label?: string;
  /** Fires when the editor loses focus (parity with the old <textarea>). */
  onBlur?: () => void;
  /**
   * Show the inline `type-badge` / `parse-error` / `type-error` row beneath
   * the editor. Defaults to true. Callers that own their own error display
   * (e.g. RuleEditor) pass `false` to avoid duplicate error messaging.
   */
  showInlineErrors?: boolean;
}

export default function ExprEditor({
  value,
  onChange,
  schema,
  context,
  placeholder = 'Enter expression…',
  label,
  onBlur,
  showInlineErrors = true,
}: ExprEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  // Compartments let us swap in a fresh autocomplete source / placeholder
  // when props change without recreating the EditorView.
  const completionCompartmentRef = useRef(new Compartment());
  const placeholderCompartmentRef = useRef(new Compartment());
  // Mirror the CM doc value into React state so the inline error row and
  // the badge stay in sync without forcing the editor to be a fully
  // controlled CM (which would fight the cursor position).
  const [docText, setDocText] = useState(value);
  // Track focus so onBlur fires reliably even when CM is replaced by the
  // autocomplete tooltip eating the focus event.
  const onChangeRef = useRef(onChange);
  const onBlurRef   = useRef(onBlur);
  onChangeRef.current = onChange;
  onBlurRef.current   = onBlur;

  // -----------------------------------------------------------------------
  // Mount / unmount the CodeMirror view exactly once.
  // -----------------------------------------------------------------------

  useEffect(() => {
    if (!hostRef.current) return;

    const completionSource = buildCompletionSource(schema, context);

    const state = EditorState.create({
      doc: value,
      extensions: [
        editorTheme,
        singleLine(),
        skipDuplicateClose(),
        errorSpansField,
        placeholderCompartmentRef.current.of(cmPlaceholder(placeholder)),
        completionCompartmentRef.current.of(
          autocompletion({
            override:           [completionSource],
            activateOnTyping:   true,
            closeOnBlur:        true,
            // Show suggestions even when the partial is short.
            // CodeMirror defaults to 1; explicit for clarity.
            // (Setting to 0 would always open on focus — avoid that.)
          }),
        ),
        keymap.of([
          ...closeBracketsKeymap,
          ...completionKeymap,
          ...defaultKeymap,
        ]),
        EditorView.updateListener.of(update => {
          if (update.docChanged) {
            const text = update.state.doc.toString();
            setDocText(text);
            onChangeRef.current(text);
          }
        }),
        EditorView.contentAttributes.of({
          'aria-label':      label ?? '',
          'role':            'textbox',
          'spellcheck':      'false',
          'autocorrect':     'off',
          'autocapitalize':  'off',
        }),
      ],
    });

    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;
    // data-testid on the outer .cm-editor lets tests find the view via
    // `EditorView.findFromDOM` or by scoping queries.
    view.dom.setAttribute('data-testid', 'expr-editor');

    // Attach the blur listener directly to the contenteditable. CM's
    // updateListener-based focus tracking is brittle in jsdom (it relies
    // on a no-op transaction the test environment doesn't always flush),
    // so we wire blur the boring way.
    const handleBlur = () => onBlurRef.current?.();
    view.contentDOM.addEventListener('blur', handleBlur);

    return () => {
      view.contentDOM.removeEventListener('blur', handleBlur);
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // mount-only

  // -----------------------------------------------------------------------
  // External `value` changes → push into the view (only when they differ
  // from the current doc, so we don't fight user input).
  // -----------------------------------------------------------------------

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const cur = view.state.doc.toString();
    if (cur === value) return;
    view.dispatch({ changes: { from: 0, to: cur.length, insert: value } });
    setDocText(value);
  }, [value]);

  // -----------------------------------------------------------------------
  // Schema / context changes → swap the completion source via compartment.
  // -----------------------------------------------------------------------

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const completionSource = buildCompletionSource(schema, context);
    view.dispatch({
      effects: completionCompartmentRef.current.reconfigure(
        autocompletion({
          override:         [completionSource],
          activateOnTyping: true,
          closeOnBlur:      true,
        }),
      ),
    });
  }, [schema, context]);

  // -----------------------------------------------------------------------
  // Placeholder updates via compartment.
  // -----------------------------------------------------------------------

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: placeholderCompartmentRef.current.reconfigure(cmPlaceholder(placeholder)),
    });
  }, [placeholder]);

  // -----------------------------------------------------------------------
  // Live parse + typecheck. Drive both the inline error row (if shown) and
  // the underline decorations inside CM.
  // -----------------------------------------------------------------------

  const result = useMemo<ParseResult>(() => evaluateExpr(docText, schema), [docText, schema]);

  const errorSpans: Span[] = useMemo(() => {
    if (result.kind === 'ok')          return result.errors.map(e => e.span);
    if (result.kind === 'parse-error') return [result.span];
    return [];
  }, [result]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: setErrorSpansEffect.of(errorSpans) });
  }, [errorSpans]);

  // -----------------------------------------------------------------------
  // Border colour signals validity.
  // -----------------------------------------------------------------------

  const borderColor =
    result.kind === 'empty'                                ? '#d1d5db'
    : result.kind === 'ok' && result.errors.length === 0   ? '#10b981'
    : '#ef4444';

  // The CM theme uses a fixed border colour; layer a wrapper border on top
  // for the validity signal so we don't churn extension reconfiguration.
  const wrapperStyle: CSSProperties = {
    borderRadius: 4,
    boxShadow: `0 0 0 1px ${borderColor} inset`,
    transition: 'box-shadow 0.15s',
  };

  return (
    <div>
      <div style={wrapperStyle}>
        <div ref={hostRef} />
      </div>

      {showInlineErrors && (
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
      )}
    </div>
  );
}
