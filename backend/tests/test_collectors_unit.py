"""Unit tests for collector edge cases: missing hardware, counter resets, permission errors, Ring0 zeros."""

from __future__ import annotations

import asyncio
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import psutil
import pytest

from app.collectors.base import BaseCollector
from app.collectors.battery import BatteryCollector
from app.collectors.gpu import GpuCollector
from app.collectors.network import NetworkCollector
from app.collectors.storage import StorageCollector, _map_health_status
from app.collectors.thermals import ThermalsCollector


class _FailingCollector(BaseCollector[dict]):
    name = "failing_test"

    def __init__(self, mode: str) -> None:
        super().__init__(sample_interval_ms=1000, timeout_seconds=0.1)
        self.mode = mode

    def collect_sync(self) -> dict:
        if self.mode == "raise":
            raise RuntimeError("simulated hardware fault")
        if self.mode == "sleep":
            import time

            time.sleep(0.35)
        return {"status": "ok", "source": "mock"}


@pytest.mark.asyncio
async def test_collector_exception_and_timeout_isolation() -> None:
    col = _FailingCollector("ok")
    res1 = await col.poll()
    assert res1 == {"status": "ok", "source": "mock"}

    col.mode = "raise"
    res2 = await col.poll()
    # Keeps last cached snapshot while marking meta stale and recording error
    assert res2 == {"status": "ok", "source": "mock"}
    meta = col.get_meta()
    assert meta.status == "stale"
    assert "simulated hardware fault" in (meta.error or "")

    col2 = _FailingCollector("sleep")
    res3 = await col2.poll()
    assert res3 is None
    assert col2.get_meta().status == "error"
    assert "timed out" in (col2.get_meta().error or "")


def test_battery_not_present_returns_null_not_zero() -> None:
    col = BatteryCollector()
    with (
        patch("app.collectors.battery.read_battery_ioctl", return_value=[]),
        patch("app.collectors.battery.psutil.sensors_battery", return_value=None),
        patch("app.collectors.battery.query_wmi", return_value=[]),
    ):
        bat = col.collect_sync()
    assert bat.present is False
    assert bat.status == "not_present"
    assert bat.charging_state == "not_present"
    assert bat.charge_percent is None
    assert bat.wear_percent is None
    assert bat.cycle_count is None


def test_network_counter_reset_never_produces_negative_throughput() -> None:
    col = NetworkCollector()
    fake_stats = {"Wi-Fi": SimpleNamespace(isup=True, speed=100)}
    fake_addrs = {"Wi-Fi": []}
    io_t1 = {"Wi-Fi": SimpleNamespace(bytes_sent=50000, bytes_recv=100000, packets_sent=10, packets_recv=20, errin=0, errout=0, dropin=0, dropout=0)}
    # Simulate adapter reset where bytes dropped below previous counter
    io_t2 = {"Wi-Fi": SimpleNamespace(bytes_sent=1200, bytes_recv=3400, packets_sent=2, packets_recv=4, errin=0, errout=0, dropin=0, dropout=0)}

    with (
        patch.object(col, "_refresh_adapter_meta"),
        patch("app.collectors.network.psutil.net_if_stats", return_value=fake_stats),
        patch("app.collectors.network.psutil.net_if_addrs", return_value=fake_addrs),
        patch("app.collectors.network.psutil.net_io_counters", side_effect=[io_t1, io_t2]),
        patch("app.collectors.network.time.monotonic", side_effect=[100.0, 101.0]),
    ):
        col.collect_sync()
        snap2 = col.collect_sync()

    wifi = next(i for i in snap2.interfaces if i.name == "Wi-Fi")
    assert wifi.upload_bytes_per_sec == 0.0
    assert wifi.download_bytes_per_sec == 0.0


