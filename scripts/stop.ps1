<#
.SYNOPSIS
    Stops only the ZOR Sentinel application-owned processes cleanly.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$DataDir = Join-Path $ProjectRoot "data"
$PidFile = Join-Path $DataDir "zor_sentinel.pid"

$stoppedAny = $false

if (Test-Path $PidFile) {
    $pidText = (Get-Content $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1).Trim()
    if ($pidText -match '^\d+$') {
        $targetPid = [int]$pidText
        $procInfo = Get-CimInstance Win32_Process -Filter "ProcessId = $targetPid" -ErrorAction SilentlyContinue
        if ($procInfo -and $procInfo.CommandLine -match 'app\.main:app') {
            # Collect descendant Python worker (if PID was venv stub) and owned ZorSensorBridge.exe
            $descendants = Get-CimInstance Win32_Process -Filter "ParentProcessId = $targetPid" -ErrorAction SilentlyContinue
            $pidsToStop = New-Object System.Collections.Generic.List[int]
            foreach ($d in $descendants) {
                if ($d.Name -eq "ZorSensorBridge.exe") {
                    Stop-Process -Id $d.ProcessId -Force -ErrorAction SilentlyContinue
                } elseif ($d.Name -eq "python.exe" -and $d.CommandLine -match 'app\.main:app') {
                    # Also stop ZorSensorBridge children under the descendant worker
                    Get-CimInstance Win32_Process -Filter "ParentProcessId = $($d.ProcessId)" -ErrorAction SilentlyContinue | ForEach-Object {
                        if ($_.Name -eq "ZorSensorBridge.exe") {
                            Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
                        }
                    }
                    $pidsToStop.Add([int]$d.ProcessId)
                }
            }
            $pidsToStop.Add($targetPid)

            foreach ($spid in $pidsToStop) {
                Stop-Process -Id $spid -ErrorAction SilentlyContinue
            }
            foreach ($spid in $pidsToStop) {
                for ($i = 0; $i -lt 10; $i++) {
                    if (-not (Get-Process -Id $spid -ErrorAction SilentlyContinue)) { break }
                    Start-Sleep -Milliseconds 500
                }
                if (Get-Process -Id $spid -ErrorAction SilentlyContinue) {
                    Stop-Process -Id $spid -Force -ErrorAction SilentlyContinue
                }
            }
            Write-Host "Stopped ZOR Sentinel backend (PID $($pidsToStop -join ', '))." -ForegroundColor Green
            $stoppedAny = $true
        } else {
            Write-Host "PID file pointed to non-Sentinel or already exited process ($targetPid)." -ForegroundColor Yellow
        }
    }
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
}

# Clean up any orphaned ZorSensorBridge.exe running strictly from this workspace path
$bridgePrefix = (Join-Path $ProjectRoot "backend\sensor_bridge\bin\ZorSensorBridge.exe").ToLowerInvariant()
Get-CimInstance Win32_Process -Filter "Name = 'ZorSensorBridge.exe'" -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.ExecutablePath -and $_.ExecutablePath.ToLowerInvariant() -eq $bridgePrefix) {
        Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        Write-Host "Stopped orphaned ZorSensorBridge.exe (PID $($_.ProcessId))." -ForegroundColor Green
        $stoppedAny = $true
    }
}

if (-not $stoppedAny) {
    Write-Host "ZOR Sentinel backend was not running." -ForegroundColor Cyan
}
