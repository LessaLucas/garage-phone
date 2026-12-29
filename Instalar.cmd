@echo off
setlocal
cd /d "%~dp0"
if /i "%~1"=="verificar" goto verificar
if not "%~1"=="" exit /b 2
title GaragePhone - Instalacao
powershell.exe -NoLogo -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0ferramentas\instalar-windows.ps1" -Rapido -Abrir
set "resultado=%errorlevel%"
if not "%resultado%"=="0" (
  echo.
  echo Consulte a mensagem acima e docs\instalacao-windows.md.
  echo Se o Windows bloqueou um ZIP de confianca, confira Propriedades antes de extrair.
  pause
)
exit /b %resultado%

:verificar
powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "%~dp0ferramentas\instalar-windows.ps1" -Verificar -Json
exit /b %errorlevel%
