"""Windows memory monitoring collector (Physical, Committed, Pagefile, Modules)."""

from __future__ import annotations

import time
from typing import List, Optional, Tuple

from app.collectors.base import BaseCollector
from app.core.win32_native import get_native_memory_info
from app.core.win32_pdh import get_pdh_manager
from app.core.win32_wmi import query_wmi
from app.models.telemetry import MemoryModule, MemoryTelemetry


_MEMORY_TYPE_MAP = {
    20: "DDR",
    21: "DDR2",
    24: "DDR3",
    26: "DDR4",
    27: "LPDDR",
    28: "LPDDR2",
    29: "LPDDR3",
    30: "LPDDR4",
    34: "DDR5",
    35: "LPDDR5",
}

_FORM_FACTOR_MAP = {
    8: "DIMM",
    12: "SODIMM",
    13: "SRIMM",
    16: "Soldered",
}


class MemoryCollector(BaseCollector[MemoryTelemetry]):
    """Collects Windows physical RAM, commit charge, page file usage, cache, and DIMM inventory."""

    name = "memory"
    default_source = "win32_globalmemorystatusex+getperformanceinfo"

    def __init__(self, sample_interval_ms: int = 1000) -> None:
        super().__init__(sample_interval_ms=sample_interval_ms, timeout_seconds=4.0)
        self._modules_loaded = False
        self._modules: List[MemoryModule] = []
        self._rated_speed_mts: Optional[int] = None
        self._configured_speed_mts: Optional[int] = None
        self._last_pagefile_poll: float = 0.0
        self._pagefile_total_bytes: Optional[int] = None
        self._pagefile_used_bytes: Optional[int] = None

    def _load_modules_once(self) -> None:
        if self._modules_loaded:
            return
        try:
            rows = query_wmi(
                "root\\cimv2",
                "SELECT DeviceLocator, Manufacturer, PartNumber, Capacity, Speed, ConfiguredClockSpeed, FormFactor, SMBIOSMemoryType FROM Win32_PhysicalMemory",
                [
                    "DeviceLocator",
                    "Manufacturer",
                    "PartNumber",
                    "Capacity",
                    "Speed",
                    "ConfiguredClockSpeed",
                    "FormFactor",
                    "SMBIOSMemoryType",
                ],
            )
            modules: List[MemoryModule] = []
            rated_speeds: List[int] = []
            cfg_speeds: List[int] = []
            for row in rows:
                cap = int(row["Capacity"]) if row.get("Capacity") else None
                rated = int(row["Speed"]) if row.get("Speed") else None
                cfg = int(row["ConfiguredClockSpeed"]) if row.get("ConfiguredClockSpeed") else None
                if rated:
                    rated_speeds.append(rated)
                if cfg:
                    cfg_speeds.append(cfg)
                ff_code = int(row["FormFactor"]) if row.get("FormFactor") is not None else None
                mt_code = int(row["SMBIOSMemoryType"]) if row.get("SMBIOSMemoryType") is not None else None
                slot_name = str(row["DeviceLocator"]).strip() if row.get("DeviceLocator") else None
                mem_type = _MEMORY_TYPE_MAP.get(mt_code) if mt_code is not None else None
                form_factor = _FORM_FACTOR_MAP.get(ff_code) if ff_code is not None else None
                if not form_factor and mem_type and mem_type.startswith("LPDDR"):
                    form_factor = "Soldered"
                modules.append(
                    MemoryModule(
                        slot=slot_name,
                        manufacturer=str(row["Manufacturer"]).strip() if row.get("Manufacturer") else None,
                        part_number=str(row["PartNumber"]).strip() if row.get("PartNumber") else None,
                        capacity_bytes=cap,
                        rated_speed_mts=rated,
                        configured_speed_mts=cfg,
                        form_factor=form_factor,
                        memory_type=mem_type,
                    )
                )
            self._modules = modules
            self._rated_speed_mts = min(rated_speeds) if rated_speeds else None
            self._configured_speed_mts = min(cfg_speeds) if cfg_speeds else None
        except Exception:
            pass
        self._modules_loaded = True

    def _refresh_pagefile_wmi(self) -> Tuple[Optional[int], Optional[int]]:
        now = time.monotonic()
        if (now - self._last_pagefile_poll) < 15.0 and self._pagefile_total_bytes is not None:
            return self._pagefile_total_bytes, self._pagefile_used_bytes
        try:
            rows = query_wmi(
                "root\\cimv2",
                "SELECT AllocatedBaseSize, CurrentUsage FROM Win32_PageFileUsage",
                ["AllocatedBaseSize", "CurrentUsage"],
            )
            total_mb = sum(int(r["AllocatedBaseSize"]) for r in rows if r.get("AllocatedBaseSize") is not None)
            used_mb = sum(int(r["CurrentUsage"]) for r in rows if r.get("CurrentUsage") is not None)
            if rows:
                self._pagefile_total_bytes = total_mb * 1024 * 1024
                self._pagefile_used_bytes = used_mb * 1024 * 1024
                self._last_pagefile_poll = now
        except Exception:
            pass
        return self._pagefile_total_bytes, self._pagefile_used_bytes

    @staticmethod
    def _classify_pressure(phys_pct: float, commit_pct: float) -> Tuple[str, Optional[str]]:
        if phys_pct >= 92.0 or commit_pct >= 95.0:
            return "critical", f"Physical RAM at {phys_pct:.1f}% and commit charge at {commit_pct:.1f}%."
        if phys_pct >= 85.0 or commit_pct >= 88.0:
            return "high", f"Elevated memory demand (RAM {phys_pct:.1f}%, commit {commit_pct:.1f}%)."
        if phys_pct >= 75.0 or commit_pct >= 80.0:
            return "elevated", f"Memory usage above 75% (RAM {phys_pct:.1f}%, commit {commit_pct:.1f}%)."
        return "normal", None

    def collect_sync(self) -> MemoryTelemetry:
        self._load_modules_once()
        native = get_native_memory_info()
        if native is None:
            return MemoryTelemetry(
                status="unavailable",
                source="win32_native",
                pressure_level="unknown",
                pressure_reason="GlobalMemoryStatusEx / GetPerformanceInfo unavailable.",
                modules=self._modules,
            )

        pf_total, pf_used = self._refresh_pagefile_wmi()
        pf_pct: Optional[float] = None

        pdh = get_pdh_manager().fast_group.sample()
        pf_map = pdh.get("pagefile_pct", {})
        if pf_map:
            raw_pf_pct = next(iter(pf_map.values()))
            pf_pct = round(max(0.0, min(100.0, raw_pf_pct)), 2)
            if pf_total is not None and pf_total > 0:
                pf_used = int(round(pf_total * (pf_pct / 100.0)))
        elif pf_total is not None and pf_total > 0 and pf_used is not None:
            pf_pct = round(max(0.0, min(100.0, pf_used / pf_total * 100.0)), 2)

        # Fallback estimate for pagefile total if WMI returned 0 rows (e.g., system-managed hidden):
        if pf_total is None and native.commit_limit_bytes > native.physical_total_bytes:
            pf_total = native.commit_limit_bytes - native.physical_total_bytes
            if pf_pct is not None:
                pf_used = int(round(pf_total * (pf_pct / 100.0)))

        # Use Windows GetPerformanceInfo SystemCache (standby + modified + system WS, matching Task Manager "Cached")
        cached_bytes = native.cached_bytes

        pressure_level, pressure_reason = self._classify_pressure(
            native.physical_utilization_percent,
            native.commit_utilization_percent,
        )

        return MemoryTelemetry(
            status="ok",
            source="win32_globalmemorystatusex+getperformanceinfo+pdh",
            physical_total_bytes=native.physical_total_bytes,
            physical_used_bytes=native.physical_used_bytes,
            physical_available_bytes=native.physical_available_bytes,
            physical_utilization_percent=native.physical_utilization_percent,
            committed_bytes=native.committed_bytes,
            commit_limit_bytes=native.commit_limit_bytes,
            commit_utilization_percent=native.commit_utilization_percent,
            pagefile_total_bytes=pf_total,
            pagefile_used_bytes=pf_used,
            pagefile_utilization_percent=pf_pct,
            cached_bytes=cached_bytes,
            kernel_paged_bytes=native.kernel_paged_bytes,
            kernel_nonpaged_bytes=native.kernel_nonpaged_bytes,
            pressure_level=pressure_level,  # type: ignore[arg-type]
            pressure_reason=pressure_reason,
            configured_speed_mts=self._configured_speed_mts,
            rated_speed_mts=self._rated_speed_mts,
            modules=self._modules,
        )
