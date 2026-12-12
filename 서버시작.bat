@echo off
setlocal
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -File "%~dp0scripts\preview.ps1" start
if errorlevel 1 (
    pause
    exit /b 1
)
if /i not "%~1"=="--no-browser" start "" "http://127.0.0.1:3098/"
exit /b 0
