import { useMemo } from 'react';
import { useTelemetry } from '../../lib/store/telemetry';
import { usePreferences, RANGES } from '../../lib/store/preferences';
import { EChart } from '../charts/EChart';
import { Panel } from '../ui/Panel';
import { EmptyState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { MetricTile } from '../ui/MetricTile';
import { percent, bytes } from '../../lib/format';
import { useNow } from '../../lib/hooks/useEnvironment';

export function NetworkPage() {
  const snapshot = useTelemetry((state) => state.snapshot);
  const samples = useTelemetry((state) => state.samples);
  const range = usePreferences((state) => state.range);
  const setRange = usePreferences((state) => state.setRange);
  const now = useNow(1000);
  const rangeSpec = RANGES.find((r) => r.key === range)!;
  const windowSamples = useMemo(() => samples.filter((s) => s.t >= now - rangeSpec.seconds * 1000), [samples, rangeSpec.seconds, now]);

  const interfaces = snapshot?.network.interfaces ?? [];
  const rxTotal = interfaces.reduce((a, i) => a + (i.receivedBytesPerSecond ?? 0), 0);
  const txTotal = interfaces.reduce((a, i) => a + (i.sentBytesPerSecond ?? 0), 0);

  const trafficOption = useMemo(() => ({
    animation: false,
    grid: { left: 48, right: 12, top: 12, bottom: 24 },
    xAxis: { type: 'category', data: windowSamples.map((s) => new Date(s.t).toLocaleTimeString('en-US', { hour12: false, minute: '2-digit', second: '2-digit' })), axisLabel: { color: 'var(--ink-faint)', fontSize: 10 }, axisLine: { lineStyle: { color: 'var(--line)' } }, axisTick: { show: false } },
    yAxis: { type: 'value', splitLine: { lineStyle: { color: 'var(--line)', type: 'dashed' } }, axisLabel: { color: 'var(--ink-faint)', fontSize: 10, formatter: (v: number) => bytes(v) + '/s' } },
    tooltip: { trigger: 'axis', backgroundColor: 'var(--surface)', borderColor: 'var(--line)', textStyle: { color: 'var(--ink)', fontSize: 11 } },
    legend: { data: ['Received', 'Sent'], textStyle: { color: 'var(--ink-muted)', fontSize: 10 }, top: 0, right: 0 },
    series: [
      { name: 'Received', type: 'line', data: windowSamples.map((s) => s.rx), showSymbol: false, lineStyle: { width: 1.5, color: 'var(--series-1)' }, connectNulls: false },
      { name: 'Sent', type: 'line', data: windowSamples.map((s) => s.tx), showSymbol: false, lineStyle: { width: 1.5, color: 'var(--series-2)' }, connectNulls: false },
    ],
  }), [windowSamples]);

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Network</h2>
          <p className="text-xs text-ink-muted">Interfaces, throughput and latency</p>
        </div>
        <SegmentedControl value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r.key, label: r.label }))} />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="Received" value={bytes(rxTotal)} unit="/s" />
        <MetricTile label="Sent" value={bytes(txTotal)} unit="/s" />
        <MetricTile
          label="Latency"
          value={snapshot?.network.latencyMs != null ? `${snapshot.network.latencyMs.toFixed(0)} ms` : '—'}
          hint="agent-reported"
        />
        <MetricTile label="Packet loss" value={percent(snapshot?.network.packetLossPercent ?? null, 2)} />
      </div>

      <Panel title="Throughput over time" subtitle="Bytes per second">
        {windowSamples.length < 2 ? (
          <EmptyState title="Collecting data" detail="At least two samples are needed." />
        ) : (
          <EChart option={trafficOption} height={220} />
        )}
      </Panel>

      <Panel title="Interfaces" subtitle={`${interfaces.length} adapter(s)`}>
        {interfaces.length === 0 ? (
          <EmptyState title="No interfaces" detail="The agent did not report network interfaces." />
        ) : (
          <div className="space-y-3">
            {interfaces.map((iface) => (
              <div key={iface.id} className="rounded-control border border-line bg-inset p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-ink">
                      {iface.name}
                      <span className={`ml-2 inline-block h-1.5 w-1.5 rounded-full ${iface.connected ? 'bg-ok' : 'bg-bad'}`} />
                    </p>
                    <p className="text-[11px] text-ink-muted">{iface.kind} · {iface.ipv4 ?? 'no IPv4'} · {iface.linkSpeedMbps !== null ? `${iface.linkSpeedMbps} Mb/s` : 'link speed unavailable'}</p>
                  </div>
                  <div className="text-right text-[11px] text-ink-muted">
                    <p className="tnum">↓ {bytes(iface.receivedBytesPerSecond)}/s</p>
                    <p className="tnum">↑ {bytes(iface.sentBytesPerSecond)}/s</p>
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] md:grid-cols-4">
                  <Stat label="Received total" value={bytes(iface.totalReceivedBytes)} />
                  <Stat label="Sent total" value={bytes(iface.totalSentBytes)} />
                  <Stat label="Signal" value={iface.signalQualityPercent !== null ? `${iface.signalQualityPercent.toFixed(0)}%` : '—'} />
                  <Stat label="State" value={iface.connected ? 'Connected' : 'Disconnected'} />
                </div>
              </div>
            ))}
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
