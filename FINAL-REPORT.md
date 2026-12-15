# ZOR Sentinel — Final Integration & Production Engineering Report

**Project Root:** Repository root (`.`)  
**Verified Target Host:** ASUSTeK COMPUTER INC. ASUS TUF Gaming A15 (`FA506NCR_FA566NCR`, BIOS `FA506NCR.306`), Windows 11 Pro (`10.0.26300`, AMD64), AMD Ryzen 7 7435HS (8C/16T, no iGPU), NVIDIA GeForce RTX 3050 Laptop GPU (4096 MiB VRAM, Driver `595.79`), 16 GiB DDR5 (Micron 4800 configured / 5600 rated MT/s), Micron NVMe SSD (`MTFDKBA512QGN-1BN1AABGA`, `C:` + `F:`), Battery `A32-K55`, standard non-elevated user context (`is_elevated: false`).

---

## 1. Unified Architecture Summary

- **Single Local Origin (`http://127.0.0.1:8765`, `ws://127.0.0.1:8765/ws/v1/telemetry`):** FastAPI serves both the REST/WebSocket telemetry engine and the production React/Vite bundle (`frontend/dist`) from one origin ([backend/app/main.py](backend/app/main.py)), eliminating CORS/split-port friction while preserving separate dev workflow (`.\START-ZOR.ps1 -Dev` on `http://127.0.0.1:5173`).
- **Dynamic Origin Resolution & Tailscale Compatibility:**
  - Frontend defaults (`defaultBaseUrl()` + store rehydration guard in [preferences.ts](frontend/src/lib/store/preferences.ts)) resolve to `window.location.origin` on unified HTTP(S) hosts so phones/remote browsers accessing via Tailscale HTTPS never target phone-local `127.0.0.1`.
  - Backend [origins.py](backend/app/core/origins.py) enforces strict local allowlist plus same-host HTTPS `*.ts.net` matching (`Host` / `X-Forwarded-Host`) for HTTP and WebSocket connections.
- **Root Windows Lifecycle Tooling & Native Desktop Tray:**
  - [SETUP-ZOR.ps1](SETUP-ZOR.ps1) checks prerequisites, installs backend/frontend dependencies in the workspace, compiles `ZorSensorBridge.exe` and native tray companion `ZorTray.exe` ([ZorTray.cs](scripts/tray/ZorTray.cs)), initializes SQLite WAL, probes hardware, and builds `frontend/dist`.
  - [START-ZOR.ps1](START-ZOR.ps1) prevents duplicate backend/Vite/tray instances, waits for `/api/v1/health` `collectors_ready: true` and SPA `200 OK`, logs to `data/logs/`, and supports browser (`ZOR-Sentinel.cmd`), frameless desktop + tray (`-App` / [ZOR-Sentinel-Desktop.cmd](ZOR-Sentinel-Desktop.cmd)), or `-Dev` mode.
  - [STOP-ZOR.ps1](STOP-ZOR.ps1) gracefully terminates only ZOR Sentinel-owned backend (`app.main:app`), `ZorSensorBridge.exe`, `ZorTray.exe`, and tracked dev Vite processes (`0` orphaned processes verified).
