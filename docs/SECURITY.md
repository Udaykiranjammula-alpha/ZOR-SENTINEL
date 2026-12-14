# ZOR Sentinel — Security Architecture

## 1. Core Security Principles
- **Local-First Binding:** By default, ZOR Sentinel binds exclusively to `127.0.0.1:8765`. It never exposes ports to the public internet, never configures UPnP/NAT-PMP router port forwarding, and never disables Windows Firewall.
- **No Hardcoded Credentials:** Initial setup requires creating an administrator account from a loopback client (`127.0.0.1` / `::1`) via `POST /api/v1/auth/setup` when `users` is empty.
- **Modern Password Hashing:** Passwords are hashed with **Argon2id** (`argon2-cffi`). Plaintext passwords are never stored or logged.
- **Session & Token Hygiene:**
  - Session tokens use 256-bit cryptographic randomness (`secrets.token_urlsafe(32)`).
  - SQLite stores only SHA-256 digests (`token_hash`) of issued session tokens.
  - Browser sessions use `HttpOnly`, `SameSite=Lax` cookies (`zor_session`), with automatic expiration and explicit revocation on logout.
  - Non-cookie clients (Tauri/CLI) use `Authorization: Bearer <token>`.
- **CSRF & Origin Protection:**
  - Mutating requests (`POST`, `PATCH`, `PUT`, `DELETE`) authenticated by cookie MUST supply `X-CSRF-Token` matching the session's CSRF token.
  - All mutating HTTP endpoints and WebSocket handshakes enforce explicit `Origin` allow-listing (`ZOR_ALLOWED_ORIGINS`). Wildcard `*` CORS with credentials is never used.
- **Rate Limiting & Payload Bounds:**
  - `POST /api/v1/auth/login` enforces sliding-window rate limiting per `(client_ip, username)` with `429 RATE_LIMITED` + `Retry-After`.
  - HTTP request payloads are capped at `1 MiB` (`413 PAYLOAD_TOO_LARGE`).

## 2. Destructive Action & Replay Protection
- **No Unrestricted Shell Execution:** ZOR Sentinel exposes no arbitrary command runner. Only bounded process termination and confirmed shutdown/restart exist.
- **Two-Step Challenge Flow:**
  1. Client requests a short-lived (60s TTL), single-use `confirmation_token` via `POST /api/v1/commands/challenge`, bound strictly to the authenticated session ID, action type, and target parameters.
  2. Execution (`POST /api/v1/processes/{pid}/terminate`, `/system/shutdown`, `/system/restart`) atomically consumes the `confirmation_token` and rejects expired, mismatched, or replayed tokens with `409 CONFIRMATION_INVALID_OR_EXPIRED`.
- **PID Reuse Protection & Critical Process Guard:**
  - Process termination requires `expected_create_time` and verifies `abs(live_create_time - expected_create_time) <= 0.05s`.
  - Kernel PIDs (`0`, `4`), ZOR Sentinel itself, `ZorSensorBridge.exe`, and critical Windows OS processes (`smss.exe`, `csrss.exe`, `wininit.exe`, `services.exe`, `lsass.exe`, `winlogon.exe`, `dwm.exe`, `svchost.exe`, etc.) are blocked with `403 PROTECTED_PROCESS`.
  - Termination waits for OS confirmation before reporting success.
- **Immutable Audit Trail:** Auth setup, logins, failed logins, logouts, settings updates, alert acknowledgements, command challenges, terminations, and power actions are recorded in SQLite `audit_log`.

## 3. Privilege Separation & Read-Only Hardware Monitoring
- The FastAPI web server and collectors run with **standard user privileges** by default.
- Hardware monitoring is strictly read-only: no fan curve overrides, voltage/clock overclocking, or BIOS modifications.
- Optional Ring0/SMU sensors (`ZorSensorBridge.exe` / LibreHardwareMonitor) are isolated in a separate child process; when unprivileged, unavailable CPU Ring0 sensors cleanly report `null` (`status: "unavailable"`, `requires_admin: true`).
