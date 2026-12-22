@echo off
cd /d "%~dp0"
curl.exe -fsS http://localhost:18787/api/config -H "Content-Type: application/json" -d "{}" >nul 2>nul
if not errorlevel 1 (
 start "" http://localhost:18787
 exit /b
)
start "AlexB SSH" ssh.exe -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L 127.0.0.1:18443:127.0.0.1:18443 -p 22 root@selfhost.example.invalid
for /L %%i in (1,1,90) do (
 curl.exe -fsS --connect-timeout 2 --connect-to selfhost.example.invalid:18443:127.0.0.1:18443 --cacert client/res/raw/alexb.crt https://selfhost.example.invalid:18443/ >nul 2>nul
 if not errorlevel 1 goto ready
 timeout /t 1 /nobreak >nul
)
exit /b 1
:ready
start "" http://localhost:18787
node release/local-preview.mjs
