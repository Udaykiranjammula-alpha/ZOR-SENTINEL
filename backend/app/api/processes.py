"""Process inventory, safe process termination, Windows services, and startup endpoints."""

from __future__ import annotations

import asyncio
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query, Request

from app.api.deps import ApiError, get_client_ip, get_db, get_pipeline, get_security, require_auth
from app.core.time_utils import format_utc
from app.models.api import (
    PaginationMeta,
    ProcessTerminateRequest,
    ProcessTerminateResponse,
    ProcessesResponse,
    ServicesResponse,
    ServicesSummary,
    StartupResponse,
)
from app.services.database import DatabaseService
from app.services.pipeline import TelemetryPipeline
from app.services.security import AuthenticatedSession, SecurityService

router = APIRouter(prefix="/api/v1", tags=["processes_and_inventory"])


@router.get("/processes", response_model=ProcessesResponse)
async def get_processes(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    sort_by: Literal[
        "cpu_percent",
        "memory_rss_bytes",
        "pid",
        "name",
        "disk_bytes_per_sec",
        "gpu_percent",
        "threads",
        "create_time_utc",
    ] = Query(default="cpu_percent"),
    sort_order: Literal["asc", "desc"] = Query(default="desc"),
    search: Optional[str] = Query(default=None),
    status: Literal["all", "running", "sleeping", "stopped", "suspended"] = Query(default="all"),
    has_gpu: Optional[bool] = Query(default=None),
    _: AuthenticatedSession = Depends(require_auth),
    pipeline: TelemetryPipeline = Depends(get_pipeline),
) -> ProcessesResponse:
    snap = pipeline.process_collector.get_cached()
    if snap is None:
        snap = await pipeline.process_collector.poll()
    if snap is None:
        raise ApiError(503, "COLLECTORS_INITIALIZING", "Process collector is still initializing.")

    items = list(snap.items)
    if search:
        q = search.strip().lower()
        items = [
            p
            for p in items
            if q in p.name.lower() or (p.exe_path and q in p.exe_path.lower()) or q == str(p.pid)
        ]
    if status != "all":
        items = [p for p in items if p.status.lower() == status]
    if has_gpu is True:
        items = [p for p in items if (p.gpu_percent and p.gpu_percent > 0) or (p.gpu_vram_bytes and p.gpu_vram_bytes > 0)]
    elif has_gpu is False:
        items = [p for p in items if not (p.gpu_percent and p.gpu_percent > 0) and not (p.gpu_vram_bytes and p.gpu_vram_bytes > 0)]

    reverse = sort_order == "desc"

    def _sort_key(p):
        if sort_by == "name":
            return p.name.lower()
        if sort_by == "pid":
            return p.pid
        if sort_by == "disk_bytes_per_sec":
            return (p.disk_read_bytes_per_sec or 0.0) + (p.disk_write_bytes_per_sec or 0.0)
        if sort_by == "create_time_utc":
            return p.create_time_epoch or 0.0
        val = getattr(p, sort_by, None)
        return val if val is not None else -1.0

    items.sort(key=_sort_key, reverse=reverse)
    total = len(items)
    total_pages = max(1, (total + page_size - 1) // page_size)
    start = (page - 1) * page_size
    sliced = items[start : start + page_size]

    return ProcessesResponse(
        timestamp_utc=format_utc(),
        sequence=pipeline.current_sequence,
        status=snap.status,  # type: ignore[arg-type]
        source=snap.source,
        summary=snap.summary,
        pagination=PaginationMeta(
            page=page,
            page_size=page_size,
            total_items=total,
            total_pages=total_pages,
            has_next=page < total_pages,
            has_prev=page > 1,
        ),
        items=sliced,
    )


@router.post("/processes/{pid}/terminate", response_model=ProcessTerminateResponse)
async def terminate_process(
    pid: int,
    payload: ProcessTerminateRequest,
    request: Request,
    session: AuthenticatedSession = Depends(require_auth),
    security: SecurityService = Depends(get_security),
    db: DatabaseService = Depends(get_db),
    pipeline: TelemetryPipeline = Depends(get_pipeline),
) -> ProcessTerminateResponse:
    client_ip = get_client_ip(request)
    valid_token, token_err = security.consume_command_challenge(
        token=payload.confirmation_token,
        session=session,
        expected_action="process_terminate",
        expected_pid=pid,
        expected_create_time=payload.expected_create_time,
    )
    if not valid_token:
        db.append_audit(
            action="process.terminate",
            outcome="denied",
            actor=session.username,
            client_ip=client_ip,
            target=f"pid:{pid}",
            details={"reason": token_err},
        )
        raise ApiError(409, token_err, "Command confirmation token is invalid, expired, or mismatched.")

    ok, code, proc_name = await asyncio.to_thread(
        pipeline.process_collector.terminate_process_verified,
        pid,
        payload.expected_create_time,
        payload.force,
    )
    if not ok:
        db.append_audit(
            action="process.terminate",
            outcome="denied" if code in ("PROTECTED_PROCESS", "PERMISSION_DENIED") else "failed",
            actor=session.username,
            client_ip=client_ip,
            target=f"pid:{pid}",
            details={"code": code, "process_name": proc_name, "reason": payload.reason},
        )
        if code == "PROCESS_NOT_FOUND":
            raise ApiError(404, code, f"Process {pid} was not found.")
        if code == "PID_REUSE_MISMATCH":
            raise ApiError(409, code, f"Process {pid} creation time does not match expected identity (PID reuse detected).")
        if code == "PROTECTED_PROCESS":
            raise ApiError(403, code, f"Process '{proc_name or pid}' is a protected system/Sentinel process.")
        if code == "PERMISSION_DENIED":
            raise ApiError(403, code, f"Access denied when terminating process '{proc_name or pid}'.")
        raise ApiError(500, code, f"Process termination could not be confirmed ({code}).")

    db.append_audit(
        action="process.terminate",
        outcome="success",
        actor=session.username,
        client_ip=client_ip,
        target=f"pid:{pid}",
        details={"process_name": proc_name, "force": payload.force, "reason": payload.reason},
    )
    # Refresh process snapshot asynchronously
    await pipeline.process_collector.poll()
    return ProcessTerminateResponse(
        status="terminated",
        pid=pid,
        process_name=proc_name or f"pid-{pid}",
        verified_exited=True,
        timestamp_utc=format_utc(),
    )


@router.get("/services", response_model=ServicesResponse)
async def get_services(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    search: Optional[str] = Query(default=None),
    status: Literal["all", "running", "stopped", "paused"] = Query(default="all"),
    start_type: Literal["all", "automatic", "manual", "disabled", "boot", "system"] = Query(default="all"),
    _: AuthenticatedSession = Depends(require_auth),
    pipeline: TelemetryPipeline = Depends(get_pipeline),
) -> ServicesResponse:
    all_svcs = await asyncio.to_thread(pipeline.inventory.list_services_readonly)
    running_total = sum(1 for s in all_svcs if s.status == "running")
    stopped_total = sum(1 for s in all_svcs if s.status == "stopped")

    filtered = all_svcs
    if search:
        q = search.strip().lower()
        filtered = [s for s in filtered if q in s.name.lower() or q in s.display_name.lower()]
    if status != "all":
        filtered = [s for s in filtered if s.status == status]
    if start_type != "all":
        filtered = [s for s in filtered if s.start_type == start_type]

    filtered = sorted(filtered, key=lambda s: s.display_name.lower())
    total = len(filtered)
    total_pages = max(1, (total + page_size - 1) // page_size)
    start = (page - 1) * page_size
    return ServicesResponse(
        timestamp_utc=format_utc(),
        status="ok",
        source="win32_service",
        summary=ServicesSummary(total=len(all_svcs), running=running_total, stopped=stopped_total),
        pagination=PaginationMeta(
            page=page,
            page_size=page_size,
            total_items=total,
            total_pages=total_pages,
            has_next=page < total_pages,
            has_prev=page > 1,
        ),
        items=filtered[start : start + page_size],
    )


@router.get("/startup", response_model=StartupResponse)
async def get_startup_items(
    search: Optional[str] = Query(default=None),
    scope: Literal["all", "user", "machine"] = Query(default="all"),
    enabled: Literal["all", "true", "false"] = Query(default="all"),
    _: AuthenticatedSession = Depends(require_auth),
    pipeline: TelemetryPipeline = Depends(get_pipeline),
) -> StartupResponse:
    items = await asyncio.to_thread(pipeline.inventory.list_startup_readonly)
    if search:
        q = search.strip().lower()
        items = [x for x in items if q in x.name.lower() or q in x.command.lower()]
    if scope != "all":
        items = [x for x in items if x.scope == scope]
    if enabled != "all":
        want = enabled == "true"
        items = [x for x in items if x.enabled == want]
    return StartupResponse(
        timestamp_utc=format_utc(),
        status="ok",
        source="winreg+startup_folders",
        items=items,
    )
