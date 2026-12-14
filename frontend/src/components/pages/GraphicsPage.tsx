import { useMemo } from 'react';
import { useTelemetry } from '../../lib/store/telemetry';
import { usePreferences, RANGES } from '../../lib/store/preferences';
import { Sparkline } from '../charts/Sparkline';
import { EChart } from '../charts/EChart';
import { MetricTile } from '../ui/MetricTile';
import { Panel } from '../ui/Panel';
import { EmptyState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { percent, bytes, celsius, megahertz, number } from '../../lib/format';
import { useNow } from '../../lib/hooks/useEnvironment';

export function GraphicsPage() {
  const snapshot = useTelemetry((state) => state.snapshot);
  const samples = useTelemetry((state) => state.samples);
  const range = usePreferences((state) => state.range);
  const setRange = usePreferences((state) => state.setRange);
  const now = useNow(1000);
  const rangeSpec = RANGES.find((r) => r.key === range)!;
  const windowSamples = useMemo(() => samples.filter((s) => s.t >= now - rangeSpec.seconds * 1000), [samples, rangeSpec.seconds, now]);
  const gpu = snapshot?.gpu?.adapters[0] ?? null;
  const gpuSeries = useMemo(() => windowSamples.map((s) => s.gpu), [windowSamples]);
  const gpuTempSeries = useMemo(() => windowSamples.map((s) => s.gpuTemp), [windowSamples]);

  const option = useMemo(() => ({
    animation: false,
    grid: { left: 36, right: 12, top: 12, bottom: 24 },
    xAxis: { type: 'category', data: windowSamples.map((s) => new Date(s.t).toLocaleTimeString('en-US', { hour12: false, minute: '2-digit', second: '2-digit' })), axisLabel: { color: 'var(--ink-faint)', fontSize: 10 }, axisLine: { lineStyle: { color: 'var(--line)' } }, axisTick: { show: false } },
    yAxis: { type: 'value', min: 0, max: 100, splitLine: { lineStyle: { color: 'var(--line)', type: 'dashed' } }, axisLabel: { color: 'var(--ink-faint)', fontSize: 10, formatter: '{value}%' } },
    tooltip: { trigger: 'axis', backgroundColor: 'var(--surface)', borderColor: 'var(--line)', textStyle: { color: 'var(--ink)', fontSize: 11 } },
    series: [
      { name: 'GPU', type: 'line', data: gpuSeries, showSymbol: false, lineStyle: { width: 1.5, color: 'var(--series-2)' }, areaStyle: { color: 'var(--series-2)', opacity: 0.08 }, connectNulls: false },
    ],
  }), [windowSamples, gpuSeries]);

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Graphics</h2>
          <p className="text-xs text-ink-muted">{snapshot?.gpu ? snapshot.gpu.adapters.map((a) => a.name).join(', ') : 'No GPU reported by the agent'}</p>
        </div>
        <SegmentedControl value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r.key, label: r.label }))} />
      </div>

      {!snapshot?.gpu && (
        <EmptyState title="No graphics device reported" detail="The agent did not report a GPU. This is expected on systems without a discrete GPU or when the agent lacks permission." />
      )}

      {snapshot?.gpu && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <MetricTile label="Utilization" value={percent(gpu?.utilizationPercent ?? null, 0)} spark={<Sparkline data={gpuSeries} color="var(--series-2)" height={24} fill />} accent={tone(gpu?.utilizationPercent ?? null)} />
            <MetricTile label="VRAM" value={bytes(gpu?.memoryUsedBytes ?? null)} unit="" hint={`of ${bytes(gpu?.memoryTotalBytes ?? null)}`} spark={<Sparkline data={windowSamples.map((s) => s.gpu)} color="var(--series-2)" height={24} />} />
            <MetricTile label="Temperature" value={celsius(gpu?.temperatureC ?? null)} spark={<Sparkline data={gpuTempSeries} color="var(--series-2)" height={24} />} accent={thermalTone(gpu?.temperatureC ?? null)} />
            <MetricTile label="Clock" value={megahertz(gpu?.coreClockMhz ?? null)} hint={gpu?.fanRpm !== null ? `${number(gpu?.fanRpm ?? null)} RPM` : 'fan unavailable'} />
          </div>

          <Panel title="Utilization over time" subtitle="Percent">
            {windowSamples.length < 2 ? (
              <EmptyState title="Collecting data" detail="At least two samples are needed." />
            ) : (
              <EChart option={option} height={240} />
            )}
          </Panel>

          <Panel title="Adapters" subtitle={`${snapshot.gpu.adapters.length} device(s)`}>
            <div className="space-y-3">
              {snapshot.gpu.adapters.map((adapter) => {
                const vramPct = adapter.memoryUsedBytes !== null && adapter.memoryTotalBytes !== null && adapter.memoryTotalBytes > 0
                  ? (adapter.memoryUsedBytes / adapter.memoryTotalBytes) * 100
                  : null;
                const gpuProcs = (adapter.processes ?? []).slice(0, 12);
                return (
                  <div key={adapter.id} className="rounded-control border border-line bg-inset p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium text-ink">{adapter.name}</p>
                        <p className="text-[11px] text-ink-muted">
                          {adapter.vendor ?? 'Vendor unknown'} · {adapter.driverVersion ?? 'Driver unknown'}
                          {adapter.pstate ? ` · ${adapter.pstate}` : adapter.powerState ? ` · ${adapter.powerState}` : ''}
                        </p>
                      </div>
                      <div className="text-right text-[11px] text-ink-muted">
                        <p className="tnum">
                          {percent(adapter.utilizationPercent, 0)} SM util
                          {adapter.utilization3dPercent != null ? ` · 3D ${percent(adapter.utilization3dPercent, 1)}` : ''}
                          {adapter.powerDrawWatts != null ? ` · ${adapter.powerDrawWatts.toFixed(1)} W` : ''}
                        </p>
                        <p className="tnum">
                          {celsius(adapter.temperatureC)}
                          {adapter.memoryClockMhz != null ? ` · mem ${megahertz(adapter.memoryClockMhz)}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-canvas">
                      <div className="h-full rounded-full bg-series-2" style={{ width: `${vramPct ?? 0}%` }} />
                    </div>
                    <div className="mt-1 flex flex-wrap justify-between gap-2 text-[10px] text-ink-faint tnum">
                      <span>
                        {bytes(adapter.memoryUsedBytes)} dedicated used
                        {adapter.sharedMemoryUsedBytes != null ? ` · ${bytes(adapter.sharedMemoryUsedBytes)} shared` : ''}
                      </span>
                      <span>
                        {adapter.videoDecodePercent != null ? `Dec ${percent(adapter.videoDecodePercent, 0)} · ` : ''}
                        {adapter.videoEncodePercent != null ? `Enc ${percent(adapter.videoEncodePercent, 0)} · ` : ''}
                        {bytes(adapter.memoryTotalBytes)} total
                      </span>
                    </div>
                    {gpuProcs.length > 0 && (
                      <div className="mt-3 border-t border-line pt-2">
                        <p className="mb-1 text-[10px] font-medium text-ink-muted">Active GPU processes</p>
                        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
                          {gpuProcs.map((gp) => (
                            <div
                              key={`${adapter.id}-${gp.pid}`}
                              className="flex items-center justify-between gap-2 rounded-[4px] bg-surface px-2 py-1 text-[11px]"
                            >
                              <span className="truncate text-ink">
                                {gp.name ?? `PID ${gp.pid}`} <span className="text-[10px] text-ink-faint tnum">#{gp.pid}</span>
                              </span>
                              <span className="shrink-0 tnum text-ink-muted">{bytes(gp.usedVramBytes)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Panel>
        </>
      )}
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
