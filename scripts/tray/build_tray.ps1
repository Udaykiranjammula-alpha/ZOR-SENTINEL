[CmdletBinding()]
param([switch]$Force)

$ErrorActionPreference = "Stop"

$TrayDir = $PSScriptRoot
$BinDir = Join-Path $TrayDir "bin"
$ExePath = Join-Path $BinDir "ZorTray.exe"
$SourcePath = Join-Path $TrayDir "ZorTray.cs"
$IconSrc = Join-Path $TrayDir "zor_sentinel.ico"
$IconDst = Join-Path $BinDir "zor_sentinel.ico"

New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

if (Test-Path $IconSrc) {
    Copy-Item $IconSrc $IconDst -Force
}

$needsBuild = $Force -or (-not (Test-Path $ExePath))
if (-not $needsBuild) {
    if ((Get-Item $SourcePath).LastWriteTimeUtc -gt (Get-Item $ExePath).LastWriteTimeUtc) {
        $needsBuild = $true
    }
}

if (-not $needsBuild) {
    Write-Host "[OK] ZorTray.exe is already up-to-date at $ExePath"
    exit 0
}

$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
    throw ".NET Framework C# compiler not found at $csc"
}

$args = @(
    "/nologo",
    "/optimize+",
    "/target:winexe",
    "/out:`"$ExePath`"",
    "/reference:System.Windows.Forms.dll",
    "/reference:System.Drawing.dll"
)
if (Test-Path $IconDst) {
    $args += "/win32icon:`"$IconDst`""
}
$args += "`"$SourcePath`""

& $csc @args
if ($LASTEXITCODE -ne 0) {
    throw "Failed to compile ZorTray.exe (csc exit $LASTEXITCODE)"
}

Write-Host "[OK] Built ZorTray.exe at $ExePath"
