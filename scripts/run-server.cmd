@echo off
rem Keeps the Momentum board server running, restarting it 10 s after it stops.
rem Started hidden at login by the scheduled task "Momentum board server". Log: server.log. Doesn't build dist/.
cd /d "%~dp0.."
:loop
echo [%date% %time%] starting >> server.log
"C:\Program Files\nodejs\node.exe" server\index.mjs >> server.log 2>&1
echo [%date% %time%] stopped, code %errorlevel% >> server.log
ping -n 11 127.0.0.1 >nul
goto loop
