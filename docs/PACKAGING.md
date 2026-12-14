# ZOR Sentinel — Windows Desktop Packaging Guide (Tauri)

> **Status:** `NOT YET IMPLEMENTED` (Waiting for Freebuff `frontend/` handover and Rust toolchain installation; browser + local backend mode is primary and fully operational first.)

## 1. Prerequisites for Building Desktop Installers
1. **Rust Toolchain (`rustc`, `cargo`)** via `rustup` (`x86_64-pc-windows-msvc` target + Visual Studio C++ Build Tools). *(Note: `rustc` was not installed on the target environment during initial backend validation.)*
2. **WebView2 Runtime** (pre-installed on Windows 11).
3. **Node.js** (`v26.11.1` verified installed on host).
4. **Python 3.12 Backend Bundle** (built or sidecar-packaged from `F:\app\ZOR-SENTINEL\backend`).

## 2. Recommended Tauri Architecture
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
