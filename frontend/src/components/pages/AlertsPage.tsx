import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, BellOff, Check, CheckCircle2, Info, RefreshCw, Trash2, X } from 'lucide-react';
import clsx from 'clsx';
import { api, errorMessage, ApiError } from '../../lib/api/client';
import type { AlertEntry, AlertSeverity } from '../../lib/api/types';
import { useConnection, useTelemetry } from '../../lib/store/telemetry';
import { usePreferences } from '../../lib/store/preferences';
import { Panel } from '../ui/Panel';
import { Button } from '../ui/Button';
import { EmptyState, ErrorState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { MetricTile } from '../ui/MetricTile';
import { ago, number } from '../../lib/format';
import { useNow } from '../../lib/hooks/useEnvironment';

type Filter = 'all' | 'active' | 'acknowledged';

const SEVERITY_STYLE: Record<AlertSeverity, { badge: string; dot: string }> = {
  critical: { badge: 'bad', dot: 'bg-bad' },
  warning: { badge: 'warn', dot: 'bg-warn' },
  info: { badge: '', dot: 'bg-ink-faint' },
};

export function AlertsPage() {
  const localAlerts = useTelemetry((state) => state.alerts);
  const acknowledgeLocal = useTelemetry((state) => state.acknowledgeAlert);
  const clearLocal = useTelemetry((state) => state.clearAlerts);
  const showLocalRules = usePreferences((state) => state.showLocalRules);
  const [filter, setFilter] = useState<Filter>('all');
  const [severity, setSeverity] = useState<'all' | 'warning' | 'critical'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [justAckedId, setJustAckedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'bad' | 'info'; text: string } | null>(null);
  const ackTimerRef = useRef<number | null>(null);
  const now = useNow(5000);
  const queryClient = useQueryClient();
  const canQuery = useConnection((state) => state.canQuery);
  const linkStatus = useConnection((state) => state.status);

  useEffect(() => {
    return () => {
      if (ackTimerRef.current !== null) {
        window.clearTimeout(ackTimerRef.current);
      }
    };
  }, []);

  const alertsQuery = useQuery({
    queryKey: ['alerts', 'all'],
    queryFn: ({ signal }) => api.alerts({ state: 'all', severity: 'all', pageSize: 100 }, signal),
    enabled: canQuery,
    refetchInterval: canQuery ? 15000 : false,
    retry: 1,
  });

  const authIssue =
    linkStatus === 'unauthorized' || (alertsQuery.error instanceof ApiError && alertsQuery.error.kind === 'auth');

  const allMerged = useMemo(() => {
    const byId = new Map<string, AlertEntry>();
    for (const alert of alertsQuery.data?.items ?? []) byId.set(alert.id, alert);
    for (const alert of localAlerts) if (!byId.has(alert.id)) byId.set(alert.id, alert);
    return Array.from(byId.values()).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [alertsQuery.data, localAlerts]);

  const filtered = useMemo(
    () =>
      allMerged
        .filter((alert) => (filter === 'all' ? true : filter === 'active' ? alert.state === 'active' : alert.state !== 'active'))
        .filter((alert) => (severity === 'all' ? true : alert.severity === severity)),
    [allMerged, filter, severity],
  );

  const activeCount = allMerged.filter((alert) => alert.state === 'active').length;
  const criticalCount = allMerged.filter((alert) => alert.severity === 'critical' && alert.state === 'active').length;
  const localCount = localAlerts.length;

  const markJustAcked = (id: string) => {
    if (ackTimerRef.current !== null) {
      window.clearTimeout(ackTimerRef.current);
    }
    setJustAckedId(id);
    ackTimerRef.current = window.setTimeout(() => {
      setJustAckedId(null);
      ackTimerRef.current = null;
    }, 1800);
  };

  const acknowledge = async (alert: AlertEntry) => {
    setFeedback(null);
    if (alert.source === 'local rule') {
      acknowledgeLocal(alert.id);
      markJustAcked(alert.id);
      setFeedback({ tone: 'ok', text: `Acknowledged “${alert.title}”.` });
      return;
    }
    setBusyId(alert.id);
    try {
      await api.acknowledgeAlert(alert.id);
      await queryClient.invalidateQueries({ queryKey: ['alerts'] });
      markJustAcked(alert.id);
      setFeedback({ tone: 'ok', text: `Acknowledged “${alert.title}”.` });
    } catch (error) {
      setFeedback({ tone: 'bad', text: errorMessage(error) });
    } finally {
      setBusyId(null);
    }
  };

  const handleClearLocal = () => {
    clearLocal();
    setFeedback({ tone: 'info', text: 'Cleared local rule alerts from this browser.' });
  };

  return (
    <div className="page-shell">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Alerts</h2>
          <p className="text-xs text-ink-muted">
            Server diagnostics and local threshold rules
            {showLocalRules ? '' : ' · local rules are off'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              void alertsQuery.refetch();
            }}
            iconLeft={
              <RefreshCw
                size={12}
                className={alertsQuery.isFetching ? 'animate-spin' : undefined}
                aria-hidden="true"
              />
            }
            aria-label="Refresh alerts"
          >
            Refresh
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={handleClearLocal}
            disabled={localAlerts.length === 0}
            iconLeft={<Trash2 size={12} aria-hidden="true" />}
          >
            Clear local
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="Active" value={number(activeCount)} accent={activeCount > 0 ? 'warn' : 'ok'} />
        <MetricTile label="Critical" value={number(criticalCount)} accent={criticalCount > 0 ? 'bad' : 'ok'} />
        <MetricTile label="Local rules" value={number(localCount)} hint={showLocalRules ? 'enabled' : 'disabled'} />
        <MetricTile
          label="Server alerts"
          value={alertsQuery.isSuccess ? number(alertsQuery.data.items.length) : '—'}
          loading={alertsQuery.isLoading}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          ariaLabel="Alert state filter"
          options={[
            { value: 'all', label: 'All' },
            { value: 'active', label: 'Active' },
            { value: 'acknowledged', label: 'Acknowledged' },
          ]}
        />
        <SegmentedControl
          value={severity}
          onChange={setSeverity}
          ariaLabel="Alert severity filter"
          options={[
            { value: 'all', label: 'Any severity' },
            { value: 'warning', label: 'Warning' },
            { value: 'critical', label: 'Critical' },
          ]}
        />
      </div>

      {feedback && (
        <div
          role={feedback.tone === 'bad' ? 'alert' : 'status'}
          className="surface-card flex items-center justify-between gap-2 px-3.5 py-2 text-xs"
          style={
            feedback.tone === 'info'
              ? undefined
              : {
                  borderColor: `color-mix(in srgb, var(${feedback.tone === 'ok' ? '--ok' : '--bad'}) 35%, var(--line))`,
                }
          }
        >
          <span className="flex min-w-0 items-center gap-2">
            {feedback.tone === 'ok' ? (
              <CheckCircle2 size={13} className="shrink-0 text-ok" aria-hidden="true" />
            ) : feedback.tone === 'bad' ? (
              <AlertCircle size={13} className="shrink-0 text-bad" aria-hidden="true" />
            ) : (
              <Info size={13} className="shrink-0 text-ink-faint" aria-hidden="true" />
            )}
            <span className={feedback.tone === 'bad' ? 'text-bad' : 'text-ink-muted'}>{feedback.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notification"
            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-ink-faint transition-colors hover:bg-inset hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
          >
            <X size={11} aria-hidden="true" />
          </button>
        </div>
      )}

      {(authIssue || alertsQuery.isError) && (
        <Panel title="Server alerts unavailable">
          <ErrorState
            title={authIssue ? 'Authentication required' : 'Cannot load server alerts'}
            detail={
              authIssue
                ? 'Sign in from Settings to read server diagnostics. Local rules keep working.'
                : errorMessage(alertsQuery.error)
            }
            onRetry={() => void alertsQuery.refetch()}
          />
        </Panel>
      )}

      <Panel
        title="Alert history"
        subtitle={`${filtered.length} ${filter === 'all' ? 'total' : filter}`}
        bodyClassName={filtered.length > 0 ? 'p-0' : undefined}
      >
        {alertsQuery.isLoading && filtered.length === 0 ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="skeleton h-12 rounded-control" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No alerts"
            detail="No alert matches this filter. The agent has not raised a threshold event."
          />
        ) : (
          <ul className="divide-y divide-line">
            {filtered.map((alert) => {
              const isLocal = alert.source === 'local rule';
              const isActive = alert.state === 'active';
              const sevStyle = SEVERITY_STYLE[alert.severity];
              return (
                <li
                  key={alert.id}
                  className={clsx(
                    'flex flex-col gap-2.5 px-4 py-3 transition-[background-color,opacity] duration-200 sm:flex-row sm:items-start sm:gap-3',
                    isActive ? 'hover:bg-inset' : 'opacity-75 hover:bg-inset hover:opacity-100',
                  )}
                  style={
                    justAckedId === alert.id
                      ? { backgroundColor: 'color-mix(in srgb, var(--ok) 7%, transparent)' }
                      : undefined
                  }
                >
                  <div className="flex shrink-0 items-center gap-2 sm:w-[82px] sm:pt-0.5">
                    <span className={clsx('badge w-[74px] justify-center', sevStyle.badge)}>
                      <span className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', sevStyle.dot)} aria-hidden="true" />
                      {alert.severity}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs font-semibold text-ink">{alert.title}</p>
                      <span className="badge">{isLocal ? 'local rule' : alert.source}</span>
                    </div>
                    {alert.detail && <p className="mt-1 text-[11px] text-ink-muted">{alert.detail}</p>}
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-ink-faint">
                      {alert.metricName && <span className="font-mono">{alert.metricName}</span>}
                      {alert.currentValue !== null && (
                        <span className="tnum">
                          now{' '}
                          <span className="font-medium text-ink-muted">
                            {alert.currentValue.toFixed(1)}
                            {alert.unit ?? ''}
                          </span>
                        </span>
                      )}
                      {alert.thresholdValue !== null && (
                        <span className="tnum">
                          limit{' '}
                          <span className="font-medium text-ink-muted">
                            {alert.thresholdValue.toFixed(0)}
                            {alert.unit ?? ''}
                          </span>
                        </span>
                      )}
                      <span className="tnum">{ago(Date.parse(alert.createdAt), now)}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center sm:w-[116px] sm:justify-end">
                    {isActive ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={busyId === alert.id}
                        disabled={busyId === alert.id}
                        onClick={() => void acknowledge(alert)}
                        iconLeft={<Check size={11} aria-hidden="true" />}
                      >
                        {busyId === alert.id ? 'Saving…' : 'Acknowledge'}
                      </Button>
                    ) : (
                      <span className="badge ok">
                        <Check size={10} aria-hidden="true" />
                        {alert.state}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <div className="inset-well flex items-start gap-2.5 px-3.5 py-2.5 text-[11px] text-ink-muted">
        <BellOff size={13} className="mt-0.5 shrink-0 text-ink-faint" aria-hidden="true" />
        <p>
          Server alerts come from the agent rule engine and are stored in its database. Local rules run in this
          browser on real readings only, use a 10-minute cooldown and never change the host. They are labelled
          “local rule”.
        </p>
      </div>
    </div>
  );
}
