import { useMemo } from 'react';
import { Info } from 'lucide-react';
import { useTelemetry, type HistorySample } from '../../lib/store/telemetry';
import { usePreferences, RANGES } from '../../lib/store/preferences';
import type { PowerVoltageSensor } from '../../lib/api/types';
import { Sparkline } from '../charts/Sparkline';
import { EChart } from '../charts/EChart';
import { Panel } from '../ui/Panel';
import { EmptyState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { MetricTile } from '../ui/MetricTile';
import { percent, celsius, number, clockTime, formatChartCelsius } from '../../lib/format';
import { useNow } from '../../lib/hooks/useEnvironment';

type ThermalTone = 'ok' | 'warn' | 'bad';

const BAR_TONE_CLASS: Record<ThermalTone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  bad: 'bg-bad',
};

const formatCelsiusTooltip = (value: number | null) => formatChartCelsius(value, 1);

export function ThermalsPage() {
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

  const sensors = useMemo(() => snapshot?.thermal.sensors ?? [], [snapshot]);
  const auxSensors = useMemo(() => snapshot?.thermal.auxSensors ?? [], [snapshot]);
  const fans = snapshot?.thermal.fans ?? [];
  const lhmError = snapshot?.thermal.lhmError ?? null;
  const lhmNotice =
    lhmError ??
    (snapshot?.thermal.lhmElevated === false
      ? 'Elevated administrator privileges are required for Ring0 CPU, fan, power, and voltage sensors; ACPI thermal readings remain available.'
      : null);

  const activeSensors = useMemo(
    () =>
      sensors
        .filter((s) => s.temperatureC !== null)
        .sort((a, b) => (b.temperatureC ?? -999) - (a.temperatureC ?? -999)),
    [sensors],
  );
  const unavailableCount = sensors.length - activeSensors.length;

  const cpuSensor =
    sensors.find((s) => s.kind === 'cpu' && s.temperatureC !== null) ??
    sensors.find((s) => s.kind === 'cpu') ??
    null;
  const gpuSensor =
    sensors.find((s) => s.kind === 'gpu' && s.temperatureC !== null) ??
    sensors.find((s) => s.kind === 'gpu') ??
    null;
  const hottestSensor = activeSensors[0] ?? null;

  const cpuTemp = cpuSensor?.temperatureC ?? null;
  const gpuTemp = gpuSensor?.temperatureC ?? null;
  const hottestTemp = hottestSensor?.temperatureC ?? null;

  const cpuHistory = useMemo(() => windowSamples.map((s) => s.cpuTemp), [windowSamples]);
  const gpuHistory = useMemo(() => windowSamples.map((s) => s.gpuTemp), [windowSamples]);
  const hasChartData = useMemo(
    () => cpuHistory.some((v) => v !== null) || gpuHistory.some((v) => v !== null),
    [cpuHistory, gpuHistory],
  );
  const tempOption = useMemo(() => buildThermalOption(windowSamples), [windowSamples]);

  const primaryFan = fans[0] ?? null;

  return (
    <div className="page-shell">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Thermals</h2>
          <p className="text-xs text-ink-muted">
            {snapshot?.thermal.throttling === true
              ? 'Thermal throttling active'
              : snapshot?.thermal.throttling === false
                ? 'No throttling'
                : 'Throttling status unavailable'}
          </p>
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
          label="CPU package"
          value={celsius(cpuTemp)}
          hint={cpuTemp === null ? 'sensor unavailable' : undefined}
          spark={<Sparkline data={cpuHistory} color="var(--series-1)" height={24} fill />}
          accent={thermalTone(cpuTemp, cpuSensor?.criticalC)}
        />
        <MetricTile
          label="GPU"
          value={celsius(gpuTemp)}
          hint={gpuTemp === null ? 'sensor unavailable' : undefined}
          spark={<Sparkline data={gpuHistory} color="var(--series-2)" height={24} fill />}
          accent={thermalTone(gpuTemp, gpuSensor?.criticalC)}
        />
        <MetricTile
          label="Hottest sensor"
          value={celsius(hottestTemp)}
          hint={hottestSensor?.label}
          accent={thermalTone(hottestTemp, hottestSensor?.criticalC)}
        />
        <MetricTile
          label="Fan speed"
          value={primaryFan?.rpm != null ? `${number(primaryFan.rpm)} RPM` : '—'}
          hint={
            primaryFan
              ? primaryFan.percent != null
                ? `${percent(primaryFan.percent, 0)} of max`
                : primaryFan.label
              : 'no fans reported'
          }
        />
      </div>

      {lhmNotice && (
        <div
          role="status"
          className="surface-card flex items-start gap-2.5 px-3.5 py-2.5 text-xs text-ink-muted"
        >
          <Info size={14} className="mt-0.5 shrink-0 text-ink-faint" aria-hidden="true" />
          <span>{lhmNotice}</span>
        </div>
      )}

      <Panel title="Temperature over time" subtitle="Degrees Celsius">
        <EChart
          option={tempOption}
          height={240}
          empty={windowSamples.length < 2 || !hasChartData}
          emptyTitle={windowSamples.length < 2 ? 'Collecting data' : 'No temperature history'}
          emptyDetail={
            windowSamples.length < 2
              ? 'At least two samples are needed to draw the chart.'
              : 'CPU and GPU temperature sensors did not report readings in this window.'
          }
          ariaLabel="Temperature over time"
          tooltipFormatter={formatCelsiusTooltip}
        />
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
              {activeSensors.map((sensor) => {
                const temp = sensor.temperatureC;
                const tone = thermalTone(temp, sensor.criticalC);
                const ceiling = sensor.criticalC !== null && sensor.criticalC > 0 ? sensor.criticalC : 100;
                const gaugePct = temp !== null ? Math.min(100, Math.max(0, (temp / ceiling) * 100)) : null;

                return (
                  <div key={sensor.id} className="inset-well px-3 py-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-ink">{sensor.label}</p>
                        <p className="text-[10px] text-ink-muted">{sensor.kind}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className={`tnum text-sm font-semibold ${thermalColor(tone)}`}>{celsius(temp)}</p>
                        {sensor.criticalC !== null && (
                          <p className="text-[10px] text-ink-faint tnum">
                            limit {sensor.criticalC.toFixed(0)}°C
                          </p>
                        )}
                      </div>
                    </div>
                    {gaugePct !== null && (
                      <div
                        className="mt-1.5 h-1 overflow-hidden rounded-full bg-canvas"
                        title={`${temp!.toFixed(1)}°C / ${ceiling.toFixed(0)}°C`}
                      >
                        <div
                          className={`tabular-bar h-full rounded-full ${tone ? BAR_TONE_CLASS[tone] : 'bg-series-1'}`}
                          style={{ width: `${gaugePct}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        {fans.length > 0 ? (
          <Panel title="Fans" subtitle={`${fans.length} reported`}>
            <div className="space-y-2">
              {fans.map((fan) => {
                const fanPct =
                  fan.percent !== null
                    ? Math.min(100, Math.max(0, fan.percent))
                    : fan.rpm !== null && fan.maxRpm !== null && fan.maxRpm > 0
                      ? Math.min(100, Math.max(0, (fan.rpm / fan.maxRpm) * 100))
                      : 0;
                return (
                  <div key={fan.id} className="inset-well px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-ink">{fan.label}</span>
                      <span className="shrink-0 text-xs tnum text-ink-muted">
                        {fan.rpm !== null ? `${number(fan.rpm)} RPM` : '—'}
                        {fan.percent !== null ? ` · ${percent(fan.percent, 0)}` : ''}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-canvas">
                      <div
                        className="tabular-bar h-full rounded-full bg-series-1"
                        style={{ width: `${fanPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </Panel>
        ) : (
          <Panel title="Power & voltage sensors" subtitle={`${auxSensors.length} active reading(s)`}>
            {auxSensors.length === 0 ? (
              <EmptyState
                title="No fans or aux sensors"
                detail="The hardware controller does not expose fan RPM, power, or voltage telemetry without admin."
              />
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

function buildThermalOption(samples: HistorySample[]) {
  const cpuSeries = samples.map((s) => s.cpuTemp);
  const gpuSeries = samples.map((s) => s.gpuTemp);
  const hasCpuData = cpuSeries.some((v) => v !== null);
  const hasGpuData = gpuSeries.some((v) => v !== null);
  const series = [
    ...(hasCpuData
      ? [
          {
            name: 'CPU',
            type: 'line',
            data: cpuSeries,
            showSymbol: false,
            lineStyle: { width: 1.5, color: 'var(--series-1)' },
            connectNulls: false,
          },
        ]
      : []),
    ...(hasGpuData
      ? [
          {
            name: 'GPU',
            type: 'line',
            data: gpuSeries,
            showSymbol: false,
            lineStyle: { width: 1.5, color: 'var(--series-2)' },
            connectNulls: false,
          },
        ]
      : []),
  ];

  return {
    grid: { left: 8, right: 12, top: 26, bottom: 20 },
    xAxis: {
      type: 'category',
      data: samples.map((s) => clockTime(s.t)),
      axisLabel: { color: 'var(--ink-faint)', fontSize: 10 },
      axisLine: { lineStyle: { color: 'var(--line)' } },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: 'var(--line)', type: 'dashed' } },
      axisLabel: { color: 'var(--ink-faint)', fontSize: 10, formatter: '{value}°' },
    },
    tooltip: { trigger: 'axis' },
    legend: {
      data: series.map((s) => s.name),
      textStyle: { color: 'var(--ink-muted)', fontSize: 10 },
      top: 0,
      right: 0,
    },
    series,
  };
}

function AuxSensorGrid({
  auxSensors,
  columnsClass,
}: {
  auxSensors: PowerVoltageSensor[];
  columnsClass: string;
}) {
  return (
    <div className={`grid gap-1.5 ${columnsClass}`}>
      {auxSensors.map((s) => (
        <div key={s.id} className="inset-well flex items-center justify-between gap-3 px-3 py-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-ink">{s.label}</p>
            <p className="truncate text-[10px] text-ink-muted">{s.hardware ?? s.category}</p>
          </div>
          <span className="shrink-0 tnum text-sm font-semibold text-ink">
            {Number.isFinite(s.value)
              ? s.category === 'voltage'
                ? `${s.value.toFixed(3)} ${s.unit}`
                : `${s.value.toFixed(1)} ${s.unit}`
              : '—'}
          </span>
        </div>
      ))}
    </div>
  );
}

function thermalTone(value: number | null, criticalC?: number | null): ThermalTone | null {
  if (value === null || !Number.isFinite(value)) return null;
  const hasLimit = criticalC !== null && criticalC !== undefined && Number.isFinite(criticalC) && criticalC > 0;
  const badAt = hasLimit ? Math.min(90, criticalC * 0.92) : 90;
  const warnAt = hasLimit ? Math.min(75, criticalC * 0.8) : 75;
  if (value >= badAt) return 'bad';
  if (value >= warnAt) return 'warn';
  return 'ok';
}

function thermalColor(tone: ThermalTone | null): string {
  if (tone === 'bad') return 'text-bad';
  if (tone === 'warn') return 'text-warn';
  if (tone === 'ok') return 'text-ink';
  return 'text-ink-faint';
}
