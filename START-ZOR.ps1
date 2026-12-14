[CmdletBinding()]
param(
    [string]$BindHost = "127.0.0.1",
    [int]$Port = 8765,
    [switch]$Dev,
    [switch]$App,
    [switch]$NoBrowser,
    [switch]$Foreground
)

$ErrorActionPreference = "Stop"

$Root = $PSScriptRoot
$FrontendDir = Join-Path $Root "frontend"
$DistIndex = Join-Path $FrontendDir "dist\index.html"
$DataDir = Join-Path $Root "data"
$LogDir = Join-Path $DataDir "logs"
$VitePidFile = Join-Path $DataDir "zor_sentinel_vite.pid"
$LauncherLog = Join-Path $LogDir "launcher.log"

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

function Write-Log([string]$Message) {
    $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Message
    Add-Content -Path $LauncherLog -Value $line -Encoding UTF8
    Write-Host $line
}

function Test-HttpReady([string]$Url) {
    try {
        $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
        return ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 400)
    } catch {
        return $false
    }
}

$HealthUrl = "http://${BindHost}:${Port}/api/v1/health"
$UnifiedUrl = "http://${BindHost}:${Port}/"

if (-not $Dev) {
    if (-not (Test-Path $DistIndex)) {
        $npmCheck = Get-Command npm -ErrorAction SilentlyContinue
        if (-not $npmCheck) {
            throw "Production frontend bundle not found at $DistIndex and npm is unavailable. Run SETUP-ZOR.ps1 on a build machine or use a portable bundle."
        }
        Write-Log "Production frontend bundle not found at $DistIndex; building frontend..."
        Push-Location $FrontendDir
        try {
            & npm run build
            if ($LASTEXITCODE -ne 0) {
                throw "Frontend build failed (exit $LASTEXITCODE). Run .\SETUP-ZOR.ps1 first."
            }
        } finally {
            Pop-Location
        }
    }
}

if ($Foreground -and -not $Dev) {
    Write-Log "Starting ZOR Sentinel unified server in foreground at $UnifiedUrl"
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Root "scripts\start.ps1") -BindHost $BindHost -Port $Port -Foreground
    exit $LASTEXITCODE
}

Write-Log "Starting ZOR Sentinel backend via scripts\start.ps1 (${BindHost}:${Port})..."
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Root "scripts\start.ps1") -BindHost $BindHost -Port $Port
if ($LASTEXITCODE -ne 0) {
    throw "Backend startup failed (exit $LASTEXITCODE). Inspect $LogDir for details."
}

$TargetUrl = $UnifiedUrl

if ($Dev) {
    $VitePort = 5173
    $ViteUrl = "http://127.0.0.1:${VitePort}/"
    $ViteJs = Join-Path $FrontendDir "node_modules\vite\bin\vite.js"
    $NodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if (-not $NodeCmd -or -not (Test-Path $ViteJs)) {
        throw "Vite dev dependencies not found. Run .\SETUP-ZOR.ps1 first."
    }

    $ViteRunning = $false
    if (Test-Path $VitePidFile) {
        $ExistingVitePid = [int](Get-Content $VitePidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
        if ($ExistingVitePid -gt 0) {
            $Proc = Get-Process -Id $ExistingVitePid -ErrorAction SilentlyContinue
            if ($Proc) {
                $ViteRunning = $true
                Write-Log "Frontend dev server already running (PID $ExistingVitePid)."
            } else {
                Remove-Item $VitePidFile -Force -ErrorAction SilentlyContinue
            }
        }
    }

    if (-not $ViteRunning) {
        $ViteOut = Join-Path $LogDir "vite.out.log"
        $ViteErr = Join-Path $LogDir "vite.err.log"
        $ViteProc = Start-Process -FilePath $NodeCmd.Source `
            -ArgumentList @("`"$ViteJs`"", "--host", "127.0.0.1", "--port", "$VitePort", "--strictPort") `
            -WorkingDirectory $FrontendDir `
            -RedirectStandardOutput $ViteOut `
            -RedirectStandardError $ViteErr `
            -WindowStyle Hidden `
            -PassThru
        Set-Content -Path $VitePidFile -Value $ViteProc.Id -Encoding ASCII
        Write-Log "Started Vite dev server (PID $($ViteProc.Id)). Waiting for $ViteUrl..."

        $Deadline = (Get-Date).AddSeconds(20)
        $Ready = $false
        while ((Get-Date) -lt $Deadline) {
            if ($ViteProc.HasExited) {
                throw "Vite dev server exited unexpectedly (code $($ViteProc.ExitCode)). Check $ViteErr"
            }
            if (Test-HttpReady $ViteUrl) {
                $Ready = $true
                break
            }
            Start-Sleep -Milliseconds 350
        }
        if (-not $Ready) {
            throw "Vite dev server did not become ready at $ViteUrl within 20s. Check $ViteErr"
        }
    }
    $TargetUrl = $ViteUrl
} else {
    # Verify the unified SPA origin itself answers 200 OK cleanly
    if (-not (Test-HttpReady $UnifiedUrl)) {
        throw "Unified server responded on $HealthUrl but failed to serve $UnifiedUrl."
    }
}

Write-Log "ZOR Sentinel is ready at $TargetUrl (API/WS on ${BindHost}:${Port})."

if ($App) {
    $TrayExe = Join-Path $Root "scripts\tray\bin\ZorTray.exe"
    $BuildTray = Join-Path $Root "scripts\tray\build_tray.ps1"
    $TrayPidFile = Join-Path $DataDir "zor_sentinel_tray.pid"
    if (-not (Test-Path $TrayExe) -and (Test-Path $BuildTray)) {
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $BuildTray
    }
    if (Test-Path $TrayExe) {
        $TrayArgs = @("--root", "`"$Root`"", "--url", "`"$TargetUrl`"")
        if (-not $NoBrowser) { $TrayArgs += "--open" }
        $TrayProc = Start-Process -FilePath $TrayExe -ArgumentList $TrayArgs -PassThru
        Start-Sleep -Milliseconds 350
        if (-not $TrayProc.HasExited) {
            Set-Content -Path $TrayPidFile -Value $TrayProc.Id -Encoding ASCII
            Write-Log "ZOR Sentinel system tray active (PID $($TrayProc.Id))."
        }
    } else {
        Write-Log "Warning: ZorTray.exe unavailable; falling back to default browser."
        if (-not $NoBrowser) { Start-Process $TargetUrl | Out-Null }
    }
} elseif (-not $NoBrowser) {
    try {
        Start-Process $TargetUrl | Out-Null
    } catch {
        Write-Log "Warning: Could not launch default browser automatically: $($_.Exception.Message)"
    }
}
