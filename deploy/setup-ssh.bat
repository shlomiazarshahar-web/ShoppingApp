@echo off
chcp 65001 >nul
rem One-time setup: authorizes Claude's key (shopping_nas.pub next to this file) on the NAS
rem and lets the NAS user run docker via sudo without a password. Works from any PC.
set "PUBFILE=%~dp0shopping_nas.pub"
set "NASHOST=nas"
if not exist "%PUBFILE%" (
  echo %PUBFILE% not found. Ask Claude to put it back.
  pause
  exit /b 1
)
for /f "usebackq delims=" %%k in ("%PUBFILE%") do set "PUB=%%k"

set "NASUSER="
set /p NASUSER=NAS username [Enter = Shlomi]:
if "%NASUSER%"=="" set "NASUSER=Shlomi"

echo.
echo Type the NAS password when asked, then once more for sudo.
echo.
ssh -t -o StrictHostKeyChecking=accept-new %NASUSER%@%NASHOST% "sh /DATA/AppData/ShoppingDeploy/nas-setup.sh"

echo.
echo Done. Tell Claude in the project.
pause
