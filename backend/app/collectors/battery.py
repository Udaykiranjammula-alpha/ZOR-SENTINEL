"""Battery monitoring collector (SetupAPI Battery IOCTL + WMI + psutil + event history)."""

from __future__ import annotations

import time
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
        self._wmi_cycle_cache: Optional[int] = None
        self._wmi_cycle_last_poll: float = 0.0

    def _read_wmi_cycle_count(self) -> Optional[int]:
        now = time.monotonic()
        if (now - self._wmi_cycle_last_poll) < 60.0 and self._wmi_cycle_last_poll > 0.0:
            return self._wmi_cycle_cache
        self._wmi_cycle_last_poll = now
        try:
            rows = query_wmi("root\\wmi", "SELECT CycleCount FROM BatteryCycleCount", ["CycleCount"])
            total = sum(int(r["CycleCount"]) for r in rows if r.get("CycleCount") is not None and int(r["CycleCount"]) > 0)
            self._wmi_cycle_cache = total if total > 0 else None
        except Exception:
            self._wmi_cycle_cache = None
        return self._wmi_cycle_cache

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
            flags_all = [b.power_state_flags for b in ioctl_samples]
            ac_connected = any(f & BATTERY_POWER_ON_LINE for f in flags_all)
            is_charging = any(f & BATTERY_CHARGING for f in flags_all)
            is_discharging = any(f & BATTERY_DISCHARGING for f in flags_all)
            is_critical = any(f & BATTERY_CRITICAL for f in flags_all) and not ac_connected

            design_caps = [b.design_capacity_mwh for b in ioctl_samples if b.design_capacity_mwh is not None]
            full_caps = [b.full_charge_capacity_mwh for b in ioctl_samples if b.full_charge_capacity_mwh is not None]
            rem_caps = [b.remaining_capacity_mwh for b in ioctl_samples if b.remaining_capacity_mwh is not None]
            design_total = sum(design_caps) if design_caps else None
            full_total = sum(full_caps) if full_caps else None
            rem_total = sum(rem_caps) if rem_caps else None

            charge_pct: Optional[float] = None
            charge_src: Optional[str] = None
            if rem_total is not None and full_total is not None and full_total > 0:
                charge_pct = round(min(100.0, max(0.0, rem_total / full_total * 100.0)), 1)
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
                valid_est = [
                    int(b.estimated_time_seconds)
                    for b in ioctl_samples
                    if b.estimated_time_seconds is not None and 0 < b.estimated_time_seconds < 604800
                ]
                if valid_est:
                    est_sec = sum(valid_est) if len(ioctl_samples) > 1 else valid_est[0]
                elif ps_bat is not None and ps_bat.secsleft and 0 < ps_bat.secsleft < _WINDOWS_UNLIMITED_RUNTIME_SENTINEL:
                    est_sec = int(ps_bat.secsleft)

            wear_pct: Optional[float] = None
            health_pct: Optional[float] = None
            if design_total is not None and full_total is not None and design_total > 0:
                health_pct = round(min(100.0, max(0.0, full_total / design_total * 100.0)), 2)
                wear_pct = round(max(0.0, 100.0 - health_pct), 2)

            rates = [b.rate_mw for b in ioctl_samples if b.rate_mw is not None]
            charge_rate_mw: Optional[int] = None
            discharge_rate_mw: Optional[int] = None
            if rates:
                pos_sum = sum(r for r in rates if r > 0)
                neg_sum = sum(abs(r) for r in rates if r < 0)
                if pos_sum > 0 and is_charging:
                    charge_rate_mw = int(pos_sum)
                    discharge_rate_mw = 0
                elif neg_sum > 0 or is_discharging:
                    discharge_rate_mw = int(neg_sum if neg_sum > 0 else pos_sum)
                    charge_rate_mw = 0
                elif all(r == 0 for r in rates):
                    charge_rate_mw = 0
                    discharge_rate_mw = 0

            # ACPI firmware that does not implement cycle counter reports 0 -> fallback to WMI BatteryCycleCount or null
            valid_cycles = [int(b.cycle_count) for b in ioctl_samples if b.cycle_count is not None and b.cycle_count > 0]
            cycle_count: Optional[int] = sum(valid_cycles) if valid_cycles else self._read_wmi_cycle_count()
            cycle_reported = cycle_count is not None and cycle_count > 0

            voltages = [b.voltage_mv for b in ioctl_samples if b.voltage_mv is not None]
            avg_voltage_mv = round(sum(voltages) / len(voltages)) if voltages else None
            names = [b.device_name for b in ioctl_samples if b.device_name]
            combined_name = " + ".join(dict.fromkeys(names)) if names else None
            chems = [b.chemistry for b in ioctl_samples if b.chemistry]
            combined_chem = "/".join(dict.fromkeys(chems)) if chems else None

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
                design_capacity_mwh=design_total,
                full_charge_capacity_mwh=full_total,
                remaining_capacity_mwh=rem_total,
                wear_percent=wear_pct,
                health_percent=health_pct,
                cycle_count=cycle_count,
                cycle_count_reported=cycle_reported,
                voltage_mv=avg_voltage_mv,
                charge_rate_mw=charge_rate_mw,
                discharge_rate_mw=discharge_rate_mw,
                chemistry=combined_chem,
                battery_name=combined_name,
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
