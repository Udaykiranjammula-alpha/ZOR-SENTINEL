import { useMemo } from 'react';
import { useTelemetry } from '../../lib/store/telemetry';
import { usePreferences, RANGES } from '../../lib/store/preferences';
import { Sparkline } from '../charts/Sparkline';
import { EChart } from '../charts/EChart';
import { Panel } from '../ui/Panel';
import { EmptyState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { MetricTile } from '../ui/MetricTile';
import { percent, celsius, number } from '../../lib/format';
import { useNow } from '../../lib/hooks/useEnvironment';

export function ThermalsPage() {
  const snapshot = useTelemetry((state) => state.snapshot);
  const samples = useTelemetry((state) => state.samples);
  const range = usePreferences((state) => state.range);
  const setRange = usePreferences((state) => state.setRange);
  const now = useNow(1000);
  const rangeSpec = RANGES.find((r) => r.key === range)!;
  const windowSamples = useMemo(() => samples.filter((s) => s.t >= now - rangeSpec.seconds * 1000), [samples, rangeSpec.seconds, now]);

  const sensors = useMemo(() => snapshot?.thermal.sensors ?? [], [snapshot]);
  const auxSensors = useMemo(() => snapshot?.thermal.auxSensors ?? [], [snapshot]);
  const fans = snapshot?.thermal.fans ?? [];
  const lhmError = snapshot?.thermal.lhmError ?? null;
  const activeTemps = sensors.map((s) => s.temperatureC).filter((t): t is number => t !== null);
  const hottestTemp = activeTemps.length > 0 ? Math.max(...activeTemps) : null;
  const activeSensors = useMemo(
    () =>
      sensors
        .filter((s) => s.temperatureC !== null)
        .sort((a, b) => (b.temperatureC ?? -999) - (a.temperatureC ?? -999)),
    [sensors],
  );
  const unavailableCount = sensors.length - activeSensors.length;

  const tempOption = useMemo(() => {
    const cpuSeries = windowSamples.map((s) => s.cpuTemp);
    const gpuSeries = windowSamples.map((s) => s.gpuTemp);
    const hasCpuData = cpuSeries.some((v) => v !== null);
    const series = [
      ...(hasCpuData
        ? [{ name: 'CPU', type: 'line', data: cpuSeries, showSymbol: false, lineStyle: { width: 1.5, color: 'var(--series-1)' }, connectNulls: false }]
        : []),
      { name: 'GPU', type: 'line', data: gpuSeries, showSymbol: false, lineStyle: { width: 1.5, color: 'var(--series-2)' }, connectNulls: false },
    ];
    return {
      animation: false,
      grid: { left: 36, right: 12, top: 26, bottom: 24 },
      xAxis: { type: 'category', data: windowSamples.map((s) => new Date(s.t).toLocaleTimeString('en-US', { hour12: false, minute: '2-digit', second: '2-digit' })), axisLabel: { color: 'var(--ink-faint)', fontSize: 10 }, axisLine: { lineStyle: { color: 'var(--line)' } }, axisTick: { show: false } },
      yAxis: { type: 'value', splitLine: { lineStyle: { color: 'var(--line)', type: 'dashed' } }, axisLabel: { color: 'var(--ink-faint)', fontSize: 10, formatter: '{value}°' } },
      tooltip: { trigger: 'axis', backgroundColor: 'var(--surface)', borderColor: 'var(--line)', textStyle: { color: 'var(--ink)', fontSize: 11 } },
      legend: { data: series.map((s) => s.name), textStyle: { color: 'var(--ink-muted)', fontSize: 10 }, top: 0, right: 0 },
      series,
    };
  }, [windowSamples]);

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Thermals</h2>
          <p className="text-xs text-ink-muted">
            {snapshot?.thermal.throttling === true ? 'Thermal throttling active' : snapshot?.thermal.throttling === false ? 'No throttling' : 'Throttling status unavailable'}
          </p>
        </div>
        <SegmentedControl value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r.key, label: r.label }))} />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="CPU package" value={celsius(sensors.find((s) => s.kind === 'cpu')?.temperatureC ?? null)} hint={sensors.find((s) => s.kind === 'cpu')?.temperatureC == null ? 'sensor unavailable' : undefined} spark={<Sparkline data={windowSamples.map((s) => s.cpuTemp)} color="var(--series-1)" height={24} fill />} accent={thermalTone(sensors.find((s) => s.kind === 'cpu')?.temperatureC ?? null)} />
        <MetricTile label="GPU" value={celsius(sensors.find((s) => s.kind === 'gpu')?.temperatureC ?? null)} spark={<Sparkline data={windowSamples.map((s) => s.gpuTemp)} color="var(--series-2)" height={24} fill />} accent={thermalTone(sensors.find((s) => s.kind === 'gpu')?.temperatureC ?? null)} />
        <MetricTile label="Hottest sensor" value={celsius(hottestTemp)} />
        <MetricTile label="Fan speed" value={fans.length ? `${number(fans[0]!.rpm)} RPM` : '—'} hint={fans.length ? `${percent(fans[0]!.percent, 0)} of max` : 'no fans reported'} />
      </div>

      {lhmError && (
        <div className="rounded-control border border-line bg-surface px-3 py-2 text-[11px] text-ink-muted">
          {lhmError}
        </div>
      )}

      <Panel title="Temperature over time" subtitle="Degrees Celsius">
        {windowSamples.length < 2 ? (
          <EmptyState title="Collecting data" detail="At least two samples are needed." />
        ) : (
          <EChart option={tempOption} height={240} />
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel
          title="Temperature sensors"
          subtitle={`${activeSensors.length} active${unavailableCount > 0 ? ` · ${unavailableCount} unavailable` : ''}`}
        >
          {activeSensors.length === 0 ? (
            <EmptyState title="No active sensors" detail="No readable temperature sensors reported." />
          ) : (
            <div className="space-y-1.5">
              {activeSensors.map((sensor) => (
                <div key={sensor.id} className="flex items-center justify-between gap-3 rounded-control border border-line bg-inset px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-ink">{sensor.label}</p>
                    <p className="text-[10px] text-ink-muted">{sensor.kind}</p>
                  </div>
                  <div className="text-right">
                    <p className={`tnum text-sm font-semibold ${thermalColor(sensor.temperatureC)}`}>{celsius(sensor.temperatureC)}</p>
                    <p className="text-[10px] text-ink-faint tnum">{sensor.criticalC !== null ? `limit ${sensor.criticalC.toFixed(0)}°C` : ''}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        {fans.length > 0 ? (
          <Panel title="Fans" subtitle={`${fans.length} reported`}>
            <div className="space-y-2.5">
              {fans.map((fan) => (
                <div key={fan.id}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-ink">{fan.label}</span>
                    <span className="text-xs tnum text-ink-muted">{number(fan.rpm)} RPM</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-inset">
                    <div className="h-full rounded-full bg-series-1" style={{ width: `${fan.percent ?? (fan.maxRpm ? ((fan.rpm ?? 0) / (fan.maxRpm ?? 1)) * 100 : 0)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        ) : (
          <Panel title="Power & voltage sensors" subtitle={`${auxSensors.length} active reading(s)`}>
            {auxSensors.length === 0 ? (
              <EmptyState title="No fans or aux sensors" detail="The hardware controller does not expose fan RPM, power, or voltage telemetry without admin." />
            ) : (
              <AuxSensorGrid auxSensors={auxSensors} columnsClass="grid-cols-1" />
            )}
          </Panel>
        )}
      </div>

      {fans.length > 0 && auxSensors.length > 0 && (
        <Panel title="Power & voltage sensors" subtitle={`${auxSensors.length} active reading(s)`}>
          <AuxSensorGrid auxSensors={auxSensors} columnsClass="grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" />
        </Panel>
      )}
    </div>
  );
}

function AuxSensorGrid({
  auxSensors,
  columnsClass,
}: {
  auxSensors: NonNullable<NonNullable<ReturnType<typeof useTelemetry.getState>['snapshot']>['thermal']['auxSensors']>;
  columnsClass: string;
}) {
  return (
    <div className={`grid gap-1.5 ${columnsClass}`}>
      {auxSensors.map((s) => (
        <div key={s.id} className="flex items-center justify-between gap-3 rounded-control border border-line bg-inset px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-ink">{s.label}</p>
            <p className="truncate text-[10px] text-ink-muted">{s.hardware ?? s.category}</p>
          </div>
          <span className="shrink-0 tnum text-sm font-semibold text-ink">
            {s.category === 'voltage' ? `${s.value.toFixed(3)} ${s.unit}` : `${s.value.toFixed(1)} ${s.unit}`}
          </span>
        </div>
      ))}
    </div>
  );
}

function thermalTone(value: number | null): 'ok' | 'warn' | 'bad' | null {
  if (value === null) return null;
  if (value >= 90) return 'bad';
  if (value >= 75) return 'warn';
  return 'ok';
}

function thermalColor(value: number | null): string {
  if (value === null) return 'text-ink-faint';
  if (value >= 90) return 'text-bad';
  if (value >= 75) return 'text-warn';
  return 'text-ink';
}
