"""Tests for deterministic rule-based diagnostics engine (duration, hysteresis, cooldown, ack)."""

from __future__ import annotations

from datetime import datetime, timezone

from app.core.time_utils import format_utc
from app.models.api import AlertRuleSettings, UserConfigurableSettings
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
from app.services.diagnostics import DiagnosticsEngine


def _snap(cpu_util: float = 10.0, bat_pct: float = 80.0, ac: bool = True) -> TelemetrySnapshot:
    ts = format_utc(datetime(2026, 12, 13, 16, 0, 0, tzinfo=timezone.utc))
    meta = CollectorMeta(status="ok", source="test", updated_at_utc=ts, age_ms=10, sample_interval_ms=1000, error=None)
    return TelemetrySnapshot(
        sequence=1,
        timestamp_utc=ts,
        freshness="live",
        stale_after_ms=5000,
        host=HostSummary(hostname="TEST", os="Windows 11"),
        collectors={k: meta for k in ("cpu", "memory", "gpu", "storage", "network", "thermals", "battery")},
        cpu=CpuTelemetry(status="ok", source="test", sources=CpuSources(), utilization_total_percent=cpu_util),
        memory=MemoryTelemetry(
            status="ok",
            source="test",
            physical_total_bytes=16_000_000_000,
            physical_used_bytes=4_000_000_000,
            physical_available_bytes=12_000_000_000,
            physical_utilization_percent=25.0,
            pressure_level="normal",
        ),
        gpus=[],
        storage=StorageTelemetry(status="ok", source="test"),
        network=NetworkTelemetry(status="ok", source="test", active_interface_count=1),
        thermals=ThermalsTelemetry(
            status="ok", source="test", lhm_available=False, lhm_elevated=False, summary=ThermalsSummary()
        ),
        battery=BatteryTelemetry(
            present=True, status="ok", source="test", charge_percent=bat_pct, ac_connected=ac, charging_state="discharging" if not ac else "ac_idle"
        ),
        alerts_summary=AlertsSummary(active_count=0, critical_count=0, warning_count=0, latest_active=[]),
    )


def test_diagnostics_min_duration_hysteresis_cooldown_and_ack(diagnostics_engine: DiagnosticsEngine) -> None:
    cfg = UserConfigurableSettings(
        alert_rules={
            "cpu_sustained_load": AlertRuleSettings(
                enabled=True, warning_threshold=80.0, critical_threshold=95.0, hysteresis=5.0, min_duration_seconds=10, cooldown_seconds=60
            ),
            "battery_low": AlertRuleSettings(
                enabled=True, warning_threshold=20.0, critical_threshold=10.0, hysteresis=3.0, min_duration_seconds=5, cooldown_seconds=60
            ),
        }
    )

    # Brief spike (5s < 10s min_duration) MUST NOT trigger alert
    assert diagnostics_engine.evaluate(_snap(cpu_util=90.0), cfg, now_mono=100.0) == []
    assert diagnostics_engine.evaluate(_snap(cpu_util=90.0), cfg, now_mono=105.0) == []
    assert diagnostics_engine.evaluate(_snap(cpu_util=40.0), cfg, now_mono=106.0) == []

    # Sustained breach >= 10s triggers warning
    assert diagnostics_engine.evaluate(_snap(cpu_util=86.0), cfg, now_mono=200.0) == []
    evs = diagnostics_engine.evaluate(_snap(cpu_util=88.0), cfg, now_mono=211.0)
    assert len(evs) == 1
    ev_name, alert = evs[0]
    assert ev_name == "triggered"
    assert alert.rule_id == "cpu_sustained_load"
    assert alert.severity == "warning"

    # Hysteresis: dropping to 78% (above 80 - 5 = 75%) keeps alert active
    assert diagnostics_engine.evaluate(_snap(cpu_util=78.0), cfg, now_mono=215.0) == []
    assert diagnostics_engine.get_summary().active_count == 1

    # Acknowledge alert
    acked = diagnostics_engine.acknowledge_alert(alert.id, "admin", "Compiling build")
    assert acked is not None and acked.state == "acknowledged"

    # Escalate to critical at 97%
    evs_crit = diagnostics_engine.evaluate(_snap(cpu_util=97.0), cfg, now_mono=220.0)
    assert len(evs_crit) == 1 and evs_crit[0][1].severity == "critical"

    # Drop below hysteresis (74% <= 75%) -> resolves
    evs_res = diagnostics_engine.evaluate(_snap(cpu_util=74.0), cfg, now_mono=225.0)
    assert len(evs_res) == 1 and evs_res[0][0] == "resolved"

    # Cooldown (60s): immediate re-breach at t=240..255 does NOT re-trigger before t=285
    diagnostics_engine.evaluate(_snap(cpu_util=90.0), cfg, now_mono=240.0)
    assert diagnostics_engine.evaluate(_snap(cpu_util=90.0), cfg, now_mono=255.0) == []

    # Lower-bound battery rule on DC
    diagnostics_engine.evaluate(_snap(bat_pct=15.0, ac=False), cfg, now_mono=300.0)
    bat_evs = diagnostics_engine.evaluate(_snap(bat_pct=14.0, ac=False), cfg, now_mono=306.0)
    assert len(bat_evs) == 1 and bat_evs[0][1].rule_id == "battery_low"
