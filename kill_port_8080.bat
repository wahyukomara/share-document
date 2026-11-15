@echo off
title Free Port 8080
color 0C

echo ======================================================================
echo                 PEMBERSIH PORT 8080 (KILL PORT 8080)
echo ======================================================================
echo.

set "FOUND=0"
for /f "tokens=5" %%a in ('netstat -aon 2^>nul ^| findstr ":8080" ^| findstr "LISTENING"') do (
    echo [DITEMUKAN] Proses menggunakan port 8080: PID %%a
    echo [AKSI] Menghentikan proses %%a...
    taskkill /F /PID %%a
    set "FOUND=1"
)

if "%FOUND%"=="0" (
    echo [INFO] Port 8080 saat ini bersih, tidak ada proses yang aktif.
) else (
    echo.
    echo [BERHASIL] Port 8080 telah dibebaskan sepenuhnya!
)

echo.
ping 127.0.0.1 -n 4 >nul
