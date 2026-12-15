import { type ReactNode } from 'react';
import clsx from 'clsx';

interface PanelProps {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
  dense?: boolean;
}

export function Panel({ title, subtitle, actions, className, bodyClassName, children, dense }: PanelProps) {
  const hasHeader = title || subtitle || actions;
  const hasPaddingOverride = bodyClassName ? /(?:^|\s)p-\S+/.test(bodyClassName) : false;

  return (
    <section className={clsx('surface-card overflow-hidden', className)}>
      {hasHeader && (
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line px-4 py-2.5">
          <div className="min-w-0">
            {title && <h2 className="truncate text-sm font-semibold text-ink">{title}</h2>}
            {subtitle && <p className="truncate text-xs text-ink-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex max-w-full flex-wrap items-center gap-1.5">{actions}</div>}
        </header>
      )}
      <div className={clsx(!hasPaddingOverride && (dense ? 'p-3' : 'p-4'), bodyClassName)}>{children}</div>
    </section>
  );
}

export function PanelRow({
  label,
  value,
  unit,
  hint,
  className,
}: {
  label: string;
  value: string;
  unit?: string;
  hint?: string;
  className?: string;
}) {
  return (
    <div className={clsx('flex items-baseline justify-between gap-3 py-1.5', className)}>
      <span className="min-w-0 truncate text-xs text-ink-muted">{label}</span>
      <div className="shrink-0 text-right">
        <span className="inline-flex items-baseline gap-1 tnum">
          <span className="text-sm font-medium text-ink">{value}</span>
          {unit && <span className="text-xs text-ink-muted">{unit}</span>}
        </span>
        {hint && <p className="text-[10px] text-ink-faint">{hint}</p>}
      </div>
    </div>
  );
}
