"""Storage monitoring collector (Physical disks, Volumes, PDH I/O, SMART/Health)."""

from __future__ import annotations

import ctypes
import re
import time
from typing import Any, Callable, Dict, List, Optional, Tuple

import psutil

from app.collectors.base import BaseCollector
from app.core.win32_native import get_drive_type, get_physical_disk_temperature_ioctl, get_volume_label_and_fs
from app.core.win32_pdh import get_pdh_manager
from app.core.win32_wmi import query_wmi
from app.models.telemetry import LogicalVolumeItem, PhysicalDiskItem, SmartSummary, StorageTelemetry


_MEDIA_TYPE_INT = {
    0: "Unknown",
    3: "HDD",
    4: "SSD",
    5: "SSD",  # SCM
}

_HEALTH_STATUS_INT = {
    0: "healthy",
    1: "warning",
    2: "unhealthy",
}


def _map_health_status(val: Any) -> str:
    if val is None:
        return "unavailable"
    if isinstance(val, int):
        # MSFT_PhysicalDisk HealthStatus: 0=Healthy, 1=Warning, 2=Unhealthy, 5=Unknown
        return _HEALTH_STATUS_INT.get(val, "unavailable")
    lower = str(val).strip().lower()
    if lower in ("healthy", "ok"):
        return "healthy"
    if lower in ("warning", "degraded"):
        return "warning"
    if lower in ("unhealthy", "critical", "error"):
        return "unhealthy"
    return "unavailable"


def _map_bus_type(val: Any) -> Optional[str]:
    bus_map = {
        1: "SCSI",
        2: "ATAPI",
        3: "ATA",
        4: "1394",
        5: "SSA",
        6: "Fibre Channel",
        7: "USB",
        8: "RAID",
        9: "iSCSI",
        10: "SAS",
        11: "SATA",
        12: "SD",
        13: "MMC",
        14: "MAX",
        15: "File Backed Virtual",
        16: "Storage Spaces",
        17: "NVMe",
    }
    if val is None:
        return None
    if isinstance(val, int):
        return bus_map.get(val, f"Bus-{val}")
    return str(val)


def _map_media_type(val: Any, bus_type: Optional[str]) -> str:
    if isinstance(val, int):
        mapped = _MEDIA_TYPE_INT.get(val, "Unknown")
    elif isinstance(val, str):
        v = val.strip().upper()
        mapped = v if v in ("SSD", "HDD", "NVME") else "Unknown"
    else:
        mapped = "Unknown"
    if bus_type and bus_type.upper() == "USB" and mapped == "Unknown":
        return "Removable"
    if mapped == "NVME":
        return "SSD"
    return mapped  # type: ignore[return-value]


