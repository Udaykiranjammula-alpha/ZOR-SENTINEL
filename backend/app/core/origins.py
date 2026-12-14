"""Shared HTTP/WebSocket Origin allow-list and same-host Tailnet HTTPS validation."""

from __future__ import annotations

from typing import Mapping, Optional
from urllib.parse import urlparse

from app.config import AppSettings


def is_origin_allowed(
    origin: Optional[str],
    headers: Mapping[str, str],
    settings: AppSettings,
) -> bool:
    """Validate browser Origin against explicit allow-list or same-host Tailscale HTTPS proxy."""
    if not origin:
        return True

    cleaned = origin.strip()
    if cleaned in settings.allowed_origins:
        return True

    try:
        parsed = urlparse(cleaned)
    except ValueError:
        return False

    if parsed.scheme != "https" or not parsed.netloc or not parsed.hostname:
        return False

    # Allow same-origin Tailscale Serve HTTPS access without manual .env edits
    eff_host = (headers.get("x-forwarded-host") or headers.get("host") or "").split(",")[0].strip().lower()
    if parsed.hostname.lower().endswith(".ts.net") and eff_host and parsed.netloc.lower() == eff_host:
        return True

    return False
