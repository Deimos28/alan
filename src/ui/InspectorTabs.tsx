// ---------------------------------------------------------------------------
// InspectorTabs — horizontal tab strip used by NodeInspector and EdgeInspector
// to focus the panel on one section at a time (Data / Aggregates / Style …).
//
// Underline-style tabs: the active tab carries a 2 px accent border-bottom
// and fg-strong text; inactive tabs use fg-muted with a transparent
// underline that lights up on hover. The strip lives just below the
// selected-element header and shares its bottom divider, so the inspector
// reads as ┌ header / tabs / content ┘ — three stacked rows of equal
// horizontal extent rather than three competing panels.
//
// Tabs marked `hidden` are filtered out (e.g. Aggregates tab disappears when
// no numeric columns exist; Trace tab hides when no rules apply). Hiding —
// rather than disabling — keeps the strip honest: nothing is visible if it
// has nothing to show.
// ---------------------------------------------------------------------------

export interface InspectorTab<T extends string> {
  id: T;
  label: string;
  /** When true, the tab is omitted entirely (not rendered as disabled). */
  hidden?: boolean;
}

interface Props<T extends string> {
  tabs: readonly InspectorTab<T>[];
  active: T;
  onSelect: (id: T) => void;
}

export default function InspectorTabs<T extends string>({ tabs, active, onSelect }: Props<T>) {
  const visible = tabs.filter(t => !t.hidden);
  return (
    <div
      role="tablist"
      aria-label="Inspector sections"
      className="flex items-stretch px-6 gap-3 border-b border-(--color-divider) overflow-x-auto"
    >
      {visible.map(tab => {
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-controls={`inspector-panel-${tab.id}`}
            onClick={() => onSelect(tab.id)}
            className={[
              "py-2 text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap cursor-pointer transition-colors",
              "border-b-2 -mb-px",
              isActive
                ? "border-(--color-accent) text-(--color-fg-strong)"
                : "border-transparent text-(--color-fg-muted) hover:text-(--color-fg)",
            ].join(" ")}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
