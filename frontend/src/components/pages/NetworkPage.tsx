import { useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Search, X } from 'lucide-react';
import { api, errorMessage, ApiError } from '../../lib/api/client';
import { useConnection, useTelemetry } from '../../lib/store/telemetry';
import { usePreferences, RANGES } from '../../lib/store/preferences';
import { EChart } from '../charts/EChart';
import { Sparkline } from '../charts/Sparkline';
import { Panel } from '../ui/Panel';
import { Button } from '../ui/Button';
import { EmptyState, ErrorState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { MetricTile } from '../ui/MetricTile';
import { percent, bytes, rate, number, clockTime, formatChartRate } from '../../lib/format';
import { useNow } from '../../lib/hooks/useEnvironment';

const formatRateTooltip = (value: number | null) => formatChartRate(value, 1);

function sumNullable(values: Array<number | null>): number | null {
  let total = 0;
  let seen = false;
  for (const value of values) {
    if (value !== null) {
      total += value;
      seen = true;
    }
  }
  return seen ? total : null;
}

function signalToneClass(value: number): string {
  if (value >= 60) return 'bg-ok';
  if (value >= 30) return 'bg-warn';
  return 'bg-bad';
}

export function NetworkPage() {
  const snapshot = useTelemetry((state) => state.snapshot);
  const samples = useTelemetry((state) => state.samples);
  const range = usePreferences((state) => state.range);
  const setRange = usePreferences((state) => state.setRange);
  const [connSearch, setConnSearch] = useState('');
  const [connDraft, setConnDraft] = useState('');
  const [protocol, setProtocol] = useState<'all' | 'tcp' | 'udp'>('all');
  const [showAllAdapters, setShowAllAdapters] = useState(false);
  const connInputRef = useRef<HTMLInputElement | null>(null);
  const now = useNow(1000);
  const canQuery = useConnection((state) => state.canQuery);
  const linkStatus = useConnection((state) => state.status);
  const rangeSpec = RANGES.find((r) => r.key === range)!;
  const windowSamples = useMemo(
    () => samples.filter((s) => s.t >= now - rangeSpec.seconds * 1000),
    [samples, rangeSpec.seconds, now],
  );

  const connectionsQuery = useQuery({
    queryKey: ['network-connections', protocol, connSearch],
    queryFn: ({ signal }) => api.networkConnections({ pageSize: 50, protocol, search: connSearch || undefined }, signal),
    enabled: canQuery,
    refetchInterval: canQuery ? 10000 : false,
    retry: 1,
  });

  const connections = connectionsQuery.data?.connections ?? [];
  const totalConnections = connectionsQuery.data?.total ?? 0;
  const authIssue =
    linkStatus === 'unauthorized' || (connectionsQuery.error instanceof ApiError && connectionsQuery.error.kind === 'auth');

  const allInterfaces = useMemo(() => {
    const list = snapshot?.network.interfaces ?? [];
    return [...list].sort(
      (a, b) =>
        Number(b.connected) - Number(a.connected) ||
        ((b.receivedBytesPerSecond ?? 0) + (b.sentBytesPerSecond ?? 0)) -
          ((a.receivedBytesPerSecond ?? 0) + (a.sentBytesPerSecond ?? 0)),
    );
  }, [snapshot?.network.interfaces]);
  const interfaces = useMemo(() => {
    if (showAllAdapters) return allInterfaces;
    const filtered = allInterfaces.filter(
      (i) => i.connected || (i.kind !== 'virtual' && i.totalReceivedBytes !== null),
    );
    return filtered.length > 0 ? filtered : allInterfaces;
  }, [allInterfaces, showAllAdapters]);
  const rxTotal = sumNullable(interfaces.map((i) => i.receivedBytesPerSecond));
  const txTotal = sumNullable(interfaces.map((i) => i.sentBytesPerSecond));

  const trafficOption = useMemo(
    () => ({
      grid: { left: 8, right: 12, top: 26, bottom: 20 },
      xAxis: {
        type: 'category',
        data: windowSamples.map((s) => clockTime(s.t)),
        axisLabel: { color: 'var(--ink-faint)', fontSize: 10 },
        axisLine: { lineStyle: { color: 'var(--line)' } },
        axisTick: { show: false },
      },
      yAxis: {
        type: 'value',
        min: 0,
        splitLine: { lineStyle: { color: 'var(--line)', type: 'dashed' } },
        axisLabel: {
          color: 'var(--ink-faint)',
          fontSize: 10,
          formatter: (v: number) => formatChartRate(v, 1),
        },
      },
      tooltip: { trigger: 'axis' },
      legend: { data: ['Received', 'Sent'], textStyle: { color: 'var(--ink-muted)', fontSize: 10 }, top: 0, right: 0 },
      series: [
        {
          name: 'Received',
          type: 'line',
          data: windowSamples.map((s) => s.rx),
          showSymbol: false,
          lineStyle: { width: 1.5, color: 'var(--series-1)' },
          areaStyle: { opacity: 0.08 },
          connectNulls: false,
        },
        {
          name: 'Sent',
          type: 'line',
          data: windowSamples.map((s) => s.tx),
          showSymbol: false,
          lineStyle: { width: 1.5, color: 'var(--series-2)' },
          areaStyle: { opacity: 0.08 },
          connectNulls: false,
        },
      ],
    }),
    [windowSamples],
  );

  const clearConnSearch = () => {
    setConnDraft('');
    setConnSearch('');
    connInputRef.current?.focus();
  };

  return (
    <div className="page-shell">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Network</h2>
          <p className="text-xs text-ink-muted">Interfaces, throughput and latency</p>
        </div>
        <SegmentedControl
          value={range}
          onChange={setRange}
          ariaLabel="Time range"
          options={RANGES.map((r) => ({ value: r.key, label: r.label }))}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile
          label="Received"
          value={bytes(rxTotal)}
          unit={rxTotal !== null ? '/s' : undefined}
          spark={<Sparkline data={windowSamples.map((s) => s.rx)} color="var(--series-1)" height={24} fill />}
        />
        <MetricTile
          label="Sent"
          value={bytes(txTotal)}
          unit={txTotal !== null ? '/s' : undefined}
          spark={<Sparkline data={windowSamples.map((s) => s.tx)} color="var(--series-2)" height={24} fill />}
        />
        <MetricTile
          label="Latency"
          value={snapshot?.network.latencyMs != null ? `${snapshot.network.latencyMs.toFixed(0)} ms` : '—'}
          hint="agent-reported"
        />
        <MetricTile label="Packet loss" value={percent(snapshot?.network.packetLossPercent ?? null, 2)} />
      </div>

      <Panel title="Throughput over time" subtitle="Bytes per second">
        <EChart
          option={trafficOption}
          height={220}
          empty={windowSamples.length < 2}
          emptyTitle="Collecting data"
          emptyDetail="At least two samples are needed to draw the chart."
          ariaLabel="Network throughput over time"
          tooltipFormatter={formatRateTooltip}
        />
      </Panel>

      <Panel
        title="Interfaces"
        subtitle={`${interfaces.length} of ${allInterfaces.length} adapter(s)`}
        actions={
          allInterfaces.length > interfaces.length || showAllAdapters ? (
            <SegmentedControl
              value={showAllAdapters ? 'all' : 'active'}
              onChange={(v) => setShowAllAdapters(v === 'all')}
              ariaLabel="Interface filter"
              options={[
                { value: 'active', label: 'Active' },
                { value: 'all', label: `All (${allInterfaces.length})` },
              ]}
            />
          ) : undefined
        }
      >
        {interfaces.length === 0 ? (
          <EmptyState title="No interfaces" detail="The agent did not report network interfaces." />
        ) : (
          <div className="space-y-3">
            {interfaces.map((iface) => {
              const signalPct =
                iface.signalQualityPercent !== null
                  ? Math.min(100, Math.max(0, iface.signalQualityPercent))
                  : null;
              return (
                <div key={iface.id} className="inset-well p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-ink">
                        {iface.name}
                        <span
                          className={`ml-2 inline-block h-1.5 w-1.5 rounded-full ${iface.connected ? 'bg-ok' : 'bg-bad'}`}
                        />
                      </p>
                      <p className="text-[11px] text-ink-muted">
                        {iface.kind} · {iface.ipv4 ?? 'no IPv4'} ·{' '}
                        {iface.linkSpeedMbps !== null ? `${iface.linkSpeedMbps} Mb/s` : 'link speed unavailable'}
                      </p>
                    </div>
                    <div className="text-right text-[11px] text-ink-muted">
                      <p className="tnum">↓ {rate(iface.receivedBytesPerSecond)}</p>
                      <p className="tnum">↑ {rate(iface.sentBytesPerSecond)}</p>
                    </div>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] md:grid-cols-4">
                    <Stat label="Received total" value={bytes(iface.totalReceivedBytes)} />
                    <Stat label="Sent total" value={bytes(iface.totalSentBytes)} />
                    <div>
                      <p className="text-[10px] font-medium text-ink-muted">Signal</p>
                      {signalPct !== null ? (
                        <div className="mt-0.5 flex items-center gap-2">
                          <span className="text-xs font-semibold tnum text-ink">{percent(signalPct, 0)}</span>
                          <div
                            className="h-1.5 w-14 overflow-hidden rounded-full bg-canvas"
                            role="progressbar"
                            aria-label={`${iface.name} signal strength`}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={Math.round(signalPct)}
                          >
                            <div
                              className={`tabular-bar h-full rounded-full ${signalToneClass(signalPct)}`}
                              style={{ width: `${signalPct}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <p className="mt-0.5 text-xs font-semibold tnum text-ink">—</p>
                      )}
                    </div>
                    <Stat label="State" value={iface.connected ? 'Connected' : 'Disconnected'} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      <Panel
        title="Active connections"
        subtitle={connectionsQuery.isSuccess ? `${number(totalConnections)} open socket(s)` : 'Live sockets'}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                setConnSearch(connDraft.trim());
              }}
              className="flex items-center gap-1"
            >
              <div className="inset-well flex h-6 items-center gap-1 px-2">
                <Search size={11} className="shrink-0 text-ink-muted" aria-hidden="true" />
                <input
                  ref={connInputRef}
                  value={connDraft}
                  onChange={(event) => {
                    const next = event.target.value;
                    setConnDraft(next);
                    if (next === '' && connSearch !== '') setConnSearch('');
                  }}
                  placeholder="IP, port or PID"
                  aria-label="Search connections"
                  className="w-28 bg-transparent text-[11px] text-ink outline-none placeholder:text-ink-faint"
                />
                {(connDraft.length > 0 || connSearch.length > 0) && (
                  <button
                    type="button"
                    onClick={clearConnSearch}
                    aria-label="Clear search"
                    title="Clear search"
                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-ink-faint transition-colors hover:bg-selection hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                  >
                    <X size={10} aria-hidden="true" />
                  </button>
                )}
              </div>
            </form>
            <SegmentedControl
              value={protocol}
              onChange={setProtocol}
              ariaLabel="Protocol filter"
              options={[
                { value: 'all', label: 'All' },
                { value: 'tcp', label: 'TCP' },
                { value: 'udp', label: 'UDP' },
              ]}
            />
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void connectionsQuery.refetch()}
              aria-label="Refresh connections"
            >
              <RefreshCw
                size={11}
                className={connectionsQuery.isFetching ? 'animate-spin' : undefined}
                aria-hidden="true"
              />
            </Button>
          </div>
        }
        bodyClassName="p-0"
      >
        {connectionsQuery.isLoading ? (
          <div className="space-y-1.5 p-3">
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className="skeleton h-6 rounded-control" />
            ))}
          </div>
        ) : authIssue || connectionsQuery.isError ? (
          <ErrorState
            title={authIssue ? 'Authentication required' : 'Cannot load connections'}
            detail={authIssue ? 'Sign in from Settings to view active sockets.' : errorMessage(connectionsQuery.error)}
            onRetry={() => void connectionsQuery.refetch()}
          />
        ) : connections.length === 0 ? (
          <EmptyState
            title="No matching connections"
            detail={connSearch ? `No active sockets match “${connSearch}”.` : 'No active sockets match this filter.'}
          />
        ) : (
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full min-w-[680px] text-xs">
              <thead>
                <tr className="text-left text-[10px] font-medium text-ink-faint">
                  <th className="sticky-th px-3 py-2 font-medium">Proto</th>
                  <th className="sticky-th px-3 py-2 font-medium">Local</th>
                  <th className="sticky-th px-3 py-2 font-medium">Remote</th>
                  <th className="sticky-th px-3 py-2 font-medium">State</th>
                  <th className="sticky-th px-3 py-2 font-medium">Process</th>
                </tr>
              </thead>
              <tbody>
                {connections.map((conn, idx) => (
                  <tr
                    key={`${conn.protocol}-${conn.localAddress}:${conn.localPort}-${conn.remoteAddress ?? ''}:${conn.remotePort ?? ''}-${idx}`}
                    className="border-b border-line transition-colors duration-100 last:border-0 hover:bg-inset"
                  >
                    <td className="px-3 py-1.5 uppercase text-ink-muted">{conn.protocol}</td>
                    <td className="px-3 py-1.5 font-mono text-[11px] tnum text-ink">
                      {conn.localAddress}:{conn.localPort}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[11px] tnum text-ink-muted">
                      {conn.remoteAddress ? `${conn.remoteAddress}:${conn.remotePort ?? ''}` : '—'}
                    </td>
                    <td className="px-3 py-1.5">
                      <span className="badge">{conn.state ?? '—'}</span>
                    </td>
                    <td className="max-w-[200px] truncate px-3 py-1.5 text-ink-muted">
                      {conn.processName ?? '—'}{' '}
                      {conn.pid !== null && <span className="text-[10px] text-ink-faint tnum">#{conn.pid}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-medium text-ink-muted">{label}</p>
      <p className="mt-0.5 text-xs font-semibold tnum text-ink">{value}</p>
    </div>
  );
}
