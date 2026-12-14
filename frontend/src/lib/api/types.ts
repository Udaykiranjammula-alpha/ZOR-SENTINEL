/**
 * ZOR Sentinel — frontend domain types.
 *
 * The native agent (backend/) sends the documented wire contract in
 * shared/api-contract.md (snake_case). The normalizer in ./normalize.ts maps
 * that contract onto these camelCase domain objects. A measurement that is
 * missing stays `null`; it is never replaced with zero.
 */

export type IsoTimestamp = string;

/** A measurement that may be missing. `null` is "unavailable", never zero. */
export type Reading = number | null;

export interface HostInfo {
  hostname: string;
  os: string;
  osVersion: string | null;
  arch: string;
  uptimeSeconds: Reading;
  bootTime: IsoTimestamp | null;
  cpuModel: string | null;
  physicalCores: Reading;
  logicalCores: Reading;
  totalMemoryBytes: Reading;
  agentVersion: string | null;
}

export interface CpuSample {
  usagePercent: Reading;
  userPercent: Reading;
  systemPercent: Reading;
  idlePercent: Reading;
  speedMhz: Reading;
  processCount: Reading;
  threadCount: Reading;
  handleCount: Reading;
  perCore: Array<{ index: number; usagePercent: Reading; speedMhz: Reading }>;
}

export interface GpuProcessUsage {
  pid: number;
  name: string | null;
  usedVramBytes: Reading;
  type: string | null;
}

export interface GpuAdapter {
  id: string;
  name: string;
  vendor: string | null;
  driverVersion: string | null;
  utilizationPercent: Reading;
  memoryUsedBytes: Reading;
  memoryTotalBytes: Reading;
  temperatureC: Reading;
  coreClockMhz: Reading;
  memoryClockMhz?: Reading;
  powerDrawWatts?: Reading;
  powerLimitWatts?: Reading;
  fanRpm: Reading;
  fanPercent?: Reading;
  powerState?: string | null;
  pstate?: string | null;
  utilization3dPercent?: Reading;
  videoDecodePercent?: Reading;
  videoEncodePercent?: Reading;
  sharedMemoryUsedBytes?: Reading;
  dedicated: boolean;
  processes?: GpuProcessUsage[];
}

export interface PhysicalDiskInfo {
  diskId: string;
  model: string;
  mediaType: string;
  busType: string | null;
  sizeBytes: Reading;
  readBytesPerSecond: Reading;
  writeBytesPerSecond: Reading;
  readIops: Reading;
  writeIops: Reading;
  activeTimePercent: Reading;
  temperatureC: Reading;
  healthStatus: 'healthy' | 'warning' | 'unhealthy' | 'unavailable';
  smartAvailable: boolean;
  driveLetters: string[];
}

export interface GpuSample {
  adapters: GpuAdapter[];
}

export interface MemoryModuleInfo {
  slot: string | null;
  manufacturer: string | null;
  capacityBytes: Reading;
  configuredSpeedMts: Reading;
  formFactor: string | null;
}

export interface MemorySample {
  totalBytes: Reading;
  usedBytes: Reading;
  availableBytes: Reading;
  cachedBytes: Reading;
  committedBytes: Reading;
  commitLimitBytes?: Reading;
  swapTotalBytes: Reading;
  swapUsedBytes: Reading;
  pressurePercent: Reading;
  configuredSpeedMts?: Reading;
  ratedSpeedMts?: Reading;
  modules?: MemoryModuleInfo[];
}

export interface StorageVolume {
  id: string;
  label: string;
  mount: string;
  fsType: string | null;
  totalBytes: Reading;
  freeBytes: Reading;
  readBytesPerSecond: Reading;
  writeBytesPerSecond: Reading;
  temperatureC: Reading;
  healthPercent: Reading;
  healthStatus?: 'healthy' | 'warning' | 'unhealthy' | 'unavailable' | null;
  driveType?: string | null;
  isSystem: boolean;
}

/** Aggregate disk throughput reported by the agent (not per volume). */
export interface StorageTotals {
  readBytesPerSecond: Reading;
  writeBytesPerSecond: Reading;
}

export interface NetworkInterface {
  id: string;
  name: string;
  kind: 'ethernet' | 'wifi' | 'loopback' | 'virtual' | 'unknown';
  connected: boolean;
  ipv4: string | null;
  linkSpeedMbps: Reading;
  receivedBytesPerSecond: Reading;
  sentBytesPerSecond: Reading;
  totalReceivedBytes: Reading;
  totalSentBytes: Reading;
  signalQualityPercent: Reading;
}

export interface NetworkConnection {
  protocol: 'tcp' | 'udp';
  localAddress: string;
  localPort: number;
  remoteAddress: string | null;
  remotePort: number | null;
  state: string | null;
  pid: number | null;
  processName: string | null;
}

export interface NetworkSample {
  interfaces: NetworkInterface[];
  latencyMs: Reading;
  packetLossPercent: Reading;
}

export type ThermalKind = 'cpu' | 'gpu' | 'board' | 'battery' | 'storage' | 'ambient' | 'other';

export interface ThermalSensor {
  id: string;
  label: string;
  kind: ThermalKind;
  temperatureC: Reading;
  criticalC: Reading;
}

export interface FanReading {
  id: string;
  label: string;
  rpm: Reading;
  maxRpm: Reading;
  percent: Reading;
}

export interface PowerVoltageSensor {
  id: string;
  label: string;
  hardware: string | null;
  category: 'power' | 'voltage';
  value: number;
  unit: string;
}

export interface ThermalSample {
  sensors: ThermalSensor[];
  auxSensors?: PowerVoltageSensor[];
  fans: FanReading[];
  throttling: boolean | null;
  lhmError?: string | null;
  lhmAvailable?: boolean;
  lhmElevated?: boolean;
}

