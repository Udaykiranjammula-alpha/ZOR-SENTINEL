"""WebSocket real-time telemetry streaming endpoint (WS /ws/v1/telemetry)."""

from __future__ import annotations

import asyncio
import json
import secrets
from typing import Set

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.config import AppSettings
from app.core.time_utils import format_utc
from app.services.pipeline import TelemetryPipeline
from app.services.security import AuthenticatedSession, SecurityService

router = APIRouter(tags=["websocket"])


def _origin_allowed(origin: str | None, settings: AppSettings) -> bool:
    if not origin:
        return True  # Non-browser clients (e.g., native Tauri/Python CLI) may omit Origin
    return origin in settings.allowed_origins


@router.websocket("/ws/v1/telemetry")
async def telemetry_websocket(websocket: WebSocket) -> None:
    settings: AppSettings = websocket.app.state.settings
    security: SecurityService = websocket.app.state.security
    pipeline: TelemetryPipeline = websocket.app.state.pipeline

    origin = websocket.headers.get("origin")
    if not _origin_allowed(origin, settings):
        await websocket.close(code=4403, reason="Origin forbidden")
        return

    await websocket.accept()

    # Authenticate via explicit ticket, Authorization header, cookie, or first-frame auth
    session: AuthenticatedSession | None = None
    ticket = websocket.query_params.get("ticket")
    if ticket:
        session = security.consume_ws_ticket(ticket)
    else:
        auth_hdr = websocket.headers.get("authorization")
        if auth_hdr and auth_hdr.lower().startswith("bearer "):
            session = security.validate_session_token(auth_hdr[7:].strip(), auth_mode="bearer")

        if session is None:
            cookie_tok = websocket.cookies.get("zor_session")
            if cookie_tok:
                session = security.validate_session_token(cookie_tok, auth_mode="cookie")

        if session is None:
            try:
                raw = await asyncio.wait_for(websocket.receive_text(), timeout=5.0)
                msg = json.loads(raw)
                if isinstance(msg, dict) and msg.get("type") == "auth":
                    session = security.validate_session_token(str(msg.get("token", "")), auth_mode="bearer")
            except Exception:
                session = None

    if session is None:
        try:
            await websocket.send_json(
                {
                    "type": "error",
                    "timestamp_utc": format_utc(),
                    "sequence": pipeline.current_sequence,
                    "code": "AUTH_REQUIRED",
                    "message": "Authentication required for WebSocket telemetry.",
                    "recoverable": False,
                }
            )
        except Exception:
            pass
        await websocket.close(code=4401, reason="Authentication required")
        return

    conn_id = f"ws_{secrets.token_hex(6)}"
    channels: Set[str] = {"telemetry", "alerts"}
    send_lock = asyncio.Lock()

    async def _send_safe(payload: dict) -> None:
        async with send_lock:
            await websocket.send_json(payload)

    await _send_safe(
        {
            "type": "welcome",
            "api_version": settings.api_version,
            "timestamp_utc": format_utc(),
            "sequence": pipeline.current_sequence,
            "connection_id": conn_id,
            "heartbeat_interval_ms": settings.ws_heartbeat_interval_ms,
            "snapshot_interval_ms": pipeline.get_user_settings().fast_interval_ms,
        }
    )

    latest = pipeline.get_latest_snapshot()
    if latest is not None:
        await _send_safe(
            {
                "type": "telemetry",
                "timestamp_utc": latest.timestamp_utc,
                "sequence": latest.sequence,
                "data": latest.model_dump(),
            }
        )

    queue = await pipeline.subscribe()
    hb_sec = settings.ws_heartbeat_interval_ms / 1000.0

    async def _sender() -> None:
        try:
            while True:
                try:
                    frame = await asyncio.wait_for(queue.get(), timeout=hb_sec)
                    if frame.get("type") in channels:
                        await _send_safe(frame)
                except asyncio.TimeoutError:
                    await _send_safe(
                        {
                            "type": "heartbeat",
                            "timestamp_utc": format_utc(),
                            "sequence": pipeline.current_sequence,
                        }
                    )
        except (WebSocketDisconnect, asyncio.CancelledError):
            return

    async def _receiver() -> None:
        try:
            while True:
                raw_msg = await websocket.receive_text()
                try:
                    msg = json.loads(raw_msg)
                except ValueError:
                    continue
                if not isinstance(msg, dict):
                    continue
                mtype = msg.get("type")
                if mtype == "ping":
                    await _send_safe(
                        {
                            "type": "pong",
                            "timestamp_utc": format_utc(),
                            "sequence": pipeline.current_sequence,
                            "client_timestamp_ms": msg.get("client_timestamp_ms"),
                        }
                    )
                elif mtype == "subscribe":
                    req_channels = msg.get("channels")
                    if isinstance(req_channels, list):
                        valid = {str(c) for c in req_channels if str(c) in ("telemetry", "alerts")}
                        if valid:
                            channels.clear()
                            channels.update(valid)
                    await _send_safe(
                        {
                            "type": "subscribed",
                            "timestamp_utc": format_utc(),
                            "sequence": pipeline.current_sequence,
                            "channels": sorted(channels),
                        }
                    )
        except (WebSocketDisconnect, asyncio.CancelledError):
            return

    sender_task = asyncio.create_task(_sender())
    receiver_task = asyncio.create_task(_receiver())
    try:
        done, pending = await asyncio.wait(
            [sender_task, receiver_task],
            return_when=asyncio.FIRST_COMPLETED,
        )
        for p in pending:
            p.cancel()
        await asyncio.gather(*pending, return_exceptions=True)
        for d in done:
            exc = d.exception()
            if exc and not isinstance(exc, (WebSocketDisconnect, asyncio.CancelledError)):
                raise exc
    except WebSocketDisconnect:
        pass
    finally:
        await pipeline.unsubscribe(queue)
