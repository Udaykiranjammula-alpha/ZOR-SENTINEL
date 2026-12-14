import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, RefreshCw } from 'lucide-react';
import { api, errorMessage, ApiError } from '../../lib/api/client';
import { useConnection, useTelemetry } from '../../lib/store/telemetry';
import { navigate } from '../../lib/router';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { Dialog } from '../ui/Dialog';
import { ErrorState } from '../ui/EmptyState';
import { MetricTile } from '../ui/MetricTile';
import { clockTime, duration, number } from '../../lib/format';

type PowerAction = 'shutdown' | 'restart';

interface PendingPower {
  action: PowerAction;
  token: string;
  warning: string;
  delay: number;
}

export function RemotePage() {
  const snapshot = useTelemetry((state) => state.snapshot);
  const system = useTelemetry((state) => state.system);
  const status = useTelemetry((state) => state.snapshot?.freshness ?? null);
  const canQuery = useConnection((state) => state.canQuery);
  const linkStatus = useConnection((state) => state.status);
  const [delay, setDelay] = useState(10);
  const [pending, setPending] = useState<PendingPower | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const challenge = await api.challenge(action === 'shutdown' ? 'system_shutdown' : 'system_restart', {
        delay_seconds: delay,
      });
      setPending({ action, token: challenge.token, warning: challenge.warning, delay });
    } catch (issue) {
      setError(errorMessage(issue));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    setError(null);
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
      setMessage(
        `${pending.action === 'shutdown' ? 'Shutdown' : 'Restart'} scheduled in ${pending.delay} seconds. The host will execute it.`,
      );
      setPending(null);
    } catch (issue) {
      setError(errorMessage(issue));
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

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
      <div>
        <h2 className="text-lg font-semibold text-ink">Remote management</h2>
        <p className="text-xs text-ink-muted">
          Authorised power and process actions on the monitored host. Every destructive action needs a
          server-issued confirmation token.
        </p>
      </div>

      {message && (
        <div className="rounded-control border border-line bg-surface px-3 py-2 text-xs text-ok">{message}</div>
      )}
      {error && (
        <div className="rounded-control border border-line bg-surface px-3 py-2 text-xs text-bad">{error}</div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="Host" value={snapshot?.host.hostname ?? '—'} hint={snapshot?.host.os ?? 'no snapshot'} />
        <MetricTile label="Agent" value={capabilitiesQuery.data ? (elevated ? 'Elevated' : 'Standard user') : '—'} hint={capabilitiesQuery.data?.platform ?? 'capabilities'} />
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
              <p className="text-[11px] font-medium text-ink-muted">Delay</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {[0, 10, 30, 60].map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setDelay(value)}
                    aria-pressed={delay === value}
                    className={`h-7 rounded-control border px-2.5 text-xs font-medium transition-colors ${
                      delay === value
                        ? 'border-line-strong bg-selection text-ink'
                        : 'border-line bg-surface text-ink-muted hover:text-ink'
                    }`}
                  >
                    {value === 0 ? 'Immediate' : `${value} s`}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="danger"
                size="md"
                disabled={busy || disabledReason !== null}
                onClick={() => void begin('shutdown')}
                title={disabledReason ?? undefined}
              >
                Shut down host
              </Button>
              <Button
                variant="secondary"
                size="md"
                disabled={busy || disabledReason !== null}
                onClick={() => void begin('restart')}
                title={disabledReason ?? undefined}
              >
                Restart host
              </Button>
            </div>
            {disabledReason && <p className="text-[11px] text-ink-faint">{disabledReason}</p>}
            <p className="text-[11px] text-ink-faint">
              These buttons send a real command to the agent. A shutdown also ends the telemetry stream until
              the host starts again.
            </p>
          </div>
        </Panel>

        <Panel title="Processes" subtitle="Terminate a process safely">
          <div className="space-y-2 text-xs text-ink-muted">
            <p>
              Process termination is available from the Processes screen. The agent verifies the process
              creation time, refuses protected system processes and records each attempt in its audit log.
            </p>
            {termination && (
              <p className="text-[11px] text-ink-faint">
                Capability: {termination.supported ? termination.status : 'unsupported'}
                {termination.reason ? ` · ${termination.reason}` : ''}
              </p>
            )}
            <Button size="sm" variant="secondary" onClick={() => navigate('/processes')} iconLeft={<Link size={12} />}>
              Open Processes
            </Button>
          </div>
        </Panel>
      </div>

      <Panel title="Agent capability report" subtitle="Read-only">
        {capabilitiesQuery.isLoading ? (
          <p className="text-xs text-ink-muted">Reading capability report…</p>
        ) : capabilitiesQuery.isSuccess ? (
          <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2">
            {Object.entries(capabilitiesQuery.data.features).map(([name, feature]) => (
              <div key={name} className="flex items-center justify-between gap-3 rounded-control border border-line bg-inset px-2.5 py-1.5">
                <span className="truncate text-[11px] text-ink">{formatCapabilityLabel(name)}</span>
                <span className={`badge ${feature.supported && feature.status === 'available' ? 'ok' : feature.status === 'partial' ? 'warn' : ''}`}>
                  {feature.status}
                </span>
              </div>
            ))}
            <p className="text-[10px] text-ink-faint md:col-span-2">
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
          <Button size="sm" variant="ghost" onClick={() => void auditQuery.refetch()} aria-label="Refresh audit log">
            <RefreshCw size={11} />
          </Button>
        }
        dense
      >
        {auditQuery.isLoading ? (
          <p className="p-3 text-xs text-ink-muted">Loading audit records…</p>
        ) : auditQuery.isError ? (
          <p className="p-3 text-xs text-ink-muted">{errorMessage(auditQuery.error)}</p>
        ) : (auditQuery.data?.items.length ?? 0) === 0 ? (
          <p className="p-3 text-xs text-ink-muted">No audit events recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-xs">
              <thead>
                <tr className="border-b border-line text-left text-[10px] font-medium text-ink-faint">
                  <th className="px-3 py-2 font-medium">Time</th>
                  <th className="px-3 py-2 font-medium">Action</th>
                  <th className="px-3 py-2 font-medium">Target</th>
                  <th className="px-3 py-2 font-medium">Actor</th>
                  <th className="px-3 py-2 font-medium">Outcome</th>
                </tr>
              </thead>
              <tbody>
                {auditQuery.data!.items.map((ev) => (
                  <tr key={ev.id} className="border-b border-line last:border-0 hover:bg-inset">
                    <td className="px-3 py-1.5 font-mono text-[11px] tnum text-ink-muted">{clockTime(ev.timestamp)}</td>
                    <td className="px-3 py-1.5 font-mono text-[11px] text-ink">{ev.action}</td>
                    <td className="max-w-[200px] truncate px-3 py-1.5 text-ink-muted">{ev.target ?? '—'}</td>
                    <td className="px-3 py-1.5 text-ink-muted">{ev.actor ?? '—'}</td>
                    <td className="px-3 py-1.5">
                      <span className={`badge ${ev.outcome === 'success' ? 'ok' : ev.outcome === 'denied' ? 'warn' : 'bad'}`}>
                        {ev.outcome}
                      </span>
                    </td>
                  </tr>
                ))}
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
            <Button size="sm" variant="danger" onClick={() => void confirm()} disabled={busy}>
              {busy ? 'Sending…' : pending?.action === 'shutdown' ? 'Shut down' : 'Restart'}
            </Button>
          </>
        }
      >
        {pending && (
          <div className="space-y-2 text-xs text-ink-muted">
            <p className="text-ink">{pending.warning}</p>
            <p>
              Host: <span className="text-ink">{snapshot?.host.hostname ?? 'unknown'}</span> · delay{' '}
              <span className="tnum text-ink">{pending.delay} s</span>
            </p>
            <p>This is a real command on the monitored computer. Save your work before you confirm.</p>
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
