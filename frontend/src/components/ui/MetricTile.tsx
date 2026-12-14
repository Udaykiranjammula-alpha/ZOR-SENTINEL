import { type ReactNode } from 'react';
import clsx from 'clsx';

interface MetricTileProps {
  label: string;
  value: string;
  unit?: string;
  hint?: string;
  spark?: ReactNode;
  accent?: 'ok' | 'warn' | 'bad' | null;
  className?: string;
}

export function MetricTile({ label, value, unit, hint, spark, accent, className }: MetricTileProps) {
  return (
    <div className={clsx('surface-card flex flex-col gap-2 px-3.5 py-3', className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-ink-muted">{label}</span>
        {hint && <span className="truncate text-[10px] text-ink-faint">{hint}</span>}
      </div>
      <div className="flex items-baseline gap-1.5">
        <span className={clsx('text-xl font-semibold tnum', accent === 'ok' && 'text-ok', accent === 'warn' && 'text-warn', accent === 'bad' && 'text-bad')}>
          {value}
        </span>
        {unit && <span className="text-xs text-ink-muted">{unit}</span>}
      </div>
      {spark && <div className="h-7">{spark}</div>}
    </div>
  );
}
