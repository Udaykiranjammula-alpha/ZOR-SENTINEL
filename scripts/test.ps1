<#
.SYNOPSIS
    Executes the automated backend test suite safely (power actions disabled during tests).
#>
[CmdletBinding()]
param(
    [switch]$LiveHardware
)

$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$BackendDir = Join-Path $ProjectRoot "backend"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    throw "Virtual environment missing at $VenvPython. Run scripts\setup.ps1 first."
}

$env:PYTHONPATH = $BackendDir
$env:ZOR_DISABLE_POWER_EXECUTION = "1"
if ($LiveHardware) {
    $env:ZOR_RUN_LIVE_HARDWARE_TESTS = "1"
} else {
    Remove-Item Env:ZOR_RUN_LIVE_HARDWARE_TESTS -ErrorAction SilentlyContinue
}

Set-Location $BackendDir
& $VenvPython -m pytest
exit $LASTEXITCODE
