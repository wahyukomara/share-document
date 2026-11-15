@echo off
title Share Document - Mode Pengembangan
color 0A

echo ======================================================================
echo         SHARE DOCUMENT - MODE PENGEMBANGAN (DEV MODE)
echo   Backend: Spring Boot di Port 8080 ^| Frontend: React di Port 3000
echo ======================================================================
echo.

set "MAVEN_PATH=C:\maven\apache-maven-3.9.5\bin"
if exist "%MAVEN_PATH%" set "PATH=%MAVEN_PATH%;%PATH%"

cd /d "C:\Share"

for /f "tokens=5" %%a in ('netstat -aon 2^>nul ^| findstr ":8080" ^| findstr "LISTENING"') do (
    echo [PERINGATAN] Port 8080 digunakan oleh PID %%a. Menghentikan proses...
    taskkill /F /PID %%a >nul 2>&1
)

for /f "tokens=5" %%b in ('netstat -aon 2^>nul ^| findstr ":3000" ^| findstr "LISTENING"') do (
    echo [PERINGATAN] Port 3000 digunakan oleh PID %%b. Menghentikan proses...
    taskkill /F /PID %%b >nul 2>&1
)
ping 127.0.0.1 -n 2 >nul

echo [1/2] Menjalankan Backend Spring Boot di jendela baru...
start "Share Document - Backend Port 8080" cmd /k "color 0B && cd /d C:\Share && set PATH=C:\maven\apache-maven-3.9.5\bin;%PATH% && mvn spring-boot:run"

echo [2/2] Menjalankan Frontend React Vite di jendela baru...
start "Share Document - Frontend Port 3000" cmd /k "color 0E && cd /d C:\Share\frontend && npm.cmd run dev"

echo.
echo [INFO] Menunggu server aktif lalu membuka browser di http://localhost:3000/ ...
start /min cmd /c "ping 127.0.0.1 -n 6 >nul && start http://localhost:3000/"

echo.
echo Kedua server telah dijalankan di jendela terpisah.
ping 127.0.0.1 -n 6 >nul
exit
