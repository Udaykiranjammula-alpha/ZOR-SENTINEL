@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0START-ZOR.ps1" -App %*
if errorlevel 1 (
    echo.
    echo ZOR Sentinel desktop launch failed. Review the error output above.
    pause
    exit /b 1
)
exit /b 0
