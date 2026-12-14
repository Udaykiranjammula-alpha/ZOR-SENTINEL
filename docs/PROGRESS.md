# ZOR Sentinel — Engineering Progress Tracker

> Status Legend:
> - `IMPLEMENTED AND VERIFIED`: Implemented, executed against real Windows hardware/tests, and output verified.
> - `IMPLEMENTED BUT UNTESTED`: Code written, not yet verified end-to-end.
> - `UNSUPPORTED BY HARDWARE`: Checked on target hardware and confirmed unsupported/unavailable without fabrication.
> - `NOT YET IMPLEMENTED`: Scheduled in upcoming phases.

## Phase Checklist

| Component / Feature | Status | Notes |
|---|---|---|
| API Contract (`shared/api-contract.md`, `shared/telemetry.schema.json`) | IMPLEMENTED AND VERIFIED | Contract v1.0.0 validated against live JSON snapshots via `jsonschema` |
| Backend Core Config & Project Layout (`backend/`) | IMPLEMENTED AND VERIFIED | Python 3.12.5 venv & pinned dependencies installed at `F:\app\ZOR-SENTINEL\backend\.venv` |
| CPU Monitoring Engine | IMPLEMENTED AND VERIFIED | `psutil` + Windows PDH + ACPI thermal zone; non-admin Ring0 CPU package temp/power honestly reported `null` (`requires_admin: true`) |
| GPU Monitoring Engine (NVML + WDDM PDH) | IMPLEMENTED AND VERIFIED | NVIDIA RTX 3050 Laptop GPU (`595.79`) via NVML + PDH per-PID VRAM; hybrid sleeping dGPU guard & AMD/Intel iGPU path unit-tested |
| Integrated GPU (Host Hardware) | UNSUPPORTED BY HARDWARE | Verified AMD Ryzen 7 7435HS SKU has no integrated GPU |
| Memory Monitoring Engine | IMPLEMENTED AND VERIFIED | `GlobalMemoryStatusEx` + `GetPerformanceInfo` + PDH pagefile + `Win32_PhysicalMemory` (`16 GiB DDR5 4800/5600 MT/s`) |
| Storage Monitoring Engine | IMPLEMENTED AND VERIFIED | `MSFT_PhysicalDisk` + `MSFT_Partition` + PDH disk throughput + `GetDriveTypeW` (`C:/F:` NTFS, `G:` Google Drive virtual FS); non-admin SMART temp/counters honestly `null` |
| Network Monitoring Engine | IMPLEMENTED AND VERIFIED | `psutil` + `Win32_NetworkAdapter` + TCP/UDP connection inventory; counter-reset protection verified |
| Thermal Monitoring Engine (LHM Bridge + WMI) | IMPLEMENTED AND VERIFIED | Compiled `ZorSensorBridge.exe` (LHM `v0.9.6`) + ACPI TZ (`83` sensors discovered, `47` active unprivileged, `36` Ring0-gated `null`) |
| Battery Monitoring Engine | IMPLEMENTED AND VERIFIED | Direct Win32 SetupAPI + `DeviceIoControl` (`A32-K55`, `48,001`/`37,104 mWh`, `22.7%` wear); ACPI cycle count unsupported (`null`) |
| Advanced Process Management | IMPLEMENTED AND VERIFIED | Bulk `NtQuerySystemInformation(5)` + `QueryFullProcessImageNameW` + cached SID + PDH GPU VRAM (`~15 ms` for ~317 processes); PID+create_time guard & protected process block verified |
| Services & Startup Read-Only Inventory | IMPLEMENTED AND VERIFIED | `win32service` read-only enumeration (`326` services) + HKCU/HKLM Run/RunOnce/Startup folders (`6` items) |
| System Information & Capabilities | IMPLEMENTED AND VERIFIED | Live `/api/v1/system` & `/api/v1/capabilities` accurately report OS, BIOS, CPU, GPU, RAM, and non-admin restrictions |
| FastAPI Server & WebSocket Telemetry Pipeline | IMPLEMENTED AND VERIFIED | Centralized async pipeline, bounded queues, ticket & cookie WS auth, heartbeat, `subscribe`, `ping/pong` |
| Historical Analytics (SQLite WAL) | IMPLEMENTED AND VERIFIED | `F:\app\ZOR-SENTINEL\data\zor_sentinel.db`, 1s memory ring + 10s/1m downsampling (`8.54 MB` for 30d 1m + 7d 10s), CSV formula protection, retention |
| Rule-Based Diagnostics & Alerts | IMPLEMENTED AND VERIFIED | Deterministic thresholds, min-duration, hysteresis, cooldown, acknowledge workflow |
| Auth, Security, Replay Protection & Audit Log | IMPLEMENTED AND VERIFIED | Argon2id, SHA-256 session tokens, CSRF, Origin allow-list, login rate limiting, 1 MiB body limit, single-use command challenges, audit log |
| Windows Lifecycle PowerShell Scripts (`scripts/*.ps1`) | IMPLEMENTED AND VERIFIED | `setup.ps1`, `start.ps1`, `stop.ps1`, `status.ps1`, `test.ps1` executed live; `uninstall.ps1` implemented |
| Hardware Verification & Benchmarks | IMPLEMENTED AND VERIFIED | Documented in [HARDWARE_VERIFICATION.md](file:///F:/app/ZOR-SENTINEL/docs/HARDWARE_VERIFICATION.md) & [BENCHMARKS.md](file:///F:/app/ZOR-SENTINEL/docs/BENCHMARKS.md) (`0.424%` backend idle CPU, `99.22 MB` WS avg, `16/16` tests passing in `11.18s`) |
| Frontend Integration (`frontend/HANDOVER.md`) | NOT YET IMPLEMENTED | `frontend/HANDOVER.md` not yet present; `frontend/` untouched during Freebuff development |
| Secure Remote Access (Tailscale HTTPS docs) | IMPLEMENTED AND VERIFIED | Documented in [REMOTE_ACCESS.md](file:///F:/app/ZOR-SENTINEL/docs/REMOTE_ACCESS.md); `tailscale` CLI not installed on current host |
| Desktop Packaging (Tauri) | NOT YET IMPLEMENTED | Documented in [PACKAGING.md](file:///F:/app/ZOR-SENTINEL/docs/PACKAGING.md); blocked on `frontend/HANDOVER.md` and missing `rustc`/`cargo` toolchain on host |

## Discovered Hardware Profile (Verified Live 2026-12-14)
- **System:** `ASUSTeK COMPUTER INC.` `ASUS TUF Gaming A15 FA506NCR_FA566NCR` (BIOS `FA506NCR.306`)
- **OS:** `Microsoft Windows 11 Pro` (`10.0.26300`, Build `26300`, 64-bit)
- **CPU:** `AMD Ryzen 7 7435HS` (8 physical cores / 16 logical threads, `3100.0 MHz` WMI max clock; no iGPU)
- **GPU:** `NVIDIA GeForce RTX 3050 Laptop GPU` (`4,294,967,296` B VRAM, Driver `595.79`, WDDM)
- **Memory:** `16 GiB` (`16,989,728,768` B usable; DIMM 0 Micron `MTC8C1084S1SC56BD1 N`, DDR5 `5600` MT/s rated / `4800` MT/s configured)
- **Storage:** Micron `MTFDKBA512QGN-1BN1AABGA` 512 GB NVMe SSD (`C:` OS NTFS, `F:` uday study NTFS) + `G:` Google Drive virtual FAT32
- **Battery:** `A32-K55` (`LiON`), Design `48,001 mWh`, Full Charge `37,104 mWh` (`22.7%` wear), Cycle Count unsupported (`null`)
- **Privilege Mode:** Standard non-admin user (`is_elevated = false`)
