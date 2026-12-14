[CmdletBinding()]
param(
    [switch]$SkipFrontendBuild
)

$ErrorActionPreference = "Stop"

$Root = $PSScriptRoot
$FrontendDir = Join-Path $Root "frontend"
$DistIndex = Join-Path $FrontendDir "dist\index.html"
$PortablePython = Join-Path $Root "runtime\python\python.exe"
$DataDir = Join-Path $Root "data"
$LogDir = Join-Path $DataDir "logs"

New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

function Write-Section([string]$Title) {
    Write-Host ""
    Write-Host "=== $Title ===" -ForegroundColor Cyan
}

Write-Section "Checking Prerequisites"

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$npmCmd = Get-Command npm -ErrorAction SilentlyContinue
$HasPrebuiltFrontend = Test-Path $DistIndex

if ($nodeCmd -and $npmCmd) {
    Write-Host ("Node.js: {0}" -f (& node --version).Trim())
    Write-Host ("npm:     {0}" -f (& npm --version).Trim())
} elseif ($HasPrebuiltFrontend -or $SkipFrontendBuild) {
    Write-Host "[OK] Node.js not required; using pre-built unified frontend bundle at $DistIndex" -ForegroundColor Green
} else {
    throw "Node.js and npm are required when frontend\dist\index.html has not been pre-built. Install Node.js 20+ or use a portable build."
}

if (Test-Path $PortablePython) {
    Write-Section "Verifying Portable Python Runtime"
    Write-Host "[OK] Embedded portable Python runtime ready: $PortablePython" -ForegroundColor Green
} else {
    Write-Section "Setting Up Backend & Hardware Providers"
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Root "scripts\setup.ps1")
    if ($LASTEXITCODE -ne 0) {
        throw "Backend setup failed with exit code $LASTEXITCODE."
    }
}

if ($nodeCmd -and $npmCmd -and (Test-Path (Join-Path $FrontendDir "package.json"))) {
    Write-Section "Installing & Building Frontend"
    Push-Location $FrontendDir
    try {
        & npm install --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) {
            throw "Frontend dependency installation failed (npm install exit $LASTEXITCODE)."
        }

        if (-not $SkipFrontendBuild) {
            & npm run build
            if ($LASTEXITCODE -ne 0) {
                throw "Frontend production build failed (npm run build exit $LASTEXITCODE)."
            }
        }
    } finally {
        Pop-Location
    }
}

$IndexHtml = Join-Path $FrontendDir "dist\index.html"
if (-not $SkipFrontendBuild -and -not (Test-Path $IndexHtml)) {
    throw "Expected production bundle at $IndexHtml was not created."
}

$BuildTray = Join-Path $Root "scripts\tray\build_tray.ps1"
if (Test-Path $BuildTray) {
    Write-Section "Building Native Windows Tray Companion"
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $BuildTray
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[WARN] ZorTray.exe build failed; browser mode remains available." -ForegroundColor Yellow
    }
}

Write-Section "Setup Complete"
Write-Host "Workspace root : $Root"
Write-Host "Data & logs    : $DataDir"
if (Test-Path $IndexHtml) {
    Write-Host "Unified bundle : $IndexHtml"
}
Write-Host "Launch browser : .\START-ZOR.ps1 (or double-click ZOR-Sentinel.cmd)"
Write-Host "Launch desktop : .\START-ZOR.ps1 -App (or double-click ZOR-Sentinel-Desktop.cmd)"
Write-Host "Stop app       : .\STOP-ZOR.ps1"
