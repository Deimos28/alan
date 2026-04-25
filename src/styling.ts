// ---------------------------------------------------------------------------
// Styling type system — used by the rule-based render pipeline.
//
// Phase 0: type definitions and empty rule sets only.
// Phase 1+: rule evaluation, aggregation, and pipeline wiring.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Palette — 16 named colours.
// Hex values mirror Tailwind 500-shade tokens for visual consistency.
// ---------------------------------------------------------------------------

export const PALETTE = {
  slate:  "#64748b",
  grey:   "#6b7280",
  red:    "#ef4444",
  orange: "#f97316",
  amber:  "#f59e0b",
  yellow: "#eab308",
  lime:   "#84cc16",
  green:  "#22c55e",
  teal:   "#14b8a6",
  cyan:   "#06b6d4",
  blue:   "#3b82f6",
  indigo: "#6366f1",
  violet: "#8b5cf6",
  purple: "#a855f7",
  pink:   "#ec4899",
  white:  "#ffffff",
} as const;

export type ColourToken = keyof typeof PALETTE;

/** Reverse map: hex → token. Built once at module load. Used by the renderer
 * to map a cached hex back to its token so `mostDistinctPair` (which is
 * token-keyed) can drive heterogeneous lifted-edge rendering. */
export const PALETTE_BY_HEX: Record<string, ColourToken> = Object.fromEntries(
  (Object.entries(PALETTE) as [ColourToken, string][]).map(([tok, hex]) => [hex, tok]),
) as Record<string, ColourToken>;

/** Fallback node background used when no style rule or manual override applies.
 *  Used by the side-panel tree swatch chip — needs to be visually distinct
 *  against the panel background. The CANVAS uses DEFAULT_NODE_FILL instead so
 *  un-ruled nodes read as neutral surfaces, not dark slate. */
export const DEFAULT_NODE_COLOUR: string = PALETTE["slate"]; // #64748b

/** Canvas default node fill — near-white. Used when no rule or override sets
 *  a colour on the node. Mirrors --color-panel; a dedicated constant rather
 *  than reusing --color-panel keeps node-fill semantics independent of the
 *  side-panel chrome (we may want them to diverge later). */
export const DEFAULT_NODE_FILL: string = "#fafafa";

/** Canvas default node border — slate-400, asserts the figure shape against
 *  the white canvas. The chrome's `--color-border` (#e2e8f0) at 1 px against
 *  pure white was almost invisible, letting edges (a louder mid-grey, 2 px)
 *  dominate the composition — edges were reading louder than the things
 *  they connect. Bumping the border three Tailwind shades (slate-200 →
 *  slate-300 → slate-400) gives the node enough outline to read as the
 *  figure at viewing distance without touching edge weight. Edges stay
 *  strong because they need to remain visible at low zoom on dense graphs;
 *  weakening them would help the two-node test case and hurt every real
 *  workflow. Distinct from the chrome `--color-border-strong` token so the
 *  canvas can tune independently per DESIGN.md §4. 1 px stroke. */
export const DEFAULT_NODE_BORDER: string = "#94a3b8";

// ---------------------------------------------------------------------------
// Discrete style token sets
// ---------------------------------------------------------------------------

export type SizeToken      = "xs" | "s" | "m" | "l" | "xl";
export type WidthToken     = "hairline" | "thin" | "medium" | "thick" | "heavy";
export type VisibilityToken = "visible" | "hidden";

export type StyleToken =
  | ColourToken
  | SizeToken
  | WidthToken
  | VisibilityToken;

// ---------------------------------------------------------------------------
// Target properties — which visual attribute a rule controls.
// ---------------------------------------------------------------------------

export type NodeTargetProperty =
  | "nodeColour"
  | "nodeSize"
  | "nodeVisibility";

export type EdgeTargetProperty =
  | "edgeColour"
  | "edgeWidth"
  | "edgeVisibility";

export type TargetProperty = NodeTargetProperty | EdgeTargetProperty;

// ---------------------------------------------------------------------------
// StyleRule — one entry in an ordered rule set.
// Evaluation is last-match-wins top-to-bottom.
// ---------------------------------------------------------------------------

export interface StyleRule {
  id: string;
  /** Boolean expression evaluated against the EvaluationContext. Empty string = always true. */
  predicate: string;
  property: TargetProperty;
  value: StyleToken;
}

