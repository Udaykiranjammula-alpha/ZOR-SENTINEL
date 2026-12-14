# ZOR Sentinel — Windows Desktop Packaging Guide

> **Standalone Portable Package (All Windows 10/11 x64 Laptops):** `IMPLEMENTED AND VERIFIED` ([scripts/build_portable.ps1](file:///F:/app/ZOR-SENTINEL/scripts/build_portable.ps1) -> `dist\ZOR-Sentinel-Portable\` & `37.2 MB` ZIP with embedded Python 3.12.5, zero pre-installed Python/Node required on target laptops).  
> **Native Windows Desktop Tray Mode:** `IMPLEMENTED AND VERIFIED` (`.\START-ZOR.ps1 -App` / [ZOR-Sentinel-Desktop.cmd](file:///F:/app/ZOR-SENTINEL/ZOR-Sentinel-Desktop.cmd) + `scripts\tray\ZorTray.exe`).  
> **Tauri v2 Installer (`src-tauri/`):** `MANIFEST & TRAY CODE READY; MSI/NSIS BUILD BLOCKED BY MISSING RUST/MSVC TOOLCHAIN ON HOST`.

## 1. Native Windows App & System Tray Mode (Operational Today)
Built into Windows without requiring Rust or Visual Studio Build Tools:
- **System Tray Host ([scripts/tray/ZorTray.cs](file:///F:/app/ZOR-SENTINEL/scripts/tray/ZorTray.cs)):** Auto-discovers the portable or workspace root directory relative to its executable, compiled during `.\SETUP-ZOR.ps1` via `.NET Framework 4.0 csc.exe` into `scripts\tray\bin\ZorTray.exe` (single-instance named Mutex).
- **Frameless App Window:** Opens ZOR Sentinel via Edge/Chrome/Brave `--app=http://127.0.0.1:8765/` with isolated profile data under `<root>\data\app-profile` and ZOR Sentinel's shield icon ([scripts/tray/zor_sentinel.ico](file:///F:/app/ZOR-SENTINEL/scripts/tray/zor_sentinel.ico)).

### Portable Self-Contained Windows Distribution (`scripts/build_portable.ps1`)
Run on a build machine to generate a folder/ZIP you can copy onto any Windows 10/11 x64 laptop (including folders with spaces, and with zero Python/Node.js installed on the target PC):
```powershell
.\scripts\build_portable.ps1 -Zip
```
Outputs `dist\ZOR-Sentinel-Portable\` and `dist\ZOR-Sentinel-Portable-win64.zip` (`37.2 MB`), containing embedded Python `3.12.5`, pinned site-packages + `pywin32` DLLs, compiled `frontend/dist`, `ZorSensorBridge.exe`, `ZorTray.exe`, and clean database directory initialization. Launch on any laptop via `ZOR-Sentinel-Desktop.cmd` or `ZOR-Sentinel.cmd`.
- **Tray Menu & Shutdown:** Double-click opens the desktop window; right-click offers *Open Desktop Window*, *Open in Default Browser*, *Check Collector Status* (live `/api/v1/health` notification), and *Stop Monitoring & Quit* (cleanly runs `scripts\stop.ps1`). `.\STOP-ZOR.ps1` also terminates any owned `ZorTray.exe` instance.

## 2. Tauri v2 Desktop Project (`src-tauri/`)
Ready-to-compile Tauri v2 workspace included under `F:\app\ZOR-SENTINEL\src-tauri\`:
- [src-tauri/Cargo.toml](file:///F:/app/ZOR-SENTINEL/src-tauri/Cargo.toml) & [src-tauri/tauri.conf.json](file:///F:/app/ZOR-SENTINEL/src-tauri/tauri.conf.json): Targets `../frontend/dist`, NSIS + MSI Windows bundles, WebView2 embedBootstrapper, and CSP locked to `127.0.0.1:8765`.
- [src-tauri/src/main.rs](file:///F:/app/ZOR-SENTINEL/src-tauri/src/main.rs): Auto-spawns the local Python backend on `127.0.0.1:8765`, builds tray icon (`Show ZOR Sentinel` / `Quit ZOR Sentinel`), hides window to tray on `CloseRequested`, and stops spawned backend children on `Quit` / `RunEvent::Exit`.
- [src-tauri/icons/](file:///F:/app/ZOR-SENTINEL/src-tauri/icons/icon.ico): Multi-resolution PNGs (`32x32`, `128x128`, `128x128@2x`, `icon.png`) and multi-frame `.ico`.

### Prerequisites to Compile Tauri Installers
1. **Rust Toolchain (`rustc`, `cargo`)** via `rustup` (`x86_64-pc-windows-msvc` target + Visual Studio C++ Build Tools). *(Verified absent on current host: `rustc`, `cargo`, `cl.exe` missing.)*
2. **WebView2 Runtime** (pre-installed on Windows 11).
3. **Node.js** (`v26.11.1` verified installed on host).
4. **Python 3.12 Backend Bundle** (built or sidecar-packaged from `F:\app\ZOR-SENTINEL\backend`).

## 3. Recommended Standalone Distribution Notes
- **Frontend Asset Source:** `frontend/dist` built cleanly via Vite (`npm run build`).
- **Backend Sidecar Lifecycle:**
  - Launch `zor-sentinel-backend.exe` (PyInstaller `--onedir` or embedded venv launcher) bound strictly to `127.0.0.1:8765` (or dynamically selected free loopback port passed via `--port` / `ZOR_PORT`).
  - Poll `GET /api/v1/health` until `collectors_ready === true` before displaying live views.
  - On Tauri `RunEvent::ExitRequested` / `Exit`, send graceful shutdown (`SIGINT` / HTTP or PID-scoped termination) to the backend and its `ZorSensorBridge.exe` child process so no background sensor bridge survives exit.
- **System Tray & Minimize-to-Tray:**
  - Configure Tauri `trayIcon` with menu items: *Show ZOR Sentinel*, *Pause/Resume Notifications*, *Quit ZOR Sentinel*.
  - Intercept window close event (`CloseRequested`) to hide window to system tray when "Minimize to tray" is enabled, and exit cleanly only on explicit *Quit*.
- **Sensor Bridge Bundling:**
  - Bundle `backend/sensor_bridge/bin/ZorSensorBridge.exe` plus `LibreHardwareMonitorLib.dll`, `HidSharp.dll`, `DiskInfoToolkit.dll`, `RAMSPDToolkit-NDD.dll` as Tauri external resources alongside the sidecar.
  - Keep main Tauri + FastAPI processes non-elevated; run elevated sensor polling only if the user explicitly launches an optional elevated bridge helper.

## 3. Code Signing Requirements & Installer Limitations
- **Authenticode Code Signing:** Unsigned NSIS/MSI installers (`tauri build`) trigger Windows SmartScreen warnings and may be flagged by antivirus heuristics because LibreHardwareMonitor / WinRing0 / PawnIO inspects hardware registers. Production distribution requires an EV or trusted Authenticode certificate (`signtool.exe` / Azure Trusted Signing).
- **Antivirus / Driver Notes:** LibreHardwareMonitor's kernel driver (PawnIO / Ring0) requires elevation and may trigger Windows Defender / Memory Integrity (HVCI) restrictions when enabled. ZOR Sentinel automatically degrades safely to non-Ring0 WMI/NVML/PDH sensors when unprivileged or restricted.
- **Uninstallation:** NSIS/MSI uninstaller must stop any running `zor-sentinel-backend` / `ZorSensorBridge.exe` instances and optionally preserve `%LOCALAPPDATA%` / `F:\app\ZOR-SENTINEL\data` user databases unless explicitly purged.
