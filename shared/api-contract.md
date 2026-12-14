# ZOR Sentinel — Shared API & Telemetry Contract

- **Contract Version:** `1.0.0` (Semantic Versioning; API prefix `/api/v1`, WebSocket `/ws/v1/telemetry`)
- **Default HTTP Base URL:** `http://127.0.0.1:8765`
- **Default WebSocket URL:** `ws://127.0.0.1:8765/ws/v1/telemetry`
- **Coordination Owners:** Backend (`backend/`, `shared/`, `scripts/`, `docs/`) ↔ Frontend (`frontend/`)

> **Strict Contract Rules**
> 1. All timestamps MUST be ISO-8601 UTC ending in `Z` (e.g. `2026-12-13T16:00:00.123Z`).
> 2. Unavailable measurements MUST be `null` and MUST NEVER be represented as `0`.
> 3. Every telemetry snapshot includes `schema_version`, `api_version`, `sequence`, `timestamp_utc`, `freshness`, `collectors` (with per-domain `source`, `status`, `updated_at_utc`, `age_ms`, `error`).
> 4. All example payloads in this document are **DOCUMENTED EXAMPLES ONLY** and NOT live hardware measurements.
> 5. No undocumented breaking changes may be made to `/api/v1/*` or `/ws/v1/telemetry`.

---

## 1. Connection, Freshness & Availability States

### Snapshot `freshness`
- `"live"`: Core collectors updated within `stale_after_ms` (default `5000` ms).
- `"degraded"`: Live cycle active, but one or more non-critical collectors are `"partial"`, `"unavailable"`, or `"error"`.
- `"stale"`: Backend snapshot age exceeds `stale_after_ms` (e.g., system wake/suspend transition or stalled collector).
- `"initializing"`: Backend started and waiting for the initial baseline sampling interval to complete.

### Domain & Sensor `status`
- `"ok"`: All expected metrics for the domain/sensor collected cleanly.
- `"partial"`: Core metrics collected, optional/privileged sensors unavailable (`null`).
- `"unavailable"`: Hardware provider absent or permission-denied; numeric values are `null`.
- `"sleeping"`: Dedicated GPU is in low-power/D3cold sleep state; queried without waking it.
- `"not_present"`: Hardware does not exist on this system (e.g., battery on a desktop).
- `"stale"`: Cached reading older than expected collector interval.
- `"error"`: Collector encountered an exception (isolated; never crashes backend).

---

## 2. Measurement Units

| Metric Category | Canonical Unit | JSON Suffix / Key |
|---|---|---|
| Utilization / Progress / Wear / Health | Percent (`0..100`) | `*_percent` |
| Temperatures | Degrees Celsius | `*_c` |
| Clock Frequencies | Megahertz | `*_mhz` |
| Memory / VRAM / Storage Size | Bytes (integer) | `*_bytes` |
| Throughput (Disk / Network) | Bytes per second | `*_bytes_per_sec` / `*_bps` |
| Link Speed | Megabits per second | `link_speed_mbps` |
| Power | Watts (CPU/GPU) or Milliwatts (Battery) | `*_w`, `*_mw` |
| Energy Capacity | Milliwatt-hours | `*_mwh` |
| Voltage | Volts (sensors) or Millivolts (Battery) | `V` / `*_mv` |
| Fan Speed | Revolutions per minute or Percent | `*_rpm`, `*_percent` |
| Memory Transfer Rate | Megatransfers per second | `*_mts` |
| Duration / Runtime / Uptime | Seconds or Milliseconds | `*_seconds`, `*_ms` |
| IOPS | Operations per second | `*_iops` |

---

## 3. Standard Error Format

All HTTP `4xx` / `5xx` errors return:

```json
{
  "error": {
    "code": "CONFIRMATION_INVALID_OR_EXPIRED",
    "message": "Confirmation token has expired or was already used.",
    "details": {
      "action": "process_terminate"
    },
    "request_id": "req_7c1d9e0f2a4b",
    "timestamp_utc": "2026-12-13T16:00:00.123Z"
  }
}
```