- **Standalone Cross-Laptop Portable Packager ([scripts/build_portable.ps1](scripts/build_portable.ps1)):** Downloads official Windows embeddable Python `3.12.5`, installs pinned wheels + `pywin32` DLLs into `runtime\python`, bundles compiled `frontend/dist`, `ZorSensorBridge.exe`, and portable auto-root-detecting `ZorTray.exe`, and outputs `dist\ZOR-Sentinel-Portable\` + `dist\ZOR-Sentinel-Portable-win64.zip` for copying to any Windows 10/11 x64 laptop without pre-installed Python or Node.js.
- **Tauri v2 Packaging Skeleton (`src-tauri/`):** Added [Cargo.toml](src-tauri/Cargo.toml), [tauri.conf.json](src-tauri/tauri.conf.json), [main.rs](src-tauri/src/main.rs) (system tray, minimize-to-tray, backend child lifecycle), and multi-resolution `.ico`/PNG shield icons ([src-tauri/icons](src-tauri/icons/)).

---

## 2. Implemented and Verified Features

### Core Repairs Completed During Final Integration & Polish
- Fixed CPU percentage calculation in [cpu.py](backend/app/collectors/cpu.py) to compute total and per-core utilization from instance-private `psutil.cpu_times` counter deltas with zero-delta tick guard, eliminating false `100%` spikes caused by shared `psutil` global interval state.
- Fixed full-range history downsampling in [database.py](backend/app/services/database.py) (`stride` sampling across the entire `[from_epoch, to_epoch]` window up to `50,000` raw buckets) and raised `/api/v1/history` default `limit=2000` (max `10000`) in [history.py](backend/app/api/history.py).
- Fixed ECharts canvas CSS custom property resolution and Y-axis label clipping / legend overlap in [EChart.tsx](frontend/src/components/charts/EChart.tsx) (resolves CSS variables dynamically and re-applies on Light/Dark theme toggle).
- Eliminated unauthenticated initial-load `403` console noise via public `/api/v1/auth/status` gating in [TelemetryProvider.tsx](frontend/src/components/providers/TelemetryProvider.tsx) and all protected screen queries (`Alerts`, `Analytics`, `Network`, `Processes`, `Remote`, `Services`, `Startup`), while rendering clear `"Authentication required"` panels immediately when signed out.
- Fixed unauthenticated WebSocket close exception handling in [ws.py](backend/app/api/ws.py).
- Completed missing contract/UI integrations while preserving Freebuff's silver/graphite UI:
  - Physical disk health/IOPS/throughput cards on [StoragePage.tsx](frontend/src/components/pages/StoragePage.tsx) (`physicalDisks` normalization in [normalize.ts](frontend/src/lib/api/normalize.ts)), non-admin NVMe IOCTL temperature & per-volume `LogicalDisk` throughput/health (`C:`, `F:`), and `Local drives` / `All` toggle hiding virtual mirror mounts (`G:`) by default
  - GPU Dedicated/Shared PDH + NVML VRAM alignment (`1,404 MiB` matching Task Manager/`nvidia-smi`), `P0–P8` active state classification, GPU power/clocks/3D/Dec/Enc utilization, and live per-PID PDH VRAM list on [GraphicsPage.tsx](frontend/src/components/pages/GraphicsPage.tsx) and [OverviewPage.tsx](frontend/src/components/pages/OverviewPage.tsx) (which also prioritizes active thermal sensors, hides virtual drives when local drives exist, and falls back to active ACPI/NVMe temp when Ring0 CPU temp is unavailable)
  - Standby/Cached distribution bar fix (`In use`, `Available`), `Commit limit`, `Speed (4800 MT/s)`, `pressurePercent` fallback, and DIMM module badges on [MemoryPage.tsx](frontend/src/components/pages/MemoryPage.tsx)
  - Range-aware X-axis timestamps (`HH:mm:ss`, `HH:mm`, `MMM d HH:mm`) on [AnalyticsPage.tsx](frontend/src/components/pages/AnalyticsPage.tsx)
  - Native `wlanapi.dll` Wi-Fi signal/link metrics, connected interface priority ordering, `Active` / `All` interface filter (hiding phantom/disconnected virtual adapters by default), and live TCP/UDP socket inspector (`GET /api/v1/network`) on [NetworkPage.tsx](frontend/src/components/pages/NetworkPage.tsx)
  - Battery chart series corrected to `batteryPercent` (`0-100%`) plus honest `On AC power` / `AC connected · idle` status hints on [BatteryPage.tsx](frontend/src/components/pages/BatteryPage.tsx)
  - Non-admin Ring0 explanation notice, active temperature filtering (`Temperature sensors` active list + unavailable count), non-admin NVMe thermal sensor, omitted all-null CPU chart series, and adaptive `Power & voltage sensors` panel on [ThermalsPage.tsx](frontend/src/components/pages/ThermalsPage.tsx)
  - Audit log table (`GET /api/v1/audit`) on [RemotePage.tsx](frontend/src/components/pages/RemotePage.tsx)
  - Honest offline health text (`Agent offline · waiting to reconnect…`), host retention/polling configuration (`GET`/`PATCH /api/v1/settings`), and `>=10`-char setup password hint on [SettingsPage.tsx](frontend/src/components/pages/SettingsPage.tsx)

### UI Perfection & Multi-Screen Polish (`v1.1.0`)
- **ECharts Visualizations & Battery Area Chart:** Upgraded `Charge over time` in [BatteryPage.tsx](frontend/src/components/pages/BatteryPage.tsx) to an ECharts area chart (`0%–100%`, vertical gradient fill, `HH:mm:ss` X-axis); standardized [EChart.tsx](frontend/src/components/charts/EChart.tsx) and [Sparkline.tsx](frontend/src/components/charts/Sparkline.tsx) with `areaGradient`, smooth curve defaults (`smooth: 0.18`), fallback-aware CSS variable resolution, structured tabular-numeral tooltips (`tooltipFormatter`, `confine: true`), and loading/empty overlay states.
- **Command Palette & Navigation Accessibility:** Expanded [CommandPalette.tsx](frontend/src/components/layout/CommandPalette.tsx) (`Ctrl+K` / `⌘K`) to search pages, live telemetry metrics, and appearance/sidebar quick actions with ARIA combobox/listbox semantics and keyboard focus trapping; refined [Toolbar.tsx](frontend/src/components/layout/Toolbar.tsx), [Sidebar.tsx](frontend/src/components/layout/Sidebar.tsx), and [MobileNav.tsx](frontend/src/components/layout/MobileNav.tsx) (`390px` zero horizontal overflow).
- **UI Primitives & Tree-Shaken Bundle Size:** Replaced dynamic icon lookup in [Sidebar.tsx](frontend/src/components/layout/Sidebar.tsx) with explicit named `lucide-react` imports (`PAGE_ICONS`), reducing the main Vite app chunk from `1,246.23 kB` to `500.04 kB` (`142.01 kB` gzip); added `AppErrorBoundary` + `Suspense` shell fallback ([App.tsx](frontend/src/App.tsx)), viewport-clamped [Tooltip.tsx](frontend/src/components/ui/Tooltip.tsx), `Tab` focus trapping ([Dialog.tsx](frontend/src/components/ui/Dialog.tsx)), skeleton loaders ([MetricTile.tsx](frontend/src/components/ui/MetricTile.tsx)), error/retry states ([EmptyState.tsx](frontend/src/components/ui/EmptyState.tsx)), and unified layout/form/table utilities in [styles.css](frontend/src/styles.css).
- **15-Screen Visual QA & Refreshed Showcase Assets:** Inspected all 15 routes (`1280x800` Light/Dark, `390px` mobile Overview, and operational states) and refreshed `docs/assets/` (`overview.png`, `graphics.png`, `thermals.png`, `settings-dark.png`); `Docs Assets Sign-Off: Approved` and `Full 15-Screen UI QA Sign-Off: Conditional Pass` (1 non-blocking rightmost live-update X-axis tick overlap noted on `Processor` `Utilization over time`).

### Live Verification Results (15 Screens + Tray + Controls)
- Tested `-App` native tray mode (`START-ZOR.ps1 -App -NoBrowser`): confirmed single-instance tray companion (`ZorTray.exe`, `31.32 MB` WS), duplicate start prevented spawning a second tray process (`TRAY_COUNT=1`), and `STOP-ZOR.ps1` cleanly exited tray, backend, and sensor bridge (`AFTER_STOP_TRAY_COUNT=0`).
- Automated Playwright live browser session against `START-ZOR.ps1` (`http://127.0.0.1:8765`, isolated scratch SQLite DB, `ZOR_DISABLE_POWER_EXECUTION=1`):
  - Navigated unauthenticated to `#/processes`: confirmed `"Authentication required"` screen with **`0` browser console errors** (`403`/`401` noise eliminated).
  - Completed first-run administrator creation (`POST /api/v1/auth/setup`) and transitioned WebSocket to `Live`.
  - Verified all 15 routes (`Overview`, `Processor`, `Graphics`, `Memory`, `Storage`, `Network`, `Thermals`, `Battery`, `Processes`, `Services`, `Startup`, `Analytics`, `Alerts`, `Remote`, `Settings`) rendered real telemetry with `0` React error boundaries, `0` `NaN`/`-Infinity` values, **`0` `pageErrors`**, and **`0` `consoleErrors`**.
  - Verified real hardware telemetry on screen: `AMD Ryzen 7 7435HS`, `NVIDIA GeForce RTX 3050 Laptop GPU` (`1.4 GB` PDH dedicated + `35.5 MB` shared VRAM, `P8` active state, `6.2%` 3D engine / `16%` SM util, active GPU processes), `DIMM 0 · Micron Technology · DDR5 · 16.0 GB · 4800 MT/s` (`In use` / `Available` bar), `Micron MTFDKBA512QGN` (`38°C` NVMe temp, `healthy`, per-volume `C:` / `F:` `LogicalDisk` I/O vs virtual `G:`), `Wi-Fi 2` (`15 Mb/s`, `Signal: 57%`), `ACPI Thermal Zone`, `Storage Drive #0` (`38°C`), `Power & voltage sensors` (`GPU Package 4.2 W`, `GPU Core Voltage 0.631 V`), and `A32-K55` battery details.
  - Terminated a live disposable `python.exe` target (`PID 6096`) from `#/processes` via confirmation challenge dialog and verified process exit.
  - Exported CSV from `#/analytics` (`HTTP 200 OK`, `6` lines), tested `Ctrl+K` Command Palette search ranking (`Memory` -> `#/memory`), and verified `Services`, `Startup`, `Analytics`, and `Alerts` filters.
  - Verified simulated host restart challenge (`HTTP 202`, `ZOR_DISABLE_POWER_EXECUTION=1`, no OS reboot executed) and audit log recording on `#/remote`.
  - Saved `Retention = 29` via `Agent configuration`, toggled `Dark` / `Light` / `System` appearance cleanly.
  - Verified responsive mobile layout (`390x844`) across `Overview`, `Storage`, `Processes`, and `Settings` (`scrollWidth: 390 <= innerWidth: 390`, zero overflow).
  - Verified disconnection detection (`Offline · 2s` + `"Agent offline · waiting to reconnect…"`) upon `STOP-ZOR.ps1`, automatic WebSocket recovery (`Live`) after `START-ZOR.ps1`, and SQLite persistence (`Retention = 29` retained across restart).

