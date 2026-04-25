// ---------------------------------------------------------------------------
// Button — three variants, one focus ring, one hover treatment.
//
//   primary   solid accent, white text — main affordance per surface
//   secondary white background, soft border — neutral confirmations
//   ghost     no background, no border — for ⋯ menus, ↑↓ controls
//   danger    text-only red, used inline for ×-style destructive icons
//
// Sizes: `sm` is the default for dense panels; `md` is for prominent CTAs.
// All variants share the same focus ring (`accent` colour), border-radius,
// disabled treatment, and 150 ms colour transition. New buttons should go
// through this component instead of styling a raw <button> — keeping the
// design system in one place is what makes the whole UI feel coherent.
// ---------------------------------------------------------------------------

import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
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
  secondary: 'bg-white text-(--color-fg) border border-(--color-border) hover:border-(--color-border-strong) hover:bg-(--color-panel-hover)',
  ghost:     'bg-transparent text-(--color-fg-muted) border border-transparent hover:bg-(--color-panel-hover) hover:text-(--color-fg)',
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
