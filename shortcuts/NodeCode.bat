@echo off
REM NodeCode launcher. Starts the installed desktop app.
REM The Start Menu and desktop shortcuts use NodeCode.vbs instead.
start "" "%~dp0..\electron\electron.exe" "%~dp0..\desktop-pkg"
