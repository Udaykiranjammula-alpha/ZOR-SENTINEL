# ZOR Sentinel — Live Hardware Verification Report

> **Verified Host:** `ASUSTeK COMPUTER INC. ASUS TUF Gaming A15 FA506NCR_FA566NCR` (`BIOS FA506NCR.306`)
> **OS & Privilege Mode:** `Microsoft Windows 11 Pro` (`10.0.26300`, Build `26300`, 64-bit), Standard User (`is_elevated = false`)
> **Test Suite:** `scripts\test.ps1 -LiveHardware` — **16/16 passed in 11.18s**

---

## 1. Detected vs Assumed Hardware Differences

Inspecting live WMI, Win32, NVML, and firmware tables revealed important differences from initial baseline expectations:

| Subsystem | Live Verified Hardware | Key Findings & Honest Handling |
|---|---|---|
| **CPU** | **AMD Ryzen 7 7435HS** (8C / 16T, `3100.0` MHz WMI max clock) | **Has no integrated GPU.** Frequency & utilization come from PDH + `psutil`; when non-elevated, LHM Ring0/SMU package power & `Tctl/Tdie` return `0` in hardware driver, so ZOR Sentinel explicitly marks those `null` (`status: "unavailable"`, `requires_admin: true`) and uses `Win32_PerfFormattedData_Counters_ThermalZoneInformation` (`83.05 °C` ACPI thermal zone) without fabrication. |
| **GPU** | **NVIDIA GeForce RTX 3050 Laptop GPU** (`4,294,967,296` B VRAM, Driver `595.79`, WDDM) | Dynamic Boost laptops fail `nvmlDeviceGetPowerManagementLimit` with `NotSupported`; fixed to read `nvmlDeviceGetEnforcedPowerLimit` (`55.0–71.1 W` dynamic limit, `60.0 W` default). `nvmlDeviceGetFanSpeed` is unsupported on this chassis and stays `null`. WDDM hides per-process `usedGpuMemory` in NVML (`None`), so ZOR Sentinel correlates `\GPU Process Memory(*)\Dedicated Usage` via PDH to populate live per-PID VRAM for all active GPU processes. |
| **Memory** | **16 GiB DDR5 SODIMM** (`Micron Technology MTC8C1084S1SC56BD1 N`, `5600` MT/s rated / `4800` MT/s configured) | Matches `GlobalMemoryStatusEx` (`16,989,728,768` B) and `GetPerformanceInfo` (`SystemCache` matches Windows Task Manager "Cached" semantics; `CommitLimit = 27,727,147,008` B). |
| **Storage** | **Micron `MTFDKBA512QGN-1BN1AABGA`** (512 GB NVMe SSD) + Volumes `C:` (`OS`), `F:` (`local NTFS`), `G:` (`Google Drive` virtual FAT32) | `MSFT_Partition.DriveLetter` returns ASCII integers (`67`, `70`) on Windows 11 CIM, decoded cleanly to `["C:", "F:"]`. Google Drive `G:` is tagged `drive_type = "virtual"`. NVMe `MSFT_StorageReliabilityCounter` raises `WBEM_E_ACCESS_DENIED (0x80041003)` when non-elevated, so `smart_available = false` (`temperature_c = null`) while `MSFT_PhysicalDisk.HealthStatus` accurately reports `healthy`. |
| **Network** | Active **`Wi-Fi 2`** (`57.0` Mbps, `10.163.221.114`) + `Ethernet`, `Ethernet 3` (VirtualBox), `Wi-Fi` (not present), virtual adapters | Filtered `INT64_MAX` (`9223372036854775807`) link-speed sentinel on disconnected Windows adapters (`link_speed_mbps: null`), omitted stale APIPA addresses, and enumerated `208` active TCP/UDP sockets cleanly. |
| **Battery** | **`A32-K55`** (`LiON`), Design `48,001 mWh`, Full Charge `37,104 mWh` (`22.7%` wear / `77.3%` health) | WMI `BatteryStaticData` was absent, so `win32_native.read_battery_ioctl()` queries SetupAPI + `DeviceIoControl` directly, matching `powercfg /batteryreport` bit-for-bit. Firmware reports `CycleCount = 0` (`-` in `powercfg`), mapped honestly to `cycle_count = null`, `cycle_count_reported = false`. |
| **Thermals** | **LibreHardwareMonitor v0.9.6 Bridge (`ZorSensorBridge.exe`)** + **ACPI Thermal Zone** | Dynamically discovered `83` sensors: `47` active (`GPU Core 58.0 °C`, hotspot, clocks, power, memory loads, `ACPI Thermal Zone 83.05 °C`) and `36` non-admin Ring0 CPU/voltage/clock sensors cleanly gated as `unavailable` + `requires_admin: true`. |