export type BatteryState = 'charging' | 'discharging' | 'full' | 'not-charging' | 'unknown';

export interface BatterySample {
  percent: Reading;
  state: BatteryState;
  timeRemainingSeconds: Reading;
  healthPercent: Reading;
  cycleCount: Reading;
  designCapacityWh: Reading;
  fullCapacityWh: Reading;
  powerDrawWatts: Reading;
  voltageVolts: Reading;
  name: string | null;
  acConnected: boolean | null;
}

export type ProcessStatus = 'running' | 'sleeping' | 'suspended' | 'stopped' | 'unknown';

export interface ProcessEntry {
  pid: number;
  parentPid: number | null;
  name: string;
  user: string | null;
  status: ProcessStatus;
  cpuPercent: Reading;
  memoryBytes: Reading;
  diskBytesPerSecond: Reading;
  networkBytesPerSecond: Reading;
  threadCount: Reading;
  startedAt: IsoTimestamp | null;
  /** Epoch seconds, used to verify a process identity before termination. */
  startedEpoch: Reading;
  path: string | null;
  isProtected: boolean;
  protectionReason: string | null;
}

export interface ServiceEntry {
  name: string;
  displayName: string;
  status: 'running' | 'stopped' | 'paused' | 'starting' | 'unknown';
  startType: 'automatic' | 'manual' | 'disabled' | 'boot' | 'system' | 'unknown';
  pid: number | null;
  account: string | null;
  description: string | null;
}

export interface StartupEntry {
  id: string;
  name: string;
  command: string | null;
  location: string | null;
  publisher: string | null;
  enabled: boolean;
  scope: 'user' | 'machine' | 'unknown';
}

export type AlertSeverity = 'critical' | 'warning' | 'info';
export type AlertState = 'active' | 'acknowledged' | 'resolved';

export interface AlertEntry {
  id: string;
  ruleId: string | null;
  severity: AlertSeverity;
  state: AlertState;
  source: string;
  title: string;
  detail: string | null;
  metricName: string | null;
  currentValue: Reading;
  thresholdValue: Reading;
  unit: string | null;
  createdAt: IsoTimestamp;
  acknowledged: boolean;
}

export interface TelemetrySnapshot {
  schemaVersion: string;
  timestamp: IsoTimestamp;
  sequence: number;
  freshness: 'live' | 'stale' | 'degraded' | 'initializing' | null;
  host: HostInfo;
  cpu: CpuSample;
  gpu: GpuSample | null;
  memory: MemorySample;
  storage: StorageVolume[];
  physicalDisks?: PhysicalDiskInfo[];
  storageTotals: StorageTotals | null;
  network: NetworkSample;
  thermal: ThermalSample;
  battery: BatterySample | null;
  processes: ProcessEntry[];
  activeAlertCount: number | null;
  criticalAlertCount: number | null;
}

export interface AuditEntry {
  id: number;
  timestamp: IsoTimestamp;
  actor: string | null;
  clientIp: string | null;
  action: string;
  target: string | null;
  outcome: 'success' | 'denied' | 'failed';
  details: Record<string, unknown>;
}

export interface SystemInfo {
  hostname: string | null;
  os: string | null;
  osVersion: string | null;
  arch: string | null;
  uptimeSeconds: Reading;
  bootTime: IsoTimestamp | null;
  cpuModel: string | null;
  physicalCores: Reading;
  logicalCores: Reading;
  maxClockMhz: Reading;
  totalMemoryBytes: Reading;
  ratedSpeedMts: Reading;
  configuredSpeedMts: Reading;
  powerSource: string | null;
}

export interface CapabilityFeature {
  supported: boolean;
  status: 'available' | 'partial' | 'unavailable' | string;
  source: string | null;
  requiresAdmin: boolean;
  reason: string | null;
}

export interface Capabilities {
  platform: string;
  elevated: boolean;
  features: Record<string, CapabilityFeature>;
}

export interface HealthInfo {
  status: 'ok' | 'degraded' | 'error';
  service: string | null;
  version: string | null;
  hostname: string | null;
  collectorsReady: boolean;
  authInitialized: boolean;
  freshness: string | null;
}

export interface AuthStatus {
  initialized: boolean;
  authenticated: boolean;
  setupAllowed: boolean;
  username: string | null;
}

export interface AuthSession {
  accessToken: string;
  csrfToken: string | null;
  expiresAt: IsoTimestamp | null;
  username: string | null;
}

export interface HistoryPoint {
  t: number;
  [series: string]: number | null;
}

export interface HistoryAggregate {
  min: Reading;
  max: Reading;
  avg: Reading;
  latest: Reading;
  unit: string;
  peakAt: IsoTimestamp | null;
}

export interface HistoryResponse {
  from: IsoTimestamp;
  to: IsoTimestamp;
  resolution: string;
  retentionDays: number | null;
  aggregates: Record<string, HistoryAggregate>;
  series: string[];
  points: HistoryPoint[];
}

export interface CommandChallenge {
  token: string;
  action: string;
  target: Record<string, unknown>;
  expiresAt: IsoTimestamp | null;
  ttlSeconds: number;
  warning: string;
}

export interface UserSettings {
  retentionDays: number | null;
  fastIntervalMs: number | null;
  processesIntervalMs: number | null;
  batteryIntervalMs: number | null;
  alertRules: Record<string, unknown>;
}

/** WebSocket envelope. */
export type TelemetryMessage =
  | { type: 'snapshot'; payload: TelemetrySnapshot }
  | { type: 'alert'; payload: AlertEntry }
  | { type: 'hello'; payload: { serverTime: IsoTimestamp; intervalMs: number } }
  | { type: 'error'; payload: { code: string; message: string } };