---

## 3. Unsupported Hardware Features (Reported Honestly as Unavailable)

Observed on this specific hardware configuration (`Windows 11`, non-elevated user):
- **Integrated GPU (iGPU):** Ryzen 7 7435HS has no iGPU; only RTX 3050 dGPU is present.
- **CPU Package Ring0/SMU Sensors (`Tctl/Tdie`, CPU package power, per-core power/voltages):** LibreHardwareMonitor requires elevated Administrator privileges to load the WinRing0 kernel driver; non-elevated execution leaves CPU Ring0 sensors `null` (`—` in UI) with an explicit non-admin notice, while ACPI Thermal Zone (`WMI`) and NVIDIA NVML GPU temperatures remain active.
- **GPU Fan RPM / Fan %:** Not exposed by this laptop's RTX 3050 NVML/embedded controller (`null` -> `—`).
- **NVMe Wear / Detailed SMART Error Counters:** Windows `MSFT_StorageReliabilityCounter` restricts certain SMART queries under non-admin (`0x80041003` -> `smart_available: false`). Physical disk health (`healthy` from `MSFT_PhysicalDisk`), `IOCTL_STORAGE_QUERY_PROPERTY` (`PropertyId=51`) NVMe temperature (`37–38°C`, critical limit `88°C`), and PDH `PhysicalDisk` + `LogicalDisk` per-volume throughput all operate non-elevated.
- **Battery Cycle Count:** Windows IOCTL / firmware on `A32-K55` does not populate cycle count (`cycle_count: null`, `cycle_count_reported: false` -> `—`).
- **Network Latency / Packet Loss (`Wi-Fi 2`):** Agent reports `null` where ICMP probe/optional latency monitoring is unconfigured (`—`), while `wlanapi.dll` provides live `Signal %` (`57%`) and link speed (`15 Mb/s`).

