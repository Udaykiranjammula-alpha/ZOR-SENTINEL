"""Tests for SQLite WAL persistence, downsampling, history queries, CSV injection protection, and retention."""

from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone

from app.core.time_utils import format_utc
from app.models.telemetry import (
    AlertsSummary,
    BatteryTelemetry,
    CollectorMeta,
    CpuSources,
    CpuTelemetry,
    HostSummary,
    MemoryTelemetry,
    NetworkTelemetry,
    StorageTelemetry,
    TelemetrySnapshot,
    ThermalsSummary,
    ThermalsTelemetry,
)
from app.services.database import DatabaseService


def _make_snap(seq: int, dt: datetime, cpu_util: float, cpu_temp: float | None) -> TelemetrySnapshot:
    ts = format_utc(dt)
    meta = CollectorMeta(status="ok", source="test", updated_at_utc=ts, age_ms=10, sample_interval_ms=1000, error=None)
    return TelemetrySnapshot(
        sequence=seq,
        timestamp_utc=ts,
        freshness="live",
        stale_after_ms=5000,
        host=HostSummary(hostname="TEST", os="Windows 11"),
        collectors={k: meta for k in ("cpu", "memory", "gpu", "storage", "network", "thermals", "battery")},
        cpu=CpuTelemetry(
            status="ok",
            source="test",
            sources=CpuSources(),
            utilization_total_percent=cpu_util,
            temperature_c=cpu_temp,
        ),
        memory=MemoryTelemetry(
            status="ok",
            source="test",
            physical_total_bytes=16_000_000_000,
            physical_used_bytes=8_000_000_000,
            physical_available_bytes=8_000_000_000,
            physical_utilization_percent=50.0,
            commit_utilization_percent=55.0,
            pressure_level="normal",
        ),
        gpus=[],
        storage=StorageTelemetry(status="ok", source="test", total_read_bytes_per_sec=100.0, total_write_bytes_per_sec=200.0),
        network=NetworkTelemetry(
            status="ok", source="test", total_upload_bytes_per_sec=50.0, total_download_bytes_per_sec=150.0, active_interface_count=1
        ),
        thermals=ThermalsTelemetry(
            status="ok", source="test", lhm_available=False, lhm_elevated=False, summary=ThermalsSummary()
        ),
        battery=BatteryTelemetry(present=True, status="ok", source="test", charge_percent=88.0, charging_state="discharging"),
        alerts_summary=AlertsSummary(active_count=0, critical_count=0, warning_count=0, latest_active=[]),
    )


def test_wal_mode_and_downsampling_queries(db_service: DatabaseService) -> None:
    mode = db_service._require_conn().execute("PRAGMA journal_mode;").fetchone()[0]
    assert mode.lower() == "wal"

    base = datetime(2026, 12, 13, 15, 0, 0, tzinfo=timezone.utc)
    # Feed 25 seconds across two 10s buckets and one 1m bucket
    for i in range(25):
        db_service.ingest_snapshot(_make_snap(i + 1, base + timedelta(seconds=i), cpu_util=10.0 + i, cpu_temp=50.0 + i * 0.5))
    db_service.flush_pending_history(force_open_buckets=True)

    # 1s ring query
    hist_1s = db_service.query_history(base, base + timedelta(seconds=30), resolution="1s")
    assert hist_1s.resolution_used == "1s"
    assert hist_1s.point_count == 25
    assert hist_1s.aggregates["cpu_util_percent"].min == 10.0
    assert hist_1s.aggregates["cpu_util_percent"].max == 34.0

    # 10s downsampled SQLite query
    hist_10s = db_service.query_history(base, base + timedelta(seconds=30), resolution="10s")
    assert hist_10s.resolution_used == "10s"
    assert hist_10s.point_count == 3  # buckets 00, 10, 20
    assert hist_10s.points[0].cpu_util_avg == 14.5  # avg(10..19)
    assert hist_10s.points[0].cpu_util_max == 19.0

    # 1m downsampled SQLite query
    hist_1m = db_service.query_history(base, base + timedelta(seconds=60), resolution="1m")
    assert hist_1m.resolution_used == "1m"
    assert hist_1m.point_count == 1
    assert hist_1m.points[0].cpu_util_max == 34.0

    # CSV export
    csv_data = db_service.export_history_csv(base, base + timedelta(seconds=30), resolution="10s")
    lines = csv_data.strip().splitlines()
    assert lines[0].startswith("timestamp_utc,cpu_util_avg,")
    assert len(lines) == 4


def test_retention_cleanup_deletes_only_expired_rows(db_service: DatabaseService) -> None:
    now = datetime.now(timezone.utc)
    old_epoch = int((now - timedelta(days=40)).timestamp()) // 10 * 10
    recent_epoch = int((now - timedelta(hours=1)).timestamp()) // 10 * 10
    conn = db_service._require_conn()
    with conn:
        conn.execute(
            "INSERT INTO telemetry_10s (bucket_epoch, timestamp_utc, sample_count, cpu_util_avg) VALUES (?, ?, 1, 22.0)",
            (old_epoch, format_utc(now - timedelta(days=40))),
        )
        conn.execute(
            "INSERT INTO telemetry_10s (bucket_epoch, timestamp_utc, sample_count, cpu_util_avg) VALUES (?, ?, 1, 33.0)",
            (recent_epoch, format_utc(now - timedelta(hours=1))),
        )

    res = db_service.enforce_retention(retention_days=30)
    assert res["deleted_10s"] == 1
    remaining = conn.execute("SELECT bucket_epoch FROM telemetry_10s").fetchall()
    assert [r[0] for r in remaining] == [recent_epoch]


def test_csv_formula_injection_neutralized() -> None:
    from app.services.database import _csv_safe

    assert _csv_safe("=cmd|' /C calc'!A0") == "'=cmd|' /C calc'!A0"
    assert _csv_safe("+SUM(A1:A2)") == "'+SUM(A1:A2)"
    assert _csv_safe("-1+1") == "'-1+1"
    assert _csv_safe("@A1") == "'@A1"
    assert _csv_safe("normal_value") == "normal_value"
    assert _csv_safe(None) == ""
