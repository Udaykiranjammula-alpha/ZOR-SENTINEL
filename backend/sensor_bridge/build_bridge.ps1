<#
.SYNOPSIS
    Downloads LibreHardwareMonitorLib (v0.9.6) if absent and compiles ZorSensorBridge.exe.
#>
param(
    [string]$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path,
    [switch]$ForceRebuild
)

$ErrorActionPreference = "Stop"

$lhmDir = Join-Path $ProjectRoot "backend\vendor\lhm"
$extractedDir = Join-Path $lhmDir "extracted"
$binDir = Join-Path $ProjectRoot "backend\sensor_bridge\bin"
$sourceFile = Join-Path $ProjectRoot "backend\sensor_bridge\ZorSensorBridge.cs"
$outExe = Join-Path $binDir "ZorSensorBridge.exe"

New-Item -ItemType Directory -Force -Path $lhmDir, $extractedDir, $binDir | Out-Null

# Skip overwrite when binary is already up-to-date (avoids file locks if ZorSensorBridge is currently active)
if (
    -not $ForceRebuild -and
    (Test-Path $outExe) -and
    (Test-Path (Join-Path $binDir "LibreHardwareMonitorLib.dll")) -and
    ((Get-Item $outExe).LastWriteTimeUtc -ge (Get-Item $sourceFile).LastWriteTimeUtc)
) {
    Write-Host "[OK] ZorSensorBridge.exe is already up-to-date at $outExe"
    exit 0
}

$lhmZip = Join-Path $lhmDir "LibreHardwareMonitor.zip"
$lhmDll = Join-Path $extractedDir "LibreHardwareMonitorLib.dll"

if (-not (Test-Path $lhmDll)) {
    Write-Host "Downloading LibreHardwareMonitor v0.9.6 release archive..."
    $url = "https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases/download/v0.9.6/LibreHardwareMonitor.zip"
    Invoke-WebRequest -Uri $url -OutFile $lhmZip -UseBasicParsing
    Expand-Archive -Path $lhmZip -DestinationPath $extractedDir -Force
}

if (-not (Test-Path $lhmDll)) {
    throw "LibreHardwareMonitorLib.dll was not found after extraction at $lhmDll"
}

# Copy all required companion DLLs into sensor_bridge/bin
Get-ChildItem -Path $extractedDir -Filter "*.dll" | ForEach-Object {
    Copy-Item -Path $_.FullName -Destination (Join-Path $binDir $_.Name) -Force
}

$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
    throw "C# compiler not found at $csc"
}

Write-Host "Compiling ZorSensorBridge.exe..."
& $csc /nologo /target:exe /platform:x64 /optimize+ `
    "/out:$outExe" `
    "/reference:$binDir\LibreHardwareMonitorLib.dll" `
    $sourceFile

if ($LASTEXITCODE -ne 0) {
    throw "csc.exe failed with exit code $LASTEXITCODE"
}

Write-Host "Built $outExe successfully."