### Standard Error Codes
| HTTP Status | `error.code` | Meaning |
|---|---|---|
| `400` | `CONFIRMATION_REQUIRED` | Destructive command missing `confirm: true` or `confirmation_token`. |
| `401` | `AUTH_REQUIRED` | Missing, expired, or revoked session. |
| `401` | `INVALID_CREDENTIALS` | Wrong username or password. |
| `403` | `AUTH_NOT_INITIALIZED` | Account not yet created via `/api/v1/auth/setup`. |
| `403` | `SETUP_FORBIDDEN` | Initial setup already completed or attempted from non-loopback IP. |
| `403` | `CSRF_INVALID` | Missing or invalid `X-CSRF-Token` for cookie-authenticated mutation. |
| `403` | `ORIGIN_FORBIDDEN` | Request `Origin` not allowed by CORS/Origin policy. |
| `403` | `PROTECTED_PROCESS` | Refused attempt to terminate critical Windows or ZOR Sentinel process. |
| `403` | `PERMISSION_DENIED` | OS access denied (e.g., insufficient privileges for target process). |
| `404` | `NOT_FOUND` | Endpoint or resource ID not found. |
| `404` | `PROCESS_NOT_FOUND` | Target PID no longer exists. |
| `409` | `PID_REUSE_MISMATCH` | Live process creation timestamp does not match `expected_create_time`. |
| `409` | `CONFIRMATION_INVALID_OR_EXPIRED` | Command token expired, already consumed, or bound to another target/session. |
| `413` | `PAYLOAD_TOO_LARGE` | Request body exceeded size limit. |
| `422` | `VALIDATION_ERROR` | Schema or parameter bounds check failed. |
| `429` | `RATE_LIMITED` | Too many login attempts or API requests; check `Retry-After` header. |
| `500` | `INTERNAL_ERROR` | Unexpected server error (sanitized; details logged internally). |

---

## 4. Authentication & Security Flow

ZOR Sentinel uses **local-first session authentication** with **no hardcoded passwords**.

### 4.1 Initial Setup (First Launch)
1. Frontend calls `GET /api/v1/auth/status` (no auth required).
   - If `initialized === false` and `setup_allowed === true` (loopback only), show first-run setup UI.
2. Frontend submits `POST /api/v1/auth/setup` with `{ "username": "admin", "password": "<min 10 chars>" }`.
   - Password is hashed with Argon2id.
   - Server creates session and sets `HttpOnly`, `SameSite=Lax` cookie `zor_session` AND returns `access_token` + `csrf_token`.

### 4.2 Login & Session Usage
1. `POST /api/v1/auth/login` with `{ "username": "...", "password": "..." }`.
   - Rate-limited per client IP and username.
   - Response sets `zor_session` cookie and returns JSON:
     ```json
     {
       "access_token": "opaque_session_token",
       "token_type": "bearer",
       "csrf_token": "opaque_csrf_token",
       "expires_at_utc": "2026-12-14T04:00:00.000Z",
       "user": {
         "username": "admin"
       }
     }
     ```
2. **Client Authentication Options:**
   - **Browser Cookie Mode:** Send requests with `credentials: "include"`. For any mutating request (`POST`, `PATCH`, `DELETE`) except `/auth/login` and `/auth/setup`, include header `X-CSRF-Token: <csrf_token>`.
   - **Bearer Mode (Tauri / API Clients):** Send `Authorization: Bearer <access_token>`. CSRF header is not required when `Authorization: Bearer` is used.
3. `POST /api/v1/auth/logout`: Revokes session server-side and clears `zor_session` cookie.

### 4.3 WebSocket Authentication
`WS /ws/v1/telemetry` authenticates via ANY of:
1. Valid `zor_session` cookie sent automatically on same-origin / allowed-origin WS handshake.
2. `Authorization: Bearer <access_token>` header on WS upgrade.
3. Single-use ticket query parameter `?ticket=<ws_ticket>` obtained from `POST /api/v1/auth/ws-ticket` (30-second TTL, one-time use).
4. First-message authentication frame `{ "type": "auth", "token": "<access_token>" }` sent within 5 seconds of connection open.

Unauthenticated WebSocket connections are closed with code `4401` (`Authentication required`).

---

## 5. REST Endpoints Reference

### 5.1 Health & Auth Endpoints (Unauthenticated where noted)

#### `GET /api/v1/health` *(Unauthenticated)*
Returns minimal liveness and readiness information without exposing sensitive host details.
- **Response `200 OK` (Example):**
```json
{
  "status": "ok",
  "service": "zor-sentinel-backend",
  "api_version": "1.0.0",
  "timestamp_utc": "2026-12-13T16:00:00.123Z",
  "uptime_seconds": 420,
  "auth_initialized": true,
  "collectors_ready": true,
  "freshness": "live"
}
```

#### `GET /api/v1/auth/status` *(Unauthenticated)*
```json
{
  "initialized": true,
  "authenticated": false,
  "setup_allowed": false,
  "username": null,
  "session_expires_at_utc": null
}
```

#### `POST /api/v1/auth/setup` *(Unauthenticated, loopback-only, first-run only)*
- Request: `{ "username": "string (3..64 chars)", "password": "string (10..128 chars)" }`
- Response `201 Created`: same shape as `/api/v1/auth/login`.

#### `POST /api/v1/auth/login` *(Unauthenticated, rate-limited)*
- Request: `{ "username": "string", "password": "string" }`
- Response `200 OK`: `{ "access_token", "token_type": "bearer", "csrf_token", "expires_at_utc", "user": { "username" } }`

