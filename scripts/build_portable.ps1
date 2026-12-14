<#
.SYNOPSIS
    Builds a self-contained portable ZOR Sentinel distribution for any Windows 10/11 x64 laptop.
.DESCRIPTION
    Packages compiled frontend assets, backend app, ZorSensorBridge.exe, ZorTray.exe, shared contracts,
    and an embedded Python 3.12 runtime with all pinned wheels into dist\ZOR-Sentinel-Portable.
    Target laptops require ZERO pre-installed Python, Node.js, or build tools.
#>
[CmdletBinding()]
param(
    [switch]$Zip,
    [switch]$SkipFrontendBuild,
    [string]$PythonVersion = "3.12.5"
)

$ErrorActionPreference = "Stop"

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"
$BuildCache = Join-Path $Root "build"
$DistRoot = Join-Path $Root "dist"
$OutDir = Join-Path $DistRoot "ZOR-Sentinel-Portable"
$RuntimePyDir = Join-Path $OutDir "runtime\python"
$SitePackages = Join-Path $RuntimePyDir "Lib\site-packages"

New-Item -ItemType Directory -Force -Path $BuildCache, $DistRoot | Out-Null

# 1. Ensure production frontend bundle, ZorSensorBridge.exe, and ZorTray.exe are built
$DistIndex = Join-Path $FrontendDir "dist\index.html"
if (-not $SkipFrontendBuild -or -not (Test-Path $DistIndex)) {
    Write-Host "Building production frontend bundle..." -ForegroundColor Cyan
    Push-Location $FrontendDir
    try {
        & npm run build
        if ($LASTEXITCODE -ne 0) { throw "Frontend build failed (exit $LASTEXITCODE)." }
    } finally {
        Pop-Location
    }
}

$BuildBridge = Join-Path $BackendDir "sensor_bridge\build_bridge.ps1"
if (Test-Path $BuildBridge) {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $BuildBridge -ProjectRoot $Root
    if ($LASTEXITCODE -ne 0) { throw "ZorSensorBridge build failed." }
}

$BuildTray = Join-Path $Root "scripts\tray\build_tray.ps1"
if (Test-Path $BuildTray) {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $BuildTray
    if ($LASTEXITCODE -ne 0) { throw "ZorTray build failed." }
}

# 2. Download & verify official Python embeddable runtime
$EmbedZipName = "python-${PythonVersion}-embed-amd64.zip"
$EmbedZipPath = Join-Path $BuildCache $EmbedZipName
$EmbedUrl = "https://www.python.org/ftp/python/${PythonVersion}/${EmbedZipName}"
if (-not (Test-Path $EmbedZipPath)) {
    Write-Host "Downloading official Windows embeddable Python $PythonVersion..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri $EmbedUrl -OutFile $EmbedZipPath -UseBasicParsing
}

# 3. Clean & assemble clean portable directory tree
if (Test-Path $OutDir) {
    Remove-Item -Path $OutDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $OutDir, $RuntimePyDir, $SitePackages | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $OutDir "data\logs") | Out-Null

Write-Host "Extracting embedded Python runtime..." -ForegroundColor Cyan
Expand-Archive -Path $EmbedZipPath -DestinationPath $RuntimePyDir -Force

$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"
if (-not (Test-Path $VenvPython)) {
    throw "Development .venv python not found at $VenvPython. Run .\SETUP-ZOR.ps1 first."
}

