"""Persistent Windows Performance Data Helper (PDH) counter engine using pywin32."""

from __future__ import annotations

import threading
import time
from typing import Dict, List, Optional, Tuple


class PdhQueryGroup:
    """Manages a persistent PDH query with short-TTL shared caching across concurrent collectors."""

    def __init__(
        self,
        counter_paths: Dict[str, str],
        wildcard_refresh_seconds: float = 0.0,
        cache_ttl_seconds: float = 0.4,
    ) -> None:
        self._counter_paths = counter_paths
        self._wildcard_refresh_seconds = wildcard_refresh_seconds
        self._cache_ttl_seconds = cache_ttl_seconds
        self._lock = threading.Lock()
        self._query = None
        self._handles: Dict[str, object] = {}
        self._initialized = False
        self._last_rebuild = 0.0
        self._last_sample_mono = 0.0
        self._cached_results: Dict[str, Dict[str, float]] = {}
        self._last_error: Optional[str] = None

    @property
    def last_error(self) -> Optional[str]:
        return self._last_error

    def _open_and_prime(self) -> bool:
        import win32pdh

        self.close()
        try:
            query = win32pdh.OpenQuery()
            handles: Dict[str, object] = {}
            for key, path in self._counter_paths.items():
                try:
                    handles[key] = win32pdh.AddEnglishCounter(query, path)
                except Exception as exc:
                    self._last_error = f"Counter '{path}' failed: {exc}"
            if not handles:
                win32pdh.CloseQuery(query)
                return False
            win32pdh.CollectQueryData(query)
            self._query = query
            self._handles = handles
            self._initialized = True
            self._last_rebuild = time.monotonic()
            self._last_error = None
            return True
        except Exception as exc:
            self._last_error = str(exc)
            self.close()
            return False

    def sample(self) -> Dict[str, Dict[str, float]]:
        """Collect current formatted values for all counters in the query (cached per tick)."""
        import win32pdh

        with self._lock:
            now = time.monotonic()
            if (
                self._cache_ttl_seconds > 0
                and self._cached_results
                and (now - self._last_sample_mono) < self._cache_ttl_seconds
            ):
                return self._cached_results

            if not self._initialized or self._query is None:
                if not self._open_and_prime():
                    return {}
                # Rate counters need two samples separated in time
                time.sleep(0.05)

            if self._wildcard_refresh_seconds > 0 and (now - self._last_rebuild) >= self._wildcard_refresh_seconds:
                # Re-open wildcard query periodically to capture newly spawned GPU/Disk instances
                self._open_and_prime()
                time.sleep(0.05)

            try:
                win32pdh.CollectQueryData(self._query)
            except Exception as exc:
                self._last_error = str(exc)
                self._open_and_prime()
                return self._cached_results if self._cached_results else {}

            results: Dict[str, Dict[str, float]] = {}
            for key, handle in self._handles.items():
                instances: Dict[str, float] = {}
                try:
                    arr = win32pdh.GetFormattedCounterArray(handle, win32pdh.PDH_FMT_DOUBLE)
                    pairs = arr.items() if isinstance(arr, dict) else arr
                    for inst_name, value in pairs:
                        if value is not None:
                            instances[str(inst_name)] = float(value)
                except Exception:
                    try:
                        _, val = win32pdh.GetFormattedCounterValue(handle, win32pdh.PDH_FMT_DOUBLE)
                        if val is not None:
                            instances["_Single"] = float(val)
                    except Exception:
                        pass
                results[key] = instances

            self._cached_results = results
            self._last_sample_mono = time.monotonic()
            return results

    def close(self) -> None:
        if self._query is not None:
            try:
                import win32pdh

                win32pdh.CloseQuery(self._query)
            except Exception:
                pass
        self._query = None
        self._handles = {}
        self._initialized = False
        self._cached_results = {}
        self._last_sample_mono = 0.0


class PdhManager:
    """Shared singleton PDH query groups for CPU, memory/system, disk, and GPU counters."""

    def __init__(self) -> None:
        self.fast_group = PdhQueryGroup(
            {
                "cpu_freq": r"\Processor Information(*)\Processor Frequency",
                "cpu_utility": r"\Processor Information(*)\% Processor Utility",
                "cpu_perf_pct": r"\Processor Information(*)\% of Maximum Frequency",
                "ctx_switches": r"\System\Context Switches/sec",
                "interrupts": r"\Processor Information(_Total)\Interrupts/sec",
                "pagefile_pct": r"\Paging File(_Total)\% Usage",
                "cache_bytes": r"\Memory\Cache Bytes",
                "disk_read_bps": r"\PhysicalDisk(*)\Disk Read Bytes/sec",
                "disk_write_bps": r"\PhysicalDisk(*)\Disk Write Bytes/sec",
                "disk_read_iops": r"\PhysicalDisk(*)\Disk Reads/sec",
                "disk_write_iops": r"\PhysicalDisk(*)\Disk Writes/sec",
                "disk_active_pct": r"\PhysicalDisk(*)\% Disk Time",
                "disk_queue_len": r"\PhysicalDisk(*)\Current Disk Queue Length",
                "vol_read_bps": r"\LogicalDisk(*)\Disk Read Bytes/sec",
                "vol_write_bps": r"\LogicalDisk(*)\Disk Write Bytes/sec",
            },
            wildcard_refresh_seconds=60.0,
            cache_ttl_seconds=0.45,
        )
        self.gpu_group = PdhQueryGroup(
            {
                "gpu_engine_util": r"\GPU Engine(*)\Utilization Percentage",
                "gpu_mem_dedicated": r"\GPU Adapter Memory(*)\Dedicated Usage",
                "gpu_mem_shared": r"\GPU Adapter Memory(*)\Shared Usage",
                "gpu_proc_dedicated": r"\GPU Process Memory(*)\Dedicated Usage",
            },
            wildcard_refresh_seconds=45.0,
            cache_ttl_seconds=0.85,
        )

    def close_all(self) -> None:
        self.fast_group.close()
        self.gpu_group.close()


_pdh_manager: Optional[PdhManager] = None
_pdh_lock = threading.Lock()


def get_pdh_manager() -> PdhManager:
    global _pdh_manager
    with _pdh_lock:
        if _pdh_manager is None:
            _pdh_manager = PdhManager()
        return _pdh_manager