#### `POST /api/v1/auth/logout` *(Authenticated)*
- Response `200 OK`: `{ "status": "logged_out", "timestamp_utc": "..." }`

#### `POST /api/v1/auth/ws-ticket` *(Authenticated)*
- Response `200 OK`: `{ "ticket": "one_time_ws_ticket", "expires_in_seconds": 30, "expires_at_utc": "..." }`

---

### 5.2 Core System & Telemetry Endpoints *(All Authenticated)*

#### `GET /api/v1/system`
Static/slow-changing host hardware and OS inventory (omits serial numbers and sensitive machine identifiers).
- **Response `200 OK` (Example):**
```json
{
  "api_version": "1.0.0",
  "timestamp_utc": "2026-12-13T16:00:00.123Z",
  "status": "ok",
  "hostname": "WORKSTATION-01",
  "os": {
    "name": "Microsoft Windows 11 Pro",
    "version": "10.0.26100",
    "build": "26100",
    "architecture": "AMD64"
  },
  "hardware": {
    "manufacturer": "ASUSTeK COMPUTER INC.",
    "model": "Example Laptop Model",
    "bios_version": "306",
    "bios_manufacturer": "American Megatrends International, LLC."
  },
  "cpu": {
    "model": "Example 8-Core CPU",
    "architecture": "x86_64",
    "physical_cores": 8,
    "logical_cores": 16,
    "max_clock_mhz": 3100
  },
  "gpus": [
    {
      "id": "nvidia:0000:01:00.0",
      "name": "Example Dedicated GPU",
      "vendor": "nvidia",
      "gpu_type": "dedicated",
      "vram_total_bytes": 4294967296,
      "driver_version": "595.79"
    }
  ],
  "memory": {
    "total_physical_bytes": 17179869184,
    "rated_speed_mts": 5600,
    "configured_speed_mts": 4800,
    "slot_count_populated": 1
  },
  "boot_time_utc": "2026-12-13T15:12:00.000Z",
  "uptime_seconds": 2880,
  "power_source": "ac"
}
```

#### `GET /api/v1/capabilities`
Reports actual hardware provider support, privilege state, and reasons for any unavailable sensors.
- **Response `200 OK` (Example):**
```json
{
  "api_version": "1.0.0",
  "timestamp_utc": "2026-12-13T16:00:00.123Z",
  "platform": "windows",
  "is_elevated": false,
  "features": {
    "cpu_monitoring": { "supported": true, "status": "available", "source": "psutil+pdh", "requires_admin": false, "reason": null },
    "gpu_nvml": { "supported": true, "status": "available", "source": "nvml", "requires_admin": false, "reason": null },
    "gpu_pdh": { "supported": true, "status": "available", "source": "windows_pdh", "requires_admin": false, "reason": null },
    "memory_extended": { "supported": true, "status": "available", "source": "win32_api+pdh", "requires_admin": false, "reason": null },
    "storage_io": { "supported": true, "status": "available", "source": "pdh+psutil", "requires_admin": false, "reason": null },
    "storage_smart": { "supported": false, "status": "partial", "source": "wmi_storage", "requires_admin": true, "reason": "Detailed SMART reliability counters require administrator privileges on some NVMe controllers." },
    "network_io": { "supported": true, "status": "available", "source": "psutil+iphlpapi", "requires_admin": false, "reason": null },
    "network_connections": { "supported": true, "status": "available", "source": "psutil", "requires_admin": false, "reason": null },
    "thermal_lhm": { "supported": true, "status": "partial", "source": "lhm_bridge", "requires_admin": true, "reason": "CPU/EC Ring0 sensors require elevated privileges; GPU and NVMe sensors available where supported." },
    "thermal_wmi": { "supported": true, "status": "available", "source": "win32_thermal_zone", "requires_admin": false, "reason": null },
    "battery_metrics": { "supported": true, "status": "available", "source": "win32_battery_ioctl+wmi", "requires_admin": false, "reason": null },
    "process_management": { "supported": true, "status": "available", "source": "psutil+pdh", "requires_admin": false, "reason": null },
    "process_termination": { "supported": true, "status": "available", "source": "win32_process", "requires_admin": false, "reason": "System/elevated processes require administrator privileges." },
    "services_readonly": { "supported": true, "status": "available", "source": "win32_service", "requires_admin": false, "reason": null },
    "startup_readonly": { "supported": true, "status": "available", "source": "winreg+startup_folders", "requires_admin": false, "reason": null },
    "history_sqlite": { "supported": true, "status": "available", "source": "sqlite_wal", "requires_admin": false, "reason": null },
    "diagnostics_alerts": { "supported": true, "status": "available", "source": "rule_engine", "requires_admin": false, "reason": null },
    "remote_power_actions": { "supported": true, "status": "available", "source": "win32_shutdown", "requires_admin": false, "reason": null },
    "tailscale_detected": { "supported": false, "status": "unavailable", "source": "tailscale_cli", "requires_admin": false, "reason": "Tailscale CLI not detected on host." }
  }
}
```