$ReqFile = Join-Path $BackendDir "requirements.txt"
Write-Host "Installing pinned backend packages into portable runtime..." -ForegroundColor Cyan
& $VenvPython -m pip install `
    --requirement $ReqFile `
    --target $SitePackages `
    --platform win_amd64 `
    --python-version 3.12 `
    --only-binary :all: `
    --upgrade `
    --quiet
if ($LASTEXITCODE -ne 0) {
    throw "pip target installation into portable runtime failed."
}

# Ensure pywin32 core DLLs sit next to python312.dll so win32com/win32api work without registry entries
$PyWinSys32 = Join-Path $SitePackages "pywin32_system32"
if (Test-Path $PyWinSys32) {
    Copy-Item -Path (Join-Path $PyWinSys32 "*.dll") -Destination $RuntimePyDir -Force
}

# Configure python312._pth for portable relative layout & site packages
$PthFile = Get-ChildItem -Path $RuntimePyDir -Filter "python*._pth" | Select-Object -First 1
if (-not $PthFile) {
    throw "python*._pth not found in $RuntimePyDir"
}
$PyZip = (Get-ChildItem -Path $RuntimePyDir -Filter "python*.zip" | Select-Object -First 1).Name
$PthLines = @(
    $PyZip,
    ".",
    "Lib\site-packages",
    "..\..\backend",
    "import site"
)
Set-Content -Path $PthFile.FullName -Value $PthLines -Encoding ASCII

# Copy clean runtime application files (never copy host data/*.db or logs)
foreach ($rootFile in @("START-ZOR.ps1", "STOP-ZOR.ps1", "SETUP-ZOR.ps1", "ZOR-Sentinel.cmd", "ZOR-Sentinel-Desktop.cmd", "FINAL-REPORT.md")) {
    $src = Join-Path $Root $rootFile
    if (Test-Path $src) {
        Copy-Item $src -Destination (Join-Path $OutDir $rootFile) -Force
    }
}

$DestBackendApp = Join-Path $OutDir "backend\app"
Copy-Item -Path (Join-Path $BackendDir "app") -Destination $DestBackendApp -Recurse -Force
Get-ChildItem -Path $DestBackendApp -Recurse -Directory -Filter "__pycache__" | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item -Path $ReqFile -Destination (Join-Path $OutDir "backend\requirements.txt") -Force

$BridgeBinSrc = Join-Path $BackendDir "sensor_bridge\bin"
$BridgeBinDst = Join-Path $OutDir "backend\sensor_bridge\bin"
New-Item -ItemType Directory -Force -Path $BridgeBinDst | Out-Null
Copy-Item -Path (Join-Path $BridgeBinSrc "*") -Destination $BridgeBinDst -Force

$FrontendDistDst = Join-Path $OutDir "frontend\dist"
New-Item -ItemType Directory -Force -Path (Join-Path $OutDir "frontend") | Out-Null
Copy-Item -Path (Join-Path $FrontendDir "dist") -Destination $FrontendDistDst -Recurse -Force

Copy-Item -Path (Join-Path $Root "shared") -Destination (Join-Path $OutDir "shared") -Recurse -Force
Copy-Item -Path (Join-Path $Root "docs") -Destination (Join-Path $OutDir "docs") -Recurse -Force

$ScriptsDst = Join-Path $OutDir "scripts"
New-Item -ItemType Directory -Force -Path $ScriptsDst, (Join-Path $ScriptsDst "tray\bin") | Out-Null
foreach ($sc in @("start.ps1", "stop.ps1", "status.ps1", "uninstall.ps1")) {
    $sPath = Join-Path $Root "scripts\$sc"
    if (Test-Path $sPath) {
        Copy-Item -Path $sPath -Destination (Join-Path $ScriptsDst $sc) -Force
    }
}
Copy-Item -Path (Join-Path $Root "scripts\tray\bin\*") -Destination (Join-Path $ScriptsDst "tray\bin") -Force

# Quick sanity check on portable embedded Python imports
$ImportCheck = & (Join-Path $RuntimePyDir "python.exe") -c "import fastapi, uvicorn, psutil, pynvml, win32com.client, app.main; print('PORTABLE_IMPORT_OK')"
if ($LASTEXITCODE -ne 0 -or $ImportCheck -notmatch "PORTABLE_IMPORT_OK") {
    throw "Portable Python runtime import verification failed: $ImportCheck"
}

Write-Host "[OK] Portable ZOR Sentinel built at: $OutDir" -ForegroundColor Green

if ($Zip) {
    $ZipOut = Join-Path $DistRoot "ZOR-Sentinel-Portable-win64.zip"
    if (Test-Path $ZipOut) { Remove-Item $ZipOut -Force }
    Compress-Archive -Path "$OutDir\*" -DestinationPath $ZipOut -CompressionLevel Optimal
    $ZipSizeMb = [math]::Round((Get-Item $ZipOut).Length / 1MB, 1)
    Write-Host "[OK] Created archive: $ZipOut ($ZipSizeMb MB)" -ForegroundColor Green
}
