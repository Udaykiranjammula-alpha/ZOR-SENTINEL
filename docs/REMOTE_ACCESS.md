# ZOR Sentinel — Secure Private Remote Access (Tailscale HTTPS)

ZOR Sentinel binds strictly to `127.0.0.1:8765` by default and should **never** be exposed directly to the public internet or router port forwarding.

For remote access from Android, iPhone, or another computer, use **Tailscale** with private HTTPS termination (`tailscale serve`), keeping the backend bound solely to `127.0.0.1:8765`.

## Prerequisites
1. Install Tailscale on the monitored Windows 11 host and on your remote device (Android, iPhone, laptop), signed into the same private Tailnet.
2. Enable **MagicDNS** and **HTTPS Certificates** in your Tailscale Admin Console.
3. Complete initial ZOR Sentinel account setup locally on `127.0.0.1` before enabling remote access (remote setup is blocked by policy).

## Expose Privately Inside Your Tailnet (HTTPS)
Run on the Windows host:

```powershell
# Proxy private Tailnet HTTPS (port 443) -> local ZOR Sentinel backend (127.0.0.1:8765)
tailscale serve --bg http://127.0.0.1:8765
```

Check active Tailscale Serve status:

```powershell
tailscale serve status
```

You will see your private Tailnet HTTPS URL, for example:
`https://<your-pc-name>.<tailnet-name>.ts.net`

## Automatic Origin Resolution (Unified Architecture)
ZOR Sentinel automatically handles Tailscale Serve HTTPS origins cleanly out of the box:
- **Backend Origin & WebSocket Check ([backend/app/core/origins.py](../backend/app/core/origins.py)):** Accepts `https://<host>.ts.net` requests when `Origin` matches `Host` or `X-Forwarded-Host` over HTTPS, while continuing to reject cross-origin or unencrypted remote origins.
- **Frontend Mobile Origin ([preferences.ts](../frontend/src/lib/store/preferences.ts)):** When opened from `https://<your-pc-name>.<tailnet-name>.ts.net` on Android, iPhone, or another computer, ZOR Sentinel automatically targets `window.location.origin` (the Tailscale Serve URL) instead of `127.0.0.1`.

## Optional Strict `.env` Pinning & Secure Cookies
If you want to explicitly pin your Tailnet URL or enable secure-only cookies, add the following to `backend/.env`:

```env
ZOR_ALLOWED_ORIGINS=["http://127.0.0.1:8765","http://localhost:8765","https://<your-pc-name>.<tailnet-name>.ts.net"]
ZOR_COOKIE_SECURE=true
```

> Note: Keep `ZOR_COOKIE_SECURE=false` when accessing over plain HTTP on `http://127.0.0.1:8765`, and set `ZOR_COOKIE_SECURE=true` only when all browser access goes over HTTPS (`tailscale serve`).

Then restart ZOR Sentinel cleanly:

```powershell
.\STOP-ZOR.ps1
.\START-ZOR.ps1 -NoBrowser
```

## Disable Remote Access
To immediately stop Tailnet HTTPS exposure:

```powershell
tailscale serve off
```

## Tailscale ACL Recommendation
Restrict access to port `443` on your monitored Windows host to only your own user/devices in your Tailscale ACL policy, and never use `tailscale funnel` (which exposes endpoints to the public internet).
