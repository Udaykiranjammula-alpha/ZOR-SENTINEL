"""GPU monitoring collector (NVIDIA NVML + Windows PDH WDDM + hybrid/sleep protection)."""

from __future__ import annotations

import ctypes
import re
from ctypes import wintypes
from typing import Any, Dict, List, Optional, Tuple

import psutil

from app.collectors.base import BaseCollector
from app.core.win32_native import DxgiAdapterInfo, get_dxgi_adapters, get_video_memory_registry_map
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


def _classify_gpu_type(name: str, vendor: str, has_multiple_gpus: bool, vram_bytes: Optional[int] = None) -> str:
    lower = name.lower()
    if vendor == "microsoft" or "virtual" in lower or "basic" in lower:
        return "virtual"
    if vendor == "nvidia":
        return "dedicated"
    if vendor == "intel":
        # Intel Arc A/B-series discrete laptop/desktop GPUs (note: Arc Graphics in Meteor/Lunar Lake without model code 'a3'/'a5'/'a7'/'b5' is integrated)
        if re.search(r"\barc\s+[ab]\d{3}", lower):
            return "dedicated"
        if "uhd" in lower or "iris" in lower or "hd graphics" in lower or "arc(tm) graphics" in lower or "arc graphics" in lower:
            return "integrated"
        return "dedicated" if ("arc" in lower and (vram_bytes or 0) >= 3_500_000_000) else "integrated"
    if vendor == "amd":
        if any(tok in lower for tok in ("radeon(tm) graphics", "radeon graphics", "610m", "660m", "680m", "740m", "760m", "780m", "840m", "860m", "880m", "890m")):
            return "integrated"
        if re.search(r"\bvega\s+(3|6|7|8|9|10|11)\b", lower):
            return "integrated"
        if re.search(r"\brx\s+\d", lower) or "pro " in lower or "firepro" in lower or "radeon pro" in lower:
            return "dedicated"
        if vram_bytes is not None and vram_bytes >= 3_500_000_000:
            return "dedicated"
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

    def __init__(
        self,
        sample_interval_ms: int = 1000,
        gpu_hint_provider: Optional[Any] = None,
    ) -> None:
        super().__init__(sample_interval_ms=sample_interval_ms, timeout_seconds=4.0)
        self._gpu_hint_provider = gpu_hint_provider
        self._wmi_gpus: Optional[List[Dict[str, Any]]] = None
        self._dxgi_cache: Dict[str, DxgiAdapterInfo] = {}
        self._reg_vram_cache: Optional[Dict[str, int]] = None
        self._nvml_initialized = False
        self._nvml_driver_version: Optional[str] = None
        self._nvml_unavailable_reason: Optional[str] = None
        self._has_sleeping_gpu = False

    def _get_registry_vram_map(self) -> Dict[str, int]:
        if self._reg_vram_cache is None:
            self._reg_vram_cache = get_video_memory_registry_map()
        return self._reg_vram_cache

    def _refresh_dxgi_if_safe(self, nvidia_sleeping: bool) -> None:
        # Querying DXGI only when no dGPU is sleeping avoids waking D3cold Optimus GPUs.
        if nvidia_sleeping:
            return
        for item in get_dxgi_adapters():
            if item.is_software or not item.description:
                continue
            self._dxgi_cache[item.description.lower()] = item

    def _match_dxgi(self, name: str) -> Optional[DxgiAdapterInfo]:
        key = name.lower().strip()
        if key in self._dxgi_cache:
            return self._dxgi_cache[key]
        for desc_key, info in self._dxgi_cache.items():
            if desc_key in key or key in desc_key:
                return info
        return None

    def _resolve_pdh_luid(
        self,
        name: str,
        is_nvidia: bool,
        wmi_gpus: List[Dict[str, Any]],
        luid_engines: Dict[str, Dict[str, float]],
        luid_mem: Dict[str, Dict[str, float]],
        used_luids: set[str],
    ) -> Optional[str]:
        dxgi_info = self._match_dxgi(name)
        if dxgi_info is not None:
            return dxgi_info.luid

        candidate_luids = [
            luid for luid in (set(luid_mem.keys()) | set(luid_engines.keys())) if luid not in used_luids
        ]
        if not candidate_luids:
            return None
        if len(wmi_gpus) <= 1 or len(candidate_luids) == 1:
            return max(
                candidate_luids,
                key=lambda lid: (luid_mem.get(lid, {}).get("dedicated", 0.0), luid_mem.get(lid, {}).get("shared", 0.0)),
            )
        if is_nvidia:
            # NVML dGPUs typically hold larger dedicated WDDM allocations than iGPUs when active
            best = max(candidate_luids, key=lambda lid: luid_mem.get(lid, {}).get("dedicated", 0.0))
            if luid_mem.get(best, {}).get("dedicated", 0.0) > 0:
                return best
        return None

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
        used_luids: set[str],
        sleeping_override: bool,
    ) -> List[GpuTelemetry]:
        import pynvml

        gpus: List[GpuTelemetry] = []
        if sleeping_override:
            return gpus

        count = pynvml.nvmlDeviceGetCount()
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

            adapter_pdh_luid = self._resolve_pdh_luid(name, True, wmi_gpus, luid_engines, luid_mem, used_luids)
            if adapter_pdh_luid:
                used_luids.add(adapter_pdh_luid)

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
                        if used_mem is None and adapter_pdh_luid:
                            used_mem = luid_pid_vram.get((adapter_pdh_luid, pid))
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
            if adapter_pdh_luid:
                eng = luid_engines.get(adapter_pdh_luid, {})
                mem_d = luid_mem.get(adapter_pdh_luid, {})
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
                    source="nvml+windows_pdh" if adapter_pdh_luid else "nvml",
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
        self._refresh_dxgi_if_safe(nvidia_sleeping)
        reg_vram = self._get_registry_vram_map()
        gpu_hints = self._gpu_hint_provider() if self._gpu_hint_provider else {}
        used_luids: set[str] = set()
        results: List[GpuTelemetry] = []

        if nvidia_sleeping:
            for i, ng in enumerate(nvidia_wmi):
                name = str(ng.get("Name", "NVIDIA GPU"))
                drv = str(ng["DriverVersion"]) if ng.get("DriverVersion") else None
                dxgi_match = self._match_dxgi(name)
                if dxgi_match is not None:
                    used_luids.add(dxgi_match.luid)
                nv_total = (
                    dxgi_match.dedicated_video_memory
                    if (dxgi_match and dxgi_match.dedicated_video_memory > 0)
                    else reg_vram.get(name.lower()) or (int(ng["AdapterRAM"]) if ng.get("AdapterRAM") else None)
                )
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
                        vram_total_bytes=nv_total,
                        source="win32_pnp_power",
                    )
                )
        elif self._ensure_nvml():
            results.extend(
                self._collect_nvml_gpus(
                    wmi_gpus,
                    luid_engines,
                    luid_mem,
                    luid_pid_vram,
                    used_luids,
                    sleeping_override=False,
                )
            )

        # Add any non-NVIDIA GPUs (AMD/Intel integrated or discrete) via WMI + DXGI + PDH + LHM hints
        nv_names_lower = {g.name.lower() for g in results}
        proc_name_cache: Dict[int, str] = {}
        next_idx = len(results)
        for wg in wmi_gpus:
            name = str(wg.get("Name", "Unknown GPU"))
            if name.lower() in nv_names_lower:
                continue
            vendor = _classify_vendor(name)
            drv = str(wg["DriverVersion"]) if wg.get("DriverVersion") else None

            dxgi_match = self._match_dxgi(name)
            adapter_ram = (
                dxgi_match.dedicated_video_memory
                if (dxgi_match and dxgi_match.dedicated_video_memory > 0)
                else reg_vram.get(name.lower()) or (int(wg["AdapterRAM"]) if wg.get("AdapterRAM") else None)
            )
            gpu_type = _classify_gpu_type(name, vendor, len(wmi_gpus) > 1, adapter_ram)

            matched_luid = self._resolve_pdh_luid(name, False, wmi_gpus, luid_engines, luid_mem, used_luids)
            if matched_luid:
                used_luids.add(matched_luid)

            util_gpu: Optional[float] = None
            util_3d: Optional[float] = None
            util_vdec: Optional[float] = None
            util_venc: Optional[float] = None
            shared_used: Optional[int] = None
            vram_used: Optional[int] = None
            gpu_procs: List[GpuProcessItem] = []
            if matched_luid:
                eng = luid_engines.get(matched_luid, {})
                mem_d = luid_mem.get(matched_luid, {})
                if eng:
                    util_3d = round(min(100.0, eng.get("3d", 0.0)), 2)
                    util_vdec = round(min(100.0, eng.get("videodecode", 0.0)), 2)
                    util_venc = round(min(100.0, eng.get("videoencode", 0.0)), 2)
                    util_gpu = round(min(100.0, eng.get("total", 0.0)), 2)
                if "dedicated" in mem_d:
                    vram_used = int(mem_d["dedicated"])
                if "shared" in mem_d:
                    shared_used = int(mem_d["shared"])

                # Top active processes using this GPU via PDH Dedicated / Engine PIDs
                pid_mem_pairs = sorted(
                    ((pid, mem) for (luid_k, pid), mem in luid_pid_vram.items() if luid_k == matched_luid and mem > 0),
                    key=lambda kv: kv[1],
                    reverse=True,
                )[:12]
                for pid, pmem in pid_mem_pairs:
                    pname = proc_name_cache.get(pid)
                    if pname is None:
                        try:
                            pname = psutil.Process(pid).name()
                            proc_name_cache[pid] = pname
                        except Exception:
                            pname = None
                    gpu_procs.append(GpuProcessItem(pid=pid, name=pname, used_vram_bytes=pmem, type="graphics"))

            # Merge optional LHM temperature / clocks / power / fan hints for AMD & Intel GPUs
            hint: Dict[str, Any] = {}
            name_low = name.lower()
            for hk, hval in gpu_hints.items():
                if hk == name_low or hk in name_low or name_low in hk:
                    hint = hval
                    break
            if not hint and len(wmi_gpus) == 1 and len(gpu_hints) == 1:
                hint = next(iter(gpu_hints.values()))

            vram_avail = (max(0, adapter_ram - vram_used) if (adapter_ram and vram_used is not None) else None)
            vram_pct = (
                round(min(100.0, vram_used / adapter_ram * 100.0), 2)
                if (adapter_ram and adapter_ram > 0 and vram_used is not None)
                else None
            )
            has_core_metrics = util_gpu is not None or hint.get("temperature_c") is not None

            results.append(
                GpuTelemetry(
                    id=f"{vendor}:{next_idx}",
                    index=next_idx,
                    name=name,
                    vendor=vendor,  # type: ignore[arg-type]
                    gpu_type=gpu_type,  # type: ignore[arg-type]
                    status="ok" if has_core_metrics else "partial",
                    power_state="active",
                    driver_version=drv,
                    source="dxgi+windows_pdh+lhm" if hint else ("dxgi+windows_pdh" if matched_luid else "wmi+windows_pdh"),
                    utilization_gpu_percent=util_gpu,
                    utilization_3d_percent=util_3d,
                    utilization_video_decode_percent=util_vdec,
                    utilization_video_encode_percent=util_venc,
                    vram_total_bytes=adapter_ram,
                    vram_used_bytes=vram_used,
                    vram_available_bytes=vram_avail,
                    vram_utilization_percent=vram_pct,
                    shared_memory_used_bytes=shared_used,
                    temperature_c=hint.get("temperature_c"),
                    clock_graphics_mhz=hint.get("clock_graphics_mhz"),
                    clock_memory_mhz=hint.get("clock_memory_mhz"),
                    power_draw_w=hint.get("power_draw_w"),
                    fan_speed_rpm=hint.get("fan_speed_rpm"),
                    processes=gpu_procs,
                )
            )
            next_idx += 1

        return results
