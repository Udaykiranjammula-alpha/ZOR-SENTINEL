---
name: Bug Report
about: Report a bug, crash, UI issue, or telemetry discrepancy in ZOR Sentinel
title: "[Bug]: "
labels: ["bug"]
assignees: ""
---

> **Security notice:** Please do **not** report security vulnerabilities in public issues. Follow `SECURITY.md` and report them privately via the repository's **Security -> Advisories** tab.

## Summary
A clear and concise description of what happened vs. what you expected.

## Steps to Reproduce
1. Launch ZOR Sentinel via (`.\START-ZOR.ps1`, `.\START-ZOR.ps1 -App`, `.\START-ZOR.ps1 -Dev`, or portable build).
2. Navigate to `...` / call `...`.
3. Perform action `...`.
4. Observe error or unexpected behavior.

## Environment
- **ZOR Sentinel Version / Commit:** (e.g. `1.0.0` or commit SHA)
- **Launch Mode:** (Unified Browser / Desktop Tray `-App` / Dev Split `-Dev` / Portable ZIP / Tauri)
- **Windows Edition & Build:** (e.g. Windows 11 Pro `24H2`, Build `26100` — check via `winver`)
- **Privilege Mode:** (Standard User / Elevated Administrator)
- **Python / Node.js Version (if running from source):**

## Affected Subsystem & Diagnostics
- **Affected Area:** (e.g. Overview, CPU, GPU, Memory, Storage, Network, Thermals, Battery, Processes, Services, Security/Auth, Lifecycle Scripts)
- **Browser Console / UI Errors:**
  ```text
  Paste any browser DevTools console or network error responses here.
  ```
- **Backend / Launcher Logs (`data/logs/`):**
  ```text
  Paste relevant log lines here (redact session tokens, passwords, or private host details).
  ```
- **Relevant `/api/v1/health` or `/api/v1/capabilities` output (optional):**
  ```json
  ```

## Screenshots
If applicable, attach screenshots to help explain the issue.

## Checklist
- [ ] I searched existing issues to confirm this is not a duplicate.
- [ ] I removed any passwords, session cookies, `access_token` / `csrf_token` values, or sensitive host details from logs.
