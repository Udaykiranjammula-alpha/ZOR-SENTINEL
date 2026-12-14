# ZOR Sentinel — Frontend Handover

> Status: the 15 required screens are implemented against the real agent contract.
> Live telemetry, process inventory, services, startup items, history, alerts,
> capabilities, authentication and remote commands are wired. Missing sensors
> stay `—`; the UI never replaces a missing reading with zero.

---

## 1. Run it

```bash
cd frontend
npm install
npm run dev        # http://127.0.0.1:5173
npm run typecheck  # tsc --noEmit
npm run lint       # eslint, zero warnings allowed
npm test           # vitest: history parsing and unauthenticated states
npm run build      # tsc --noEmit && vite build
npm run preview    # serve dist on 127.0.0.1:4173
```

The agent default is `http://127.0.0.1:8765` with WebSocket
`ws://127.0.0.1:8765/ws/v1/telemetry`. Both are configurable in **Settings**.

The agent only accepts the allow-listed origins in `backend/app/config.py`.
`http://127.0.0.1:5173` and `:4173` are already listed for local development.

### First use

1. Start the agent.
2. Open Settings.
3. Sign in with the administrator account (or create it on first run when the
   agent reports `setup_allowed`).
4. The access token is stored in this browser under `zor.ui.v1`. The dashboard
   reconnects with it automatically.

---

## 2. Implemented screens

| Screen | Route | Data source |
| --- | --- | --- |
| Overview | `/` | live snapshot + process inventory + system info |
| Processor | `/processor` | live snapshot, bounded in-memory history |
| Graphics | `/graphics` | live snapshot |
| Memory | `/memory` | live snapshot + process inventory |
| Storage | `/storage` | live snapshot |
| Network | `/network` | live snapshot |
| Thermals | `/thermals` | live snapshot sensors and fans |
| Battery | `/battery` | live snapshot |
| Processes | `/processes` | `GET /api/v1/processes` (paginated, search, sort, status) |
| Services | `/services` | `GET /api/v1/services` (filter and paginate, read-only) |
| Startup | `/startup` | `GET /api/v1/startup` (filter, read-only) |
| Analytics | `/analytics` | `GET /api/v1/history` + CSV export |
| Alerts | `/alerts` | `GET /api/v1/alerts` + local rules + acknowledge |
| Remote | `/remote` | capabilities, power challenge/execute, process link |
| Settings | `/settings` | appearance, connection, sign-in, reset |

Global shell: collapsible sidebar, mobile drawer and bottom bar, command
palette (`Ctrl/Cmd + K`), connection status with age, light/dark/system
appearance, reduced-motion support.

---

## 3. Architecture

```
src/lib/api/types.ts        frontend domain types
src/lib/api/normalize.ts    snake_case wire contract -> camelCase domain
src/lib/api/client.ts       typed HTTP client, auth, errors, endpoints
src/lib/realtime/socket.ts  one WebSocket per tab, backoff, stale timer
src/lib/store/telemetry.ts  snapshot, bounded live history, processes, alerts
src/lib/store/preferences.ts persisted connection, appearance, cadence
src/lib/alerts/localRules.ts local threshold rules (labelled "local rule")
src/lib/router.ts           hash router, no routing dependency
src/components/layout/*     AppShell, Sidebar, Toolbar, MobileNav, palette
src/components/pages/*      one component per screen
src/components/providers/TelemetryProvider.tsx  socket + REST fallback + queries
tests/history.test.ts       history wire format and null-sensor honesty
tests/unauthenticated.test.ts  REST 401/403 and WebSocket 4401 handling
```

### Data rules

- `normalizeSnapshot` accepts the documented payload (`timestamp_utc`, `cpu`,
  `gpus`, `memory`, `storage.volumes`, `network.interfaces`, `thermals`,
  `battery`, `alerts_summary`). It maps snake_case fields and never invents a
  value: absent or invalid numbers become `null`.
- Process inventory is **not** part of the snapshot. It comes from
  `/api/v1/processes`; the provider refreshes it on the cadence in Settings.
- `TelemetryProvider` keeps the WebSocket as the primary source. If the socket
  is not live, it polls `/api/v1/metrics` every 5 seconds so the UI still shows
  real readings with an honest age.
- Live charts use a 720-sample in-memory buffer. Analytics is a separate query
  against the agent database, so a long time range does not depend on the tab
  staying open.

### Authentication

- REST uses `Authorization: Bearer <token>` with `credentials: include`.
- Browsers cannot set headers on a WebSocket handshake, so the socket sends
  `{ "type": "auth", "token": … }` as its first frame, then
  `{ "type": "subscribe", "channels": ["telemetry", "alerts"] }`.
- The token is **not** placed in the WebSocket URL.
- `401/403` becomes an explicit "Authentication required" state; the socket
  stops retrying on `4401/4403/1008`.
- Sign-in, first-run setup, sign-out and "Test connection" live in Settings.

### Destructive commands

- Process termination calls `/api/v1/commands/challenge` first, shows the server
  warning, then sends the token with `expected_create_time`. Protected processes
  and processes without a creation time cannot be ended.
- Shutdown and restart use the same challenge flow with a chosen delay. The
  dialog states that the command is real.
- No destructive command was executed during verification.

---

## 4. Verified

Checked on 2026-12-14 with:

- `npm run typecheck` — 0 errors.
- `npm run lint` — 0 errors, 0 warnings.
- `npm run build` — success.
- Chromium through the Freebuff browser at 1440×900 and 390×844.
- A second agent instance on port 8766 with a temporary database, so the
  existing agent database was not touched.

Results:

| Check | Result |
| --- | --- |
| Live WebSocket telemetry | CPU, GPU, memory, network, storage, thermals, battery showed real host values |
| Overview, Processor, Graphics, Memory, Storage, Network, Thermals, Battery | Render real data; no horizontal overflow at either size |
| Processes | 336 real processes, sorting, pagination, protected rows disabled |
| Services | 326 services, running/stopped summary, filters |
| Startup | 6 entries, scope and enabled filters |
| Analytics | 67 points, 3 charts, aggregate tiles, CSV button |
| Alerts | Server alert loaded; local-rule list present |
| Remote | Capability report; power buttons gated by capability |
| Remote shutdown (isolated agent, execution disabled) | Challenge dialog, confirmation, HTTP 202, agent log `suppressed shutdown`, UI confirmation shown |
| Remote restart (isolated agent, execution disabled) | Challenge dialog, confirmation, HTTP 202, agent log `suppressed restart`, UI confirmation shown |
| Process termination (throwaway `powershell.exe`) | Challenge, confirmation, `200`, process gone from the OS, row gone from the table, UI feedback shown |
| Settings | Test connection returned `ok · v1.0.0 · collectors ready`; sign-out and sign-in worked |
| Mobile | Rail hidden, bottom navigation shown, no overflow (390 px) |
| Console | No React errors; only expected WebSocket close warnings during hot reload |
| Missing sensors | Shown as `—`, with "sensor unavailable" where the hint could mislead |
| Automated tests | `npm test`: 2 files, 10 tests passed (5 history, 5 unauthenticated) |

Power tests used a second agent started with `ZOR_DISABLE_POWER_EXECUTION=1`,
so the agent logged and suppressed the action. The termination test used a
`powershell.exe` process that this session started, and confirmed it exited.

Not verified:

- Real shutdown and restart on a host (deliberately suppressed).
- Termination of another user's process, a protected process, or a process whose
  creation time changed between challenge and confirmation.
- Firefox, Safari/WebKit, a physical phone, screen readers, long-duration soak.
- A slow or lossy network, TLS/reverse-proxy deployment, and multiple users.
- The production agent on port 8765 needed a password I did not have; data
  rendering was verified against the isolated test agent with the same build.

---

## 5. Known limitations

1. **Token storage.** The bearer token is kept in `localStorage` under
   `zor.ui.v1` for this origin. That is convenient for a local desktop utility
   but any script on the origin could read it. A packaged Tauri build should
   move it to the OS keychain.
2. **Process table.** The table uses server pagination (100 rows per page)
   rather than a virtualised scroller. That bounds DOM size and is sufficient
   for the documented 200-row maximum, but it is not a 10,000-row grid.
3. **Agent settings.** `GET/PATCH /api/v1/settings` exists in the client but no
   screen edits retention or alert rule thresholds yet. Store, agent address,
   stale threshold and process cadence are configurable.
4. **CPU package temperature.** Without an elevated sensor bridge the agent
   reports `null`; the card says "sensor unavailable". The ACPI zone is shown
   separately in Thermals.
5. **Storage per-volume throughput.** The contract reports throughput per
   physical disk, not per volume. Volume rows show `—`; the aggregate disk
   throughput appears in Analytics and the live history buffer.
6. **History granularity.** Analytics uses the agent's `auto` resolution
   (`1s`/`10s`/`1m`). The 10-minute range asks for `1s`; wider ranges use auto.
7. **Bundle size.** ECharts is split into its own chunk but the main bundle is
   still about 1.2 MB minified (267 kB gzip). Route-level code splitting is the
   next performance step.
8. **Remote actions.** Capability flags come from the agent. If it reports that
   remote power actions are unavailable, the buttons stay disabled with the
   reported reason.
9. **Test scope.** `npm test` covers history parsing, the 401/403 REST states
   and the 4401/`AUTH_REQUIRED` WebSocket states. Screens and destructive dialogs
   are still checked by hand; there is no browser end-to-end suite.
10. **WS reconnect on tab visibility.** Reconnecting when the tab becomes
    visible again is deliberate; it guarantees a fresh baseline after a
    suspend. It also produces a close warning in the console during hot reload.

---

## 6. Next steps

1. Add a Settings section for retention, sampling intervals and alert rules
   using `PATCH /api/v1/settings`.
2. Move the token to the OS keychain in the Tauri packaging phase.
3. Add route-level dynamic imports for the chart and table screens.
4. Extend the Vitest set with snapshot null handling and alert mapping, then
   add a small Playwright smoke suite for the five primary screens.
5. Surface network connections (`/api/v1/network`) and per-process GPU memory
   in the interface; both are already in the contract.
6. Surface audit log (`/api/v1/audit`) beside Remote actions.

---

## 7. Notes for the backend owner

- The frontend consumes exactly the documented paths and field names.
  `ENDPOINTS` in `src/lib/api/client.ts` is the single list.
- WebSocket alerts may arrive as `{ type: "alert", alert: { … } }`; the socket
  reads `alert`, `payload` or `data`.
- The socket tolerates `heartbeat`, `welcome` and `pong` frames; only
  `telemetry`, `snapshot` and `update` carry a snapshot.
- History points are read with `timestamp_utc`; aggregate keys are expected as
  `cpu_util_percent`, `mem_util_percent`, `gpu_util_percent`, `cpu_temp_c`.
- If a field is renamed, update `normalize.ts` (aliases live there) and keep the
  API version available in `/api/v1/health`.
- An unauthenticated WebSocket close currently logs a `WebSocketDisconnected`
  stack trace from `ws.py` (the handler closes the socket twice). The client
  handles the close correctly, but the agent log is noisy.

---

ZOR SENTINEL — observe precisely, act deliberately.