#### `GET /api/v1/metrics`
Returns the latest complete `TelemetrySnapshot` conforming strictly to `shared/telemetry.schema.json`.
*(See Section 7 for the full example `TelemetrySnapshot` payload.)*

---

### 5.3 Storage, Network & Battery Endpoints *(Authenticated)*

#### `GET /api/v1/storage`
Returns `{ "api_version", "timestamp_utc", "sequence", "storage": <StorageTelemetry> }`.

#### `GET /api/v1/network`
Query parameters:
- `include_connections`: boolean (default `true`)
- `protocol`: `"all" | "tcp" | "udp"` (default `"all"`)
- `state`: optional TCP state filter (e.g., `"ESTABLISHED"`, `"LISTEN"`)
- `search`: optional IP/port/process substring
- `page`: int (default `1`), `page_size`: int (`1..200`, default `50`)

Returns `{ "api_version", "timestamp_utc", "sequence", "network": <NetworkTelemetry>, "connections_pagination": <Pagination>, "connections": [ { "protocol", "local_address", "local_port", "remote_address", "remote_port", "state", "pid", "process_name" } ] }`.

#### `GET /api/v1/battery`
Returns `{ "api_version", "timestamp_utc", "sequence", "battery": <BatteryTelemetry>, "recent_events": [ { "timestamp_utc", "charge_percent", "ac_connected", "charging_state", "discharge_rate_mw", "charge_rate_mw" } ] }`.

---

### 5.4 Processes, Services & Startup *(Authenticated)*

#### `GET /api/v1/processes`
Query parameters:
- `page`: integer `>= 1` (default `1`)
- `page_size`: integer `1..200` (default `50`)
- `sort_by`: `"cpu_percent" | "memory_rss_bytes" | "pid" | "name" | "disk_bytes_per_sec" | "gpu_percent" | "threads" | "create_time_utc"` (default `"cpu_percent"`)
- `sort_order`: `"asc" | "desc"` (default `"desc"`)
- `search`: string (matches process name, exe path, or PID)
- `status`: `"all" | "running" | "sleeping" | "stopped" | "suspended"` (default `"all"`)
- `has_gpu`: boolean (optional)

Response (`200 OK`):
```json
{
  "api_version": "1.0.0",
  "timestamp_utc": "2026-12-13T16:00:00.123Z",
  "sequence": 42,
  "status": "ok",
  "source": "psutil+windows_pdh",
  "summary": {
    "total_processes": 215,
    "total_threads": 2840,
    "running_processes": 4
  },
  "pagination": {
    "page": 1,
    "page_size": 50,
    "total_items": 215,
    "total_pages": 5,
    "has_next": true,
    "has_prev": false
  },
  "items": [
    {
      "pid": 14020,
      "ppid": 12640,
      "name": "example-app.exe",
      "exe_path": "C:\\Program Files\\Example\\example-app.exe",
      "username": "WORKSTATION-01\\User",
      "status": "running",
      "cpu_percent": 4.2,
      "memory_rss_bytes": 245760000,
      "memory_private_bytes": 198420480,
      "memory_percent": 1.43,
      "threads": 24,
      "handles": 640,
      "create_time_utc": "2026-12-13T15:30:10.500Z",
      "create_time_epoch": 1797175810.5,
      "gpu_percent": 1.8,
      "gpu_vram_bytes": 134217728,
      "disk_read_bytes_per_sec": 0.0,
      "disk_write_bytes_per_sec": 16384.0,
      "is_protected": false,
      "protection_reason": null
    }
  ]
}
```
> Note: `cpu_percent` is system-normalized (`0..100%` across all logical processors, matching Windows Task Manager).

#### `GET /api/v1/services` *(Read-only)*
Query parameters: `page`, `page_size`, `search`, `status` (`all|running|stopped|paused`), `start_type` (`all|automatic|manual|disabled`).
Returns `{ "api_version", "timestamp_utc", "status", "source", "summary": { "total", "running", "stopped" }, "pagination", "items": [ { "name", "display_name", "status", "start_type", "pid", "bin_path", "username", "description" } ] }`.

#### `GET /api/v1/startup` *(Read-only)*
Query parameters: `search`, `scope` (`all|user|machine`), `enabled` (`all|true|false`).
Returns `{ "api_version", "timestamp_utc", "status", "source", "items": [ { "id", "name", "command", "executable_path", "location", "scope", "publisher", "enabled" } ] }`.

---

### 5.5 Historical Analytics & CSV Export *(Authenticated)*

