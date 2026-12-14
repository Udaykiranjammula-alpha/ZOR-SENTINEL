"""Tests validating live snapshots and contract documentation against shared/telemetry.schema.json."""

from __future__ import annotations

import json
import re
from pathlib import Path

import jsonschema

from app.models.telemetry import (
    AlertsSummary,
    BatteryTelemetry,
    CollectorMeta,
    CpuSources,
    CpuTelemetry,
    HostSummary,
    MemoryTelemetry,
    NetworkTelemetry,
    StorageTelemetry,
    TelemetrySnapshot,
    ThermalsSummary,
    ThermalsTelemetry,
)


def _load_schema(project_root: Path) -> dict:
    return json.loads((project_root / "shared" / "telemetry.schema.json").read_text(encoding="utf-8"))


def test_documented_example_payload_matches_json_schema(project_root: Path) -> None:
    schema = _load_schema(project_root)
    contract_md = (project_root / "shared" / "api-contract.md").read_text(encoding="utf-8")

    # Extract Section 7 example JSON block
    section7 = contract_md.split("## 7. Documented Example `TelemetrySnapshot` Payload", 1)[1]
    match = re.search(r"```json\s*(\{.*?\})\s*```", section7, flags=re.DOTALL)
    assert match is not None, "Section 7 example JSON block not found in shared/api-contract.md"

    example_payload = json.loads(match.group(1))
    jsonschema.validate(instance=example_payload, schema=schema)
    snap = TelemetrySnapshot.model_validate(example_payload)
    assert snap.cpu.temperature_package_c is None
    assert snap.cpu.power_package_w is None
    assert snap.battery.cycle_count is None


def test_minimal_unavailable_snapshot_validates_against_schema(project_root: Path) -> None:
    schema = _load_schema(project_root)
    meta = CollectorMeta(
        status="unavailable",
        source="none",
        updated_at_utc=None,
        age_ms=None,
        sample_interval_ms=1000,
        error="hardware not present",
    )
    snap = TelemetrySnapshot(
        sequence=1,
        timestamp_utc="2026-12-13T16:00:00.000Z",
        freshness="degraded",
        stale_after_ms=5000,
        host=HostSummary(hostname="TEST-HOST", os="Windows 11"),
        collectors={
            "cpu": meta,
            "memory": meta,
            "gpu": meta,
            "storage": meta,
            "network": meta,
            "thermals": meta,
            "battery": meta,
        },
        cpu=CpuTelemetry(status="unavailable", source="none", sources=CpuSources()),
        memory=MemoryTelemetry(status="unavailable", source="none", pressure_level="unknown"),
        gpus=[],
        storage=StorageTelemetry(status="unavailable", source="none"),
        network=NetworkTelemetry(status="unavailable", source="none", active_interface_count=0),
        thermals=ThermalsTelemetry(
            status="unavailable",
            source="none",
            lhm_available=False,
            lhm_elevated=False,
            summary=ThermalsSummary(),
        ),
        battery=BatteryTelemetry(
            present=False,
            status="not_present",
            source="none",
            charging_state="not_present",
        ),
        alerts_summary=AlertsSummary(active_count=0, critical_count=0, warning_count=0, latest_active=[]),
    )
    jsonschema.validate(instance=snap.model_dump(), schema=schema)
    assert snap.cpu.utilization_total_percent is None
    assert snap.battery.charge_percent is None
