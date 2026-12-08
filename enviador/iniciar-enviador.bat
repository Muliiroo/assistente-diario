@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Instalando dependencias...
  call npm install
)
if not exist config.json (
  copy config.exemplo.json config.json >nul
  echo Edite enviador\config.json com seus dados e rode novamente.
  notepad config.json
  pause
  exit /b
)
node server.js
pause
