@echo off
cd /d "%~dp0"
curl.exe -fsS http://localhost:18788/api/config -H "Content-Type: application/json" -d "{}" >nul 2>nul
if errorlevel 1 (
 start "AlexB" node release/public-preview.mjs
 timeout /t 1 /nobreak >nul
)
start "" http://localhost:18788/admin
