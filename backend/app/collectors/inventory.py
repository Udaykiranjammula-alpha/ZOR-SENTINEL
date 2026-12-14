"""System information, read-only Windows services, startup items, and hardware capabilities."""

from __future__ import annotations

import os
import platform
import shutil
import socket
import time
import winreg
from pathlib import Path
from typing import Any, Dict, List, Optional

import psutil

from app.core.time_utils import epoch_to_utc_str, format_utc
from app.core.win32_native import is_process_elevated
from app.core.win32_wmi import query_wmi
from app.models.api import (
    CapabilitiesResponse,
    CapabilityFeature,
    StartupItem,
    SystemCpuSummary,
    SystemGpuSummary,
    SystemHardwareInfo,
    SystemInfoResponse,
    SystemMemorySummary,
    SystemOsInfo,
    WindowsServiceItem,
)
from app.models.telemetry import TelemetrySnapshot


class InventoryProvider:
    """Provides cached system info, read-only services, startup entries, and capabilities."""

    def __init__(self) -> None:
        self._static_system_cache: Optional[Dict[str, Any]] = None
        self._tailscale_checked = False
        self._tailscale_installed = False
        self._services_cache: Optional[List[WindowsServiceItem]] = None
        self._services_cache_mono: float = 0.0
        self._service_cfg_cache: Dict[str, tuple[str, Optional[str], Optional[str]]] = {}

    def _load_static_system_info(self) -> Dict[str, Any]:
        if self._static_system_cache is not None:
            return self._static_system_cache

        os_name = f"{platform.system()} {platform.release()}".strip()
        os_version = platform.version()
        os_build: Optional[str] = None
        os_arch = platform.machine() or None
        manufacturer: Optional[str] = None
        model: Optional[str] = None
        bios_version: Optional[str] = None
        bios_mfg: Optional[str] = None

        try:
            os_rows = query_wmi(
                "root\\cimv2",
                "SELECT Caption, Version, BuildNumber, OSArchitecture FROM Win32_OperatingSystem",
                ["Caption", "Version", "BuildNumber", "OSArchitecture"],
            )
            if os_rows:
                r = os_rows[0]
                if r.get("Caption"):
                    os_name = str(r["Caption"]).strip()
                if r.get("Version"):
                    os_version = str(r["Version"]).strip()
                if r.get("BuildNumber"):
                    os_build = str(r["BuildNumber"]).strip()
                if r.get("OSArchitecture"):
                    os_arch = str(r["OSArchitecture"]).strip()
        except Exception:
            pass

        try:
            cs_rows = query_wmi(
                "root\\cimv2",
                "SELECT Manufacturer, Model FROM Win32_ComputerSystem",
                ["Manufacturer", "Model"],
            )
            if cs_rows:
                manufacturer = str(cs_rows[0].get("Manufacturer") or "").strip() or None
                model = str(cs_rows[0].get("Model") or "").strip() or None
        except Exception:
            pass

        try:
            bios_rows = query_wmi(
                "root\\cimv2",
                "SELECT SMBIOSBIOSVersion, Manufacturer FROM Win32_BIOS",
                ["SMBIOSBIOSVersion", "Manufacturer"],
            )
            if bios_rows:
                bios_version = str(bios_rows[0].get("SMBIOSBIOSVersion") or "").strip() or None
                bios_mfg = str(bios_rows[0].get("Manufacturer") or "").strip() or None
        except Exception:
            pass

        self._static_system_cache = {
            "os_name": os_name,
            "os_version": os_version,
            "os_build": os_build,
            "os_arch": os_arch,
            "manufacturer": manufacturer,
            "model": model,
            "bios_version": bios_version,
            "bios_mfg": bios_mfg,
        }
        return self._static_system_cache

    def get_system_info(self, snapshot: Optional[TelemetrySnapshot]) -> SystemInfoResponse:
        static = self._load_static_system_info()
        boot_epoch = psutil.boot_time()
        uptime_sec = max(0, int(time.time() - boot_epoch))

        power_source = "unknown"
        if snapshot and snapshot.battery:
            if not snapshot.battery.present:
                power_source = "ac"
            elif snapshot.battery.ac_connected is True:
                power_source = "ac"
            elif snapshot.battery.ac_connected is False:
                power_source = "battery"

        cpu_sum = SystemCpuSummary(
            model=snapshot.cpu.model if snapshot else None,
            architecture=snapshot.cpu.architecture if snapshot else static["os_arch"],
            physical_cores=snapshot.cpu.physical_cores if snapshot else psutil.cpu_count(logical=False),
            logical_cores=snapshot.cpu.logical_cores if snapshot else psutil.cpu_count(logical=True),
            max_clock_mhz=snapshot.cpu.frequency_max_mhz if snapshot else None,
        )

        gpus_sum = [
            SystemGpuSummary(
                id=g.id,
                name=g.name,
                vendor=g.vendor,
                gpu_type=g.gpu_type,
                vram_total_bytes=g.vram_total_bytes,
                driver_version=g.driver_version,
            )
            for g in (snapshot.gpus if snapshot else [])
        ]

        mem_sum = SystemMemorySummary(
            total_physical_bytes=snapshot.memory.physical_total_bytes if snapshot else psutil.virtual_memory().total,
            rated_speed_mts=snapshot.memory.rated_speed_mts if snapshot else None,
            configured_speed_mts=snapshot.memory.configured_speed_mts if snapshot else None,
            slot_count_populated=len(snapshot.memory.modules) if snapshot else 0,
        )

        return SystemInfoResponse(
            timestamp_utc=format_utc(),
            status="ok",
            hostname=socket.gethostname(),
            os=SystemOsInfo(
                name=static["os_name"],
                version=static["os_version"],
                build=static["os_build"],
                architecture=static["os_arch"],
            ),
            hardware=SystemHardwareInfo(
                manufacturer=static["manufacturer"],
                model=static["model"],
                bios_version=static["bios_version"],
                bios_manufacturer=static["bios_mfg"],
            ),
            cpu=cpu_sum,
            gpus=gpus_sum,
            memory=mem_sum,
            boot_time_utc=epoch_to_utc_str(boot_epoch),
            uptime_seconds=uptime_sec,
            power_source=power_source,  # type: ignore[arg-type]
        )

    def get_capabilities(self, snapshot: Optional[TelemetrySnapshot]) -> CapabilitiesResponse:
        elevated = is_process_elevated()
        if not self._tailscale_checked:
            self._tailscale_installed = shutil.which("tailscale") is not None or Path(
                r"C:\Program Files\Tailscale\tailscale.exe"
            ).exists()
            self._tailscale_checked = True

        has_nvml = bool(snapshot and any(g.vendor == "nvidia" and "nvml" in g.source for g in snapshot.gpus))
        has_lhm = bool(snapshot and snapshot.thermals.lhm_available)
        lhm_err = snapshot.thermals.lhm_error if snapshot else None
        has_smart = bool(snapshot and any(d.smart_available for d in snapshot.storage.physical_disks))
        has_battery = bool(snapshot and snapshot.battery.present)
        has_acpi_tz = bool(snapshot and snapshot.thermals.summary.acpi_thermal_zone_c is not None)

        features = {
            "cpu_monitoring": CapabilityFeature(
                supported=True,
                status="available" if (snapshot and snapshot.cpu.temperature_package_c is not None) else "partial",
                source=snapshot.cpu.source if snapshot else "psutil+windows_pdh",
                requires_admin=False,
                reason=None if elevated else "CPU package power and Ring0 core temperatures require elevated privileges.",
            ),
            "gpu_nvml": CapabilityFeature(
                supported=has_nvml,
                status="available" if has_nvml else "unavailable",
                source="nvml" if has_nvml else None,
                requires_admin=False,
                reason=None if has_nvml else "No active NVIDIA GPU / NVML runtime detected.",
            ),
            "gpu_pdh": CapabilityFeature(
                supported=True,
                status="available",
                source="windows_pdh",
                requires_admin=False,
            ),
            "memory_extended": CapabilityFeature(
                supported=True,
                status="available",
                source="win32_globalmemorystatusex+getperformanceinfo",
                requires_admin=False,
            ),
            "storage_io": CapabilityFeature(
                supported=True,
                status="available",
                source="windows_pdh+psutil",
                requires_admin=False,
            ),
            "storage_smart": CapabilityFeature(
                supported=has_smart,
                status="available" if has_smart else "partial",
                source="wmi_storage" if has_smart else "msft_physicaldisk",
                requires_admin=not has_smart,
                reason=None if has_smart else "Detailed NVMe SMART reliability counters require administrator privileges.",
            ),
            "network_io": CapabilityFeature(
                supported=True,
                status="available",
                source="psutil+wmi_netadapter",
                requires_admin=False,
            ),
            "network_connections": CapabilityFeature(
                supported=True,
                status="available",
                source="psutil",
                requires_admin=False,
            ),
            "thermal_lhm": CapabilityFeature(
                supported=has_lhm,
                status="available" if (has_lhm and elevated) else ("partial" if has_lhm else "unavailable"),
                source="lhm_bridge" if has_lhm else None,
                requires_admin=not elevated,
                reason=lhm_err,
            ),
            "thermal_wmi": CapabilityFeature(
                supported=has_acpi_tz,
                status="available" if has_acpi_tz else "unavailable",
                source="win32_thermal_zone" if has_acpi_tz else None,
                requires_admin=False,
                reason=None if has_acpi_tz else "ACPI thermal zone counter not exposed by firmware.",
            ),
            "battery_metrics": CapabilityFeature(
                supported=has_battery,
                status="available" if has_battery else "unavailable",
                source="win32_battery_ioctl" if has_battery else None,
                requires_admin=False,
                reason=None if has_battery else "No system battery detected.",
            ),
            "process_management": CapabilityFeature(
                supported=True,
                status="available",
                source="psutil+windows_pdh",
                requires_admin=False,
            ),
            "process_termination": CapabilityFeature(
                supported=True,
                status="available",
                source="win32_process",
                requires_admin=False,
                reason="System and elevated processes cannot be terminated without elevated privileges.",
            ),
            "services_readonly": CapabilityFeature(
                supported=True,
                status="available",
                source="win32_service",
                requires_admin=False,
            ),
            "startup_readonly": CapabilityFeature(
                supported=True,
                status="available",
                source="winreg+startup_folders",
                requires_admin=False,
            ),
            "history_sqlite": CapabilityFeature(
                supported=True,
                status="available",
                source="sqlite_wal",
                requires_admin=False,
            ),
            "diagnostics_alerts": CapabilityFeature(
                supported=True,
                status="available",
                source="rule_engine",
                requires_admin=False,
            ),
            "remote_power_actions": CapabilityFeature(
                supported=True,
                status="available",
                source="win32_shutdown",
                requires_admin=False,
            ),
            "tailscale_detected": CapabilityFeature(
                supported=self._tailscale_installed,
                status="available" if self._tailscale_installed else "unavailable",
                source="tailscale_cli" if self._tailscale_installed else None,
                requires_admin=False,
                reason=None if self._tailscale_installed else "Tailscale CLI not detected on host.",
            ),
        }
        return CapabilitiesResponse(
            timestamp_utc=format_utc(),
            platform="windows",
            is_elevated=elevated,
            features=features,
        )

    def list_services_readonly(self, force_refresh: bool = False) -> List[WindowsServiceItem]:
        """Enumerate Windows services safely in read-only mode via win32service (cached 15s)."""
        import win32service

        now = time.monotonic()
        if not force_refresh and self._services_cache is not None and (now - self._services_cache_mono) < 15.0:
            return self._services_cache

        start_type_map = {
            win32service.SERVICE_AUTO_START: "automatic",
            win32service.SERVICE_BOOT_START: "boot",
            win32service.SERVICE_DEMAND_START: "manual",
            win32service.SERVICE_DISABLED: "disabled",
            win32service.SERVICE_SYSTEM_START: "system",
        }
        state_map = {
            win32service.SERVICE_RUNNING: "running",
            win32service.SERVICE_STOPPED: "stopped",
            win32service.SERVICE_PAUSED: "paused",
            win32service.SERVICE_START_PENDING: "start_pending",
            win32service.SERVICE_STOP_PENDING: "stop_pending",
            win32service.SERVICE_CONTINUE_PENDING: "continue_pending",
            win32service.SERVICE_PAUSE_PENDING: "pause_pending",
        }

        items: List[WindowsServiceItem] = []
        scm = win32service.OpenSCManager(None, None, win32service.SC_MANAGER_ENUMERATE_SERVICE)
        try:
            raw_svcs = win32service.EnumServicesStatusEx(
                scm,
                win32service.SERVICE_WIN32,
                win32service.SERVICE_STATE_ALL,
            )
            for s in raw_svcs:
                svc_name = str(s["ServiceName"])
                disp_name = str(s.get("DisplayName") or svc_name)
                cur_state = state_map.get(s.get("CurrentState"), "unknown")
                pid_raw = s.get("ProcessId")
                pid = int(pid_raw) if (pid_raw and int(pid_raw) > 0) else None
                if svc_name in self._service_cfg_cache and not force_refresh:
                    start_type, bin_path, svc_user = self._service_cfg_cache[svc_name]
                else:
                    start_type = "unknown"
                    bin_path = None
                    svc_user = None
                    try:
                        hsvc = win32service.OpenService(scm, svc_name, win32service.SERVICE_QUERY_CONFIG)
                        try:
                            cfg = win32service.QueryServiceConfig(hsvc)
                            start_type = start_type_map.get(cfg[1], "unknown")
                            bin_path = cfg[3] or None
                            svc_user = cfg[7] or None
                            self._service_cfg_cache[svc_name] = (start_type, bin_path, svc_user)
                        finally:
                            win32service.CloseServiceHandle(hsvc)
                    except Exception:
                        pass

                items.append(
                    WindowsServiceItem(
                        name=svc_name,
                        display_name=disp_name,
                        status=cur_state,
                        start_type=start_type,
                        pid=pid,
                        bin_path=bin_path,
                        username=svc_user,
                    )
                )
        finally:
            win32service.CloseServiceHandle(scm)
        self._services_cache = items
        self._services_cache_mono = now
        return items

    @staticmethod
    def _extract_exe_from_cmd(cmd: str) -> Optional[str]:
        s = cmd.strip()
        if not s:
            return None
        if s.startswith('"'):
            end = s.find('"', 1)
            return s[1:end] if end > 1 else None
        return s.split(" ", 1)[0]

    @classmethod
    def _read_startup_approved(cls, hive: int, subkey: str) -> Dict[str, bool]:
        approved: Dict[str, bool] = {}
        try:
            with winreg.OpenKey(hive, subkey, 0, winreg.KEY_READ) as key:
                idx = 0
                while True:
                    try:
                        val_name, raw_bytes, _ = winreg.EnumValue(key, idx)
                        idx += 1
                        if isinstance(raw_bytes, (bytes, bytearray)) and len(raw_bytes) >= 1:
                            # First byte even (0x02, 0x06) => enabled; odd (0x03, 0x07) => disabled
                            approved[val_name] = (raw_bytes[0] % 2 == 0)
                    except OSError:
                        break
        except OSError:
            pass
        return approved

    @classmethod
    def list_startup_readonly(cls) -> List[StartupItem]:
        """Enumerate Windows startup registry Run keys and Startup folders in read-only mode."""
        items: List[StartupItem] = []

        hkcu_approved = cls._read_startup_approved(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run",
        )
        hklm_approved = cls._read_startup_approved(
            winreg.HKEY_LOCAL_MACHINE,
            r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run",
        )
        hklm32_approved = cls._read_startup_approved(
            winreg.HKEY_LOCAL_MACHINE,
            r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32",
        )

        reg_sources = [
            (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run", "HKCU\\...\\Run", "user", hkcu_approved),
            (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\RunOnce", "HKCU\\...\\RunOnce", "user", {}),
            (winreg.HKEY_LOCAL_MACHINE, r"Software\Microsoft\Windows\CurrentVersion\Run", "HKLM\\...\\Run", "machine", hklm_approved),
            (winreg.HKEY_LOCAL_MACHINE, r"Software\Microsoft\Windows\CurrentVersion\RunOnce", "HKLM\\...\\RunOnce", "machine", {}),
            (winreg.HKEY_LOCAL_MACHINE, r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run", "HKLM\\WOW6432Node\\...\\Run", "machine", hklm32_approved),
        ]

        for hive, subkey, label, scope, approved_map in reg_sources:
            try:
                with winreg.OpenKey(hive, subkey, 0, winreg.KEY_READ) as key:
                    idx = 0
                    while True:
                        try:
                            name, cmd, _ = winreg.EnumValue(key, idx)
                            idx += 1
                            cmd_str = str(cmd)
                            items.append(
                                StartupItem(
                                    id=f"reg:{scope}:{label}:{name}",
                                    name=str(name),
                                    command=cmd_str,
                                    executable_path=cls._extract_exe_from_cmd(cmd_str),
                                    location=label,
                                    scope=scope,  # type: ignore[arg-type]
                                    enabled=approved_map.get(str(name), True),
                                )
                            )
                        except OSError:
                            break
            except OSError:
                continue

        folder_sources = [
            (Path(os.environ.get("APPDATA", "")) / r"Microsoft\Windows\Start Menu\Programs\Startup", "Startup Folder (User)", "user"),
            (Path(os.environ.get("PROGRAMDATA", "")) / r"Microsoft\Windows\Start Menu\Programs\Startup", "Startup Folder (Common)", "machine"),
        ]
        for folder, label, scope in folder_sources:
            if not folder.exists():
                continue
            try:
                for entry in folder.iterdir():
                    if entry.name.lower() == "desktop.ini":
                        continue
                    items.append(
                        StartupItem(
                            id=f"dir:{scope}:{entry.name}",
                            name=entry.stem,
                            command=str(entry),
                            executable_path=str(entry),
                            location=label,
                            scope=scope,  # type: ignore[arg-type]
                            enabled=True,
                        )
                    )
            except OSError:
                continue

        return items
