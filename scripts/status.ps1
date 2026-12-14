<#
.SYNOPSIS
    Reports ZOR Sentinel backend process status, resource usage, and /api/v1/health response.
#>
[CmdletBinding()]
param(
    [string]$BindHost = "127.0.0.1",
    [int]$Port = 8765
)

$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$PidFile = Join-Path $ProjectRoot "data\zor_sentinel.pid"

Write-Host "=== ZOR Sentinel Status ===" -ForegroundColor Cyan

$runningPid = $null
if (Test-Path $PidFile) {
    $pidText = (Get-Content $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1).Trim()
    if ($pidText -match '^\d+$') {
        $p = Get-Process -Id ([int]$pidText) -ErrorAction SilentlyContinue
        if ($p) {
            $runningPid = $p.Id
            $rssMb = [math]::Round($p.WorkingSet64 / 1MB, 2)
            Write-Host "Process: RUNNING (PID $($p.Id), WorkingSet=${rssMb} MB, CPU=$($p.CPU.ToString('F2'))s)" -ForegroundColor Green
            $bridgeChild = Get-CimInstance Win32_Process -Filter "ParentProcessId = $($p.Id)" -ErrorAction SilentlyContinue |
                Where-Object { $_.Name -eq "ZorSensorBridge.exe" } | Select-Object -First 1
            if ($bridgeChild) {
                $bp = Get-Process -Id ([int]$bridgeChild.ProcessId) -ErrorAction SilentlyContinue
                if ($bp) {
                    $bRssMb = [math]::Round($bp.WorkingSet64 / 1MB, 2)
                    Write-Host "Bridge:  RUNNING (PID $($bp.Id), WorkingSet=${bRssMb} MB, CPU=$($bp.CPU.ToString('F2'))s)" -ForegroundColor Green
                }
            }
        } else {
            Write-Host "Process: NOT RUNNING (stale PID file $pidText)" -ForegroundColor Yellow
        }
    }
} else {
    Write-Host "Process: NOT RUNNING (no PID file)" -ForegroundColor Yellow
}

try {
    $health = Invoke-RestMethod -Uri "http://${BindHost}:${Port}/api/v1/health" -TimeoutSec 2 -ErrorAction Stop
    Write-Host "Health Endpoint: OK | freshness=$($health.freshness) | auth_initialized=$($health.auth_initialized) | uptime=$($health.uptime_seconds)s" -ForegroundColor Green
} catch {
    Write-Host "Health Endpoint: UNREACHABLE on http://${BindHost}:${Port}" -ForegroundColor Red
}
