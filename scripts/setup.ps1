<#
.SYNOPSIS
    Sets up ZOR Sentinel backend on the F drive: prerequisites, venv, pinned deps, sensor bridge, SQLite DB, and hardware probe.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$BackendDir = Join-Path $ProjectRoot "backend"
$VenvDir = Join-Path $BackendDir ".venv"
$VenvPython = Join-Path $VenvDir "Scripts\python.exe"
$DataDir = Join-Path $ProjectRoot "data"
$LogsDir = Join-Path $DataDir "logs"

Write-Host "=== ZOR Sentinel Setup ===" -ForegroundColor Cyan
Write-Host "Project Root: $ProjectRoot"

# 1. Check Python 3.12 (preferred) or 3.11 / 3.13
$pyPath = $null
foreach ($pyFlag in @("-3.12", "-3.13", "-3.11")) {
    try {
        $pyOut = & py $pyFlag -c "import sys; print(sys.executable)" 2>$null
        if ($LASTEXITCODE -eq 0 -and $pyOut) {
            $pyPath = $pyOut.Trim()
            break
        }
    } catch {}
}

if (-not $pyPath) {
    $currVer = & python -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')" 2>$null
    if ($currVer -in @("3.11", "3.12", "3.13")) {
        $pyPath = (Get-Command python).Source
    }
}

if (-not $pyPath) {
    throw "Python 3.11-3.13 (x64, Python 3.12 recommended) is required. Install Python 3.12 and re-run setup.ps1."
}
Write-Host "[OK] Python found: $pyPath" -ForegroundColor Green

# 2. Check .NET Framework csc.exe for sensor bridge
$cscPath = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (Test-Path $cscPath) {
    Write-Host "[OK] C# compiler found: $cscPath" -ForegroundColor Green
} elseif (Test-Path (Join-Path $BackendDir "sensor_bridge\bin\ZorSensorBridge.exe")) {
    Write-Host "[OK] Using pre-built ZorSensorBridge.exe." -ForegroundColor Green
} else {
    Write-Warning "csc.exe not found at $cscPath. LibreHardwareMonitor bridge will be skipped."
}

# 3. Create venv in project root
if (-not (Test-Path $VenvPython)) {
    Write-Host "Creating Python virtual environment at $VenvDir..."
    & $pyPath -m venv $VenvDir
}
Write-Host "[OK] Virtual environment ready: $VenvDir" -ForegroundColor Green

# 4. Install pinned dependencies
Write-Host "Installing pinned backend dependencies..."
& $VenvPython -m pip install --upgrade pip --quiet
& $VenvPython -m pip install -r (Join-Path $BackendDir "requirements.txt") --quiet
Write-Host "[OK] Dependencies installed." -ForegroundColor Green

# 5. Build ZorSensorBridge.exe (LibreHardwareMonitorLib)
if (Test-Path $cscPath) {
    $buildScript = Join-Path $BackendDir "sensor_bridge\build_bridge.ps1"
    & powershell -ExecutionPolicy Bypass -File $buildScript -ProjectRoot $ProjectRoot
}

# 6. Configure data directories & initialize SQLite database
New-Item -ItemType Directory -Force -Path $DataDir, $LogsDir | Out-Null
$env:PYTHONPATH = $BackendDir
@'
from app.config import get_settings
from app.services.database import DatabaseService
s = get_settings()
db = DatabaseService(s.db_path)
db.connect_and_migrate()
db.close()
print("[OK] SQLite WAL database initialized at:", s.db_path)
'@ | & $VenvPython -
if ($LASTEXITCODE -ne 0) {
    throw "SQLite database initialization failed with exit code $LASTEXITCODE"
}

# 7. Probe hardware capabilities & report unsupported sensors cleanly
Write-Host "`nVerifying hardware telemetry providers..." -ForegroundColor Cyan
@'
from app.config import get_settings
from app.core.win32_pdh import get_pdh_manager
from app.collectors.cpu import CpuCollector
from app.collectors.memory import MemoryCollector
from app.collectors.gpu import GpuCollector
from app.collectors.storage import StorageCollector
from app.collectors.network import NetworkCollector
from app.collectors.thermals import ThermalsCollector
from app.collectors.battery import BatteryCollector

s = get_settings()
th = ThermalsCollector(s.bridge_exe_path)
gpu_col = GpuCollector()
try:
    t = th.collect_sync()
    cpu = CpuCollector(thermal_hint_provider=th.get_cpu_hints).collect_sync()
    mem = MemoryCollector().collect_sync()
    gpus = gpu_col.collect_sync()
    sto = StorageCollector(thermal_hint_provider=th.get_storage_hints).collect_sync()
    net = NetworkCollector().collect_sync()
    bat = BatteryCollector().collect_sync()

    print(f"  CPU: {cpu.model} ({cpu.physical_cores}C/{cpu.logical_cores}T) | status={cpu.status}")
    print(f"  Memory: {mem.physical_total_bytes // (1024**3)} GiB ({mem.configured_speed_mts} MT/s) | status={mem.status}")
    for g in gpus:
        print(f"  GPU: {g.name} ({g.vendor}/{g.gpu_type}) | status={g.status} | source={g.source}")
    if not gpus:
        print("  GPU: None detected")
    print(f"  Storage: {len(sto.physical_disks)} disk(s), {len(sto.volumes)} volume(s) | status={sto.status}")
    print(f"  Network: {len(net.interfaces)} interface(s), {net.active_interface_count} up | status={net.status}")
    ok_sensors = sum(1 for x in t.sensors if x.status == "ok")
    unavail_sensors = sum(1 for x in t.sensors if x.status != "ok")
    print(f"  Thermals: LHM={t.lhm_available} (elevated={t.lhm_elevated}), ok_sensors={ok_sensors}, unavailable={unavail_sensors}")
    if t.lhm_error:
        print(f"  Thermals Note: {t.lhm_error}")
    print(f"  Battery: present={bat.present}, name={bat.battery_name}, health={bat.health_percent}%, cycle_reported={bat.cycle_count_reported}")
finally:
    th.shutdown()
    gpu_col.shutdown()
    get_pdh_manager().close_all()
'@ | & $VenvPython -
if ($LASTEXITCODE -ne 0) {
    throw "Hardware verification probe failed with exit code $LASTEXITCODE"
}

Write-Host "`nSetup complete. Run scripts\start.ps1 to start ZOR Sentinel." -ForegroundColor Green
