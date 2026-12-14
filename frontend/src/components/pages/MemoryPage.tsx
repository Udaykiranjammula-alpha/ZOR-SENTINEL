import { useMemo } from 'react';
import { useTelemetry } from '../../lib/store/telemetry';
import { usePreferences, RANGES } from '../../lib/store/preferences';
import { Sparkline } from '../charts/Sparkline';
import { EChart } from '../charts/EChart';
import { MetricTile } from '../ui/MetricTile';
import { Panel } from '../ui/Panel';
import { EmptyState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { percent, bytes } from '../../lib/format';
import { useNow } from '../../lib/hooks/useEnvironment';

export function MemoryPage() {
  const snapshot = useTelemetry((state) => state.snapshot);
  const samples = useTelemetry((state) => state.samples);
  const range = usePreferences((state) => state.range);
  const setRange = usePreferences((state) => state.setRange);
  const now = useNow(1000);
  const rangeSpec = RANGES.find((r) => r.key === range)!;
  const windowSamples = useMemo(() => samples.filter((s) => s.t >= now - rangeSpec.seconds * 1000), [samples, rangeSpec.seconds, now]);

  const processes = useTelemetry((state) => state.processes);
  const system = useTelemetry((state) => state.system);
  const mem = snapshot?.memory;
  const total = mem?.totalBytes ?? null;
  const used = mem?.usedBytes ?? null;
  const cached = mem?.cachedBytes ?? null;
  const available = mem?.availableBytes ?? null;
  const usedPct = total && used !== null ? (used / total) * 100 : null;
  const cachedPct = total && cached !== null ? (cached / total) * 100 : null;
  const availablePct = total && available !== null ? (available / total) * 100 : null;
  const speedMts = mem?.configuredSpeedMts ?? system?.configuredSpeedMts ?? mem?.ratedSpeedMts ?? system?.ratedSpeedMts ?? null;
  const modules = mem?.modules ?? [];

  const option = useMemo(() => ({
    animation: false,
    grid: { left: 48, right: 12, top: 12, bottom: 24 },
    xAxis: { type: 'category', data: windowSamples.map((s) => new Date(s.t).toLocaleTimeString('en-US', { hour12: false, minute: '2-digit', second: '2-digit' })), axisLabel: { color: 'var(--ink-faint)', fontSize: 10 }, axisLine: { lineStyle: { color: 'var(--line)' } }, axisTick: { show: false } },
    yAxis: { type: 'value', splitLine: { lineStyle: { color: 'var(--line)', type: 'dashed' } }, axisLabel: { color: 'var(--ink-faint)', fontSize: 10, formatter: (v: number) => bytes(v) } },
    tooltip: { trigger: 'axis', backgroundColor: 'var(--surface)', borderColor: 'var(--line)', textStyle: { color: 'var(--ink)', fontSize: 11 } },
    series: [
      { name: 'Used', type: 'line', data: windowSamples.map((s) => s.memUsed), showSymbol: false, lineStyle: { width: 1.5, color: 'var(--series-1)' }, areaStyle: { color: 'var(--series-1)', opacity: 0.08 }, connectNulls: false },
    ],
  }), [windowSamples]);

  const topByMem = useMemo(
    () => [...processes].sort((a, b) => (b.memoryBytes ?? 0) - (a.memoryBytes ?? 0)).slice(0, 8),
    [processes],
  );

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Memory</h2>
          <p className="text-xs text-ink-muted">RAM and swap utilization</p>
        </div>
        <SegmentedControl value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r.key, label: r.label }))} />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="Used" value={bytes(used)} hint={percent(usedPct ?? null, 1)} spark={<Sparkline data={windowSamples.map((s) => s.memPressure)} color="var(--series-1)" height={24} fill />} accent={tone(usedPct)} />
        <MetricTile label="Available" value={bytes(available)} hint={percent(availablePct ?? null, 1)} />
        <MetricTile label="Cached" value={bytes(cached)} hint={percent(cachedPct ?? null, 1)} />
        <MetricTile label="Swap" value={bytes(mem?.swapUsedBytes ?? null)} hint={`of ${bytes(mem?.swapTotalBytes ?? null)}`} />
      </div>

      <Panel title="Memory distribution" subtitle="Current">
        {total === null ? (
          <EmptyState title="Memory data unavailable" detail="The agent did not report memory totals." />
        ) : (
          <div className="space-y-2">
            <div className="flex h-3 overflow-hidden rounded-full bg-inset">
              <div className="bg-series-1" style={{ width: `${usedPct ?? 0}%` }} title="In use (Physical)" />
              <div
                className="bg-series-2"
                style={{ width: `${availablePct ?? 0}%`, opacity: 0.45 }}
                title="Available (Standby cache + free)"
              />
            </div>
            <div className="flex flex-wrap gap-4 text-[11px] text-ink-muted">
              <LegendDot color="var(--series-1)" label="In use" value={bytes(used)} />
              <LegendDot color="var(--series-2)" label="Available" value={bytes(available)} />
              <LegendDot color="var(--series-3)" label="Cached (Standby + System)" value={bytes(cached)} />
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2 text-xs md:grid-cols-5">
              <Stat label="Total" value={bytes(total)} />
              <Stat
                label="Committed"
                value={
                  mem?.commitLimitBytes
                    ? `${bytes(mem.committedBytes ?? null)} / ${bytes(mem.commitLimitBytes)}`
                    : bytes(mem?.committedBytes ?? null)
                }
              />
              <Stat label="Pressure" value={percent(mem?.pressurePercent ?? null, 1)} />
              <Stat label="Swap total" value={bytes(mem?.swapTotalBytes ?? null)} />
              <Stat label="Speed" value={speedMts !== null ? `${speedMts} MT/s` : '—'} />
            </div>
            {modules.length > 0 && (
              <div className="flex flex-wrap gap-2 border-t border-line pt-2 text-[11px] text-ink-muted">
                {modules.map((mod, idx) => (
                  <span key={`${mod.slot ?? 'dimm'}-${idx}`} className="badge tnum">
                    {[mod.slot, mod.manufacturer, mod.formFactor, bytes(mod.capacityBytes), mod.configuredSpeedMts ? `${mod.configuredSpeedMts} MT/s` : null]
                      .filter((v) => v && v !== '—')
                      .join(' · ')}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </Panel>

      <Panel title="Memory usage over time" subtitle="Bytes">
        {windowSamples.length < 2 ? (
          <EmptyState title="Collecting data" detail="At least two samples are needed." />
        ) : (
          <EChart option={option} height={240} />
        )}
      </Panel>

      <Panel title="Top consumers" subtitle="By memory">
        {topByMem.length === 0 ? (
          <EmptyState title="No process data" detail="Process memory unavailable." />
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[10px] font-medium text-ink-faint">
                <th className="pb-1.5 font-medium">Name</th>
                <th className="pb-1.5 text-right font-medium">Memory</th>
                <th className="pb-1.5 text-right font-medium">Share</th>
              </tr>
            </thead>
            <tbody>
              {topByMem.map((proc) => {
                const share = total ? ((proc.memoryBytes ?? 0) / total) * 100 : null;
                return (
                  <tr key={proc.pid} className="border-t border-line">
                    <td className="py-1.5 text-ink">
                      <span className="block truncate">{proc.name}</span>
                      <span className="block text-[10px] text-ink-faint tnum">PID {proc.pid}</span>
                    </td>
                    <td className="py-1.5 text-right tnum text-ink">{bytes(proc.memoryBytes)}</td>
                    <td className="py-1.5 text-right tnum text-ink-muted">{percent(share, 1)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}

function LegendDot({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="h-2 w-2 rounded-sm" style={{ background: color }} />
      <span>{label}</span>
      <span className="tnum text-ink">{value}</span>
    </span>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-medium text-ink-muted">{label}</p>
      <p className="mt-0.5 text-sm font-semibold tnum text-ink">{value}</p>
    </div>
  );
}

function tone(value: number | null): 'ok' | 'warn' | 'bad' | null {
  if (value === null) return null;
  if (value >= 92) return 'bad';
  if (value >= 80) return 'warn';
  return 'ok';
}