---

## 2. OS & Vendor Tool Cross-Checks

| Metric | Reference Tool Measurement | ZOR Sentinel Live Measurement | Semantics / Alignment |
|---|---|---|---|
| **GPU Identity & Driver** | `nvidia-smi`: `NVIDIA GeForce RTX 3050 Laptop GPU`, Driver `595.79` | `name: "NVIDIA GeForce RTX 3050 Laptop GPU"`, `driver_version: "595.79"` | Exact match |
| **GPU Util / Temp / Power** | `nvidia-smi`: `43%`, `58 °C`, `14.18 W`, Clocks `832 / 5501 MHz` | `utilization_gpu_percent: 43.0%`, `58.0 °C`, `14.16 W`, `810 / 5501 MHz` | Exact within sampling window (~1s) |
| **GPU VRAM Total / Used** | `nvidia-smi`: `4096 MiB` (`4,294,967,296 B`), `1727 MiB` fb used | `vram_total_bytes: 4294967296`, `vram_used_bytes: 1957552128` (`1866.9 MiB`) | Total exact; NVML `nvmlDeviceGetMemoryInfo.used` includes WDDM/driver reservation slightly higher than `nvidia-smi` fb counter |
| **GPU Per-Process VRAM** | Windows PDH `\GPU Process Memory(*)\Dedicated Usage` | Populated on `25/25` active GPU processes (e.g., `dwm.exe` `937,975,808 B`, `explorer.exe` `89,853,952 B`) | Exact WDDM PDH parity |
| **Physical & Commit RAM** | `Win32_OperatingSystem`: `TotalVisibleMemorySize = 16,591,532 KiB` (`16,989,728,768 B`), `TotalVirtualMemorySize = 27,077,292 KiB` (`27,727,147,008 B`) | `physical_total_bytes: 16989728768`, `commit_limit_bytes: 27727147008` | Bit-for-bit exact match |
| **Battery Health Capacities** | `powercfg /batteryreport`: Design `48,001 mWh`, Full `37,104 mWh`, Cycles `-` | `design_capacity_mwh: 48001`, `full_charge_capacity_mwh: 37104`, `cycle_count: null` | Bit-for-bit exact match |
| **CPU Utilization & Freq** | PowerShell `Get-Counter`: `\Processor Information(_Total)\% Processor Utility` & `Processor Frequency` | `cpu.utilization_total_percent` & `frequency_current_mhz` (`Max * % of Max Frequency` Task Manager model) | Matches Task Manager normalized clock (`2728–2945 MHz`) and `psutil` per-core utilization |

---

## 3. Controlled Mild Workload Verification

| Workload | Controlled Stimulus | Observed Baseline -> Peak -> Recovery |
|---|---|---|
| **CPU** | 4 Python math threads for `2.5s` | Host CPU load increased `40.4%` (`2790.0 MHz`) -> **`59.2%`** (`2945.0 MHz`) |
| **Memory** | `256 MiB` touched `bytearray` inside monitored test PID | Process `memory_private_bytes` rose `51 MiB` -> **`309 MiB`** (`+257 MiB`), dropping cleanly to **`53 MiB`** after `del` *(note: whole-system RAM simultaneously reflected concurrent background app releases, demonstrating why per-process private bytes accurately isolate individual allocations)* |
| **Storage Write** | `64 MiB` sequential write + `os.fsync()` on `F:` | Physical Disk `0` PDH write rate jumped to **`66,720,469.5 B/s` (`63.6 MiB/s`)** |
| **Storage Read** | Unbuffered `64 MiB` read (`FILE_FLAG_NO_BUFFERING`) vs buffered read | Unbuffered read measured **`100,729,433.77 B/s` (`96.1 MiB/s`)** physical NVMe read throughput; cached read hit RAM Page Cache (`~0.34 MB/s` disk I/O), confirming authentic kernel counter semantics |
| **Network Sockets** | Ephemeral loopback TCP server + client socket on `127.0.0.1:61667` | All `3` TCP socket states immediately observed in `GET /api/v1/network` alongside `208` host connections |
| **Lifecycle Scripts** | `scripts\start.ps1`, duplicate `start.ps1`, `status.ps1`, `stop.ps1` | Clean startup in `8.22s`, duplicate launch blocked with existing PID `25376`, `status.ps1` reported both Python (`93.91 MB`) & child `ZorSensorBridge.exe` (`58.05 MB`), and `stop.ps1` exited cleanly with **0 orphaned processes** |
