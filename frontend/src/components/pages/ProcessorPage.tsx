import { useMemo } from 'react';
import { useTelemetry } from '../../lib/store/telemetry';
import { usePreferences, RANGES } from '../../lib/store/preferences';
import { Sparkline } from '../charts/Sparkline';
import { EChart } from '../charts/EChart';
import { MetricTile } from '../ui/MetricTile';
import { Panel } from '../ui/Panel';
import { EmptyState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { percent, celsius, megahertz, number, clockTime } from '../../lib/format';
import { useNow } from '../../lib/hooks/useEnvironment';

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

  const cpuOption = useMemo(() => buildCpuOption(windowSamples), [windowSamples]);

  const coreHistory = useMemo(() => {
    const count = snapshot?.cpu.perCore.length ?? 0;
    return Array.from({ length: count }, (_, index) => windowSamples.map((s) => s.cores[index] ?? null));
  }, [windowSamples, snapshot]);

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Processor</h2>
          <p className="text-xs text-ink-muted">{snapshot?.host.cpuModel ?? 'Processor model unavailable'}</p>
        </div>
        <SegmentedControl
          value={range}
          onChange={setRange}
          options={RANGES.map((r) => ({ value: r.key, label: r.label }))}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="Usage" value={percent(snapshot?.cpu.usagePercent ?? null, 0)} hint={`${snapshot?.cpu.perCore.length ?? 0} cores`} spark={<Sparkline data={windowSamples.map((s) => s.cpu)} color="var(--series-1)" height={24} fill />} accent={tone(snapshot?.cpu.usagePercent ?? null)} />
        <MetricTile label="Speed" value={megahertz(snapshot?.cpu.speedMhz ?? null)} hint="current clock" />
        <MetricTile label="Processes" value={number(processTotal)} hint="agent total" />
        <MetricTile
          label="Temperature"
          value={celsius(snapshot?.thermal.sensors.find((s) => s.kind === 'cpu')?.temperatureC ?? null)}
          hint={
            snapshot?.thermal.sensors.find((s) => s.kind === 'cpu')?.temperatureC == null
              ? snapshot?.thermal.lhmAvailable && snapshot?.thermal.lhmElevated === false
                ? 'requires admin'
                : 'sensor unavailable'
              : snapshot.thermal.throttling
                ? 'Throttling'
                : 'Normal'
          }
          accent={thermalTone(snapshot?.thermal.sensors.find((s) => s.kind === 'cpu')?.temperatureC ?? null)}
        />
      </div>

      <Panel title="Utilization over time" subtitle="Percent">
        {windowSamples.length < 2 ? (
          <EmptyState title="Collecting data" detail="At least two samples are needed to draw the chart." />
        ) : (
          <EChart option={cpuOption} height={240} />
        )}
      </Panel>

      <Panel title="Per-core utilization" subtitle={`${snapshot?.cpu.perCore.length ?? 0} logical cores`}>
        {snapshot && snapshot.cpu.perCore.length > 0 ? (
          <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))' }}>
            {snapshot.cpu.perCore.map((core, index) => (
              <div key={core.index} className="rounded-control border border-line bg-inset px-2 py-1.5">
                <div className="flex items-center justify-between text-[10px] text-ink-muted">
                  <span>Core {core.index}</span>
                  <span className="tnum text-ink">{percent(core.usagePercent, 0)}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-canvas">
                  <div className="h-full rounded-full bg-series-1 transition-[width] duration-300" style={{ width: `${core.usagePercent ?? 0}%` }} />
                </div>
                <div className="mt-1 h-6">
                  <Sparkline data={coreHistory[index] ?? []} color="var(--series-1)" height={24} />
                </div>
              </div>
            ))}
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

function buildCpuOption(samples: { t: number; cpu: number | null; cores: Array<number | null> }[]) {
  const times = samples.map((s) => clockTime(s.t));
  return {
    grid: { left: 36, right: 12, top: 12, bottom: 24 },
    xAxis: { type: 'category', data: times, axisLabel: { color: 'var(--ink-faint)', fontSize: 10 }, axisLine: { lineStyle: { color: 'var(--line)' } }, axisTick: { show: false } },
    yAxis: { type: 'value', min: 0, max: 100, splitLine: { lineStyle: { color: 'var(--line)', type: 'dashed' } }, axisLabel: { color: 'var(--ink-faint)', fontSize: 10, formatter: '{value}%' } },
    tooltip: { trigger: 'axis', backgroundColor: 'var(--surface)', borderColor: 'var(--line)', textStyle: { color: 'var(--ink)', fontSize: 11 } },
    series: [
      {
        name: 'CPU',
        type: 'line',
        data: samples.map((s) => s.cpu),
        showSymbol: false,
        lineStyle: { width: 1.5, color: 'var(--series-1)' },
        areaStyle: { color: 'var(--series-1)', opacity: 0.08 },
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

function tone(value: number | null): 'ok' | 'warn' | 'bad' | null {
  if (value === null) return null;
  if (value >= 90) return 'bad';
  if (value >= 75) return 'warn';
  return 'ok';
}

function thermalTone(value: number | null): 'ok' | 'warn' | 'bad' | null {
  if (value === null) return null;
  if (value >= 90) return 'bad';
  if (value >= 75) return 'warn';
  return 'ok';
}
