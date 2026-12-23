@echo off
cd /d "%~dp0"
rem The server must register with Steam as CS:GO Dedicated Server (740).
rem If it registers as app 730 (the game client), the client refuses to start
rem while the server is running ("Launcher Error").
>steam_appid.txt echo 740
srcds.exe -game csco/csgo -console -tickrate 64 -usercon +game_type 0 +game_mode 0 +map de_dust2_csco +exec server.cfg -port 27015 +sv_pure 0 -insecure +sv_lan 1
