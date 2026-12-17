@echo off
setlocal
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 18 or newer, then run this file again.
  pause
  exit /b 1
)
REM Use the requested fixed port 2000. Close any older HelpNearby server if it is already running.
set "PORT=2000"
powershell -NoProfile -Command "if (Get-NetTCPConnection -State Listen -LocalPort 2000 -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }"
if errorlevel 1 (
  echo Port 2000 is already in use. Close the other server and run this file again.
  pause
  exit /b 1
)
start "HelpNearby Server" /D "%~dp0" cmd /k "set PORT=%PORT% && node server.js"
timeout /t 3 /nobreak >nul
start "" "http://localhost:%PORT%"
endlocal
