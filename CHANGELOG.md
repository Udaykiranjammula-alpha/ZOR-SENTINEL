# Changelog

All notable changes to **ZOR Sentinel** are documented in this file.

## [1.0.0] - 2026-12-14

### Added
- **15-Screen Unified React UI:** Single-origin FastAPI-served React/TypeScript/Vite SPA and WebSocket stream (`/ws/v1/telemetry`) covering `Overview`, `Processor`, `Graphics`, `Memory`, `Storage`, `Network`, `Thermals`, `Battery`, `Processes`, `Services`, `Startup`, `Analytics`, `Alerts`, `Remote`, and `Settings`, with Light/Dark/System themes, ECharts time-series visualizations, `Ctrl+K` Command Palette, responsive mobile layout, and honest `—` / `"Unavailable"` rendering for unprivileged or unsupported sensors.
- **Native Windows Telemetry Collectors:** High-efficiency monitoring built on Win32 APIs (`NtQuerySystemInformation`, `GlobalMemoryStatusEx`, `GetPerformanceInfo`, SetupAPI/`DeviceIoControl`, `wlanapi.dll`, `dxgi.dll`, `cfgmgr32`), Windows PDH counters, WMI, NVIDIA NVML, and an isolated C# sensor bridge (`ZorSensorBridge.exe` with LibreHardwareMonitor `v0.9.6`) for CPU, GPU, memory, storage, Wi-Fi/TCP-UDP networking, thermals, battery, processes, read-only services, and startup entries.
- **Multi-Laptop Hardware Portability:** Hybrid iGPU/dGPU enumeration (`dxgi.dll` + Registry `AdapterLuid`) with `cfgmgr32` D3cold power-state checks to avoid waking sleeping dGPUs, `iGPU | dGPU` selector, Core Ultra/U-series CPU boost ratios up to `500%`, `DDR`/`LPDDR4`/`LPDDR5` module inventory, non-elevated NVMe `IOCTL_STORAGE_QUERY_PROPERTY` temperature & optical/virtual drive filtering, and dual-battery aggregation with WMI `BatteryCycleCount` fallback.
- **SQLite WAL Analytics & Exports:** Bounded 1s in-memory ring buffer (`900` samples default), SQLite WAL persistence with `10s` and `1m` downsampling tables, configurable `1–365` day retention, full-range stride downsampling, and formula-safe CSV export.
- **Rule-Based Diagnostics & Alerts:** Deterministic threshold engine (`cpu_sustained_load`, `gpu_sustained_load`, `cpu_high_temp`, `gpu_high_temp`, `memory_pressure`, `disk_low_space`, `disk_health_warning`, `battery_low`, `collector_failure`) supporting minimum breach duration, hysteresis, cooldowns, and alert acknowledgement.
- **System Tray Companion:** Native `.NET` WinForms single-instance tray host (`ZorTray.exe`) supporting chromeless Edge/Chrome/Brave `--app` desktop launch (`-App` / `ZOR-Sentinel-Desktop.cmd`), live collector status notifications, clean shutdown, and space-safe auto-root discovery.

### Security
- **Authentication & Session Hygiene:** Loopback-restricted first-run admin setup (`/api/v1/auth/setup`), Argon2id password hashing, 256-bit session tokens stored as SHA-256 digests, `HttpOnly`/`SameSite=Lax` cookies (`zor_session`), Bearer token and single-use WebSocket ticket support, `X-CSRF-Token` validation, sliding-window login rate limiting (`429 Retry-After`), and `1 MiB` payload caps.
- **Destructive Action Guards & Audit Log:** Single-use 60s command challenges (`/api/v1/commands/challenge`), PID + `create_time` identity checks, critical OS process protection, `ZOR_DISABLE_POWER_EXECUTION` test safeguard, and persistent `audit_log`.
- **Tailscale Remote Access Support:** Strict `Origin` allow-listing with automatic same-host HTTPS `*.ts.net` validation and dynamic frontend origin resolution (`window.location.origin`) for private Tailscale Serve access.

### Packaging & Operations
- **Windows Lifecycle Scripts:** Unified `SETUP-ZOR.ps1`, `START-ZOR.ps1` (`-App`, `-Dev`, `-NoBrowser`, `-Foreground`), `STOP-ZOR.ps1`, `ZOR-Sentinel.cmd`, and `ZOR-Sentinel-Desktop.cmd` with single-instance guards and zero-orphan teardown.
- **Standalone Portable Windows Packager:** `scripts/build_portable.ps1 -Zip` bundles embedded Windows Python `3.12.5`, pinned wheels + `pywin32` DLLs, `frontend/dist`, `ZorSensorBridge.exe`, and `ZorTray.exe` into `dist/ZOR-Sentinel-Portable/` and `dist/ZOR-Sentinel-Portable-win64.zip` with zero Python/Node prerequisite on target laptops.
- **Tauri v2 Desktop Skeleton:** Ready-to-compile `src-tauri/` workspace (`Cargo.toml`, `tauri.conf.json`, `main.rs`, multi-resolution icons) for native WebView2 + tray MSI/NSIS packaging.
