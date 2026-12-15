import { useMemo, useState } from 'react';
import { Moon } from 'lucide-react';
import { useTelemetry } from '../../lib/store/telemetry';
import { usePreferences, RANGES } from '../../lib/store/preferences';
import type { GpuAdapter } from '../../lib/api/types';
import { Sparkline } from '../charts/Sparkline';
import { EChart, areaGradient } from '../charts/EChart';
import { MetricTile } from '../ui/MetricTile';
import { Panel } from '../ui/Panel';
import { EmptyState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import {
  percent,
  bytes,
  bytesShare,
  celsius,
  megahertz,
  number,
  clockTime,
  formatChartPercent,
} from '../../lib/format';
import { useNow } from '../../lib/hooks/useEnvironment';

const formatPercentTooltip = (value: number | null) => formatChartPercent(value, 1);

function isSleepingAdapter(adapter: GpuAdapter | null | undefined): boolean {
  return adapter?.powerState?.toLowerCase() === 'sleeping';
}

export function GraphicsPage() {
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

  const adapters = useMemo(() => {
    const list = snapshot?.gpu?.adapters ?? [];
    return [...list].sort((a, b) => Number(a.dedicated) - Number(b.dedicated));
  }, [snapshot?.gpu?.adapters]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const gpu = useMemo(() => {
    if (adapters.length === 0) return null;
    if (selectedId) {
      const found = adapters.find((a) => a.id === selectedId);
      if (found) return found;
    }
    return adapters.find((a) => !isSleepingAdapter(a)) ?? adapters[0] ?? null;
  }, [adapters, selectedId]);

  const adapterOptions = useMemo(() => {
    const igpuTotal = adapters.filter((a) => !a.dedicated).length;
    const dgpuTotal = adapters.filter((a) => a.dedicated).length;
    let igpuIndex = 0;
    let dgpuIndex = 0;
    return adapters.map((adapter) => {
      if (adapter.dedicated) {
        dgpuIndex += 1;
        return { value: adapter.id, label: dgpuTotal > 1 ? `dGPU ${dgpuIndex}` : 'dGPU' };
      }
      igpuIndex += 1;
      return { value: adapter.id, label: igpuTotal > 1 ? `iGPU ${igpuIndex}` : 'iGPU' };
    });
  }, [adapters]);

  const gpuSeries = useMemo(() => windowSamples.map((s) => s.gpu), [windowSamples]);
  const gpuTempSeries = useMemo(() => windowSamples.map((s) => s.gpuTemp), [windowSamples]);

  const option = useMemo(
    () => ({
      grid: { left: 8, right: 12, top: 12, bottom: 20 },
      xAxis: {
        type: 'category',
        data: windowSamples.map((s) => clockTime(s.t)),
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
          name: 'GPU',
          type: 'line',
          data: gpuSeries,
          showSymbol: false,
          lineStyle: { width: 1.5, color: 'var(--series-2)' },
          areaStyle: { color: areaGradient('var(--series-2)') },
          connectNulls: false,
        },
      ],
    }),
    [windowSamples, gpuSeries],
  );

  const selectedSleeping = isSleepingAdapter(gpu);
  const selectedVramPct = bytesShare(gpu?.memoryUsedBytes, gpu?.memoryTotalBytes);
  const vramHint =
    gpu?.memoryTotalBytes != null && gpu.memoryTotalBytes > 0
      ? selectedVramPct !== null
        ? `${percent(selectedVramPct, 0)} of ${bytes(gpu.memoryTotalBytes)}`
        : `of ${bytes(gpu.memoryTotalBytes)}`
      : gpu?.sharedMemoryUsedBytes != null
        ? `${bytes(gpu.sharedMemoryUsedBytes)} shared`
        : undefined;

  const utilHint = selectedSleeping
    ? 'Sleeping (D3)'
    : gpu?.utilization3dPercent != null
      ? `3D ${percent(gpu.utilization3dPercent, 1)}`
      : gpu
        ? gpu.dedicated
          ? 'dGPU'
          : 'iGPU'
        : undefined;

  const tempHint = selectedSleeping
    ? 'D3 idle'
    : gpu?.powerDrawWatts != null
      ? gpu.powerLimitWatts != null
        ? `${gpu.powerDrawWatts.toFixed(0)} / ${gpu.powerLimitWatts.toFixed(0)} W`
        : `${gpu.powerDrawWatts.toFixed(1)} W`
      : gpu?.temperatureC == null
        ? 'sensor unavailable'
        : undefined;

  const clockHint = selectedSleeping
    ? 'paused in D3'
    : gpu?.fanRpm != null
      ? `${number(gpu.fanRpm)} RPM`
      : gpu?.fanPercent != null
        ? `Fan ${percent(gpu.fanPercent, 0)}`
        : gpu?.memoryClockMhz != null
          ? `mem ${megahertz(gpu.memoryClockMhz)}`
          : 'fan unavailable';

  return (
    <div className="page-shell">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Graphics</h2>
          <p className="text-xs text-ink-muted">
            {snapshot?.gpu ? adapters.map((a) => a.name).join(' · ') : 'No GPU reported by the agent'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {adapters.length > 1 && gpu && (
            <SegmentedControl
              value={gpu.id}
              onChange={setSelectedId}
              ariaLabel="Graphics adapter"
              options={adapterOptions}
            />
          )}
          <SegmentedControl
            value={range}
            onChange={setRange}
            ariaLabel="Time range"
            options={RANGES.map((r) => ({ value: r.key, label: r.label }))}
          />
        </div>
      </div>

      {!snapshot?.gpu && (
        <EmptyState
          title="No graphics device reported"
          detail="The agent did not report a GPU. This is expected on systems without a discrete GPU or when the agent lacks permission."
        />
      )}

      {snapshot?.gpu && (
        <>
          {selectedSleeping && gpu && (
            <div className="surface-card flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs text-ink-muted">
              <div className="flex items-center gap-2">
                <Moon size={13} className="shrink-0 text-ink-faint" aria-hidden="true" />
                <span>
                  <span className="font-medium text-ink">{gpu.name}</span> is in power-saving D3 sleep — polling is
                  paused to preserve battery life.
                </span>
              </div>
              {gpu.memoryTotalBytes != null && (
                <span className="badge tnum">{bytes(gpu.memoryTotalBytes)} VRAM</span>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <MetricTile
              label="Utilization"
              value={percent(gpu?.utilizationPercent ?? null, 0)}
              hint={utilHint}
              spark={
                selectedSleeping ? undefined : <Sparkline data={gpuSeries} color="var(--series-2)" height={24} fill />
              }
              accent={loadTone(gpu?.utilizationPercent ?? null)}
            />
            <MetricTile
              label="VRAM"
              value={bytes(gpu?.memoryUsedBytes ?? null)}
              hint={vramHint}
              accent={loadTone(selectedVramPct)}
            />
            <MetricTile
              label="Temperature"
              value={celsius(gpu?.temperatureC ?? null)}
              hint={tempHint}
              spark={
                selectedSleeping ? undefined : <Sparkline data={gpuTempSeries} color="var(--series-2)" height={24} />
              }
              accent={loadTone(gpu?.temperatureC ?? null)}
            />
            <MetricTile
              label="Clock"
              value={megahertz(gpu?.coreClockMhz ?? null)}
              hint={clockHint}
            />
          </div>

          <Panel
            title="Utilization over time"
            subtitle={adapters.length > 1 ? 'Percent · peak active adapter' : 'Percent'}
          >
            <EChart
              option={option}
              height={240}
              empty={windowSamples.length < 2}
              emptyTitle="Collecting data"
              emptyDetail="At least two samples are needed to draw the chart."
              ariaLabel="Graphics utilization over time"
              tooltipFormatter={formatPercentTooltip}
            />
          </Panel>

          <Panel title="Adapters" subtitle={`${adapters.length} device(s)`}>
            <div className="space-y-3">
              {adapters.map((adapter) => (
                <AdapterCard
                  key={adapter.id}
                  adapter={adapter}
                  isSelected={adapters.length > 1 && gpu?.id === adapter.id}
                />
              ))}
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}

function AdapterCard({ adapter, isSelected }: { adapter: GpuAdapter; isSelected: boolean }) {
  const sleeping = isSleepingAdapter(adapter);
  const vramPct = bytesShare(adapter.memoryUsedBytes, adapter.memoryTotalBytes);
  const gpuProcs = [...(adapter.processes ?? [])]
    .sort(
      (a, b) =>
        (b.usedVramBytes ?? -1) - (a.usedVramBytes ?? -1) ||
        (a.name ?? '').localeCompare(b.name ?? '') ||
        a.pid - b.pid,
    )
    .slice(0, 12);

  return (
    <div className={`inset-well p-3 ${isSelected ? 'border-line-strong' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-ink">
            <span>{adapter.name}</span>
            <span className="text-[10px] font-normal text-ink-faint">
              ({adapter.dedicated ? 'Dedicated' : 'Integrated'})
            </span>
            {isSelected && <span className="badge">Selected</span>}
          </p>
          <p className="text-[11px] text-ink-muted">
            {adapter.vendor ?? 'Vendor unknown'} · {adapter.driverVersion ?? 'Driver unknown'}
            {adapter.pstate
              ? ` · ${adapter.pstate}`
              : sleeping
                ? ' · Sleeping'
                : adapter.powerState
                  ? ` · ${adapter.powerState}`
                  : ''}
          </p>
        </div>
        <div className="text-right text-[11px] text-ink-muted">
          <p className="tnum">
            {sleeping ? 'Power-saving D3 state' : `${percent(adapter.utilizationPercent, 0)} util`}
            {adapter.utilization3dPercent != null ? ` · 3D ${percent(adapter.utilization3dPercent, 1)}` : ''}
            {adapter.powerDrawWatts != null ? ` · ${adapter.powerDrawWatts.toFixed(1)} W` : ''}
          </p>
          <p className="tnum">
            {sleeping ? 'Idle to avoid wake' : celsius(adapter.temperatureC)}
            {adapter.memoryClockMhz != null ? ` · mem ${megahertz(adapter.memoryClockMhz)}` : ''}
          </p>
        </div>
      </div>

      {sleeping ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-surface px-2.5 py-2 text-[11px] text-ink-muted">
          <span className="flex items-center gap-1.5">
            <Moon size={12} className="shrink-0 text-ink-faint" aria-hidden="true" />
            <span>
              {adapter.dedicated ? 'Dedicated GPU' : 'GPU'} is sleeping (D3); telemetry polling paused to preserve
              battery life.
            </span>
          </span>
          {adapter.memoryTotalBytes != null && (
            <span className="tnum text-ink-faint">{bytes(adapter.memoryTotalBytes)} VRAM installed</span>
          )}
        </div>
      ) : (
        <>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-canvas">
            <div
              className="tabular-bar h-full rounded-full bg-series-2"
              style={{ width: `${Math.min(100, Math.max(0, vramPct ?? 0))}%` }}
            />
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
        </>
      )}

      {gpuProcs.length > 0 && (
        <div className="mt-3 border-t border-line pt-2">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="text-[10px] font-medium text-ink-muted">Active GPU processes</p>
            <span className="text-[10px] text-ink-faint tnum">
              {adapter.processes && adapter.processes.length > 12
                ? `Top 12 of ${adapter.processes.length} by VRAM`
                : `${gpuProcs.length} by VRAM`}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {gpuProcs.map((gp) => (
              <div
                key={`${adapter.id}-${gp.pid}`}
                className="flex items-center justify-between gap-2 rounded-control border border-line bg-surface px-2.5 py-1 text-[11px]"
              >
                <span className="min-w-0 truncate text-ink">
                  {gp.name ?? `PID ${gp.pid}`}
                  <span className="ml-1 text-[10px] text-ink-faint tnum">#{gp.pid}</span>
                  {gp.type ? <span className="ml-1 text-[10px] text-ink-faint">· {gp.type}</span> : null}
                </span>
                <span className="shrink-0 tnum font-medium text-ink-muted">{bytes(gp.usedVramBytes)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function loadTone(value: number | null): 'ok' | 'warn' | 'bad' | null {
  if (value === null || !Number.isFinite(value)) return null;
  if (value >= 90) return 'bad';
  if (value >= 75) return 'warn';
  return 'ok';
}
