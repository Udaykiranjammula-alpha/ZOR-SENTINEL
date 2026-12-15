export interface ReleaseInfo {
  version: string;
  sizeLabel: string;
  sha256: string;
  downloadUrl: string;
  releaseUrl: string;
}

export const REPO_URL = 'https://github.com/Udaykiranjammula-alpha/ZOR-SENTINEL';

export const DEFAULT_RELEASE: ReleaseInfo = {
  version: 'v1.1.1',
  sizeLabel: '37.4 MB',
  sha256: '5207072bb1dc0aabf2d5aec1058009714c896f1818f46db3dd156a1a9c712f36',
  downloadUrl: `${REPO_URL}/releases/download/v1.1.1/ZOR-Sentinel-Portable-win64.zip`,
  releaseUrl: `${REPO_URL}/releases/tag/v1.1.1`,
};

export type SubsystemId = 'cpu' | 'gpu' | 'nvme' | 'thermals' | 'network' | 'shield';
export type SentinelMode = 'overview' | 'compute' | 'thermal' | 'storage' | 'security';
export type ScreenGroup = 'Overview' | 'Hardware' | 'Activity' | 'Operations';

export interface ActChapterSpec {
  id: string;
  code: string;
  label: string;
  kickerTag: string;
}

export const ACT_CHAPTERS: ActChapterSpec[] = [
  { id: 'top', code: '00', label: 'Hero', kickerTag: 'WIN32 · PDH' },
  { id: 'architecture', code: '01', label: 'Architecture', kickerTag: '0.468% IDLE CPU' },
  { id: 'gallery', code: '02', label: '15 Screens', kickerTag: 'LIGHT & DARK' },
  { id: 'telemetry', code: '03', label: 'Subsystem Atlas', kickerTag: '6 COLLECTORS' },
  { id: 'security', code: '04', label: 'Shield', kickerTag: '127.0.0.1' },
  { id: 'download', code: '05', label: 'Release Vault', kickerTag: 'PORTABLE X64' },
];

export interface SubsystemSpec {
  id: SubsystemId;
  code: string;
  title: string;
  layerLabel: string;
  latency: string;
  apis: string[];
  summary: string;
  verifiedFinding: string;
  mode: SentinelMode;
  accentHex: string;
  focusYaw: number;
  focusPitch: number;
  focusDistance: number;
}