def test_storage_handles_permission_errors_and_never_fakes_health() -> None:
    assert _map_health_status(None) == "unavailable"
    assert _map_health_status(5) == "unavailable"
    assert _map_health_status("Unknown") == "unavailable"
    assert _map_health_status(0) == "healthy"

    col = StorageCollector()
    with (
        patch.object(col, "_enumerate_drive_letters", return_value=["Z:\\"]),
        patch("app.collectors.storage.psutil.disk_partitions", return_value=[]),
        patch("app.collectors.storage.get_drive_type", return_value="removable"),
        patch("app.collectors.storage.get_volume_label_and_fs", return_value={"label": "Locked", "filesystem": None}),
        patch("app.collectors.storage.psutil.disk_usage", side_effect=PermissionError("Access denied")),
    ):
        vols = col._collect_volumes()
    assert len(vols) == 1
    assert vols[0].id == "Z:"
    assert vols[0].is_accessible is False
    assert vols[0].total_bytes is None
    assert "Access denied" in (vols[0].error or "")


def test_thermals_marks_ring0_blocked_cpu_zeros_unavailable(tmp_path: Path) -> None:
    col = ThermalsCollector(bridge_exe_path=tmp_path / "missing.exe")
    col._lhm_available = True
    col._lhm_elevated = False
    fake_lhm = {
        "ok": True,
        "elevated": False,
        "sensors": [
            {"id": "/amdcpu/0/temperature/2", "name": "Core (Tctl/Tdie)", "hardware": "Ryzen", "hardware_type": "Cpu", "sensor_type": "Temperature", "value": 0.0},
            {"id": "/amdcpu/0/power/0", "name": "Package", "hardware": "Ryzen", "hardware_type": "Cpu", "sensor_type": "Power", "value": 0.0},
            {"id": "/amdcpu/0/voltage/2", "name": "Core #1 VID", "hardware": "Ryzen", "hardware_type": "Cpu", "sensor_type": "Voltage", "value": 1.55},
            {"id": "/gpu-nvidia/0/temperature/0", "name": "GPU Core", "hardware": "RTX 3050", "hardware_type": "GpuNvidia", "sensor_type": "Temperature", "value": 52.0},
        ],
    }
    with (
        patch.object(col, "_poll_lhm_bridge", return_value=fake_lhm),
        patch.object(col, "_read_acpi_thermal_zone", return_value=(61.5, False, [])),
    ):
        res = col.collect_sync()

    by_name = {s.name: s for s in res.sensors}
    assert by_name["Core (Tctl/Tdie)"].value is None
    assert by_name["Core (Tctl/Tdie)"].status == "unavailable"
    assert by_name["Core (Tctl/Tdie)"].requires_admin is True
    assert by_name["Package"].value is None
    assert by_name["Core #1 VID"].value is None
    assert by_name["GPU Core"].value == 52.0
    assert by_name["GPU Core"].status == "ok"
    assert res.summary.cpu_package_c is None
    assert res.summary.gpu_c == 52.0
    assert res.summary.acpi_thermal_zone_c == 61.5


def test_gpu_sleeping_dgpu_never_wakes_nvml_and_igpu_honest_nulls() -> None:
    col = GpuCollector()
    fake_wmi = [
        {"Name": "AMD Radeon(TM) Graphics", "PNPDeviceID": "PCI\\VEN_1002", "AdapterRAM": 536870912, "DriverVersion": "31.0.1"},
        {"Name": "NVIDIA GeForce RTX 3050 Laptop GPU", "PNPDeviceID": "PCI\\VEN_10DE", "AdapterRAM": 4294967296, "DriverVersion": "595.79"},
    ]
    with (
        patch.object(col, "_discover_wmi_gpus", return_value=fake_wmi),
        patch.object(col, "_read_pdh_gpu_stats", return_value=({}, {}, {})),
        patch("app.collectors.gpu._get_pnp_power_state", return_value=4),  # D3cold sleeping
        patch.object(col, "_ensure_nvml", side_effect=AssertionError("NVML must not be called on sleeping dGPU")),
    ):
        gpus = col.collect_sync()

    assert col.has_sleeping_gpu is True
    assert len(gpus) == 2
    nv = next(g for g in gpus if g.vendor == "nvidia")
    amd = next(g for g in gpus if g.vendor == "amd")
    assert nv.status == "sleeping"
    assert nv.power_state == "sleeping"
    assert nv.temperature_c is None
    assert amd.gpu_type == "integrated"
    assert amd.source == "wmi+windows_pdh"
    assert amd.temperature_c is None
    assert amd.power_draw_w is None
