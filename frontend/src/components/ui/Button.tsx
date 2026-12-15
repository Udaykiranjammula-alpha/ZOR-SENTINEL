import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import clsx from 'clsx';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  iconLeft?: ReactNode;
  iconRight?: ReactNode;
  loading?: boolean;
}

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas';

const motion =
  'transition-[color,background-color,border-color,opacity,transform] duration-150 enabled:active:scale-[0.98]';

const base = clsx(
  'inline-flex items-center justify-center gap-1.5 font-medium select-none whitespace-nowrap disabled:opacity-50',
  motion,
  focusRing,
);

const variants: Record<Variant, string> = {
  primary: 'bg-ink text-canvas border border-transparent hover:opacity-90 active:opacity-80',
  secondary: 'bg-surface text-ink border border-line hover:bg-raised hover:border-line-strong active:bg-inset',
  ghost: 'bg-transparent text-ink border border-transparent hover:bg-inset active:bg-selection',
  danger: 'bg-[var(--danger-fill,#D93A3A)] text-white border border-transparent hover:opacity-90 active:opacity-80',
};

const sizes: Record<Size, string> = {
  sm: 'h-6 px-2 text-xs rounded-control',
  md: 'h-8 px-3 text-sm rounded-control',
};

const iconSizes: Record<Size, string> = {
  sm: 'h-6 w-6',
  md: 'h-8 w-8',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    type = 'button',
    loading = false,
    disabled,
    className,
    iconLeft,
    iconRight,
    children,
    ...props
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={clsx(base, variants[variant], sizes[size], className)}
      {...props}
    >
      {loading ? (
        <Loader2 size={size === 'sm' ? 12 : 14} className="shrink-0 animate-spin" aria-hidden="true" />
      ) : (
        iconLeft
      )}
      {children}
      {iconRight}
    </button>
  );
});

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  size?: Size;
  loading?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { size = 'md', type = 'button', loading = false, disabled, className, children, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center rounded-control border border-transparent text-ink-muted hover:bg-inset hover:text-ink focus-visible:text-ink disabled:opacity-50',
        motion,
        focusRing,
        iconSizes[size],
        className,
      )}
      {...props}
    >
      {loading ? (
        <Loader2 size={size === 'sm' ? 12 : 14} className="shrink-0 animate-spin" aria-hidden="true" />
      ) : (
        children
      )}
    </button>
  );
});
