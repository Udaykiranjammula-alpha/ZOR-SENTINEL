# ZOR Sentinel

## [Interactive preview](https://udaykiranjammula-alpha.github.io/ZOR-SENTINEL/session/)

Run `python scripts/frame_session.py game.csv --opacity 0.88 --position +24+24` with a single-game PresentMon CSV containing FrameTime or MsBetweenPresents in milliseconds. This optional desktop overlay follows the first process and swap chain. Use a windowed or borderless game. Move it with the title bar.

Compact mode shows 120 frames. Session view charts peaks over up to 36,000 frames. The 1% low is 1000 divided by the mean of the slowest 1% of intervals. Two CSV tests passed. Capture is external. Game compatibility and overhead remain unverified.


**Real-time Windows 11/10 hardware telemetry, diagnostics, and secure remote management utility — zero AI/LLMs, 100% local-first.**

[![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](backend/requirements.txt)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.168-009688?logo=fastapi&logoColor=white)](backend/app/main.py)
[![React + TypeScript](https://img.shields.io/badge/React_19-TypeScript_5.8-61DAFB?logo=react&logoColor=000000)](frontend/package.json)
[![Windows 10/11](https://img.shields.io/badge/Platform-Windows_10%2F11_x64-0078D4?logo=windows&logoColor=white)](START-ZOR.ps1)
[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/Udaykiranjammula-alpha/ZOR-SENTINEL/actions/workflows/ci.yml/badge.svg)](https://github.com/Udaykiranjammula-alpha/ZOR-SENTINEL/actions/workflows/ci.yml)
[![Website](https://img.shields.io/badge/Website-Three.js_Showcase-0A84FF)](https://udaykiranjammula-alpha.github.io/ZOR-SENTINEL/)

**Live Public Website & Download Portal:** [udaykiranjammula-alpha.github.io/ZOR-SENTINEL](https://udaykiranjammula-alpha.github.io/ZOR-SENTINEL/) *(interactive Three.js 3D hardware showcase & direct `v1.1.1` portable download)*

---

ZOR Sentinel is a single-origin (`http://127.0.0.1:8765`), local-first hardware monitor and management console for Windows 10/11 x64. A Python 3.12 / FastAPI backend gathers native Win32, PDH, WMI, DXGI, NVML, IOCTL, SetupAPI, and LibreHardwareMonitor (`v0.9.6`) telemetry, stores downsampled history in SQLite WAL, streams `1s` updates over WebSocket, and serves a React 19 + ECharts UI with optional native Windows tray framing and private Tailscale HTTPS access.

---

## Visual Showcase

| **Overview — Live Telemetry & Per-Core CPU** | **Graphics — VRAM, Clocks & Per-PID GPU Usage** |
| :---: | :---: |
| ![ZOR Sentinel Overview showing CPU, Memory, GPU, Network, System Temp, per-core bars, volumes, top processes, and thermal sensors](docs/assets/overview.png) | ![ZOR Sentinel Graphics showing GPU utilization, VRAM, temperature, core clock, time-series chart, adapter details, and per-PID GPU processes](docs/assets/graphics.png) |
| **Thermals — Honest Ring0 & Active Sensor Reporting** | **Settings (Dark Theme) — Auth, Intervals & Origins** |
| ![ZOR Sentinel Thermals showing honest unavailable Ring0 notice alongside active ACPI, GPU, NVMe thermal sensors, and power/voltage readings](docs/assets/thermals.png) | ![ZOR Sentinel Settings in Dark theme showing appearance toggles, agent connection status, bearer session sign-in, and SQLite retention settings](docs/assets/settings-dark.png) |

---

## Verified Capabilities

### 15 Live Screens & Command Navigation
Every route is served from `frontend/dist` on the unified backend origin (`http://127.0.0.1:8765/#/...`) with a `Ctrl+K` command palette, Light/Dark/System themes, and responsive mobile layout (`390px`+):

| Group | Screens |
|---|---|
| **Overview** | `Overview` (`/`) |
| **Hardware** | `Processor` (`/processor`), `Graphics` (`/graphics`), `Memory` (`/memory`), `Storage` (`/storage`), `Network` (`/network`), `Thermals` (`/thermals`), `Battery` (`/battery`) |
| **Activity** | `Processes` (`/processes`), `Services` (`/services`), `Startup` (`/startup`), `Analytics` (`/analytics`) |
| **Operations** | `Alerts` (`/alerts`), `Remote` (`/remote`), `Settings` (`/settings`) |

### Native Windows Hardware Telemetry
- **CPU & Frequency:** Instance-private `psutil` `cpu_times` deltas (eliminating shared-state spikes), Windows PDH `% Processor Utility` & normalized frequencies (supporting modern boost ratios up to `500%`), WMI `Win32_Processor` topology, context switches, and interrupts.
- **GPU & Per-PID VRAM:** Hybrid/multi-GPU support across Intel, AMD, and NVIDIA adapters via `dxgi.dll` + Registry 64-bit VRAM and WDDM `AdapterLuid` matching, NVIDIA NVML (`nvidia-ml-py`), Windows PDH `\GPU Process Memory(*)\Dedicated Usage` per-PID VRAM, `P0`–`P8` states, `iGPU | dGPU` selector, and D3cold sleep-safe `cfgmgr32` probing that never wakes sleeping Optimus dGPUs.
- **Memory & DIMMs:** `GlobalMemoryStatusEx` + `GetPerformanceInfo` physical/commit/cached breakdown, DDR4/DDR5/LPDDR4/LPDDR5 detection, configured vs. rated speed (`MT/s`), and per-DIMM SMBIOS metadata.
- **Storage & NVMe IOCTL:** `MSFT_PhysicalDisk` health, PDH `PhysicalDisk` / `LogicalDisk` per-volume IOPS and throughput, non-admin NVMe temperature via `IOCTL_STORAGE_QUERY_PROPERTY` (`PropertyId=51`), and filtering of virtual/unready optical drives.
- **Network & WLAN:** Interface throughput counters, native `wlanapi.dll` Wi-Fi signal strength and link metrics, `Active` / `All` adapter filtering (hiding phantom/disconnected virtual adapters by default), and paginated live TCP/UDP connection inspection (`GET /api/v1/network`).
- **Dual-Battery & Power:** SetupAPI + `DeviceIoControl` (`win32_native.read_battery_ioctl`) interrogation with multi-battery capacity/rate aggregation, design vs. full-charge health/wear %, AC/charging states, and WMI `BatteryCycleCount` fallback.
- **Thermals & LHM Bridge:** Out-of-process x64 .NET Framework 4.0 C# bridge (`ZorSensorBridge.exe` wrapping LibreHardwareMonitorLib `v0.9.6`) paired with non-admin `Win32_PerfFormattedData_Counters_ThermalZoneInformation` ACPI zones and NVMe IOCTL thermal sensors.

### SQLite WAL Analytics & Deterministic Alerts
- **3-Tier Retention (`data/zor_sentinel.db`):** Thread-safe SQLite (`PRAGMA journal_mode=WAL`, `PRAGMA synchronous=NORMAL`) paired with a `900`-point (`15 min`) in-memory `1s` ring buffer and persisted `10s` / `1m` downsampled aggregate tables.
- **History & Safe CSV Export:** Configurable `1–365` day retention, stride-sampled full-range queries (`GET /api/v1/history`, `1..10000` points, default `2000`), and formula-injection-sanitized CSV exports (`GET /api/v1/history/export`).
- **Rule-Based Diagnostics (Zero AI):** Deterministic backend engine (`backend/app/services/diagnostics.py`) evaluating `cpu_sustained_load`, `gpu_sustained_load`, `cpu_high_temp`, `gpu_high_temp`, `memory_pressure`, `disk_low_space`, `disk_health_warning`, `battery_low`, and `collector_failure` with hysteresis, minimum breach duration, and cooldown, plus optional browser-side local threshold rules.

### Security, Remote Access & Native System Tray
- **Argon2id + Session Hygiene:** Loopback-only first-run account initialization (`POST /api/v1/auth/setup`, `10–128` char password), Argon2id password hashing (`argon2-cffi`), SHA-256 digests of 256-bit session tokens in SQLite, `HttpOnly` / `SameSite=Lax` cookies (`zor_session`), Bearer tokens for non-cookie clients, and 30s single-use WebSocket tickets (`POST /api/v1/auth/ws-ticket`).
- **CSRF, Origin & Command Challenges:** Mandatory `X-CSRF-Token` on cookie mutations, strict `Origin` allow-listing (`ZOR_ALLOWED_ORIGINS` + HTTPS `*.ts.net`), login rate limiting (`429 RATE_LIMITED`), `1 MiB` payload limit (`413`), 60s single-use confirmation challenges (`POST /api/v1/commands/challenge`) for process termination and system shutdown/restart, PID `create_time` anti-reuse guard + protected OS process blocking (`403 PROTECTED_PROCESS`), and immutable SQLite `audit_log`.
- **Tailscale Private Remote Access:** Keep ZOR Sentinel bound strictly to `127.0.0.1:8765` and proxy privately inside your Tailnet via `tailscale serve --bg http://127.0.0.1:8765`. Backend [`origins.py`](backend/app/core/origins.py) validates matching HTTPS `*.ts.net` `Host` / `X-Forwarded-Host` headers, and frontend [`preferences.ts`](frontend/src/lib/store/preferences.ts) resolves `window.location.origin` automatically for mobile browsers.
- **Native Windows System Tray (`ZorTray.exe`):** Compiled from [`scripts/tray/ZorTray.cs`](scripts/tray/ZorTray.cs) via built-in `.NET Framework 4.0 csc.exe` (no Rust or VS Build Tools required). Provides a single-instance tray icon, frameless Edge/Chrome/Brave `--app` launch with isolated `data/app-profile`, `/api/v1/health` status check, and clean one-click shutdown.

---

## Multi-Laptop Portability

ZOR Sentinel is built to move cleanly across heterogeneous Windows 10/11 x64 laptops (single or hybrid Optimus GPUs, Intel Core Ultra / AMD Ryzen mobile CPUs, LPDDR4/LPDDR5, single or dual batteries, and paths containing spaces):

- **Zero-Dependency Portable Release (`ZOR-Sentinel-Portable-win64.zip`):** A self-contained `37.4 MB` (`39,216,219` bytes at `v1.1.1`) archive bundling official Windows embeddable Python `3.12.5`, pinned `win_amd64` wheels + `pywin32` DLLs, pre-built `frontend/dist`, `ZorSensorBridge.exe`, and space-safe auto-root-discovering `ZorTray.exe`. Target laptops need **zero** pre-installed Python, Node.js, or compiler tools.
- **Build Your Own Portable Bundle:** Run on any initialized dev machine to generate `dist\ZOR-Sentinel-Portable\` and `dist\ZOR-Sentinel-Portable-win64.zip`:
  ```powershell
  .\scripts\build_portable.ps1 -Zip
  ```

---

## Quickstart

### 1. Portable ZIP (Any Windows 10/11 x64 Laptop)
1. Download `ZOR-Sentinel-Portable-win64.zip` from **Releases** and extract it to any folder.
2. Launch ZOR Sentinel:
   - **Desktop App + System Tray:** Double-click `ZOR-Sentinel-Desktop.cmd` (or run `.\START-ZOR.ps1 -App`).
   - **Default Browser:** Double-click `ZOR-Sentinel.cmd` (or run `.\START-ZOR.ps1`).
3. Open **Settings** (`http://127.0.0.1:8765/#/settings`) on first launch to create your local admin account (`>= 10` characters) and sign in.

### 2. Local Setup From Source
**Prerequisites:** Windows 10/11 x64, Python `3.12` (`>=3.12,<3.13`), Node.js 20+ & `npm`, and `.NET Framework 4.0` (`csc.exe`, built into Windows).

```powershell
# 1. Install backend venv + pinned deps, compile ZorSensorBridge.exe & ZorTray.exe,
#    initialize SQLite WAL DB, probe hardware, and build frontend/dist
.\SETUP-ZOR.ps1

# 2. Launch unified server + native Windows desktop window & tray (http://127.0.0.1:8765)
.\START-ZOR.ps1 -App

# Or launch in your default browser instead
.\START-ZOR.ps1
```

### 3. Development Mode (Hot-Reload Frontend)
```powershell
# Starts FastAPI on http://127.0.0.1:8765 and Vite dev server on http://127.0.0.1:5173
.\START-ZOR.ps1 -Dev
```

### 4. Status Check & Clean Stop
```powershell
# Inspect backend PID, ZorSensorBridge.exe memory, and /api/v1/health
.\scripts\status.ps1

# Stop ZOR-owned backend, ZorSensorBridge.exe, ZorTray.exe, and Vite processes cleanly
.\STOP-ZOR.ps1
```

### 5. Running Verification Suites
Reported in [`FINAL-REPORT.md`](FINAL-REPORT.md): backend `22 passed` (`scripts\test.ps1 -LiveHardware`), frontend unit `25 passed` across `4` files (`npm test`), Playwright E2E `2 passed` (`npm run test:e2e`), and `0` TypeScript/ESLint errors.

```powershell
# Backend tests (power actions disabled by default in scripts\test.ps1)
.\scripts\test.ps1 -LiveHardware

# Frontend static checks, unit tests, and E2E smoke tests
cd frontend
npm run typecheck
npm run lint
npm test
npm run test:e2e
```

---

## Honest Hardware & OS Caveats

- **Zero AI / Zero Hermes / Zero Cloud:** Telemetry, rule evaluation, and SQLite retention are 100% local and deterministic — no LLMs, no agents, and no external telemetry uploads.
- **Missing Sensors Report `null` (`—`), Never `0`:** Unsupported or restricted sensors remain `null` and display `—` in the UI with explicit capability status.
- **Ring0 CPU Sensors, Elevation & HVCI:** LibreHardwareMonitor (`v0.9.6`) Ring0/SMU CPU package temperature, package power, and per-core power/voltages require Administrator privileges **and** can still be blocked when elevated if Windows 11 Memory Integrity (HVCI) or BIOS firmware blocks the WinRing0 kernel driver (`lhm_error` distinguishes non-elevated vs. elevated HVCI/BIOS blocks). Standard non-admin runs keep GPU (NVML/DXGI/PDH), NVMe IOCTL, ACPI thermal zone, memory, network (`wlanapi.dll`), and battery IOCTL sensors active.
- **SMART & Chassis Firmware Limits:** Windows `MSFT_StorageReliabilityCounter` raises `0x80041003` (`WBEM_E_ACCESS_DENIED`) when non-elevated (`smart_available: false`), while `MSFT_PhysicalDisk` health and `IOCTL_STORAGE_QUERY_PROPERTY` (`PropertyId=51`) NVMe temperature operate non-elevated. Chassis-omitted values (e.g., laptop GPU fan RPM or battery cycle count when firmware reports `0`) stay `null` / `—`.
- **Tauri v2 Skeleton (`src-tauri/`):** Ready-to-compile Tauri v2 project manifests, tray code, and icons are included, but `.msi`/`.exe` installers are not prebuilt because `rustc`, `cargo`, and MSVC Build Tools are optional; `ZOR-Sentinel-Desktop.cmd` (`ZorTray.exe`) delivers native tray desktop mode immediately.
- **Remote & Browser Storage:** Browser bearer tokens are stored in `localStorage` (`zor.ui.v1`) — click **Sign out** on shared browser profiles. Never expose `127.0.0.1:8765` directly to the public internet or use `tailscale funnel`.

---

## Architecture & Documentation

```text
  Desktop / Browser / Mobile (Tailnet HTTPS)
        │
        ▼  http://127.0.0.1:8765  (or https://<host>.ts.net via tailscale serve)
  ┌─────────────────────────────────────────────────────────────────────┐
  │ FastAPI + Uvicorn (backend/app/main.py)                             │
  │  ├── Static SPA (frontend/dist — React 19, TypeScript, ECharts)     │
  │  ├── REST /api/v1/* + WS /ws/v1/telemetry (Argon2id, CSRF, Origin)  │
  │  ├── Collectors (Win32, PDH, WMI, DXGI, NVML, IOCTL, wlanapi)       │
  │  ├── Child Bridge: ZorSensorBridge.exe (LHM v0.9.6, .NET 4.0)       │
  │  └── Persistence: data/zor_sentinel.db (SQLite WAL + 1s ring)       │
  └─────────────────────────────────────────────────────────────────────┘
        ▲
        │  --app frameless launcher + /api/v1/health + clean stop
  ZorTray.exe (scripts/tray/ZorTray.cs)   |   src-tauri/ (Tauri v2 skeleton)
```

| Document | Contents |
|---|---|
| [`docs/PACKAGING.md`](docs/PACKAGING.md) | Portable Windows ZIP builder, native `ZorTray.exe` mode, and `src-tauri/` build/signing guide |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Argon2id auth, session/CSRF/Origin controls, command challenges, PID reuse guard, and audit logging |
| [`docs/REMOTE_ACCESS.md`](docs/REMOTE_ACCESS.md) | Private Tailscale HTTPS setup (`tailscale serve`), `*.ts.net` origin handling, and ACL recommendations |
| [`docs/HARDWARE_VERIFICATION.md`](docs/HARDWARE_VERIFICATION.md) | Live OS & vendor cross-checks (`nvidia-smi`, PDH, `powercfg`, WMI) and controlled workload verification |
| [`docs/BENCHMARKS.md`](docs/BENCHMARKS.md) | Collector latency profiling, idle CPU/RAM measurements, and 30-day SQLite WAL sizing benchmarks |
| [`shared/api-contract.md`](shared/api-contract.md) | REST `/api/v1/*` and WebSocket `/ws/v1/telemetry` schema, units, freshness states, and error codes |
| [`FINAL-REPORT.md`](FINAL-REPORT.md) | End-to-end integration report, multi-laptop portability notes, and verification summary |
