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

rem Tutup server lama di port 1878 otomatis, tanpa Ctrl+C dan tanpa
rem prompt Y/N, supaya update dan server baru tidak bentrok.
call :stopserver
call :stopbridge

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
rem Dependensi WhatsApp (Node/Baileys) dipasang sekali secara otomatis,
rem tanpa prompt. Bila Node belum ada, dashboard tetap jalan tanpa WA.
if exist "node_modules\@whiskeysockets\baileys" goto deps_ok
where npm >nul 2>nul
if errorlevel 1 goto nonode
echo.
echo Memasang dependensi WhatsApp, sekali saja, mohon tunggu...
call npm install --no-audit --no-fund
if errorlevel 1 echo [Peringatan] npm install gagal, fitur WhatsApp belum bisa dipakai.
goto deps_ok
:nonode
echo.
echo [Peringatan] Node.js belum terpasang, fitur WhatsApp belum bisa dipakai.
echo Unduh Node.js LTS dari https://nodejs.org lalu jalankan run.bat lagi.
:deps_ok
echo.
echo Menjalankan ChatgenZ di http://localhost:1878
rem Server dijalankan tersembunyi (pythonw / jendela hidden), jadi jendela
rem CMD ini boleh hilang setelah status update terbaca.
set "SERVER_CMD="
if exist "server.py" set "SERVER_CMD=server.py"
if not defined SERVER_CMD set "SERVER_CMD=-m http.server 1878 --bind 127.0.0.1"

where pythonw >nul 2>nul
if not errorlevel 1 goto run_pythonw
where pyw >nul 2>nul
if not errorlevel 1 goto run_pyw
where python >nul 2>nul
if not errorlevel 1 goto run_python_hidden
where py >nul 2>nul
if not errorlevel 1 goto run_py_hidden
echo [Gagal] Python tidak ditemukan. Unduh dari https://www.python.org/downloads/
echo atau buka index.html langsung di browser.
pause
exit /b

:run_pythonw
start "" pythonw %SERVER_CMD%
goto verify

:run_pyw
start "" pyw %SERVER_CMD%
goto verify

:run_python_hidden
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath python -ArgumentList '%SERVER_CMD%' -WorkingDirectory '%CD%' -WindowStyle Hidden"
goto verify

:run_py_hidden
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath py -ArgumentList '%SERVER_CMD%' -WorkingDirectory '%CD%' -WindowStyle Hidden"
goto verify

:verify
set /a TRIES=0
:verify_loop
powershell -NoProfile -ExecutionPolicy Bypass -Command "if (Get-NetTCPConnection -LocalPort 1878 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }" >nul 2>nul
if not errorlevel 1 goto started
set /a TRIES+=1
if %TRIES% GEQ 10 goto start_failed
timeout /t 1 /nobreak >nul
goto verify_loop

:started
start "" http://localhost:1878
echo.
echo Server berjalan tersembunyi, browser dibuka ke http://localhost:1878
echo.
echo Buka di HP Android:
echo   Satu WiFi dengan PC : alamat LAN di bawah ini
echo   Data seluler        : alamat Tailscale di bawah ini
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -ExpandProperty IPAddress -Unique; foreach ($ip in $ips) { if ($ip -match '^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.') { Write-Host ('   Tailscale : http://' + $ip + ':1878') } else { Write-Host ('   LAN/WiFi  : http://' + $ip + ':1878') } }"
where tailscale >nul 2>nul
if not errorlevel 1 for /f %%T in ('tailscale ip -4 2^>nul') do echo   Tailscale : http://%%T:1878
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $d = Get-Content 'data\dashboard-pin.json' -Raw | ConvertFrom-Json; Write-Host ('   PIN dashboard HP: ' + $d.pin) } catch { Write-Host '   PIN dashboard HP: lihat panel Buka di HP di dashboard' }"
echo   Atau scan QR di dashboard: tombol "Buka di HP (QR)".
echo   Jangan forward port 1878 ke internet.
echo.
echo Jendela CMD ini tertutup otomatis dalam 15 detik.
echo Untuk berhenti, jalankan stop.bat
timeout /t 15 /nobreak >nul
exit /b

:start_failed
echo.
echo [Gagal] Server tidak menyala di port 1878.
echo Coba jalankan run.bat lagi, atau periksa apakah Python terpasang benar.
pause
exit /b

rem ---------------------------------------------------------------
rem Tutup proses yang mendengarkan port 1878 (server lama ChatgenZ).
rem Hanya proses di port itu yang ditutup, paksa tanpa prompt.
:stopserver
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c = Get-NetTCPConnection -LocalPort 1878 -State Listen -ErrorAction SilentlyContinue; foreach ($x in $c) { $p = Get-Process -Id $x.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.Id -gt 4) { Write-Host ('Menutup server lama di port 1878: ' + $p.ProcessName + ' (PID ' + $p.Id + ')'); Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } }"
for /f "tokens=5" %%P in ('netstat -ano 2^>nul ^| findstr /R /C:":1878 .*LISTENING"') do (
    if not "%%P"=="0" if not "%%P"=="4" taskkill /F /PID %%P >nul 2>nul
)
timeout /t 1 /nobreak >nul
exit /b

rem ---------------------------------------------------------------
rem Tutup jembatan WhatsApp lama di port 1879 agar versi barunya
rem yang jalan setelah update. Sesi login di folder data tidak disentuh.
:stopbridge
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c = Get-NetTCPConnection -LocalPort 1879 -State Listen -ErrorAction SilentlyContinue; foreach ($x in $c) { $p = Get-Process -Id $x.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.Id -gt 4) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } }"
for /f "tokens=5" %%P in ('netstat -ano 2^>nul ^| findstr /R /C:":1879 .*LISTENING"') do (
    if not "%%P"=="0" if not "%%P"=="4" taskkill /F /PID %%P >nul 2>nul
)
exit /b
