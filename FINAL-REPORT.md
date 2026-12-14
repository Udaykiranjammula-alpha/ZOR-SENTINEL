# ZOR Sentinel — Final Integration & Production Engineering Report

**Project Root:** `F:\app\ZOR-SENTINEL`  
**Verified Target Host:** ASUSTeK COMPUTER INC. ASUS TUF Gaming A15 (`FA506NCR_FA566NCR`, BIOS `FA506NCR.306`), Windows 11 Pro (`10.0.26300`, AMD64), AMD Ryzen 7 7435HS (8C/16T, no iGPU), NVIDIA GeForce RTX 3050 Laptop GPU (4096 MiB VRAM, Driver `595.79`), 16 GiB DDR5 (Micron 4800 configured / 5600 rated MT/s), Micron NVMe SSD (`MTFDKBA512QGN-1BN1AABGA`, `C:` + `F:`), Battery `A32-K55`, standard non-elevated user context (`is_elevated: false`).

---

## 1. Unified Architecture Summary

- **Single Local Origin (`http://127.0.0.1:8765`, `ws://127.0.0.1:8765/ws/v1/telemetry`):** FastAPI serves both the REST/WebSocket telemetry engine and the production React/Vite bundle (`frontend/dist`) from one origin ([backend/app/main.py](file:///F:/app/ZOR-SENTINEL/backend/app/main.py)), eliminating CORS/split-port friction while preserving separate dev workflow (`.\START-ZOR.ps1 -Dev` on `http://127.0.0.1:5173`).
- **Dynamic Origin Resolution & Tailscale Compatibility:**
  - Frontend defaults (`defaultBaseUrl()` + store rehydration guard in [preferences.ts](file:///F:/app/ZOR-SENTINEL/frontend/src/lib/store/preferences.ts)) resolve to `window.location.origin` on unified HTTP(S) hosts so phones/remote browsers accessing via Tailscale HTTPS never target phone-local `127.0.0.1`.
  - Backend [origins.py](file:///F:/app/ZOR-SENTINEL/backend/app/core/origins.py) enforces strict local allowlist plus same-host HTTPS `*.ts.net` matching (`Host` / `X-Forwarded-Host`) for HTTP and WebSocket connections.
- **Root Windows Lifecycle Tooling:**
  - [SETUP-ZOR.ps1](file:///F:/app/ZOR-SENTINEL/SETUP-ZOR.ps1) checks prerequisites, installs backend/frontend dependencies on `F:`, compiles `ZorSensorBridge.exe` if needed, initializes SQLite WAL, probes hardware, and builds `frontend/dist`.
  - [START-ZOR.ps1](file:///F:/app/ZOR-SENTINEL/START-ZOR.ps1) prevents duplicate backend/Vite instances, launches uvicorn on `F:`, waits for `/api/v1/health` `collectors_ready: true` and SPA `200 OK`, logs to `F:\app\ZOR-SENTINEL\data\logs\`, and opens the browser cleanly.
  - [STOP-ZOR.ps1](file:///F:/app/ZOR-SENTINEL/STOP-ZOR.ps1) gracefully terminates only ZOR Sentinel-owned backend (`app.main:app`), `ZorSensorBridge.exe`, and tracked dev Vite processes (`0` orphaned processes verified).
  - [ZOR-Sentinel.cmd](file:///F:/app/ZOR-SENTINEL/ZOR-Sentinel.cmd) provides a double-clickable Windows launcher.

---

## 2. Implemented and Verified Features

### Core Repairs Completed During Final Integration
- Fixed CPU percentage calculation in [cpu.py](file:///F:/app/ZOR-SENTINEL/backend/app/collectors/cpu.py) to compute total and per-core utilization from instance-private `psutil.cpu_times` counter deltas with zero-delta tick guard, eliminating false `100%` spikes caused by shared `psutil` global interval state.
- Fixed full-range history downsampling in [database.py](file:///F:/app/ZOR-SENTINEL/backend/app/services/database.py) (`stride` sampling across the entire `[from_epoch, to_epoch]` window up to `50,000` raw buckets) and raised `/api/v1/history` default `limit=2000` (max `10000`) in [history.py](file:///F:/app/ZOR-SENTINEL/backend/app/api/history.py).
- Fixed ECharts canvas CSS custom property resolution and Y-axis label clipping / legend overlap in [EChart.tsx](file:///F:/app/ZOR-SENTINEL/frontend/src/components/charts/EChart.tsx) (resolves CSS variables dynamically and re-applies on Light/Dark theme toggle).
- Fixed unauthenticated WebSocket close exception handling in [ws.py](file:///F:/app/ZOR-SENTINEL/backend/app/api/ws.py) and gated polling queries cleanly on unauthenticated state in [TelemetryProvider.tsx](file:///F:/app/ZOR-SENTINEL/frontend/src/components/providers/TelemetryProvider.tsx).
- Completed missing contract/UI integrations while preserving Freebuff's silver/graphite UI:
  - Physical disk health/IOPS/throughput cards on [StoragePage.tsx](file:///F:/app/ZOR-SENTINEL/frontend/src/components/pages/StoragePage.tsx) (`physicalDisks` normalization in [normalize.ts](file:///F:/app/ZOR-SENTINEL/frontend/src/lib/api/normalize.ts))
  - GPU power draw, memory clock, P-state/sleeping indicator, and live per-PID PDH VRAM list on [GraphicsPage.tsx](file:///F:/app/ZOR-SENTINEL/frontend/src/components/pages/GraphicsPage.tsx) and [OverviewPage.tsx](file:///F:/app/ZOR-SENTINEL/frontend/src/components/pages/OverviewPage.tsx)
  - Connected interface priority ordering and live TCP/UDP socket inspector (`GET /api/v1/network/connections`) on [NetworkPage.tsx](file:///F:/app/ZOR-SENTINEL/frontend/src/components/pages/NetworkPage.tsx)
  - Battery chart series corrected to `batteryPercent` (`0-100%`) on [BatteryPage.tsx](file:///F:/app/ZOR-SENTINEL/frontend/src/components/pages/BatteryPage.tsx)
  - Non-admin Ring0 explanation notice, active-sensor-first sorting, and empty-sensor `Math.max` guard on [ThermalsPage.tsx](file:///F:/app/ZOR-SENTINEL/frontend/src/components/pages/ThermalsPage.tsx)
  - Audit log table (`GET /api/v1/audit`) on [RemotePage.tsx](file:///F:/app/ZOR-SENTINEL/frontend/src/components/pages/RemotePage.tsx)
  - Backend retention/interval configuration (`GET`/`PATCH /api/v1/settings`) and `>=10`-char setup password hint on [SettingsPage.tsx](file:///F:/app/ZOR-SENTINEL/frontend/src/components/pages/SettingsPage.tsx)

### Live Verification Results (15 Screens + Controls)
Automated Playwright live browser session against `START-ZOR.ps1` (`http://127.0.0.1:8765`, isolated scratch SQLite DB, `ZOR_DISABLE_POWER_EXECUTION=1`):
- Completed first-run administrator creation (`POST /api/v1/auth/setup`) and transitioned WebSocket to `Live`.
- Verified all 15 routes (`Overview`, `Processor`, `Graphics`, `Memory`, `Storage`, `Network`, `Thermals`, `Battery`, `Processes`, `Services`, `Startup`, `Analytics`, `Alerts`, `Remote`, `Settings`) rendered real telemetry with `0` React error boundaries, `0` `NaN`/`-Infinity` values, and `0` uncaught `pageerror` exceptions.
- Verified real hardware telemetry on screen: `AMD Ryzen 7 7435HS`, `NVIDIA GeForce RTX 3050 Laptop GPU` + active GPU processes, `Micron MTFDKBA512QGN` physical disk + logical volumes, `Wi-Fi 2`, `ACPI Thermal Zone`, and `A32-K55` battery details.
- Terminated a live disposable `python.exe` target (`PID 21360`) from `#/processes` via confirmation challenge dialog and verified process exit.
- Exported CSV from `#/analytics` (`HTTP 200 OK`, `7` lines).
- Verified simulated host restart challenge (`HTTP 202`, `ZOR_DISABLE_POWER_EXECUTION=1`, no OS reboot executed) and audit log recording on `#/remote`.
- Saved `Retention = 29` via `Agent configuration`, toggled `Dark` / `Light` / `System` appearance cleanly.
- Verified responsive mobile layout (`390x844`) across `Overview`, `Storage`, `Processes`, and `Settings` (`scrollWidth: 390 <= innerWidth: 390`, zero overflow).
- Verified disconnection detection (`Offline · 1s`) upon `STOP-ZOR.ps1`, automatic WebSocket recovery (`Live`) after `START-ZOR.ps1`, and SQLite persistence (`Retention = 29` retained across restart).

---

## 3. Unsupported Hardware Features (Reported Honestly as Unavailable)

Observed on this specific hardware configuration (`Windows 11`, non-elevated user):
- **Integrated GPU (iGPU):** Ryzen 7 7435HS has no iGPU; only RTX 3050 dGPU is present.
- **CPU Package Ring0/SMU Sensors (`Tctl/Tdie`, CPU package power, per-core power/voltages):** LibreHardwareMonitor requires elevated Administrator privileges to load the WinRing0 kernel driver; non-elevated execution leaves CPU Ring0 sensors `null` (`—` in UI) with an explicit non-admin notice, while ACPI Thermal Zone (`WMI`) and NVIDIA NVML GPU temperatures remain active.
- **GPU Fan RPM / Fan %:** Not exposed by this laptop's RTX 3050 NVML/embedded controller (`null` -> `—`).
- **NVMe Detailed SMART / Disk Temperature Counters:** Windows `MSStorageDriver` / `MSFT_StorageReliabilityCounter` restricts certain SMART queries under non-admin (`0x80041003` -> `smart_available: false`); health status (`healthy` from MSFT_PhysicalDisk) and PDH I/O throughput/IOPS work cleanly.
- **Battery Cycle Count:** Windows IOCTL / firmware on `A32-K55` does not populate cycle count (`cycle_count: null`, `cycle_count_reported: false` -> `—`).
- **Network Latency / Packet Loss / Signal % (`Wi-Fi 2`):** Agent reports `null` where OS adapter/ICMP metrics are unavailable or unconfigured (`—`).

---

## 4. Untested Functionality & Hardware Conditions

- **Actual OS Reboot / Shutdown Execution:** Tested exclusively with `ZOR_DISABLE_POWER_EXECUTION=1` (`HTTP 202` simulated dry run + challenge token verification) per safety directive; real Windows `shutdown.exe` execution was intentionally not invoked.
- **Live Tailscale Remote Session:** `tailscale` CLI is not installed/configured on this machine. Same-host HTTPS `*.ts.net` origin validation and frontend `defaultBaseUrl()` logic were verified through automated unit/integration tests ([test_unified_integration.py](file:///F:/app/ZOR-SENTINEL/backend/tests/test_unified_integration.py), [snapshot.test.ts](file:///F:/app/ZOR-SENTINEL/frontend/tests/snapshot.test.ts)).
- **Elevated Administrator Run & ASUS Notebook Controller Hardware Variants:** Running backend elevated for WinRing0 CPU Ring0 sensors and physically unplugging/replugging AC power during live session were not performed during automated verification.
- **Sustained High-Load GPU Workload & Long-Running Multi-Day Soak:** RTX 3050 metrics were cross-checked live against `nvidia-smi` at normal desktop utilization (~`18%`); multi-hour/multi-day SQLite 30-day retention compaction was verified via unit tests ([test_database_history.py](file:///F:/app/ZOR-SENTINEL/backend/tests/test_database_history.py)) rather than a multi-day continuous run.

---

## 5. Remaining Issues & Security Limitations

- **Unauthenticated Startup `403` Console Log:** On initial page load before administrator account setup/sign-in, `TelemetryProvider` and `SettingsPage` execute initial probe fetches (`/api/v1/system`, `/api/v1/processes`, `/api/v1/settings`, etc.) that receive `403 Forbidden` (FastAPI `HTTPBearer`) until auth status settles cleanly and stops polling. No functional impact; `401` vs `403` semantic alignment in FastAPI `HTTPBearer` was kept untouched.
- **Native Desktop Packaging (Tauri) Blocked by Missing Toolchain on Host:** Verified on host that `rustc`, `cargo`, and MSVC `cl.exe` (`VS_ROOT`) are not installed. No `.msi` / `.exe` native desktop installer was built. Frontend routing (`hash` router) and `tauri.localhost` origin handling remain Tauri-ready per [PACKAGING.md](file:///F:/app/ZOR-SENTINEL/docs/PACKAGING.md).
- **Security Considerations:**
  - HTTP binds `127.0.0.1:8765` by default with password hashing (`scrypt`), server-issued confirmation challenge tokens, rate limiting, `1 MiB` body cap, Origin checks, and audit logging.
  - Access token (`zor.ui.v1`) is stored in browser `localStorage` for bearer continuity across reloads; users on shared profiles should click **Sign out** when finished.
  - Remote internet access must only go through private encrypted tunnels (e.g., Tailscale Serve HTTPS); never expose port `8765` directly on public interfaces or disable Windows Firewall.

---

## 6. Actual Performance & Hardware Cross-Check Measurements

Measured on unified production build (`START-ZOR.ps1 -NoBrowser`, isolated scratch WAL DB):
- **Unified Startup Time (to `collectors_ready=True` & SPA `200 OK`):** `5,510 ms` (~5.5 s)
- **Idle Resource Footprint (10-second steady monitoring window, `16` logical CPUs):**
  - Python/FastAPI backend (`uvicorn`): Working Set `97.88 MB`, Private Memory `75.35 MB`, CPU `< 0.1%` (`~0%` at idle; ~`1.97s` cumulative during initial startup warmup)
  - C# Sensor Bridge (`ZorSensorBridge.exe`): Working Set `60.62 MB`, CPU `~0%` at idle
  - Combined Working Set: `158.50 MB` (`0` extra Node/Vite processes in unified mode)
- **SQLite Storage Size:** `db_bytes = 4,096 B`, `wal_bytes = 177,192 B` (~173 KiB WAL during active benchmark session)
- **OS Ground-Truth Cross-Checks & Controlled Workloads:**
  - **CPU:** Baseline `9.52%` vs Windows `\Processor Information(_Total)\% Processor Utility` `10.2%`; controlled 4-worker Python workload raised live telemetry to `31.65%`.
  - **GPU:** ZOR Sentinel NVML (`18.0%`, `53.0°C`, `4.4 W`, `1,687,556,096 B` / `1,609.4 MiB`) matched `nvidia-smi` (`16%`, `53°C`, `4.41 W`, `1,476 MiB` WDDM allocation counter).
  - **Memory:** Physical usage rose from `11.824 GiB` -> `12.297 GiB` (`+484.5 MiB`) during a 512 MiB touched allocation and returned to `11.773 GiB` after release.
  - **Storage (Micron NVMe `F:`):** Write throughput rose from `123,867 B/s` (`123.9 KB/s`) baseline to peak `1,203,434,275 B/s` (~`1.12 GiB/s`) during controlled buffered `fsync` writes.
  - **Battery:** ZOR Sentinel (`100.0%`, `ac_connected: true`) matched Windows `Win32_Battery` (`Name: A32-K55`, `EstimatedChargeRemaining: 100`, `BatteryStatus: 2`, `DesignVoltage: 12543 mV`).

---

## 7. Automated Test Verification Summary (Post-Final-Edit)

- **Backend (`scripts\test.ps1 -LiveHardware`):** `19 passed` in `5.80s` (live collectors, schema contract, SQLite WAL & downsampling, diagnostics, security/auth/command replay, Tailscale Origin validation, unified SPA vs JSON 404 isolation).
- **Frontend TypeScript (`npm run typecheck`):** `0` errors.
- **Frontend ESLint (`npm run lint`):** `0` errors, `0` warnings (`--max-warnings 0`).
- **Frontend Unit Tests (`npm test`):** `24 passed` across `4` test files in `957ms`.
- **Frontend Production Build (`npm run build`):** Built cleanly in `9.02s` (`dist/index.html` `1.33 kB`, CSS `21.15 kB`, ECharts `534.75 kB`, app `1,236.60 kB`).
- **Playwright E2E Suite (`npm run test:e2e`):** `2 passed` in `4.6s`.

---

## 8. Startup & Usage Instructions

### Unified Production Mode (Recommended — Single Origin `http://127.0.0.1:8765`)
1. First-time setup (or after updates):
   ```powershell
   .\SETUP-ZOR.ps1
   ```
2. Start ZOR Sentinel (either option):
   - Double-click [ZOR-Sentinel.cmd](file:///F:/app/ZOR-SENTINEL/ZOR-Sentinel.cmd), or run:
   ```powershell
   .\START-ZOR.ps1
   ```
   Opens `http://127.0.0.1:8765/`. Navigate to **Settings** on first launch to create your administrator account (10+ character password) and sign in.
3. Stop cleanly:
   ```powershell
   .\STOP-ZOR.ps1
   ```

### Split Development Workflow (Hot-Reload Frontend)
```powershell
.\START-ZOR.ps1 -Dev
```
Runs backend on `127.0.0.1:8765` and Vite dev server on `http://127.0.0.1:5173/`. Stop both cleanly via `.\STOP-ZOR.ps1`.

### Installer Location
- None generated (`rustc` / `cargo` / MSVC Build Tools absent on this host). See [PACKAGING.md](file:///F:/app/ZOR-SENTINEL/docs/PACKAGING.md) when native desktop installer packaging is desired on a Rust + MSVC build environment.
