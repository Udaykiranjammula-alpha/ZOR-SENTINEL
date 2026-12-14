import { type ReactNode } from 'react';

export function EmptyState({ title, detail, action }: { title: string; detail?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
      <p className="text-sm font-medium text-ink">{title}</p>
      {detail && <p className="max-w-sm text-xs text-ink-muted">{detail}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ title, detail, onRetry }: { title: string; detail?: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
      <p className="text-sm font-medium text-bad">{title}</p>
      {detail && <p className="max-w-sm text-xs text-ink-muted">{detail}</p>}
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-2 text-xs text-accent hover:underline">
          Retry
        </button>
      )}
    </div>
  );
}
