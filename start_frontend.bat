@echo off
title Share Document - Frontend React (Port 3000)
color 0E

echo ======================================================================
echo             SHARE DOCUMENT - FRONTEND REACT JS (VITE)
echo ======================================================================
echo.

cd /d "C:\Share\frontend"

echo [INFO] Menjalankan Vite Dev Server di http://localhost:3000/ ...
start /min cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:3000/"

call npm.cmd run dev

if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Frontend terhenti dengan error.
    pause
)
