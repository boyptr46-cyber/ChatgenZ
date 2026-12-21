@echo off
title ChatgenZ - Stop Server
cd /d "%~dp0"

rem Hentikan server ChatgenZ tersembunyi di port 1878 dan
rem jembatan WhatsApp di port 1879. Sesi login WA tidak dihapus.
rem Hanya proses yang mendengarkan port itu yang ditutup, tanpa prompt.
set "FOUND="
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c = Get-NetTCPConnection -LocalPort 1878 -State Listen -ErrorAction SilentlyContinue; foreach ($x in $c) { $p = Get-Process -Id $x.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.Id -gt 4) { Write-Host ('Menghentikan server ChatgenZ: ' + $p.ProcessName + ' (PID ' + $p.Id + ')'); Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } }"
for /f "tokens=5" %%P in ('netstat -ano 2^>nul ^| findstr /R /C:":1878 .*LISTENING"') do (
    if not "%%P"=="0" if not "%%P"=="4" (
        set "FOUND=1"
        taskkill /F /PID %%P >nul 2>nul
    )
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "$c = Get-NetTCPConnection -LocalPort 1879 -State Listen -ErrorAction SilentlyContinue; foreach ($x in $c) { $p = Get-Process -Id $x.OwningProcess -ErrorAction SilentlyContinue; if ($p -and $p.Id -gt 4) { Write-Host ('Menghentikan jembatan WhatsApp: ' + $p.ProcessName + ' (PID ' + $p.Id + ')'); Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } }"
for /f "tokens=5" %%P in ('netstat -ano 2^>nul ^| findstr /R /C:":1879 .*LISTENING"') do (
    if not "%%P"=="0" if not "%%P"=="4" taskkill /F /PID %%P >nul 2>nul
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "if (Get-NetTCPConnection -LocalPort 1878 -State Listen -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }" >nul 2>nul
if errorlevel 1 (
    echo Server di port 1878 masih berjalan, coba jalankan stop.bat sebagai Administrator.
) else (
    echo Server ChatgenZ di port 1878 sudah berhenti.
)
timeout /t 2 /nobreak >nul
exit /b
