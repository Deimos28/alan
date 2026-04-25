// ---------------------------------------------------------------------------
// Button — four variants matching the DESIGN.md tier system.
//
//   primary    solid accent, white text — one per context, the headline CTA
//   secondary  bordered, transparent fill, fg-strong text — neutral
//              confirmations and toolbar actions (Save / Load / Cancel)
//   tertiary   text-only, no border, fg-muted — quiet links and ↑↓ controls
//              (was named `ghost` before stage 2)
//   danger     transparent fill, danger-coloured text — used both for inline
//              destructive icons (×) and for in-banner dismiss actions where
//              colour harmony with the banner matters more than emphasis
//
// The `dashed` prop is the Creation tier's escape hatch — applies a dashed
// border on a transparent background regardless of variant. Use it for
// "+ Add row / column / projection" affordances.
//
// Sizes: `sm` is the default for dense panels; `md` is for prominent CTAs.
// All variants share the same focus ring (`accent` colour), border-radius,
// disabled treatment, and 150 ms colour transition. New buttons should go
// through this component instead of styling a raw <button> — keeping the
// design system in one place is what makes the whole UI feel coherent.
// ---------------------------------------------------------------------------

import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'tertiary' | 'danger';
type Size    = 'sm' | 'md';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** When true, render with a dashed border on a transparent background —
   *  the standard "+ Add" affordance (e.g. Add Projection). */
  dashed?: boolean;
  /** Stretch to the full width of the container. */
  fullWidth?: boolean;
  children: ReactNode;
}

const SIZE: Record<Size, string> = {
  // px-3 py-1.5 → 12 / 6 px. Text "+ Add Projection" or "↑↓×" controls
  // sit comfortably inside without feeling cramped, and the height
  // matches a 28 px touch target.
  sm: 'px-3 py-1.5 text-xs',
  // md is the prominent CTA size (Apply / Save / Confirm). 16 / 8 px gives
  // the button visible weight against secondary actions.
  md: 'px-4 py-2 text-sm',
};

const VARIANT: Record<Variant, string> = {
  primary:   'bg-(--color-accent) text-white border border-transparent hover:bg-(--color-accent-hover)',
  // Stage 2: transparent fill (was bg-white) and fg-strong text (was fg).
  // The bordered-empty rectangle on the panel is the spec's secondary tier.
  // If a panel underneath ever makes a secondary button read as ambiguous,
  // the panel needs better separation, not a bg-white override here.
  secondary: 'bg-transparent text-(--color-fg-strong) border border-(--color-border) hover:border-(--color-border-strong) hover:bg-(--color-panel-hover)',
  tertiary:  'bg-transparent text-(--color-fg-muted) border border-transparent hover:bg-(--color-panel-hover) hover:text-(--color-fg)',
  danger:    'bg-transparent text-(--color-danger) border border-transparent hover:bg-(--color-panel-hover)',
};

export default function Button({
  variant = 'secondary',
  size = 'sm',
  dashed = false,
  fullWidth = false,
  className = '',
  type = 'button',
  children,
  ...rest
}: Props) {
  const variantClasses = dashed
    ? 'bg-transparent text-(--color-fg-muted) border border-dashed border-(--color-border-strong) hover:bg-(--color-panel-hover) hover:text-(--color-fg)'
    : VARIANT[variant];

  return (
    <button
      type={type}
      className={[
        'inline-flex items-center justify-center gap-1.5 rounded-(--radius-control)',
        'font-medium leading-none whitespace-nowrap cursor-pointer transition-colors duration-150',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-(--color-accent) focus-visible:ring-offset-1',
        'disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent',
        SIZE[size],
        variantClasses,
        fullWidth ? 'w-full' : '',
        className,
      ].filter(Boolean).join(' ')}
      {...rest}
    >
      {children}
    </button>
  );
}