---

## 4. Untested Functionality & Hardware Conditions

- **Actual OS Reboot / Shutdown Execution:** Tested exclusively with `ZOR_DISABLE_POWER_EXECUTION=1` (`HTTP 202` simulated dry run + challenge token verification) per safety directive; real Windows `shutdown.exe` execution was intentionally not invoked.
- **Live Tailscale Remote Session:** `tailscale` CLI is not installed/configured on this machine. Same-host HTTPS `*.ts.net` origin validation and frontend `defaultBaseUrl()` logic were verified through automated unit/integration tests ([test_unified_integration.py](backend/tests/test_unified_integration.py), [snapshot.test.ts](frontend/tests/snapshot.test.ts)).
- **Elevated Administrator Run & AC Plug/Unplug Toggle:** Running elevated for WinRing0 CPU Ring0 sensors and physically unplugging/replugging AC power during live session were not performed during automated verification.
- **Tauri Installer Compilation:** `src-tauri/` cannot be compiled to `.msi` / `.exe` on this machine because `rustc`, `cargo`, and MSVC `cl.exe` (`VS_ROOT`) are not installed (`ZOR-Sentinel-Desktop.cmd` provides frameless native tray/app execution immediately using Windows-native `.NET Framework` + Edge `--app`).
- **Sustained High-Load GPU Workload & Multi-Day Soak:** Multi-day 30-day retention compaction was verified via SQLite unit tests ([test_database_history.py](backend/tests/test_database_history.py)).

