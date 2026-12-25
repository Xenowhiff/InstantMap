@echo off
title InstantMap
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0launcher\start.ps1"
echo.
echo InstantMap has stopped. You can close this window.
pause >nul