// ---------------------------------------------------------------------------
// ViewRuleSets — six ordered arrays of rules, one per target property.
// Stored per view; never shared across views.
// ---------------------------------------------------------------------------

export interface ViewRuleSets {
  nodeColour:     StyleRule[];
  nodeSize:       StyleRule[];
  nodeVisibility: StyleRule[];
  edgeColour:     StyleRule[];
  edgeWidth:      StyleRule[];
  edgeVisibility: StyleRule[];
}

export function emptyViewRuleSets(): ViewRuleSets {
  return {
    nodeColour:     [],
    nodeSize:       [],
    nodeVisibility: [],
    edgeColour:     [],
    edgeWidth:      [],
    edgeVisibility: [],
  };
}

// ---------------------------------------------------------------------------
// EvaluationContext — flat record of values available to rule predicates.
//
// Keys follow these conventions:
//   - Plain column name: "owner", "team"        (current node's own value)
//   - Prefixed with "a." / "b.": "a.owner"      (source/target of an edge)
//   - Leading "@": "@is_leaf", "@depth"          (graph-structure properties)
//   - Aggregate prefix: "SUM(calls)", "COUNT()"  (rolled-up metrics)
// ---------------------------------------------------------------------------

export type { RuntimeValue } from './expr/eval';
// EvaluationContext keys follow these conventions:
//   plain column name        "owner", "team"      (node's own value)
//   "a." / "b." prefix       "a.owner"            (edge endpoint — Phase 5)
//   "@" prefix               "@is_leaf", "@depth" (system variables)
//   aggregate form           "SUM(calls)"         (Phase 2+)
export type EvaluationContext = Record<string, import('./expr/eval').RuntimeValue>;

// ---------------------------------------------------------------------------
// RuntimeRenderState — volatile singleton populated by the style pipeline.
//
// Cleared at the start of each pipeline run (Step 1).
// Never persisted. Read by the renderer as the source of computed styles.
// Phase 0: always empty — renderer falls back to DEFAULT_NODE_COLOUR.
// ---------------------------------------------------------------------------

/**
 * Cached computed style for a node or edge. Both kinds share `colour` and
 * `hidden`; nodes have `size` (box dimensions), edges have `width` (stroke
 * thickness). The two "only" fields are mutually exclusive in practice but
 * the combined shape keeps property access across the union ergonomic.
 */
export interface CachedStyle {
  colour?: string;
  /** Pixel dimensions (width × height) derived from SizeToken — nodes only. */
  size?: { width: number; height: number };
  /** Pixel stroke width derived from WidthToken — edges only. */
  width?: number;
  /** True when visibility resolved to 'hidden' (by rule or override). */
  hidden?: boolean;
}

// Aliases for readability at call sites — both share the same shape.
export type CachedNodeStyle = CachedStyle;
export type CachedEdgeStyle = CachedStyle;

/** SizeToken → pixel dimensions. Actual values are a rendering decision per spec §7.2. */
export const SIZE_PX: Record<SizeToken, { width: number; height: number }> = {
  xs: { width:  60, height: 24 },
  s:  { width:  80, height: 32 },
  m:  { width: 120, height: 48 },
  l:  { width: 160, height: 64 },
  xl: { width: 200, height: 80 },
};

/** WidthToken → pixel stroke width. Values chosen to be visually distinguishable. */
export const WIDTH_PX: Record<WidthToken, number> = {
  hairline: 0.75,
  thin:     1.25,
  medium:   2,
  thick:    3.5,
  heavy:    5,
};

/**
 * runtimeRenderState — the flat cache the renderer reads from. Keys are
 * canonical graph IDs. Node and edge IDs share the same nextId sequence in
 * Graph, so a single Map is unambiguous.
 */
export type RuntimeRenderState = Map<string, CachedStyle>;

/** Module-level singleton — the only mutable state outside React/Zustand. */
export const runtimeRenderState: RuntimeRenderState = new Map();

// ---------------------------------------------------------------------------
// manualOverrides — per-element per-view style overrides set by the user
// directly (not via rule sets). Applied after rule evaluation.
// Keyed by node-id or edge-id.
// ---------------------------------------------------------------------------

export type ManualOverrides = Record<string, Partial<Record<TargetProperty, StyleToken>>>;
