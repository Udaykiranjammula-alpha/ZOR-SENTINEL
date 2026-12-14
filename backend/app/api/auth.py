"""Authentication endpoints (/api/v1/auth/*)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request, Response

from app.api.deps import (
    ApiError,
    get_app_settings,
    get_client_ip,
    get_security,
    require_auth,
    resolve_optional_session,
)
from app.config import AppSettings
from app.core.time_utils import format_utc
from app.models.api import (
    AuthLoginRequest,
    AuthSessionResponse,
    AuthSetupRequest,
    AuthStatusResponse,
    AuthUserInfo,
    WsTicketResponse,
)
from app.services.security import AuthenticatedSession, SecurityService

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


def _set_session_cookie(response: Response, token: str, settings: AppSettings) -> None:
    response.set_cookie(
        key="zor_session",
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=settings.session_ttl_hours * 3600,
        path="/",
    )


@router.get("/status", response_model=AuthStatusResponse)
def auth_status(
    request: Request,
    security: SecurityService = Depends(get_security),
    session: AuthenticatedSession | None = Depends(resolve_optional_session),
) -> AuthStatusResponse:
    initialized = security.is_initialized()
    client_ip = get_client_ip(request)
    return AuthStatusResponse(
        initialized=initialized,
        authenticated=session is not None,
        setup_allowed=(not initialized) and security.is_loopback_ip(client_ip),
        username=session.username if session else None,
        session_expires_at_utc=session.expires_at_utc if session else None,
    )


@router.post("/setup", response_model=AuthSessionResponse, status_code=201)
def auth_setup(
    payload: AuthSetupRequest,
    request: Request,
    response: Response,
    security: SecurityService = Depends(get_security),
    settings: AppSettings = Depends(get_app_settings),
) -> AuthSessionResponse:
    client_ip = get_client_ip(request)
    if security.is_initialized():
        raise ApiError(403, "SETUP_FORBIDDEN", "Initial setup has already been completed.")
    if not security.is_loopback_ip(client_ip):
        raise ApiError(403, "SETUP_FORBIDDEN", "Initial account setup is restricted to loopback clients.")

    try:
        token, sess = security.setup_initial_user(payload.username, payload.password, client_ip)
    except PermissionError:
        raise ApiError(403, "SETUP_FORBIDDEN", "Initial setup has already been completed.")

    _set_session_cookie(response, token, settings)
    return AuthSessionResponse(
        access_token=token,
        csrf_token=sess.csrf_token,
        expires_at_utc=sess.expires_at_utc,
        user=AuthUserInfo(username=sess.username),
    )


@router.post("/login", response_model=AuthSessionResponse)
def auth_login(
    payload: AuthLoginRequest,
    request: Request,
    response: Response,
    security: SecurityService = Depends(get_security),
    settings: AppSettings = Depends(get_app_settings),
) -> AuthSessionResponse:
    if not security.is_initialized():
        raise ApiError(403, "AUTH_NOT_INITIALIZED", "Initial account setup is required before login.")

    client_ip = get_client_ip(request)
    rate_key = f"{client_ip}:{payload.username.lower()}"
    allowed, retry_after = security.check_login_rate_limit(rate_key)
    if not allowed:
        raise ApiError(
            429,
            "RATE_LIMITED",
            "Too many failed login attempts. Try again later.",
            details={"retry_after_seconds": retry_after},
            headers={"Retry-After": str(retry_after)},
        )

    res = security.authenticate_credentials(payload.username, payload.password, client_ip)
    if res is None:
        security.record_login_failure(rate_key)
        raise ApiError(401, "INVALID_CREDENTIALS", "Invalid username or password.")

    security.clear_login_failures(rate_key)
    token, sess = res
    _set_session_cookie(response, token, settings)
    return AuthSessionResponse(
        access_token=token,
        csrf_token=sess.csrf_token,
        expires_at_utc=sess.expires_at_utc,
        user=AuthUserInfo(username=sess.username),
    )


@router.post("/logout")
def auth_logout(
    request: Request,
    response: Response,
    session: AuthenticatedSession = Depends(require_auth),
    security: SecurityService = Depends(get_security),
) -> dict:
    security.logout(session, get_client_ip(request))
    response.delete_cookie("zor_session", path="/")
    return {"status": "logged_out", "timestamp_utc": format_utc()}


@router.post("/ws-ticket", response_model=WsTicketResponse)
def issue_ws_ticket(
    session: AuthenticatedSession = Depends(require_auth),
    security: SecurityService = Depends(get_security),
) -> WsTicketResponse:
    ticket, exp_utc = security.issue_ws_ticket(session)
    return WsTicketResponse(ticket=ticket, expires_in_seconds=30, expires_at_utc=exp_utc)