class StorageCollector(BaseCollector[StorageTelemetry]):
    """Collects Windows physical disk throughput/health and accessible logical volumes."""

    name = "storage"
    default_source = "psutil+windows_pdh+wmi_storage"

    def __init__(
        self,
        sample_interval_ms: int = 1000,
        thermal_hint_provider: Optional[Callable[[], Dict[str, Any]]] = None,
    ) -> None:
        super().__init__(sample_interval_ms=sample_interval_ms, timeout_seconds=5.0)
        self._thermal_hint_provider = thermal_hint_provider
        self._last_inv_refresh: float = 0.0
        self._cached_disks: List[Dict[str, Any]] = []
        self._disk_drive_letters: Dict[str, List[str]] = {}
        self._smart_by_disk: Dict[str, SmartSummary] = {}
        self._smart_temps: Dict[str, float] = {}
        self._prev_psutil_io: Optional[Tuple[float, Any]] = None

    def _refresh_disk_inventory(self) -> None:
        now = time.monotonic()
        if (now - self._last_inv_refresh) < 30.0 and self._cached_disks:
            return
        self._last_inv_refresh = now

        try:
            disks = query_wmi(
                "root\\Microsoft\\Windows\\Storage",
                "SELECT DeviceId, FriendlyName, MediaType, BusType, HealthStatus, Size, ObjectId FROM MSFT_PhysicalDisk",
                ["DeviceId", "FriendlyName", "MediaType", "BusType", "HealthStatus", "Size", "ObjectId"],
            )
            if disks:
                self._cached_disks = disks
        except Exception:
            try:
                disks = query_wmi(
                    "root\\cimv2",
                    "SELECT Index, Model, InterfaceType, MediaType, Size, Status FROM Win32_DiskDrive",
                    ["Index", "Model", "InterfaceType", "MediaType", "Size", "Status"],
                )
                self._cached_disks = [
                    {
                        "DeviceId": str(d.get("Index", i)),
                        "FriendlyName": d.get("Model"),
                        "MediaType": "SSD" if "ssd" in str(d.get("Model", "")).lower() else "Unknown",
                        "BusType": d.get("InterfaceType"),
                        "HealthStatus": "healthy" if str(d.get("Status", "")).upper() == "OK" else "unavailable",
                        "Size": d.get("Size"),
                    }
                    for i, d in enumerate(disks)
                ]
            except Exception:
                pass

        # Map partitions -> logical drive letters per disk
        try:
            parts = query_wmi(
                "root\\Microsoft\\Windows\\Storage",
                "SELECT DiskNumber, DriveLetter FROM MSFT_Partition",
                ["DiskNumber", "DriveLetter"],
            )
            mapping: Dict[str, List[str]] = {}
            for p in parts:
                dn = p.get("DiskNumber")
                dl = p.get("DriveLetter")
                letter: Optional[str] = None
                if isinstance(dl, int):
                    if 65 <= dl <= 90 or 97 <= dl <= 122:
                        letter = chr(dl).upper()
                elif dl and str(dl).strip("\x00 "):
                    ch = str(dl).strip("\x00 ")[0].upper()
                    if ch.isalpha():
                        letter = ch
                if dn is not None and letter:
                    mapping.setdefault(str(dn), []).append(f"{letter}:")
            for k in mapping:
                mapping[k] = sorted(set(mapping[k]))
            self._disk_drive_letters = mapping
        except Exception:
            pass

        # Attempt SMART reliability counters (may require admin on NVMe controllers)
        try:
            rels = query_wmi(
                "root\\Microsoft\\Windows\\Storage",
                "SELECT DeviceId, Temperature, Wear, PowerOnHours, ReadErrorsTotal, WriteErrorsTotal FROM MSFT_StorageReliabilityCounter",
                ["DeviceId", "Temperature", "Wear", "PowerOnHours", "ReadErrorsTotal", "WriteErrorsTotal"],
            )
            for r in rels:
                did = str(r.get("DeviceId", "")).strip()
                if not did:
                    continue
                if r.get("Temperature") is not None:
                    self._smart_temps[did] = float(r["Temperature"])
                self._smart_by_disk[did] = SmartSummary(
                    wear_level_percent=float(r["Wear"]) if r.get("Wear") is not None else None,
                    power_on_hours=int(r["PowerOnHours"]) if r.get("PowerOnHours") is not None else None,
                    read_errors=int(r["ReadErrorsTotal"]) if r.get("ReadErrorsTotal") is not None else None,
                    write_errors=int(r["WriteErrorsTotal"]) if r.get("WriteErrorsTotal") is not None else None,
                    unsafe_shutdowns=None,
                    available_spare_percent=None,
                    source="msft_storage_reliability",
                )
        except Exception:
            pass

    @staticmethod
    def _enumerate_drive_letters() -> List[str]:
        mask = ctypes.windll.kernel32.GetLogicalDrives()
        roots: List[str] = []
        for i in range(26):
            if mask & (1 << i):
                roots.append(f"{chr(65 + i)}:\\")
        return roots

    def _collect_volumes(self) -> List[LogicalVolumeItem]:
        volumes: List[LogicalVolumeItem] = []
        part_map = {p.mountpoint.upper(): p for p in psutil.disk_partitions(all=True)}

        for root in self._enumerate_drive_letters():
            drive_type = get_drive_type(root)
            pinfo = part_map.get(root.upper())
            opts = (pinfo.opts or "").lower() if pinfo else ""
            fstype_part = pinfo.fstype if pinfo else None
            vol_meta = get_volume_label_and_fs(root)
            label = vol_meta["label"]
            fs = vol_meta["filesystem"] or fstype_part

            # Detect virtual filesystems like Google Drive / WinFsp / Dokan
            if (fs and any(k in fs.lower() for k in ("fat32_gdrive", "winfsp", "dokan", "fuse"))) or (
                label and "google drive" in label.lower()
            ):
                drive_type = "virtual"
            elif "cdrom" in opts:
                drive_type = "cdrom"

            drive_letter = root[:2]
            try:
                usage = psutil.disk_usage(root)
                total = int(usage.total)
                used = int(usage.used)
                avail = int(usage.free)
                pct = round(used / total * 100.0, 2) if total > 0 else None
                volumes.append(
                    LogicalVolumeItem(
                        id=drive_letter,
                        drive_letter=drive_letter,
                        mount_point=root,
                        label=label,
                        filesystem=fs,
                        drive_type=drive_type,  # type: ignore[arg-type]
                        total_bytes=total,
                        used_bytes=used,
                        available_bytes=avail,
                        utilization_percent=pct,
                        is_accessible=True,
                        error=None,
                    )
                )
            except (PermissionError, OSError) as exc:
                volumes.append(
                    LogicalVolumeItem(
                        id=drive_letter,
                        drive_letter=drive_letter,
                        mount_point=root,
                        label=label,
                        filesystem=fs,
                        drive_type=drive_type,  # type: ignore[arg-type]
                        total_bytes=None,
                        used_bytes=None,
                        available_bytes=None,
                        utilization_percent=None,
                        is_accessible=False,
                        error=str(exc),
                    )
                )
        return volumes

    def collect_sync(self) -> StorageTelemetry:
        self._refresh_disk_inventory()
        volumes = self._collect_volumes()

        pdh = get_pdh_manager().fast_group.sample()
        pdh_read = pdh.get("disk_read_bps", {})
        pdh_write = pdh.get("disk_write_bps", {})
        pdh_riops = pdh.get("disk_read_iops", {})
        pdh_wiops = pdh.get("disk_write_iops", {})
        pdh_active = pdh.get("disk_active_pct", {})
        pdh_q = pdh.get("disk_queue_len", {})
        pdh_vol_read = pdh.get("vol_read_bps", {})
        pdh_vol_write = pdh.get("vol_write_bps", {})

        # Fallback throughput via psutil.disk_io_counters delta if PDH empty on prime tick
        now_mono = time.monotonic()
        total_psutil_read: Optional[float] = None
        total_psutil_write: Optional[float] = None
        try:
            io_tot = psutil.disk_io_counters(perdisk=False)
            if io_tot is not None:
                if self._prev_psutil_io is not None:
                    prev_t, prev_io = self._prev_psutil_io
                    dt = now_mono - prev_t
                    if dt > 0.05 and io_tot.read_bytes >= prev_io.read_bytes and io_tot.write_bytes >= prev_io.write_bytes:
                        total_psutil_read = round((io_tot.read_bytes - prev_io.read_bytes) / dt, 1)
                        total_psutil_write = round((io_tot.write_bytes - prev_io.write_bytes) / dt, 1)
                self._prev_psutil_io = (now_mono, io_tot)
        except Exception:
            pass

        def _match_pdh_instance(disk_id: str, mapping: Dict[str, float]) -> Optional[float]:
            for inst, val in mapping.items():
                if inst == "_Total":
                    continue
                # Instance format on Windows: "0 C: F:" -> starts with "<disk_id> " or equals "<disk_id>"
                if inst == disk_id or inst.startswith(f"{disk_id} "):
                    return round(max(0.0, float(val)), 2)
            return None

        thermal_hints = self._thermal_hint_provider() if self._thermal_hint_provider else {}
        storage_temps_by_hw: Dict[str, float] = thermal_hints.get("storage_temps", {}) if isinstance(thermal_hints, dict) else {}

        disks_out: List[PhysicalDiskItem] = []
        for d in self._cached_disks:
            did = str(d.get("DeviceId", "0")).strip()
            model = str(d.get("FriendlyName") or f"Disk {did}").strip()
            bus_type = _map_bus_type(d.get("BusType"))
            media_type = _map_media_type(d.get("MediaType"), bus_type)
            size_bytes = int(d["Size"]) if d.get("Size") else None
            health = _map_health_status(d.get("HealthStatus"))

            r_bps = _match_pdh_instance(did, pdh_read)
            w_bps = _match_pdh_instance(did, pdh_write)
            r_iops = _match_pdh_instance(did, pdh_riops)
            w_iops = _match_pdh_instance(did, pdh_wiops)
            act_pct = _match_pdh_instance(did, pdh_active)
            if act_pct is not None:
                act_pct = min(100.0, act_pct)
            q_len = _match_pdh_instance(did, pdh_q)

            temp_c = self._smart_temps.get(did)
            if temp_c is None:
                temp_c = storage_temps_by_hw.get(f"PhysicalDrive{did}")
            if temp_c is None:
                for hw_name, tval in storage_temps_by_hw.items():
                    if model.lower() in hw_name.lower() or hw_name.lower() in model.lower():
                        temp_c = tval
                        break
            if temp_c is None and did.isdigit():
                ioctl_temp = get_physical_disk_temperature_ioctl(int(did))
                if ioctl_temp is not None:
                    temp_c = ioctl_temp.get("temperature_c")

            smart = self._smart_by_disk.get(did)
            letters = self._disk_drive_letters.get(did, [])
            disks_out.append(
                PhysicalDiskItem(
                    disk_id=did,
                    model=model,
                    media_type=media_type,  # type: ignore[arg-type]
                    bus_type=bus_type,
                    size_bytes=size_bytes,
                    read_bytes_per_sec=r_bps,
                    write_bytes_per_sec=w_bps,
                    read_iops=r_iops,
                    write_iops=w_iops,
                    active_time_percent=act_pct,
                    queue_length=q_len,
                    temperature_c=temp_c,
                    health_status=health,  # type: ignore[arg-type]
                    smart_available=smart is not None,
                    smart_summary=smart,
                    drive_letters=letters,
                )
            )

        # Enrich local non-virtual logical volumes with LogicalDisk I/O and parent disk health/temp
        letter_to_disk: Dict[str, PhysicalDiskItem] = {}
        for disk in disks_out:
            for dl in disk.drive_letters:
                letter_to_disk[dl.upper()] = disk

        for vol in volumes:
            if vol.drive_type in ("virtual", "network", "cdrom"):
                continue
            dl = (vol.drive_letter or "").upper()
            if dl:
                vr = pdh_vol_read.get(dl)
                vw = pdh_vol_write.get(dl)
                if vr is not None:
                    vol.read_bytes_per_sec = round(max(0.0, float(vr)), 2)
                if vw is not None:
                    vol.write_bytes_per_sec = round(max(0.0, float(vw)), 2)
                parent = letter_to_disk.get(dl)
                if parent is not None:
                    vol.temperature_c = parent.temperature_c
                    vol.health_status = parent.health_status

        total_read: Optional[float] = None
        total_write: Optional[float] = None
        if "_Total" in pdh_read:
            total_read = round(max(0.0, pdh_read["_Total"]), 2)
        elif total_psutil_read is not None:
            total_read = total_psutil_read
        if "_Total" in pdh_write:
            total_write = round(max(0.0, pdh_write["_Total"]), 2)
        elif total_psutil_write is not None:
            total_write = total_psutil_write

        has_smart = any(d.smart_available for d in disks_out)
        return StorageTelemetry(
            status="ok" if has_smart else "partial",
            source="psutil+windows_pdh+wmi_storage",
            total_read_bytes_per_sec=total_read,
            total_write_bytes_per_sec=total_write,
            physical_disks=disks_out,
            volumes=volumes,
        )
