@echo off
title Share Document - Server (Spring Boot & React)
color 0B

echo ======================================================================
echo           SHARE DOCUMENT - SPRING BOOT ^& REACT JS
echo           Sistem Upload ^& Manajemen Dokumen Fleksibel
echo ======================================================================
echo.

set "MAVEN_PATH=C:\maven\apache-maven-3.9.5\bin"
if exist "%MAVEN_PATH%" set "PATH=%MAVEN_PATH%;%PATH%"

cd /d "C:\Share"

:: Check if JAR exists, if not build it
if not exist "target\share-document-1.0.0.jar" if not exist "target\share-document-app.jar" (
    echo [INFO] File JAR belum ditemukan. Membangun aplikasi terlebih dahulu...
    echo [1/2] Building React Frontend...
    cd frontend
    call npm.cmd run build
    cd ..
    echo [2/2] Packaging Spring Boot JAR...
    call mvn clean package -DskipTests
    echo.
)

:check_and_run
:: Periksa dan hentikan proses di port 8080 jika ada
set "FOUND_PID="
for /f "tokens=5" %%a in ('netstat -aon 2^>nul ^| findstr ":8080" ^| findstr "LISTENING"') do (
    set "FOUND_PID=%%a"
)

if defined FOUND_PID (
    echo [PERINGATAN] Port 8080 sedang digunakan oleh PID %FOUND_PID%!
    echo [AKSI] Menghentikan proses PID %FOUND_PID% dengan taskkill...
    taskkill /F /PID %FOUND_PID% >nul 2>&1
    ping 127.0.0.1 -n 3 >nul
    echo [BERHASIL] Port 8080 telah dibebaskan.
    echo.
)

:: Hentikan juga semua proses java lain yang masih memakai JAR Share Document (agar file JAR tidak terkunci)
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"name='java.exe' or name='javaw.exe'\" | Where-Object { $_.CommandLine -match 'share-document' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
ping 127.0.0.1 -n 2 >nul

:: Gunakan JAR hasil build terbaru (share-document-app.jar) jika ada
set "RUN_JAR=target\share-document-1.0.0.jar"
if exist "target\share-document-app.jar" (
    copy /Y "target\share-document-app.jar" "target\share-document-1.0.0.jar" >nul 2>&1
    fc /b "target\share-document-app.jar" "target\share-document-1.0.0.jar" >nul 2>&1
    if errorlevel 1 (
        echo [PERINGATAN] Gagal menyalin JAR terbaru, menjalankan share-document-app.jar langsung.
        set "RUN_JAR=target\share-document-app.jar"
    ) else (
        echo [INFO] Menggunakan JAR versi terbaru.
    )
)

echo [INFO] Menjalankan server aplikasi di port 8080...
echo [INFO] Backend API : http://localhost:8080/api
echo [INFO] Frontend UI : http://localhost:8080/
echo.
echo Tekan Ctrl+C untuk menghentikan server.
echo ======================================================================
echo.

:: Buka browser setelah 3 detik di latar belakang
start /min cmd /c "ping 127.0.0.1 -n 4 >nul && start http://localhost:8080/"

:: Jalankan Spring Boot
java -jar "%RUN_JAR%"

if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Server berhenti dengan status error code %ERRORLEVEL%.
    set "RETRY_PID="
    for /f "tokens=5" %%b in ('netstat -aon 2^>nul ^| findstr ":8080" ^| findstr "LISTENING"') do (
        set "RETRY_PID=%%b"
    )
    if defined RETRY_PID (
        echo [INFO] Port 8080 terisi oleh PID %RETRY_PID%.
        echo [INFO] Mematikan proses PID %RETRY_PID% dan mencoba ulang...
        taskkill /F /PID %RETRY_PID% >nul 2>&1
        ping 127.0.0.1 -n 3 >nul
        goto check_and_run
    )
    pause
)
