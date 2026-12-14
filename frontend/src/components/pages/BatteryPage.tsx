import { useMemo } from 'react';
import { useTelemetry } from '../../lib/store/telemetry';
import { usePreferences, RANGES } from '../../lib/store/preferences';
import { Sparkline } from '../charts/Sparkline';
import { Panel } from '../ui/Panel';
import { EmptyState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { MetricTile } from '../ui/MetricTile';
import { percent, number, duration } from '../../lib/format';
import { useNow } from '../../lib/hooks/useEnvironment';

export function BatteryPage() {
  const snapshot = useTelemetry((state) => state.snapshot);
  const samples = useTelemetry((state) => state.samples);
  const range = usePreferences((state) => state.range);
  const setRange = usePreferences((state) => state.setRange);
  const now = useNow(1000);
  const rangeSpec = RANGES.find((r) => r.key === range)!;
  const windowSamples = useMemo(() => samples.filter((s) => s.t >= now - rangeSpec.seconds * 1000), [samples, rangeSpec.seconds, now]);

  const battery = snapshot?.battery ?? null;

  if (!snapshot) {
    return (
      <div className="mx-auto max-w-[1440px] space-y-4 p-6">
        <h2 className="text-lg font-semibold text-ink">Battery</h2>
        <EmptyState title="Waiting for telemetry" detail="No snapshot received yet." />
      </div>
    );
  }

  if (!battery) {
    return (
      <div className="mx-auto max-w-[1440px] space-y-4 p-6">
        <h2 className="text-lg font-semibold text-ink">Battery</h2>
        <EmptyState title="No battery reported" detail="This system does not report a battery, or the agent could not read it." />
      </div>
    );
  }

  const stateLabel =
    battery.state === 'charging' ? 'Charging' : battery.state === 'discharging' ? 'On battery' : battery.state === 'full' ? 'Full' : battery.state === 'not-charging' ? 'Not charging' : 'Unknown';

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Battery</h2>
          <p className="text-xs text-ink-muted">{stateLabel}</p>
        </div>
        <SegmentedControl value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r.key, label: r.label }))} />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricTile label="Charge" value={percent(battery.percent, 0)} spark={<Sparkline data={windowSamples.map((s) => s.batteryPercent)} color="var(--series-3)" height={24} fill />} accent={batteryTone(battery.percent)} />
        <MetricTile
          label="Time remaining"
          value={battery.timeRemainingSeconds !== null ? duration(battery.timeRemainingSeconds) : '—'}
          hint={battery.acConnected === true ? 'On AC power' : undefined}
        />
        <MetricTile label="Health" value={percent(battery.healthPercent, 0)} />
        <MetricTile
          label="Power draw"
          value={battery.powerDrawWatts !== null ? `${battery.powerDrawWatts.toFixed(1)} W` : '—'}
          hint={battery.acConnected ? (battery.state === 'full' ? 'AC connected · idle' : 'AC charging') : 'On battery'}
        />
      </div>

      <Panel title="Charge over time" subtitle="Percent">
        {windowSamples.length < 2 ? (
          <EmptyState title="Collecting data" detail="At least two samples are needed." />
        ) : (
          <Sparkline data={windowSamples.map((s) => s.batteryPercent)} color="var(--series-3)" height={120} min={0} max={100} fill />
        )}
      </Panel>

      <Panel title="Details" subtitle="Reported values">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="State" value={stateLabel} />
          <Stat label="Cycle count" value={number(battery.cycleCount)} />
          <Stat label="Design capacity" value={battery.designCapacityWh !== null ? `${battery.designCapacityWh.toFixed(1)} Wh` : '—'} />
          <Stat label="Full capacity" value={battery.fullCapacityWh !== null ? `${battery.fullCapacityWh.toFixed(1)} Wh` : '—'} />
          <Stat label="Voltage" value={battery.voltageVolts !== null ? `${battery.voltageVolts.toFixed(2)} V` : '—'} />
          <Stat label="Charge" value={percent(battery.percent, 1)} />
        </div>
      </Panel>
    </div>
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

function batteryTone(value: number | null): 'ok' | 'warn' | 'bad' | null {
  if (value === null) return null;
  if (value <= 10) return 'bad';
  if (value <= 25) return 'warn';
  return 'ok';
}
