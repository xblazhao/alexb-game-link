@echo off
cd /d "%~dp0"
curl.exe -fsS http://127.0.0.1:8787/api/config -H "Content-Type: application/json" -d "{}" >nul 2>nul
if not errorlevel 1 (
 start "" http://127.0.0.1:8787
 exit /b
)
if not exist dist\index.html (
 call npm ci
 call npm run build
 if errorlevel 1 exit /b 1
)
start "" http://127.0.0.1:8787
node server.mjs
pause
