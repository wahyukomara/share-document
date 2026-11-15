@echo off
title Share Document - Build Project
color 0D

echo ======================================================================
echo                 SHARE DOCUMENT - BUILD PROJECT
echo ======================================================================
echo.

set "MAVEN_PATH=C:\maven\apache-maven-3.9.5\bin"
if exist "%MAVEN_PATH%" set "PATH=%MAVEN_PATH%;%PATH%"

cd /d "C:\Share"

:: Pastikan tidak ada proses Java yang mengunci file JAR di port 8080
for /f "tokens=5" %%a in ('netstat -aon 2^>nul ^| findstr ":8080" ^| findstr "LISTENING"') do (
    echo [INFO] Menghentikan server lama PID %%a agar file JAR tidak terkunci...
    taskkill /F /PID %%a >nul 2>&1
    ping 127.0.0.1 -n 3 >nul
)

echo [LANGKAH 1/2] Membangun Frontend React (Vite)...
cd frontend
call npm.cmd run build
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Gagal mem-build frontend!
    cd ..
    pause
    exit /b %ERRORLEVEL%
)
cd ..

echo.
echo [LANGKAH 2/2] Mem-package Spring Boot Executable JAR...
call mvn clean package -DskipTests
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Gagal mem-package Spring Boot JAR!
    pause
    exit /b %ERRORLEVEL%
)
if exist "target\share-document-app.jar" (
    copy /Y "target\share-document-app.jar" "target\share-document-1.0.0.jar" >nul 2>&1
)

echo.
echo ======================================================================
echo [BERHASIL] Build selesai!
echo File executable: C:\Share\target\share-document-1.0.0.jar
echo Anda dapat menjalankan aplikasi dengan mengklik 'start_all.bat'.
echo ======================================================================
echo.
pause
