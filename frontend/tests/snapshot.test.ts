import { describe, expect, it } from 'vitest';
import { ContractError, normalizeSnapshot } from '../src/lib/api/normalize';
import { SNAPSHOT } from './fixtures/agent';

describe('normalizeSnapshot', () => {
  it('maps the documented telemetry contract onto domain readings', () => {
    const snapshot = normalizeSnapshot(SNAPSHOT);

    expect(snapshot.timestamp).toBe('2026-12-14T08:00:00.000Z');
    expect(snapshot.sequence).toBe(42);
    expect(snapshot.freshness).toBe('live');

    expect(snapshot.host).toMatchObject({
      hostname: 'uday',
      os: 'Windows 11',
      osVersion: '10.0.26100',
      arch: 'AMD64',
      uptimeSeconds: 3600,
      cpuModel: 'AMD Ryzen 7 7435HS',
      physicalCores: 8,
      logicalCores: 16,
      totalMemoryBytes: 16965099520,
      agentVersion: '1.0.0',
    });

    expect(snapshot.cpu.usagePercent).toBe(37.5);
    expect(snapshot.cpu.speedMhz).toBe(2900);
    expect(snapshot.cpu.processCount).toBe(335);
    expect(snapshot.cpu.perCore).toHaveLength(16);
    expect(snapshot.cpu.perCore[1]).toEqual({ index: 1, usagePercent: 50, speedMhz: null });
  });

  it('maps graphics, memory, storage and network readings', () => {
    const snapshot = normalizeSnapshot(SNAPSHOT);

    expect(snapshot.gpu?.adapters).toHaveLength(1);
    expect(snapshot.gpu?.adapters[0]).toMatchObject({
      name: 'NVIDIA GeForce RTX 3050',
      utilizationPercent: 21,
      memoryUsedBytes: 2147483648,
      temperatureC: 57,
      dedicated: true,
    });

    expect(snapshot.memory.usedBytes).toBe(13421895680);
    expect(snapshot.memory.pressurePercent).toBe(75);

    expect(snapshot.storage).toHaveLength(1);
    expect(snapshot.storage[0]).toMatchObject({
      id: 'C:',
      label: 'OS',
      mount: 'C:\\',
      totalBytes: 512110190592,
      isSystem: true,
    });
    expect(snapshot.storageTotals).toEqual({ readBytesPerSecond: 250000, writeBytesPerSecond: 128000 });

    expect(snapshot.network.interfaces[0]).toMatchObject({
      name: 'Ethernet',
      kind: 'ethernet',
      connected: true,
      ipv4: '192.168.1.10',
      linkSpeedMbps: 1000,
    });
    expect(snapshot.network.latencyMs).toBe(12);
  });

  it('maps thermals, fans, battery units, processes and alert counts', () => {
    const snapshot = normalizeSnapshot(SNAPSHOT);

    expect(snapshot.thermal.sensors.map((sensor) => sensor.kind).sort()).toEqual(['cpu', 'gpu']);
    expect(snapshot.thermal.fans).toHaveLength(1);
    expect(snapshot.thermal.fans[0]).toMatchObject({ rpm: 2100, maxRpm: 4000, percent: 52 });

    expect(snapshot.battery).toMatchObject({
      percent: 80,
      state: 'discharging',
      healthPercent: 77,
      cycleCount: 120,
      designCapacityWh: 60,
      fullCapacityWh: 46,
      powerDrawWatts: 12,
      voltageVolts: 12,
      acConnected: false,
    });

    expect(snapshot.processes).toHaveLength(1);
    expect(snapshot.processes[0]).toMatchObject({
      pid: 1234,
      name: 'demo.exe',
      status: 'running',
      startedEpoch: 1797234900,
      diskBytesPerSecond: 30,
      isProtected: false,
    });

    expect(snapshot.activeAlertCount).toBe(1);
    expect(snapshot.criticalAlertCount).toBe(0);
  });

  it('keeps absent sensors and blocks null instead of inventing zero', () => {
    const snapshot = normalizeSnapshot({
      timestamp_utc: '2026-12-14T08:00:00.000Z',
      cpu: { utilization_total_percent: null },
      gpus: [],
      battery: { present: false },
      thermals: {},
      storage: { volumes: [] },
      memory: {},
    });

    expect(snapshot.cpu.usagePercent).toBeNull();
    expect(snapshot.gpu).toBeNull();
    expect(snapshot.battery).toBeNull();
    expect(snapshot.thermal.sensors).toEqual([]);
    expect(snapshot.thermal.fans).toEqual([]);
    expect(snapshot.storage).toEqual([]);
    expect(snapshot.memory.totalBytes).toBeNull();
    expect(snapshot.host.hostname).toBe('Unknown host');
  });

  it('accepts a data envelope and an epoch timestamp', () => {
    const wrapped = normalizeSnapshot({
      data: { timestamp: 1797234900, cpu: { utilization_total_percent: 10 } },
    });
    expect(wrapped.timestamp).toBe(new Date(1797234900 * 1000).toISOString());
    expect(wrapped.cpu.usagePercent).toBe(10);
  });

  it('rejects a snapshot without a timestamp', () => {
    expect(() => normalizeSnapshot({ cpu: {} })).toThrow(ContractError);
    expect(() => normalizeSnapshot(null)).toThrow(ContractError);
  });
});
