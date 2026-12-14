"""Deterministic rule-based diagnostics and alerts engine (no AI)."""

from __future__ import annotations

import threading
import time
import uuid
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from app.core.time_utils import format_utc
from app.models.api import AlertItem, AlertRuleSettings, UserConfigurableSettings
from app.models.telemetry import AlertSummaryItem, AlertsSummary, TelemetrySnapshot
from app.services.database import DatabaseService


def default_alert_rules() -> Dict[str, AlertRuleSettings]:
    return {
        "cpu_sustained_load": AlertRuleSettings(
            enabled=True, warning_threshold=85.0, critical_threshold=95.0, hysteresis=5.0, min_duration_seconds=15, cooldown_seconds=120
        ),
        "gpu_sustained_load": AlertRuleSettings(
            enabled=True, warning_threshold=90.0, critical_threshold=98.0, hysteresis=5.0, min_duration_seconds=15, cooldown_seconds=120
        ),
        "cpu_high_temp": AlertRuleSettings(
            enabled=True, warning_threshold=85.0, critical_threshold=95.0, hysteresis=4.0, min_duration_seconds=10, cooldown_seconds=120
        ),
        "gpu_high_temp": AlertRuleSettings(
            enabled=True, warning_threshold=82.0, critical_threshold=90.0, hysteresis=4.0, min_duration_seconds=10, cooldown_seconds=120
        ),
        "memory_pressure": AlertRuleSettings(
            enabled=True, warning_threshold=85.0, critical_threshold=93.0, hysteresis=5.0, min_duration_seconds=10, cooldown_seconds=120
        ),
        "disk_low_space": AlertRuleSettings(
            enabled=True, warning_threshold=85.0, critical_threshold=95.0, hysteresis=2.0, min_duration_seconds=5, cooldown_seconds=300
        ),
        "disk_health_warning": AlertRuleSettings(
            enabled=True, warning_threshold=1.0, critical_threshold=2.0, hysteresis=0.0, min_duration_seconds=0, cooldown_seconds=300
        ),
        "battery_low": AlertRuleSettings(
            enabled=True, warning_threshold=20.0, critical_threshold=10.0, hysteresis=3.0, min_duration_seconds=10, cooldown_seconds=300
        ),
        "collector_failure": AlertRuleSettings(
            enabled=True, warning_threshold=1.0, critical_threshold=2.0, hysteresis=0.0, min_duration_seconds=15, cooldown_seconds=180
        ),
    }


@dataclass
class _RuleRuntimeState:
    breach_since_mono: Optional[float] = None
    last_resolved_mono: Optional[float] = None
    active_alert: Optional[AlertItem] = None


