import { useMemo } from 'react';
import { useTelemetry } from '../../lib/store/telemetry';
import { useConnection } from '../../lib/store/telemetry';
import { Sparkline } from '../charts/Sparkline';
import { MetricTile } from '../ui/MetricTile';
import { Panel } from '../ui/Panel';
import { EmptyState } from '../ui/EmptyState';
import { bytes, percent, celsius, duration, megahertz } from '../../lib/format';
import type { HostInfo } from '../../lib/api/types';

export function OverviewPage() {
  const snapshot = useTelemetry((state) => state.snapshot);
  const samples = useTelemetry((state) => state.samples);
  const status = useConnection((state) => state.status);
  const host = snapshot?.host;
  const system = useTelemetry((state) => state.system);

  const cpuSeries = useMemo(() => samples.map((s) => s.cpu), [samples]);
  const memSeries = useMemo(() => samples.map((s) => (s.memUsed !== null && snapshot?.memory.totalBytes ? (s.memUsed / snapshot.memory.totalBytes) * 100 : null)), [samples, snapshot]);
  const rxSeries = useMemo(() => samples.map((s) => s.rx), [samples]);
  const adapters = snapshot?.gpu?.adapters ?? [];
  const primaryGpu = adapters.find((a) => a.powerState !== 'sleeping') ?? adapters[0] ?? null;
  const sleepingGpuCount = adapters.filter((a) => a.powerState === 'sleeping').length;
  const gpuHint = !snapshot?.gpu
    ? 'No GPU reported'
    : !primaryGpu
      ? 'GPU'
      : primaryGpu.powerState === 'sleeping'
        ? `${primaryGpu.name} · Sleeping`
        : sleepingGpuCount > 0
          ? `${primaryGpu.name} · dGPU sleeping`
          : primaryGpu.name;
  const cpuSensor = snapshot?.thermal.sensors.find((s) => s.kind === 'cpu' && s.temperatureC !== null) ?? null;
  const acpiSensor = snapshot?.thermal.sensors.find((s) => s.kind === 'other' && s.temperatureC !== null) ?? null;
  const storageSensor = snapshot?.thermal.sensors.find((s) => s.kind === 'storage' && s.temperatureC !== null) ?? null;
  const gpuTempSeries = useMemo(() => samples.map((s) => s.gpuTemp), [samples]);
  const tempSeries = useMemo(
    () => (cpuSensor ? samples.map((s) => s.cpuTemp) : gpuTempSeries),
    [cpuSensor, samples, gpuTempSeries],
  );

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
      <HostHeader host={host} />

      {!snapshot && status !== 'live' && (
        <EmptyState
          title={
            status === 'connecting'
              ? 'Connecting to the agent'
              : status === 'unauthorized'
                ? 'Authentication required'
                : 'Agent unavailable'
          }
          detail={
            status === 'connecting'
              ? 'Waiting for the first telemetry frame from the agent.'
              : status === 'unauthorized'
                ? 'Sign in from Settings with the agent account, or add a valid access token. Telemetry stays hidden until the agent accepts the session.'
                : 'Check that the agent is running and that the address in Settings is correct. The interface will populate as soon as a connection is established.'
          }
        />
      )}

      {snapshot && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            <MetricTile
              label="CPU"
              value={percent(snapshot.cpu.usagePercent, 0)}
              hint={snapshot.cpu.speedMhz !== null ? megahertz(snapshot.cpu.speedMhz) : 'speed unavailable'}
              spark={<Sparkline data={cpuSeries} color="var(--series-1)" height={28} fill />}
              accent={tone(snapshot.cpu.usagePercent, 75, 90)}
            />
            <MetricTile
              label="Memory"
              value={percent(memSeries.length ? memSeries[memSeries.length - 1] : null, 0)}
              unit="used"
              hint={`${bytes(snapshot.memory.usedBytes)} / ${bytes(snapshot.memory.totalBytes)}`}
              spark={<Sparkline data={memSeries} color="var(--series-3)" height={28} fill />}
              accent={tone(memSeries[memSeries.length - 1] ?? null, 80, 92)}
            />
            <MetricTile
              label="GPU"
              value={percent(primaryGpu?.utilizationPercent ?? null, 0)}
              hint={gpuHint}
              spark={<Sparkline data={samples.map((s) => s.gpu)} color="var(--series-2)" height={28} fill />}
              accent={tone(primaryGpu?.utilizationPercent ?? null, 80, 92)}
            />
            <MetricTile
              label="Network"
              value={bytes(snapshot.network.interfaces.reduce((a, i) => a + (i.receivedBytesPerSecond ?? 0), 0))}
              unit="/s"
              hint={`↑ ${bytes(snapshot.network.interfaces.reduce((a, i) => a + (i.sentBytesPerSecond ?? 0), 0))}/s`}
              spark={<Sparkline data={rxSeries} color="var(--series-1)" height={28} />}
            />
            <MetricTile
              label={cpuSensor ? 'CPU temp' : acpiSensor ? 'System temp' : storageSensor ? 'Drive temp' : 'CPU temp'}
              value={celsius((cpuSensor ?? acpiSensor ?? storageSensor)?.temperatureC ?? null)}
              hint={
                cpuSensor
                  ? snapshot.thermal.throttling
                    ? 'Throttling'
                    : 'CPU package'
                  : acpiSensor
                    ? 'ACPI thermal zone'
                    : storageSensor
                      ? storageSensor.label
                      : 'sensor unavailable'
              }
              spark={<Sparkline data={tempSeries} color="var(--series-2)" height={28} />}
              accent={thermalTone((cpuSensor ?? acpiSensor ?? storageSensor)?.temperatureC ?? null)}
            />
            <MetricTile
              label="Uptime"
              value={duration(system?.uptimeSeconds ?? snapshot.host.uptimeSeconds)}
              hint={snapshot.host.hostname}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Panel title="Processor" subtitle="Per-core utilization" className="lg:col-span-2">
              <CoreGrid snapshot={snapshot} />
            </Panel>
            <Panel title="Storage" subtitle="Volumes">
              <StorageSummary snapshot={snapshot} />
            </Panel>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel title="Top processes" subtitle="By CPU" actions={<span className="text-[10px] text-ink-faint">Live</span>}>
              <TopProcesses />
            </Panel>
            <Panel title="Thermals" subtitle="Sensors">
              <ThermalList snapshot={snapshot} compact />
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}

function HostHeader({ host }: { host: HostInfo | undefined }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-xl font-semibold text-ink">{host?.hostname ?? 'Waiting for agent'}</h2>
        <p className="mt-0.5 text-xs text-ink-muted">
          {host
            ? `${host.os}${host.osVersion ? ' ' + host.osVersion : ''} · ${host.arch} · ${host.cpuModel ?? 'Processor unknown'}`
            : 'No host information yet'}
        </p>
      </div>
      <div className="text-right text-[11px] text-ink-muted">
        <p className="tnum">{host ? `${host.logicalCores ?? '—'} logical cores` : '—'}</p>
        <p className="tnum">{host?.totalMemoryBytes ? `${bytes(host.totalMemoryBytes)} memory` : '—'}</p>
      </div>
    </div>
  );
}

