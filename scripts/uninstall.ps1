<#
.SYNOPSIS
    Cleanly stops ZOR Sentinel and removes runtime artifacts (keeps user data unless -PurgeData is passed).
#>
[CmdletBinding()]
param(
    [switch]$PurgeData,
    [switch]$KeepVenv
)

$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$StopScript = Join-Path $PSScriptRoot "stop.ps1"

& powershell -ExecutionPolicy Bypass -File $StopScript

# Remove optional user startup scheduled task if registered
$taskName = "ZORSentinelBackend"
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    Write-Host "Removed scheduled task '$taskName'." -ForegroundColor Green
}

if (-not $KeepVenv) {
    $venv = Join-Path $ProjectRoot "backend\.venv"
    if (Test-Path $venv) {
        Remove-Item -Recurse -Force $venv
        Write-Host "Removed virtual environment at $venv." -ForegroundColor Green
    }
}

$binDir = Join-Path $ProjectRoot "backend\sensor_bridge\bin"
if (Test-Path $binDir) {
    Remove-Item -Recurse -Force $binDir
    Write-Host "Removed compiled sensor bridge binaries at $binDir." -ForegroundColor Green
}

if ($PurgeData) {
    $dataDir = Join-Path $ProjectRoot "data"
    if (Test-Path $dataDir) {
        Remove-Item -Recurse -Force $dataDir
        Write-Host "Purged application data and SQLite database at $dataDir." -ForegroundColor Yellow
    }
} else {
    Write-Host "Preserved user database/logs in data\. Re-run with -PurgeData to delete all local data." -ForegroundColor Cyan
}

Write-Host "ZOR Sentinel uninstall cleanup complete." -ForegroundColor Green
