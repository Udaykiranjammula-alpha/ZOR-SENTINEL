import { useMemo, useState } from 'react';
import { useTelemetry } from '../../lib/store/telemetry';
import { usePreferences, RANGES } from '../../lib/store/preferences';
import { EChart } from '../charts/EChart';
import { Panel } from '../ui/Panel';
import { EmptyState } from '../ui/EmptyState';
import { SegmentedControl } from '../ui/SegmentedControl';
import { percent, bytes, rate, number } from '../../lib/format';
import { useNow } from '../../lib/hooks/useEnvironment';

function isFilteredStorageVolume(v: { driveType?: string | null; totalBytes?: number | null }): boolean {
  return v.driveType === 'virtual' || (v.driveType === 'cdrom' && v.totalBytes == null);
}

export function StoragePage() {
  const snapshot = useTelemetry((state) => state.snapshot);
  const samples = useTelemetry((state) => state.samples);
  const range = usePreferences((state) => state.range);
  const setRange = usePreferences((state) => state.setRange);
  const now = useNow(1000);
  const [showVirtualVolumes, setShowVirtualVolumes] = useState(false);
  const rangeSpec = RANGES.find((r) => r.key === range)!;
  const windowSamples = useMemo(() => samples.filter((s) => s.t >= now - rangeSpec.seconds * 1000), [samples, rangeSpec.seconds, now]);

  const allVolumes = useMemo(() => snapshot?.storage ?? [], [snapshot?.storage]);
  const hasHiddenVolumes = useMemo(() => allVolumes.some(isFilteredStorageVolume), [allVolumes]);
  const volumes = useMemo(() => {
    if (showVirtualVolumes || !hasHiddenVolumes) return allVolumes;
    const local = allVolumes.filter((v) => !isFilteredStorageVolume(v));
    return local.length > 0 ? local : allVolumes;
  }, [allVolumes, showVirtualVolumes, hasHiddenVolumes]);
  const physicalDisks = snapshot?.physicalDisks ?? [];

  const throughputOption = useMemo(() => ({
    animation: false,
    grid: { left: 48, right: 12, top: 12, bottom: 24 },
    xAxis: { type: 'category', data: windowSamples.map((s) => new Date(s.t).toLocaleTimeString('en-US', { hour12: false, minute: '2-digit', second: '2-digit' })), axisLabel: { color: 'var(--ink-faint)', fontSize: 10 }, axisLine: { lineStyle: { color: 'var(--line)' } }, axisTick: { show: false } },
    yAxis: { type: 'value', splitLine: { lineStyle: { color: 'var(--line)', type: 'dashed' } }, axisLabel: { color: 'var(--ink-faint)', fontSize: 10, formatter: (v: number) => bytes(v) + '/s' } },
    tooltip: { trigger: 'axis', backgroundColor: 'var(--surface)', borderColor: 'var(--line)', textStyle: { color: 'var(--ink)', fontSize: 11 } },
    legend: { data: ['Read', 'Write'], textStyle: { color: 'var(--ink-muted)', fontSize: 10 }, top: 0, right: 0 },
    series: [
      { name: 'Read', type: 'line', data: windowSamples.map((s) => s.read), showSymbol: false, lineStyle: { width: 1.5, color: 'var(--series-1)' }, connectNulls: false },
      { name: 'Write', type: 'line', data: windowSamples.map((s) => s.write), showSymbol: false, lineStyle: { width: 1.5, color: 'var(--series-2)' }, connectNulls: false },
    ],
  }), [windowSamples]);

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Storage</h2>
          <p className="text-xs text-ink-muted">
            {physicalDisks.length > 0 ? `${physicalDisks.length} physical disk(s) · ` : ''}
            {volumes.length} volume(s) reported
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasHiddenVolumes && (
            <SegmentedControl
              value={showVirtualVolumes ? 'all' : 'local'}
              onChange={(v) => setShowVirtualVolumes(v === 'all')}
              options={[
                { value: 'local', label: 'Local drives' },
                { value: 'all', label: `All (${allVolumes.length})` },
              ]}
            />
          )}
          <SegmentedControl value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r.key, label: r.label }))} />
        </div>
      </div>

      {volumes.length === 0 && physicalDisks.length === 0 && (
        <EmptyState title="No storage devices" detail="The agent did not report any disks or volumes." />
      )}

      {physicalDisks.length > 0 && (
        <Panel title="Physical disks" subtitle={`${physicalDisks.length} drive(s)`}>
          <div className="space-y-3">
            {physicalDisks.map((disk) => (
              <div key={disk.diskId} className="rounded-control border border-line bg-inset p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-ink">{disk.model}</p>
                    <p className="text-[11px] text-ink-muted">
                      {disk.mediaType}
                      {disk.busType ? ` · ${disk.busType}` : ''}
                      {disk.driveLetters.length > 0 ? ` · ${disk.driveLetters.join(', ')}` : ''}
                      {disk.sizeBytes !== null ? ` · ${bytes(disk.sizeBytes)}` : ''}
                    </p>
                  </div>
                  <span
                    className={`badge ${
                      disk.healthStatus === 'healthy'
                        ? 'ok'
                        : disk.healthStatus === 'warning'
                          ? 'warn'
                          : disk.healthStatus === 'unhealthy'
                            ? 'bad'
                            : ''
                    }`}
                  >
                    {disk.healthStatus}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
                  <Stat label="Read" value={rate(disk.readBytesPerSecond)} />
                  <Stat label="Write" value={rate(disk.writeBytesPerSecond)} />
                  <Stat
                    label="IOPS"
                    value={
                      disk.readIops !== null || disk.writeIops !== null
                        ? `${number(disk.readIops ?? 0)} / ${number(disk.writeIops ?? 0)}`
                        : '—'
                    }
                  />
                  <Stat label="Active" value={percent(disk.activeTimePercent, 0)} />
                  <Stat label="Temperature" value={disk.temperatureC !== null ? `${disk.temperatureC.toFixed(0)}°C` : '—'} />
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      <div className="space-y-3">
        {volumes.map((vol) => {
          const used = vol.totalBytes !== null && vol.freeBytes !== null ? vol.totalBytes - vol.freeBytes : null;
          const pct = used !== null && vol.totalBytes ? (used / vol.totalBytes) * 100 : null;
          return (
            <div key={vol.id} className="surface-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-ink">{vol.label}</p>
                  <p className="text-[11px] text-ink-muted">
                    {vol.mount} · {vol.fsType ?? 'unknown filesystem'}
                    {vol.driveType && vol.driveType !== 'fixed' ? ` · ${vol.driveType}` : ''}
                    {vol.isSystem ? ' · system' : ''}
                  </p>
                </div>
                <div className="text-right text-[11px] text-ink-muted">
                  <p className="tnum">{bytes(vol.freeBytes)} free</p>
                  <p className="tnum">
                    {vol.healthStatus
                      ? `${vol.healthStatus}`
                      : vol.healthPercent !== null
                        ? `${percent(vol.healthPercent, 0)} health`
                        : '—'}
                  </p>
                </div>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-inset">
                <div className="h-full rounded-full bg-series-1" style={{ width: `${pct ?? 0}%` }} />
              </div>
              <div className="mt-1.5 flex flex-wrap justify-between gap-2 text-[10px] text-ink-faint tnum">
                <span>{bytes(used)} used</span>
                <span>{bytes(vol.totalBytes)} total</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label="Read" value={rate(vol.readBytesPerSecond)} />
                <Stat label="Write" value={rate(vol.writeBytesPerSecond)} />
                <Stat label="Temperature" value={vol.temperatureC !== null ? `${vol.temperatureC.toFixed(0)}°C` : '—'} />
                <Stat
                  label="Health"
                  value={
                    vol.healthStatus
                      ? vol.healthStatus
                      : vol.healthPercent !== null
                        ? `${vol.healthPercent.toFixed(0)}%`
                        : '—'
                  }
                />
              </div>
            </div>
          );
        })}
      </div>

      <Panel title="Throughput over time" subtitle="Bytes per second">
        {windowSamples.length < 2 ? (
          <EmptyState title="Collecting data" detail="At least two samples are needed." />
        ) : (
          <EChart option={throughputOption} height={220} />
        )}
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
