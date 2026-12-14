# Security Policy

## Supported Versions

Security fixes are applied to the latest release line on the `main` branch (`1.0.x`).

## Security Architecture Overview

ZOR Sentinel is designed around local-first operation, privilege separation, and explicit confirmation for destructive actions:

- **Local-First Loopback Binding (`127.0.0.1`):** By default, the backend binds exclusively to `127.0.0.1:8765`. It never exposes ports to the public internet, never configures UPnP/NAT-PMP router port forwarding, and never disables Windows Firewall. Initial administrator account creation (`/api/v1/auth/setup`) is strictly restricted to loopback clients (`127.0.0.1` / `::1`).
- **Private Remote Access via Tailscale:** To access ZOR Sentinel from another device (phone or laptop), keep the backend bound solely to `127.0.0.1:8765` and terminate HTTPS privately inside your Tailnet using `tailscale serve --bg http://127.0.0.1:8765`. Never use `tailscale funnel` or expose port `8765` directly to the public internet, restrict access with Tailscale ACLs, and set `ZOR_COOKIE_SECURE=true` only when all browser traffic uses HTTPS.
- **Destructive Power Action Safeguard (`ZOR_DISABLE_POWER_EXECUTION=1`):** Host shutdown and restart endpoints require a short-lived, single-use, session-bound confirmation challenge token. **Never** run destructive shutdown or restart tests against a live environment without `ZOR_DISABLE_POWER_EXECUTION=1` set (the automated backend test runner `scripts/test.ps1` and `backend/tests/conftest.py` enforce this flag automatically).
- **Read-Only Telemetry & Privilege Separation:** The server runs under standard user privileges by default, isolates optional Ring0/SMU sensor reads inside `ZorSensorBridge.exe`, hashes passwords with Argon2id, stores only SHA-256 session token digests, and enforces `X-CSRF-Token`, explicit `Origin` allow-listing, login rate limiting, and critical-process termination guards.

For full implementation details and setup instructions, see:
- [Security Architecture](docs/SECURITY.md)
- [Secure Private Remote Access (Tailscale HTTPS)](docs/REMOTE_ACCESS.md)

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, discussions, or pull requests.**

Report vulnerabilities privately using **GitHub Security Advisories**:

1. Open the repository's **Security** tab on GitHub.
2. Click **Advisories** -> **Report a vulnerability** to open a private draft advisory.
3. Include as much detail as possible:
   - Affected component, version, or commit hash
   - Clear reproduction steps or a minimal proof of concept
   - Expected vs. actual security impact (e.g., auth bypass, privilege escalation, origin/CSRF bypass, unintended OS action)
   - Any suggested remediation or mitigation

Maintainers will acknowledge your report, investigate and validate the issue privately, coordinate a fix before public disclosure, and credit you in the published advisory if desired.