export const SUBSYSTEM_SPECS: Record<SubsystemId, SubsystemSpec> = {
  cpu: {
    id: 'cpu',
    code: '01 · CPU',
    title: 'Multi-Core Silicon & PDH Boost Engine',
    layerLabel: 'Layer 2 · 16-Core Compute Die Array',
    latency: '0.5 ms steady tick',
    apis: ['psutil (private deltas)', 'PDH % Processor Utility', 'WMI Win32_Processor'],
    summary:
      'Instance-private cpu_times deltas eliminate shared-state 100% spikes, paired with Windows PDH normalized boost frequencies up to 500% for Intel Core Ultra and AMD Ryzen mobile CPUs.',
    verifiedFinding:
      'Verified on AMD Ryzen 7 7435HS (8C/16T): matches Task Manager normalized clock (2728–2945 MHz) with zero interval artifacts.',
    mode: 'compute',
    accentHex: '#38bdf8',
    focusYaw: 0.42,
    focusPitch: 0.68,
    focusDistance: 5.9,
  },
  gpu: {
    id: 'gpu',
    code: '02 · GPU',
    title: 'Hybrid iGPU / dGPU & Per-PID VRAM',
    layerLabel: 'Layer 2 · Discrete GPU + GDDR6 Package',
    latency: '4.1 ms steady tick',
    apis: ['dxgi.dll + AdapterLuid', 'NVML (nvidia-ml-py)', 'cfgmgr32 D3cold', 'PDH GPU Process Memory'],
    summary:
      'Enumerates Intel, AMD, and NVIDIA adapters with 64-bit Registry VRAM, inspects cfgmgr32 D3 power state first so sleeping Optimus dGPUs remain asleep, and maps WDDM per-PID VRAM.',
    verifiedFinding:
      'Verified on RTX 3050 Laptop GPU (Driver 595.79): Dynamic Boost enforced power limit (55–71.1 W) and 25/25 active per-PID VRAM mappings match PDH.',
    mode: 'compute',
    accentHex: '#0a84ff',
    focusYaw: -0.62,
    focusPitch: 0.56,
    focusDistance: 6.0,
  },
  nvme: {
    id: 'nvme',
    code: '03 · NVMe',
    title: 'Non-Admin IOCTL Storage & Volume Telemetry',
    layerLabel: 'Layer 1 · M.2 2280 NVMe SSD & Controller',
    latency: '3.2 ms cached inventory',
    apis: ['IOCTL_STORAGE_QUERY_PROPERTY (Prop 51)', 'MSFT_PhysicalDisk', 'PDH LogicalDisk'],
    summary:
      'Queries non-admin NVMe thermal sensors via Storage Query Property 51, decodes Windows 11 ASCII drive letters, surfaces real IOPS/throughput, and filters virtual/unready optical mounts.',
    verifiedFinding:
      'Verified on Micron 512 GB NVMe: 96.1 MiB/s unbuffered vs RAM page cache separation, plus honest smart_available: false when non-elevated WBEM denies SMART.',
    mode: 'storage',
    accentHex: '#a78bfa',
    focusYaw: 0.96,
    focusPitch: 0.52,
    focusDistance: 6.1,
  },
  thermals: {
    id: 'thermals',
    code: '04 · THERMALS',
    title: 'Copper Vapor Chamber & LHM v0.9.6 Bridge',
    layerLabel: 'Layer 3 · Heatpipes, Fin Stack & Axial Fan',
    latency: '88.9 ms steady · 0.043% CLR CPU',
    apis: ['ZorSensorBridge.exe (.NET 4.0)', 'LibreHardwareMonitor v0.9.6', 'ACPI ThermalZone'],
    summary:
      'Out-of-process x64 C# bridge isolates .NET hardware polling from FastAPI. Pairs GPU, ACPI ThermalZone, and NVMe temperatures while disclosing Ring0/HVCI restrictions honestly as —.',
    verifiedFinding:
      'Discovers 83 live sensors (47 active non-admin, 36 cleanly gated with requires_admin: true) at 0.043% average CPU overhead.',
    mode: 'thermal',
    accentHex: '#f59e0b',
    focusYaw: -1.18,
    focusPitch: 0.44,
    focusDistance: 6.2,
  },
  network: {
    id: 'network',
    code: '05 · WLAN & POWER',
    title: 'Native WLAN, TCP/UDP Sockets & Dual Battery',
    layerLabel: 'Layer 1 · RF Transceiver & Li-Ion Pack',
    latency: '26.7 ms net · 0.8 ms battery',
    apis: ['wlanapi.dll', 'SetupAPI + Battery IOCTL', 'WMI BatteryCycleCount', 'TCP/UDP Socket Table'],
    summary:
      'Reads native Wi-Fi signal quality and link speed, strips Windows INT64_MAX disconnected sentinels, enumerates live process sockets, and queries multi-battery health via DeviceIoControl.',
    verifiedFinding:
      'Matches powercfg /batteryreport bit-for-bit (48,001 mWh design / 37,104 mWh full charge) and flags firmware-omitted cycle counts honestly as null.',
    mode: 'overview',
    accentHex: '#2dd4bf',
    focusYaw: -2.25,
    focusPitch: 0.54,
    focusDistance: 6.3,
  },
  shield: {
    id: 'shield',
    code: '06 · SHIELD',
    title: 'Local-First 127.0.0.1 & Tailscale Security Core',
    layerLabel: 'Layer 4 · Concentric Telemetry Shield Rings',
    latency: 'Argon2id + 60s Challenge Gate',
    apis: ['127.0.0.1 Loopback Bind', 'Argon2id + HttpOnly Cookies', 'X-CSRF-Token', 'Tailscale *.ts.net'],
    summary:
      'Strictly bound to localhost with Argon2id auth, SHA-256 session digests in SQLite WAL, 60-second destructive command challenges, PID create_time verification, and optional Tailscale HTTPS.',
    verifiedFinding:
      'Zero external cloud uploads, zero AI/LLMs, 429 login rate limiting, protected OS process blocking (403), and immutable SQLite audit_log.',
    mode: 'security',
    accentHex: '#32d74b',
    focusYaw: 0.68,
    focusPitch: 0.38,
    focusDistance: 7.4,
  },
};

