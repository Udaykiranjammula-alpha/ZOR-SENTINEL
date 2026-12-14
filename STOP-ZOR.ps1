[CmdletBinding()]
param(
    [switch]$SkipTray
)

$ErrorActionPreference = "Stop"

$Root = $PSScriptRoot
$DataDir = Join-Path $Root "data"
$VitePidFile = Join-Path $DataDir "zor_sentinel_vite.pid"
$TrayPidFile = Join-Path $DataDir "zor_sentinel_tray.pid"

if (-not $SkipTray) {
    Get-CimInstance Win32_Process -Filter "Name = 'ZorTray.exe'" -ErrorAction SilentlyContinue | ForEach-Object {
        if ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase)) {
            Write-Host "Stopping ZOR Sentinel system tray (PID $($_.ProcessId))..."
            Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        }
    }
}
Remove-Item $TrayPidFile -Force -ErrorAction SilentlyContinue

if (Test-Path $VitePidFile) {
    $VitePidText = (Get-Content $VitePidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($VitePidText -match '^\d+$') {
        $VitePid = [int]$VitePidText
        $WmiProc = Get-CimInstance Win32_Process -Filter "ProcessId = $VitePid" -ErrorAction SilentlyContinue
        if ($WmiProc -and $WmiProc.CommandLine -match [regex]::Escape($Root) -and $WmiProc.CommandLine -match 'vite') {
            Write-Host "Stopping ZOR Sentinel frontend dev server (PID $VitePid)..."
            Stop-Process -Id $VitePid -Force -ErrorAction SilentlyContinue
        }
    }
    Remove-Item $VitePidFile -Force -ErrorAction SilentlyContinue
}

& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Root "scripts\stop.ps1")
if ($LASTEXITCODE -ne 0) {
    throw "Backend stop script reported exit code $LASTEXITCODE."
}

Write-Host "ZOR Sentinel stopped cleanly."
