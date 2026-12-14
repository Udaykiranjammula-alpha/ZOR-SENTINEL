<#
.SYNOPSIS
    Starts the ZOR Sentinel backend server safely, preventing duplicate instances.
#>
[CmdletBinding()]
param(
    [string]$BindHost = "127.0.0.1",
    [int]$Port = 8765,
    [switch]$Foreground
)

$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$BackendDir = Join-Path $ProjectRoot "backend"
$PortablePython = Join-Path $ProjectRoot "runtime\python\python.exe"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"
$PythonExe = if (Test-Path $PortablePython) { $PortablePython } else { $VenvPython }
$DataDir = Join-Path $ProjectRoot "data"
$LogsDir = Join-Path $DataDir "logs"
$PidFile = Join-Path $DataDir "zor_sentinel.pid"

if (-not (Test-Path $PythonExe)) {
    throw "Python runtime missing (checked $PortablePython and $VenvPython). Run SETUP-ZOR.ps1 first."
}

New-Item -ItemType Directory -Force -Path $DataDir, $LogsDir | Out-Null

# Check for existing running backend instance
if (Test-Path $PidFile) {
    $existingPid = (Get-Content $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1).Trim()
    if ($existingPid -match '^\d+$') {
        $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $existingPid" -ErrorAction SilentlyContinue
        if ($proc -and $proc.CommandLine -match 'uvicorn' -and $proc.CommandLine -match 'app\.main:app') {
            Write-Host "ZOR Sentinel backend is already running (PID $existingPid) on http://${BindHost}:${Port}" -ForegroundColor Yellow
            exit 0
        }
    }
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
}

# Also probe port directly to prevent duplicate bind conflicts
try {
    $health = Invoke-RestMethod -Uri "http://${BindHost}:${Port}/api/v1/health" -TimeoutSec 2 -ErrorAction Stop
    if ($health.service -eq "zor-sentinel-backend") {
        Write-Host "ZOR Sentinel backend is already responding on http://${BindHost}:${Port}" -ForegroundColor Yellow
        exit 0
    }
} catch {}

$env:PYTHONPATH = $BackendDir
$env:ZOR_HOST = $BindHost
$env:ZOR_PORT = "$Port"

if ($Foreground) {
    Write-Host "Starting ZOR Sentinel backend in foreground on http://${BindHost}:${Port}..." -ForegroundColor Cyan
    Set-Location $BackendDir
    & $PythonExe -m uvicorn app.main:app --host $BindHost --port $Port --no-server-header
    exit $LASTEXITCODE
}

$stdoutLog = Join-Path $LogsDir "backend.stdout.log"
$stderrLog = Join-Path $LogsDir "backend.stderr.log"

$proc = Start-Process -FilePath $PythonExe `
    -ArgumentList @("-m", "uvicorn", "app.main:app", "--host", $BindHost, "--port", "$Port", "--no-server-header") `
    -WorkingDirectory $BackendDir `
    -RedirectStandardOutput $stdoutLog `
    -RedirectStandardError $stderrLog `
    -WindowStyle Hidden `
    -PassThru

# Resolve real Python worker child PID when .venv\Scripts\python.exe is a venvlauncher stub
$trackedPid = $proc.Id
Start-Sleep -Milliseconds 300
$childWorker = Get-CimInstance Win32_Process -Filter "ParentProcessId = $($proc.Id)" -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -eq "python.exe" -and $_.CommandLine -match 'app\.main:app' } |
    Select-Object -First 1
if ($childWorker -and $childWorker.ProcessId) {
    $trackedPid = [int]$childWorker.ProcessId
}
Set-Content -Path $PidFile -Value $trackedPid -Encoding ascii

# Wait for /api/v1/health readiness (up to 25s)
$ready = $false
for ($i = 0; $i -lt 50; $i++) {
    Start-Sleep -Milliseconds 500
    if ($proc.HasExited) {
        Write-Error "ZOR Sentinel backend exited prematurely (code $($proc.ExitCode)). See $stderrLog"
        Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
        exit 1
    }
    try {
        $h = Invoke-RestMethod -Uri "http://${BindHost}:${Port}/api/v1/health" -TimeoutSec 2 -ErrorAction Stop
        if ($h.collectors_ready -eq $true) {
            $ready = $true
            break
        }
    } catch {}
}

# Re-check resolved worker PID after full startup
$childAfter = Get-CimInstance Win32_Process -Filter "ParentProcessId = $($proc.Id)" -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -eq "python.exe" -and $_.CommandLine -match 'app\.main:app' } |
    Select-Object -First 1
if ($childAfter -and $childAfter.ProcessId) {
    $trackedPid = [int]$childAfter.ProcessId
    Set-Content -Path $PidFile -Value $trackedPid -Encoding ascii
}

if ($ready) {
    Write-Host "ZOR Sentinel backend started (PID $trackedPid) on http://${BindHost}:${Port}" -ForegroundColor Green
} else {
    Write-Host "ZOR Sentinel backend started (PID $trackedPid); collectors still initializing." -ForegroundColor Yellow
}
