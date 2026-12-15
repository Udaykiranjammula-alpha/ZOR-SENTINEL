import { useMemo } from 'react';
import clsx from 'clsx';
import { useTelemetry, type HistorySample } from '../../lib/store/telemetry';
import { usePreferences, RANGES } from '../../lib/store/preferences';
import { Sparkline } from '../charts/Sparkline';
import { EChart, areaGradient } from '../charts/EChart';
import { Panel } from '../ui/Panel';
import { EmptyState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { MetricTile } from '../ui/MetricTile';
import { percent, number, duration, clockTime, formatChartPercent } from '../../lib/format';
import { useNow } from '../../lib/hooks/useEnvironment';

type Tone = 'ok' | 'warn' | 'bad';

const BAR_TONE_CLASS: Record<Tone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  bad: 'bg-bad',
};

const TEXT_TONE_CLASS: Record<Tone, string> = {
  ok: 'text-ok',
  warn: 'text-warn',
  bad: 'text-bad',
};

const formatPercentTooltip = (value: number | null) => formatChartPercent(value, 1);

export function BatteryPage() {
  const snapshot = useTelemetry((state) => state.snapshot);
  const samples = useTelemetry((state) => state.samples);
  const range = usePreferences((state) => state.range);
  const setRange = usePreferences((state) => state.setRange);
  const now = useNow(1000);
  const rangeSpec = RANGES.find((r) => r.key === range)!;
  const windowSamples = useMemo(() => {
    const cutoff = now - rangeSpec.seconds * 1000;
    return samples.filter((s) => s.t >= cutoff);
  }, [samples, rangeSpec.seconds, now]);

  const chargeSeries = useMemo(() => windowSamples.map((s) => s.batteryPercent), [windowSamples]);
  const hasChargeData = useMemo(() => chargeSeries.some((value) => value !== null), [chargeSeries]);
  const chargeOption = useMemo(() => buildChargeOption(windowSamples), [windowSamples]);

  const battery = snapshot?.battery ?? null;

  if (!snapshot) {
    return (
      <div className="page-shell">
        <h2 className="text-lg font-semibold text-ink">Battery</h2>
        <EmptyState title="Waiting for telemetry" detail="No snapshot received yet." />
      </div>
    );
  }

  if (!battery) {
    return (
      <div className="page-shell">
        <h2 className="text-lg font-semibold text-ink">Battery</h2>
        <EmptyState title="No battery reported" detail="This system does not report a battery, or the agent could not read it." />
      </div>
    );
  }

  const stateLabel =
    battery.state === 'charging'
      ? 'Charging'
      : battery.state === 'discharging'
        ? 'On battery'
        : battery.state === 'full'
          ? 'Full'
          : battery.state === 'not-charging'
            ? 'Not charging'
            : 'Unknown';

  const powerHint =
    battery.acConnected === true
      ? battery.state === 'full' || battery.state === 'not-charging'
        ? 'AC connected · idle'
        : 'AC charging'
      : battery.acConnected === false || battery.state === 'discharging'
        ? 'On battery'
        : undefined;

  const retentionPercent = capacityRetentionPercent(battery.fullCapacityWh, battery.designCapacityWh);
  const retentionTone = healthTone(retentionPercent);
  const retentionWidth = retentionPercent !== null ? Math.min(100, Math.max(0, retentionPercent)) : 0;
  const capacityHint =
    battery.fullCapacityWh !== null && battery.designCapacityWh !== null
      ? `${battery.fullCapacityWh.toFixed(1)} / ${battery.designCapacityWh.toFixed(1)} Wh`
      : undefined;

  return (
    <div className="page-shell">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Battery</h2>
          <p className="text-xs text-ink-muted">{battery.name ? `${stateLabel} · ${battery.name}` : stateLabel}</p>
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
          label="Charge"
          value={percent(battery.percent, 0)}
          spark={<Sparkline data={chargeSeries} color="var(--series-3)" height={24} fill />}
          accent={batteryTone(battery.percent)}
        />
        <MetricTile
          label="Time remaining"
          value={battery.timeRemainingSeconds !== null ? duration(battery.timeRemainingSeconds) : '—'}
          hint={battery.acConnected === true ? 'On AC power' : undefined}
        />
        <MetricTile
          label="Health"
          value={percent(battery.healthPercent, 0)}
          hint={capacityHint}
          accent={healthTone(battery.healthPercent)}
        />
        <MetricTile
          label="Power draw"
          value={battery.powerDrawWatts !== null ? `${battery.powerDrawWatts.toFixed(1)} W` : '—'}
          hint={powerHint}
        />
      </div>

      <Panel title="Charge over time" subtitle="Percent">
        <EChart
          option={chargeOption}
          height={220}
          empty={windowSamples.length < 2 || !hasChargeData}
          emptyTitle={windowSamples.length < 2 ? 'Collecting data' : 'No charge history'}
          emptyDetail={
            windowSamples.length < 2
              ? 'At least two samples are needed to draw the chart.'
              : 'Battery charge percentage was not reported in this window.'
          }
          ariaLabel="Battery charge over time"
          tooltipFormatter={formatPercentTooltip}
        />
      </Panel>

      <Panel title="Details" subtitle="Reported values">
        <div className="space-y-4">
          <div className="inset-well px-3.5 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-ink">Battery health</p>
                <p className="text-[10px] text-ink-muted">
                  {capacityHint ? `${capacityHint} (full vs. design capacity)` : 'Full and design capacity unavailable'}
                </p>
              </div>
              <span
                className={clsx(
                  'tnum text-sm font-semibold',
                  retentionTone ? TEXT_TONE_CLASS[retentionTone] : 'text-ink-faint',
                )}
              >
                {retentionPercent !== null ? percent(retentionPercent, 1) : '—'}
              </span>
            </div>
            <div
              className="mt-2 h-2 overflow-hidden rounded-full bg-canvas"
              role="progressbar"
              aria-label="Battery capacity retention"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={retentionPercent !== null ? Math.round(retentionPercent) : undefined}
            >
              <div
                className={clsx(
                  'tabular-bar h-full rounded-full',
                  retentionTone ? BAR_TONE_CLASS[retentionTone] : 'bg-series-3',
                )}
                style={{ width: `${retentionWidth}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="State" value={stateLabel} />
            <Stat label="Cycle count" value={number(battery.cycleCount)} />
            <Stat
              label="Design capacity"
              value={battery.designCapacityWh !== null ? `${battery.designCapacityWh.toFixed(1)} Wh` : '—'}
            />
            <Stat
              label="Full capacity"
              value={battery.fullCapacityWh !== null ? `${battery.fullCapacityWh.toFixed(1)} Wh` : '—'}
            />
            <Stat label="Voltage" value={battery.voltageVolts !== null ? `${battery.voltageVolts.toFixed(2)} V` : '—'} />
            <Stat label="Charge" value={percent(battery.percent, 1)} />
          </div>
        </div>
      </Panel>
    </div>
  );
}

function buildChargeOption(samples: HistorySample[]) {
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
      max: 100,
      splitLine: { lineStyle: { color: 'var(--line)', type: 'dashed' } },
      axisLabel: { color: 'var(--ink-faint)', fontSize: 10, formatter: '{value}%' },
    },
    tooltip: { trigger: 'axis' },
    series: [
      {
        name: 'Charge',
        type: 'line',
        data: samples.map((s) => s.batteryPercent),
        smooth: 0.18,
        showSymbol: false,
        lineStyle: { width: 1.5, color: 'var(--series-3)' },
        areaStyle: { color: areaGradient('var(--series-3)') },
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

function capacityRetentionPercent(fullWh: number | null, designWh: number | null): number | null {
  if (
    fullWh === null ||
    designWh === null ||
    !Number.isFinite(fullWh) ||
    !Number.isFinite(designWh) ||
    fullWh < 0 ||
    designWh <= 0
  ) {
    return null;
  }
  return (fullWh / designWh) * 100;
}

function batteryTone(value: number | null): Tone | null {
  if (value === null || !Number.isFinite(value)) return null;
  if (value <= 10) return 'bad';
  if (value <= 25) return 'warn';
  return 'ok';
}

function healthTone(value: number | null): Tone | null {
  if (value === null || !Number.isFinite(value)) return null;
  if (value < 50) return 'bad';
  if (value < 80) return 'warn';
  return 'ok';
}
