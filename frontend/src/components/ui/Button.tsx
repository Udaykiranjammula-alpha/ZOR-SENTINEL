import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import clsx from 'clsx';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  iconLeft?: ReactNode;
  iconRight?: ReactNode;
}

const base =
  'inline-flex items-center justify-center gap-1.5 font-medium transition-colors select-none whitespace-nowrap disabled:opacity-50';
const variants: Record<Variant, string> = {
  primary: 'bg-ink text-canvas border border-transparent hover:opacity-90 active:opacity-80',
  secondary: 'bg-surface text-ink border border-line hover:bg-raised active:bg-inset',
  ghost: 'bg-transparent text-ink border border-transparent hover:bg-inset active:bg-selection',
  danger: 'bg-bad text-white border border-transparent hover:opacity-90 active:opacity-80',
};
const sizes: Record<Size, string> = {
  sm: 'h-6 px-2 text-xs rounded-control',
  md: 'h-8 px-3 text-sm rounded-control',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', className, iconLeft, iconRight, children, ...props },
  ref,
) {
  return (
    <button ref={ref} className={clsx(base, variants[variant], sizes[size], className)} {...props}>
      {iconLeft}
      {children}
      {iconRight}
    </button>
  );
});

export function IconButton({
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) {
  return (
    <button
      className={clsx(
        'inline-flex h-7 w-7 items-center justify-center rounded-control border border-transparent text-ink-muted transition-colors hover:bg-inset hover:text-ink focus:text-ink disabled:opacity-50',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
