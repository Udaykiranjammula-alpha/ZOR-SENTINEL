"""Live Windows hardware verification tests (cross-checking real telemetry against OS/GPU/WMI tools)."""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

import jsonschema
import pytest

from app.collectors.battery import BatteryCollector
from app.collectors.cpu import CpuCollector
from app.collectors.gpu import GpuCollector
from app.collectors.inventory import InventoryProvider
from app.collectors.memory import MemoryCollector
from app.collectors.network import NetworkCollector
from app.collectors.processes import ProcessCollector
from app.collectors.storage import StorageCollector
from app.collectors.thermals import ThermalsCollector
from app.models.telemetry import AlertsSummary, HostSummary, TelemetrySnapshot
from app.core.time_utils import format_utc


def test_live_hardware_collectors_match_schema_and_real_system(project_root: Path) -> None:
    bridge = project_root / "backend" / "sensor_bridge" / "bin" / "ZorSensorBridge.exe"
    th = ThermalsCollector(bridge_exe_path=bridge)
    cpu = CpuCollector(thermal_hint_provider=th.get_cpu_hints)
    mem = MemoryCollector()
    gpu = GpuCollector()
    sto = StorageCollector(thermal_hint_provider=th.get_storage_hints)
    net = NetworkCollector()
    bat = BatteryCollector()
    proc = ProcessCollector()
    inv = InventoryProvider()

    try:
        t_data = th.collect_sync()
        cpu.collect_sync()
        mem.collect_sync()
        gpu.collect_sync()
        sto.collect_sync()
        net.collect_sync()
        proc.collect_sync()

        # Second pass after priming
        cpu_data = cpu.collect_sync()
        mem_data = mem.collect_sync()
        gpu_data = gpu.collect_sync()
        sto_data = sto.collect_sync()
        net_data = net.collect_sync()
        bat_data = bat.collect_sync()
        proc_snap = proc.collect_sync()

        assert cpu_data.logical_cores and cpu_data.logical_cores >= 1
        assert cpu_data.utilization_total_percent is not None
        assert mem_data.physical_total_bytes and mem_data.physical_total_bytes > 0
        assert mem_data.committed_bytes is not None and mem_data.commit_limit_bytes is not None
        assert len(sto_data.volumes) >= 1
        assert len(net_data.interfaces) >= 1
        assert proc_snap.summary.total_processes >= 10

        # Cross-check NVIDIA GPU against nvidia-smi if present on host
        nvidia_gpus = [g for g in gpu_data if g.vendor == "nvidia"]
        if nvidia_gpus:
            smi = subprocess.run(
                ["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"],
                capture_output=True,
                text=True,
                timeout=5,
            )
            if smi.returncode == 0 and smi.stdout.strip():
                parts = [p.strip() for p in smi.stdout.strip().splitlines()[0].split(",")]
                assert parts[0] in nvidia_gpus[0].name or nvidia_gpus[0].name in parts[0]
                expected_vram_bytes = int(parts[1]) * 1024 * 1024
                assert nvidia_gpus[0].vram_total_bytes == expected_vram_bytes

        # Validate complete assembled snapshot against shared/telemetry.schema.json
        from app.models.telemetry import CollectorMeta

        ts = format_utc()
        meta = lambda st, src: CollectorMeta(
            status=st, source=src, updated_at_utc=ts, age_ms=0, sample_interval_ms=1000, error=None
        )
        snap = TelemetrySnapshot(
            sequence=1,
            timestamp_utc=ts,
            freshness="live",
            stale_after_ms=5000,
            host=HostSummary(hostname="LIVE-VERIFY", os="Windows 11"),
            collectors={
                "cpu": meta(cpu_data.status, cpu_data.source),
                "memory": meta(mem_data.status, mem_data.source),
                "gpu": meta("ok", "nvml"),
                "storage": meta(sto_data.status, sto_data.source),
                "network": meta(net_data.status, net_data.source),
                "thermals": meta(t_data.status, t_data.source),
                "battery": meta(bat_data.status, bat_data.source),
            },
            cpu=cpu_data,
            memory=mem_data,
            gpus=gpu_data,
            storage=sto_data,
            network=net_data,
            thermals=t_data,
            battery=bat_data,
            alerts_summary=AlertsSummary(active_count=0, critical_count=0, warning_count=0, latest_active=[]),
        )
        schema = json.loads((project_root / "shared" / "telemetry.schema.json").read_text(encoding="utf-8"))
        jsonschema.validate(instance=snap.model_dump(), schema=schema)

        sys_info = inv.get_system_info(snap)
        assert sys_info.hostname
        assert sys_info.uptime_seconds >= 0
    finally:
        th.shutdown()
        gpu.shutdown()
