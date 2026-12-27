@echo off
setlocal
title DeepSeek Moe
set "ROOT=%~dp0"
set "EXE=%ROOT%dist\DeepSeek Moe-win32-x64\DeepSeek Moe.exe"

if exist "%EXE%" (
  start "" "%EXE%"
  exit /b 0
)

echo.
echo  DeepSeek Moe is not built yet - building the portable app now.
echo  The first build downloads the Electron runtime (~150 MB) once.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%scripts\build-portable.ps1"
if exist "%EXE%" (
  start "" "%EXE%"
) else (
  echo.
  echo  Build failed - please check the messages above.
  pause
)
