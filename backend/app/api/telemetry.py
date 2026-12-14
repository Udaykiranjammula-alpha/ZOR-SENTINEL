"""Health, system info, capabilities, and live telemetry REST endpoints."""

from __future__ import annotations

import asyncio
import time
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query

from app.api.deps import ApiError, get_app_settings, get_pipeline, get_security, require_auth
from app.config import AppSettings
from app.core.time_utils import format_utc
from app.models.api import (
    BatteryExpandedResponse,
    CapabilitiesResponse,
    HealthResponse,
    NetworkExpandedResponse,
    PaginationMeta,
    StorageResponse,
    SystemInfoResponse,
)
from app.models.telemetry import TelemetrySnapshot
from app.services.pipeline import TelemetryPipeline
from app.services.security import AuthenticatedSession, SecurityService

router = APIRouter(prefix="/api/v1", tags=["telemetry"])


@router.get("/health", response_model=HealthResponse)
def get_health(
    settings: AppSettings = Depends(get_app_settings),
    pipeline: TelemetryPipeline = Depends(get_pipeline),
    security: SecurityService = Depends(get_security),
) -> HealthResponse:
    snap = pipeline.get_latest_snapshot()
    freshness = snap.freshness if snap else "initializing"
    return HealthResponse(
        status="ok" if pipeline.collectors_ready else "degraded",
        service=settings.service_name,
        api_version=settings.api_version,
        timestamp_utc=format_utc(),
        uptime_seconds=max(0, int(time.monotonic() - pipeline.started_mono)),
        auth_initialized=security.is_initialized(),
        collectors_ready=pipeline.collectors_ready,
        freshness=freshness,
    )


@router.get("/system", response_model=SystemInfoResponse)
def get_system_info(
    _: AuthenticatedSession = Depends(require_auth),
    pipeline: TelemetryPipeline = Depends(get_pipeline),
) -> SystemInfoResponse:
    return pipeline.inventory.get_system_info(pipeline.get_latest_snapshot())


@router.get("/capabilities", response_model=CapabilitiesResponse)
def get_capabilities(
    _: AuthenticatedSession = Depends(require_auth),
    pipeline: TelemetryPipeline = Depends(get_pipeline),
) -> CapabilitiesResponse:
    return pipeline.inventory.get_capabilities(pipeline.get_latest_snapshot())


@router.get("/metrics", response_model=TelemetrySnapshot)
def get_metrics(
    _: AuthenticatedSession = Depends(require_auth),
    pipeline: TelemetryPipeline = Depends(get_pipeline),
) -> TelemetrySnapshot:
    snap = pipeline.get_latest_snapshot()
    if snap is None:
        raise ApiError(503, "COLLECTORS_INITIALIZING", "Telemetry pipeline is still initializing.")
    return snap


@router.get("/storage", response_model=StorageResponse)
def get_storage(
    _: AuthenticatedSession = Depends(require_auth),
    pipeline: TelemetryPipeline = Depends(get_pipeline),
) -> StorageResponse:
    snap = pipeline.get_latest_snapshot()
    if snap is None:
        raise ApiError(503, "COLLECTORS_INITIALIZING", "Storage telemetry is still initializing.")
    return StorageResponse(
        api_version=snap.api_version,
        timestamp_utc=snap.timestamp_utc,
        sequence=snap.sequence,
        storage=snap.storage,
    )


@router.get("/network", response_model=NetworkExpandedResponse)
async def get_network(
    include_connections: bool = Query(default=True),
    protocol: Literal["all", "tcp", "udp"] = Query(default="all"),
    state: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    _: AuthenticatedSession = Depends(require_auth),
    pipeline: TelemetryPipeline = Depends(get_pipeline),
) -> NetworkExpandedResponse:
    snap = pipeline.get_latest_snapshot()
    if snap is None:
        raise ApiError(503, "COLLECTORS_INITIALIZING", "Network telemetry is still initializing.")

    connections = []
    if include_connections:
        all_conns = await asyncio.to_thread(pipeline.network_collector.get_active_connections)
        for c in all_conns:
            if protocol != "all" and c.protocol != protocol:
                continue
            if state and (not c.state or c.state.upper() != state.strip().upper()):
                continue
            if search:
                q = search.strip().lower()
                hay = f"{c.local_address}:{c.local_port} {c.remote_address or ''}:{c.remote_port or ''} {c.process_name or ''} {c.pid or ''}".lower()
                if q not in hay:
                    continue
            connections.append(c)

    total = len(connections)
    total_pages = max(1, (total + page_size - 1) // page_size)
    start = (page - 1) * page_size
    sliced = connections[start : start + page_size]

    return NetworkExpandedResponse(
        api_version=snap.api_version,
        timestamp_utc=snap.timestamp_utc,
        sequence=snap.sequence,
        network=snap.network,
        connections_pagination=PaginationMeta(
            page=page,
            page_size=page_size,
            total_items=total,
            total_pages=total_pages,
            has_next=page < total_pages,
            has_prev=page > 1,
        ),
        connections=sliced,
    )


@router.get("/battery", response_model=BatteryExpandedResponse)
def get_battery(
    _: AuthenticatedSession = Depends(require_auth),
    pipeline: TelemetryPipeline = Depends(get_pipeline),
) -> BatteryExpandedResponse:
    snap = pipeline.get_latest_snapshot()
    if snap is None:
        raise ApiError(503, "COLLECTORS_INITIALIZING", "Battery telemetry is still initializing.")
    return BatteryExpandedResponse(
        api_version=snap.api_version,
        timestamp_utc=snap.timestamp_utc,
        sequence=snap.sequence,
        battery=snap.battery,
        recent_events=pipeline.battery_collector.get_recent_events(),
    )
