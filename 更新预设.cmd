@echo off
setlocal
cd /d "%~dp0"
title OpenRouter Preset Update
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0update-preset.ps1" %*
set "RC=%ERRORLEVEL%"
echo.
pause
exit /b %RC%
