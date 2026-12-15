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

export interface FeatureSpec {
  icon: 'cpu' | 'gpu' | 'thermals' | 'storage' | 'network' | 'shield';
  title: string;
  detail: string;
}

export const CORE_FEATURES: FeatureSpec[] = [
  {
    icon: 'cpu',
    title: 'True CPU & Per-Core Telemetry',
    detail:
      'Instance-private psutil counter deltas prevent 100% interval artifacts, paired with Windows PDH boost ratios up to 500% for modern Intel Core Ultra and AMD Ryzen mobile chips.',
  },
  {
    icon: 'gpu',
    title: 'Hybrid iGPU & Discrete GPU Awareness',
    detail:
      'Enumerates Intel, AMD, and NVIDIA adapters via dxgi.dll + PDH LUIDs and NVML. Inspects cfgmgr32 D3 power state first so sleeping Optimus dGPUs stay asleep on battery.',
  },
  {
    icon: 'thermals',
    title: 'Honest Multi-Source Thermals',
    detail:
      'Isolated LibreHardwareMonitor v0.9.6 .NET bridge paired with non-admin ACPI ThermalZone and NVMe IOCTL sensors. Ring0/HVCI unavailability is clearly disclosed as —, never faked.',
  },
  {
    icon: 'storage',
    title: 'NVMe IOCTL, SMART & Clean Volumes',
    detail:
      'Queries non-admin IOCTL_STORAGE_QUERY_PROPERTY (Prop 51) disk temperatures, MSFT_PhysicalDisk health, LogicalDisk IOPS/throughput, and hides virtual/unready optical mounts by default.',
  },
  {
    icon: 'network',
    title: 'Native WLAN, Connections & Dual Battery',
    detail:
      'Reads Wi-Fi signal quality and link speed via wlanapi.dll, live TCP/UDP process sockets, multi-battery SetupAPI/IOCTL pack aggregation, and WMI cycle-count fallback.',
  },
  {
    icon: 'shield',
    title: 'Local-First Security & Zero AI Bloat',
    detail:
      'Binds strictly to 127.0.0.1 with Argon2id auth, HttpOnly cookies, CSRF tokens, 60s destructive command challenges, PID create_time verification, SQLite WAL retention, and optional Tailscale.',
  },
];

export interface ScreenshotSpec {
  src: string;
  title: string;
  subtitle: string;
}

export const SCREENSHOTS: ScreenshotSpec[] = [
  {
    src: './assets/overview.png',
    title: 'Overview',
    subtitle: 'Clickable KPIs, 16-core bars, volumes, top processes & sensors',
  },
  {
    src: './assets/graphics.png',
    title: 'Graphics',
    subtitle: 'NVML + PDH dedicated/shared VRAM, clocks & per-PID VRAM',
  },
  {
    src: './assets/thermals.png',
    title: 'Thermals',
    subtitle: 'Active GPU/ACPI/NVMe gauges with honest Ring0 disclosure',
  },
  {
    src: './assets/settings-dark.png',
    title: 'Settings (Dark)',
    subtitle: 'Light/Dark theme, auth session, SQLite retention & polling cadence',
  },
];

export const APP_SCREENS: Array<{ name: string; scope: string }> = [
  { name: 'Overview', scope: 'Summary KPIs & quick drilldown' },
  { name: 'Processor', scope: 'Per-core history & clocks' },
  { name: 'Graphics', scope: 'iGPU | dGPU switcher & VRAM' },
  { name: 'Memory', scope: 'Physical, commit & DIMMs' },
  { name: 'Storage', scope: 'Disk health, IOPS & NVMe °C' },
  { name: 'Network', scope: 'WLAN signal & TCP/UDP sockets' },
  { name: 'Thermals', scope: 'Temperatures, fans & power' },
  { name: 'Battery', scope: 'Wear, voltage & 0–100% plot' },
  { name: 'Processes', scope: 'PID search & safe end-process' },
  { name: 'Services', scope: 'Read-only Windows service list' },
  { name: 'Startup', scope: 'Registry & startup inventory' },
  { name: 'Analytics', scope: 'SQLite downsampled CSV export' },
  { name: 'Alerts', scope: 'Deterministic threshold rules' },
  { name: 'Remote', scope: '2-step power control & audit' },
  { name: 'Settings', scope: 'Auth, origins & intervals' },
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
