@echo off
rem Daily career-ops -> Momentum sync (scheduled task "Momentum career-ops sync", 10:30 AM).
cd /d "%~dp0.."
echo [%date% %time%] sync >> sync.log
"C:\Program Files\nodejs\node.exe" scripts\sync-career-ops.mjs >> sync.log 2>&1
