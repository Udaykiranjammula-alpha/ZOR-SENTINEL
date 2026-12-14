/**
 * Normalisation layer between the agent's wire contract and the UI.
 *
 * The agent sends the snake_case payloads documented in
 * shared/api-contract.md. Every function accepts the documented keys, plus a
 * few tolerant aliases. An absent or invalid reading becomes `null`, so the
 * interface can say "Unavailable" instead of drawing a zero.
 */

import type {
  BatterySample,
  CpuSample,
  GpuProcessUsage,
  GpuSample,
  HistoryAggregate,
  HistoryResponse,
  HostInfo,
  MemorySample,
  NetworkInterface,
  NetworkSample,
  PhysicalDiskInfo,
  PowerVoltageSensor,
  ProcessEntry,
  StorageTotals,
  StorageVolume,
  TelemetrySnapshot,
  ThermalSample,
} from './types';

export class ContractError extends Error {
  override name = 'ContractError';
}

type Raw = Record<string, unknown>;

function isRecord(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function readBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function readArray<T>(value: unknown, map: (item: unknown, index: number) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  const out: T[] = [];
  value.forEach((item, index) => {
    const mapped = map(item, index);
    if (mapped !== null) out.push(mapped);
  });
  return out;
}

function pick(record: Raw, ...keys: string[]): unknown {
  for (const key of keys) {
    if (key in record) return record[key];
  }
  return undefined;
}

function num(record: Raw, ...keys: string[]): number | null {
  return readNumber(pick(record, ...keys));
}

function str(record: Raw, ...keys: string[]): string | null {
  return readString(pick(record, ...keys));
}

function bool(record: Raw, ...keys: string[]): boolean | null {
  return readBoolean(pick(record, ...keys));
}

const DEFAULT_HOST: HostInfo = {
  hostname: 'Unknown host',
  os: 'Unknown',
  osVersion: null,
  arch: 'Unknown',
  uptimeSeconds: null,
  bootTime: null,
  cpuModel: null,
  physicalCores: null,
  logicalCores: null,
  totalMemoryBytes: null,
  agentVersion: null,
};

export function normalizeHost(raw: unknown, cpu?: unknown, memory?: unknown, keepAlive?: unknown): HostInfo {
  const host = isRecord(raw) ? raw : {};
  const cpuRecord = isRecord(cpu) ? cpu : {};
  const memoryRecord = isRecord(memory) ? memory : {};
  const root = isRecord(keepAlive) ? keepAlive : {};
  return {
    hostname: str(host, 'hostname', 'host', 'name') ?? DEFAULT_HOST.hostname,
    os: str(host, 'os', 'platform') ?? DEFAULT_HOST.os,
    osVersion: str(host, 'osVersion', 'os_version', 'version'),
    arch: str(cpuRecord, 'architecture') ?? str(host, 'arch', 'architecture') ?? DEFAULT_HOST.arch,
    uptimeSeconds: num(host, 'uptimeSeconds', 'uptime_seconds', 'uptime'),
    bootTime: str(host, 'bootTime', 'boot_time_utc', 'bootedAt'),
    cpuModel: str(cpuRecord, 'model') ?? str(host, 'cpuModel', 'processor'),
    physicalCores: num(cpuRecord, 'physical_cores') ?? num(host, 'physicalCores'),
    logicalCores: num(cpuRecord, 'logical_cores') ?? num(host, 'logicalCores', 'cores'),
    totalMemoryBytes: num(memoryRecord, 'physical_total_bytes') ?? num(host, 'totalMemoryBytes', 'totalMemory'),
    agentVersion: str(root, 'api_version') ?? str(host, 'agentVersion', 'version'),
  };
}

export function normalizeCpu(raw: unknown): CpuSample {
  const record = isRecord(raw) ? raw : {};
  const coreSource = pick(record, 'per_core_utilization_percent', 'perCore', 'cores');
  const perCore = readArray(coreSource ?? [], (item, index) => {
    if (isRecord(item)) {
      return {
        index: num(item, 'index') ?? index,
        usagePercent: num(item, 'usagePercent', 'usage', 'utilization_percent'),
        speedMhz: num(item, 'speedMhz', 'speed', 'frequency_mhz'),
      };
    }
    const scalar = readNumber(item);
    return { index, usagePercent: scalar, speedMhz: null };
  });
  return {
    usagePercent: num(record, 'utilization_total_percent', 'usagePercent', 'usage'),
    userPercent: num(record, 'utilization_user_percent', 'userPercent', 'user'),
    systemPercent: num(record, 'utilization_system_percent', 'systemPercent', 'system'),
    idlePercent: num(record, 'utilization_idle_percent', 'idlePercent', 'idle'),
    speedMhz: num(record, 'frequency_current_mhz', 'speedMhz', 'speed'),
    processCount: num(record, 'process_count', 'processCount', 'processes'),
    threadCount: num(record, 'thread_count', 'threadCount', 'threads'),
    handleCount: num(record, 'handle_count', 'handleCount', 'handles'),
    perCore,
  };
}

export function normalizeGpu(raw: unknown): GpuSample | null {
  if (raw === null || raw === undefined) return null;
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (isRecord(raw)) {
    const nested = pick(raw, 'adapters', 'gpus');
    list = Array.isArray(nested) ? nested : 'name' in raw ? [raw] : [];
  }
  const adapters = readArray(list, (item, index) => {
    if (!isRecord(item)) return null;
    const name = str(item, 'name', 'model');
    if (!name) return null;
    const type = str(item, 'gpu_type', 'type');
    const processes = readArray<GpuProcessUsage>(pick(item, 'processes') ?? [], (procItem) => {
      if (!isRecord(procItem)) return null;
      const pid = num(procItem, 'pid');
      if (pid === null) return null;
      return {
        pid,
        name: str(procItem, 'name'),
        usedVramBytes: num(procItem, 'used_vram_bytes', 'usedVramBytes'),
        type: str(procItem, 'type'),
      };
    });
    return {
      id: str(item, 'id') ?? `gpu-${index}`,
      name,
      vendor: str(item, 'vendor'),
      driverVersion: str(item, 'driver_version', 'driverVersion', 'driver'),
      utilizationPercent: num(item, 'utilization_gpu_percent', 'utilizationPercent', 'utilization', 'usage'),
      memoryUsedBytes: num(item, 'vram_used_bytes', 'memoryUsedBytes', 'vramUsed'),
      memoryTotalBytes: num(item, 'vram_total_bytes', 'memoryTotalBytes', 'vramTotal', 'memoryTotal'),
      temperatureC: num(item, 'temperature_c', 'temperatureC', 'temperature'),
      coreClockMhz: num(item, 'clock_graphics_mhz', 'coreClockMhz', 'clockMhz', 'clock'),
      memoryClockMhz: num(item, 'clock_memory_mhz', 'memoryClockMhz'),
      powerDrawWatts: num(item, 'power_draw_w', 'powerDrawWatts'),
      powerLimitWatts: num(item, 'power_limit_w', 'powerLimitWatts'),
      fanRpm: num(item, 'fan_speed_rpm', 'fanRpm'),
      fanPercent: num(item, 'fan_speed_percent', 'fanPercent'),
      powerState: str(item, 'power_state', 'powerState'),
      pstate: str(item, 'pstate'),
      utilization3dPercent: num(item, 'utilization_3d_percent'),
      videoDecodePercent: num(item, 'utilization_video_decode_percent'),
      videoEncodePercent: num(item, 'utilization_video_encode_percent'),
      sharedMemoryUsedBytes: num(item, 'shared_memory_used_bytes'),
      dedicated: type === 'integrated' || type === 'virtual' ? false : true,
      processes,
    };
  });
  return adapters.length > 0 ? { adapters } : null;
}

export function normalizeMemory(raw: unknown): MemorySample {
  const record = isRecord(raw) ? raw : {};
  const level = str(record, 'pressure_level');
  const pressureFromLevel =
    level === 'critical' ? 96 : level === 'high' ? 88 : level === 'elevated' ? 75 : null;
  const modules = readArray(pick(record, 'modules') ?? [], (item) => {
    if (!isRecord(item)) return null;
    return {
      slot: str(item, 'slot', 'device_locator', 'bank_label'),
      manufacturer: str(item, 'manufacturer'),
      capacityBytes: num(item, 'capacity_bytes', 'capacityBytes'),
      configuredSpeedMts: num(item, 'configured_speed_mts', 'rated_speed_mts', 'speed_mts'),
      formFactor: str(item, 'memory_type', 'form_factor'),
    };
  });
  return {
    totalBytes: num(record, 'physical_total_bytes', 'totalBytes', 'total'),
    usedBytes: num(record, 'physical_used_bytes', 'usedBytes', 'used'),
    availableBytes: num(record, 'physical_available_bytes', 'availableBytes', 'available', 'free'),
    cachedBytes: num(record, 'cached_bytes', 'cachedBytes', 'cached'),
    committedBytes: num(record, 'committed_bytes', 'committedBytes', 'committed'),
    commitLimitBytes: num(record, 'commit_limit_bytes', 'commitLimitBytes'),
    swapTotalBytes: num(record, 'pagefile_total_bytes', 'swapTotalBytes', 'swapTotal'),
    swapUsedBytes: num(record, 'pagefile_used_bytes', 'swapUsedBytes', 'swapUsed'),
    pressurePercent:
      num(record, 'pressurePercent', 'pressure', 'physical_utilization_percent') ?? pressureFromLevel,
    configuredSpeedMts: num(record, 'configured_speed_mts', 'configuredSpeedMts'),
    ratedSpeedMts: num(record, 'rated_speed_mts', 'ratedSpeedMts'),
    modules,
  };
}

export function normalizeStorage(raw: unknown): StorageVolume[] {
  const source =
    isRecord(raw) && Array.isArray(pick(raw, 'volumes'))
      ? (pick(raw, 'volumes') as unknown[])
      : raw;
  return readArray(source, (item, index) => {
    if (!isRecord(item)) return null;
    const isSystem = readBoolean(item['isSystem']);
    const driveType = str(item, 'drive_type');
    const hsRaw = str(item, 'health_status');
    const healthStatus: StorageVolume['healthStatus'] =
      hsRaw === 'healthy' || hsRaw === 'warning' || hsRaw === 'unhealthy' || hsRaw === 'unavailable'
        ? hsRaw
        : null;
    return {
      id: str(item, 'id') ?? str(item, 'drive_letter') ?? str(item, 'mount_point') ?? `vol-${index}`,
      label: str(item, 'label', 'name') ?? str(item, 'drive_letter') ?? str(item, 'mount_point') ?? `Volume ${index + 1}`,
      mount: str(item, 'mount_point', 'mount', 'path') ?? '',
      fsType: str(item, 'filesystem', 'fsType'),
      totalBytes: num(item, 'total_bytes', 'totalBytes', 'total'),
      freeBytes: num(item, 'available_bytes', 'free_bytes', 'freeBytes', 'free', 'available'),
      readBytesPerSecond: num(item, 'read_bytes_per_sec', 'readBytesPerSecond', 'readBps', 'read'),
      writeBytesPerSecond: num(item, 'write_bytes_per_sec', 'writeBytesPerSecond', 'writeBps', 'write'),
      temperatureC: num(item, 'temperature_c', 'temperatureC', 'temperature'),
      healthPercent: num(item, 'health_percent', 'healthPercent', 'health'),
      healthStatus,
      driveType,
      isSystem: isSystem ?? (index === 0 && driveType === 'fixed'),
    };
  });
}

export function normalizePhysicalDisks(raw: unknown): PhysicalDiskInfo[] {
  const source =
    isRecord(raw) && Array.isArray(pick(raw, 'physical_disks'))
      ? (pick(raw, 'physical_disks') as unknown[])
      : [];
  return readArray(source, (item, index) => {
    if (!isRecord(item)) return null;
    const healthRaw = str(item, 'health_status');
    const healthStatus: PhysicalDiskInfo['healthStatus'] =
      healthRaw === 'healthy' || healthRaw === 'warning' || healthRaw === 'unhealthy'
        ? healthRaw
        : 'unavailable';
    const lettersRaw = pick(item, 'drive_letters');
    const driveLetters = Array.isArray(lettersRaw)
      ? lettersRaw.filter((entry): entry is string => typeof entry === 'string')
      : [];
    return {
      diskId: str(item, 'disk_id') ?? String(index),
      model: str(item, 'model') ?? `Disk ${index}`,
      mediaType: str(item, 'media_type') ?? 'Unknown',
      busType: str(item, 'bus_type'),
      sizeBytes: num(item, 'size_bytes'),
      readBytesPerSecond: num(item, 'read_bytes_per_sec'),
      writeBytesPerSecond: num(item, 'write_bytes_per_sec'),
      readIops: num(item, 'read_iops'),
      writeIops: num(item, 'write_iops'),
      activeTimePercent: num(item, 'active_time_percent'),
      temperatureC: num(item, 'temperature_c'),
      healthStatus,
      smartAvailable: readBoolean(item['smart_available']) ?? false,
      driveLetters,
    };
  });
}

export function normalizeStorageTotals(raw: unknown): StorageTotals | null {
  if (!isRecord(raw)) return null;
  const read = num(raw, 'total_read_bytes_per_sec', 'readBytesPerSecond');
  const write = num(raw, 'total_write_bytes_per_sec', 'writeBytesPerSecond');
  if (read === null && write === null) return null;
  return { readBytesPerSecond: read, writeBytesPerSecond: write };
}

export function normalizeNetwork(raw: unknown): NetworkSample {
  const record = isRecord(raw) ? raw : {};
  const interfaces = readArray(pick(record, 'interfaces') ?? [], (item, index) => {
    if (!isRecord(item)) return null;
    const typeRaw = str(item, 'interface_type', 'kind', 'type');
    const kind: NetworkInterface['kind'] =
      typeRaw === 'ethernet' || typeRaw === 'wifi' || typeRaw === 'loopback'
        ? typeRaw
        : typeRaw === 'virtual' || typeRaw === 'vpn' || typeRaw === 'bluetooth'
          ? 'virtual'
          : 'unknown';
    const status = str(item, 'status', 'state');
    const ipv4List = pick(item, 'ipv4_addresses');
    const ipv4 = Array.isArray(ipv4List) ? ipv4List.find((value) => typeof value === 'string') : undefined;
    return {
      id: str(item, 'id') ?? str(item, 'name') ?? `if-${index}`,
      name: str(item, 'name', 'description') ?? `Interface ${index + 1}`,
      kind,
      connected: bool(item, 'connected') ?? (status === 'up' ? true : status ? false : true),
      ipv4: str(item, 'ipv4', 'ip', 'address') ?? (typeof ipv4 === 'string' ? ipv4 : null),
      linkSpeedMbps: num(item, 'link_speed_mbps', 'linkSpeedMbps', 'linkSpeed'),
      receivedBytesPerSecond: num(item, 'download_bytes_per_sec', 'receivedBytesPerSecond', 'rx'),
      sentBytesPerSecond: num(item, 'upload_bytes_per_sec', 'sentBytesPerSecond', 'tx'),
      totalReceivedBytes: num(item, 'bytes_received', 'totalReceivedBytes', 'rxTotal'),
      totalSentBytes: num(item, 'bytes_sent', 'totalSentBytes', 'txTotal'),
      signalQualityPercent: num(item, 'signal_quality_percent', 'signalQualityPercent', 'signal'),
    };
  });
  return {
    interfaces,
    latencyMs: num(record, 'latencyMs', 'latency_ms', 'latency'),
    packetLossPercent: num(record, 'packetLossPercent', 'packet_loss_percent', 'packetLoss'),
  };
}

function thermalKind(value: string | null): ThermalSample['sensors'][number]['kind'] {
  if (value === 'cpu' || value === 'gpu' || value === 'battery' || value === 'storage') return value;
  if (value === 'motherboard' || value === 'board') return 'board';
  return 'other';
}

export function normalizeThermal(raw: unknown, cpuRaw?: unknown): ThermalSample {
  const record = isRecord(raw) ? raw : {};
  const cpuRecord = isRecord(cpuRaw) ? cpuRaw : {};
  const summary = isRecord(record['summary']) ? record['summary'] : {};
  const sensors = readArray(pick(record, 'sensors', 'items') ?? [], (item, index) => {
    if (!isRecord(item)) return null;
    const category = str(item, 'category', 'kind');
    if (category !== null && category !== 'temperature') return null;
    return {
      id: str(item, 'id') ?? `sensor-${index}`,
      label: str(item, 'name', 'label') ?? `Sensor ${index + 1}`,
      kind: thermalKind(str(item, 'hardware_type', 'hardware')),
      temperatureC: num(item, 'value', 'temperature_c', 'temperatureC'),
      criticalC: num(item, 'critical_c', 'criticalC'),
    };
  });

  const fans = readArray(pick(record, 'fans', 'items') ?? [], (item, index) => {
    if (!isRecord(item)) return null;
    if (str(item, 'category', 'kind') !== 'fan') return null;
    return {
      id: str(item, 'id') ?? `fan-${index}`,
      label: str(item, 'name', 'label') ?? `Fan ${index + 1}`,
      rpm: num(item, 'value', 'rpm', 'speed'),
      maxRpm: num(item, 'max_rpm', 'maxRpm', 'max'),
      percent: num(item, 'percent', 'value_percent'),
    };
  });

  const auxSensors = readArray<PowerVoltageSensor>(pick(record, 'sensors', 'items') ?? [], (item, index) => {
    if (!isRecord(item)) return null;
    const category = str(item, 'category', 'kind');
    if (category !== 'power' && category !== 'voltage') return null;
    const value = num(item, 'value');
    if (value === null) return null;
    return {
      id: str(item, 'id') ?? `aux-${index}`,
      label: str(item, 'name', 'label') ?? `Sensor ${index + 1}`,
      hardware: str(item, 'hardware'),
      category,
      value,
      unit: str(item, 'unit') ?? (category === 'power' ? 'W' : 'V'),
    };
  });

  // The contract publishes summary values separately from the sensor list.
  // Surface them as honest sensors when the detailed sample is absent.
  if (!sensors.some((sensor) => sensor.kind === 'cpu')) {
    const value = num(summary, 'cpu_package_c');
    if (value !== null) {
      sensors.unshift({ id: 'summary-cpu', label: 'CPU package', kind: 'cpu', temperatureC: value, criticalC: null });
    }
  }
  if (!sensors.some((sensor) => sensor.kind === 'gpu')) {
    const value = num(summary, 'gpu_c');
    if (value !== null) {
      sensors.unshift({ id: 'summary-gpu', label: 'GPU', kind: 'gpu', temperatureC: value, criticalC: null });
    }
  }

  return {
    sensors,
    auxSensors,
    fans,
    throttling: bool(cpuRecord, 'thermal_throttling') ?? bool(record, 'throttling'),
    lhmError: str(record, 'lhm_error'),
    lhmAvailable: readBoolean(record['lhm_available']) ?? undefined,
    lhmElevated: readBoolean(record['lhm_elevated']) ?? undefined,
  };
}

export function normalizeBattery(raw: unknown): BatterySample | null {
  if (raw === null || raw === undefined) return null;
  if (!isRecord(raw)) return null;
  if (readBoolean(raw['present']) === false) return null;
  const stateRaw = str(raw, 'charging_state', 'state', 'status');
  const state =
    stateRaw === 'charging' || stateRaw === 'discharging' || stateRaw === 'full'
      ? stateRaw
      : stateRaw === 'ac_idle' || stateRaw === 'not-charging'
        ? 'not-charging'
        : stateRaw === 'critical'
          ? 'discharging'
          : readBoolean(raw['charging']) === true
            ? 'charging'
            : 'unknown';
  const discharge = num(raw, 'discharge_rate_mw');
  const charge = num(raw, 'charge_rate_mw');
  const powerMw = discharge !== null && discharge > 0 ? discharge : charge;
  const designMwh = num(raw, 'design_capacity_mwh');
  const fullMwh = num(raw, 'full_charge_capacity_mwh');
  return {
    percent: num(raw, 'charge_percent', 'percent', 'level'),
    state,
    timeRemainingSeconds: num(raw, 'estimated_runtime_seconds', 'timeRemainingSeconds', 'timeRemaining'),
    healthPercent: num(raw, 'health_percent', 'healthPercent', 'health'),
    cycleCount: num(raw, 'cycle_count', 'cycleCount', 'cycles'),
    designCapacityWh: designMwh === null ? null : designMwh / 1000,
    fullCapacityWh: fullMwh === null ? null : fullMwh / 1000,
    powerDrawWatts: powerMw === null ? null : Math.abs(powerMw) / 1000,
    voltageVolts: (() => {
      const mv = num(raw, 'voltage_mv');
      return mv === null ? num(raw, 'voltageVolts', 'voltage') : mv / 1000;
    })(),
    name: str(raw, 'battery_name', 'name'),
    acConnected: bool(raw, 'ac_connected'),
  };
}

export function normalizeProcesses(raw: unknown): ProcessEntry[] {
  const source = isRecord(raw) && Array.isArray(raw['items']) ? raw['items'] : raw;
  return readArray(source, (item) => {
    if (!isRecord(item)) return null;
    const pid = num(item, 'pid', 'processId');
    if (pid === null) return null;
    const statusRaw = str(item, 'status');
    const status =
      statusRaw === 'running' || statusRaw === 'sleeping' || statusRaw === 'suspended' || statusRaw === 'stopped'
        ? statusRaw
        : 'unknown';
    const read = num(item, 'disk_read_bytes_per_sec');
    const write = num(item, 'disk_write_bytes_per_sec');
    const disk = read === null && write === null ? null : (read ?? 0) + (write ?? 0);
    return {
      pid,
      parentPid: num(item, 'ppid', 'parentPid'),
      name: str(item, 'name', 'process') ?? `Process ${pid}`,
      user: str(item, 'username', 'user', 'owner'),
      status,
      cpuPercent: num(item, 'cpu_percent', 'cpuPercent', 'cpu'),
      memoryBytes: num(item, 'memory_rss_bytes', 'memoryBytes', 'memory', 'workingSet'),
      diskBytesPerSecond: disk ?? num(item, 'diskBytesPerSecond', 'disk'),
      networkBytesPerSecond: num(item, 'networkBytesPerSecond', 'network'),
      threadCount: num(item, 'threads', 'threadCount'),
      startedAt: str(item, 'create_time_utc', 'startedAt', 'startTime'),
      startedEpoch: num(item, 'create_time_epoch', 'startedEpoch'),
      path: str(item, 'exe_path', 'path', 'executable'),
      isProtected: readBoolean(item['is_protected']) ?? false,
      protectionReason: str(item, 'protection_reason'),
    };
  });
}

function normalizeTimestamp(value: unknown): string {
  if (typeof value === 'string') {
    const time = Date.parse(value);
    if (!Number.isNaN(time)) return new Date(time).toISOString();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value > 1e12 ? value : value * 1000;
    return new Date(ms).toISOString();
  }
  return new Date().toISOString();
}

/**
 * Parse a full snapshot. Only the envelope is required; every block degrades
 * to an empty/unknown value instead of failing the whole frame.
 */
export function normalizeSnapshot(raw: unknown): TelemetrySnapshot {
  if (!isRecord(raw)) throw new ContractError('Snapshot is not an object');
  const record = isRecord(raw['data']) ? (raw['data'] as Raw) : raw;
  const timestamp = pick(record, 'timestamp_utc', 'timestamp', 'time', 'capturedAt');
  if (timestamp === undefined) throw new ContractError('Snapshot has no timestamp');
  const cpuRaw = pick(record, 'cpu');
  const memoryRaw = pick(record, 'memory', 'ram');
  const storageRaw = pick(record, 'storage', 'volumes', 'disks');
  const alertSummary = isRecord(record['alerts_summary']) ? record['alerts_summary'] : {};
  return {
    schemaVersion: str(record, 'schema_version', 'schemaVersion', 'version') ?? '1',
    timestamp: normalizeTimestamp(timestamp),
    sequence: num(record, 'sequence', 'seq', 'tick') ?? 0,
    freshness: ((): TelemetrySnapshot['freshness'] => {
      const value = str(record, 'freshness');
      return value === 'live' || value === 'stale' || value === 'degraded' || value === 'initializing' ? value : null;
    })(),
    host: normalizeHost(pick(record, 'host', 'system'), cpuRaw, memoryRaw, record),
    cpu: normalizeCpu(cpuRaw),
    gpu: normalizeGpu(pick(record, 'gpus', 'gpu', 'graphics')),
    memory: normalizeMemory(memoryRaw),
    storage: normalizeStorage(storageRaw),
    physicalDisks: normalizePhysicalDisks(storageRaw),
    storageTotals: normalizeStorageTotals(storageRaw),
    network: normalizeNetwork(pick(record, 'network')),
    thermal: normalizeThermal(pick(record, 'thermals', 'thermal', 'temperatures'), cpuRaw),
    battery: normalizeBattery(pick(record, 'battery', 'power')),
    processes: normalizeProcesses(pick(record, 'processes')),
    activeAlertCount: num(alertSummary, 'active_count'),
    criticalAlertCount: num(alertSummary, 'critical_count'),
  };
}

export function normalizeHistory(raw: unknown): HistoryResponse {
  if (!isRecord(raw)) throw new ContractError('History response is not an object');
  const points = readArray(raw['points'], (point) => {
    if (!isRecord(point)) return null;
    const rawTime = pick(point, 'timestamp_utc', 't', 'time', 'timestamp');
    const t =
      typeof rawTime === 'string'
        ? (() => {
            const parsed = Date.parse(rawTime);
            return Number.isNaN(parsed) ? null : parsed;
          })()
        : readNumber(rawTime);
    if (t === null) return null;
    const mapped: Record<string, number | null> = { t };
    for (const [key, value] of Object.entries(point)) {
      if (key === 'timestamp_utc' || key === 't' || key === 'time' || key === 'timestamp') continue;
      mapped[key] = readNumber(value);
    }
    return mapped as HistoryResponse['points'][number];
  });
  const aggregatesRaw = isRecord(raw['aggregates']) ? raw['aggregates'] : {};
  const aggregates: Record<string, HistoryAggregate> = {};
  for (const [key, value] of Object.entries(aggregatesRaw)) {
    if (!isRecord(value)) continue;
    aggregates[key] = {
      min: readNumber(value['min']),
      max: readNumber(value['max']),
      avg: readNumber(value['avg']),
      latest: readNumber(value['latest']),
      unit: readString(value['unit']) ?? '',
      peakAt: readString(value['peak_at_utc']),
    };
  }
  const resolution = readString(raw['resolution_used']) ?? '1s';
  return {
    from: normalizeTimestamp(pick(raw, 'from_utc', 'from')),
    to: normalizeTimestamp(pick(raw, 'to_utc', 'to')),
    resolution,
    retentionDays: readNumber(raw['retention_days']),
    aggregates,
    series: Object.keys(aggregates),
    points,
  };
}
