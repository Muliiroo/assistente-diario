@echo off
chcp 65001 >nul
title Meu Dia - Assistente Pessoal Antigravity
start "" http://127.0.0.1:3847/
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
pause
