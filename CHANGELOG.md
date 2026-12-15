# Changelog

All notable changes to **ZOR Sentinel** are documented in this file.

## [1.1.1] - 2026-12-15

### Fixed
- **ECharts Category X-Axis Overlap (`EChart.tsx`):** Added `normalizeXAxis()` in `EChart.tsx` applying `axisLabel.hideOverlap: true` cleanly across all chart instances (resolving rightmost live-tick label overlap observed on `Processor` and tight-spacing ticks on `Memory` during 1-second updates).
- **Verified Full Pass:** Re-verified `typecheck` (`0` errors), `eslint` (`0` warnings), Vitest (`25 passed`), Vite build (`6.03s`, app `500.25 kB`), Playwright E2E (`2 passed`), live 15-screen Chromium verification + screenshot visual inspection, backend `scripts/test.ps1 -LiveHardware` (`22 passed`), and regenerated `dist/ZOR-Sentinel-Portable-win64.zip`.

## [1.1.0] - 2026-12-15

### Changed
- **ECharts Visualizations & Battery Area Chart:** Upgraded `Battery` `Charge over time` (`BatteryPage.tsx`) from a minimal chart to a full ECharts area chart (`0%–100%` scale, vertical gradient fill, `HH:mm:ss` timestamps). Enhanced `EChart.tsx` and `Sparkline.tsx` with `areaGradient` fills, smooth curve defaults (`smooth: 0.18`), fallback-aware CSS variable token resolution (`var(--x, fallback)`), structured tabular-numeral tooltips with per-chart `tooltipFormatter` callbacks (`confine: true`), and loading/empty overlay states (`loading`, `empty`, `ariaLabel`).
- **Command Palette & Navigation Accessibility:** Expanded `Ctrl+K` / `⌘K` `CommandPalette.tsx` to search across **Pages**, **Live Metrics** (CPU load, memory usage, GPU load, temperatures), and **Quick Actions** (appearance mode, sidebar collapse) with full ARIA combobox/listbox semantics and keyboard navigation. Refined `Toolbar.tsx`, `Sidebar.tsx`, and `MobileNav.tsx` with platform-aware shortcut hints, explicit `aria-modal` drawer focus handling, and zero horizontal overflow at `390px`.
- **UI Primitives & Bundle Size Optimization:** Replaced dynamic icon lookup in `Sidebar.tsx` with explicit named `lucide-react` imports (`PAGE_ICONS`), enabling tree-shaking that reduced the main Vite app JS chunk from `1,246.23 kB` to `500.04 kB` (`142.01 kB` gzip). Added `AppErrorBoundary` + `Suspense` shell fallback (`App.tsx`), viewport-clamped `Tooltip.tsx`, `Tab` focus trapping in `Dialog.tsx`, `MetricTile.tsx` skeleton loaders, `EmptyState.tsx` error/retry states, and unified `.page-shell`, `.inset-well`, `.field-input`, `.sticky-th`, and `.tabular-bar` styles in `styles.css`.
- **README Showcase Assets & 15-Screen Visual QA:** Refreshed `docs/assets/` (`overview.png`, `graphics.png`, `thermals.png`, `settings-dark.png`) and completed visual inspection across all 15 desktop (`1280x800`, Light & Dark themes), mobile (`390px`), and operational states (`Docs Assets Sign-Off: Approved`; `Full 15-Screen UI QA Sign-Off: Conditional Pass` noting 1 non-blocking live-update X-axis tick overlap on `Processor` `Utilization over time`).

### Verified & Packaged
- **Post-Final-Edit Test & Build Gates:** Backend live suite `22 passed` (`scripts/test.ps1 -LiveHardware`), backend offline suite `21 passed` (`pytest --ignore=tests/test_hardware_live.py`, `ZOR_DISABLE_POWER_EXECUTION=1`), frontend `typecheck` (`0` errors), `eslint --max-warnings 0` (`0` warnings), Vitest (`25 passed` across `4` test files), and Vite production build (`2274` modules transformed in `5.85s`).
- **Portable Distribution Sync:** Synced updated `frontend/dist`, `docs/`, `CHANGELOG.md`, and `FINAL-REPORT.md` into `dist/ZOR-Sentinel-Portable/` and regenerated `dist/ZOR-Sentinel-Portable-win64.zip`.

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
