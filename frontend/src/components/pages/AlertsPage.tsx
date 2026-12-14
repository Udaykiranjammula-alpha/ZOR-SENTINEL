import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellOff, Check, RefreshCw, Trash2 } from 'lucide-react';
import { api, errorMessage, ApiError } from '../../lib/api/client';
import type { AlertEntry } from '../../lib/api/types';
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

export function AlertsPage() {
  const localAlerts = useTelemetry((state) => state.alerts);
  const acknowledgeLocal = useTelemetry((state) => state.acknowledgeAlert);
  const clearLocal = useTelemetry((state) => state.clearAlerts);
  const showLocalRules = usePreferences((state) => state.showLocalRules);
  const [filter, setFilter] = useState<Filter>('all');
  const [severity, setSeverity] = useState<'all' | 'warning' | 'critical'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const now = useNow(5000);
  const queryClient = useQueryClient();
  const canQuery = useConnection((state) => state.canQuery);
  const linkStatus = useConnection((state) => state.status);

  const alertsQuery = useQuery({
    queryKey: ['alerts', 'all'],
    queryFn: ({ signal }) => api.alerts({ state: 'all', severity: 'all', pageSize: 100 }, signal),
    enabled: canQuery,
    refetchInterval: canQuery ? 15000 : false,
    retry: 1,
  });

  const authIssue =
    linkStatus === 'unauthorized' || (alertsQuery.error instanceof ApiError && alertsQuery.error.kind === 'auth');

  const merged = useMemo(() => {
    const byId = new Map<string, AlertEntry>();
    for (const alert of alertsQuery.data?.items ?? []) byId.set(alert.id, alert);
    for (const alert of localAlerts) if (!byId.has(alert.id)) byId.set(alert.id, alert);
    return Array.from(byId.values())
      .filter((alert) => (filter === 'all' ? true : filter === 'active' ? alert.state === 'active' : alert.state !== 'active'))
      .filter((alert) => (severity === 'all' ? true : alert.severity === severity))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }, [alertsQuery.data, localAlerts, filter, severity]);

  const activeCount = merged.filter((alert) => alert.state === 'active').length;
  const criticalCount = merged.filter((alert) => alert.severity === 'critical' && alert.state === 'active').length;
  const localCount = localAlerts.length;

  const acknowledge = async (alert: AlertEntry) => {
    setActionError(null);
    if (alert.source === 'local rule') {
      acknowledgeLocal(alert.id);
      return;
    }
    setBusyId(alert.id);
    try {
      await api.acknowledgeAlert(alert.id);
      await queryClient.invalidateQueries({ queryKey: ['alerts'] });
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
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
            onClick={() => {
              void alertsQuery.refetch();
            }}
            iconLeft={<RefreshCw size={12} />}
            aria-label="Refresh alerts"
          >
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={clearLocal}
            disabled={localAlerts.length === 0}
            iconLeft={<Trash2 size={12} />}
          >
            Clear local
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="Active" value={number(activeCount)} accent={activeCount > 0 ? 'warn' : 'ok'} />
        <MetricTile label="Critical" value={number(criticalCount)} accent={criticalCount > 0 ? 'bad' : 'ok'} />
        <MetricTile label="Local rules" value={number(localCount)} hint={showLocalRules ? 'enabled' : 'disabled'} />
        <MetricTile label="Server alerts" value={alertsQuery.isSuccess ? number(alertsQuery.data.items.length) : '—'} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'active', label: 'Active' },
            { value: 'acknowledged', label: 'Acknowledged' },
          ]}
        />
        <SegmentedControl
          value={severity}
          onChange={setSeverity}
          options={[
            { value: 'all', label: 'Any severity' },
            { value: 'warning', label: 'Warning' },
            { value: 'critical', label: 'Critical' },
          ]}
        />
      </div>

      {actionError && (
        <div className="rounded-control border border-line bg-surface px-3 py-2 text-xs text-bad">{actionError}</div>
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
        subtitle={`${merged.length} ${filter === 'all' ? 'total' : filter}`}
        dense
      >
        {merged.length === 0 ? (
          <EmptyState
            title="No alerts"
            detail={
              alertsQuery.isLoading
                ? 'Loading the alert history from the agent.'
                : 'No alert matches this filter. The agent has not raised a threshold event.'
            }
          />
        ) : (
          <ul className="divide-y divide-line">
            {merged.map((alert) => {
              const isLocal = alert.source === 'local rule';
              return (
                <li key={alert.id} className="flex flex-wrap items-start gap-3 px-3 py-2.5">
                  <span
                    className={`badge mt-0.5 ${alert.severity === 'critical' ? 'bad' : alert.severity === 'warning' ? 'warn' : ''}`}
                  >
                    {alert.severity}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-ink">{alert.title}</p>
                    {alert.detail && <p className="mt-0.5 text-[11px] text-ink-muted">{alert.detail}</p>}
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-ink-faint">
                      <span>{isLocal ? 'local rule' : alert.source}</span>
                      {alert.metricName && <span className="tnum">{alert.metricName}</span>}
                      {alert.currentValue !== null && (
                        <span className="tnum">
                          now {alert.currentValue.toFixed(1)}
                          {alert.unit ?? ''}
                        </span>
                      )}
                      {alert.thresholdValue !== null && (
                        <span className="tnum">
                          limit {alert.thresholdValue.toFixed(0)}
                          {alert.unit ?? ''}
                        </span>
                      )}
                      <span>· {ago(Date.parse(alert.createdAt), now)}</span>
                      {alert.state !== 'active' && <span className="badge ok">{alert.state}</span>}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={alert.state !== 'active' || busyId === alert.id}
                    onClick={() => void acknowledge(alert)}
                    iconLeft={<Check size={11} />}
                  >
                    {alert.state !== 'active' ? 'Acknowledged' : busyId === alert.id ? 'Saving…' : 'Acknowledge'}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <div className="flex items-start gap-2 text-[11px] text-ink-faint">
        <BellOff size={13} className="mt-0.5 shrink-0" />
        <p>
          Server alerts come from the agent rule engine and are stored in its database. Local rules run in this
          browser on real readings only, use a 10-minute cooldown and never change the host. They are labelled
          “local rule”.
        </p>
      </div>
    </div>
  );
}
