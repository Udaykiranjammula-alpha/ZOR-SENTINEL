---
name: Hardware Support / Sensor Compatibility
about: Report missing, partial, or inaccurate telemetry sensors on your Windows hardware
title: "[Hardware]: "
labels: ["hardware-support"]
assignees: ""
---

## Hardware Configuration
- **Device / Motherboard Model:** (e.g. ASUS TUF Gaming A15 FA506NCR, ThinkPad X1 Carbon Gen 12, Custom Desktop)
- **CPU:** (Exact model, e.g. AMD Ryzen 7 7435HS / Intel Core Ultra 7 155H)
- **GPU(s):** (List all iGPU/dGPU models and driver versions, e.g. NVIDIA GeForce RTX 3050 Laptop GPU — Driver `595.79`)
- **RAM / Storage / Battery (if relevant):** (e.g. 16 GB DDR5, NVMe SSD model, dual battery)

## Windows & Security Status
- **Windows Version & Build:** (e.g. Windows 11 Pro, Build `26300` — run `winver` or `(Get-CimInstance Win32_OperatingSystem).BuildNumber`)
- **Elevated / Admin Status (`is_elevated`):** (`true` / `false`)
- **Memory Integrity (HVCI) Status:** (Enabled / Disabled / Unknown — Windows Security -> Device Security -> Core Isolation; HVCI can block Ring0/PawnIO drivers used by LibreHardwareMonitor)
- **Sensor Bridge (`ZorSensorBridge.exe`) Present:** (Yes / No / Portable build)

## `/api/v1/capabilities` Status
Paste the JSON output from `GET /api/v1/capabilities` (or summarize the status/reason of `cpu_monitoring`, `gpu_nvml`, `gpu_pdh`, `storage_smart`, `thermal_lhm`, `thermal_wmi`, and `battery_metrics`):
```json
{
  "platform": "windows",
  "is_elevated": false,
  "features": {}
}
```

## Sensor Discrepancy Details
- **Affected Domain / Metric:** (e.g. CPU Package Temp, Hybrid GPU VRAM, NVMe SMART Temp, Battery Cycle Count, Fan RPM)
- **Observed in ZOR Sentinel:** (e.g. `null` / `unavailable` / `partial` / unexpected value)
- **Reference Tool Comparison (if available):** (e.g. Windows Task Manager, `nvidia-smi`, `powercfg /batteryreport`, HWiNFO64)

## Logs (Optional)
```text
Paste sanitized excerpts from data/logs/ (redact tokens, IPs, or sensitive host identifiers).
```
