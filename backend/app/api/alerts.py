"""Alerts, settings, and audit log endpoints."""

from __future__ import annotations

import asyncio
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query, Request

from app.api.deps import (
    ApiError,
    get_client_ip,
    get_db,
    get_diagnostics,
    get_pipeline,
    require_auth,
)
from app.core.time_utils import format_utc
from app.models.api import (
    AlertAcknowledgeRequest,
    AlertItem,
    AlertsResponse,
    AuditResponse,
    SettingsResponse,
    UserSettingsPatch,
)
from app.services.database import DatabaseService
from app.services.diagnostics import DiagnosticsEngine, default_alert_rules
from app.services.pipeline import TelemetryPipeline
from app.services.security import AuthenticatedSession

router = APIRouter(prefix="/api/v1", tags=["alerts_settings_audit"])


@router.get("/alerts", response_model=AlertsResponse)
async def get_alerts(
    state: Literal["all", "active", "acknowledged", "resolved"] = Query(default="all"),
    severity: Literal["all", "warning", "critical"] = Query(default="all"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    _: AuthenticatedSession = Depends(require_auth),
    db: DatabaseService = Depends(get_db),
) -> AlertsResponse:
    items, pagination = await asyncio.to_thread(db.query_alerts, state, severity, page, page_size)
    return AlertsResponse(timestamp_utc=format_utc(), pagination=pagination, items=items)


@router.post("/alerts/{alert_id}/acknowledge", response_model=AlertItem)
async def acknowledge_alert(
    alert_id: str,
    request: Request,
    payload: Optional[AlertAcknowledgeRequest] = None,
    session: AuthenticatedSession = Depends(require_auth),
    diagnostics: DiagnosticsEngine = Depends(get_diagnostics),
    db: DatabaseService = Depends(get_db),
    pipeline: TelemetryPipeline = Depends(get_pipeline),
) -> AlertItem:
    note = payload.note if payload else None
    updated = await asyncio.to_thread(diagnostics.acknowledge_alert, alert_id, session.username, note)
    if updated is None:
        raise ApiError(404, "NOT_FOUND", f"Active alert '{alert_id}' not found.")

    db.append_audit(
        action="alert.acknowledge",
        outcome="success",
        actor=session.username,
        client_ip=get_client_ip(request),
        target=alert_id,
        details={"rule_id": updated.rule_id, "note": note},
    )
    await pipeline.broadcast_alert_event("acknowledged", updated.model_dump())
    return updated


@router.get("/settings", response_model=SettingsResponse)
def get_settings(
    _: AuthenticatedSession = Depends(require_auth),
    pipeline: TelemetryPipeline = Depends(get_pipeline),
) -> SettingsResponse:
    cfg = pipeline.get_user_settings().model_copy(deep=True)
    defaults = default_alert_rules()
    for k, v in defaults.items():
        cfg.alert_rules.setdefault(k, v)
    return SettingsResponse(timestamp_utc=format_utc(), settings=cfg)


@router.patch("/settings", response_model=SettingsResponse)
async def patch_settings(
    patch: UserSettingsPatch,
    request: Request,
    session: AuthenticatedSession = Depends(require_auth),
    pipeline: TelemetryPipeline = Depends(get_pipeline),
    db: DatabaseService = Depends(get_db),
) -> SettingsResponse:
    cur = pipeline.get_user_settings().model_copy(deep=True)
    defaults = default_alert_rules()
    for k, v in defaults.items():
        cur.alert_rules.setdefault(k, v)

    changed_fields = []
    if patch.retention_days is not None:
        cur.retention_days = patch.retention_days
        changed_fields.append("retention_days")
    if patch.fast_interval_ms is not None:
        cur.fast_interval_ms = patch.fast_interval_ms
        changed_fields.append("fast_interval_ms")
    if patch.processes_interval_ms is not None:
        cur.processes_interval_ms = patch.processes_interval_ms
        changed_fields.append("processes_interval_ms")
    if patch.battery_interval_ms is not None:
        cur.battery_interval_ms = patch.battery_interval_ms
        changed_fields.append("battery_interval_ms")
    if patch.alert_rules is not None:
        for rk, rv in patch.alert_rules.items():
            cur.alert_rules[rk] = rv
        changed_fields.append("alert_rules")

    await asyncio.to_thread(pipeline.update_user_settings, cur)
    db.append_audit(
        action="settings.update",
        outcome="success",
        actor=session.username,
        client_ip=get_client_ip(request),
        details={"changed": changed_fields},
    )
    return SettingsResponse(timestamp_utc=format_utc(), settings=cur)


@router.get("/audit", response_model=AuditResponse)
async def get_audit_logs(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    action: Optional[str] = Query(default=None),
    outcome: Literal["all", "success", "denied", "failed"] = Query(default="all"),
    _: AuthenticatedSession = Depends(require_auth),
    db: DatabaseService = Depends(get_db),
) -> AuditResponse:
    items, pagination = await asyncio.to_thread(db.query_audit, page, page_size, action, outcome)
    return AuditResponse(timestamp_utc=format_utc(), pagination=pagination, items=items)
