@echo off
title Wer fliegt?
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js fehlt: bitte von https://nodejs.org installieren. & pause & exit /b 1)
if not exist node_modules (
  echo Installiere Pakete, einmalig ca. 1 Minute ...
  call npm install || (pause & exit /b 1)
)
start "" /min cmd /c "timeout /t 8 /nobreak >nul && start http://localhost:3000/host"
call npm start
pause
