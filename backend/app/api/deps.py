"""Shared FastAPI dependencies, custom ApiError exception, and auth/CSRF enforcement."""

from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import Depends, Request

from app.config import AppSettings
from app.services.database import DatabaseService
from app.services.diagnostics import DiagnosticsEngine
from app.services.pipeline import TelemetryPipeline
from app.services.power import PowerManagementService
from app.services.security import AuthenticatedSession, SecurityService


class ApiError(Exception):
    """Structured API error rendered into shared/api-contract.md error envelope."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: Optional[Dict[str, Any]] = None,
        headers: Optional[Dict[str, str]] = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or {}
        self.headers = headers or {}


def get_app_settings(request: Request) -> AppSettings:
    return request.app.state.settings


def get_db(request: Request) -> DatabaseService:
    return request.app.state.db


def get_security(request: Request) -> SecurityService:
    return request.app.state.security


def get_pipeline(request: Request) -> TelemetryPipeline:
    return request.app.state.pipeline


def get_diagnostics(request: Request) -> DiagnosticsEngine:
    return request.app.state.diagnostics


def get_power_service(request: Request) -> PowerManagementService:
    return request.app.state.power_service


def get_client_ip(request: Request) -> str:
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def resolve_optional_session(
    request: Request,
    security: SecurityService = Depends(get_security),
) -> Optional[AuthenticatedSession]:
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        return security.validate_session_token(token, auth_mode="bearer")
    cookie_token = request.cookies.get("zor_session")
    if cookie_token:
        return security.validate_session_token(cookie_token, auth_mode="cookie")
    return None


def require_auth(
    request: Request,
    security: SecurityService = Depends(get_security),
) -> AuthenticatedSession:
    if not security.is_initialized():
        raise ApiError(
            status_code=403,
            code="AUTH_NOT_INITIALIZED",
            message="Initial account setup has not been completed yet.",
        )

    session = resolve_optional_session(request, security)
    if session is None:
        raise ApiError(
            status_code=401,
            code="AUTH_REQUIRED",
            message="Valid authentication credentials are required.",
        )

    if session.auth_mode == "cookie" and request.method.upper() in ("POST", "PATCH", "PUT", "DELETE"):
        csrf_hdr = request.headers.get("X-CSRF-Token")
        if not security.verify_csrf(session, csrf_hdr):
            raise ApiError(
                status_code=403,
                code="CSRF_INVALID",
                message="Missing or invalid X-CSRF-Token header for cookie-authenticated mutation.",
            )

    return session
