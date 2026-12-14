"""GPU monitoring collector (NVIDIA NVML + Windows PDH WDDM + hybrid/sleep protection)."""

from __future__ import annotations

import ctypes
import re
from ctypes import wintypes
from typing import Any, Dict, List, Optional, Tuple

import psutil

from app.collectors.base import BaseCollector
from app.core.win32_pdh import get_pdh_manager
from app.core.win32_wmi import query_wmi
from app.models.telemetry import GpuProcessItem, GpuTelemetry


_GPU_PID_RE = re.compile(
    r"pid_(\d+)_luid_(0x[0-9a-fA-F]+_0x[0-9a-fA-F]+)_phys_\d+_eng_\d+_engtype_([A-Za-z0-9_]+)"
)

# NVML clock throttle / event reason masks
_THROTTLE_SW_POWER_CAP = 0x0000000000000004
_THROTTLE_HW_SLOWDOWN = 0x0000000000000008
_THROTTLE_SW_THERMAL = 0x0000000000000020
_THROTTLE_HW_THERMAL = 0x0000000000000040
_THROTTLE_HW_POWER_BRAKE = 0x0000000000000080


def _classify_vendor(name: str) -> str:
    lower = name.lower()
    if "nvidia" in lower or "geforce" in lower or "rtx" in lower or "gtx" in lower or "quadro" in lower:
        return "nvidia"
    if "amd" in lower or "radeon" in lower:
        return "amd"
    if "intel" in lower or "uhd" in lower or "iris" in lower or "arc" in lower:
        return "intel"
    if "microsoft" in lower or "basic render" in lower:
        return "microsoft"
    return "other"


def _classify_gpu_type(name: str, vendor: str, has_multiple_gpus: bool) -> str:
    lower = name.lower()
    if vendor == "microsoft" or "virtual" in lower or "basic" in lower:
        return "virtual"
    if vendor == "nvidia":
        return "dedicated"
    if vendor == "intel":
        return "dedicated" if "arc" in lower else "integrated"
    if vendor == "amd":
        if "radeon(tm) graphics" in lower or "vega" in lower or "680m" in lower or "780m" in lower or "610m" in lower:
            return "integrated"
        return "integrated" if has_multiple_gpus else "dedicated"
    return "unknown"


def _get_pnp_power_state(pnp_device_id: Optional[str]) -> Optional[int]:
    """Query CM_POWER_DATA.MostRecentPowerState via cfgmgr32 without waking D3cold devices.
    Returns 1 for D0 (active), 2..4 for D1..D3 (low power / sleeping), or None if unavailable.
    """
    if not pnp_device_id:
        return None
    try:
        cfgmgr32 = ctypes.WinDLL("cfgmgr32", use_last_error=True)

        class DEVPROPKEY(ctypes.Structure):
            _fields_ = [
                ("fmtid_d1", wintypes.DWORD),
                ("fmtid_d2", wintypes.WORD),
                ("fmtid_d3", wintypes.WORD),
                ("fmtid_d4", ctypes.c_ubyte * 8),
                ("pid", wintypes.ULONG),
            ]

        dev_inst = wintypes.DWORD(0)
        if cfgmgr32.CM_Locate_DevNodeW(ctypes.byref(dev_inst), ctypes.c_wchar_p(pnp_device_id), 0) != 0:
            return None

        # DEVPKEY_Device_PowerData: {A45C254E-DF1C-4EFD-8020-67D146A850E0}, pid=32
        pkey = DEVPROPKEY(
            0xA45C254E,
            0xDF1C,
            0x4EFD,
            (ctypes.c_ubyte * 8)(0x80, 0x20, 0x67, 0xD1, 0x46, 0xA8, 0x50, 0xE0),
            32,
        )
        prop_type = wintypes.ULONG(0)
        buf_len = wintypes.ULONG(256)
        buf = ctypes.create_string_buffer(256)
        cr = cfgmgr32.CM_Get_DevNode_PropertyW(
            dev_inst,
            ctypes.byref(pkey),
            ctypes.byref(prop_type),
            buf,
            ctypes.byref(buf_len),
            0,
        )
        if cr != 0 or buf_len.value < 8:
            return None
        # CM_POWER_DATA: DWORD PD_Size (0..3), DEVICE_POWER_STATE PD_MostRecentPowerState (4..7)
        state = int.from_bytes(buf.raw[4:8], "little", signed=False)
        return state
    except Exception:
        return None