export interface FeatureSpec {
  id: SubsystemId;
  icon: 'cpu' | 'gpu' | 'thermals' | 'storage' | 'network' | 'shield';
  title: string;
  tag: string;
  detail: string;
}

export const CORE_FEATURES: FeatureSpec[] = [
  {
    id: 'cpu',
    icon: 'cpu',
    title: 'True CPU & Per-Core Telemetry',
    tag: '0.5 ms steady · PDH + psutil',
    detail:
      'Instance-private psutil counter deltas prevent 100% interval artifacts, paired with Windows PDH boost ratios up to 500% for modern Intel Core Ultra and AMD Ryzen mobile chips.',
  },
  {
    id: 'gpu',
    icon: 'gpu',
    title: 'Hybrid iGPU & Discrete GPU Awareness',
    tag: '4.1 ms steady · DXGI + NVML',
    detail:
      'Enumerates Intel, AMD, and NVIDIA adapters via dxgi.dll + PDH LUIDs and NVML. Inspects cfgmgr32 D3 power state first so sleeping Optimus dGPUs stay asleep on battery.',
  },
  {
    id: 'thermals',
    icon: 'thermals',
    title: 'Honest Multi-Source Thermals',
    tag: '0.043% CLR CPU · LHM v0.9.6',
    detail:
      'Isolated LibreHardwareMonitor v0.9.6 .NET bridge paired with non-admin ACPI ThermalZone and NVMe IOCTL sensors. Ring0/HVCI unavailability is clearly disclosed as —, never faked.',
  },
  {
    id: 'nvme',
    icon: 'storage',
    title: 'NVMe IOCTL, SMART & Clean Volumes',
    tag: '3.2 ms cached · Prop 51 IOCTL',
    detail:
      'Queries non-admin IOCTL_STORAGE_QUERY_PROPERTY (Prop 51) disk temperatures, MSFT_PhysicalDisk health, LogicalDisk IOPS/throughput, and hides virtual/unready optical mounts by default.',
  },
  {
    id: 'network',
    icon: 'network',
    title: 'Native WLAN, Connections & Dual Battery',
    tag: '0.8 ms battery IOCTL · wlanapi',
    detail:
      'Reads Wi-Fi signal quality and link speed via wlanapi.dll, live TCP/UDP process sockets, multi-battery SetupAPI/IOCTL pack aggregation, and WMI cycle-count fallback.',
  },
  {
    id: 'shield',
    icon: 'shield',
    title: 'Local-First Security & Zero AI Bloat',
    tag: '127.0.0.1 · Argon2id + SQLite WAL',
    detail:
      'Binds strictly to 127.0.0.1 with Argon2id auth, HttpOnly cookies, CSRF tokens, 60s destructive command challenges, PID create_time verification, SQLite WAL retention, and optional Tailscale.',
  },
];

export type WorkloadPresetId = 'idle' | 'compute' | 'thermal' | 'battery';

export interface WorkloadPreset {
  id: WorkloadPresetId;
  label: string;
  badge: string;
  mode: SentinelMode;
  cpuPercent: number;
  cpuClockMhz: number;
  gpuPercent: number;
  gpuTempC: number;
  gpuPowerW: number;
  nvmeTempC: number;
  fanRpmRatio: number;
  dgpuSleep: boolean;
  coreSpread: number[];
  note: string;
}