---

## 5. Remaining Issues & Security Limitations

- **Access Token Storage in Local Browser:** Access token (`zor.ui.v1`) is stored in browser `localStorage` for bearer continuity across reloads; users on shared profiles should click **Sign out** when finished.
- **Private Remote Network Assumption:** Remote internet access must only go through private encrypted tunnels (e.g., Tailscale Serve HTTPS); never expose `127.0.0.1:8765` directly to public interfaces or disable Windows Firewall.
- **Tauri Build Toolchain:** Installing `rustup` + Visual Studio C++ Build Tools is required to compile [src-tauri](src-tauri/) installers (`cargo tauri build`); Authenticode code signing is recommended before external distribution.

---

## 6. Actual Performance & Hardware Cross-Check Measurements

Measured on unified production build (`START-ZOR.ps1 -NoBrowser`, isolated scratch WAL DB):
- **Unified Startup Time (to `collectors_ready=True` & SPA `200 OK`):** `5,510 ms` (~5.5 s)
- **Idle Resource Footprint (10-second steady monitoring window, `16` logical CPUs):**
  - Python/FastAPI backend (`uvicorn`): Working Set `97.88 MB`, Private Memory `75.35 MB`, CPU `< 0.1%` (`~0%` idle; ~`1.97s` cumulative during initial startup warmup)
  - C# Sensor Bridge (`ZorSensorBridge.exe`): Working Set `60.62 MB`, CPU `~0%` at idle
  - Combined Backend Working Set: `158.50 MB` (`0` extra Node/Vite processes in unified mode)
  - Optional Native Tray Helper (`ZorTray.exe` when using `-App`): `31.32 MB` Working Set
