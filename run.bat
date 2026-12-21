@echo off
title ChatgenZ - Local Server
cd /d "%~dp0"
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
