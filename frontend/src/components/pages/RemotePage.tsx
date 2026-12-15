import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, AlertTriangle, ArrowRight, CheckCircle2, RefreshCw, X } from 'lucide-react';
import { api, errorMessage, ApiError } from '../../lib/api/client';
import type { AuditEntry } from '../../lib/api/types';
import { useConnection, useTelemetry } from '../../lib/store/telemetry';
import { navigate } from '../../lib/router';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { Dialog } from '../ui/Dialog';
import { EmptyState, ErrorState } from '../ui/EmptyState';
import { MetricTile } from '../ui/MetricTile';
import { SegmentedControl } from '../ui/SegmentedControl';
import { clockTime, dateTime, duration, number } from '../../lib/format';

type PowerAction = 'shutdown' | 'restart';

interface PendingPower {
  action: PowerAction;
  token: string;
  warning: string;
  delay: number;
}

const DELAY_OPTIONS = [
  { value: '0', label: 'Immediate' },
  { value: '10', label: '10 s' },
  { value: '30', label: '30 s' },
  { value: '60', label: '60 s' },
];

const OUTCOME_STYLE: Record<AuditEntry['outcome'], { badge: string; dot: string }> = {
  success: { badge: 'ok', dot: 'bg-ok' },
  denied: { badge: 'warn', dot: 'bg-warn' },
  failed: { badge: 'bad', dot: 'bg-bad' },
};

