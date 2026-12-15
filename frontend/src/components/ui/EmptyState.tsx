import { type ReactNode } from 'react';
import { RotateCw } from 'lucide-react';
import clsx from 'clsx';
import { Button } from './Button';

interface StateFrameProps {
  title: string;
  detail?: string;
  icon?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  tone?: 'neutral' | 'error';
  className?: string;
}

function StateFrame({ title, detail, icon, action, compact = false, tone = 'neutral', className }: StateFrameProps) {
  return (
    <div
      className={clsx(
        'flex flex-col items-center justify-center text-center',
        compact ? 'gap-1.5 px-4 py-6' : 'gap-2 px-4 py-10',
        className,
      )}
    >
      {icon && (
        <div
          className={clsx(
            'mb-0.5 flex h-8 w-8 items-center justify-center rounded-full border border-line bg-inset',
            tone === 'error' ? 'text-bad' : 'text-ink-muted',
          )}
          aria-hidden="true"
        >
          {icon}
        </div>
      )}
      <p className={clsx('text-sm font-medium', tone === 'error' ? 'text-bad' : 'text-ink')}>{title}</p>
      {detail && <p className="max-w-sm text-xs leading-relaxed text-ink-muted">{detail}</p>}
      {action && <div className={compact ? 'mt-1.5' : 'mt-2'}>{action}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  detail,
  action,
  icon,
  compact,
  className,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
  icon?: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return <StateFrame title={title} detail={detail} action={action} icon={icon} compact={compact} className={className} />;
}

export function ErrorState({
  title,
  detail,
  onRetry,
  icon,
  compact,
  className,
}: {
  title: string;
  detail?: string;
  onRetry?: () => void;
  icon?: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <StateFrame
      title={title}
      detail={detail}
      icon={icon}
      compact={compact}
      tone="error"
      className={className}
      action={
        onRetry ? (
          <Button size="sm" variant="secondary" onClick={onRetry} iconLeft={<RotateCw size={12} aria-hidden="true" />}>
            Retry
          </Button>
        ) : undefined
      }
    />
  );
}
