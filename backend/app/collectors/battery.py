"""Battery monitoring collector (SetupAPI Battery IOCTL + WMI + psutil + event history)."""

from __future__ import annotations

from collections import deque
from typing import Deque, List, Optional

import psutil

from app.collectors.base import BaseCollector
from app.core.time_utils import format_utc
from app.core.win32_native import (
    BATTERY_CHARGING,
    BATTERY_CRITICAL,
    BATTERY_DISCHARGING,
    BATTERY_POWER_ON_LINE,
    read_battery_ioctl,
)
from app.core.win32_wmi import query_wmi
from app.models.api import BatteryEventItem
from app.models.telemetry import BatteryTelemetry


_WINDOWS_UNLIMITED_RUNTIME_SENTINEL = 71582788


class BatteryCollector(BaseCollector[BatteryTelemetry]):
    """Collects laptop battery capacity, wear, power rate, AC status, and charge history."""

    name = "battery"
    default_source = "win32_battery_ioctl+psutil"

    def __init__(self, sample_interval_ms: int = 5000) -> None:
        super().__init__(sample_interval_ms=sample_interval_ms, timeout_seconds=4.0)
        self._recent_events: Deque[BatteryEventItem] = deque(maxlen=240)

    def get_recent_events(self) -> List[BatteryEventItem]:
        return list(self._recent_events)

    def collect_sync(self) -> BatteryTelemetry:
        ioctl_samples = read_battery_ioctl()
        ps_bat = None
        try:
            ps_bat = psutil.sensors_battery()
        except Exception:
            pass

        if not ioctl_samples and ps_bat is None:
            # Check WMI just in case
            try:
                wmi_bat = query_wmi(
                    "root\\cimv2",
                    "SELECT Name, EstimatedChargeRemaining, EstimatedRunTime, BatteryStatus FROM Win32_Battery",
                    ["Name", "EstimatedChargeRemaining", "EstimatedRunTime", "BatteryStatus"],
                )
            except Exception:
                wmi_bat = []
            if not wmi_bat:
                return BatteryTelemetry(
                    present=False,
                    status="not_present",
                    source="win32_battery_ioctl",
                    charging_state="not_present",
                    estimated_runtime_is_estimate=True,
                )

        if ioctl_samples:
            b = ioctl_samples[0]
            flags = b.power_state_flags
            ac_connected = bool(flags & BATTERY_POWER_ON_LINE)
            is_charging = bool(flags & BATTERY_CHARGING)
            is_discharging = bool(flags & BATTERY_DISCHARGING)
            is_critical = bool(flags & BATTERY_CRITICAL)

            charge_pct: Optional[float] = None
            charge_src: Optional[str] = None
            if (
                b.remaining_capacity_mwh is not None
                and b.full_charge_capacity_mwh is not None
                and b.full_charge_capacity_mwh > 0
            ):
                charge_pct = round(min(100.0, max(0.0, b.remaining_capacity_mwh / b.full_charge_capacity_mwh * 100.0)), 1)
                charge_src = "measured"
            elif ps_bat is not None:
                charge_pct = round(float(ps_bat.percent), 1)
                charge_src = "os_estimate"

            if is_critical:
                charging_state = "critical"
            elif is_charging:
                charging_state = "charging"
            elif is_discharging:
                charging_state = "discharging"
            elif ac_connected:
                charging_state = "full" if (charge_pct is not None and charge_pct >= 99.0) else "ac_idle"
            else:
                charging_state = "unknown"

            # Distinguish valid OS/ACPI runtime estimate from AC/magic sentinel
            est_sec: Optional[int] = None
            if not ac_connected:
                if b.estimated_time_seconds is not None and 0 < b.estimated_time_seconds < 604800:
                    est_sec = int(b.estimated_time_seconds)
                elif ps_bat is not None and ps_bat.secsleft and 0 < ps_bat.secsleft < _WINDOWS_UNLIMITED_RUNTIME_SENTINEL:
                    est_sec = int(ps_bat.secsleft)

            wear_pct: Optional[float] = None
            health_pct: Optional[float] = None
            if (
                b.design_capacity_mwh is not None
                and b.full_charge_capacity_mwh is not None
                and b.design_capacity_mwh > 0
            ):
                health_pct = round(min(100.0, max(0.0, b.full_charge_capacity_mwh / b.design_capacity_mwh * 100.0)), 2)
                wear_pct = round(max(0.0, 100.0 - health_pct), 2)

            charge_rate_mw: Optional[int] = None
            discharge_rate_mw: Optional[int] = None
            if b.rate_mw is not None:
                if b.rate_mw > 0 and is_charging:
                    charge_rate_mw = int(b.rate_mw)
                    discharge_rate_mw = 0
                elif b.rate_mw < 0 or is_discharging:
                    discharge_rate_mw = abs(int(b.rate_mw))
                    charge_rate_mw = 0
                elif b.rate_mw == 0:
                    charge_rate_mw = 0
                    discharge_rate_mw = 0

            # ACPI firmware that does not implement cycle counter reports 0 -> do not present 0 as measured
            cycle_reported = bool(b.cycle_count is not None and b.cycle_count > 0)
            cycle_count = int(b.cycle_count) if cycle_reported else None

            telem = BatteryTelemetry(
                present=True,
                status="ok",
                source="win32_battery_ioctl+psutil",
                charge_percent=charge_pct,
                charge_percent_source=charge_src,  # type: ignore[arg-type]
                ac_connected=ac_connected,
                charging_state=charging_state,  # type: ignore[arg-type]
                estimated_runtime_seconds=est_sec,
                estimated_runtime_is_estimate=True,
                design_capacity_mwh=b.design_capacity_mwh,
                full_charge_capacity_mwh=b.full_charge_capacity_mwh,
                remaining_capacity_mwh=b.remaining_capacity_mwh,
                wear_percent=wear_pct,
                health_percent=health_pct,
                cycle_count=cycle_count,
                cycle_count_reported=cycle_reported,
                voltage_mv=b.voltage_mv,
                charge_rate_mw=charge_rate_mw,
                discharge_rate_mw=discharge_rate_mw,
                chemistry=b.chemistry,
                battery_name=b.device_name,
            )
        else:
            # Fallback to psutil only
            ac = bool(ps_bat.power_plugged) if ps_bat and ps_bat.power_plugged is not None else None
            pct = round(float(ps_bat.percent), 1) if ps_bat else None
            est = (
                int(ps_bat.secsleft)
                if (ps_bat and not ac and ps_bat.secsleft and 0 < ps_bat.secsleft < _WINDOWS_UNLIMITED_RUNTIME_SENTINEL)
                else None
            )
            cstate = "charging" if (ac and pct is not None and pct < 99.0) else ("full" if ac else "discharging")
            telem = BatteryTelemetry(
                present=True,
                status="partial",
                source="psutil",
                charge_percent=pct,
                charge_percent_source="os_estimate" if pct is not None else None,
                ac_connected=ac,
                charging_state=cstate,  # type: ignore[arg-type]
                estimated_runtime_seconds=est,
                estimated_runtime_is_estimate=True,
            )

        self._recent_events.append(
            BatteryEventItem(
                timestamp_utc=format_utc(),
                charge_percent=telem.charge_percent,
                ac_connected=telem.ac_connected,
                charging_state=telem.charging_state,
                discharge_rate_mw=telem.discharge_rate_mw,
                charge_rate_mw=telem.charge_rate_mw,
            )
        )
        return telem