export function RemotePage() {
  const snapshot = useTelemetry((state) => state.snapshot);
  const system = useTelemetry((state) => state.system);
  const status = useTelemetry((state) => state.snapshot?.freshness ?? null);
  const canQuery = useConnection((state) => state.canQuery);
  const linkStatus = useConnection((state) => state.status);
  const [delay, setDelay] = useState(10);
  const [pending, setPending] = useState<PendingPower | null>(null);
  const [challenging, setChallenging] = useState<PowerAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);

  const capabilitiesQuery = useQuery({
    queryKey: ['capabilities'],
    queryFn: ({ signal }) => api.capabilities(signal),
    enabled: canQuery,
    staleTime: 60000,
    retry: 1,
  });

  const auditQuery = useQuery({
    queryKey: ['audit', 'recent'],
    queryFn: ({ signal }) => api.audit({ page: 1, pageSize: 15 }, signal),
    enabled: canQuery && !capabilitiesQuery.isError,
    staleTime: 10000,
    retry: 1,
  });

  const power = capabilitiesQuery.data?.features['remote_power_actions'];
  const termination = capabilitiesQuery.data?.features['process_termination'];
  const elevated = capabilitiesQuery.data?.elevated ?? false;
  const authIssue =
    linkStatus === 'unauthorized' || (capabilitiesQuery.error instanceof ApiError && capabilitiesQuery.error.kind === 'auth');

  const begin = async (action: PowerAction) => {
    setFeedback(null);
    setChallenging(action);
    try {
      const challenge = await api.challenge(action === 'shutdown' ? 'system_shutdown' : 'system_restart', {
        delay_seconds: delay,
      });
      setPending({ action, token: challenge.token, warning: challenge.warning, delay });
    } catch (issue) {
      setFeedback({ tone: 'bad', text: errorMessage(issue) });
    } finally {
      setChallenging(null);
    }
  };

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    setFeedback(null);
    try {
      const body = {
        confirm: true,
        confirmation_token: pending.token,
        delay_seconds: pending.delay,
        force: false,
        reason: 'Requested from ZOR Sentinel remote management',
      };
      if (pending.action === 'shutdown') await api.shutdown(body);
      else await api.restart(body);
      setFeedback({
        tone: 'ok',
        text: `${pending.action === 'shutdown' ? 'Shutdown' : 'Restart'} scheduled in ${pending.delay} seconds. The host will execute it.`,
      });
      setPending(null);
      void auditQuery.refetch();
    } catch (issue) {
      setFeedback({ tone: 'bad', text: errorMessage(issue) });
    } finally {
      setBusy(false);
    }
  };

  const disabledReason = !capabilitiesQuery.isSuccess
    ? capabilitiesQuery.isLoading
      ? 'Checking agent capabilities…'
      : 'Capabilities could not be read.'
    : power && (!power.supported || power.status === 'unavailable')
      ? power.reason ?? 'The agent reports that remote power actions are unavailable.'
      : null;

  const auditItems = auditQuery.data?.items ?? [];

  return (
    <div className="page-shell">
      <div>
        <h2 className="text-lg font-semibold text-ink">Remote management</h2>
        <p className="text-xs text-ink-muted">
          Authorised power and process actions on the monitored host. Every destructive action needs a
          server-issued confirmation token.
        </p>
      </div>

      {feedback && (
        <div
          role={feedback.tone === 'bad' ? 'alert' : 'status'}
          className="surface-card flex items-center justify-between gap-2 px-3.5 py-2 text-xs"
          style={{
            borderColor: `color-mix(in srgb, var(${feedback.tone === 'ok' ? '--ok' : '--bad'}) 35%, var(--line))`,
          }}
        >
          <span className="flex min-w-0 items-center gap-2">
            {feedback.tone === 'ok' ? (
              <CheckCircle2 size={13} className="shrink-0 text-ok" aria-hidden="true" />
            ) : (
              <AlertCircle size={13} className="shrink-0 text-bad" aria-hidden="true" />
            )}
            <span className={feedback.tone === 'ok' ? 'text-ok' : 'text-bad'}>{feedback.text}</span>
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

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="Host" value={snapshot?.host.hostname ?? '—'} hint={snapshot?.host.os ?? 'no snapshot'} />
        <MetricTile
          label="Agent"
          value={capabilitiesQuery.data ? (elevated ? 'Elevated' : 'Standard user') : '—'}
          hint={capabilitiesQuery.data?.platform ?? 'capabilities'}
          loading={capabilitiesQuery.isLoading}
        />
        <MetricTile label="Uptime" value={duration(system?.uptimeSeconds ?? snapshot?.host.uptimeSeconds ?? null)} />
        <MetricTile
          label="Freshness"
          value={status ? status.charAt(0).toUpperCase() + status.slice(1) : '—'}
          accent={status === 'live' ? 'ok' : status === 'stale' || status === 'degraded' ? 'warn' : null}
        />
      </div>

      {(authIssue || capabilitiesQuery.isError) && (
        <Panel title="Agent capabilities unavailable">
          <ErrorState
            title={authIssue ? 'Authentication required' : 'Cannot read capabilities'}
            detail={
              authIssue
                ? 'Add a valid access token in Settings. Remote actions stay disabled until the agent confirms support.'
                : errorMessage(capabilitiesQuery.error)
            }
            onRetry={() => void capabilitiesQuery.refetch()}
          />
        </Panel>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Power" subtitle="Shutdown and restart">
          <div className="space-y-3">
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-ink-muted">Delay</p>
              <SegmentedControl
                value={String(delay)}
                onChange={(value) => setDelay(Number(value))}
                ariaLabel="Power action delay"
                options={DELAY_OPTIONS}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="danger"
                size="md"
                loading={challenging === 'shutdown'}
                disabled={busy || challenging !== null || disabledReason !== null}
                onClick={() => void begin('shutdown')}
                title={disabledReason ?? undefined}
              >
                Shut down host
              </Button>
              <Button
                variant="secondary"
                size="md"
                loading={challenging === 'restart'}
                disabled={busy || challenging !== null || disabledReason !== null}
                onClick={() => void begin('restart')}
                title={disabledReason ?? undefined}
              >
                Restart host
              </Button>
            </div>
            <div
              className="flex items-start gap-2.5 rounded-control border bg-inset px-3 py-2 text-[11px] text-ink-muted"
              style={{ borderColor: 'color-mix(in srgb, var(--warn) 30%, var(--line))' }}
            >
              <AlertTriangle size={13} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
              <div className="space-y-1">
                {disabledReason && <p className="font-medium text-ink">{disabledReason}</p>}
                <p>
                  These buttons send a real command to the agent. A shutdown also ends the telemetry stream until
                  the host starts again.
                </p>
              </div>
            </div>
          </div>
        </Panel>

        <Panel title="Processes" subtitle="Terminate a process safely">
          <div className="space-y-3 text-xs text-ink-muted">
            <p>
              Process termination is available from the Processes screen. The agent verifies the process
              creation time, refuses protected system processes and records each attempt in its audit log.
            </p>
            {termination && (
              <div className="inset-well flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px]">
                <span className="text-ink-muted">
                  Capability{termination.reason ? ` · ${termination.reason}` : ''}
                </span>
                <span
                  className={`badge ${
                    termination.supported && termination.status === 'available'
                      ? 'ok'
                      : termination.status === 'partial'
                        ? 'warn'
                        : ''
                  }`}
                >
                  {termination.supported ? termination.status : 'unsupported'}
                </span>
              </div>
            )}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigate('/processes')}
              iconRight={<ArrowRight size={12} aria-hidden="true" />}
            >
              Open Processes
            </Button>
          </div>
        </Panel>
      </div>

      <Panel title="Agent capability report" subtitle="Read-only">
        {capabilitiesQuery.isLoading ? (
          <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2">
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="skeleton h-8 rounded-control" />
            ))}
          </div>
        ) : capabilitiesQuery.isSuccess ? (
          <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2">
            {Object.entries(capabilitiesQuery.data.features).map(([name, feature]) => {
              const badgeTone =
                feature.supported && feature.status === 'available'
                  ? 'ok'
                  : feature.status === 'partial'
                    ? 'warn'
                    : '';
              const dotClass =
                badgeTone === 'ok' ? 'bg-ok' : badgeTone === 'warn' ? 'bg-warn' : 'bg-ink-faint';
              return (
                <div
                  key={name}
                  title={feature.reason ?? feature.source ?? undefined}
                  className="inset-well flex items-center justify-between gap-3 px-2.5 py-1.5"
                >
                  <span className="truncate text-[11px] font-medium text-ink">{formatCapabilityLabel(name)}</span>
                  <span className={`badge shrink-0 ${badgeTone}`}>
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
                    {feature.status}
                  </span>
                </div>
              );
            })}
            <p className="pt-1 text-[10px] text-ink-faint md:col-span-2">
              {number(Object.keys(capabilitiesQuery.data.features).length)} features reported ·{' '}
              {capabilitiesQuery.data.platform} · {elevated ? 'elevated agent' : 'standard user agent'}
            </p>
          </div>
        ) : (
          <p className="text-xs text-ink-muted">No capability report available.</p>
        )}
      </Panel>

      <Panel
        title="Recent audit log"
        subtitle="Security and remote command events"
        actions={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void auditQuery.refetch()}
            aria-label="Refresh audit log"
          >
            <RefreshCw
              size={11}
              className={auditQuery.isFetching ? 'animate-spin' : undefined}
              aria-hidden="true"
            />
          </Button>
        }
        bodyClassName={auditItems.length > 0 ? 'p-0' : undefined}
      >
        {auditQuery.isLoading ? (
          <div className="space-y-1.5">
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className="skeleton h-6 rounded-control" />
            ))}
          </div>
        ) : auditQuery.isError ? (
          <ErrorState
            compact
            title="Cannot load audit log"
            detail={errorMessage(auditQuery.error)}
            onRetry={() => void auditQuery.refetch()}
          />
        ) : auditItems.length === 0 ? (
          <EmptyState compact title="No audit events" detail="No audit events recorded yet." />
        ) : (
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full min-w-[640px] text-xs">
              <thead>
                <tr className="text-left text-[10px] font-medium text-ink-faint">
                  <th className="sticky-th px-4 py-2 font-medium">Time</th>
                  <th className="sticky-th px-3 py-2 font-medium">Action</th>
                  <th className="sticky-th px-3 py-2 font-medium">Target</th>
                  <th className="sticky-th px-3 py-2 font-medium">Actor</th>
                  <th className="sticky-th px-4 py-2 font-medium">Outcome</th>
                </tr>
              </thead>
              <tbody>
                {auditItems.map((ev) => {
                  const outcomeStyle = OUTCOME_STYLE[ev.outcome];
                  return (
                    <tr key={ev.id} className="border-b border-line transition-colors duration-100 last:border-0 hover:bg-inset">
                      <td
                        className="px-4 py-2 font-mono text-[11px] tnum text-ink-muted"
                        title={dateTime(ev.timestamp)}
                      >
                        {clockTime(ev.timestamp)}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-ink">{ev.action}</td>
                      <td className="max-w-[200px] truncate px-3 py-2 text-ink-muted" title={ev.target ?? undefined}>
                        {ev.target ?? '—'}
                      </td>
                      <td className="px-3 py-2 text-ink-muted" title={ev.clientIp ?? undefined}>
                        {ev.actor ?? '—'}
                      </td>
                      <td className="px-4 py-2">
                        <span className={`badge ${outcomeStyle.badge}`}>
                          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${outcomeStyle.dot}`} aria-hidden="true" />
                          {ev.outcome}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Dialog
        open={pending !== null}
        onClose={() => {
          if (!busy) setPending(null);
        }}
        title={pending?.action === 'shutdown' ? 'Shut down host' : 'Restart host'}
        footer={
          <>
            <Button size="sm" variant="secondary" onClick={() => setPending(null)} disabled={busy}>
              Cancel
            </Button>
            <Button size="sm" variant="danger" loading={busy} onClick={() => void confirm()} disabled={busy}>
              {busy ? 'Sending…' : pending?.action === 'shutdown' ? 'Shut down' : 'Restart'}
            </Button>
          </>
        }
      >
        {pending && (
          <div className="space-y-2.5 text-xs text-ink-muted">
            <p className="text-ink">{pending.warning}</p>
            <p>
              Host: <span className="font-medium text-ink">{snapshot?.host.hostname ?? 'unknown'}</span> · delay{' '}
              <span className="font-medium tnum text-ink">{pending.delay} s</span>
            </p>
            <div
              className="flex items-start gap-2 rounded-control border bg-inset px-2.5 py-2 text-[11px]"
              style={{ borderColor: 'color-mix(in srgb, var(--warn) 30%, var(--line))' }}
            >
              <AlertTriangle size={12} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
              <p>This is a real command on the monitored computer. Save your work before you confirm.</p>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

const CAPABILITY_LABELS: Record<string, string> = {
  cpu_monitoring: 'CPU monitoring',
  gpu_nvml: 'GPU NVML',
  gpu_pdh: 'GPU PDH',
  memory_extended: 'Extended memory',
  storage_io: 'Storage I/O',
  storage_smart: 'Storage S.M.A.R.T.',
  network_io: 'Network I/O',
  network_connections: 'Network connections',
  thermal_lhm: 'Thermal LHM bridge',
  thermal_wmi: 'Thermal ACPI / WMI',
  battery_metrics: 'Battery metrics',
  process_management: 'Process management',
  process_termination: 'Process termination',
  services_readonly: 'Services (read-only)',
  startup_readonly: 'Startup (read-only)',
  history_sqlite: 'History SQLite',
  diagnostics_alerts: 'Diagnostics & alerts',
  remote_power_actions: 'Remote power actions',
  tailscale_detected: 'Tailscale network',
};

function formatCapabilityLabel(key: string): string {
  return CAPABILITY_LABELS[key] ?? key.replaceAll('_', ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}
