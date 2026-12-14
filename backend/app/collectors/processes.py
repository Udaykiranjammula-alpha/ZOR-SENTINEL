"""Advanced process inventory collector with PDH GPU/Disk correlation and safe termination."""

from __future__ import annotations

import re
import time
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

import psutil

from app.collectors.base import BaseCollector
from app.core.protection import ProtectionCheck, check_process_protection, verify_process_identity
from app.core.time_utils import epoch_to_utc_str
from app.core.win32_native import NativeProcessEntry, enumerate_processes_native, get_process_exe_and_owner
from app.core.win32_pdh import get_pdh_manager
from app.models.api import ProcessItem, ProcessSummary


_GPU_PID_RE = re.compile(r"pid_(\d+)_luid_")


@dataclass
class ProcessSnapshot:
    status: str
    source: str
    summary: ProcessSummary
    items: List[ProcessItem]


class ProcessCollector(BaseCollector[ProcessSnapshot]):
    """Collects paginated process telemetry via bulk Win32 NtQuerySystemInformation + cached per-PID metadata."""

    name = "processes"
    default_source = "win32_ntquery+psutil+windows_pdh"

    def __init__(self, sample_interval_ms: int = 3000) -> None:
        super().__init__(sample_interval_ms=sample_interval_ms, timeout_seconds=6.0)
        self._meta_cache: Dict[Tuple[int, int], Tuple[Optional[str], Optional[str], ProtectionCheck]] = {}
        self._prev_cpu: Dict[Tuple[int, int], Tuple[float, int]] = {}
        self._prev_io: Dict[Tuple[int, int], Tuple[float, int, int]] = {}
        self._proc_cache: Dict[int, psutil.Process] = {}
        self._prev_io_psutil: Dict[int, Tuple[float, int, int]] = {}
        self._logical_cores = max(1, psutil.cpu_count(logical=True) or 1)
        self._total_phys_bytes = max(1, int(psutil.virtual_memory().total))
        self._gpu_vram_by_pid: Dict[int, int] = {}

    def update_gpu_vram_map(self, vram_by_pid: Dict[int, int]) -> None:
        self._gpu_vram_by_pid = dict(vram_by_pid)

    def _read_per_pid_gpu_percent(self) -> Dict[int, float]:
        gpu_by_pid: Dict[int, float] = {}
        try:
            pdh = get_pdh_manager().gpu_group.sample()
            eng = pdh.get("gpu_engine_util", {})
            # Track max engine utilization per PID (matches Windows Task Manager per-process GPU column)
            pid_engines: Dict[Tuple[int, str], float] = {}
            for inst, val in eng.items():
                if val <= 0:
                    continue
                m = _GPU_PID_RE.search(inst)
                if not m:
                    continue
                pid = int(m.group(1))
                eng_type = inst.rsplit("_engtype_", 1)[-1] if "_engtype_" in inst else "other"
                key = (pid, eng_type)
                pid_engines[key] = pid_engines.get(key, 0.0) + float(val)
            for (pid, _), total_val in pid_engines.items():
                cur = gpu_by_pid.get(pid, 0.0)
                if total_val > cur:
                    gpu_by_pid[pid] = round(min(100.0, total_val), 2)
        except Exception:
            pass
        return gpu_by_pid

    def _collect_native(self, native_rows: List[NativeProcessEntry], gpu_by_pid: Dict[int, float]) -> ProcessSnapshot:
        now = time.monotonic()
        live_keys: set[Tuple[int, int]] = set()
        items: List[ProcessItem] = []
        total_threads = 0
        running_count = 0

        for row in native_rows:
            key = (row.pid, row.create_time_raw)
            live_keys.add(key)

            meta = self._meta_cache.get(key)
            if meta is None:
                exe_path, username = get_process_exe_and_owner(row.pid)
                prot = check_process_protection(row.pid, row.name, exe_path)
                meta = (exe_path, username, prot)
                self._meta_cache[key] = meta
            else:
                exe_path, username, prot = meta

            if row.status == "running":
                running_count += 1
            total_threads += row.num_threads

            cpu_pct: Optional[float] = None
            if row.pid == 0:
                cpu_pct = 0.0
            else:
                prev_cpu = self._prev_cpu.get(key)
                if prev_cpu is not None:
                    prev_t, prev_ticks = prev_cpu
                    dt = now - prev_t
                    if dt > 0.05 and row.cpu_time_100ns >= prev_ticks:
                        cpu_sec = (row.cpu_time_100ns - prev_ticks) / 10_000_000.0
                        cpu_pct = round(min(100.0, max(0.0, (cpu_sec / (dt * self._logical_cores)) * 100.0)), 2)
                    else:
                        cpu_pct = 0.0
                self._prev_cpu[key] = (now, row.cpu_time_100ns)

            disk_r: Optional[float] = None
            disk_w: Optional[float] = None
            prev_io = self._prev_io.get(key)
            if prev_io is not None:
                prev_t, prev_r, prev_w = prev_io
                dt = now - prev_t
                if dt > 0.1 and row.read_bytes >= prev_r and row.write_bytes >= prev_w:
                    disk_r = round((row.read_bytes - prev_r) / dt, 1)
                    disk_w = round((row.write_bytes - prev_w) / dt, 1)
            self._prev_io[key] = (now, row.read_bytes, row.write_bytes)

            mem_rss = row.working_set_bytes
            mem_pct = round(min(100.0, max(0.0, mem_rss / self._total_phys_bytes * 100.0)), 2)

            items.append(
                ProcessItem(
                    pid=row.pid,
                    ppid=row.ppid,
                    name=row.name,
                    exe_path=exe_path,
                    username=username,
                    status=row.status,
                    cpu_percent=cpu_pct,
                    memory_rss_bytes=mem_rss,
                    memory_private_bytes=row.private_bytes,
                    memory_percent=mem_pct,
                    threads=row.num_threads,
                    handles=row.handle_count,
                    create_time_utc=epoch_to_utc_str(row.create_time_epoch),
                    create_time_epoch=row.create_time_epoch,
                    gpu_percent=gpu_by_pid.get(row.pid),
                    gpu_vram_bytes=self._gpu_vram_by_pid.get(row.pid),
                    disk_read_bytes_per_sec=disk_r,
                    disk_write_bytes_per_sec=disk_w,
                    is_protected=prot.is_protected,
                    protection_reason=prot.reason,
                )
            )

        for old_key in list(self._meta_cache.keys()):
            if old_key not in live_keys:
                self._meta_cache.pop(old_key, None)
                self._prev_cpu.pop(old_key, None)
                self._prev_io.pop(old_key, None)

        return ProcessSnapshot(
            status="ok",
            source=self.default_source,
            summary=ProcessSummary(
                total_processes=len(items),
                total_threads=total_threads,
                running_processes=running_count,
            ),
            items=items,
        )

    def _collect_psutil_fallback(self, gpu_by_pid: Dict[int, float]) -> ProcessSnapshot:
        now = time.monotonic()
        live_pids: set[int] = set()
        items: List[ProcessItem] = []
        total_threads = 0
        running_count = 0

        for proc in psutil.process_iter(["pid", "ppid", "name", "status", "create_time"]):
            try:
                pid = int(proc.info["pid"])
                live_pids.add(pid)
                cached = self._proc_cache.get(pid)
                if cached is None:
                    cached = proc
                    try:
                        cached.cpu_percent(interval=None)
                    except (psutil.NoSuchProcess, psutil.AccessDenied):
                        pass
                    self._proc_cache[pid] = cached

                name = str(proc.info.get("name") or f"pid-{pid}")
                ppid = int(proc.info["ppid"]) if proc.info.get("ppid") is not None else None
                status = str(proc.info.get("status") or "unknown")
                if status == "running":
                    running_count += 1

                ctime = float(proc.info["create_time"]) if proc.info.get("create_time") else None
                ctime_utc = epoch_to_utc_str(ctime)

                cpu_pct: Optional[float] = None
                if pid == 0:
                    cpu_pct = 0.0
                else:
                    try:
                        raw_cpu = cached.cpu_percent(interval=None)
                        cpu_pct = round(min(100.0, max(0.0, float(raw_cpu) / self._logical_cores)), 2)
                    except (psutil.NoSuchProcess, psutil.AccessDenied):
                        pass

                mem_rss: Optional[int] = None
                mem_priv: Optional[int] = None
                mem_pct: Optional[float] = None
                try:
                    mi = cached.memory_info()
                    mem_rss = int(mi.rss)
                    mem_priv = int(getattr(mi, "private", mi.vms)) if hasattr(mi, "private") else None
                    mem_pct = round(min(100.0, max(0.0, mem_rss / self._total_phys_bytes * 100.0)), 2)
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    pass

                threads: Optional[int] = None
                handles: Optional[int] = None
                try:
                    threads = int(cached.num_threads())
                    total_threads += threads
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    pass
                try:
                    handles = int(cached.num_handles())
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    pass

                exe_path: Optional[str] = None
                username: Optional[str] = None
                try:
                    exe_path = cached.exe() or None
                except (psutil.NoSuchProcess, psutil.AccessDenied, OSError):
                    pass
                try:
                    username = cached.username() or None
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    pass

                disk_r: Optional[float] = None
                disk_w: Optional[float] = None
                try:
                    io = cached.io_counters()
                    prev = self._prev_io_psutil.get(pid)
                    if prev is not None:
                        prev_t, prev_r, prev_w = prev
                        dt = now - prev_t
                        if dt > 0.1 and io.read_bytes >= prev_r and io.write_bytes >= prev_w:
                            disk_r = round((io.read_bytes - prev_r) / dt, 1)
                            disk_w = round((io.write_bytes - prev_w) / dt, 1)
                    self._prev_io_psutil[pid] = (now, int(io.read_bytes), int(io.write_bytes))
                except (psutil.NoSuchProcess, psutil.AccessDenied):
                    pass

                prot = check_process_protection(pid, name, exe_path)
                items.append(
                    ProcessItem(
                        pid=pid,
                        ppid=ppid,
                        name=name,
                        exe_path=exe_path,
                        username=username,
                        status=status,
                        cpu_percent=cpu_pct,
                        memory_rss_bytes=mem_rss,
                        memory_private_bytes=mem_priv,
                        memory_percent=mem_pct,
                        threads=threads,
                        handles=handles,
                        create_time_utc=ctime_utc,
                        create_time_epoch=ctime,
                        gpu_percent=gpu_by_pid.get(pid),
                        gpu_vram_bytes=self._gpu_vram_by_pid.get(pid),
                        disk_read_bytes_per_sec=disk_r,
                        disk_write_bytes_per_sec=disk_w,
                        is_protected=prot.is_protected,
                        protection_reason=prot.reason,
                    )
                )
            except (psutil.NoSuchProcess, psutil.ZombieProcess):
                continue
            except Exception:
                continue

        for old_pid in list(self._proc_cache.keys()):
            if old_pid not in live_pids:
                self._proc_cache.pop(old_pid, None)
                self._prev_io_psutil.pop(old_pid, None)

        return ProcessSnapshot(
            status="ok",
            source="psutil+windows_pdh",
            summary=ProcessSummary(
                total_processes=len(items),
                total_threads=total_threads,
                running_processes=running_count,
            ),
            items=items,
        )

    def collect_sync(self) -> ProcessSnapshot:
        gpu_by_pid = self._read_per_pid_gpu_percent()
        native_rows = enumerate_processes_native()
        if native_rows is not None:
            return self._collect_native(native_rows, gpu_by_pid)
        return self._collect_psutil_fallback(gpu_by_pid)

    @staticmethod
    def terminate_process_verified(
        pid: int,
        expected_create_time: float,
        force: bool = False,
    ) -> Tuple[bool, str, Optional[str]]:
        """Safely terminate a process after identity + critical-process verification and confirm exit.
        Returns (success, error_code_or_OK, process_name).
        """
        ok, proc, status_code = verify_process_identity(pid, expected_create_time)
        if not ok or proc is None:
            return False, status_code, None

        try:
            name = proc.name()
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            name = f"pid-{pid}"

        try:
            exe_path = proc.exe()
        except Exception:
            exe_path = None

        prot = check_process_protection(pid, name, exe_path)
        if prot.is_protected:
            return False, "PROTECTED_PROCESS", name

        try:
            if force:
                proc.kill()
            else:
                proc.terminate()
            proc.wait(timeout=2.5)
            return True, "OK", name
        except psutil.NoSuchProcess:
            return True, "OK", name
        except psutil.TimeoutExpired:
            if not force:
                return False, "TERMINATE_TIMEOUT", name
            try:
                proc.kill()
                proc.wait(timeout=1.5)
                return True, "OK", name
            except psutil.NoSuchProcess:
                return True, "OK", name
            except psutil.AccessDenied:
                return False, "PERMISSION_DENIED", name
            except Exception:
                return False, "TERMINATE_FAILED", name
        except psutil.AccessDenied:
            return False, "PERMISSION_DENIED", name
        except Exception:
            return False, "TERMINATE_FAILED", name
