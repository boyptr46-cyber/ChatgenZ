@echo off
title ChatgenZ - Local Server

rem Jalankan salinan sementara agar run.bat boleh ditimpa versi GitHub
rem saat update tanpa mengganggu proses yang sedang berjalan.
if "%~1"=="--from-temp" goto main
copy /y "%~f0" "%TEMP%\chatgenz-run.bat" >nul 2>nul
if errorlevel 1 goto main_direct
call "%TEMP%\chatgenz-run.bat" --from-temp "%~dp0."
exit /b

:main_direct
cd /d "%~dp0"
goto update

:main
cd /d "%~2"

:update
set "REPO_URL=https://github.com/boyptr46-cyber/ChatgenZ.git"
set "GIT_TERMINAL_PROMPT=0"
echo ============================================
echo  ChatgenZ - cek update dari GitHub...
echo ============================================

where git >nul 2>nul
if errorlevel 1 goto nogit

if exist ".git" goto havegit

echo Folder ini belum tersambung ke GitHub, menyambungkan sekarang...
echo [Peringatan] File lokal yang berubah akan ditimpa versi GitHub.
git init >nul
if errorlevel 1 goto fail
git remote add origin %REPO_URL% 2>nul
if errorlevel 1 git remote set-url origin %REPO_URL%
goto sync

:havegit
git remote get-url origin >nul 2>nul
if errorlevel 1 (
    git remote add origin %REPO_URL%
) else (
    git remote set-url origin %REPO_URL%
)
git pull origin main
if not errorlevel 1 goto success
echo.
echo [Peringatan] git pull gagal, mencoba menyelaraskan paksa ke versi GitHub.
echo [Peringatan] File lokal yang berubah akan ditimpa versi GitHub.

:sync
git fetch origin main
if errorlevel 1 goto fail
git reset --hard origin/main
if errorlevel 1 goto fail

:success
echo.
echo Update selesai, versi terbaru dari GitHub siap.
goto run

:fail
echo.
echo [Gagal] Update dari GitHub gagal. Lanjut dengan versi lokal yang ada.
echo Periksa koneksi internet, lalu jalankan run.bat lagi.
goto run

:nogit
echo.
echo [Peringatan] Git tidak terpasang, auto update tidak bisa jalan.
echo Unduh dan pasang Git dari https://git-scm.com/download/win
echo lalu jalankan run.bat lagi. Server lokal tetap dijalankan sekarang.

:run
echo.
echo Menjalankan ChatgenZ di http://localhost:1878
echo Tekan Ctrl+C untuk berhenti.
start "" http://localhost:1878
where python >nul 2>nul
if not errorlevel 1 goto python
where py >nul 2>nul
if not errorlevel 1 goto py
echo [Gagal] Python tidak ditemukan. Unduh dari https://www.python.org/downloads/
echo atau buka index.html langsung di browser.
pause
exit /b

:python
python -m http.server 1878
pause
exit /b

:py
py -m http.server 1878
pause
exit /b
