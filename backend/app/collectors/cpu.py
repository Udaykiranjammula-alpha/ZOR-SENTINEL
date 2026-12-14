"""CPU monitoring collector using psutil, Windows PDH, WMI, and thermal bridge."""

from __future__ import annotations

import platform
import time
from typing import Callable, Dict, List, Optional, Tuple

import psutil

from app.collectors.base import BaseCollector
from app.core.win32_pdh import get_pdh_manager
from app.core.win32_wmi import query_wmi
from app.models.telemetry import CpuSources, CpuTelemetry, CpuTimesSeconds


class CpuCollector(BaseCollector[CpuTelemetry]):
    """Collects CPU utilization, frequencies, times, interrupts, and available thermal/power readings."""

    name = "cpu"
    default_source = "psutil+windows_pdh"

    def __init__(
        self,
        sample_interval_ms: int = 1000,
        thermal_hint_provider: Optional[Callable[[], Dict[str, Optional[object]]]] = None,
    ) -> None:
        super().__init__(sample_interval_ms=sample_interval_ms, timeout_seconds=4.0)
        self._thermal_hint_provider = thermal_hint_provider
        self._primed = False
        self._last_sample_mono: Optional[float] = None
        self._last_ctx_switches: Optional[int] = None
        self._last_interrupts: Optional[int] = None
        self._static_info_loaded = False
        self._model: Optional[str] = None
        self._architecture: Optional[str] = platform.machine() or None
        self._physical_cores: Optional[int] = psutil.cpu_count(logical=False)
        self._logical_cores: Optional[int] = psutil.cpu_count(logical=True)
        self._max_clock_mhz: Optional[float] = None
        self._min_clock_mhz: Optional[float] = None

    def _prime_psutil(self) -> None:
        if not self._primed:
            psutil.cpu_percent(interval=None, percpu=True)
            psutil.cpu_times_percent(interval=None)
            stats = psutil.cpu_stats()
            self._last_ctx_switches = int(stats.ctx_switches)
            self._last_interrupts = int(stats.interrupts)
            self._last_sample_mono = time.monotonic()
            self._primed = True
            # Brief initial interval so first live snapshot returns valid non-zero/non-stale CPU delta
            time.sleep(0.15)

    def _load_static_info(self) -> None:
        if self._static_info_loaded:
            return
        try:
            rows = query_wmi(
                "root\\cimv2",
                "SELECT Name, NumberOfCores, NumberOfLogicalProcessors, MaxClockSpeed FROM Win32_Processor",
                ["Name", "NumberOfCores", "NumberOfLogicalProcessors", "MaxClockSpeed"],
            )
            if rows:
                r = rows[0]
                if r.get("Name"):
                    self._model = str(r["Name"]).strip()
                if r.get("NumberOfCores"):
                    self._physical_cores = int(r["NumberOfCores"])
                if r.get("NumberOfLogicalProcessors"):
                    self._logical_cores = int(r["NumberOfLogicalProcessors"])
                if r.get("MaxClockSpeed"):
                    self._max_clock_mhz = float(r["MaxClockSpeed"])
        except Exception:
            pass

        try:
            freq = psutil.cpu_freq(percpu=False)
            if freq is not None:
                if freq.max and freq.max > 0:
                    self._max_clock_mhz = self._max_clock_mhz or float(freq.max)
                if freq.min and freq.min > 0:
                    self._min_clock_mhz = float(freq.min)
        except Exception:
            pass
        self._static_info_loaded = True

    def _read_pdh_cpu_metrics(self) -> Tuple[Optional[float], Optional[List[Optional[float]]], Optional[float], Optional[float]]:
        pdh = get_pdh_manager().fast_group.sample()
        freq_map = pdh.get("cpu_freq", {})
        perf_map = pdh.get("cpu_perf_pct", {})

        total_freq: Optional[float] = None
        if "_Total" in freq_map and freq_map["_Total"] > 0:
            total_freq = round(freq_map["_Total"], 1)
        elif "0,_Total" in freq_map and freq_map["0,_Total"] > 0:
            total_freq = round(freq_map["0,_Total"], 1)

        # If % of Maximum Frequency is reported and total_freq looks like base MHz, compute effective MHz
        # Note: Windows Processor Frequency counter reflects nominal/P-state freq; % of Max reflects boost/throttle.
        perf_pct = perf_map.get("_Total") or perf_map.get("0,_Total")
        if total_freq is not None and perf_pct is not None and perf_pct > 0 and self._max_clock_mhz:
            # Windows Task Manager computes speed as Base/Max * (% of Max Frequency / 100)
            # Only apply if % of Maximum Frequency is plausible (5%..250%)
            if 5.0 <= perf_pct <= 250.0:
                effective = round(self._max_clock_mhz * (perf_pct / 100.0), 1)
                total_freq = effective

        logical = self._logical_cores or 0
        per_core_freq: Optional[List[Optional[float]]] = None
        if logical > 0 and freq_map:
            core_freqs: List[Optional[float]] = []
            any_found = False
            for idx in range(logical):
                key = f"0,{idx}"
                fval = freq_map.get(key)
                pval = perf_map.get(key)
                if fval is not None and pval is not None and self._max_clock_mhz and 5.0 <= pval <= 250.0:
                    core_freqs.append(round(self._max_clock_mhz * (pval / 100.0), 1))
                    any_found = True
                elif fval is not None and fval > 0:
                    core_freqs.append(round(fval, 1))
                    any_found = True
                else:
                    core_freqs.append(None)
            if any_found:
                per_core_freq = core_freqs

        ctx_map = pdh.get("ctx_switches", {})
        intr_map = pdh.get("interrupts", {})
        ctx_rate = round(next(iter(ctx_map.values())), 1) if ctx_map else None
        intr_rate = round(next(iter(intr_map.values())), 1) if intr_map else None
        return total_freq, per_core_freq, ctx_rate, intr_rate

    def collect_sync(self) -> CpuTelemetry:
        self._load_static_info()
        self._prime_psutil()

        now = time.monotonic()
        elapsed = (now - self._last_sample_mono) if self._last_sample_mono else 0.0
        self._last_sample_mono = now

        per_core = [round(max(0.0, min(100.0, float(v))), 2) for v in psutil.cpu_percent(interval=None, percpu=True)]
        times_pct = psutil.cpu_times_percent(interval=None)
        user_pct = round(max(0.0, min(100.0, float(getattr(times_pct, "user", 0.0)))), 2)
        sys_pct = round(max(0.0, min(100.0, float(getattr(times_pct, "system", 0.0)))), 2)
        idle_pct = round(max(0.0, min(100.0, float(getattr(times_pct, "idle", 0.0)))), 2)
        total_pct = round(max(0.0, min(100.0, 100.0 - idle_pct)), 2)

        raw_times = psutil.cpu_times()
        cpu_times = CpuTimesSeconds(
            user=round(float(raw_times.user), 2),
            system=round(float(raw_times.system), 2),
            idle=round(float(raw_times.idle), 2),
            interrupt=round(float(raw_times.interrupt), 2) if hasattr(raw_times, "interrupt") else None,
            dpc=round(float(raw_times.dpc), 2) if hasattr(raw_times, "dpc") else None,
        )

        freq_source: Optional[str] = "windows_pdh"
        cur_freq, per_core_freq, ctx_rate, intr_rate = self._read_pdh_cpu_metrics()
        if cur_freq is None:
            try:
                f = psutil.cpu_freq(percpu=False)
                if f is not None and f.current > 0:
                    cur_freq = round(float(f.current), 1)
                    freq_source = "psutil"
                else:
                    freq_source = None
            except Exception:
                freq_source = None

        # Fallback delta rates for context switches & interrupts if PDH didn't yield on first sample
        stats = psutil.cpu_stats()
        if elapsed > 0.05:
            if ctx_rate is None and self._last_ctx_switches is not None and stats.ctx_switches >= self._last_ctx_switches:
                ctx_rate = round((stats.ctx_switches - self._last_ctx_switches) / elapsed, 1)
            if intr_rate is None and self._last_interrupts is not None and stats.interrupts >= self._last_interrupts:
                intr_rate = round((stats.interrupts - self._last_interrupts) / elapsed, 1)
        self._last_ctx_switches = int(stats.ctx_switches)
        self._last_interrupts = int(stats.interrupts)

        # Thermal & power hints from ThermalCollector (LHM / Win32 thermal zone)
        temp_pkg: Optional[float] = None
        temp_any: Optional[float] = None
        power_pkg: Optional[float] = None
        temp_source: Optional[str] = None
        power_source: Optional[str] = None
        throttling: Optional[bool] = None
        throttle_reasons: Optional[List[str]] = None

        if self._thermal_hint_provider is not None:
            hints = self._thermal_hint_provider()
            temp_pkg = hints.get("cpu_package_c")  # type: ignore[assignment]
            temp_any = temp_pkg if temp_pkg is not None else hints.get("acpi_thermal_zone_c")  # type: ignore[assignment]
            temp_source = hints.get("cpu_temp_source")  # type: ignore[assignment]
            power_pkg = hints.get("cpu_package_w")  # type: ignore[assignment]
            power_source = hints.get("cpu_power_source")  # type: ignore[assignment]
            throttling = hints.get("thermal_throttling")  # type: ignore[assignment]
            throttle_reasons = hints.get("throttle_reasons")  # type: ignore[assignment]

        # If package temp or power unavailable, status is partial rather than hiding missing sensors
        status = "ok" if (temp_pkg is not None and power_pkg is not None) else "partial"
        source_parts = ["psutil"]
        if freq_source == "windows_pdh":
            source_parts.append("windows_pdh")
        if temp_source:
            source_parts.append(temp_source)

        return CpuTelemetry(
            status=status,
            source="+".join(dict.fromkeys(source_parts)),
            sources=CpuSources(
                utilization="psutil",
                frequency=freq_source,
                temperature=temp_source,
                power=power_source,
            ),
            model=self._model or (platform.processor() or None),
            architecture=self._architecture,
            physical_cores=self._physical_cores,
            logical_cores=self._logical_cores,
            utilization_total_percent=total_pct,
            utilization_user_percent=user_pct,
            utilization_system_percent=sys_pct,
            utilization_idle_percent=idle_pct,
            per_core_utilization_percent=per_core,
            frequency_current_mhz=cur_freq,
            frequency_min_mhz=self._min_clock_mhz,
            frequency_max_mhz=self._max_clock_mhz,
            per_core_frequency_mhz=per_core_freq,
            temperature_package_c=temp_pkg,
            temperature_c=temp_any,
            power_package_w=power_pkg,
            thermal_throttling=throttling,
            throttle_reasons=throttle_reasons,
            context_switches_per_sec=ctx_rate,
            interrupts_per_sec=intr_rate,
            cpu_times_seconds=cpu_times,
        )
