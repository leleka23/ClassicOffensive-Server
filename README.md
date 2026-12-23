# Classic Offensive — серверный набор (конфиги, плагины, панель)

Здесь собраны только **наработки Андрея** для сервера мода Classic Offensive:
конфиги, плагины SourceMod, наборы карт, веб-панель и документация.
Сам мод (движок CS:GO, контент, карты) в набор **не входит** — его берут отдельно.

## Что это

Classic Offensive (CSCO) — отдельный мод для CS:GO legacy. К CS:SO 2.0 он
отношения не имеет.

В наборе:

| Папка / файл | Что это |
|---|---|
| `server/start.bat` | ручной запуск `srcds.exe` (пишет `740` в `steam_appid.txt`, карта `de_dust2_csco`, порт 27015) |
| `server/csco/csgo/cfg/server.cfg` | настройки сервера: название, LAN, BHOP, боты, hibernation, `rcon_password` (заглушка `CHANGEME`) |
| `server/csco/csgo/cfg/sourcemod/csco_bots.cfg` | настройки плагина ботов |
| `server/csco/csgo/mapcycle*.txt` | 5 наборов ротации карт (классика, arms race, demolition, fun, все) |
| `server/csco/csgo/addons/sourcemod/scripting/csco_bots.sp` | исходник плагина ботов (`!bots`, `sm_botadd` и др.) |
| `server/csco/csgo/addons/sourcemod/scripting/csco_live.sp` | исходник плагина live-радара и камер (`sm_cam_*`) |
| `server/csco/csgo/addons/sourcemod/scripting/csco_loadout.sp` | исходник плагина выбора оружия (`!menu`) |
| `server/csco/csgo/addons/sourcemod/plugins/csco_*.smx` | собранные версии этих плагинов |
| `server/csco/csgo/addons/sourcemod/configs/csco_cameras.txt` | пустой список камер (шапка файла) |
| `server/csco/csgo/resource/valve_russian.txt`, `mod_russian.txt` | русские языковые файлы сервера |
| `panel/` | веб-панель сервера: `server.js` (Node.js, без npm-пакетов), `public/` (HTML/CSS/JS), `config.json`, `start-panel.bat`, `README_RU.txt`, `ARCHITECTURE_RU.md`, `command-desc-ru.json` |
| `examples/play_local.bat` | запуск клиента и подключение к серверу по локальному IP |
| `docs/CLIENT_GUIDE_RU.txt` | заметки по клиенту, звукам, плагинам (из старой сборки) |
| `docs/WEAPONS_LIST_RU.txt` | список оружия мода и команд выдачи |
| `UNLICENSE` | лицензия наработок Андрея (общественное достояние) |
| `LICENSE.md` | лицензии чужих частей |
| `IDEA.md` | идея набора и что можно улучшить |

## Что нужно поставить отдельно

Набор — это «надстройка». Без мода и сервера он не запустится.

1. **Сервер CS:GO legacy (AppID 740)** и **клиент CS:GO (AppID 730)**.
   - Клиент: в Steam свойства Counter-Strike 2 → бета-версия `csgo_legacy`
     (CS:GO 1519).
   - Сервер: SteamCMD `+app_update 740` или готовый сервер из архива мода.
