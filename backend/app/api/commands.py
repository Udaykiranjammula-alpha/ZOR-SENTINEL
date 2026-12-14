"""Command challenge issuance and confirmed remote system power controls."""

from __future__ import annotations

import asyncio
from typing import Any, Dict

from fastapi import APIRouter, Depends, Request

from app.api.deps import (
    ApiError,
    get_app_settings,
    get_client_ip,
    get_db,
    get_power_service,
    get_security,
    require_auth,
)
from app.config import AppSettings
from app.core.protection import check_process_protection, verify_process_identity
from app.core.time_utils import format_utc
from app.models.api import (
    CommandChallengeRequest,
    CommandChallengeResponse,
    SystemPowerRequest,
    SystemPowerResponse,
)
from app.services.database import DatabaseService
from app.services.power import PowerManagementService
from app.services.security import AuthenticatedSession, SecurityService

router = APIRouter(prefix="/api/v1", tags=["commands"])


@router.post("/commands/challenge", response_model=CommandChallengeResponse)
async def create_command_challenge(
    payload: CommandChallengeRequest,
    request: Request,
    session: AuthenticatedSession = Depends(require_auth),
    security: SecurityService = Depends(get_security),
    settings: AppSettings = Depends(get_app_settings),
    db: DatabaseService = Depends(get_db),
) -> CommandChallengeResponse:
    target: Dict[str, Any] = dict(payload.target)
    warning = "Confirming this action will execute immediately on the host system."

    if payload.action == "process_terminate":
        pid = target.get("pid")
        expected_ct = target.get("expected_create_time")
        if not isinstance(pid, int) or expected_ct is None:
            raise ApiError(422, "VALIDATION_ERROR", "process_terminate challenge requires integer 'pid' and 'expected_create_time'.")

        ok, proc, err_code = await asyncio.to_thread(verify_process_identity, pid, float(expected_ct))
        if not ok or proc is None:
            if err_code == "PROCESS_NOT_FOUND":
                raise ApiError(404, err_code, f"Process {pid} not found.")
            if err_code == "PID_REUSE_MISMATCH":
                raise ApiError(409, err_code, f"Process {pid} creation time does not match expected process.")
            raise ApiError(403, err_code, f"Cannot inspect process {pid} ({err_code}).")

        pname = proc.name()
        try:
            exe_path = proc.exe()
        except Exception:
            exe_path = None
        prot = check_process_protection(pid, pname, exe_path)
        if prot.is_protected:
            raise ApiError(403, "PROTECTED_PROCESS", prot.reason or f"Process '{pname}' is protected.")

        target["process_name"] = pname
        warning = f"Terminating '{pname}' (PID {pid}) closes the process immediately and may cause unsaved data loss."
    elif payload.action == "system_shutdown":
        delay = int(target.get("delay_seconds", 5))
        if delay < 0 or delay > 300:
            raise ApiError(422, "VALIDATION_ERROR", "delay_seconds must be between 0 and 300.")
        target["delay_seconds"] = delay
        warning = f"The host computer will shut down in {delay} seconds."
    elif payload.action == "system_restart":
        delay = int(target.get("delay_seconds", 5))
        if delay < 0 or delay > 300:
            raise ApiError(422, "VALIDATION_ERROR", "delay_seconds must be between 0 and 300.")
        target["delay_seconds"] = delay
        warning = f"The host computer will restart in {delay} seconds."

    token, exp_utc = security.issue_command_challenge(session, payload.action, target)
    db.append_audit(
        action="command.challenge",
        outcome="success",
        actor=session.username,
        client_ip=get_client_ip(request),
        target=payload.action,
        details={"target": target},
    )
    return CommandChallengeResponse(
        confirmation_token=token,
        action=payload.action,
        target=target,
        expires_at_utc=exp_utc,
        ttl_seconds=settings.command_ttl_seconds,
        warning=warning,
    )


async def _handle_power_action(
    action_kind: str,  # "shutdown" | "restart"
    challenge_action: str,
    payload: SystemPowerRequest,
    request: Request,
    session: AuthenticatedSession,
    security: SecurityService,
    db: DatabaseService,
    power_svc: PowerManagementService,
) -> SystemPowerResponse:
    client_ip = get_client_ip(request)
    valid, err = security.consume_command_challenge(
        token=payload.confirmation_token,
        session=session,
        expected_action=challenge_action,
        expected_delay_seconds=payload.delay_seconds,
    )
    if not valid:
        db.append_audit(
            action=f"system.{action_kind}",
            outcome="denied",
            actor=session.username,
            client_ip=client_ip,
            details={"reason": err},
        )
        raise ApiError(409, err, "Command confirmation token is invalid, expired, or already used.")

    db.append_audit(
        action=f"system.{action_kind}",
        outcome="success",
        actor=session.username,
        client_ip=client_ip,
        details={"delay_seconds": payload.delay_seconds, "force": payload.force, "reason": payload.reason},
    )
    ok, msg = await asyncio.to_thread(
        power_svc.schedule_power_action,
        action_kind,
        payload.delay_seconds,
        payload.force,
        payload.reason,
    )
    if not ok:
        db.append_audit(
            action=f"system.{action_kind}",
            outcome="failed",
            actor=session.username,
            client_ip=client_ip,
            details={"error": msg},
        )
        raise ApiError(500, "POWER_COMMAND_FAILED", f"Failed to schedule {action_kind}: {msg}")

    return SystemPowerResponse(
        status="scheduled",
        action=action_kind,  # type: ignore[arg-type]
        delay_seconds=payload.delay_seconds,
        timestamp_utc=format_utc(),
    )


@router.post("/system/shutdown", response_model=SystemPowerResponse, status_code=202)
async def system_shutdown(
    payload: SystemPowerRequest,
    request: Request,
    session: AuthenticatedSession = Depends(require_auth),
    security: SecurityService = Depends(get_security),
    db: DatabaseService = Depends(get_db),
    power_svc: PowerManagementService = Depends(get_power_service),
) -> SystemPowerResponse:
    return await _handle_power_action(
        "shutdown", "system_shutdown", payload, request, session, security, db, power_svc
    )


@router.post("/system/restart", response_model=SystemPowerResponse, status_code=202)
async def system_restart(
    payload: SystemPowerRequest,
    request: Request,
    session: AuthenticatedSession = Depends(require_auth),
    security: SecurityService = Depends(get_security),
    db: DatabaseService = Depends(get_db),
    power_svc: PowerManagementService = Depends(get_power_service),
) -> SystemPowerResponse:
    return await _handle_power_action(
        "restart", "system_restart", payload, request, session, security, db, power_svc
    )
