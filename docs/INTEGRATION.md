# ZOR Sentinel — Frontend & Client Integration Guide

## 1. Endpoints & Connection Defaults
- **HTTP API Base:** `http://127.0.0.1:8765`
- **WebSocket Stream:** `ws://127.0.0.1:8765/ws/v1/telemetry`
- **OpenAPI Interactive Docs:** `http://127.0.0.1:8765/api/v1/docs` (JSON spec at `/api/v1/openapi.json`)
- **Contract Files:**
  - [shared/api-contract.md](file:///F:/app/ZOR-SENTINEL/shared/api-contract.md)
  - [shared/telemetry.schema.json](file:///F:/app/ZOR-SENTINEL/shared/telemetry.schema.json)

## 2. Startup Sequence for Frontend Clients
1. Poll `GET /api/v1/health` until `collectors_ready: true` (or show initializing state).
2. Call `GET /api/v1/auth/status`:
   - If `initialized === false` and `setup_allowed === true`, display initial administrator creation form (`POST /api/v1/auth/setup`).
   - If `initialized === true` and `authenticated === false`, display login screen (`POST /api/v1/auth/login`).
3. Store `csrf_token` in memory when using cookie mode (`credentials: "include"`), or store `access_token` in memory for `Authorization: Bearer <token>` mode.
4. Fetch initial state:
   - `GET /api/v1/system` (host/hardware card)
   - `GET /api/v1/capabilities` (disable or annotate unsupported UI controls based on `features.*.supported` and `reason`)
   - `GET /api/v1/metrics` (initial snapshot)
5. Open WebSocket `ws://127.0.0.1:8765/ws/v1/telemetry`:
   - Cookie mode works automatically on same-origin / allowed-origin WS handshake.
   - Alternatively obtain a 30s single-use ticket via `POST /api/v1/auth/ws-ticket` and connect to `ws://127.0.0.1:8765/ws/v1/telemetry?ticket=<ticket>`.
   - Reconnect with exponential backoff (1s -> 2s -> 5s -> max 15s) on disconnect and mark dashboard `stale` if no `telemetry` or `heartbeat` arrives within `stale_after_ms`.

## 3. Handling `null` & Unsupported Sensors
- Never replace `null` values with `0`. Render `null` as `—` / `"Unavailable"` with the collector or capability `reason` tooltip.
- All state-changing mutations in cookie mode (`POST`, `PATCH`) must send `X-CSRF-Token`.
- Destructive operations (`process terminate`, `shutdown`, `restart`) must call `POST /api/v1/commands/challenge` first, display the returned `warning` to the user for explicit confirmation, and then submit the returned `confirmation_token`.
