## Summary
Describe what this pull request changes, why it is needed, and link any related issues (e.g. `Closes #123`).

## Type of Change
- [ ] Bug fix (non-breaking change that fixes an issue)
- [ ] Feature (new telemetry collector, UI capability, or diagnostic rule)
- [ ] Schema / API contract update (`shared/api-contract.md` or `shared/telemetry.schema.json`)
- [ ] Security / authentication / command-safety fix
- [ ] Refactor, performance improvement, or UI polish
- [ ] Packaging, lifecycle scripts, CI workflow, or documentation

## Affected Areas
- [ ] `backend/` (FastAPI routes, collectors, SQLite history, security)
- [ ] `frontend/` (React, TypeScript, Vite, ECharts)
- [ ] `shared/` (API contract / JSON Schema)
- [ ] `scripts/` / root `.ps1` / `src-tauri/` (setup, tray, portable packager, Tauri)
- [ ] `.github/` / `docs/`

## Telemetry & Security Checklist
- [ ] Unavailable or unprivileged sensors report `null` (rendered as `—`, never fabricated as `0`) with accurate `status` / `source` metadata.
- [ ] Any payload or endpoint changes stay synchronized with `shared/api-contract.md` and `shared/telemetry.schema.json`.
- [ ] Local-first security invariants are preserved (loopback defaults, origin validation, auth/CSRF checks, protected PID & confirmation guards).
- [ ] Behavior verified under standard (non-elevated) Windows privileges where applicable.
- [ ] No `.env` files, secrets, runtime databases (`data/*.db*`), log files, or build outputs (`frontend/dist/`, `dist/`, `build/`) are committed.

## Verification
Please check all checks that were run locally on Windows:
- [ ] Backend offline tests: `python -m pytest --ignore=tests/test_hardware_live.py` (with `ZOR_DISABLE_POWER_EXECUTION=1`, or `.\scripts\test.ps1`)
- [ ] Frontend typecheck & lint: `npm run typecheck` and `npm run lint`
- [ ] Frontend unit tests & build: `npm test` and `npm run build`
- [ ] Live hardware / E2E / manual smoke verification (e.g. `.\scripts\test.ps1 -LiveHardware` or `npm run test:e2e`; list OS build, elevation status, and GPU/CPU if tested):

## Screenshots / Reviewer Notes
Add screenshots (if UI changes) or notes for reviewers here.
