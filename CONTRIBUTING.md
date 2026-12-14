# Contributing to ZOR Sentinel

Thank you for contributing to **ZOR Sentinel**. Keep changes focused, verifiable on real Windows hardware, and aligned with the project's security and telemetry contracts.

## Prerequisites

- **OS:** Windows 10 / 11 (x64) — hardware collectors use native Windows APIs (PDH, WMI, DXGI, `wlanapi.dll`, IOCTL) and the optional C# LibreHardwareMonitor bridge (`ZorSensorBridge.exe`).
- **Python:** **Python 3.12** (x64; `backend/pyproject.toml` requires `>=3.12,<3.13`).
- **Node.js:** **Node.js 20+** and `npm` for the React/Vite frontend (`frontend/`).
- **Optional:** `.NET Framework` (`csc.exe`, built into Windows) for `ZorSensorBridge.exe` / `ZorTray.exe`, and Rust + MSVC Build Tools only if compiling `src-tauri/`.

## Local Development Setup

1. **Full automated setup** (recommended from the repository root):
   ```powershell
   .\SETUP-ZOR.ps1
   ```
   This creates `backend\.venv`, installs pinned packages from `backend/requirements.txt`, compiles `ZorSensorBridge.exe` and `ZorTray.exe`, initializes the SQLite WAL database in `data/`, runs a hardware probe, installs `frontend/` dependencies, and builds `frontend/dist/`.

2. **Manual setup** (when setting up subsystems individually):
   ```powershell
   # Backend virtual environment (Python 3.12)
   .\scripts\setup.ps1

   # Frontend dependencies
   cd frontend
   npm install
   ```

3. **Run in dev mode** (FastAPI backend on `http://127.0.0.1:8765`, Vite dev server on `http://127.0.0.1:5173`):
   ```powershell
   .\START-ZOR.ps1 -Dev
   ```
   Stop all ZOR Sentinel processes cleanly with:
   ```powershell
   .\STOP-ZOR.ps1
   ```

## Core Engineering Rules

### 1. Keep Shared Contracts Synchronized
- [shared/api-contract.md](shared/api-contract.md) and [shared/telemetry.schema.json](shared/telemetry.schema.json) are the single source of truth between `backend/` and `frontend/`.
- Any change to `/api/v1/*` endpoints, `/ws/v1/telemetry` frames, error codes, or telemetry fields **must** update both contract files alongside the backend and frontend implementation in the same PR.
- No undocumented breaking changes to `/api/v1/*` or `/ws/v1/telemetry`. All timestamps must be ISO-8601 UTC ending in `Z`.

### 2. Zero Fake Telemetry (`null` -> `—` Rule)
- **Never** invent, hardcode, interpolate, or zero-fill unavailable hardware measurements.
- Backend collectors must return `null` (with an accurate `status` such as `"unavailable"`, `"not_present"`, `"sleeping"`, or `"partial"`, and an explanatory `error`/`reason`) whenever a sensor is absent or requires elevated Ring0 privileges.
- Frontend formatters (see `frontend/src/lib/format.ts`) and UI components must render `null`, `undefined`, or non-finite values as `—`, **never** as `0`.

### 3. Safe Power & Destructive Action Testing
- Never run tests or scripts that exercise `/api/v1/system/shutdown` or `/api/v1/system/restart` against a live host without setting `ZOR_DISABLE_POWER_EXECUTION=1`.
- Preserve all confirmation-challenge, PID reuse (`expected_create_time`), critical-process, CSRF, Origin, and loopback setup protections.

## Running Tests & Quality Checks

### Backend (`pytest`)
Run from the repository root (sets `ZOR_DISABLE_POWER_EXECUTION=1` automatically):
```powershell
.\scripts\test.ps1
```
To include live host hardware collector tests:
```powershell
.\scripts\test.ps1 -LiveHardware
```

### Frontend (`frontend/`)
```powershell
cd frontend
npm run typecheck
npm run lint
npm test
```
Additional verification commands when modifying UI bundles or flows:
```powershell
npm run build      # TypeScript check + production Vite build
npm run test:e2e   # Playwright end-to-end suite
```

## Pull Request Expectations

- **Before opening a PR:**
  - Verify `.\scripts\test.ps1` passes (and `.\scripts\test.ps1 -LiveHardware` when changing collectors or hardware probes).
  - Verify `npm run typecheck`, `npm run lint` (`--max-warnings 0`), and `npm test` all pass with zero warnings or errors.
  - Run `npm run build` if your changes affect the unified frontend bundle.
- **Keep PRs focused and verifiable:**
  - Describe what changed, why, how it behaves under non-elevated Windows privileges, and which checks you ran.
  - Never commit `.env` files, secrets, SQLite databases (`data/*.db*`), log files, or build outputs (`frontend/dist/`, `dist/`, `build/`).
  - Follow line-ending rules defined in [.gitattributes](.gitattributes).
