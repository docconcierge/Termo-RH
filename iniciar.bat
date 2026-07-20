@echo off
title Gerar Termo - Servidor RH

echo Encerrando processos anteriores na porta 3000...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000 " ^| findstr "LISTENING"') do (
    taskkill /PID %%a /F >nul 2>&1
)
timeout /t 2 /nobreak >nul

echo Iniciando servidor...
cd /d "%~dp0"
node server.js
