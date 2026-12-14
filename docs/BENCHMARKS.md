# ZOR Sentinel — Performance & Storage Benchmark Report

> **Measured Platform:** Windows 11 Pro (`10.0.26300`), AMD Ryzen 7 7435HS (8C / 16T), Python 3.12.5, SQLite WAL, LibreHardwareMonitor `v0.9.6` bridge
> **Storage Target:** `F:\app\ZOR-SENTINEL\data\zor_sentinel.db` (Micron NVMe SSD)

---

## 1. Per-Collector Latency Optimization

Initial profiling caught a severe `psutil` per-PID Windows syscall bottleneck (`NtQuerySystemInformation` invoked once per PID * 8 attributes = ~3,000 scans/tick), WMI Gen-2 `gc.collect()` contention across worker threads, and duplicate concurrent PDH sampling. Replacing per-PID enumeration with a single bulk `NtQuerySystemInformation(SystemProcessInformation)` + `QueryFullProcessImageNameW` + cached SID lookup, adding tick-level PDH caching, and releasing WMI COM proxies deterministically in-frame eliminated all timeouts:

| Collector | Pre-Optimization (Pass 1 / Steady) | Post-Optimization Pass 1 | Post-Optimization Steady (Pass 3) | Improvement |
|---|---:|---:|---:|---|
| **`processes`** (~317 procs) | `14,617.3 ms` / `9,965.7 ms` | `33.8 ms` | **`15.0 ms`** (`11.6 ms` Pass 2) | **~850–1,250x faster** |
| **`cpu`** | `196.7 ms` / `6.6 ms` | `736.2 ms` *(incl. PDH prime)* | **`0.5 ms`** *(shared PDH tick)* | Zero steady timeout |
| **`memory`** | `72.3 ms` / `41.3 ms` | `19.4 ms` | **`0.3 ms`** | **~137x faster** |
| **`gpu`** (NVML + WDDM PDH) | `95.0 ms` / `56.5 ms` | `136.0 ms` | **`4.1 ms`** | **~13.8x faster** |
| **`storage`** (PDH + WMI + Vol) | `805.5 ms` / `6.8 ms` | `181.0 ms` | **`3.2 ms`** | Fast cached inventory |
| **`network`** (`psutil` + WMI) | `376.9 ms` / `24.1 ms` | `427.0 ms` | **`26.7 ms`** | Stable sub-30ms |
| **`battery`** (Win32 IOCTL) | `2.2 ms` / `0.8 ms` | `2.6 ms` | **`0.8 ms`** | Sub-1ms native IOCTL |
| **`thermals`** (LHM + ACPI TZ) | `7,024.3 ms` *(timed out @5s)* / `108.8 ms` | `3,428.7 ms` *(timeout raised to 12s)* | **`88.9 ms`** | Cold init isolated cleanly |
| **1s Fast Loop (`cpu+mem+gpu+sto+net`)** | Timed out concurrently | — | **`~34.8 ms` sequential** | `< 3.5%` wall-time budget per 1s tick |

Automated test suite (`scripts\test.ps1 -LiveHardware`): dropped from `187.7s` (with timeout failure) to **`11.18s` (16/16 passing)**.

---

## 2. 20-Second Idle Resource Consumption Benchmark

Measured live with the production FastAPI/Uvicorn server (`scripts\start.ps1`) running all telemetry loops (`1s` fast, `2s` thermals, `3s` processes, `5s` battery, `10s/1m` SQLite downsampler) and **1 active WebSocket client** streaming `1s` JSON frames (`22` frames received over `20.25s`, sequences `22..43`, `0` dropped frames):

| Metric | Target | Measured Value | Status |
|---|---:|---:|---|
| **Backend (`uvicorn` Python) Idle CPU %** | `<= 1–2%` | **`0.424%`** *(of 16 logical threads)* | Meets target cleanly |
| **Sensor Bridge (`ZorSensorBridge.exe`) CPU %** | — | **`0.043%`** | Negligible CLR overhead |
| **Combined CPU Utilization** | `<= 1–2%` | **`0.468%`** | **>2x headroom below 1% target** |
| **Backend (`uvicorn`) Memory (Working Set)** | `< 150 MB` | **`99.22 MB`** avg (`99.84 MB` max) | Meets target cleanly |
| **Backend (`uvicorn`) Private Bytes** | `< 150 MB` | **`76.16 MB`** avg | Lean private heap |
| **Child `ZorSensorBridge.exe` Working Set** | Optional CLR helper | **`62.00 MB`** avg | Note: combined backend + .NET CLR child process is `161.22 MB` Working Set (`backend` alone is `99.22 MB`) |

---

## 3. SQLite WAL Historical Storage Benchmark

Measured on `F:` drive using `DatabaseService` (`PRAGMA journal_mode=WAL`, `PRAGMA synchronous=NORMAL`) populated with **103,680 total downsampled rows** representing:
- **30 full days** of 1-minute aggregates (`43,200` rows in `telemetry_1m`)
- **7 full days** of 10-second aggregates (`60,480` rows in `telemetry_10s`)

| Benchmark Operation | Measured Result |
|---|---|
| **Bulk Transaction Insert (`103,680` rows)** | **`473.0 ms`** |
| **24-Hour Historical Query (`1,440` `1m` points + min/max/avg/peak aggregates)** | **`31.68 ms`** |
| **Full 30-Day Scan (`43,200` `1m` points + aggregates)** | **`1,061.0 ms`** |
| **Checkpointed On-Disk Size (`30d` 1m + `7d` 10s)** | **`8.54 MB`** |
| **Short-Run Live DB + WAL Footprint (`25s` run)** | DB `4,096 B` + WAL `457,352 B` (checkpoints cleanly on shutdown via `PRAGMA wal_checkpoint(TRUNCATE)`) |

### Retention Sizing Summary
- 1-second metrics stay strictly in the bounded in-memory ring buffer (`900` points = `15 minutes` max, `0` disk writes).
- At **~8.54 MB per 30 days (including 7 days of 10s detail)**, 30-day configured retention stays comfortably under **10–15 MB** on disk with `enforce_retention()` pruning expired buckets cleanly.