export const TELEMETRY_PRESETS: Record<WorkloadPresetId, WorkloadPreset> = {
  idle: {
    id: 'idle',
    label: 'Nominal Idle',
    badge: 'Measured 0.468% ZOR CPU',
    mode: 'overview',
    cpuPercent: 4,
    cpuClockMhz: 2420,
    gpuPercent: 3,
    gpuTempC: 52,
    gpuPowerW: 4.0,
    nvmeTempC: 40,
    fanRpmRatio: 0.18,
    dgpuSleep: false,
    coreSpread: [3, 6, 4, 14, 2, 3, 2, 4, 3, 4, 5, 11, 2, 3, 2, 3],
    note: '1s fast loop finishes in ~34.8 ms (<3.5% wall budget); ZOR backend + sensor bridge draw just 0.468% combined CPU.',
  },
  compute: {
    id: 'compute',
    label: 'Compute Burst',
    badge: '16-Thread PDH Boost Active',
    mode: 'compute',
    cpuPercent: 68,
    cpuClockMhz: 3850,
    gpuPercent: 28,
    gpuTempC: 64,
    gpuPowerW: 26.4,
    nvmeTempC: 44,
    fanRpmRatio: 0.58,
    dgpuSleep: false,
    coreSpread: [82, 74, 69, 91, 63, 71, 58, 77, 65, 68, 72, 86, 54, 61, 59, 66],
    note: 'Per-core PDH boost ratios track high multi-thread saturation without 100% interval artifacts; bulk NtQuerySystemInformation scans ~317 procs in 15.0 ms.',
  },
  thermal: {
    id: 'thermal',
    label: 'Thermal Stress',
    badge: 'Dynamic Boost 59.8 W · Vapor Active',
    mode: 'thermal',
    cpuPercent: 84,
    cpuClockMhz: 3620,
    gpuPercent: 92,
    gpuTempC: 79,
    gpuPowerW: 59.8,
    nvmeTempC: 51,
    fanRpmRatio: 0.96,
    dgpuSleep: false,
    coreSpread: [89, 84, 88, 95, 79, 85, 82, 91, 83, 86, 80, 92, 78, 81, 84, 87],
    note: 'Copper heatpipes and axial cooling ramp cleanly while LHM v0.9.6 + ACPI ThermalZone + NVMe Prop 51 track thermal margin without Ring0 assumptions.',
  },
  battery: {
    id: 'battery',
    label: 'Battery / D3cold',
    badge: 'cfgmgr32 Zero-Wake Guard',
    mode: 'storage',
    cpuPercent: 9,
    cpuClockMhz: 1850,
    gpuPercent: 0,
    gpuTempC: 43,
    gpuPowerW: 0.0,
    nvmeTempC: 37,
    fanRpmRatio: 0.06,
    dgpuSleep: true,
    coreSpread: [12, 18, 7, 14, 5, 9, 6, 8, 8, 11, 6, 15, 4, 7, 5, 9],
    note: 'Checks cfgmgr32 D3cold state prior to NVML/DXGI queries so sleeping Optimus discrete GPUs stay completely powered down on battery.',
  },
};

export interface BenchmarkMetric {
  label: string;
  value: string;
  sublabel: string;
  detail: string;
}

export const BENCHMARK_METRICS: BenchmarkMetric[] = [
  {
    label: '1s Fast Loop Budget',
    value: '~34.8 ms',
    sublabel: '< 3.5% of 1000 ms tick',
    detail: 'Sequential CPU (0.5 ms), Memory (0.3 ms), GPU (4.1 ms), Storage (3.2 ms), and Network (26.7 ms) with zero timeouts.',
  },
  {
    label: 'Combined Idle CPU',
    value: '0.468%',
    sublabel: '0.424% Python + 0.043% LHM',
    detail: 'Measured over 20.25s with live 1s WebSocket streaming (22/22 frames delivered, 0 dropped).',
  },
  {
    label: 'Backend Footprint',
    value: '99.22 MB',
    sublabel: '76.16 MB private bytes',
    detail: 'FastAPI + Uvicorn Working Set on Python 3.12.5; ~850–1,250x faster process scan via bulk NtQuerySystemInformation.',
  },
  {
    label: '30-Day SQLite WAL',
    value: '8.54 MB',
    sublabel: '103,680 aggregate rows',
    detail: '30d 1m + 7d 10s downsampled history checkpoints cleanly; 24-hour query (1,440 points) returns in 31.68 ms.',
  },
];

