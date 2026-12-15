import { useMemo } from 'react';
import { ArrowRight, Loader2, Lock, WifiOff } from 'lucide-react';
import { useConnection, useTelemetry } from '../../lib/store/telemetry';
import { navigate } from '../../lib/router';
import { Sparkline } from '../charts/Sparkline';
import { Button } from '../ui/Button';
import { MetricTile } from '../ui/MetricTile';
import { Panel } from '../ui/Panel';
import { EmptyState } from '../ui/EmptyState';
import { bytes, bytesShare, celsius, duration, megahertz, percent, rate } from '../../lib/format';
import type { HostInfo, TelemetrySnapshot } from '../../lib/api/types';

export function OverviewPage() {
  const snapshot = useTelemetry((state) => state.snapshot);
  const samples = useTelemetry((state) => state.samples);
  const status = useConnection((state) => state.status);
  const system = useTelemetry((state) => state.system);
  const host = snapshot?.host;

  const cpuSeries = useMemo(() => samples.map((s) => s.cpu), [samples]);
  const gpuSeries = useMemo(() => samples.map((s) => s.gpu), [samples]);
  const totalMemoryBytes = snapshot?.memory.totalBytes ?? null;
  const memSeries = useMemo(
    () => samples.map((s) => bytesShare(s.memUsed, totalMemoryBytes)),
    [samples, totalMemoryBytes],
  );
  const rxSeries = useMemo(() => samples.map((s) => s.rx), [samples]);
  const cpuTempSeries = useMemo(() => samples.map((s) => s.cpuTemp), [samples]);
  const gpuTempSeries = useMemo(() => samples.map((s) => s.gpuTemp), [samples]);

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
  const primaryThermal = cpuSensor ?? acpiSensor ?? storageSensor;
  const tempSeries = cpuSensor ? cpuTempSeries : gpuTempSeries;

  const memPercent = snapshot ? bytesShare(snapshot.memory.usedBytes, snapshot.memory.totalBytes) : null;
  const rxTotal = snapshot ? sumNullable(snapshot.network.interfaces.map((i) => i.receivedBytesPerSecond)) : null;
  const txTotal = snapshot ? sumNullable(snapshot.network.interfaces.map((i) => i.sentBytesPerSecond)) : null;

  return (
    <div className="page-shell">
      <HostHeader host={host} />

      {!snapshot && (
        <Panel>
          <EmptyState
            icon={
              status === 'connecting' || status === 'live' ? (
                <Loader2 size={16} className="animate-spin" />
              ) : status === 'unauthorized' ? (
                <Lock size={16} />
              ) : (
                <WifiOff size={16} />
              )
            }
            title={
              status === 'connecting' || status === 'live'
                ? 'Connecting to the agent'
                : status === 'unauthorized'
                  ? 'Authentication required'
                  : 'Agent unavailable'
            }
            detail={
              status === 'connecting' || status === 'live'
                ? 'Waiting for the first telemetry frame from the agent.'
                : status === 'unauthorized'
                  ? 'Sign in from Settings with the agent account, or add a valid access token. Telemetry stays hidden until the agent accepts the session.'
                  : 'Check that the agent is running and that the address in Settings is correct. The interface will populate as soon as a connection is established.'
            }
            action={
              status === 'connecting' || status === 'live' ? undefined : (
                <Button size="sm" variant="secondary" onClick={() => navigate('/settings')}>
                  Open Settings
                </Button>
              )
            }
          />
        </Panel>
      )}

      {snapshot && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            <MetricTile
              to="/processor"
              label="CPU"
              value={percent(snapshot.cpu.usagePercent, 0)}
              hint={snapshot.cpu.speedMhz !== null ? megahertz(snapshot.cpu.speedMhz) : 'speed unavailable'}
              spark={<Sparkline data={cpuSeries} color="var(--series-1)" height={28} fill />}
              accent={tone(snapshot.cpu.usagePercent, 75, 90)}
            />
            <MetricTile
              to="/memory"
              label="Memory"
              value={percent(memPercent, 0)}
              unit={memPercent !== null ? 'used' : undefined}
              hint={`${bytes(snapshot.memory.usedBytes)} / ${bytes(snapshot.memory.totalBytes)}`}
              spark={<Sparkline data={memSeries} color="var(--series-3)" height={28} fill />}
              accent={tone(memPercent, 80, 92)}
            />
            <MetricTile
              to="/graphics"
              label="GPU"
              value={percent(primaryGpu?.utilizationPercent ?? null, 0)}
              hint={gpuHint}
              spark={<Sparkline data={gpuSeries} color="var(--series-2)" height={28} fill />}
              accent={tone(primaryGpu?.utilizationPercent ?? null, 80, 92)}
            />
            <MetricTile
              to="/network"
              label="Network"
              value={bytes(rxTotal)}
              unit={rxTotal !== null ? '/s' : undefined}
              hint={`↑ ${rate(txTotal)}`}
              spark={<Sparkline data={rxSeries} color="var(--series-1)" height={28} fill />}
            />
            <MetricTile
              to="/thermals"
              label={cpuSensor ? 'CPU temp' : acpiSensor ? 'System temp' : storageSensor ? 'Drive temp' : 'CPU temp'}
              value={celsius(primaryThermal?.temperatureC ?? null)}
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
              accent={tone(primaryThermal?.temperatureC ?? null, 75, 90)}
            />
            <MetricTile
              to="/remote"
              label="Uptime"
              value={duration(system?.uptimeSeconds ?? snapshot.host.uptimeSeconds)}
              hint={snapshot.host.hostname}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Panel
              title="Processor"
              subtitle="Per-core utilization"
              actions={<PanelAction to="/processor" label="Details" />}
              className="lg:col-span-2"
            >
              <CoreGrid snapshot={snapshot} />
            </Panel>
            <Panel
              title="Storage"
              subtitle="Volumes"
              actions={<PanelAction to="/storage" label="Details" />}
            >
              <StorageSummary snapshot={snapshot} />
            </Panel>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel
              title="Top processes"
              subtitle="By CPU"
              actions={
                <>
                  <span className="inline-flex items-center gap-1.5 text-[10px] text-ink-faint">
                    <span className="live-dot h-1.5 w-1.5 rounded-full bg-ok" aria-hidden="true" />
                    Live
                  </span>
                  <PanelAction to="/processes" label="View all" />
                </>
              }
            >
              <TopProcesses />
            </Panel>
            <Panel
              title="Thermals"
              subtitle="Sensors"
              actions={<PanelAction to="/thermals" label="View all" />}
            >
              <ThermalList snapshot={snapshot} compact />
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}

function PanelAction({ to, label }: { to: string; label: string }) {
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={() => navigate(to)}
      iconRight={<ArrowRight size={12} aria-hidden="true" />}
      className="text-ink-muted hover:text-ink"
    >
      {label}
    </Button>
  );
}

function HostHeader({ host }: { host: HostInfo | undefined }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-xl font-semibold text-ink">{host?.hostname ?? 'Waiting for agent'}</h2>
        <p className="mt-0.5 text-xs text-ink-muted">
          {host
            ? `${host.os}${host.osVersion ? ' ' + host.osVersion : ''} · ${host.arch} · ${host.cpuModel ?? 'Processor unknown'}`
            : 'No host information yet'}
        </p>
      </div>
      <div className="text-[11px] text-ink-muted sm:text-right">
        <p className="tnum">{host ? `${host.logicalCores ?? '—'} logical cores` : '—'}</p>
        <p className="tnum">{host?.totalMemoryBytes ? `${bytes(host.totalMemoryBytes)} memory` : '—'}</p>
      </div>
    </div>
  );
}

