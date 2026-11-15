@echo off
title Share Document - Backend Only (Port 8080)
color 0B

echo ======================================================================
echo             SHARE DOCUMENT - BACKEND SPRING BOOT
echo ======================================================================
echo.

set "MAVEN_PATH=C:\maven\apache-maven-3.9.5\bin"
if exist "%MAVEN_PATH%" set "PATH=%MAVEN_PATH%;%PATH%"

cd /d "C:\Share"

:check_backend_port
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

if exist "target\share-document-app.jar" (
    copy /Y "target\share-document-app.jar" "target\share-document-1.0.0.jar" >nul 2>&1
)

if exist "target\share-document-1.0.0.jar" (
    echo [INFO] Menjalankan dari target JAR...
    java -jar "target\share-document-1.0.0.jar"
) else (
    echo [INFO] Menjalankan via Maven spring-boot:run...
    call mvn spring-boot:run
)

if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Backend terhenti dengan error.
    pause
)
