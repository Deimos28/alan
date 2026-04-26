// ---------------------------------------------------------------------------
// SearchBox — status-bar search input.
//
// Two modes:
//   • name (default) — case-insensitive substring match against node.label.
//   • expression     — full DSL predicate evaluated per node; matches are
//                      the nodes for which the predicate returns TRUE.
//
// The mode switch lives *inside* the input shell — magnifier, input, clear
// (×) and the toggle all share one bordered field so the whole control
// reads as a single object. The toggle is a proper bistate switch
// (role="switch" + aria-checked) — clicking flips. When the owning surface
// flips the mode, it converts the query string between the two
// representations (see App.tsx ▸ nameToExpr / exprToName).
//
// Selection-driving and rule-seeding logic live on the caller — this
// primitive only knows about its own value, mode, and three callbacks.
// ---------------------------------------------------------------------------

export type SearchMode = "name" | "expression";

interface Props {
  value: string;
  mode: SearchMode;
  onChange: (next: string) => void;
  onToggleMode: () => void;
  onClear: () => void;
  /** Optional placeholder override. Defaults to a mode-sensitive hint. */
  placeholder?: string;
}

export default function SearchBox({
  value,
  mode,
  onChange,
  onToggleMode,
  onClear,
  placeholder,
}: Props) {
  const placeholderText =
    placeholder ?? (mode === "name" ? "Search nodes…" : "Predicate (e.g. @depth > 1)");

  return (
    <div
      className={[
        // Single bordered shell wrapping the magnifier, input, clear,
        // and toggle. Reads as one control rather than three buttons in
        // a row. Hover/focus state mirrors the chrome's input pattern.
        "flex items-center gap-1.5 pl-2.5 pr-1 h-8 rounded-(--radius-control)",
        "bg-(--color-canvas) border border-(--color-border)",
        "hover:border-(--color-border-strong)",
        "focus-within:border-(--color-accent)",
        "transition-colors",
        // Width grows with content but doesn't shrink below ~280 px so
        // the placeholder never truncates uncomfortably.
        "w-[28rem] max-w-full",
      ].join(" ")}
    >
      <span aria-hidden="true" className="text-(--color-fg-subtle) leading-none text-[13px] shrink-0">
        {/* U+2315 SYSTEM MARK MAGNIFIER — line-art monochrome glyph
            that matches the rest of the chrome's icon set without
            pulling in an emoji or icon library. */}
        ⌕
      </span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") { e.currentTarget.blur(); onClear(); } }}
        placeholder={placeholderText}
        aria-label={mode === "name" ? "Search nodes by name" : "Search nodes with a predicate expression"}
        className={[
          "flex-1 min-w-0 bg-transparent border-0 outline-none p-0",
          "text-[12px] text-(--color-fg) placeholder:text-(--color-fg-subtle)",
          "leading-none",
          mode === "expression" ? "font-mono" : "",
        ].join(" ")}
      />
      {value !== "" && (
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear search"
          className="px-0.5 leading-none text-(--color-fg-faint) hover:text-(--color-fg-muted) cursor-pointer text-base shrink-0"
        >
          ×
        </button>
      )}

      {/* Mode toggle — proper bistate switch.
          - role="switch" + aria-checked tells assistive tech this is a
            two-state control, not a momentary button.
          - Visual state: a small pill that shifts a knob between the
            two labels. The active label reads at fg-strong; the
            inactive at fg-subtle. The whole pill flips background on
            change so the eye sees a single state cue, not two
            independent buttons.

          Sits directly against the input (gap-1.5 above, no extra
          wrapper) so input + toggle read as one control. */}
      <button
        type="button"
        role="switch"
        aria-checked={mode === "expression"}
        aria-label={
          mode === "name"
            ? "Search mode: name. Click to switch to expression mode."
            : "Search mode: expression. Click to switch to name mode."
        }
        title={
          mode === "name"
            ? "Switch to expression mode (DSL predicate)"
            : "Switch to name mode (substring on node label)"
        }
        onClick={onToggleMode}
        className={[
          "shrink-0 inline-flex items-center h-6 rounded-full border cursor-pointer transition-colors",
          "border-(--color-border) bg-(--color-panel)",
          "hover:bg-(--color-panel-hover)",
          "px-0.5 gap-0",
        ].join(" ")}
      >
        <span
          className={[
            "h-5 px-2 inline-flex items-center justify-center rounded-full text-[10px] font-semibold leading-none transition-colors",
            mode === "name"
              ? "bg-(--color-canvas) text-(--color-fg-strong) shadow-[0_0_0_1px_var(--color-border)]"
              : "text-(--color-fg-subtle)",
          ].join(" ")}
          aria-hidden="true"
        >
          Aa
        </span>
        <span
          className={[
            "h-5 px-2 inline-flex items-center justify-center rounded-full text-[10px] font-semibold leading-none transition-colors",
            mode === "expression"
              ? "bg-(--color-canvas) text-(--color-fg-strong) shadow-[0_0_0_1px_var(--color-border)]"
              : "text-(--color-fg-subtle)",
          ].join(" ")}
          aria-hidden="true"
        >
          ƒ(x)
        </span>
      </button>
    </div>
  );
}
