"""Historical telemetry query and CSV export endpoints."""

from __future__ import annotations

import asyncio
from datetime import timedelta
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query, Response

from app.api.deps import ApiError, get_db, require_auth
from app.core.time_utils import format_utc, parse_utc, utc_now
from app.models.api import HistoryResponse
from app.services.database import DatabaseService
from app.services.security import AuthenticatedSession

router = APIRouter(prefix="/api/v1/history", tags=["history"])


def _parse_range(from_str: Optional[str], to_str: Optional[str]):
    now = utc_now()
    try:
        to_dt = parse_utc(to_str) if to_str else now
        from_dt = parse_utc(from_str) if from_str else (to_dt - timedelta(hours=1))
    except ValueError as exc:
        raise ApiError(422, "VALIDATION_ERROR", f"Invalid ISO-8601 timestamp: {exc}")
    if from_dt > to_dt:
        raise ApiError(422, "VALIDATION_ERROR", "'from' timestamp must be earlier than or equal to 'to'.")
    return from_dt, to_dt


@router.get("", response_model=HistoryResponse)
async def get_history(
    from_ts: Optional[str] = Query(default=None, alias="from"),
    to_ts: Optional[str] = Query(default=None, alias="to"),
    resolution: Literal["auto", "1s", "10s", "1m"] = Query(default="auto"),
    limit: int = Query(default=2000, ge=1, le=10000),
    _: AuthenticatedSession = Depends(require_auth),
    db: DatabaseService = Depends(get_db),
) -> HistoryResponse:
    from_dt, to_dt = _parse_range(from_ts, to_ts)
    return await asyncio.to_thread(db.query_history, from_dt, to_dt, resolution, limit)


@router.get("/export")
async def export_history(
    from_ts: Optional[str] = Query(default=None, alias="from"),
    to_ts: Optional[str] = Query(default=None, alias="to"),
    resolution: Literal["auto", "1s", "10s", "1m"] = Query(default="auto"),
    format: Literal["csv"] = Query(default="csv"),
    _: AuthenticatedSession = Depends(require_auth),
    db: DatabaseService = Depends(get_db),
) -> Response:
    from_dt, to_dt = _parse_range(from_ts, to_ts)
    csv_text = await asyncio.to_thread(db.export_history_csv, from_dt, to_dt, resolution)
    stamp = format_utc().replace(":", "").replace("-", "").split(".")[0]
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="zor-sentinel-history-{stamp}.csv"',
            "Cache-Control": "no-store",
        },
    )
