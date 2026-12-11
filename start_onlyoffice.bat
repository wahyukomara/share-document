@echo off
title ONLYOFFICE Document Server (Share Document)
cd /d "C:\Share"

:: Starts (or creates on first run) the ONLYOFFICE Document Server container on port 8081.
:: The JWT secret is read from onlyoffice.properties so it always matches the Share Document app.
:: The container uses --restart unless-stopped, so after the first run it starts together with Docker Desktop.

where docker >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Docker belum terpasang / belum ada di PATH. Install Docker Desktop terlebih dahulu.
    pause
    exit /b 1
)

docker info >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Docker Desktop belum berjalan. Buka Docker Desktop, tunggu sampai "Engine running", lalu ulangi.
    pause
    exit /b 1
)

set "OO_SECRET="
for /f "tokens=1,* delims==" %%a in ('findstr /b "onlyoffice.jwt-secret=" onlyoffice.properties') do set "OO_SECRET=%%b"
if not defined OO_SECRET (
    echo [ERROR] onlyoffice.jwt-secret kosong di C:\Share\onlyoffice.properties
    pause
    exit /b 1
)

docker container inspect onlyoffice-ds >nul 2>&1
if not errorlevel 1 (
    echo [INFO] Container onlyoffice-ds sudah ada, menjalankan...
    docker start onlyoffice-ds
    goto done
)

echo [INFO] Membuat container ONLYOFFICE pertama kali (download image ~3 GB, bisa beberapa menit)...
docker run -d --name onlyoffice-ds --restart unless-stopped ^
    -p 8081:80 ^
    -e JWT_ENABLED=true ^
    -e "JWT_SECRET=%OO_SECRET%" ^
    -e ALLOW_PRIVATE_IP_ADDRESS=true ^
    --add-host=host.docker.internal:host-gateway ^
    -v onlyoffice_data:/var/www/onlyoffice/Data ^
    -v onlyoffice_logs:/var/log/onlyoffice ^
    -v onlyoffice_lib:/var/lib/onlyoffice ^
    -v onlyoffice_db:/var/lib/postgresql ^
    onlyoffice/documentserver
if errorlevel 1 (
    echo [ERROR] Gagal membuat container.
    pause
    exit /b 1
)

:done
echo.
echo [INFO] Document Server: http://localhost:8081/healthcheck  (tunggu 1-2 menit sampai menjawab "true")
echo [INFO] Setelah siap, tombol "Edit Online" di Share Document bisa dipakai.
