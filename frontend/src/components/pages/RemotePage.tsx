import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'lucide-react';
import { api, errorMessage, ApiError } from '../../lib/api/client';
import { useTelemetry } from '../../lib/store/telemetry';
import { navigate } from '../../lib/router';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { Dialog } from '../ui/Dialog';
import { ErrorState } from '../ui/EmptyState';
import { MetricTile } from '../ui/MetricTile';
import { duration, number } from '../../lib/format';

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
  const [delay, setDelay] = useState(10);
  const [pending, setPending] = useState<PendingPower | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const capabilitiesQuery = useQuery({
    queryKey: ['capabilities'],
    queryFn: ({ signal }) => api.capabilities(signal),
    staleTime: 60000,
    retry: 1,
  });

  const power = capabilitiesQuery.data?.features['remote_power_actions'];
  const termination = capabilitiesQuery.data?.features['process_termination'];
  const elevated = capabilitiesQuery.data?.elevated ?? false;
  const authIssue = capabilitiesQuery.error instanceof ApiError && capabilitiesQuery.error.kind === 'auth';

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
          value={status ?? '—'}
          accent={status === 'live' ? 'ok' : status === 'stale' ? 'warn' : null}
        />
      </div>

      {capabilitiesQuery.isError && (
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
                <span className="truncate text-[11px] text-ink">{name.replaceAll('_', ' ')}</span>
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