#### `GET /api/v1/history`
Query parameters:
- `from`: ISO-8601 UTC timestamp (default: 1 hour ago)
- `to`: ISO-8601 UTC timestamp (default: now)
- `resolution`: `"auto" | "1s" | "10s" | "1m"` (default `"auto"` — picks `1s` for `<= 10m` in-memory/recent, `10s` for `<= 6h`, `1m` for `> 6h`)
- `metrics`: comma-separated keys (optional)
- `limit`: integer `1..5000` (default `1000`)

Response `200 OK` (Example):
```json
{
  "api_version": "1.0.0",
  "from_utc": "2026-12-13T15:00:00.000Z",
  "to_utc": "2026-12-13T16:00:00.000Z",
  "resolution_used": "10s",
  "point_count": 360,
  "retention_days": 30,
  "aggregates": {
    "cpu_util_percent": { "min": 2.1, "max": 64.5, "avg": 11.4, "latest": 8.2, "peak_at_utc": "2026-12-13T15:42:10.000Z", "unit": "%" },
    "cpu_temp_c": { "min": 46.0, "max": 78.2, "avg": 56.8, "latest": 54.0, "peak_at_utc": "2026-12-13T15:42:20.000Z", "unit": "°C" },
    "gpu_util_percent": { "min": 0.0, "max": 48.0, "avg": 6.5, "latest": 3.0, "peak_at_utc": "2026-12-13T15:20:00.000Z", "unit": "%" },
    "gpu_temp_c": { "min": 42.0, "max": 62.0, "avg": 48.4, "latest": 47.0, "peak_at_utc": "2026-12-13T15:20:10.000Z", "unit": "°C" },
    "mem_util_percent": { "min": 52.0, "max": 68.4, "avg": 61.2, "latest": 62.0, "peak_at_utc": "2026-12-13T15:45:00.000Z", "unit": "%" }
  },
  "points": [
    {
      "timestamp_utc": "2026-12-13T15:59:50.000Z",
      "cpu_util_avg": 8.2,
      "cpu_util_max": 12.5,
      "cpu_temp_avg": 54.0,
      "cpu_temp_max": 55.1,
      "gpu_util_avg": 3.0,
      "gpu_temp_avg": 47.0,
      "mem_util_avg": 62.0,
      "commit_util_avg": 59.8,
      "disk_read_bps_avg": 102400.0,
      "disk_write_bps_avg": 49152.0,
      "net_up_bps_avg": 18432.0,
      "net_down_bps_avg": 124928.0,
      "battery_percent_avg": 100.0
    }
  ]
}
```

#### `GET /api/v1/history/export`
Query parameters: `from`, `to`, `resolution` (`10s` | `1m` | `auto`), `format=csv`.
Returns `text/csv; charset=utf-8` with `Content-Disposition: attachment` and formula-injection safe columns.

---

### 5.6 Alerts, Settings, Audit & Remote Commands *(Authenticated)*

#### `GET /api/v1/alerts`
Query parameters: `state` (`all|active|acknowledged|resolved`), `severity` (`all|warning|critical`), `page`, `page_size`.
Response items include: `id`, `rule_id`, `title`, `severity`, `state`, `metric_name`, `current_value`, `threshold_value`, `unit`, `explanation`, `triggered_at_utc`, `last_seen_at_utc`, `acknowledged_at_utc`, `acknowledged_by`, `resolved_at_utc`.

#### `POST /api/v1/alerts/{id}/acknowledge`
Body (optional): `{ "note": "Investigating background build" }`. Returns updated `AlertItem`.

#### `GET /api/v1/settings` & `PATCH /api/v1/settings`
Configures bounded sampling intervals, retention days (`1..365`), and alert rule thresholds/hysteresis/cooldowns/min-durations.

#### `GET /api/v1/audit`
Query parameters: `page`, `page_size`, `action`, `outcome` (`success|denied|failed|all`).
Returns paginated immutable audit records: `{ id, timestamp_utc, actor, client_ip, action, target, outcome, details }`.

#### Command Confirmation Flow (`POST /api/v1/commands/challenge`)
Destructive actions require a short-lived single-use challenge token (60s TTL, bound to user session + exact action + target):
1. Client requests challenge:
   `POST /api/v1/commands/challenge`
   Body:
   - Process terminate: `{ "action": "process_terminate", "target": { "pid": 14020, "expected_create_time": 1797175810.5 } }`
   - Shutdown: `{ "action": "system_shutdown", "target": { "delay_seconds": 10 } }`
   - Restart: `{ "action": "system_restart", "target": { "delay_seconds": 10 } }`
2. Server responds `200 OK`:
   ```json
   {
     "confirmation_token": "cmd_opaque_token",
     "action": "process_terminate",
     "target": { "pid": 14020, "expected_create_time": 1797175810.5, "process_name": "example-app.exe" },
     "expires_at_utc": "2026-12-13T16:01:00.123Z",
     "ttl_seconds": 60,
     "warning": "Terminating a process immediately closes it and may cause unsaved data loss."
   }
   ```