class GpuCollector(BaseCollector[List[GpuTelemetry]]):
    """Collects NVIDIA NVML and Windows WDDM PDH metrics for all physical GPUs."""

    name = "gpu"
    default_source = "nvml+windows_pdh"

    def __init__(self, sample_interval_ms: int = 1000) -> None:
        super().__init__(sample_interval_ms=sample_interval_ms, timeout_seconds=4.0)
        self._wmi_gpus: Optional[List[Dict[str, Any]]] = None
        self._nvml_initialized = False
        self._nvml_driver_version: Optional[str] = None
        self._nvml_unavailable_reason: Optional[str] = None
        self._has_sleeping_gpu = False

    @property
    def has_sleeping_gpu(self) -> bool:
        return self._has_sleeping_gpu

    def _discover_wmi_gpus(self) -> List[Dict[str, Any]]:
        if self._wmi_gpus is not None:
            return self._wmi_gpus
        try:
            rows = query_wmi(
                "root\\cimv2",
                "SELECT Name, PNPDeviceID, AdapterRAM, DriverVersion, VideoProcessor, Status FROM Win32_VideoController",
                ["Name", "PNPDeviceID", "AdapterRAM", "DriverVersion", "VideoProcessor", "Status"],
            )
            cleaned = [r for r in rows if r.get("Name") and "microsoft basic" not in str(r["Name"]).lower()]
            self._wmi_gpus = cleaned
        except Exception:
            self._wmi_gpus = []
        return self._wmi_gpus

    def _ensure_nvml(self) -> bool:
        if self._nvml_initialized:
            return True
        if self._nvml_unavailable_reason is not None:
            return False
        try:
            import pynvml

            pynvml.nvmlInit()
            self._nvml_initialized = True
            try:
                drv = pynvml.nvmlSystemGetDriverVersion()
                self._nvml_driver_version = drv.decode() if isinstance(drv, bytes) else str(drv)
            except Exception:
                pass
            return True
        except Exception as exc:
            self._nvml_unavailable_reason = str(exc)
            return False

    def shutdown(self) -> None:
        if self._nvml_initialized:
            try:
                import pynvml

                pynvml.nvmlShutdown()
            except Exception:
                pass
            self._nvml_initialized = False

    def extract_status_and_source(self, data: List[GpuTelemetry]) -> Tuple[str, str]:  # type: ignore[override]
        if not data:
            return "unavailable", "wmi"
        statuses = {g.status for g in data}
        sources = "+".join(dict.fromkeys(g.source for g in data))
        if "error" in statuses or "unavailable" in statuses:
            return ("partial" if "ok" in statuses or "sleeping" in statuses else "unavailable"), sources
        if "partial" in statuses:
            return "partial", sources
        return "ok", sources

    def _read_pdh_gpu_stats(self) -> Tuple[Dict[str, Dict[str, float]], Dict[str, Dict[str, float]], Dict[Tuple[str, int], int]]:
        """Return (luid_engines, luid_mem, luid_pid_vram) from PDH GPU Engine, Adapter Memory, and Process Memory."""
        pdh = get_pdh_manager().gpu_group.sample()
        engine_map = pdh.get("gpu_engine_util", {})
        mem_ded = pdh.get("gpu_mem_dedicated", {})
        mem_shr = pdh.get("gpu_mem_shared", {})
        proc_ded = pdh.get("gpu_proc_dedicated", {})

        luid_engines: Dict[str, Dict[str, float]] = {}
        for inst, val in engine_map.items():
            m = _GPU_PID_RE.search(inst)
            if not m:
                continue
            luid = m.group(2).lower()
            eng_type = m.group(3).lower()
            bucket = luid_engines.setdefault(luid, {"3d": 0.0, "videodecode": 0.0, "videoencode": 0.0, "copy": 0.0, "total": 0.0})
            if "3d" in eng_type:
                bucket["3d"] += val
            elif "videodecode" in eng_type:
                bucket["videodecode"] += val
            elif "videoencode" in eng_type:
                bucket["videoencode"] += val
            elif "copy" in eng_type:
                bucket["copy"] += val
            bucket["total"] = max(bucket["total"], bucket["3d"], bucket["videodecode"], bucket["videoencode"])

        luid_mem: Dict[str, Dict[str, float]] = {}
        for inst, val in mem_ded.items():
            m = re.search(r"luid_(0x[0-9a-fA-F]+_0x[0-9a-fA-F]+)", inst)
            if m:
                luid_mem.setdefault(m.group(1).lower(), {})["dedicated"] = val
        for inst, val in mem_shr.items():
            m = re.search(r"luid_(0x[0-9a-fA-F]+_0x[0-9a-fA-F]+)", inst)
            if m:
                luid_mem.setdefault(m.group(1).lower(), {})["shared"] = val

        luid_pid_vram: Dict[Tuple[str, int], int] = {}
        for inst, val in proc_ded.items():
            if not val or val <= 0:
                continue
            m = re.search(r"pid_(\d+)_luid_(0x[0-9a-fA-F]+_0x[0-9a-fA-F]+)", inst)
            if m:
                pid = int(m.group(1))
                luid = m.group(2).lower()
                luid_pid_vram[(luid, pid)] = luid_pid_vram.get((luid, pid), 0) + int(val)

        return luid_engines, luid_mem, luid_pid_vram

    @staticmethod
    def _nvml_throttle_decode(bitmask: int) -> Tuple[bool, bool, List[str]]:
        reasons: List[str] = []
        thermal = False
        power = False
        if bitmask & _THROTTLE_SW_POWER_CAP:
            power = True
            reasons.append("sw_power_cap")
        if bitmask & _THROTTLE_HW_POWER_BRAKE:
            power = True
            reasons.append("hw_power_brake")
        if bitmask & _THROTTLE_SW_THERMAL:
            thermal = True
            reasons.append("sw_thermal_slowdown")
        if bitmask & _THROTTLE_HW_THERMAL:
            thermal = True
            reasons.append("hw_thermal_slowdown")
        if bitmask & _THROTTLE_HW_SLOWDOWN:
            reasons.append("hw_slowdown")
        return thermal, power, reasons

    def _collect_nvml_gpus(
        self,
        wmi_gpus: List[Dict[str, Any]],
        luid_engines: Dict[str, Dict[str, float]],
        luid_mem: Dict[str, Dict[str, float]],
        luid_pid_vram: Dict[Tuple[str, int], int],
        sleeping_override: bool,
    ) -> List[GpuTelemetry]:
        import pynvml

        gpus: List[GpuTelemetry] = []
        if sleeping_override:
            return gpus

        count = pynvml.nvmlDeviceGetCount()
        # Heuristic: pick PDH LUID with non-zero dedicated memory if only 1 physical GPU exists
        primary_pdh_luid: Optional[str] = None
        if len(wmi_gpus) <= 1 and luid_mem:
            best = max(luid_mem.items(), key=lambda kv: kv[1].get("dedicated", 0.0))
            if best[1].get("dedicated", 0.0) > 0:
                primary_pdh_luid = best[0]

        proc_name_cache: Dict[int, str] = {}

        def _proc_name(pid: int) -> Optional[str]:
            if pid in proc_name_cache:
                return proc_name_cache[pid]
            try:
                name = psutil.Process(pid).name()
                proc_name_cache[pid] = name
                return name
            except Exception:
                return None

        for idx in range(count):
            h = pynvml.nvmlDeviceGetHandleByIndex(idx)
            raw_name = pynvml.nvmlDeviceGetName(h)
            name = raw_name.decode() if isinstance(raw_name, bytes) else str(raw_name)

            bus_id: Optional[str] = None
            try:
                pci = pynvml.nvmlDeviceGetPciInfo(h)
                raw_bus = getattr(pci, "busId", None)
                if raw_bus is not None:
                    bus_id = raw_bus.decode() if isinstance(raw_bus, bytes) else str(raw_bus)
            except Exception:
                pass

            util_gpu: Optional[float] = None
            util_mem: Optional[float] = None
            try:
                u = pynvml.nvmlDeviceGetUtilizationRates(h)
                util_gpu = round(float(u.gpu), 2)
                util_mem = round(float(u.memory), 2)
            except Exception:
                pass

            vram_total: Optional[int] = None
            vram_used: Optional[int] = None
            vram_avail: Optional[int] = None
            vram_pct: Optional[float] = None
            try:
                mem = pynvml.nvmlDeviceGetMemoryInfo(h)
                vram_total = int(mem.total)
                vram_used = int(mem.used)
                vram_avail = int(mem.free)
                if vram_total > 0:
                    vram_pct = round(vram_used / vram_total * 100.0, 2)
            except Exception:
                pass

            temp_c: Optional[float] = None
            try:
                temp_c = float(pynvml.nvmlDeviceGetTemperature(h, pynvml.NVML_TEMPERATURE_GPU))
            except Exception:
                pass

            clk_gfx: Optional[float] = None
            clk_mem: Optional[float] = None
            clk_gfx_max: Optional[float] = None
            clk_mem_max: Optional[float] = None
            try:
                clk_gfx = float(pynvml.nvmlDeviceGetClockInfo(h, pynvml.NVML_CLOCK_GRAPHICS))
            except Exception:
                pass
            try:
                clk_mem = float(pynvml.nvmlDeviceGetClockInfo(h, pynvml.NVML_CLOCK_MEM))
            except Exception:
                pass
            try:
                clk_gfx_max = float(pynvml.nvmlDeviceGetMaxClockInfo(h, pynvml.NVML_CLOCK_GRAPHICS))
            except Exception:
                pass
            try:
                clk_mem_max = float(pynvml.nvmlDeviceGetMaxClockInfo(h, pynvml.NVML_CLOCK_MEM))
            except Exception:
                pass

            pwr_w: Optional[float] = None
            pwr_lim_w: Optional[float] = None
            pwr_def_w: Optional[float] = None
            try:
                pwr_w = round(pynvml.nvmlDeviceGetPowerUsage(h) / 1000.0, 2)
            except Exception:
                pass
            # Laptop GPUs use EnforcedPowerLimit when PowerManagementLimit raises NotSupported
            try:
                pwr_lim_w = round(pynvml.nvmlDeviceGetEnforcedPowerLimit(h) / 1000.0, 2)
            except Exception:
                try:
                    pwr_lim_w = round(pynvml.nvmlDeviceGetPowerManagementLimit(h) / 1000.0, 2)
                except Exception:
                    pass
            try:
                pwr_def_w = round(pynvml.nvmlDeviceGetPowerManagementDefaultLimit(h) / 1000.0, 2)
            except Exception:
                pass

            fan_pct: Optional[float] = None
            try:
                fan_pct = float(pynvml.nvmlDeviceGetFanSpeed(h))
            except Exception:
                pass

            pstate_str: Optional[str] = None
            power_state = "active"
            try:
                ps = int(pynvml.nvmlDeviceGetPerformanceState(h))
                pstate_str = f"P{ps}"
                # P0..P8 are normal operational states when desktop compositing / D3D apps run;
                # only deep idle P12+ qualifies as low_power.
                if ps >= 12:
                    power_state = "low_power"
            except Exception:
                power_state = "unknown"

            thermal_throt: Optional[bool] = None
            power_throt: Optional[bool] = None
            throt_reasons: Optional[List[str]] = None
            try:
                mask = int(pynvml.nvmlDeviceGetCurrentClocksEventReasons(h))
                thermal_throt, power_throt, throt_reasons = self._nvml_throttle_decode(mask)
            except Exception:
                try:
                    mask = int(pynvml.nvmlDeviceGetCurrentClocksThrottleReasons(h))
                    thermal_throt, power_throt, throt_reasons = self._nvml_throttle_decode(mask)
                except Exception:
                    pass

            gpu_procs: List[GpuProcessItem] = []
            seen_pids: set[int] = set()
            for ptype, fn_name in (("graphics", "nvmlDeviceGetGraphicsRunningProcesses"), ("compute", "nvmlDeviceGetComputeRunningProcesses")):
                fn = getattr(pynvml, fn_name, None)
                if fn is None:
                    continue
                try:
                    for p in fn(h):
                        pid = int(p.pid)
                        if pid in seen_pids:
                            continue
                        seen_pids.add(pid)
                        raw_mem = getattr(p, "usedGpuMemory", None)
                        used_mem = int(raw_mem) if (raw_mem is not None and 0 < raw_mem < 2**60) else None
                        if used_mem is None and primary_pdh_luid:
                            used_mem = luid_pid_vram.get((primary_pdh_luid, pid))
                        gpu_procs.append(
                            GpuProcessItem(
                                pid=pid,
                                name=_proc_name(pid),
                                used_vram_bytes=used_mem,
                                type=ptype,
                            )
                        )
                except Exception:
                    pass

            util_3d: Optional[float] = None
            util_vdec: Optional[float] = None
            util_venc: Optional[float] = None
            shared_used: Optional[int] = None
            if primary_pdh_luid:
                eng = luid_engines.get(primary_pdh_luid, {})
                mem_d = luid_mem.get(primary_pdh_luid, {})
                if eng:
                    util_3d = round(min(100.0, eng.get("3d", 0.0)), 2)
                    util_vdec = round(min(100.0, eng.get("videodecode", 0.0)), 2)
                    util_venc = round(min(100.0, eng.get("videoencode", 0.0)), 2)
                if "shared" in mem_d:
                    shared_used = int(mem_d["shared"])
                # Align Dedicated VRAM with Windows Task Manager / WDDM per-process Dedicated Usage sum
                # instead of NVML reserved-allocator total.
                pdh_ded = mem_d.get("dedicated")
                if pdh_ded is not None and vram_total and 0 <= int(pdh_ded) <= vram_total:
                    vram_used = int(pdh_ded)
                    vram_avail = max(0, vram_total - vram_used)
                    vram_pct = round(vram_used / vram_total * 100.0, 2)

            gpus.append(
                GpuTelemetry(
                    id=f"nvidia:{bus_id or idx}",
                    index=idx,
                    name=name,
                    vendor="nvidia",
                    gpu_type="dedicated",
                    status="ok",
                    power_state=power_state,  # type: ignore[arg-type]
                    pstate=pstate_str,
                    driver_version=self._nvml_driver_version,
                    bus_id=bus_id,
                    source="nvml+windows_pdh" if primary_pdh_luid else "nvml",
                    utilization_gpu_percent=util_gpu,
                    utilization_memory_controller_percent=util_mem,
                    utilization_3d_percent=util_3d,
                    utilization_video_decode_percent=util_vdec,
                    utilization_video_encode_percent=util_venc,
                    vram_total_bytes=vram_total,
                    vram_used_bytes=vram_used,
                    vram_available_bytes=vram_avail,
                    vram_utilization_percent=vram_pct,
                    shared_memory_used_bytes=shared_used,
                    temperature_c=temp_c,
                    clock_graphics_mhz=clk_gfx,
                    clock_memory_mhz=clk_mem,
                    clock_graphics_max_mhz=clk_gfx_max,
                    clock_memory_max_mhz=clk_mem_max,
                    power_draw_w=pwr_w,
                    power_limit_w=pwr_lim_w,
                    power_default_limit_w=pwr_def_w,
                    fan_speed_percent=fan_pct,
                    fan_speed_rpm=None,
                    thermal_throttling=thermal_throt,
                    power_throttling=power_throt,
                    throttle_reasons=throt_reasons,
                    processes=gpu_procs,
                )
            )
        return gpus

    def collect_sync(self) -> List[GpuTelemetry]:
        wmi_gpus = self._discover_wmi_gpus()
        luid_engines, luid_mem, luid_pid_vram = self._read_pdh_gpu_stats()

        has_non_nvidia = any(_classify_vendor(str(g.get("Name", ""))) != "nvidia" for g in wmi_gpus)
        nvidia_wmi = [g for g in wmi_gpus if _classify_vendor(str(g.get("Name", ""))) == "nvidia"]

        # Hybrid graphics sleeping dGPU check: only avoid NVML if another GPU exists AND NVIDIA PnP node is in D2/D3
        nvidia_sleeping = False
        if has_non_nvidia and nvidia_wmi:
            pstate = _get_pnp_power_state(nvidia_wmi[0].get("PNPDeviceID"))
            if pstate is not None and pstate > 1:
                nvidia_sleeping = True

        self._has_sleeping_gpu = nvidia_sleeping
        results: List[GpuTelemetry] = []

        if nvidia_sleeping:
            for i, ng in enumerate(nvidia_wmi):
                name = str(ng.get("Name", "NVIDIA GPU"))
                drv = str(ng["DriverVersion"]) if ng.get("DriverVersion") else None
                results.append(
                    GpuTelemetry(
                        id=f"nvidia:wmi:{i}",
                        index=i,
                        name=name,
                        vendor="nvidia",
                        gpu_type="dedicated",
                        status="sleeping",
                        power_state="sleeping",
                        driver_version=drv,
                        source="win32_pnp_power",
                    )
                )
        elif self._ensure_nvml():
            results.extend(self._collect_nvml_gpus(wmi_gpus, luid_engines, luid_mem, luid_pid_vram, sleeping_override=False))

        # Add any non-NVIDIA GPUs (AMD/Intel integrated or discrete) via WMI + PDH without pretending NVML supports them
        nv_names_lower = {g.name.lower() for g in results}
        next_idx = len(results)
        for wg in wmi_gpus:
            name = str(wg.get("Name", "Unknown GPU"))
            if name.lower() in nv_names_lower:
                continue
            vendor = _classify_vendor(name)
            gpu_type = _classify_gpu_type(name, vendor, len(wmi_gpus) > 1)
            drv = str(wg["DriverVersion"]) if wg.get("DriverVersion") else None
            adapter_ram = int(wg["AdapterRAM"]) if wg.get("AdapterRAM") else None

            # Match PDH LUID heuristically if integrated GPU is the only non-NV GPU with PDH activity
            util_gpu: Optional[float] = None
            util_3d: Optional[float] = None
            util_vdec: Optional[float] = None
            util_venc: Optional[float] = None
            shared_used: Optional[int] = None
            vram_used: Optional[int] = None
            if len(wmi_gpus) == 1 and luid_mem:
                best_luid = max(luid_mem.items(), key=lambda kv: kv[1].get("dedicated", 0.0) + kv[1].get("shared", 0.0))[0]
                eng = luid_engines.get(best_luid, {})
                mem_d = luid_mem.get(best_luid, {})
                if eng:
                    util_3d = round(min(100.0, eng.get("3d", 0.0)), 2)
                    util_vdec = round(min(100.0, eng.get("videodecode", 0.0)), 2)
                    util_venc = round(min(100.0, eng.get("videoencode", 0.0)), 2)
                    util_gpu = round(min(100.0, eng.get("total", 0.0)), 2)
                if "dedicated" in mem_d:
                    vram_used = int(mem_d["dedicated"])
                if "shared" in mem_d:
                    shared_used = int(mem_d["shared"])

            vram_avail = (max(0, adapter_ram - vram_used) if (adapter_ram and vram_used is not None) else None)
            vram_pct = (round(vram_used / adapter_ram * 100.0, 2) if (adapter_ram and adapter_ram > 0 and vram_used is not None) else None)

            results.append(
                GpuTelemetry(
                    id=f"{vendor}:{next_idx}",
                    index=next_idx,
                    name=name,
                    vendor=vendor,  # type: ignore[arg-type]
                    gpu_type=gpu_type,  # type: ignore[arg-type]
                    status="partial",
                    power_state="active",
                    driver_version=drv,
                    source="wmi+windows_pdh",
                    utilization_gpu_percent=util_gpu,
                    utilization_3d_percent=util_3d,
                    utilization_video_decode_percent=util_vdec,
                    utilization_video_encode_percent=util_venc,
                    vram_total_bytes=adapter_ram,
                    vram_used_bytes=vram_used,
                    vram_available_bytes=vram_avail,
                    vram_utilization_percent=vram_pct,
                    shared_memory_used_bytes=shared_used,
                )
            )
            next_idx += 1

        return results
