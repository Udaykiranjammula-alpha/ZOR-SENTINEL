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
from app.collectors.cpu import CpuCollector
from app.collectors.gpu import GpuCollector
from app.collectors.network import NetworkCollector
from app.collectors.storage import StorageCollector, _map_health_status
from app.collectors.thermals import ThermalsCollector
from app.core.win32_native import DxgiAdapterInfo, NativeBatterySample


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


def test_gpu_dual_hybrid_igpu_and_dgpu_match_dxgi_luid_and_lhm_hints() -> None:
    hints = {
        "intel(r) iris(r) xe graphics": {
            "name": "Intel(R) Iris(R) Xe Graphics",
            "temperature_c": 48.0,
            "clock_graphics_mhz": 1150.0,
            "power_draw_w": 7.5,
        }
    }
    col = GpuCollector(gpu_hint_provider=lambda: hints)
    fake_wmi = [
        {
            "Name": "Intel(R) Iris(R) Xe Graphics",
            "PNPDeviceID": "PCI\\VEN_8086",
            "AdapterRAM": 1073741824,
            "DriverVersion": "31.0.101.5186",
        },
        {
            "Name": "AMD Radeon RX 7600M XT",
            "PNPDeviceID": "PCI\\VEN_1002",
            "AdapterRAM": 4293918720,  # uint32 capped WMI value (8 GiB actual in DXGI)
            "DriverVersion": "32.0.11020",
        },
    ]
    fake_dxgi = [
        DxgiAdapterInfo(
            description="Intel(R) Iris(R) Xe Graphics",
            vendor_id=0x8086,
            device_id=0xA7A0,
            dedicated_video_memory=134217728,
            dedicated_system_memory=0,
            shared_system_memory=8589934592,
            luid="0x00000000_0x00010001",
            is_software=False,
        ),
        DxgiAdapterInfo(
            description="AMD Radeon RX 7600M XT",
            vendor_id=0x1002,
            device_id=0x7480,
            dedicated_video_memory=8589934592,  # 8 GiB 64-bit VRAM
            dedicated_system_memory=0,
            shared_system_memory=8589934592,
            luid="0x00000000_0x00020002",
            is_software=False,
        ),
    ]
    luid_engines = {
        "0x00000000_0x00010001": {"3d": 14.5, "videodecode": 4.0, "videoencode": 0.0, "total": 14.5},
        "0x00000000_0x00020002": {"3d": 62.0, "videodecode": 0.0, "videoencode": 12.0, "total": 62.0},
    }
    luid_mem = {
        "0x00000000_0x00010001": {"dedicated": 64_000_000.0, "shared": 512_000_000.0},
        "0x00000000_0x00020002": {"dedicated": 3_200_000_000.0, "shared": 128_000_000.0},
    }
    luid_pid_vram = {
        ("0x00000000_0x00010001", 101): 48_000_000,
        ("0x00000000_0x00020002", 202): 2_500_000_000,
    }
    with (
        patch.object(col, "_discover_wmi_gpus", return_value=fake_wmi),
        patch.object(col, "_get_registry_vram_map", return_value={}),
        patch.object(col, "_ensure_nvml", return_value=False),
        patch("app.collectors.gpu.get_dxgi_adapters", return_value=fake_dxgi),
        patch.object(col, "_read_pdh_gpu_stats", return_value=(luid_engines, luid_mem, luid_pid_vram)),
        patch("app.collectors.gpu.psutil.Process", return_value=SimpleNamespace(name=lambda: "game.exe")),
    ):
        gpus = col.collect_sync()

    assert len(gpus) == 2
    intel = next(g for g in gpus if g.vendor == "intel")
    amd = next(g for g in gpus if g.vendor == "amd")
    assert intel.gpu_type == "integrated"
    assert intel.utilization_gpu_percent == 14.5
    assert intel.temperature_c == 48.0
    assert intel.clock_graphics_mhz == 1150.0
    assert intel.power_draw_w == 7.5
    assert intel.processes and intel.processes[0].pid == 101

    assert amd.gpu_type == "dedicated"
    assert amd.vram_total_bytes == 8589934592  # Not 32-bit capped!
    assert amd.utilization_gpu_percent == 62.0
    assert amd.utilization_video_encode_percent == 12.0
    assert amd.processes and amd.processes[0].used_vram_bytes == 2_500_000_000


def test_battery_dual_pack_aggregation_and_wmi_cycle_fallback() -> None:
    col = BatteryCollector()
    samples = [
        NativeBatterySample(
            device_name="BAT0",
            chemistry="LION",
            design_capacity_mwh=24000,
            full_charge_capacity_mwh=20000,
            remaining_capacity_mwh=15000,
            cycle_count=0,
            voltage_mv=11400,
            rate_mw=-8500,
            power_state_flags=0x00000002,  # DISCHARGING
            estimated_time_seconds=3600,
        ),
        NativeBatterySample(
            device_name="BAT1",
            chemistry="LION",
            design_capacity_mwh=24000,
            full_charge_capacity_mwh=22000,
            remaining_capacity_mwh=20000,
            cycle_count=0,
            voltage_mv=11600,
            rate_mw=-4000,
            power_state_flags=0x00000002,
            estimated_time_seconds=5400,
        ),
    ]
    with (
        patch("app.collectors.battery.read_battery_ioctl", return_value=samples),
        patch("app.collectors.battery.psutil.sensors_battery", return_value=None),
        patch("app.collectors.battery.query_wmi", return_value=[{"CycleCount": 65}, {"CycleCount": 42}]),
    ):
        tel = col.collect_sync()

    assert tel.present is True
    assert tel.battery_name == "BAT0 + BAT1"
    assert tel.design_capacity_mwh == 48000
    assert tel.full_charge_capacity_mwh == 42000
    assert tel.remaining_capacity_mwh == 35000
    assert tel.charge_percent == round(35000 / 42000 * 100.0, 1)
    assert tel.discharge_rate_mw == 12500
    assert tel.estimated_runtime_seconds == 9000
    assert tel.cycle_count == 107
    assert tel.cycle_count_reported is True
    assert tel.voltage_mv == 11500


def test_cpu_high_turbo_ratio_above_250_percent() -> None:
    col = CpuCollector()
    col._logical_cores = 2
    col._max_clock_mhz = 1400.0  # e.g., Core Ultra U-series 1.4 GHz base boosting to 4.76 GHz (340%)
    col._static_info_loaded = True
    fake_pdh = SimpleNamespace(
        sample=lambda: {
            "cpu_freq": {"_Total": 1400.0, "0,0": 1400.0, "1": 1400.0},
            "cpu_perf_pct": {"_Total": 340.0, "0,0": 340.0, "1": 280.0},
            "ctx_switches": {"_Total": 12000.0},
            "interrupts": {"_Total": 4000.0},
        }
    )
    with patch("app.collectors.cpu.get_pdh_manager", return_value=SimpleNamespace(fast_group=fake_pdh)):
        tot, per_core, _, _ = col._read_pdh_cpu_metrics()

    assert tot == round(1400.0 * 3.4, 1)
    assert per_core == [round(1400.0 * 3.4, 1), round(1400.0 * 2.8, 1)]