export interface ScreenshotSpec {
  src: string;
  title: string;
  subtitle: string;
  badge: string;
}

export const SCREENSHOTS: ScreenshotSpec[] = [
  {
    src: './assets/overview.png',
    title: 'Overview',
    subtitle: 'Clickable KPIs, 16-core bars, volumes, top processes & sensors',
    badge: 'Light · 1s Live',
  },
  {
    src: './assets/graphics.png',
    title: 'Graphics',
    subtitle: 'NVML + PDH dedicated/shared VRAM, clocks & per-PID VRAM',
    badge: 'Light · RTX 3050',
  },
  {
    src: './assets/thermals.png',
    title: 'Thermals',
    subtitle: 'Active GPU/ACPI/NVMe gauges with honest Ring0 disclosure',
    badge: 'Light · LHM v0.9.6',
  },
  {
    src: './assets/settings-dark.png',
    title: 'Settings (Dark)',
    subtitle: 'Light/Dark theme, auth session, SQLite retention & polling cadence',
    badge: 'Dark · Auth & WAL',
  },
];

export interface AppScreenSpec {
  name: string;
  route: string;
  group: ScreenGroup;
  scope: string;
  apis: string;
}

export const APP_SCREENS: AppScreenSpec[] = [
  { name: 'Overview', route: '#/', group: 'Overview', scope: 'Summary KPIs, 16-core bars, volumes & quick drilldown', apis: '1s WebSocket Stream + All Collectors' },
  { name: 'Processor', route: '#/processor', group: 'Hardware', scope: 'Per-core live history, boost clocks, context switches & interrupts', apis: 'psutil private deltas + PDH % Processor Utility' },
  { name: 'Graphics', route: '#/graphics', group: 'Hardware', scope: 'iGPU | dGPU switcher, P0–P8 states, VRAM & per-PID GPU processes', apis: 'DXGI + NVML + cfgmgr32 + PDH Dedicated VRAM' },
  { name: 'Memory', route: '#/memory', group: 'Hardware', scope: 'Physical, commit, cached breakdown & per-DIMM SMBIOS MT/s slots', apis: 'GlobalMemoryStatusEx + GetPerformanceInfo + WMI' },
  { name: 'Storage', route: '#/storage', group: 'Hardware', scope: 'MSFT_PhysicalDisk health, per-volume IOPS, throughput & NVMe °C', apis: 'IOCTL Prop 51 + PDH LogicalDisk + WMI' },
  { name: 'Network', route: '#/network', group: 'Hardware', scope: 'Active/All adapter filter, Wi-Fi signal strength & live TCP/UDP sockets', apis: 'wlanapi.dll + psutil + net_connections' },
  { name: 'Thermals', route: '#/thermals', group: 'Hardware', scope: 'Multi-source temperatures, voltages, power & honest unavailable states', apis: 'ZorSensorBridge.exe (LHM v0.9.6) + ACPI TZ' },
  { name: 'Battery', route: '#/battery', group: 'Hardware', scope: 'Dual-battery capacity, wear %, voltage & 0–100% charge plot', apis: 'SetupAPI + win32_native Battery IOCTL + WMI' },
  { name: 'Processes', route: '#/processes', group: 'Activity', scope: 'PID search, CPU/RAM/VRAM footprint & guarded end-process', apis: 'Bulk NtQuerySystemInformation + create_time guard' },
  { name: 'Services', route: '#/services', group: 'Activity', scope: 'Read-only Windows service state, start mode & binary path list', apis: 'Win32 Service Control Manager query' },
  { name: 'Startup', route: '#/startup', group: 'Activity', scope: 'Registry Run/RunOnce & shell startup inventory inspection', apis: 'HKCU/HKLM Run Keys + Startup folders' },
  { name: 'Analytics', route: '#/analytics', group: 'Activity', scope: 'Downsampled 10s/1m SQLite history charts & formula-safe CSV export', apis: 'SQLite WAL (telemetry_10s / telemetry_1m)' },
  { name: 'Alerts', route: '#/alerts', group: 'Operations', scope: 'Deterministic threshold rules with hysteresis, cooldown & browser rules', apis: 'diagnostics.py rule engine (Zero AI)' },
  { name: 'Remote', route: '#/remote', group: 'Operations', scope: '2-step 60s challenge power control & immutable SQLite audit log', apis: 'POST /commands/challenge + audit_log' },
  { name: 'Settings', route: '#/settings', group: 'Operations', scope: 'Argon2id sign-in, System/Light/Dark themes, origins & poll cadences', apis: 'Auth API + zor.ui.v1 + config WAL' },
];