3. Client executes confirmed action:
   - `POST /api/v1/processes/{pid}/terminate`
     Body: `{ "confirm": true, "confirmation_token": "cmd_opaque_token", "expected_create_time": 1797175810.5, "force": false, "reason": "User requested" }`
     Response `200 OK`: `{ "status": "terminated", "pid": 14020, "process_name": "example-app.exe", "verified_exited": true, "timestamp_utc": "..." }`
   - `POST /api/v1/system/shutdown`
     Body: `{ "confirm": true, "confirmation_token": "cmd_opaque_token", "delay_seconds": 10, "force": false, "reason": "Planned maintenance" }`
     Response `202 Accepted`: `{ "status": "scheduled", "action": "shutdown", "delay_seconds": 10, "timestamp_utc": "..." }`
   - `POST /api/v1/system/restart`
     Body: `{ "confirm": true, "confirmation_token": "cmd_opaque_token", "delay_seconds": 10, "force": false, "reason": "Applying updates" }`
     Response `202 Accepted`: `{ "status": "scheduled", "action": "restart", "delay_seconds": 10, "timestamp_utc": "..." }`

---

## 6. WebSocket Protocol (`WS /ws/v1/telemetry`)

### 6.1 Server -> Client Messages
Every frame includes `type`, `timestamp_utc`, and `sequence`.
- `welcome`: Sent on auth success:
  ```json
  {
    "type": "welcome",
    "api_version": "1.0.0",
    "timestamp_utc": "2026-12-13T16:00:00.100Z",
    "sequence": 0,
    "connection_id": "ws_01abc",
    "heartbeat_interval_ms": 15000,
    "snapshot_interval_ms": 1000
  }
  ```
- `telemetry`: Full live snapshot (`data` validates against `shared/telemetry.schema.json`):
  ```json
  {
    "type": "telemetry",
    "timestamp_utc": "2026-12-13T16:00:01.000Z",
    "sequence": 42,
    "data": { "...": "TelemetrySnapshot matching shared/telemetry.schema.json" }
  }
  ```
- `alert`: Emitted immediately when an alert is triggered, acknowledged, or resolved:
  ```json
  {
    "type": "alert",
    "timestamp_utc": "2026-12-13T16:00:01.050Z",
    "sequence": 42,
    "event": "triggered",
    "alert": { "...": "AlertItem" }
  }
  ```
- `heartbeat`: Emitted periodically if stream is idle.
- `pong`: `{ "type": "pong", "timestamp_utc": "...", "sequence": 42, "client_timestamp_ms": 1797177601000 }`
- `error`: `{ "type": "error", "timestamp_utc": "...", "sequence": 0, "code": "AUTH_REQUIRED", "message": "...", "recoverable": false }`

### 6.2 Client -> Server Messages
- `auth`: `{ "type": "auth", "token": "<access_token>" }`
- `ping`: `{ "type": "ping", "client_timestamp_ms": 1797177601000 }`
- `subscribe`: `{ "type": "subscribe", "channels": ["telemetry", "alerts"] }`

---

## 7. Documented Example `TelemetrySnapshot` Payload

> **EXAMPLE ONLY:** All numbers below are illustrative example values conforming to `shared/telemetry.schema.json`, NOT live readings from your system. Notice unavailable sensors (e.g., CPU package power without Ring0 access, GPU fan RPM on passive/EC-managed laptops, unsupported SMART counters) MUST be `null`.