- **SQLite Storage Size:** `db_bytes = 4,096 B`, `wal_bytes = 177,192 B` (~173 KiB WAL during active benchmark session)
- **OS Ground-Truth Cross-Checks & Controlled Workloads:**
  - **CPU:** Baseline `9.52%` vs Windows `\Processor Information(_Total)\% Processor Utility` `10.2%`; controlled 4-worker Python workload raised live telemetry to `31.65%`.
  - **GPU:** ZOR Sentinel aligns Dedicated VRAM (`1,404.4 MiB` via Windows PDH `\GPU Adapter Memory(*)\Dedicated Usage` matching Task Manager & `nvidia-smi` `1,384 MiB`) + Shared (`34.9 MiB`), 3D Engine (`6.16%`), NVML SM (`15.0%`), `54.0°C`, `4.24 W`, and active state (`P8`).
  - **Memory:** Physical usage rose from `11.824 GiB` -> `12.297 GiB` (`+484.5 MiB`) during a 512 MiB touched allocation and returned to `11.773 GiB` after release.
  - **Storage (Micron NVMe `F:`):** Write throughput rose from `123,867 B/s` (`123.9 KB/s`) baseline to peak `1,203,434,275 B/s` (~`1.12 GiB/s`) during controlled buffered `fsync` writes.
  - **Battery:** ZOR Sentinel (`100.0%`, `ac_connected: true`) matched Windows `Win32_Battery` (`Name: A32-K55`, `EstimatedChargeRemaining: 100`, `BatteryStatus: 2`, `DesignVoltage: 12543 mV`).

- **Multi-laptop portability:** Win32 `dxgi.dll` + Registry 64-bit VRAM & WDDM `AdapterLuid` matching for Intel/AMD/NVIDIA single & hybrid Optimus GPUs without waking D3cold dGPUs ([win32_native.py](backend/app/core/win32_native.py), [gpu.py](backend/app/collectors/gpu.py)), LHM AMD/Intel GPU sensor hints, `iGPU | dGPU` selector & sleeping dGPU handling in [GraphicsPage.tsx](frontend/src/components/pages/GraphicsPage.tsx)/[OverviewPage.tsx](frontend/src/components/pages/OverviewPage.tsx), Core Ultra/U-series CPU boost ratios up to `500%` ([cpu.py](backend/app/collectors/cpu.py)), LPDDR4/LPDDR5 memory types ([memory.py](backend/app/collectors/memory.py)), dual-battery aggregation + WMI `BatteryCycleCount` fallback ([battery.py](backend/app/collectors/battery.py)), HVCI Ring0 diagnostics note ([thermals.py](backend/app/collectors/thermals.py)), optical unready drive filtering ([StoragePage.tsx](frontend/src/components/pages/StoragePage.tsx)), and space-safe auto-root discovery in [ZorTray.cs](scripts/tray/ZorTray.cs)/[START-ZOR.ps1](START-ZOR.ps1)/[STOP-ZOR.ps1](STOP-ZOR.ps1).

---

## 7. Automated Test Verification Summary (Post-Final-Edit)

