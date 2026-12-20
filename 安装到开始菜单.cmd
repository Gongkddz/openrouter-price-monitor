@echo off
setlocal
title OpenRouter Start Menu Shortcut
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-start-menu.ps1" %*
set "RC=%ERRORLEVEL%"
echo.
pause
exit /b %RC%
