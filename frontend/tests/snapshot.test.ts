import { describe, expect, it, vi } from 'vitest';
import { ContractError, normalizeSnapshot } from '../src/lib/api/normalize';
import { defaultBaseUrl } from '../src/lib/store/preferences';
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

  it('normalizes physical disks, gpu processes and lhm non-admin error state', () => {
    const snapshot = normalizeSnapshot({
      timestamp_utc: '2026-12-14T08:00:00.000Z',
      gpus: [
        {
          name: 'NVIDIA GeForce RTX 3050',
          power_draw_w: 18.4,
          power_limit_w: 60.0,
          clock_memory_mhz: 6000,
          power_state: 'P8',
          processes: [{ pid: 4321, name: 'dwm.exe', used_vram_bytes: 134217728 }],
        },
      ],
      thermals: {
        lhm_available: false,
        lhm_elevated: false,
        lhm_error: 'Elevated administrator rights required for Ring0 CPU sensors',
      },
      storage: {
        volumes: [],
        physical_disks: [
          {
            disk_id: '0',
            model: 'Micron MTFDKBA512QGN',
            media_type: 'NVMe SSD',
            bus_type: 'NVMe',
            size_bytes: 512110190592,
            drive_letters: ['C:', 'F:'],
            read_bytes_per_sec: 1024000,
            write_bytes_per_sec: 512000,
            read_iops: 120,
            write_iops: 45,
            active_time_percent: 4.5,
            temperature_c: 41.0,
            health_status: 'healthy',
            smart_available: true,
          },
        ],
      },
    });

    expect(snapshot.physicalDisks).toHaveLength(1);
    expect(snapshot.physicalDisks[0]).toMatchObject({
      diskId: '0',
      model: 'Micron MTFDKBA512QGN',
      mediaType: 'NVMe SSD',
      driveLetters: ['C:', 'F:'],
      readBytesPerSecond: 1024000,
      healthStatus: 'healthy',
      temperatureC: 41.0,
    });
    expect(snapshot.gpu?.adapters[0]).toMatchObject({
      powerDrawWatts: 18.4,
      memoryClockMhz: 6000,
      powerState: 'P8',
    });
    expect(snapshot.gpu?.adapters[0].processes[0]).toMatchObject({
      pid: 4321,
      name: 'dwm.exe',
      usedVramBytes: 134217728,
    });
    expect(snapshot.thermal.lhmError).toContain('Elevated');
  });

  it('resolves unified origin on production/Tailscale hosts and agent URL on Vite dev', () => {
    try {
      vi.stubGlobal('window', {
        location: {
          protocol: 'https:',
          hostname: 'asus-tuf.tailnet.ts.net',
          port: '',
          origin: 'https://asus-tuf.tailnet.ts.net',
        },
      });
      expect(defaultBaseUrl()).toBe('https://asus-tuf.tailnet.ts.net');

      vi.stubGlobal('window', {
        location: {
          protocol: 'http:',
          hostname: '127.0.0.1',
          port: '5173',
          origin: 'http://127.0.0.1:5173',
        },
      });
      expect(defaultBaseUrl()).toBe('http://127.0.0.1:8765');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('normalizes hybrid dual-GPU (sleeping dGPU + active iGPU) and unready optical volumes cleanly', () => {
    const hybrid = normalizeSnapshot({
      timestamp_utc: '2026-12-14T09:00:00.000Z',
      gpus: [
        {
          id: 'nvidia:wmi:0',
          name: 'NVIDIA GeForce RTX 4060 Laptop GPU',
          vendor: 'nvidia',
          gpu_type: 'dedicated',
          power_state: 'sleeping',
          vram_total_bytes: 8589934592,
        },
        {
          id: 'intel:1',
          name: 'Intel(R) Iris(R) Xe Graphics',
          vendor: 'intel',
          gpu_type: 'integrated',
          power_state: 'active',
          utilization_gpu_percent: 12.4,
          shared_memory_used_bytes: 400_000_000,
        },
      ],
      storage: {
        volumes: [
          { id: 'C:', drive_letter: 'C:', drive_type: 'fixed', total_bytes: 512_000_000_000, available_bytes: 200_000_000_000 },
          { id: 'D:', drive_letter: 'D:', drive_type: 'cdrom', total_bytes: null, available_bytes: null, is_accessible: false },
        ],
      },
    });

    expect(hybrid.gpu?.adapters).toHaveLength(2);
    expect(hybrid.gpu?.adapters[0]).toMatchObject({ dedicated: true, powerState: 'sleeping', utilizationPercent: null });
    expect(hybrid.gpu?.adapters[1]).toMatchObject({ dedicated: false, powerState: 'active', utilizationPercent: 12.4 });
    expect(hybrid.storage[1]).toMatchObject({ id: 'D:', driveType: 'cdrom', totalBytes: null });
  });
});
