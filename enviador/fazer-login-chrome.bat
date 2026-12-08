@echo off
setlocal
set "CHROME_EXE="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "CHROME_EXE=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined CHROME_EXE if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "CHROME_EXE=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined CHROME_EXE if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "CHROME_EXE=%LocalAppData%\Google\Chrome\Application\chrome.exe"

if not defined CHROME_EXE (
  echo Google Chrome nao encontrado. Verifique se a instalacao concluiu.
  pause
  exit /b 1
)

echo Abrindo Google Chrome com o perfil do enviador...
echo Faca login no Google/LinkedIn/Gupy/Solides e depois feche o navegador.
start "" "%CHROME_EXE%" --user-data-dir="%~dp0perfil-chrome" --no-first-run "https://accounts.google.com"
