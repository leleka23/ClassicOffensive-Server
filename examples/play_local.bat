@echo off
cd /d "%~dp0"
set "IP=%~1"
if not defined IP for /f "delims=" %%i in ('powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4).Where({ $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notlike '*Radmin*' })[0].IPAddress"') do set "IP=%%i"
if not defined IP (
  echo Server IP not detected. In the game console ^(^~^) type: connect ^<server-IP^>:27015
  start "" "%~dp0csgo.exe" -game csco/csgo -language russian -console
) else (
  echo Connecting to %IP%:27015 ...
  start "" "%~dp0csgo.exe" -game csco/csgo -language russian -console +connect %IP%:27015
)
