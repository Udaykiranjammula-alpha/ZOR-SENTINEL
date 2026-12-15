import { useMemo } from 'react';
import { useTelemetry, type HistorySample } from '../../lib/store/telemetry';
import { usePreferences, RANGES } from '../../lib/store/preferences';
import { Sparkline } from '../charts/Sparkline';
import { EChart, areaGradient } from '../charts/EChart';
import { MetricTile } from '../ui/MetricTile';
import { Panel } from '../ui/Panel';
import { EmptyState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { percent, celsius, megahertz, number, clockTime, formatChartPercent } from '../../lib/format';
import { useNow } from '../../lib/hooks/useEnvironment';

type LoadTone = 'ok' | 'warn' | 'bad';

const BAR_TONE_CLASS: Record<LoadTone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  bad: 'bg-bad',
};

const formatPercentTooltip = (value: number | null) => formatChartPercent(value, 1);

export function ProcessorPage() {
  const snapshot = useTelemetry((state) => state.snapshot);
  const samples = useTelemetry((state) => state.samples);
  const range = usePreferences((state) => state.range);
  const setRange = usePreferences((state) => state.setRange);
  const now = useNow(1000);
  const processTotal = useTelemetry((state) => state.processTotal);

  const rangeSpec = RANGES.find((r) => r.key === range)!;
  const windowSamples = useMemo(() => {
    const cutoff = now - rangeSpec.seconds * 1000;
    return samples.filter((s) => s.t >= cutoff);
  }, [samples, rangeSpec.seconds, now]);

  const cpuSeries = useMemo(() => windowSamples.map((s) => s.cpu), [windowSamples]);
  const cpuOption = useMemo(() => buildCpuOption(windowSamples), [windowSamples]);

  const perCore = snapshot?.cpu.perCore;
  const coreCount = perCore?.length ?? 0;
  const coreHistory = useMemo(
    () => Array.from({ length: coreCount }, (_, index) => windowSamples.map((s) => s.cores[index] ?? null)),
    [windowSamples, coreCount],
  );

  const cpuSensor =
    snapshot?.thermal.sensors.find((s) => s.kind === 'cpu' && s.temperatureC !== null) ??
    snapshot?.thermal.sensors.find((s) => s.kind === 'cpu') ??
    null;
  const cpuTemp = cpuSensor?.temperatureC ?? null;
  const cpuTempHint =
    cpuTemp === null
      ? snapshot?.thermal.lhmElevated === false && (snapshot.thermal.lhmAvailable || Boolean(snapshot.thermal.lhmError))
        ? 'requires admin'
        : 'sensor unavailable'
      : snapshot?.thermal.throttling
        ? 'Throttling'
        : 'Normal';

  return (
    <div className="page-shell">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Processor</h2>
          <p className="text-xs text-ink-muted">{snapshot?.host.cpuModel ?? 'Processor model unavailable'}</p>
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
          label="Usage"
          value={percent(snapshot?.cpu.usagePercent ?? null, 0)}
          hint={`${coreCount} cores`}
          spark={<Sparkline data={cpuSeries} color="var(--series-1)" height={24} fill />}
          accent={loadTone(snapshot?.cpu.usagePercent ?? null)}
        />
        <MetricTile label="Speed" value={megahertz(snapshot?.cpu.speedMhz ?? null)} hint="current clock" />
        <MetricTile
          label="Processes"
          value={number(processTotal ?? snapshot?.cpu.processCount ?? null)}
          hint="agent total"
          to="/processes"
        />
        <MetricTile
          label="Temperature"
          value={celsius(cpuTemp)}
          hint={cpuTempHint}
          accent={loadTone(cpuTemp)}
          to="/thermals"
        />
      </div>

      <Panel title="Utilization over time" subtitle="Percent">
        <EChart
          option={cpuOption}
          height={240}
          empty={windowSamples.length < 2}
          emptyTitle="Collecting data"
          emptyDetail="At least two samples are needed to draw the chart."
          ariaLabel="Processor utilization over time"
          tooltipFormatter={formatPercentTooltip}
        />
      </Panel>

      <Panel title="Per-core utilization" subtitle={`${coreCount} logical cores`}>
        {perCore && perCore.length > 0 ? (
          <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))' }}>
            {perCore.map((core, index) => {
              const coreTone = loadTone(core.usagePercent);
              const barColorClass = coreTone ? BAR_TONE_CLASS[coreTone] : 'bg-series-1';
              const barWidth = Math.min(100, Math.max(0, core.usagePercent ?? 0));
              return (
                <div key={core.index} className="inset-well px-2 py-1.5">
                  <div className="flex items-center justify-between text-[10px] text-ink-muted">
                    <span>Core {core.index}</span>
                    <span className="tnum font-medium text-ink">{percent(core.usagePercent, 0)}</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-canvas">
                    <div
                      className={`tabular-bar h-full rounded-full ${barColorClass}`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                  <div className="mt-1 h-6">
                    <Sparkline data={coreHistory[index] ?? []} color="var(--series-1)" height={24} />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState title="No per-core data" detail="The agent did not report per-core utilization." />
        )}
      </Panel>

      <Panel title="Breakdown" subtitle="Last sample">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Stat label="User" value={percent(snapshot?.cpu.userPercent ?? null, 1)} />
          <Stat label="System" value={percent(snapshot?.cpu.systemPercent ?? null, 1)} />
          <Stat label="Idle" value={percent(snapshot?.cpu.idlePercent ?? null, 1)} />
          <Stat label="Speed" value={megahertz(snapshot?.cpu.speedMhz ?? null)} />
        </div>
      </Panel>
    </div>
  );
}

function buildCpuOption(samples: HistorySample[]) {
  const times = samples.map((s) => clockTime(s.t));
  return {
    grid: { left: 8, right: 12, top: 12, bottom: 20 },
    xAxis: {
      type: 'category',
      data: times,
      axisLabel: { color: 'var(--ink-faint)', fontSize: 10 },
      axisLine: { lineStyle: { color: 'var(--line)' } },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 100,
      splitLine: { lineStyle: { color: 'var(--line)', type: 'dashed' } },
      axisLabel: { color: 'var(--ink-faint)', fontSize: 10, formatter: '{value}%' },
    },
    tooltip: { trigger: 'axis' },
    series: [
      {
        name: 'CPU',
        type: 'line',
        data: samples.map((s) => s.cpu),
        showSymbol: false,
        lineStyle: { width: 1.5, color: 'var(--series-1)' },
        areaStyle: { color: areaGradient('var(--series-1)') },
        connectNulls: false,
      },
    ],
  };
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-medium text-ink-muted">{label}</p>
      <p className="mt-0.5 text-sm font-semibold tnum text-ink">{value}</p>
    </div>
  );
}

function loadTone(value: number | null): LoadTone | null {
  if (value === null || !Number.isFinite(value)) return null;
  if (value >= 90) return 'bad';
  if (value >= 75) return 'warn';
  return 'ok';
}