class DiagnosticsEngine:
    """Evaluates TelemetrySnapshot against deterministic rules with hysteresis, duration, and cooldown."""

    def __init__(self, db: DatabaseService) -> None:
        self._db = db
        self._lock = threading.Lock()
        self._states: Dict[str, _RuleRuntimeState] = {}
        self._load_existing_open_alerts()

    def _load_existing_open_alerts(self) -> None:
        try:
            for item in self._db.load_open_alerts():
                st = self._states.setdefault(item.rule_id, _RuleRuntimeState())
                st.active_alert = item
        except Exception:
            pass

    def _ensure_rule_defaults(self, settings: UserConfigurableSettings) -> Dict[str, AlertRuleSettings]:
        merged = default_alert_rules()
        for k, v in settings.alert_rules.items():
            merged[k] = v
        return merged

    def evaluate(
        self,
        snapshot: TelemetrySnapshot,
        settings: UserConfigurableSettings,
        now_mono: Optional[float] = None,
    ) -> List[Tuple[str, AlertItem]]:
        """Evaluate all enabled rules and return list of (event_name, AlertItem) transitions."""
        now = now_mono if now_mono is not None else time.monotonic()
        now_utc = format_utc()
        rules = self._ensure_rule_defaults(settings)
        events: List[Tuple[str, AlertItem]] = []

        # Extract rule inputs cleanly from real snapshot fields (never fabricate missing values)
        cpu_temp = (
            snapshot.cpu.temperature_package_c
            if snapshot.cpu.temperature_package_c is not None
            else snapshot.cpu.temperature_c
        )
        active_gpus = [g for g in snapshot.gpus if g.status in ("ok", "partial")]
        gpu_util = max((g.utilization_gpu_percent for g in active_gpus if g.utilization_gpu_percent is not None), default=None)
        gpu_temp = max((g.temperature_c for g in active_gpus if g.temperature_c is not None), default=None)

        fixed_vols = [
            v for v in snapshot.storage.volumes
            if v.drive_type == "fixed" and v.is_accessible and v.utilization_percent is not None
        ]
        max_disk_vol = max(fixed_vols, key=lambda v: v.utilization_percent or 0.0) if fixed_vols else None

        unhealthy_disks = [d for d in snapshot.storage.physical_disks if d.health_status in ("warning", "unhealthy")]
        disk_health_score: Optional[float] = None
        disk_health_target = ""
        if snapshot.storage.physical_disks:
            if any(d.health_status == "unhealthy" for d in unhealthy_disks):
                disk_health_score = 2.0
                disk_health_target = ", ".join(d.model for d in unhealthy_disks)
            elif unhealthy_disks:
                disk_health_score = 1.0
                disk_health_target = ", ".join(d.model for d in unhealthy_disks)
            else:
                disk_health_score = 0.0

        bat_val: Optional[float] = None
        if snapshot.battery.present and snapshot.battery.ac_connected is False and snapshot.battery.charge_percent is not None:
            bat_val = snapshot.battery.charge_percent

        failed_collectors = [
            name for name, meta in snapshot.collectors.items() if meta.status in ("error", "stale")
        ]
        collector_fail_count = float(len(failed_collectors))

        specs = [
            (
                "cpu_sustained_load",
                "High CPU Utilization",
                "cpu.utilization_total_percent",
                snapshot.cpu.utilization_total_percent,
                "%",
                False,
                lambda val, thr: (
                    f"CPU utilization remained at {val:.1f}% (threshold {thr:.0f}%). "
                    "Inspect top CPU consumers in the Processes view."
                ),
            ),
            (
                "gpu_sustained_load",
                "High GPU Utilization",
                "gpu.utilization_gpu_percent",
                gpu_util,
                "%",
                False,
                lambda val, thr: (
                    f"GPU utilization remained at {val:.1f}% (threshold {thr:.0f}%). "
                    "Verify active 3D/compute workloads."
                ),
            ),
            (
                "cpu_high_temp",
                "Elevated CPU Temperature",
                "cpu.temperature_c",
                cpu_temp,
                "°C",
                False,
                lambda val, thr: (
                    f"CPU thermal reading reached {val:.1f}°C (threshold {thr:.0f}°C). "
                    "Check airflow, cooling vents, and sustained processor load."
                ),
            ),
            (
                "gpu_high_temp",
                "Elevated GPU Temperature",
                "gpu.temperature_c",
                gpu_temp,
                "°C",
                False,
                lambda val, thr: (
                    f"GPU core temperature reached {val:.1f}°C (threshold {thr:.0f}°C). "
                    "Verify laptop/chassis ventilation and GPU power load."
                ),
            ),
            (
                "memory_pressure",
                "High Memory Pressure",
                "memory.physical_utilization_percent",
                snapshot.memory.physical_utilization_percent,
                "%",
                False,
                lambda val, thr: (
                    f"Physical RAM utilization is {val:.1f}% (threshold {thr:.0f}%). "
                    "Closing unused memory-heavy applications can prevent paging slowdown."
                ),
            ),
            (
                "disk_low_space",
                "Low Disk Space",
                f"storage.volume.{max_disk_vol.id if max_disk_vol else 'fixed'}.utilization_percent",
                max_disk_vol.utilization_percent if max_disk_vol else None,
                "%",
                False,
                lambda val, thr: (
                    f"Volume {max_disk_vol.id if max_disk_vol else ''} is {val:.1f}% full (threshold {thr:.0f}%). "
                    "Free disk space to preserve OS stability and SSD performance."
                ),
            ),
            (
                "disk_health_warning",
                "Storage Health Warning",
                "storage.physical_disk.health_status",
                disk_health_score,
                None,
                False,
                lambda val, thr: (
                    f"Storage controller reported degraded disk health on: {disk_health_target}. "
                    "Back up important data and inspect SMART diagnostics immediately."
                ),
            ),
            (
                "battery_low",
                "Low Battery Charge",
                "battery.charge_percent",
                bat_val,
                "%",
                True,  # Lower-bound comparison (<= threshold)
                lambda val, thr: (
                    f"Battery charge dropped to {val:.1f}% on DC power (threshold {thr:.0f}%). "
                    "Connect AC power soon to avoid unexpected sleep or shutdown."
                ),
            ),
            (
                "collector_failure",
                "Telemetry Collector Degraded",
                "collectors.failed_count",
                collector_fail_count,
                "collectors",
                False,
                lambda val, thr: (
                    f"{int(val)} collector(s) reported error/stale state ({', '.join(failed_collectors)}). "
                    "Check hardware provider availability or permissions."
                ),
            ),
        ]

        with self._lock:
            for rule_id, title, metric_name, value, unit, lower_is_bad, explain_fn in specs:
                cfg = rules.get(rule_id)
                state = self._states.setdefault(rule_id, _RuleRuntimeState())

                if cfg is None or not cfg.enabled or value is None:
                    # Do not resolve active alert simply because one sample had null, unless rule disabled
                    if cfg is not None and not cfg.enabled and state.active_alert is not None:
                        alert = state.active_alert
                        alert.state = "resolved"
                        alert.resolved_at_utc = now_utc
                        alert.last_seen_at_utc = now_utc
                        self._db.upsert_alert(alert)
                        events.append(("resolved", alert))
                        state.active_alert = None
                        state.breach_since_mono = None
                    continue

                warn_t = cfg.warning_threshold
                crit_t = cfg.critical_threshold
                hyst = cfg.hysteresis

                # Determine current breach severity
                severity: Optional[str] = None
                thr_used: Optional[float] = None
                if lower_is_bad:
                    if crit_t is not None and value <= crit_t:
                        severity = "critical"
                        thr_used = crit_t
                    elif warn_t is not None and value <= warn_t:
                        severity = "warning"
                        thr_used = warn_t
                else:
                    if crit_t is not None and value >= crit_t:
                        severity = "critical"
                        thr_used = crit_t
                    elif warn_t is not None and value >= warn_t:
                        severity = "warning"
                        thr_used = warn_t

                if state.active_alert is not None:
                    active = state.active_alert
                    # Check hysteresis recovery before resolving
                    recovered = False
                    if warn_t is not None:
                        if lower_is_bad:
                            recovered = value >= (warn_t + hyst)
                        else:
                            recovered = value <= (warn_t - hyst)
                    elif severity is None:
                        recovered = True

                    if recovered:
                        active.state = "resolved"
                        active.current_value = round(float(value), 2)
                        active.resolved_at_utc = now_utc
                        active.last_seen_at_utc = now_utc
                        self._db.upsert_alert(active)
                        events.append(("resolved", active))
                        state.active_alert = None
                        state.breach_since_mono = None
                        state.last_resolved_mono = now
                    else:
                        # Keep alert alive; escalate if critical crossed
                        escalated = severity == "critical" and active.severity == "warning"
                        if escalated:
                            active.severity = "critical"
                            active.threshold_value = crit_t
                        active.current_value = round(float(value), 2)
                        active.last_seen_at_utc = now_utc
                        if thr_used is not None:
                            active.explanation = explain_fn(float(value), float(thr_used))
                        self._db.upsert_alert(active)
                        if escalated:
                            events.append(("triggered", active))
                else:
                    if severity is not None and thr_used is not None:
                        if state.breach_since_mono is None:
                            state.breach_since_mono = now

                        held_seconds = now - state.breach_since_mono
                        cooldown_ok = (
                            state.last_resolved_mono is None
                            or (now - state.last_resolved_mono) >= cfg.cooldown_seconds
                        )
                        if held_seconds >= cfg.min_duration_seconds and cooldown_ok:
                            alert = AlertItem(
                                id=f"al_{uuid.uuid4().hex[:12]}",
                                rule_id=rule_id,
                                title=title,
                                severity=severity,  # type: ignore[arg-type]
                                state="active",
                                metric_name=metric_name,
                                current_value=round(float(value), 2),
                                threshold_value=float(thr_used),
                                unit=unit,
                                explanation=explain_fn(float(value), float(thr_used)),
                                triggered_at_utc=now_utc,
                                last_seen_at_utc=now_utc,
                            )
                            state.active_alert = alert
                            self._db.upsert_alert(alert)
                            events.append(("triggered", alert))
                    else:
                        state.breach_since_mono = None

        return events

    def acknowledge_alert(self, alert_id: str, username: str, note: Optional[str] = None) -> Optional[AlertItem]:
        with self._lock:
            for st in self._states.values():
                if st.active_alert and st.active_alert.id == alert_id:
                    al = st.active_alert
                    al.state = "acknowledged"
                    al.acknowledged_at_utc = format_utc()
                    al.acknowledged_by = username
                    al.acknowledgement_note = note
                    al.last_seen_at_utc = al.acknowledged_at_utc
                    self._db.upsert_alert(al)
                    return al
        # Also allow acknowledging persisted active alerts loaded outside cache
        items, _ = self._db.query_alerts(state="active", page=1, page_size=200)
        for item in items:
            if item.id == alert_id:
                item.state = "acknowledged"
                item.acknowledged_at_utc = format_utc()
                item.acknowledged_by = username
                item.acknowledgement_note = note
                item.last_seen_at_utc = item.acknowledged_at_utc
                self._db.upsert_alert(item)
                return item
        return None

    def get_summary(self) -> AlertsSummary:
        with self._lock:
            open_alerts = [
                st.active_alert for st in self._states.values() if st.active_alert is not None
            ]
        active = [a for a in open_alerts if a.state == "active"]
        crit = sum(1 for a in active if a.severity == "critical")
        warn = sum(1 for a in active if a.severity == "warning")
        latest = [
            AlertSummaryItem(
                id=a.id,
                rule_id=a.rule_id,
                title=a.title,
                severity=a.severity,
                state=a.state,
                triggered_at_utc=a.triggered_at_utc,
            )
            for a in sorted(open_alerts, key=lambda x: x.triggered_at_utc, reverse=True)[:5]
        ]
        return AlertsSummary(
            active_count=len(active),
            critical_count=crit,
            warning_count=warn,
            latest_active=latest,
        )
