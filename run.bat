@echo off
title Share Document - Menu Utama
color 0F

:menu
cls
echo ======================================================================
echo                    SHARE DOCUMENT LAUNCHER
echo          Spring Boot 3  ^|  ReactJS  ^|  PostgreSQL (shareNTT)
echo ======================================================================
echo.
echo   [1] Jalankan Aplikasi (Standalone: Port 8080) - REKOMENDASI
echo       - Menyajikan Backend API dan Frontend React dalam 1 server.
echo       - Sangat cepat, hemat memori, dan otomatis buka browser.
echo.
echo   [2] Jalankan Mode Pengembangan (Dev Mode: Port 8080 ^& Port 3000)
echo       - Backend di port 8080, React Vite di port 3000 (Hot-Reload).
echo       - Cocok untuk Anda jika ingin mengubah kode UI secara langsung.
echo.
echo   [3] Jalankan Hanya Backend (Spring Boot: Port 8080)
echo.
echo   [4] Jalankan Hanya Frontend (React Vite: Port 3000)
echo.
echo   [5] Build Ulang Project (Compile React + Maven Package JAR)
echo.
echo   [0] Keluar
echo.
echo ======================================================================
set /p opt="Pilih opsi [1-5, atau 0]: "

if "%opt%"=="1" (
    call "start_all.bat"
    goto menu
)
if "%opt%"=="2" (
    call "start_dev.bat"
    goto menu
)
if "%opt%"=="3" (
    call "start_backend.bat"
    goto menu
)
if "%opt%"=="4" (
    call "start_frontend.bat"
    goto menu
)
if "%opt%"=="5" (
    call "build_project.bat"
    goto menu
)
if "%opt%"=="0" exit

echo Pilihan tidak valid. Silakan coba lagi.
timeout /t 2 >nul
goto menu
