import { useMemo } from 'react';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { useTelemetry, type HistorySample } from '../../lib/store/telemetry';
import { usePreferences, RANGES } from '../../lib/store/preferences';
import { navigate } from '../../lib/router';
import { Sparkline } from '../charts/Sparkline';
import { EChart, areaGradient } from '../charts/EChart';
import { MetricTile } from '../ui/MetricTile';
import { Panel } from '../ui/Panel';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { percent, bytes, bytesShare, clockTime, formatChartBytes } from '../../lib/format';
import { useNow } from '../../lib/hooks/useEnvironment';

const formatBytesTooltip = (value: number | null) => formatChartBytes(value, 1);

export function MemoryPage() {
  const snapshot = useTelemetry((state) => state.snapshot);
  const samples = useTelemetry((state) => state.samples);
  const range = usePreferences((state) => state.range);
  const setRange = usePreferences((state) => state.setRange);
  const now = useNow(1000);
  const rangeSpec = RANGES.find((r) => r.key === range)!;
  const windowSamples = useMemo(
    () => samples.filter((s) => s.t >= now - rangeSpec.seconds * 1000),
    [samples, rangeSpec.seconds, now],
  );

  const processes = useTelemetry((state) => state.processes);
  const system = useTelemetry((state) => state.system);
  const mem = snapshot?.memory;
  const total = mem?.totalBytes ?? null;
  const used = mem?.usedBytes ?? null;
  const cached = mem?.cachedBytes ?? null;
  const available = mem?.availableBytes ?? null;
  const usedPct = bytesShare(used, total);
  const cachedPct = bytesShare(cached, total);
  const availablePct = bytesShare(available, total);
  const usedWidth = usedPct !== null ? Math.min(100, Math.max(0, usedPct)) : 0;
  const availableWidth =
    availablePct !== null ? Math.min(Math.max(0, 100 - usedWidth), Math.max(0, availablePct)) : 0;

  const speedMts =
    mem?.configuredSpeedMts ?? system?.configuredSpeedMts ?? mem?.ratedSpeedMts ?? system?.ratedSpeedMts ?? null;
  const modules = mem?.modules ?? [];

  const sparkSeries = useMemo(
    () => windowSamples.map((s) => bytesShare(s.memUsed, total) ?? s.memPressure),
    [windowSamples, total],
  );

  const option = useMemo(() => buildMemoryOption(windowSamples), [windowSamples]);

  const topByMem = useMemo(
    () => [...processes].sort((a, b) => (b.memoryBytes ?? -1) - (a.memoryBytes ?? -1)).slice(0, 8),
    [processes],
  );
  const maxProcBytes = useMemo(() => {
    const peak = topByMem.reduce((max, proc) => Math.max(max, proc.memoryBytes ?? 0), 0);
    return peak > 0 ? peak : null;
  }, [topByMem]);

  return (
    <div className="page-shell">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Memory</h2>
          <p className="text-xs text-ink-muted">RAM and swap utilization</p>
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
          label="Used"
          value={bytes(used)}
          hint={percent(usedPct, 1)}
          spark={<Sparkline data={sparkSeries} color="var(--series-1)" height={24} fill />}
          accent={tone(usedPct)}
        />
        <MetricTile label="Available" value={bytes(available)} hint={percent(availablePct, 1)} />
        <MetricTile label="Cached" value={bytes(cached)} hint={percent(cachedPct, 1)} />
        <MetricTile
          label="Swap"
          value={bytes(mem?.swapUsedBytes ?? null)}
          hint={`of ${bytes(mem?.swapTotalBytes ?? null)}`}
        />
      </div>

      <Panel title="Memory distribution" subtitle="Current">
        {total === null ? (
          <EmptyState title="Memory data unavailable" detail="The agent did not report memory totals." />
        ) : (
          <div className="space-y-2.5">
            <div className="flex h-3 overflow-hidden rounded-full bg-inset">
              <div
                className="tabular-bar h-full bg-series-1"
                style={{ width: `${usedWidth}%` }}
                title="In use (Physical)"
              />
              <div
                className="tabular-bar h-full bg-series-2"
                style={{ width: `${availableWidth}%`, opacity: 0.45 }}
                title="Available (Standby cache + free)"
              />
            </div>
            <div className="flex flex-wrap gap-4 text-[11px] text-ink-muted">
              <LegendDot color="var(--series-1)" label="In use" value={bytes(used)} />
              <LegendDot color="var(--series-2)" label="Available" value={bytes(available)} />
              <LegendDot color="var(--series-3)" label="Cached (Standby + System)" value={bytes(cached)} />
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1.5 text-xs md:grid-cols-5">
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
              <div className="border-t border-line pt-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-medium text-ink-muted">Installed DIMMs</span>
                  <span className="text-[10px] text-ink-faint tnum">
                    {modules.length} {modules.length === 1 ? 'module' : 'modules'}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {modules.map((mod, idx) => {
                    const specs = [
                      mod.formFactor,
                      mod.configuredSpeedMts !== null ? `${mod.configuredSpeedMts} MT/s` : null,
                    ].filter((v): v is string => Boolean(v));
                    return (
                      <div
                        key={`${mod.slot ?? 'dimm'}-${idx}`}
                        className="inset-well flex items-center justify-between gap-2.5 px-2.5 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-ink tnum">
                            {mod.slot ?? `DIMM ${idx + 1}`}
                          </p>
                          <p className="truncate text-[10px] text-ink-muted">
                            {mod.manufacturer ?? 'Unknown vendor'}
                          </p>
                        </div>
                        <div className="shrink-0 text-right tnum">
                          <p className="text-xs font-semibold text-ink">{bytes(mod.capacityBytes)}</p>
                          {specs.length > 0 && (
                            <p className="text-[10px] text-ink-faint">{specs.join(' · ')}</p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </Panel>

      <Panel title="Memory usage over time" subtitle="Bytes">
        <EChart
          option={option}
          height={240}
          empty={windowSamples.length < 2}
          emptyTitle="Collecting data"
          emptyDetail="At least two samples are needed to draw the chart."
          ariaLabel="Memory usage over time"
          tooltipFormatter={formatBytesTooltip}
        />
      </Panel>

      <Panel
        title="Top consumers"
        subtitle="By memory"
        actions={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigate('/processes')}
            iconRight={<ArrowRight size={12} aria-hidden="true" />}
            className="text-ink-muted hover:text-ink"
          >
            View all
          </Button>
        }
        bodyClassName={topByMem.length > 0 ? 'p-0' : undefined}
      >
        {topByMem.length === 0 ? (
          <EmptyState title="No process data" detail="Process memory unavailable." />
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-line text-left text-[10px] font-medium text-ink-faint">
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="px-3 py-2 text-right font-medium">Memory</th>
                <th className="px-4 py-2 text-right font-medium">Share</th>
              </tr>
            </thead>
            <tbody>
              {topByMem.map((proc) => {
                const share = bytesShare(proc.memoryBytes, total);
                const rssBarPct =
                  proc.memoryBytes !== null && maxProcBytes !== null
                    ? Math.min(100, Math.max(0, (proc.memoryBytes / maxProcBytes) * 100))
                    : 0;
                const targetUrl = '/processes?q=' + encodeURIComponent(proc.name);

                return (
                  <tr
                    key={proc.pid}
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest('button')) return;
                      navigate(targetUrl);
                    }}
                    className="group cursor-pointer border-t border-line transition-colors duration-100 first:border-t-0 hover:bg-inset"
                  >
                    <td className="max-w-[260px] px-4 py-2 text-ink">
                      <button
                        type="button"
                        onClick={() => navigate(targetUrl)}
                        aria-label={`View ${proc.name} in Processes`}
                        className="flex w-full min-w-0 items-center justify-between gap-2 text-left focus-visible:outline-none focus-visible:underline"
                      >
                        <div className="min-w-0">
                          <span className="block truncate font-medium text-ink group-hover:text-accent">
                            {proc.name}
                          </span>
                          <span className="block text-[10px] text-ink-faint tnum">PID {proc.pid}</span>
                        </div>
                        <ChevronRight
                          size={12}
                          aria-hidden="true"
                          className="shrink-0 text-ink-faint opacity-0 transition-[opacity,transform] duration-150 group-hover:translate-x-0.5 group-hover:opacity-100"
                        />
                      </button>
                    </td>
                    <td className="px-3 py-2 text-right tnum font-medium text-ink">
                      {bytes(proc.memoryBytes)}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <div
                          className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-inset sm:block"
                          aria-hidden="true"
                        >
                          <div
                            className="tabular-bar h-full rounded-full bg-series-1"
                            style={{ width: `${rssBarPct}%`, opacity: 0.85 }}
                          />
                        </div>
                        <span className="w-11 tnum text-ink-muted">{percent(share, 1)}</span>
                      </div>
                    </td>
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

function buildMemoryOption(samples: HistorySample[]) {
  return {
    grid: { left: 8, right: 12, top: 12, bottom: 20 },
    xAxis: {
      type: 'category',
      data: samples.map((s) => clockTime(s.t)),
      axisLabel: { color: 'var(--ink-faint)', fontSize: 10 },
      axisLine: { lineStyle: { color: 'var(--line)' } },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      min: 0,
      splitLine: { lineStyle: { color: 'var(--line)', type: 'dashed' } },
      axisLabel: { color: 'var(--ink-faint)', fontSize: 10, formatter: (v: number) => bytes(v) },
    },
    tooltip: { trigger: 'axis' },
    series: [
      {
        name: 'Used',
        type: 'line',
        data: samples.map((s) => s.memUsed),
        showSymbol: false,
        lineStyle: { width: 1.5, color: 'var(--series-1)' },
        areaStyle: { color: areaGradient('var(--series-1)') },
        connectNulls: false,
      },
    ],
  };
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
  if (value === null || !Number.isFinite(value)) return null;
  if (value >= 92) return 'bad';
  if (value >= 80) return 'warn';
  return 'ok';
}