2. **Мод Classic Offensive (CSCO)**: релизы
   <https://github.com/CSCO-dev/ClassicOffensive>.
   Файлы мода кладут в папки `csco\` и `csgo\` (как указано в `gameinfo.txt`).
3. **SourceMod 1.11** и **Metamod:Source 1.11** в `csco\csgo\addons\`.
   В наборе их нет, только три плагина Андрея.
4. **Node.js 18+** — только для веб-панели (npm-пакеты не нужны).
5. **Windows PowerShell 5.1** — встроен в Windows, панель через него управляет
   процессами.

## Как поставить и запустить

1. Возьмите готовый сервер CS:GO + мод CSCO (см. выше). Пусть корень сервера
   будет, например, `C:\CSGO\Classic Offensive Server`.
2. Скопируйте содержимое `server/` в корень сервера (папки `csco/` и
   `start.bat` лягут поверх). Скопируйте `csco/csgo/addons/sourcemod/plugins/*.smx`,
   `scripting/*.sp` и `configs/csco_cameras.txt` в соответствующие папки
   SourceMod.
3. В `csco\csgo\addons\sourcemod\configs\core.cfg` поставьте
   `"FollowCSGOServerGuidelines" "no"` — иначе плагин выбора оружия не выдаёт
   спецоружие CSCO по defindex.
4. В `csco\csgo\cfg\server.cfg` замените `rcon_password "CHANGEME"` на свой пароль.
5. Скопируйте папку `panel/` в корень сервера (рядом с `srcds.exe`).
   В `panel/config.json` замените `"rconPassword": "CHANGEME"` на тот же пароль
   (панель также умеет синхронизировать пароль из `server.cfg` при первом старте).
6. Запустите `panel\start-panel.bat` и откройте <http://127.0.0.1:3080>.
   На вкладке «Сервер» нажмите «Запустить». Или запустите `start.bat` вручную.
   Окно консоли `srcds.exe` не закрывайте.
7. Клиент: запустите `examples\play_local.bat` (положите его рядом с
   `csgo.exe` клиента). Он сам определит локальный IP и выполнит
   `+connect <IP>:27015`. Для другого ПК: `play_local.bat <IP-сервера>`.

Панель слушает только `127.0.0.1` и не имеет своего логина. Не открывайте её
в интернет без пароля и фаервола.

## Что исключено и почему

- **Мод целиком** (движок `srcds.exe`/`csgo.exe`, `bin/`, `platform/`, `csgo/`,
  `csco/` с контентом, VPK, карты, звуки, стандартные конфиги CS:GO/CSCO,
  SourceMod/Metamod). Это чужой контент; берут отдельно из релиза CSCO и Steam.
- **`panel/HANDOFF.md`** — служебная записка о состоянии работы (PID, локальные
  пути). Не для публики.
- **`panel/launch-server.cmd`** — генерируется панелью с абсолютными путями
  конкретного ПК.
- **`panel/public/radars/` и `panel/public/previews/`** — картинки карт
  (контент мода/GameBanana). Без них панель работает: на вкладке «Карты» и
  «Радар» будут заглушки. Свои радары и превью можно положить по описанию в
  `panel/ARCHITECTURE_RU.md`.
- **Логи, бэкапы, дампы, `backup_round*.txt`, `botchatter.db`, `clientprefs-sqlite.sq3`** —
  рабочие данные сервера.
- **`csgo.txt` с добавленными defindex ножей** — файл мода; при обновлении CSCO
  перенесите записи 543–545 вручную (см. `ARCHITECTURE_RU.md`).

## Что вычищено перед публикацией

- RCON-пароль в `panel/config.json`, `server.cfg`, `ARCHITECTURE_RU.md` →
  `CHANGEME`.
- Локальные IP-адреса → `<IP-сервера>`.
- Абсолютные пути к папкам игры на диске D: → `<Сервер>`, `<Клиент>`, `<CSGO>`.
- Личные имена и пути профиля пользователя → заглушки (в наборе не найдены).
- Почта, SteamID, токены, `.env`, cookies, логи — в наборе нет (аккаунтов и
  токенов в исходных файлах не было; `admins.cfg` пустой).

После чистки набор проверен поиском по этим шаблонам — совпадений нет.

## Что не проверено

Набор собран из архива `ClassicOffensive_Server_Client_2026-12-21.zip` и
почищен, но **не запускался** заново после чистки:

- запуск сервера с заглушкой `CHANGEME` (нужен ваш пароль);
- панель без папок `radars/` и `previews/` (проверить вид вкладок «Карты» и
  «Радар»);
- сборка `.sp` файлов не перекомпилировалась (взяты готовые `.smx` из архива);
- работа плагинов, ботов, камер и live-радара на чистой установке не
  перепроверялась;
- установка мода с нуля по `ARCHITECTURE_RU.md` не повторялась.

## Лицензии

- Наработки Андрея (конфиги, плагины `csco_*.sp`/`.smx`, панель, скрипты,
  документация) — **Unlicense**, общественное достояние, см. `UNLICENSE`.
- Чужие части (мод Classic Offensive, CS:GO, SourceMod, Metamod, SourcePawn,
  картинки карт, скрипты CS:GO) — под их собственными лицензиями, см.
  `LICENSE.md`.

## Что нужно от Андрея

- Задать RCON-пароль (в `server.cfg` и `panel/config.json` вместо `CHANGEME`).
- Подтвердить, что `opencode` в поле `author` плагинов — оставить или заменить
  на его имя.
- Решить, добавлять ли в набор радары/превью карт и `csgo.txt` с ножами
  (сейчас исключены как контент мода).
- Проверить набор на своём сервере и, если всё в порядке, публиковать на GitHub.