function CoreGrid({ snapshot }: { snapshot: TelemetrySnapshot }) {
  const cores = snapshot.cpu.perCore;
  if (cores.length === 0) {
    return <EmptyState compact title="No per-core data" detail="The agent did not report per-core utilization." />;
  }
  const columns = cores.length <= 8 ? cores.length : cores.length <= 16 ? 8 : 10;
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {cores.map((core) => {
        const value = core.usagePercent;
        const heightPct = value !== null ? Math.min(100, Math.max(2, value)) : 0;
        return (
          <div
            key={core.index}
            title={`Core ${core.index}: ${percent(value, 0)}`}
            className="flex flex-col items-center gap-1"
          >
            <div className="relative h-16 w-full overflow-hidden rounded-[3px] bg-inset">
              <div
                className="tabular-bar absolute inset-x-0 bottom-0 bg-series-1"
                style={{ height: `${heightPct}%`, opacity: value !== null ? 0.85 : 0 }}
              />
            </div>
            <span className="text-[9px] text-ink-faint tnum">{core.index}</span>
          </div>
        );
      })}
    </div>
  );
}

function StorageSummary({ snapshot }: { snapshot: TelemetrySnapshot }) {
  const localVolumes = snapshot.storage.filter(
    (vol) => vol.driveType !== 'virtual' && !(vol.driveType === 'cdrom' && vol.totalBytes === null),
  );
  const displayVolumes = localVolumes.length > 0 ? localVolumes : snapshot.storage;
  if (displayVolumes.length === 0) {
    return <EmptyState compact title="No volumes" detail="No storage devices reported." />;
  }
  return (
    <div className="space-y-2.5">
      {displayVolumes.map((vol) => {
        const used = vol.totalBytes !== null && vol.freeBytes !== null ? vol.totalBytes - vol.freeBytes : null;
        const pct = bytesShare(used, vol.totalBytes);
        const widthPct = pct !== null ? Math.min(100, Math.max(0, pct)) : 0;
        return (
          <div key={vol.id}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-xs font-medium text-ink">{vol.label}</span>
              <span className="shrink-0 text-[10px] text-ink-muted tnum">{bytes(vol.freeBytes)} free</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-inset">
              <div className="tabular-bar h-full rounded-full bg-series-1" style={{ width: `${widthPct}%` }} />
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
  const top = useMemo(
    () => [...processes].sort((a, b) => (b.cpuPercent ?? -1) - (a.cpuPercent ?? -1)).slice(0, 6),
    [processes],
  );
  if (top.length === 0) {
    return <EmptyState compact title="No processes" detail="Process list unavailable." />;
  }
  return (
    <table className="w-full table-fixed text-xs">
      <thead>
        <tr className="text-left text-[10px] font-medium text-ink-faint">
          <th className="pb-1.5 font-medium">Name</th>
          <th className="w-16 pb-1.5 text-right font-medium">CPU</th>
          <th className="w-20 pb-1.5 text-right font-medium">Memory</th>
        </tr>
      </thead>
      <tbody>
        {top.map((proc) => (
          <tr key={proc.pid} className="border-t border-line">
            <td className="py-1.5 pr-2 text-ink">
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

function ThermalList({ snapshot, compact }: { snapshot: TelemetrySnapshot; compact?: boolean }) {
  const active = snapshot.thermal.sensors.filter((s) => s.temperatureC !== null);
  const pool = active.length > 0 ? active : snapshot.thermal.sensors;
  if (pool.length === 0) {
    return (
      <EmptyState
        compact
        title="No sensors"
        detail={snapshot.thermal.lhmError ?? 'Thermal sensors unavailable.'}
      />
    );
  }
  const list = compact ? pool.slice(0, 6) : pool;
  return (
    <div className="divide-y divide-line">
      {list.map((sensor) => (
        <div key={sensor.id} className="flex items-center justify-between gap-3 py-1.5 first:pt-0 last:pb-0">
          <span className="truncate text-xs text-ink">{sensor.label}</span>
          <span className={`shrink-0 tnum text-xs font-medium ${thermalColor(sensor.temperatureC)}`}>
            {celsius(sensor.temperatureC)}
          </span>
        </div>
      ))}
    </div>
  );
}

function sumNullable(values: Array<number | null>): number | null {
  let total = 0;
  let seen = false;
  for (const value of values) {
    if (value !== null) {
      total += value;
      seen = true;
    }
  }
  return seen ? total : null;
}

function tone(value: number | null, warn: number, bad: number): 'ok' | 'warn' | 'bad' | null {
  if (value === null) return null;
  if (value >= bad) return 'bad';
  if (value >= warn) return 'warn';
  return 'ok';
}

function thermalColor(value: number | null): string {
  const level = tone(value, 75, 90);
  if (level === 'bad') return 'text-bad';
  if (level === 'warn') return 'text-warn';
  if (level === 'ok') return 'text-ink';
  return 'text-ink-faint';
}