### `v1.1.1` Current Verification Gates
- **Backend Live Suite (`scripts\test.ps1 -LiveHardware`):** `22 passed` (`7.95s`, 1 pytest deprecation warning on `starlette`/`httpx`).
- **Backend Offline Suite (`pytest --ignore=tests/test_hardware_live.py -v`, `ZOR_DISABLE_POWER_EXECUTION=1`):** `21 passed` (`4.82s`, 1 pytest deprecation warning on `starlette`/`httpx`).
- **Frontend TypeScript (`npm run typecheck`):** `0` errors, `0` warnings.
- **Frontend ESLint (`npm run lint`, `eslint src --max-warnings 0`):** `0` errors, `0` warnings.
- **Frontend Unit Tests (`npm test`, Vitest `v3.2.7`):** `25 passed` across `4` test files (`668ms`: `history.test.ts` `5`, `alert.test.ts` `6`, `snapshot.test.ts` `9`, `unauthenticated.test.ts` `5`).
- **Frontend Production Build (`npm run build`, Vite `v6.4.6`):** `2274` modules transformed cleanly in `6.03s` (`dist/index.html` `1.40 kB`, CSS `33.91 kB`, app `500.25 kB`, ECharts `534.76 kB`).
- **Playwright E2E (`npm run test:e2e`) & Live 15-Screen Verification:** `2 passed` (`4.0s`) + live Chromium `live_verify.mjs` (`0` page errors, `0` console errors, `0` mobile overflow at `390px`, `commandPaletteNavOk: true`, `servicesFilterOk: true`, `disposableKillVerified: true`, `LEAKED_PROCESSES=0`).
- **15-Screen Visual QA (`v1.1.1` screenshot re-verification):** Inspected `screen-processor.png`, `screen-memory.png`, `screen-battery.png`, `screen-storage.png`, and `docs/assets/` — `normalizeXAxis` (`axisLabel.hideOverlap: true` in [EChart.tsx](frontend/src/components/charts/EChart.tsx)) eliminated rightmost time-tick overlap cleanly (**Full 15-Screen Visual QA: PASS**).

### `v1.0.0` Baseline End-to-End & Packaging Checks
- **Playwright E2E Suite (`npm run test:e2e`):** `2 passed` (`4.2s`).
- **Standalone Portable Smoke Test (`ZOR-Sentinel-Portable` copied to space-containing path `build\ZOR Portable Test`):** Embedded `runtime\python\python.exe` booted (`200 OK` SPA, `collectors_ready: true`, clean uninitialized auth, clean `STOP-ZOR.ps1` teardown with `0` leaked processes).
- **Live Full-Stack Verification (`START-ZOR.ps1 -App -NoBrowser` + Chromium Playwright across all 15 routes):** Native tray started (`TRAY_COUNT_STARTED=1`), zero page errors, zero console errors (`unauthConsoleErrorsCount: 0`), zero mobile overflow (`390px`), live PID termination verified, CSV export (`200 OK`), remote dry-run verified, SQLite settings persistence across backend restart, clean disconnect/reconnect recovery, and clean `STOP-ZOR.ps1` teardown.

---

## 8. Startup & Usage Instructions

### Unified Production Mode (Recommended — Single Origin `http://127.0.0.1:8765`)
1. First-time setup (or after updates):
   ```powershell
   .\SETUP-ZOR.ps1
   ```
2. Launch ZOR Sentinel (choose either option):
   - **Desktop App + System Tray (Recommended daily desktop mode):** double-click [ZOR-Sentinel-Desktop.cmd](ZOR-Sentinel-Desktop.cmd) or run `.\START-ZOR.ps1 -App`.
   - **Default Web Browser:** double-click [ZOR-Sentinel.cmd](ZOR-Sentinel.cmd) or run `.\START-ZOR.ps1`.
   Navigate to **Settings** on first launch to create your administrator account (10+ character password) and sign in.
3. Stop cleanly (from Tray menu *Stop Monitoring & Quit* or PowerShell):
   ```powershell
   .\STOP-ZOR.ps1
   ```

### Split Development Workflow (Hot-Reload Frontend)
```powershell
.\START-ZOR.ps1 -Dev
```
Runs backend on `127.0.0.1:8765` and Vite dev server on `http://127.0.0.1:5173/`. Stop both cleanly via `.\STOP-ZOR.ps1`.

### Installer Location
- None compiled on this host (`rustc` / `cargo` / MSVC Build Tools absent). Ready-to-compile project at [src-tauri/](src-tauri/); see [PACKAGING.md](docs/PACKAGING.md).
