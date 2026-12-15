import { type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import clsx from 'clsx';
import { navigate } from '../../lib/router';

interface MetricTileProps {
  label: string;
  value: string;
  unit?: string;
  hint?: string;
  spark?: ReactNode;
  accent?: 'ok' | 'warn' | 'bad' | null;
  onClick?: () => void;
  to?: string;
  selected?: boolean;
  loading?: boolean;
  className?: string;
}

export function MetricTile({
  label,
  value,
  unit,
  hint,
  spark,
  accent,
  onClick,
  to,
  selected,
  loading = false,
  className,
}: MetricTileProps) {
  const interactive = Boolean(onClick || to);

  const handleClick = interactive
    ? () => {
        onClick?.();
        if (to) navigate(to);
      }
    : undefined;

  const content = (
    <>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span
          title={label.length > 14 ? label : undefined}
          className="min-w-0 flex-1 truncate text-[11px] font-medium text-ink-muted"
        >
          {label}
        </span>
        {(hint || interactive) && (
          <span className="flex max-w-[60%] min-w-0 items-center gap-1">
            {hint && !loading && (
              <span
                title={hint.length > 14 ? hint : undefined}
                className="min-w-0 truncate text-right text-[10px] text-ink-faint"
              >
                {hint}
              </span>
            )}
            {interactive && (
              <ChevronRight
                size={11}
                aria-hidden="true"
                className="shrink-0 text-ink-faint transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-ink-muted"
              />
            )}
          </span>
        )}
      </div>
      {loading ? (
        <>
          <div className="skeleton h-6 w-20 rounded-control" />
          {spark !== undefined && <div className="skeleton h-7 w-full rounded-control" />}
        </>
      ) : (
        <>
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span
              title={value.length > 12 ? value : undefined}
              className={clsx(
                'min-w-0 truncate text-xl font-semibold tnum',
                accent === 'ok'
                  ? 'text-ok'
                  : accent === 'warn'
                    ? 'text-warn'
                    : accent === 'bad'
                      ? 'text-bad'
                      : 'text-ink',
              )}
            >
              {value}
            </span>
            {unit && <span className="shrink-0 text-xs text-ink-muted">{unit}</span>}
          </div>
          {spark && <div className="h-7">{spark}</div>}
        </>
      )}
    </>
  );

  const sharedClassName = clsx(
    'surface-card flex flex-col gap-2 px-3.5 py-3 text-left',
    interactive &&
      'group w-full cursor-pointer transition-[border-color,background-color,box-shadow,transform] duration-150 hover:border-line-strong active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
    selected && 'border-accent shadow-[0_0_0_1px_var(--accent)]',
    className,
  );

  if (interactive) {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-busy={loading || undefined}
        aria-pressed={!to && selected !== undefined ? selected : undefined}
        aria-current={to && selected ? 'page' : undefined}
        className={sharedClassName}
      >
        {content}
      </button>
    );
  }

  return (
    <div aria-busy={loading || undefined} className={sharedClassName}>
      {content}
    </div>
  );
}