export interface SecurityPillar {
  title: string;
  badge: string;
  detail: string;
}

export const SECURITY_PILLARS: SecurityPillar[] = [
  {
    title: 'Loopback + Argon2id Auth',
    badge: '127.0.0.1 Only',
    detail:
      'Binds strictly to loopback with first-run setup (10–128 char password), Argon2id hashing, SHA-256 session digests in SQLite, HttpOnly SameSite=Lax cookies, and 30s single-use WebSocket tickets.',
  },
  {
    title: 'CSRF, Challenge Gate & PID Guard',
    badge: '60s Single-Use',
    detail:
      'Mandatory X-CSRF-Token on cookie mutations, 429 login rate limiting, 60s single-use challenges for process end & shutdown/reboot, PID create_time reuse protection, and protected OS process blocking (403).',
  },
  {
    title: 'Private Tailscale HTTPS',
    badge: 'https://*.ts.net',
    detail:
      'Proxy privately inside your own Tailnet via tailscale serve --bg http://127.0.0.1:8765. origins.py validates matching *.ts.net Host headers automatically—zero public internet exposure.',
  },
  {
    title: 'Zero-Dependency Portable ZIP',
    badge: '37.4 MB Standalone',
    detail:
      'Bundles embeddable Python 3.12.5, pinned win_amd64 wheels, pre-built React 19 UI, ZorSensorBridge.exe, and ZorTray.exe. Runs cleanly from folders with spaces—zero Python or Node installs needed.',
  },
];

export const QUICKSTART_TABS: Record<'portable' | 'source' | 'tailscale', { label: string; code: string }> = {
  portable: {
    label: 'Portable ZIP (No Python/Node Needed)',
    code: `# 1. Download ZOR-Sentinel-Portable-win64.zip from Releases
# 2. Extract to any folder (supports spaces & any drive letter)
# 3. Verify SHA-256 checksum (optional):
Get-FileHash .\\ZOR-Sentinel-Portable-win64.zip -Algorithm SHA256

# 4. Launch native desktop window + Windows system tray:
.\\ZOR-Sentinel-Desktop.cmd

# Or open in your default browser at http://127.0.0.1:8765/:
.\\ZOR-Sentinel.cmd`,
  },
  source: {
    label: 'Run From GitHub Source',
    code: `git clone https://github.com/Udaykiranjammula-alpha/ZOR-SENTINEL.git
cd ZOR-SENTINEL

# Installs Python 3.12 venv, builds ZorSensorBridge.exe & ZorTray.exe, builds UI:
.\\SETUP-ZOR.ps1

# Start unified backend + native tray desktop window:
.\\START-ZOR.ps1 -App

# Build standalone portable ZIP for sharing:
.\\scripts\\build_portable.ps1 -Zip`,
  },
  tailscale: {
    label: 'Private Tailscale Mobile Access',
    code: `# ZOR Sentinel stays strictly bound to 127.0.0.1:8765 (never public internet).
# Publish over private HTTPS to your own Tailnet devices:
tailscale serve --bg http://127.0.0.1:8765

# Backend origins.py validates matching https://*.ts.net Host headers automatically.
# Frontend resolves window.location.origin so phones/tablets connect seamlessly.`,
  },
};
