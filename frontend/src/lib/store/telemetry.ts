import { create } from 'zustand';
import type { AlertEntry, ProcessEntry, SystemInfo, TelemetrySnapshot } from '../api/types';
import type { LinkStatus } from '../realtime/socket';

interface ConnectionState {
  status: LinkStatus;
  detail: string | null;
  lastFrameAt: number | null;
  framesReceived: number;
  canQuery: boolean;
  setStatus: (status: LinkStatus, detail: string | null) => void;
  setCanQuery: (canQuery: boolean) => void;
  noteFrame: () => void;
}

export const useConnection = create<ConnectionState>()((set) => ({
  status: 'idle',
  detail: null,
  lastFrameAt: null,
  framesReceived: 0,
  canQuery: false,
  setStatus: (status, detail) =>
    set((state) => (state.status === status && state.detail === detail ? state : { status, detail })),
  setCanQuery: (canQuery) =>
    set((state) => (state.canQuery === canQuery ? state : { canQuery })),
  noteFrame: () =>
    set((state) => ({ lastFrameAt: Date.now(), framesReceived: state.framesReceived + 1 })),
}));

export interface HistorySample {
  t: number;
  cpu: number | null;
  gpu: number | null;
  memUsed: number | null;
  memPressure: number | null;
  rx: number | null;
  tx: number | null;
  read: number | null;
  write: number | null;
  cpuTemp: number | null;
  gpuTemp: number | null;
  batteryPercent: number | null;
  power: number | null;
  cores: Array<number | null>;
}

const MAX_SAMPLES = 720;

interface TelemetryState {
  snapshot: TelemetrySnapshot | null;
  samples: HistorySample[];
  coreCount: number;
  processes: ProcessEntry[];
  processTotal: number | null;
  processesUpdatedAt: number | null;
  system: SystemInfo | null;
  alerts: AlertEntry[];
  applySnapshot: (snapshot: TelemetrySnapshot) => void;
  setProcesses: (processes: ProcessEntry[], total?: number | null) => void;
  setSystem: (system: SystemInfo) => void;
  pushAlert: (alert: AlertEntry) => void;
  acknowledgeAlert: (id: string) => void;
  clearAlerts: () => void;
  reset: () => void;
}

function sum(values: Array<number | null>): number | null {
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

function sampleFrom(snapshot: TelemetrySnapshot): HistorySample {
  const cpuTemp =
    snapshot.thermal.sensors.find((sensor) => sensor.kind === 'cpu')?.temperatureC ??
    snapshot.thermal.sensors.find((sensor) => sensor.label.toLowerCase().includes('package'))?.temperatureC ??
    null;
  const gpuTemp =
    snapshot.thermal.sensors.find((sensor) => sensor.kind === 'gpu' && sensor.temperatureC !== null)?.temperatureC ??
    snapshot.gpu?.adapters.find((adapter) => adapter.powerState !== 'sleeping' && adapter.temperatureC !== null)?.temperatureC ??
    snapshot.gpu?.adapters[0]?.temperatureC ??
    null;
  const gpuUtils = (snapshot.gpu?.adapters ?? [])
    .map((adapter) => adapter.utilizationPercent)
    .filter((value): value is number => value !== null);
  const gpu = gpuUtils.length > 0 ? Math.max(...gpuUtils) : null;
  return {
    t: Date.parse(snapshot.timestamp),
    cpu: snapshot.cpu.usagePercent,
    gpu: snapshot.gpu ? gpu : null,
    memUsed: snapshot.memory.usedBytes,
    memPressure: snapshot.memory.pressurePercent,
    rx: sum(snapshot.network.interfaces.map((item) => item.receivedBytesPerSecond)),
    tx: sum(snapshot.network.interfaces.map((item) => item.sentBytesPerSecond)),
    read:
      snapshot.storageTotals?.readBytesPerSecond ??
      sum(snapshot.storage.map((item) => item.readBytesPerSecond)),
    write:
      snapshot.storageTotals?.writeBytesPerSecond ??
      sum(snapshot.storage.map((item) => item.writeBytesPerSecond)),
    cpuTemp,
    gpuTemp,
    batteryPercent: snapshot.battery?.percent ?? null,
    power: snapshot.battery?.powerDrawWatts ?? null,
    cores: snapshot.cpu.perCore.map((core) => core.usagePercent),
  };
}

export const useTelemetry = create<TelemetryState>()((set) => ({
  snapshot: null,
  samples: [],
  coreCount: 0,
  processes: [],
  processTotal: null,
  processesUpdatedAt: null,
  system: null,
  alerts: [],
  applySnapshot: (snapshot) =>
    set((state) => {
      const sample = sampleFrom(snapshot);
      const samples = state.samples.length >= MAX_SAMPLES ? state.samples.slice(1) : state.samples.slice();
      samples.push(sample);
      return {
        snapshot,
        samples,
        coreCount: Math.max(state.coreCount, sample.cores.length),
        processes: snapshot.processes.length > 0 ? snapshot.processes : state.processes,
        processesUpdatedAt: snapshot.processes.length > 0 ? Date.now() : state.processesUpdatedAt,
      };
    }),
  setProcesses: (processes, total = null) =>
    set({ processes, processTotal: total, processesUpdatedAt: Date.now() }),
  setSystem: (system) => set({ system }),
  pushAlert: (alert) =>
    set((state) => {
      const existing = state.alerts.findIndex((item) => item.id === alert.id);
      if (existing >= 0) {
        const alerts = state.alerts.slice();
        alerts[existing] = { ...alerts[existing], ...alert };
        return { alerts };
      }
      return { alerts: [alert, ...state.alerts].slice(0, 200) };
    }),
  acknowledgeAlert: (id) =>
    set((state) => ({
      alerts: state.alerts.map((item) =>
        item.id === id ? { ...item, acknowledged: true, state: 'acknowledged' } : item,
      ),
    })),
  clearAlerts: () => set({ alerts: [] }),
  reset: () =>
    set({
      snapshot: null,
      samples: [],
      coreCount: 0,
      processes: [],
      processTotal: null,
      processesUpdatedAt: null,
      system: null,
    }),
}));

export type { TelemetrySnapshot };
