@echo off
title ChatgenZ - Local Server
cd /d "%~dp0"

echo ============================================
echo  ChatgenZ - cek update dari GitHub...
echo ============================================
where git >nul 2>nul
if %errorlevel%==0 (
    git pull origin main
    if %errorlevel% neq 0 (
        echo [Peringatan] Update gagal, lanjut dengan versi lokal.
    ) else (
        echo Update selesai, versi terbaru siap.
    )
) else (
    echo [Peringatan] Git tidak ditemukan, lewati auto update.
)

echo.
echo Menjalankan ChatgenZ di http://localhost:1878
echo Tekan Ctrl+C untuk berhenti.
start "" http://localhost:1878
where python >nul 2>nul
if %errorlevel%==0 (
    python -m http.server 1878
) else (
    py -m http.server 1878
)
pause