function CoreGrid({ snapshot }: { snapshot: NonNullable<ReturnType<typeof useTelemetry.getState>['snapshot']> }) {
  const cores = snapshot.cpu.perCore;
  if (cores.length === 0) return <EmptyState title="No per-core data" detail="The agent did not report per-core utilization." />;
  const columns = cores.length <= 8 ? cores.length : cores.length <= 16 ? 8 : 10;
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {cores.map((core) => {
        const value = core.usagePercent ?? 0;
        return (
          <div key={core.index} className="flex flex-col items-center gap-1">
            <div className="relative h-16 w-full overflow-hidden rounded-[3px] bg-inset">
              <div
                className="absolute inset-x-0 bottom-0 bg-series-1 transition-[height] duration-300"
                style={{ height: `${Math.max(2, value)}%`, opacity: 0.85 }}
              />
            </div>
            <span className="text-[9px] text-ink-faint tnum">{core.index}</span>
          </div>
        );
      })}
    </div>
  );
}

function StorageSummary({ snapshot }: { snapshot: NonNullable<ReturnType<typeof useTelemetry.getState>['snapshot']> }) {
  const localVolumes = snapshot.storage.filter(
    (vol) => vol.driveType !== 'virtual' && !(vol.driveType === 'cdrom' && vol.totalBytes === null),
  );
  const displayVolumes = localVolumes.length > 0 ? localVolumes : snapshot.storage;
  if (displayVolumes.length === 0) return <EmptyState title="No volumes" detail="No storage devices reported." />;
  return (
    <div className="space-y-2.5">
      {displayVolumes.map((vol) => {
        const used = vol.totalBytes !== null && vol.freeBytes !== null ? vol.totalBytes - vol.freeBytes : null;
        const pct = used !== null && vol.totalBytes ? (used / vol.totalBytes) * 100 : null;
        return (
          <div key={vol.id}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-xs font-medium text-ink">{vol.label}</span>
              <span className="text-[10px] text-ink-muted tnum">{bytes(vol.freeBytes)} free</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-inset">
              <div className="h-full rounded-full bg-series-1" style={{ width: `${pct ?? 0}%` }} />
            </div>
            <div className="mt-0.5 flex justify-between text-[10px] text-ink-faint tnum">
              <span>{bytes(used)}</span>
              <span>{bytes(vol.totalBytes)}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TopProcesses() {
  const processes = useTelemetry((state) => state.processes);
  const top = [...processes].sort((a, b) => (b.cpuPercent ?? 0) - (a.cpuPercent ?? 0)).slice(0, 6);
  if (top.length === 0) return <EmptyState title="No processes" detail="Process list unavailable." />;
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-left text-[10px] font-medium text-ink-faint">
          <th className="pb-1.5 font-medium">Name</th>
          <th className="pb-1.5 text-right font-medium">CPU</th>
          <th className="pb-1.5 text-right font-medium">Memory</th>
        </tr>
      </thead>
      <tbody>
        {top.map((proc) => (
          <tr key={proc.pid} className="border-t border-line">
            <td className="py-1.5 text-ink">
              <span className="block truncate">{proc.name}</span>
              <span className="block text-[10px] text-ink-faint tnum">PID {proc.pid}</span>
            </td>
            <td className="py-1.5 text-right tnum text-ink">{percent(proc.cpuPercent, 1)}</td>
            <td className="py-1.5 text-right tnum text-ink-muted">{bytes(proc.memoryBytes)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ThermalList({ snapshot, compact }: { snapshot: NonNullable<ReturnType<typeof useTelemetry.getState>['snapshot']>; compact?: boolean }) {
  const active = snapshot.thermal.sensors.filter((s) => s.temperatureC !== null);
  const pool = active.length > 0 ? active : snapshot.thermal.sensors;
  if (pool.length === 0) return <EmptyState title="No sensors" detail="Thermal sensors unavailable." />;
  const list = compact ? pool.slice(0, 6) : pool;
  return (
    <div className="space-y-1.5">
      {list.map((sensor) => (
        <div key={sensor.id} className="flex items-center justify-between gap-3">
          <span className="truncate text-xs text-ink">{sensor.label}</span>
          <span className={`tnum text-xs font-medium ${thermalColor(sensor.temperatureC)}`}>{celsius(sensor.temperatureC)}</span>
        </div>
      ))}
    </div>
  );
}

function tone(value: number | null, warn: number, bad: number): 'ok' | 'warn' | 'bad' | null {
  if (value === null) return null;
  if (value >= bad) return 'bad';
  if (value >= warn) return 'warn';
  return 'ok';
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
