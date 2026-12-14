"""Thermal, fan, voltage, and power sensor collector (LHM Bridge + NVML + Win32 ThermalZone)."""

from __future__ import annotations

import json
import logging
import subprocess
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from app.collectors.base import BaseCollector
from app.core.win32_native import get_physical_disk_temperature_ioctl, is_process_elevated
from app.core.win32_wmi import query_wmi
from app.models.telemetry import SensorItem, ThermalsSummary, ThermalsTelemetry

logger = logging.getLogger(__name__)

_UNIT_MAP = {
    "Temperature": ("temperature", "°C"),
    "Fan": ("fan", "RPM"),
    "Voltage": ("voltage", "V"),
    "Power": ("power", "W"),
    "Clock": ("clock", "MHz"),
    "Load": ("load", "%"),
    "Throughput": ("throughput", "B/s"),
}

_HW_TYPE_MAP = {
    "Cpu": "cpu",
    "GpuNvidia": "gpu",
    "GpuAmd": "gpu",
    "GpuIntel": "gpu",
    "Motherboard": "motherboard",
    "SuperIO": "motherboard",
    "EmbeddedController": "motherboard",
    "Storage": "storage",
    "Memory": "memory",
    "Network": "network",
    "Battery": "battery",
}


class ThermalsCollector(BaseCollector[ThermalsTelemetry]):
    """Collects dynamic hardware sensors from ZorSensorBridge (LibreHardwareMonitor) and Win32 WMI."""

    name = "thermals"
    default_source = "lhm_bridge+win32_thermal_zone"

    def __init__(
        self,
        bridge_exe_path: Path,
        sample_interval_ms: int = 2000,
        skip_gpu_provider: Optional[Callable[[], bool]] = None,
    ) -> None:
        # First cold .NET + LHM Computer.Open() pass can take ~7s; allow 12s timeout
        super().__init__(sample_interval_ms=sample_interval_ms, timeout_seconds=12.0)
        self._bridge_exe = bridge_exe_path
        self._skip_gpu_provider = skip_gpu_provider
        self._proc: Optional[subprocess.Popen[str]] = None
        self._proc_skip_gpu: bool = False
        self._proc_lock = threading.Lock()
        self._lhm_available = False
        self._lhm_elevated = is_process_elevated()
        self._lhm_error: Optional[str] = None
        self._observed_bounds: Dict[str, Tuple[float, float]] = {}

        # Cross-collector hints read safely by CPU, GPU, and Storage collectors
        self._hints_lock = threading.Lock()
        self._cpu_hints: Dict[str, Any] = {}
        self._gpu_hints: Dict[str, Dict[str, Any]] = {}
        self._storage_temps: Dict[str, float] = {}

    def _stop_bridge(self) -> None:
        if self._proc is not None:
            try:
                if self._proc.stdin and self._proc.poll() is None:
                    self._proc.stdin.write("quit\n")
                    self._proc.stdin.flush()
                    self._proc.wait(timeout=1.5)
            except Exception:
                pass
            try:
                if self._proc.poll() is None:
                    self._proc.terminate()
                    self._proc.wait(timeout=1.5)
            except Exception:
                try:
                    self._proc.kill()
                except Exception:
                    pass
            self._proc = None

    def shutdown(self) -> None:
        with self._proc_lock:
            self._stop_bridge()

    def _ensure_bridge(self, skip_gpu: bool) -> Optional[subprocess.Popen[str]]:
        if not self._bridge_exe.exists():
            self._lhm_available = False
            self._lhm_error = f"ZorSensorBridge.exe not found at {self._bridge_exe}"
            return None

        if self._proc is not None and self._proc.poll() is None and self._proc_skip_gpu == skip_gpu:
            return self._proc

        self._stop_bridge()
        cmd = [str(self._bridge_exe), "--daemon"]
        if skip_gpu:
            cmd.append("--skip-gpu")

        creationflags = 0x08000000  # CREATE_NO_WINDOW
        try:
            proc = subprocess.Popen(
                cmd,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                cwd=str(self._bridge_exe.parent),
                creationflags=creationflags,
            )
            ready_line = proc.stdout.readline() if proc.stdout else ""
            if not ready_line:
                self._lhm_error = "ZorSensorBridge exited before ready handshake."
                self._lhm_available = False
                proc.kill()
                return None
            info = json.loads(ready_line)
            self._lhm_elevated = bool(info.get("elevated", self._lhm_elevated))
            self._proc = proc
            self._proc_skip_gpu = skip_gpu
            self._lhm_available = True
            self._lhm_error = None
            return proc
        except Exception as exc:
            self._lhm_available = False
            self._lhm_error = f"Bridge startup error: {exc}"
            return None

    def _poll_lhm_bridge(self) -> Dict[str, Any]:
        skip_gpu = bool(self._skip_gpu_provider()) if self._skip_gpu_provider else False
        with self._proc_lock:
            proc = self._ensure_bridge(skip_gpu)
            if proc is None or proc.stdin is None or proc.stdout is None:
                return {"ok": False, "sensors": [], "error": self._lhm_error}
            try:
                proc.stdin.write("poll\n")
                proc.stdin.flush()
                line = proc.stdout.readline()
                if not line:
                    raise EOFError("Bridge stdout closed")
                payload = json.loads(line)
                if payload.get("ok"):
                    self._lhm_available = True
                    self._lhm_elevated = bool(payload.get("elevated", self._lhm_elevated))
                    self._lhm_error = None
                else:
                    self._lhm_error = payload.get("error") or "Unknown bridge error"
                return payload
            except Exception as exc:
                self._lhm_error = f"Bridge poll failed: {exc}"
                self._stop_bridge()
                return {"ok": False, "sensors": [], "error": self._lhm_error}

    @staticmethod
    def _read_acpi_thermal_zone() -> Tuple[Optional[float], Optional[bool], List[str]]:
        try:
            rows = query_wmi(
                "root\\cimv2",
                "SELECT Name, HighPrecisionTemperature, Temperature, ThrottleReasons FROM Win32_PerfFormattedData_Counters_ThermalZoneInformation",
                ["Name", "HighPrecisionTemperature", "Temperature", "ThrottleReasons"],
            )
            if not rows:
                return None, None, []
            temps: List[float] = []
            throttled = False
            reasons: List[str] = []
            for r in rows:
                hp = r.get("HighPrecisionTemperature")
                t = r.get("Temperature")
                if hp is not None and int(hp) > 1000:
                    c = round(int(hp) / 10.0 - 273.15, 2)
                    if -40.0 < c < 150.0:
                        temps.append(c)
                elif t is not None and int(t) > 100:
                    c = round(float(t) - 273.15, 2)
                    if -40.0 < c < 150.0:
                        temps.append(c)
                tr = r.get("ThrottleReasons")
                if tr is not None and int(tr) != 0:
                    throttled = True
                    reasons.append(f"acpi_throttle_0x{int(tr):x}")
            return (max(temps) if temps else None), throttled, reasons
        except Exception:
            return None, None, []

    def _update_bounds(self, sensor_id: str, val: Optional[float]) -> Tuple[Optional[float], Optional[float]]:
        if val is None:
            return self._observed_bounds.get(sensor_id, (None, None))
        prev = self._observed_bounds.get(sensor_id)
        if prev is None:
            bounds = (val, val)
        else:
            bounds = (min(prev[0], val), max(prev[1], val))
        self._observed_bounds[sensor_id] = bounds
        return bounds

    def get_cpu_hints(self) -> Dict[str, Any]:
        with self._hints_lock:
            return dict(self._cpu_hints)

    def get_gpu_hints(self) -> Dict[str, Dict[str, Any]]:
        with self._hints_lock:
            return {k: dict(v) for k, v in self._gpu_hints.items()}

    def get_storage_hints(self) -> Dict[str, Any]:
        with self._hints_lock:
            return {"storage_temps": dict(self._storage_temps)}

    def collect_sync(self) -> ThermalsTelemetry:
        lhm_payload = self._poll_lhm_bridge()
        raw_sensors: List[Dict[str, Any]] = lhm_payload.get("sensors", [])
        acpi_temp, acpi_throttled, acpi_reasons = self._read_acpi_thermal_zone()

        # Detect Ring0-blocked CPU sensors (non-elevated OR Windows 11 Memory Integrity / HVCI blocking kernel driver)
        cpu_sensors_present = any(s.get("hardware_type") == "Cpu" for s in raw_sensors)
        cpu_pkg_power_raw = next(
            (s.get("value") for s in raw_sensors if s.get("hardware_type") == "Cpu" and s.get("sensor_type") == "Power" and "package" in str(s.get("name", "")).lower()),
            None,
        )
        cpu_tctl_raw = next(
            (s.get("value") for s in raw_sensors if s.get("hardware_type") == "Cpu" and s.get("sensor_type") == "Temperature"),
            None,
        )
        cpu_ring0_blocked = cpu_sensors_present and (cpu_pkg_power_raw in (None, 0, 0.0)) and (cpu_tctl_raw in (None, 0, 0.0))

        sensors: List[SensorItem] = []
        cpu_pkg_c: Optional[float] = None
        cpu_pkg_w: Optional[float] = None
        gpu_c: Optional[float] = None
        mb_c: Optional[float] = None
        gpu_hints: Dict[str, Dict[str, Any]] = {}
        storage_temps: Dict[str, float] = {}
        fan_max_rpm: Optional[float] = None

        for rs in raw_sensors:
            s_type = str(rs.get("sensor_type", ""))
            if s_type not in _UNIT_MAP:
                continue
            category, unit = _UNIT_MAP[s_type]
            hw_type_raw = str(rs.get("hardware_type", "Other"))
            hw_type = _HW_TYPE_MAP.get(hw_type_raw, "other")
            hw_name = str(rs.get("hardware", "Unknown"))
            s_name = str(rs.get("name", "Sensor"))
            s_id = f"lhm:{rs.get('id') or f'{hw_name}:{s_name}:{category}'}"
            raw_val = rs.get("value")
            val: Optional[float] = round(float(raw_val), 3) if raw_val is not None else None

            req_admin = False
            status = "ok"

            # Never emit bogus 0 / fallback VID 1.55V for Ring0-gated CPU sensors when blocked
            if hw_type == "cpu" and cpu_ring0_blocked and category in ("temperature", "power", "clock", "voltage"):
                val = None
                req_admin = not self._lhm_elevated
                status = "unavailable"
            elif val is None:
                status = "unavailable"
            elif category == "temperature" and val == 0.0 and hw_type in ("motherboard", "storage", "cpu"):
                # Unsupported EC or SMART temp reporting exact 0°C -> unavailable
                val = None
                status = "unavailable"

            min_obs, max_obs = self._update_bounds(s_id, val)
            sensors.append(
                SensorItem(
                    id=s_id,
                    name=s_name,
                    hardware=hw_name,
                    hardware_type=hw_type,  # type: ignore[arg-type]
                    category=category,  # type: ignore[arg-type]
                    value=val,
                    unit=unit,
                    min_observed=min_obs,
                    max_observed=max_obs,
                    source="lhm",
                    status=status,  # type: ignore[arg-type]
                    requires_admin=req_admin,
                )
            )

            if val is not None:
                if hw_type == "cpu" and category == "temperature":
                    if "package" in s_name.lower() or "tctl" in s_name.lower() or cpu_pkg_c is None:
                        cpu_pkg_c = val
                elif hw_type == "cpu" and category == "power" and "package" in s_name.lower():
                    cpu_pkg_w = val
                elif hw_type == "gpu":
                    gh = gpu_hints.setdefault(hw_name.lower(), {"name": hw_name, "hardware_type": hw_type_raw})
                    s_low = s_name.lower()
                    if category == "temperature":
                        if "core" in s_low or "vr" not in s_low and "memory" not in s_low and "hot" not in s_low:
                            if "core" in s_low or "temperature_c" not in gh:
                                gh["temperature_c"] = val
                            gpu_c = val if gpu_c is None else max(gpu_c, val)
                        elif "hot" in s_low:
                            gh["hot_spot_c"] = val
                    elif category == "clock":
                        if "core" in s_low or "graphics" in s_low:
                            gh["clock_graphics_mhz"] = val
                        elif "mem" in s_low:
                            gh["clock_memory_mhz"] = val
                    elif category == "power" and ("package" in s_low or "core" in s_low or "total" in s_low or "power_draw_w" not in gh):
                        gh["power_draw_w"] = val
                    elif category == "fan":
                        gh["fan_speed_rpm"] = val
                elif hw_type == "motherboard" and category == "temperature":
                    mb_c = val if mb_c is None else max(mb_c, val)
                elif hw_type == "storage" and category == "temperature":
                    storage_temps[hw_name] = max(storage_temps.get(hw_name, val), val)
                elif category == "fan":
                    fan_max_rpm = val if fan_max_rpm is None else max(fan_max_rpm, val)

        # Append Win32 ACPI thermal zone sensor (works without admin!)
        if acpi_temp is not None:
            tz_id = "wmi:acpi_thermal_zone"
            min_obs, max_obs = self._update_bounds(tz_id, acpi_temp)
            sensors.append(
                SensorItem(
                    id=tz_id,
                    name="ACPI Thermal Zone",
                    hardware="System ACPI",
                    hardware_type="acpi",
                    category="temperature",
                    value=acpi_temp,
                    unit="°C",
                    min_observed=min_obs,
                    max_observed=max_obs,
                    source="wmi",
                    status="ok",
                    requires_admin=False,
                )
            )

        # Append native non-admin NVMe / storage temperature via IOCTL_STORAGE_QUERY_PROPERTY (Prop 51)
        if not storage_temps:
            for disk_idx in range(8):
                info = get_physical_disk_temperature_ioctl(disk_idx)
                if not info:
                    continue
                t_val = info["temperature_c"]
                sid = f"win32:physical_drive_{disk_idx}_temp"
                hw_label = f"PhysicalDrive{disk_idx}"
                storage_temps[hw_label] = t_val
                min_obs, max_obs = self._update_bounds(sid, t_val)
                sensors.append(
                    SensorItem(
                        id=sid,
                        name=f"Storage Drive #{disk_idx}",
                        hardware=hw_label,
                        hardware_type="storage",
                        category="temperature",
                        value=t_val,
                        unit="°C",
                        min_observed=min_obs,
                        max_observed=max_obs,
                        source="win32_storage_ioctl",
                        status="ok",
                        requires_admin=False,
                        critical_c=info.get("critical_c"),
                    )
                )

        with self._hints_lock:
            self._cpu_hints = {
                "cpu_package_c": cpu_pkg_c,
                "acpi_thermal_zone_c": acpi_temp,
                "cpu_temp_source": "lhm" if cpu_pkg_c is not None else ("win32_thermal_zone" if acpi_temp is not None else None),
                "cpu_package_w": cpu_pkg_w,
                "cpu_power_source": "lhm" if cpu_pkg_w is not None else None,
                "thermal_throttling": acpi_throttled,
                "throttle_reasons": acpi_reasons if acpi_throttled is not None else None,
            }
            self._gpu_hints = gpu_hints
            self._storage_temps = storage_temps

        storage_max_c = max(storage_temps.values()) if storage_temps else None
        lhm_note = self._lhm_error
        if not lhm_note and cpu_ring0_blocked:
            if self._lhm_elevated:
                lhm_note = "CPU Ring0 sensors unavailable (blocked by Windows Memory Integrity/HVCI or BIOS); GPU, NVMe, and ACPI sensors remain active."
            else:
                lhm_note = "CPU Ring0/SMU temperature, power, and voltage sensors require elevated privileges; GPU and ACPI sensors remain active."

        any_ok = any(s.status == "ok" for s in sensors)
        any_unavail = any(s.status != "ok" for s in sensors)
        overall_status = "ok" if (any_ok and not any_unavail) else ("partial" if any_ok else "unavailable")

        sources = []
        if self._lhm_available:
            sources.append("lhm")
        if acpi_temp is not None:
            sources.append("win32_thermal_zone")
        source_str = "+".join(sources) if sources else "unavailable"

        return ThermalsTelemetry(
            status=overall_status,  # type: ignore[arg-type]
            source=source_str,
            lhm_available=self._lhm_available,
            lhm_elevated=self._lhm_elevated,
            lhm_error=lhm_note,
            summary=ThermalsSummary(
                cpu_package_c=cpu_pkg_c,
                gpu_c=gpu_c,
                storage_max_c=storage_max_c,
                motherboard_c=mb_c,
                acpi_thermal_zone_c=acpi_temp,
                fan_max_rpm=fan_max_rpm,
            ),
            sensors=sensors,
        )
