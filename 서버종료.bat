@echo off
setlocal
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -File "%~dp0scripts\preview.ps1" stop
if errorlevel 1 (
    pause
    exit /b 1
)
exit /b 0