```json
{
  "schema_version": "1.0.0",
  "api_version": "1.0.0",
  "sequence": 128,
  "timestamp_utc": "2026-12-13T16:00:00.123Z",
  "freshness": "live",
  "stale_after_ms": 5000,
  "host": {
    "hostname": "EXAMPLE-PC",
    "os": "Microsoft Windows 11 Pro"
  },
  "collectors": {
    "cpu": { "status": "partial", "source": "psutil+windows_pdh+win32_thermal_zone", "updated_at_utc": "2026-12-13T16:00:00.100Z", "age_ms": 23, "sample_interval_ms": 1000, "error": null },
    "memory": { "status": "ok", "source": "win32_globalmemorystatusex+getperformanceinfo", "updated_at_utc": "2026-12-13T16:00:00.102Z", "age_ms": 21, "sample_interval_ms": 1000, "error": null },
    "gpu": { "status": "ok", "source": "nvml+windows_pdh", "updated_at_utc": "2026-12-13T16:00:00.110Z", "age_ms": 13, "sample_interval_ms": 1000, "error": null },
    "storage": { "status": "partial", "source": "psutil+windows_pdh+wmi_storage", "updated_at_utc": "2026-12-13T16:00:00.115Z", "age_ms": 8, "sample_interval_ms": 1000, "error": null },
    "network": { "status": "ok", "source": "psutil+iphlpapi", "updated_at_utc": "2026-12-13T16:00:00.118Z", "age_ms": 5, "sample_interval_ms": 1000, "error": null },
    "thermals": { "status": "partial", "source": "nvml+win32_thermal_zone", "updated_at_utc": "2026-12-13T16:00:00.120Z", "age_ms": 3, "sample_interval_ms": 2000, "error": null },
    "battery": { "status": "ok", "source": "win32_battery_ioctl+wmi", "updated_at_utc": "2026-12-13T15:59:58.000Z", "age_ms": 2123, "sample_interval_ms": 5000, "error": null }
  },
  "cpu": {
    "status": "partial",
    "source": "psutil+windows_pdh+win32_thermal_zone",
    "sources": {
      "utilization": "psutil",
      "frequency": "windows_pdh",
      "temperature": "win32_thermal_zone",
      "power": null
    },
    "model": "Example 8-Core CPU",
    "architecture": "x86_64",
    "physical_cores": 8,
    "logical_cores": 16,
    "utilization_total_percent": 14.5,
    "utilization_user_percent": 9.8,
    "utilization_system_percent": 4.7,
    "utilization_idle_percent": 85.5,
    "per_core_utilization_percent": [22.0, 12.5, 18.0, 9.0, 14.0, 10.0, 15.0, 11.5, 19.0, 12.0, 16.5, 10.0, 13.0, 11.0, 20.0, 18.5],
    "frequency_current_mhz": 2950.0,
    "frequency_min_mhz": 400.0,
    "frequency_max_mhz": 3100.0,
    "per_core_frequency_mhz": null,
    "temperature_package_c": null,
    "temperature_c": 58.4,
    "power_package_w": null,
    "thermal_throttling": false,
    "throttle_reasons": [],
    "context_switches_per_sec": 18420.0,
    "interrupts_per_sec": 7120.0,
    "cpu_times_seconds": {
      "user": 1420.5,
      "system": 612.3,
      "idle": 41200.8,
      "interrupt": 48.2,
      "dpc": 21.4
    }
  },
  "memory": {
    "status": "ok",
    "source": "win32_globalmemorystatusex+getperformanceinfo",
    "physical_total_bytes": 16989728768,
    "physical_used_bytes": 10200000000,
    "physical_available_bytes": 6789728768,
    "physical_utilization_percent": 60.0,
    "committed_bytes": 16694464512,
    "commit_limit_bytes": 27727147008,
    "commit_utilization_percent": 60.2,
    "pagefile_total_bytes": 10737418240,
    "pagefile_used_bytes": 104857600,
    "pagefile_utilization_percent": 0.98,
    "cached_bytes": 427417600,
    "kernel_paged_bytes": 712345600,
    "kernel_nonpaged_bytes": 384512000,
    "pressure_level": "normal",
    "pressure_reason": null,
    "configured_speed_mts": 4800,
    "rated_speed_mts": 5600,
    "modules": [
      {
        "slot": "DIMM 0",
        "manufacturer": "Example Memory Inc.",
        "part_number": "EX-DDR5-16G",
        "capacity_bytes": 17179869184,
        "rated_speed_mts": 5600,
        "configured_speed_mts": 4800,
        "form_factor": "SODIMM",
        "memory_type": "DDR5"
      }
    ]
  },
  "gpus": [
    {
      "id": "nvidia:0000:01:00.0",
      "index": 0,
      "name": "Example Dedicated GPU",
      "vendor": "nvidia",
      "gpu_type": "dedicated",
      "status": "ok",
      "power_state": "low_power",
      "pstate": "P8",
      "driver_version": "595.79",
      "bus_id": "0000:01:00.0",
      "source": "nvml",
      "utilization_gpu_percent": 8.0,
      "utilization_memory_controller_percent": 5.0,
      "utilization_3d_percent": 8.0,
      "utilization_video_decode_percent": 0.0,
      "utilization_video_encode_percent": 0.0,
      "vram_total_bytes": 4294967296,
      "vram_used_bytes": 1325400064,
      "vram_available_bytes": 2969567232,
      "vram_utilization_percent": 30.86,
      "shared_memory_used_bytes": null,
      "temperature_c": 51.0,
      "clock_graphics_mhz": 210.0,
      "clock_memory_mhz": 405.0,
      "clock_graphics_max_mhz": 1740.0,
      "clock_memory_max_mhz": 6001.0,
      "power_draw_w": 4.2,
      "power_limit_w": 73.0,
      "power_default_limit_w": 75.0,
      "fan_speed_percent": null,
      "fan_speed_rpm": null,
      "thermal_throttling": false,
      "power_throttling": false,
      "throttle_reasons": [],
      "processes": [
        { "pid": 3140, "name": "browser.exe", "used_vram_bytes": 268435456, "type": "graphics" }
      ]
    }
  ],
  "storage": {
    "status": "partial",
    "source": "psutil+windows_pdh+wmi_storage",
    "total_read_bytes_per_sec": 122880.0,
    "total_write_bytes_per_sec": 65536.0,
    "physical_disks": [
      {
        "disk_id": "0",
        "model": "Example NVMe SSD 512GB",
        "media_type": "SSD",
        "bus_type": "NVMe",
        "size_bytes": 512110190592,
        "read_bytes_per_sec": 122880.0,
        "write_bytes_per_sec": 65536.0,
        "read_iops": 12.0,
        "write_iops": 8.0,
        "active_time_percent": 1.4,
        "queue_length": 0.02,
        "temperature_c": null,
        "health_status": "healthy",
        "smart_available": false,
        "smart_summary": null,
        "drive_letters": ["C:", "F:"]
      }
    ],
    "volumes": [
      {
        "id": "C:",
        "drive_letter": "C:",
        "mount_point": "C:\\",
        "label": "OS",
        "filesystem": "NTFS",
        "drive_type": "fixed",
        "total_bytes": 199014813696,
        "used_bytes": 160333721600,
        "available_bytes": 38681092096,
        "utilization_percent": 80.56,
        "is_accessible": true,
        "error": null
      }
    ]
  },
  "network": {
    "status": "ok",
    "source": "psutil+iphlpapi",
    "total_upload_bytes_per_sec": 12400.0,
    "total_download_bytes_per_sec": 98200.0,
    "total_bytes_sent": 428190210,
    "total_bytes_received": 1928374612,
    "active_interface_count": 1,
    "interfaces": [
      {
        "name": "Wi-Fi 2",
        "description": "Wireless USB Adapter",
        "interface_type": "wifi",
        "status": "up",
        "is_virtual": false,
        "ipv4_addresses": ["192.168.1.42"],
        "ipv6_addresses": [],
        "link_speed_mbps": 57.8,
        "upload_bytes_per_sec": 12400.0,
        "download_bytes_per_sec": 98200.0,
        "bytes_sent": 428190210,
        "bytes_received": 1928374612,
        "packets_sent": 320100,
        "packets_received": 890421,
        "errors_in": 0,
        "errors_out": 0,
        "drops_in": 0,
        "drops_out": 0
      }
    ]
  },
  "thermals": {
    "status": "partial",
    "source": "nvml+win32_thermal_zone",
    "lhm_available": false,
    "lhm_elevated": false,
    "lhm_error": "LibreHardwareMonitor Ring0 requires elevated privileges for motherboard EC/CPU sensors.",
    "summary": {
      "cpu_package_c": null,
      "gpu_c": 51.0,
      "storage_max_c": null,
      "motherboard_c": null,
      "acpi_thermal_zone_c": 58.4,
      "fan_max_rpm": null
    },
    "sensors": [
      {
        "id": "acpi:tz_thrm:temp",
        "name": "ACPI Thermal Zone (\\_TZ.THRM)",
        "hardware": "System ACPI",
        "hardware_type": "acpi",
        "category": "temperature",
        "value": 58.4,
        "unit": "°C",
        "min_observed": 52.0,
        "max_observed": 64.0,
        "source": "wmi",
        "status": "ok",
        "requires_admin": false
      },
      {
        "id": "nvml:gpu0:temp",
        "name": "GPU Core Temperature",
        "hardware": "Example Dedicated GPU",
        "hardware_type": "gpu",
        "category": "temperature",
        "value": 51.0,
        "unit": "°C",
        "min_observed": 44.0,
        "max_observed": 59.0,
        "source": "nvml",
        "status": "ok",
        "requires_admin": false
      }
    ]
  },
  "battery": {
    "present": true,
    "status": "ok",
    "source": "win32_battery_ioctl+wmi",
    "charge_percent": 100.0,
    "charge_percent_source": "os_estimate",
    "ac_connected": true,
    "charging_state": "full",
    "estimated_runtime_seconds": null,
    "estimated_runtime_is_estimate": true,
    "design_capacity_mwh": null,
    "full_charge_capacity_mwh": 37104,
    "remaining_capacity_mwh": 37104,
    "wear_percent": null,
    "health_percent": null,
    "cycle_count": null,
    "cycle_count_reported": false,
    "voltage_mv": 12553,
    "charge_rate_mw": 0,
    "discharge_rate_mw": 0,
    "chemistry": "LION",
    "battery_name": "A32-K55"
  },
  "alerts_summary": {
    "active_count": 0,
    "critical_count": 0,
    "warning_count": 0,
    "latest_active": []
  }
}
```
