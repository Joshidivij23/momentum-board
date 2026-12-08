@echo off
rem Double-click to start the Momentum board on http://localhost:4173/ . Keep this window open while you use it.
cd /d "%~dp0"
start "" /b powershell -NoProfile -Command "Start-Sleep 2; Start-Process 'http://localhost:4173/#/postings'"
node server\index.mjs
echo.
echo The server stopped. Copy any error above and send it to Claude.
pause
