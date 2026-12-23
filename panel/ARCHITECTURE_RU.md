# Classic Offensive — установка, запуск, настройка, панель и перенос

Практическое руководство по сборке Classic Offensive: как установить игру и сервер,
откуда берутся зависимости, как запускать, обновлять и настраивать сервер, как
пользоваться веб-панелью и как перенести всё на другой компьютер.

## Состав сборки

| Что | Папка | Размер | Назначение |
|---|---|---|---|
| Клиент | `<Клиент>` | ~19,4 ГБ | Игра для игроков (CS:GO legacy 1519 + мод CSCO, все 76 карт) |
| Сервер | `<Сервер>` | ~45 ГБ на диске; переносимый набор ~20 ГБ | `srcds.exe` + мод CSCO + SourceMod + панель |
| Панель | `<Сервер>\panel` | < 30 МБ | Веб-управление сервером, `http://127.0.0.1:3080` |
| Архив | `<архив с модом>` | ~39,4 ГБ | Переносимый сервер + клиент (ZIP без сжатия) |

Документ состоит из двух частей:
- **Часть I (разделы 1–7)** — зависимости, установка игры и сервера, запуск,
  настройка, обновления, архив и перенос.
- **Часть II (разделы 8–23)** — техническое устройство панели: backend, API,
  форматы данных, плагины, что можно и нельзя перемещать.

Актуальное состояние на 21.12.2026:
- Панель: `http://127.0.0.1:3080` (Node.js v26.8.1, `node server.js`).
- Игровой сервер `srcds.exe`: остановлен.
- Последние live-данные радара: `de_dust2_csco`, 10 ботов.
- Камеры: пусто (`csco_cameras.txt` содержит только шапку).
- Адрес подключения панель показывает на вкладке «Сервер» (сейчас
  `<IP-сервера>:27015`; IP может меняться, поэтому не вписывайте его жёстко).

---

## Часть I. Установка, запуск, обновления и перенос

## 1. Зависимости и требования

| Компонент | Требование | Где взять / примечание |
|---|---|---|
| ОС | Windows 10/11 x64 | `srcds.exe` и клиент — 32-битные приложения, работают на x64 |
| Место на диске | ~45 ГБ под сервер (или ~20 ГБ под переносимый набор), ~20 ГБ под клиент, ~40 ГБ под распаковку архива | Архив хранится отдельно от распакованных папок |
| Steam | Установлен и запущен; аккаунт с CS:GO (AppID 730) для клиента | Сервер логинится в Steam как Game Server (AppID 740) |
| Node.js | 18 или новее (проверено на v26.8.1) | Нужен только панели. npm-пакеты не требуются: `server.js` использует встроенные модули |
| Windows PowerShell 5.1 | Встроен в Windows | Панель через него запускает/останавливает `srcds.exe` и ищет процессы |
| SourceMod 1.11 | Уже в комплекте: `csco\csgo\addons\sourcemod` (1.11.0.6970) | Отдельно ставить не нужно |
| Metamod:Source 1.11 | Уже в комплекте: `csco\csgo\addons\metamod` (1.11.0-dev+1163), `metamod.vdf` | Отдельно ставить не нужно |
| `spcomp.exe` | Уже в комплекте: `addons\sourcemod\scripting\spcomp.exe` | Нужен только для перекомпиляции `.sp` |
| Браузер | Chrome / Edge / Firefox | Для панели `http://127.0.0.1:3080` |
| ffmpeg | Необязательно | Только для миниатюр карт `panel\public\previews\thumbs` |

Порты и сеть:

| Порт / протокол | Назначение | Доступ |
|---|---|---|
| `27015/UDP` | Игровой сервер `srcds.exe` | LAN; для игры через интернет пробросить на роутере |
| `27015/TCP` | Source RCON (`status`, `quit`, `sm_cam_*` и т.д.) | Локально; снаружи не открывать |
| `3080/TCP` | Веб-панель | Только `127.0.0.1` (localhost); авторизации нет |

Проверка зависимостей:

```powershell
node -v                                  # v18+ (сейчас v26.8.1)
Test-Path "C:\Program Files (x86)\Steam\steam.exe"
Get-Process srcds,node -ErrorAction SilentlyContinue
```

---

## 2. Установка игры (клиент)

### Вариант A — готовый клиент из архива (рекомендуется)

1. Распакуйте из архива папку `Classic Offensive` в `<CSGO>\` (или в другую
   папку без символов `&`, `%`, `!` в пути).
2. Запустите Steam и войдите в аккаунт с CS:GO (AppID 730).
3. Убедитесь, что сервер запущен (раздел 4), и запустите `play_local.bat`: скрипт
   определит локальный IP этого ПК и запустит
   `csgo.exe -game csco/csgo -language russian -console +connect <IP>:27015`.
4. Если сервер на другом ПК, передайте скрипту адрес сервера:
   ```bat
   play_local.bat <IP-сервера>
   ```
   или в консоли игры (клавиша `~`): `connect <IP-сервера>:27015`.
   Актуальный адрес показан в панели на вкладке «Сервер» (поле «Подключение»).

В клиенте уже есть русский язык (`resource\valve_russian.txt`,
`resource\mod_russian.txt`), все 76 карт сервера (`csco\csgo\maps` — 37,
`csgo\maps` — 39, плюс overviews в `resource\overviews`) и русские звуки
радио/ботов.

### Вариант B — установка с нуля

1. В Steam откройте свойства **Counter-Strike 2** → «Бета-версии» → выберите
   ветку `csgo_legacy` (Legacy CS:GO), установите/обновите её. Это CS:GO 1519
   (`steam.inf`: `PatchVersion=30.00.0.0`, `VersionDate=Sep 30 2022`).
2. Скопируйте папку установленной игры в `<Клиент>`
   (`csgo.exe`, `bin\`, `platform\`, `csgo\`).
3. Скачайте релиз мода Classic Offensive из официального репозитория
   `https://github.com/CSCO-dev/ClassicOffensive` (манифест обновлений прописан
   в `gameinfo.txt`) и распакуйте файлы мода в папку игры: `csco\` (мод) и `csgo\`
   (ресурсы мода; `csgo\vpks\csgo_*.vpk` — базовые ресурсы, на которые ссылается
   `gameinfo.txt`).
4. Проверьте структуру:
   ```text
   Classic Offensive\
   ├─ csgo.exe, bin\, platform\, csgo\
   └─ csco\csgo\gameinfo.txt, vpks\, maps\, cfg\, scripts\, sound\, resource\
   ```
   `steam_appid.txt` в папке клиента должен содержать `730`.
5. Создайте (или скопируйте из архива) `play_local.bat` и запускайте игру только
   через него: `-game csco/csgo` подключает мод, `-language russian` — русский
   язык. Не запускайте CS2/CS:GO из библиотеки Steam без этих параметров.

### Подключение к серверу

- В локальной сети подключайтесь по **сетевому IP сервера**, а не по `127.0.0.1`:
  при `sv_lan 1` сервер слушает LAN-интерфейс и не отвечает на localhost.
- На том же ПК используйте `play_local.bat` (сам подставляет текущий IP).
- Другим игрокам: `connect <IP-сервера>:27015` в консоли игры (`~`).
- Через Radmin VPN указывайте Radmin-адрес сервера (если он включён).
- Если карта не загружается, проверьте, что её `.bsp` и `.nav` есть в клиенте
  (в синхронизированном клиенте есть все 76 карт).

---

## 3. Установка сервера

### Вариант A — готовый сервер из архива (рекомендуется)

1. Распакуйте `Classic Offensive Server` в `<CSGO>\` (путь без `&`, `%`, `!`).
   Структура должна остаться такой: `srcds.exe`, `csco\`, `csgo\`, `panel\` —
   на одном уровне.
2. Установите Node.js 18+ (если ещё нет): https://nodejs.org/ , проверка: `node -v`.
3. Запустите `panel\start-panel.bat`, откройте `http://127.0.0.1:3080`.
4. Запустите сервер кнопкой «Запустить» на вкладке «Сервер» (или дважды щёлкните
   `start.bat` в корне сервера). Дождитесь `Host_NewGame on map` в консоли — обычно
   10–20 секунд.
5. Проверьте: на вкладке «Сервер» 10 ботов и `rconOk: true`, вкладка «Радар»
   обновляется. При запросе брандмауэра разрешите `srcds.exe` частные сети.

Правила брандмауэра (PowerShell от администратора):

```powershell
New-NetFirewallRule -DisplayName "Classic Offensive UDP 27015" -Direction Inbound -Protocol UDP -LocalPort 27015 -Action Allow -Profile Private
New-NetFirewallRule -DisplayName "Classic Offensive RCON TCP 27015" -Direction Inbound -Protocol TCP -LocalPort 27015 -Action Allow -Profile Private
```

`start.bat` перед запуском пишет `740` в `steam_appid.txt`: сервер должен
регистрироваться в Steam как CS:GO Dedicated Server (AppID 740), иначе клиент при
запущенном сервере получает «Launcher Error». Панель делает то же самое.

### Вариант B — сборка с нуля

1. Получите CS:GO Dedicated Server (AppID 740) через SteamCMD:
   ```text
   steamcmd +login anonymous +app_update 740 validate +quit
   ```
   (если Valve всё ещё отдаёт legacy-выделенный сервер; готовый архив надёжнее).
2. Добавьте файлы CSCO для сервера: папку `csco\` и базовые ресурсы
   `csgo\vpks\csgo_*.vpk` (как в клиенте), карты — в `csco\csgo\maps` и `csgo\maps`.
3. Установите SourceMod 1.11 + Metamod:Source 1.11 в `csco\csgo\addons\`
   (в архиве уже установлены и настроены).
4. Скопируйте `panel\` из архива в корень сервера (рядом с `srcds.exe`).
5. Создайте `start.bat` (или запускайте сервер из панели):
   ```bat
   @echo off
   cd /d "%~dp0"
   >steam_appid.txt echo 740
   srcds.exe -game csco/csgo -console -tickrate 64 -usercon +game_type 0 +game_mode 0 +map de_dust2_csco +exec server.cfg -port 27015 +sv_pure 0 -insecure +sv_lan 1
   ```
6. Проверьте `csco\csgo\cfg\server.cfg`: `rcon_password` должен совпадать с
   `panel\config.json` (`rconPassword`), иначе RCON в панели не заработает.

### Почему в архиве нет `pak01_*.vpk`

В исходной папке сервера лежали 205 файлов `csgo\pak01_*.vpk` (23,7 ГБ) — исходные
ресурсы CS:GO legacy. Те же ресурсы уже есть в `csgo\vpks\csgo_*.vpk` (7,68 ГБ;
совпадают с клиентскими). Проверено: если убрать `pak01_dir.vpk` (движок перестаёт
монтировать весь набор `pak01`), сервер запускается, загружает `de_dust2_csco`,
держит 10 ботов, RCON отвечает. Поэтому в переносимый архив не включены
`pak01_*.vpk`, а также необязательные `pakxv_audiochinese_*` (0,86 ГБ) и
`pakxv_perfectworld_*` (0,39 ГБ). На рабочем диске они остались; при желании их
можно удалить.

### Игра через интернет (необязательно)

По умолчанию сервер работает только в LAN (`sv_lan 1`, `-insecure`, без Steam
Game Server Token). Для игры через интернет:

1. Получите Steam Game Server Token:
   https://steamcommunity.com/dev/managegameservers (AppID 730/740).
2. В `server.cfg` замените `sv_lan 1` на `sv_lan 0`.
3. В панели: «Настройки» → «Доп. аргументы» добавьте `+sv_setsteamaccount <ТОКЕН>`
   (и при необходимости `+sv_lan 0`).
4. Перезапустите сервер, пробросьте `27015/UDP` на роутере на IP этого ПК.
5. Сообщите игрокам внешний IP:27015; подключаются так же:
   `connect <внешний-IP>:27015`.

---

## 4. Запуск и ежедневное использование

Порядок:

1. Запустите панель: `<Сервер>\panel\start-panel.bat`
   (окно можно свернуть). Откройте `http://127.0.0.1:3080`.
2. На вкладке «Сервер» нажмите «Запустить». Откроется отдельное окно консоли
   `srcds.exe` — **его нельзя закрывать**, и оно должно быть настоящим окном
   консоли (не скрытым и не с перенаправленным вводом-выводом), иначе получите
   `CTextConsoleWin32::GetLine: !GetNumberOfConsoleInputEvents`.
3. Дождитесь `Host_NewGame on map`. На пустом сервере сразу заходят 10 ботов
   (`bot_join_after_player 0`, `sv_hibernate_when_empty 0`), поэтому live-радар
   обновляется даже без людей.
4. Запустите клиент через `play_local.bat` (или подключитесь вручную).
5. Остановка: кнопка «Остановить» в панели (RCON `quit`, при необходимости
   `taskkill` только процессов `srcds.exe` с `-game csco/csgo`). Можно закрыть окно
   консоли сервера, но панель предпочтительнее.

Особенности:

- `start.bat` использует фиксированные аргументы (карта `de_dust2_csco`, порт
  27015, tickrate 64, `server.cfg`). Панель формирует аргументы из
  `panel\config.json` (карта, ротация, режим, tickrate, `extraArgs`) и пересоздаёт
  `launch-server.cmd` при каждом старте — путь к серверу менять не нужно.
- Смена карты/режима на лету — через панель (вкладки «Карты», «Режимы», «Сервер»),
  а не закрытием консоли.
- Если сервер запущен через `start.bat`, панель всё равно видит его через RCON
  (`findHost()` перебирает `127.0.0.1` и локальные IPv4) и может им управлять.
- Смена IP: панель показывает актуальный адрес на вкладке «Сервер»; `play_local.bat`
  сам определяет локальный IP. Друзьям сообщайте новый адрес.

---

## 5. Настройка сервера

### Где что менять

| Что | Файл / место | Применение |
|---|---|---|
| Название, RCON-пароль, LAN, bhop, боты, hibernation, таймеры | `csco\csgo\cfg\server.cfg` | перезапуск сервера или RCON `exec server.cfg` |
| Порт, tickrate, карта, ротация, режим, лимит игроков, доп. аргументы | `panel\config.json` / вкладка «Настройки» панели | при следующем запуске сервера |
| Быстрые настройки (friendly fire, сложность/количество ботов, деньги) | вкладка «Сервер» панели | сразу по RCON |
| Наборы карт | `csco\csgo\mapcycle*.txt` | при смене карты / перезапуске |
| Режимы и скрытые режимы | вкладка «Режимы» (`game_type`, `game_mode`, `sv_skirmish_id`) | при смене режима / перезапуске |
| Админы | `addons\sourcemod\configs\admins.cfg` / вкладка «Админы» | `sm_reloadadmins` (панель делает сама) |
| Плагины | `addons\sourcemod\plugins\`, `plugins\disabled\` / вкладка «Плагины» | сразу (перенос файла) |
| Настройки плагина ботов | `csco\csgo\cfg\sourcemod\csco_bots.cfg`, `sm_csco_bots_*` | сразу / `sm plugins reload` |
| Карты | `csco\csgo\maps`, `csgo\maps` | после обновления списка в панели |
| Камеры | `addons\sourcemod\configs\csco_cameras.txt` или `sm_cam_*` | сразу |

### `server.cfg` (текущие значения)

```cfg
hostname "Classic Offensive LAN Server"
sv_lan 1
mp_timelimit 30
mp_roundtime 5
mp_freezetime 6
mp_warmuptime 30
mp_autokick 0            // не кикать за простой (AFK)

sv_enablebunnyhopping 1  // BHOP: не режем скорость в прыжке
sv_autobunnyhopping 1    // авто-прыжок по удержанию пробела
sv_staminamax 0
sv_staminajumpcost 0
sv_staminalandcost 0
sv_air_max_wishspeed 30
sv_airaccelerate 12

rcon_password "..."      // должен совпадать с panel\config.json

bot_join_after_player 0  // боты заходят сразу, не ожидая игрока
sv_hibernate_when_empty 0 // сервер не засыпает пустым (live-радар не замирает)
```

- `rcon_password` хранится открытым текстом в `server.cfg` и `config.json`; не
  публикуйте папку сервера. Панель синхронизирует оба файла при сохранении
  «Настроек»; после смены пароля перезапустите `srcds`.
- `"FollowCSGOServerGuidelines" "no"` в
  `csco\csgo\addons\sourcemod\configs\core.cfg` обязателен для выдачи спецоружия
  CSCO по defindex (`csco_loadout.smx`: Zeus 520, миномёт TF2 401, ножи 543–545).
  При `yes` SourceMod блокирует установку defindex и спецоружие не выдаётся.
- Боты: плагин `csco_bots` по умолчанию держит 10 ботов (`sm_csco_bots_count 10`,
  `sm_csco_bots_fill 1`). Команды: `sm_botquota 0` (выключить; пустой сервер
  сможет засыпать), `sm_botmode fill|normal`, `sm_botdifficulty 0..3`,
  `sm_botadd`, `sm_botkick`, `sm_botkickall`, `sm_botstatus`; в игре — `!bots`.
- Быстрый ползунок `quick.botQuota` в панели лучше не трогать: плагин сам
  управляет `bot_quota`, надёжнее `sm_botquota`.

### Наборы карт и режимы

- `mapcycle.txt` — классика и заложники (29 карт; по умолчанию);
- `mapcycle_armsrace.txt` — arms race, deathmatch, aim, awp, fy (18);
- `mapcycle_demolition.txt` — demolition (9);
- `mapcycle_fun.txt` — fun/aim/awp (16);
- `mapcycle_all.txt` — все игровые карты (68).

Режим выбирается на вкладке «Режимы»; панель сама переключает `mapcyclefile` под
режим. Скрытые режимы (`sv_skirmish_id`): 0 обычный, 3 Flying Scoutsman,
12 Retakes, 21 One in the Chamber, 22 Classic Condition Zero, 23 Zombie Mod,
24 Beta Arsenal, 25 Instagib.

### Лоадаут

- Меню в игре: `!menu` / `!оружие` / `!лоадаут`; в консоли `sm_loadout`;
  сброс — `sm_resetloadout`.
- Плагин `csco_loadout.smx` (исходник `scripting\csco_loadout.sp`) выдаёт основное
  оружие, пистолет, нож, спецоружие, броню и гранаты; выбор хранится в clientprefs.
- Список всего оружия и команд выдачи: `<Клиент>\WEAPONS_LIST_RU.txt`.

---

## 6. Обновления

### Что обновляется и что сохранять

| Что | Откуда | Что сохранить перед обновлением |
|---|---|---|
| CS:GO legacy (клиент/сервер) | Steam Beta `csgo_legacy`, версия 1519 | Папки `csco`, `panel`, плагины и конфиги; после обновления Steam заново наложить CSCO |
| Мод CSCO (клиент и сервер) | Релизы `CSCO-dev/ClassicOffensive` (GitHub), манифест в `gameinfo.txt` | `csco\csgo\cfg\server.cfg`, `addons\sourcemod\configs` (`core.cfg`, `admins.cfg`, `csco_cameras.txt`), `plugins` (самописные `.smx`), `scripting` (`.sp`), `cfg\sourcemod`, `data`, `mapcycle*.txt`, свои карты и звуки |
| Панель | `panel\server.js`, `panel\public\` | `panel\config.json`, `panel\backups`, `panel\HANDOFF.md`, документация |
| SourceMod / Metamod | sourcemod.net / metamodsource.net | `addons\sourcemod\configs`, `data`, `plugins`, `scripting`; после обновления перекомпилировать самописные `.sp` |
| Плагины CSCO | `csco_live.sp`, `csco_bots.sp`, `csco_loadout.sp` | Исходники; сборка `spcomp.exe` |

### Порядок обновления мода CSCO

1. Остановите сервер (панель → «Остановить»), закройте клиент.
2. Сделайте резервные копии:
   ```powershell
   Copy-Item "<Сервер>\csco" "<CSGO>\_backup_csco_server" -Recurse
   Copy-Item "<Клиент>\csco" "<CSGO>\_backup_csco_client" -Recurse
   Copy-Item "<Сервер>\panel" "<CSGO>\_backup_panel" -Recurse
   ```
3. Клиент: распакуйте новый релиз CSCO в `<Клиент>`, заменив
   `csco\` и обновлённые файлы `csgo\` (сохраните `play_local.bat`, свой
   `csgo\cfg\config.cfg` и карты). Сервер: замените `csco\` аналогично.
4. Верните/проверьте свои изменения, если релиз их перезаписал:
   - `scripts\items\csco\csgo.txt` (клиент и сервер): defindex **543** — нож CS:GO (CT),
     **544** — золотой нож, **545** — нож CS:GO (T). Без них пункты меню ножей
     CS:GO не будут выдавать оружие.
   - `addons\sourcemod\configs\core.cfg`: `"FollowCSGOServerGuidelines" "no"`.
   - `addons\sourcemod\plugins`: `csco_live.smx`, `csco_bots.smx`, `csco_loadout.smx`
     (и их `.sp` в `scripting`), если релиз их не содержит.
   - `addons\sourcemod\configs\csco_cameras.txt`, `cfg\sourcemod\csco_bots.cfg`,
     `cfg\server.cfg` (bhop, боты, hibernation, `mp_autokick 0`), `mapcycle*.txt`.
   - Звуки: `sound\radio_csco\` (20 русских радиокоманд игрока),
     `sound\radio\bot\Reallite\` (543 WAV) и `botchatter.db` (русская болтовня
     ботов) — в клиенте и на сервере.
   - `resource\valve_russian.txt`, `resource\mod_russian.txt` (клиент и сервер).
   - Карты: 20 карт с GameBanana в `csco\csgo\maps` (+ `.nav`/`.txt`/`.kv`),
     39 базовых карт в `csgo\maps`; клиент синхронизирован с сервером (76 карт).
   - `panel\public\previews` (76+76) и `panel\public\radars` (57 + `manifest.json`).
5. Пересборка плагинов при необходимости:
   ```powershell
   cd "<Сервер>\csco\csgo\addons\sourcemod\scripting"
   .\spcomp.exe csco_live.sp    -o ..\plugins\csco_live.smx    -i include
   .\spcomp.exe csco_bots.sp    -o ..\plugins\csco_bots.smx    -i include
   .\spcomp.exe csco_loadout.sp -o ..\plugins\csco_loadout.smx -i include
   ```
   На работающем сервере: `sm plugins reload csco_live` (и т.д.) или перезапуск.
6. Запустите сервер и проверьте:
   - `sm plugins list` — 20 плагинов, ошибок загрузки нет;
   - `sm_live_status` и вкладка «Радар» — live-данные обновляются;
   - `!menu` → «Спец. оружие CSCO» / «Нож» — выдача работает;
   - клиент заходит, русский язык и звуки на месте;
   - версия мода видна в `csco\csgo\version.res` (`version_timestamp`) и на вкладке
     «Диагностика» панели (версия игры/SourceMod).

### Обновление панели

1. Сохраните `panel\config.json` и `panel\backups`.
2. Замените `panel\server.js`, `panel\public\` и документацию из новой версии.
3. Перезапустите панель:
   ```powershell
   $p = (Get-NetTCPConnection -LocalPort 3080 -State Listen).OwningProcess
   Stop-Process -Id $p -Force
   Start-Process node.exe -ArgumentList "server.js" -WorkingDirectory "<Сервер>\panel" -WindowStyle Hidden
   ```
   Изменения в `public\*` подхватываются обновлением страницы (`Ctrl+F5`),
   `server.js` требует перезапуска. Старая версия для отката:
   `panel\_backup_panel_original` (в архив не включена, есть на рабочем диске).

### Обновление CS:GO / Steam

- Не обновляйте CS:GO до CS2: сборка работает на legacy-ветке `csgo_legacy`
  (1519). Если Steam обновил файлы игры — заново наложите CSCO.
- Сервер не запускайте `app_update 740 validate` поверх настроенной папки без
  бэкапа: проверка может перезаписать `csgo\`. Мод лежит в `csco\` и не затрагивается.
- Перед любым крупным обновлением делайте копии `csco` и `panel`.

---

## 7. Архив и перенос

### Готовый архив

- Файл: `<архив с модом>`
- Формат: ZIP без сжатия (Store), ~39,4 ГБ; две папки верхнего уровня:
  - `Classic Offensive Server\` (~19,9 ГБ) — портативный сервер;
  - `Classic Offensive\` (~19,4 ГБ) — клиент со всеми 76 картами.
- Почему без сжатия: VPK-файлы уже сжаты, повторное сжатие только замедляет
  упаковку и распаковку. Для распаковки нужно ~40 ГБ свободного места.

Состав сервера в архиве:

- `srcds.exe`, `bin\`, `platform\`, `steam_appid.txt`, `start.bat`;
- `csgo\` — базовые ресурсы (`csgo\vpks\csgo_*.vpk`), 39 карт (`csgo\maps`),
  overviews, конфиги; без `pak01_*` и необязательных языковых пакетов;
- `csco\` — мод CSCO, SourceMod 1.11 + Metamod 1.11, плагины, карты, звуки,
  скрипты, `vpks\`;
- `panel\` — панель, `config.json`, превью, радары, `README_RU.txt`,
  `ARCHITECTURE_RU.md`, `HANDOFF.md`, `command-desc-ru.json`, `start-panel.bat`.

Состав клиента в архиве:

- `csgo.exe`, `bin\`, `platform\`, `csgo\` (ресурсы CSCO, 39 базовых карт,
  overviews), `csco\` (мод, 37 карт, звуки, скрипты, конфиги);
- `play_local.bat` — исправлен автозапуск: теперь действительно подключается
  (`+connect <IP>:27015`) и принимает IP сервера аргументом:
  `play_local.bat <IP-сервера>`;
- `README_RU.txt`, `WEAPONS_LIST_RU.txt`.

Что исключено из архива и почему:

| Исключено | Размер | Причина |
|---|---|---|
| `Server\csgo\pak01_*.vpk` (205 файлов) | 23,7 ГБ | Дублируют `csgo\vpks\csgo_*.vpk`; сервер без них проверен |
| `Server\csgo\pakxv_audiochinese_*` | 0,86 ГБ | Китайская озвучка, не нужна |
| `Server\csgo\pakxv_perfectworld_*` | 0,39 ГБ | Ресурсы Perfect World, не нужны |
| `Server\dumps\*`, `Client\dumps\*` | — | Дампы падений |
| `Server\test_server*.log`, `Server\csco\csgo\console.log`, `addons\sourcemod\logs\*` | < 1 МБ | Логи, создаются заново |
| `Server\panel\backups\*` | < 1 МБ | Старые бэкапы; панель создаст новые |
| `Server\panel\_backup_panel_original\*` | 0,09 МБ | Старая версия панели (остаётся на рабочем диске) |
| `Client\handoff.md` | < 10 КБ | Служебный файл состояния работы |

### Развёртывание на другом компьютере

1. Установите Node.js 18+ и Steam (войдите в аккаунт с CS:GO).
2. Распакуйте архив в `<CSGO>\` (пути без `&`, `%`, `!`).
3. Откройте порт `27015/UDP` в брандмауэре (команды в разделе 3).
4. Запустите сервер: `Classic Offensive Server\panel\start-panel.bat` →
   `http://127.0.0.1:3080` → «Сервер» → «Запустить». Либо `start.bat`.
5. Убедитесь, что на вкладке «Сервер» 10 ботов и `rconOk: true`, «Радар» обновляется.
6. Клиент на этом же ПК: `Classic Offensive\play_local.bat`.
   Клиент на другом ПК: `play_local.bat <IP-сервера>` или
   `connect <IP-сервера>:27015`.
7. Если Windows запросила разрешение брандмауэра для `srcds.exe` — разрешите
   частные сети.

Если переносится только сервер или только клиент — распакуйте только нужную
папку; структура внутри неё самодостаточна. RCON-пароль (сейчас `CHANGEME` в
`config.json` и `server.cfg`) менять не обязательно; при смене синхронизируйте оба
файла и перезапустите сервер.

### Проверка архива и пересборка

Посмотреть содержимое без распаковки:

```powershell
tar.exe -tf "<архив с модом>" | Select-Object -First 20
```

Пересобрать архив вручную (тот же набор исключений):

```powershell
tar.exe -a -cf "<архив с модом>" --options zip:compression=store `
  -C "<CSGO>" `
  --exclude "Classic Offensive Server/csgo/pak01_*" `
  --exclude "Classic Offensive Server/csgo/pakxv_audiochinese*" `
  --exclude "Classic Offensive Server/csgo/pakxv_perfectworld*" `
  --exclude "Classic Offensive Server/dumps/*" `
  --exclude "Classic Offensive Server/test_server*.log" `
  --exclude "Classic Offensive Server/csco/csgo/console.log" `
  --exclude "Classic Offensive Server/csco/csgo/addons/sourcemod/logs/*" `
  --exclude "Classic Offensive Server/panel/backups/*" `
  --exclude "Classic Offensive Server/panel/_backup_panel_original/*" `
  --exclude "Classic Offensive/handoff.md" `
  --exclude "Classic Offensive/dumps/*" `
  "Classic Offensive Server" "Classic Offensive"
```

Проверка целостности после записи (читает весь архив, несколько минут):

```powershell
py -c "import zipfile; z=zipfile.ZipFile(r'<архив с модом>'); print(len(z.infolist()), 'entries'); print('bad:', z.testzip())"
```

---

## Часть II. Устройство веб-панели

## 8. Кратко

- Панель — это один Node.js-скрипт `panel/server.js` + статика в `panel/public`.
- **Нет npm-зависимостей и сборки**: используются только встроенные модули Node
  (`http`, `fs`, `path`, `net`, `os`, `crypto`, `child_process`). Нужен Node.js 18+.
- UI — обычные `index.html`, `app.js`, `style.css` (без фреймворков и бандлеров).
- Панель работает с локальными файлами сервера и управляет `srcds.exe` через:
  - RCON (TCP, пароль из `config.json`, команды `status`, `kickid`, `changelevel`,
    `sm_cam_*` и т.д.);
  - запуск/остановку процесса `srcds.exe`;
  - чтение/запись конфигов, плагинов, карт, логов, бэкапов.
- Панель по умолчанию слушает только `127.0.0.1:3080`. Логина у панели нет.
- Главная зависимость от структуры: `panel/` должен лежать **рядом** с `srcds.exe`,
  `csco/` и `csgo/`, потому что корень сервера вычисляется как
  `path.resolve(__dirname, '..')`.

---

## 9. Запуск и остановка панели

### Обычный запуск

`panel/start-panel.bat`:

```bat
@echo off
cd /d "%~dp0"
title Classic Offensive - panel
node server.js
pause
```

Открой `http://127.0.0.1:3080`.

### Запуск без окна консоли

```powershell
Start-Process -FilePath "node.exe" -ArgumentList "server.js" `
  -WorkingDirectory "<Сервер>\panel" -WindowStyle Hidden
```

### Перезапуск после правки `server.js`

Изменения в `public/*` (HTML/CSS/JS) подхватываются обычным обновлением страницы.
Изменения в `server.js` требуют перезапуска процесса панели:

```powershell
$pid3080 = (Get-NetTCPConnection -LocalPort 3080 -State Listen).OwningProcess
Stop-Process -Id $pid3080 -Force
Start-Process -FilePath "node.exe" -ArgumentList "server.js" `
  -WorkingDirectory "<Сервер>\panel" -WindowStyle Hidden
```

### Другой порт/адрес панели

Переменные окружения:

```powershell
$env:PANEL_PORT = 3081
$env:PANEL_HOST = "127.0.0.1"
node server.js
```

`PANEL_PORT` по умолчанию `3080`, `PANEL_HOST` — `127.0.0.1`.

> Не ставь `PANEL_HOST=0.0.0.0` без пароля/фаервола: у панели нет авторизации,
> и она умеет запускать процессы и править файлы сервера.

---

## 10. Структура каталогов

```text
<Сервер>\
├─ srcds.exe                     # игровой сервер (обязателен рядом с panel)
├─ start.bat                     # ручной запуск сервера (пишет 740 в steam_appid.txt)
├─ steam_appid.txt               # панель и start.bat пишут сюда 740 при старте сервера
├─ csco\csgo\                    # мод Classic Offensive (запускается с -game csco/csgo)
│  ├─ cfg\
│  │  ├─ server.cfg              # hostname, sv_lan, BHOP, rcon_password, боты, hibernation
│  │  ├─ mapcycle.txt            # классика/заложники (29 карт)
│  │  ├─ mapcycle_armsrace.txt   # arms race/dm/aim/awp/fy (18)
│  │  ├─ mapcycle_demolition.txt # demolition (9)
│  │  ├─ mapcycle_fun.txt        # fun/aim/awp (16)
│  │  └─ mapcycle_all.txt        # все игровые карты (68)
│  ├─ vpks\                      # ресурсы мода: csco_*.vpk
│  ├─ maps\                      # карты мода и скачанные (37 .bsp)
│  ├─ resource\overviews\        # overview мода (.txt + _radar.dds)
│  ├─ console.log                # лог консоли srcds (-condebug), его читает панель
│  └─ addons\sourcemod\
│     ├─ plugins\                # включённые .smx
│     │  └─ disabled\            # выключенные .smx (сюда переносит панель)
│     ├─ scripting\              # исходники .sp, spcomp.exe, include\
│     ├─ configs\
│     │  ├─ admins.cfg           # редактор админов
│     │  └─ csco_cameras.txt     # камеры: map;id;name;x;y;z;pitch;yaw
│     ├─ data\
│     │  └─ csco_live.json       # live-данные радара от плагина csco_live
│     └─ logs\                   # LYYYYMMDD.log, errors_*.log
├─ csgo\                         # базовая CS:GO (монтируется через gameinfo.txt)
│  ├─ vpks\                      # базовые ресурсы: csgo_*.vpk (7,68 ГБ; в архив входят)
│  ├─ pak01_*.vpk                # исходные ресурсы CS:GO (23,7 ГБ; НЕ входят в архив, не нужны)
│  ├─ pakxv_*.vpk                # языковые пакеты (chinese/perfectworld не входят в архив)
│  ├─ maps\                      # стандартные карты (39 .bsp + .nav/.txt/.jpg)
│  ├─ resource\overviews\        # исходные overview (.txt + _radar.dds)
│  └─ steam.inf                  # версия игры для вкладки «Диагностика»
└─ panel\
   ├─ server.js                  # весь backend (HTTP + API + RCON + процессы)
   ├─ config.json                # настройки панели/сервера (порт, RCON, карта и т.д.)
   ├─ launch-server.cmd          # генерируется заново при каждом старте srcds
   ├─ start-panel.bat            # запуск панели
   ├─ README_RU.txt              # пользовательская инструкция
   ├─ ARCHITECTURE_RU.md         # этот файл
   ├─ HANDOFF.md                 # краткое состояние работы
   ├─ command-desc-ru.json       # русские описания команд для вкладки «Команды»
   ├─ backups\                   # .bak-файлы + index.json (до 20 на источник)
   ├─ _backup_panel_original\    # старая версия панели до переделки
   └─ public\
      ├─ index.html              # вся разметка вкладок и форм
      ├─ app.js                  # вся логика UI (fetch /api/*, опрос, рендер)
      ├─ style.css               # тёмная тема, адаптив, стили радара
      ├─ previews\               # 76 исходных превью карт
      │  └─ thumbs\              # 76 миниатюр 480x270
      └─ radars\                 # 57 jpg-радаров + manifest.json
```

---

## 11. Как устроен backend (`server.js`)

Порядок в файле:

1. Константы путей (`ROOT`, `GAME`, `SM`, `CFG_DIR`, `MAPS_DIR`, `BASE_MAPS_DIR`,
   `PLUGINS_DIR`, `DISABLED_DIR`, `ADMINS_CFG`, `SERVER_CFG`, `CONSOLE_LOG`,
   `GAMEMODES`, `APPID`, `SRCDS`, `CONF_FILE`, `PUBLIC_DIR`, `LIVE_FILE`,
   `CAMERAS_FILE`, `RADAR_DIR`, `RADAR_MANIFEST`).
2. `config.json`: загрузка/сохранение, значения по умолчанию.
3. RCON-клиент: `rconExec()` → `rconExecHost()`, пакеты Source RCON.
   `sv_lan 1` биндит srcds на LAN-интерфейс, поэтому `findHost()` перебирает
   `127.0.0.1` и все локальные IPv4 (с кэшем 1.5 с).
4. Определение состояния `getState()` (кэш 1.2 с): `status` по RCON + разбор
   `console.log`, адреса для `connect`, локальный IP.
5. Запуск/остановка srcds:
   - `startServer()` пишет `launch-server.cmd` из `buildArgs()`, затем запускает
     его через PowerShell `Start-Process` (у srcds должно быть своё окно консоли).
   - `stopServer()` шлёт RCON `quit`, ждёт, потом `taskkill` только по процессам
     `srcds.exe` с `-game csco/csgo` в командной строке.
6. Хелперы файлов: список карт (объединение `csco/csgo/maps` и `csgo/maps`),
   плагины, конфиги, VDF-парсер `gamemodes.txt`, админы, бэкапы, команды из `.sp`.
7. Live-радар и камеры:
   - `readLive()` читает `addons/sourcemod/data/csco_live.json` с кэшем по mtime;
     `stale = age > 3 c`; если файла нет — `ok:false, error:"no-file"`.
   - `readCameras(map)` парсит `configs/csco_cameras.txt` по `;`.
   - `listRadars()` читает `public/radars/manifest.json` (кэш по mtime).
   - `rconPluginError()` превращает ответы плагина `[CAM] ...` и
     `Unknown command` в понятные ошибки.
8. Здоровье/логи: `readHealth()`, `listLogs()`, `readLogFile()`.
9. HTTP-хелперы и статика: `serveStatic()` (только `public/`, защита от `..`),
   `json()` (всегда `Cache-Control: no-store`), картинки кэшируются на 86400 с.
10. `api()` — маршрутизация `/api/*`.
11. При старте, если `rconPassword` пуст, панель ищет `rcon_password` в
    `server.cfg`, иначе генерирует новый, пишет в `server.cfg` (с бэкапом) и
    сохраняет в `config.json`. Для применения нужен перезапуск srcds.
12. HTTP-сервер слушает `HOST:PORT`; статика на `/`, API на `/api/*`.

Запуск srcds формируется так:

```text
srcds.exe -game csco/csgo -console -condebug -usercon
  -tickrate <tickrate>
  +game_type <gameType> +game_mode <gameMode>
  +sv_skirmish_id <skirmishId> +sv_game_mode_flags <flags>
  +mapcyclefile <mapcycle>
  +map <map>
  +exec server.cfg
  -port <port>
  +sv_pure 0 -insecure +sv_lan 1
  [-maxplayers_override <maxplayers>]   # если maxplayers > 0
  [extraArgs...]
```

`launch-server.cmd` каждый раз перезаписывается, поэтому путь к серверу в нём
менять вручную не нужно — он берётся из `ROOT`.

---

## 12. `config.json`

```json
{
  "rconPassword": "CHANGEME",
  "port": 27015,
  "tickrate": 64,
  "gameType": 0,
  "gameMode": 0,
  "skirmishId": 0,
  "maxplayers": 0,
  "quick": {
    "friendlyFire": 0,
    "botDifficulty": 1,
    "botQuota": 0,
    "infiniteMoney": false
  },
  "map": "de_dust2_csco",
  "mapcycle": "mapcycle.txt",
  "extraArgs": ""
}
```

- `rconPassword` должен совпадать с `rcon_password` в `csco/csgo/cfg/server.cfg`.
  Панель синхронизирует оба файла при сохранении в «Настройках».
- `port` — UDP-порт srcds и TCP-порт RCON (Source RCON использует тот же порт).
- `gameType`, `gameMode`, `skirmishId`, `map`, `mapcycle`, `tickrate`, `map` —
  применяются при следующем запуске srcds. `mapcycle` также можно менять на
  вкладке «Карты»/«Режимы».
- `skirmishId` — скрытые режимы CSCO; таблица `SKIRMISHES` зашита в `server.js`
  (0 обычный, 3 Flying Scoutsman, 12 Retakes, 21 One in the Chamber,
  22 Classic Condition Zero, 23 Zombie Mod, 24 Beta Arsenal, 25 Instagib).
- `quick` — быстрые настройки на вкладке «Сервер» (применяются вживую по RCON).
  Осторожно с `botQuota`: плагин `csco_bots` сам управляет `bot_quota` по своим
  настройкам (`sm_csco_bots_count`, `sm_csco_bots_fill`), поэтому для ботов
  надёжнее использовать `sm_botquota`/`sm_botadd`/`sm_botstatus`, а не быстрый
  ползунок квоты. В текущем `config.json` `quick.botQuota` = 0.
- `extraArgs` — дополнительные аргументы командной строки srcds.
- `maxplayers > 0` добавляет `-maxplayers_override`, требует перезапуска.
- `DEFAULTS` в `server.js` — значения, если `config.json` отсутствует/битый.

---

## 13. API

Все запросы: `http://127.0.0.1:3080/api/...`, JSON. Ошибки: HTTP 400 и
`{ "error": "текст" }`.

### Сервер и состояние

| Метод | Путь | Тело/параметры | Что делает |
|---|---|---|---|
| GET | `/state` | — | `running`, `map`, `players`, `bots`, `humans`, `hostname`, `rconOk`, `rconConfigured`, `gameType`, `gameMode`, `skirmishId`, `port`, `addresses`, `connect` |
| POST | `/server/start` | — | Запуск srcds (если уже запущен — `already:true`) |
| POST | `/server/stop` | — | RCON `quit`, затем taskkill при необходимости |
| POST | `/server/restart` | — | stop + start |
| POST | `/rcon` | `{cmd}` | Произвольная RCON-команда, ответ `{out}` |
| GET | `/console` | `?lines=20..500` | Последние строки `console.log` |
| GET | `/console/download` | — | Скачать `console.log` (до 1 МБ) |

### Игроки и чат

| Метод | Путь | Тело | Что делает |
|---|---|---|---|
| GET | `/players` | — | Список из RCON `status` (userid, name, uniqueid, ping, state, bot), counts |
| POST | `/players/kick` | `{userid, reason}` | `kickid` |
| POST | `/players/ban` | `{userid, minutes, reason}` | `banid`, `writeid`, `kickid` |
| POST | `/say` | `{text}` | `sm_say`, при ошибке `say` |

### Радар и камеры (плагин `csco_live.smx`)

| Метод | Путь | Тело | Что делает |
|---|---|---|---|
| GET | `/live` | — | Содержимое `csco_live.json` + `ok`, `age`, `stale` |
| GET | `/radars` | — | `radars: [{map,image,width,height,posX,posY,scale}]` |
| GET | `/cameras` | `?map=` | Камеры выбранной карты из `csco_cameras.txt` |
| POST | `/cameras/add` | `{userid, name}` | RCON `sm_cam_add_at #userid "name"` (камера в позиции игрока) |
| POST | `/cameras/go` | `{id, userid}` | RCON `sm_cam_go id #userid` (цель — спектатор/мёртвый) |
| POST | `/cameras/stop` | `{userid}` | RCON `sm_cam_stop #userid` |
| POST | `/cameras/delete` | `{id, map}` | RCON `sm_cam_del id` (только текущая карта) |
| POST | `/cameras/clear` | `{map}` | RCON `sm_cam_clear` (только текущая карта) |

### Плагины, конфиги, админы

| Метод | Путь | Тело | Что делает |
|---|---|---|---|
| GET | `/plugins` | — | `.smx` из `plugins` и `plugins/disabled` |
| POST | `/plugins/toggle` | `{name, enabled}` | Переносит `.smx` между папками и делает `sm plugins load/unload` |
| GET | `/configs` | — | Список `cfg/*.cfg` |
| GET | `/config` | `?file=` | Содержимое cfg (имя только латиница/цифры/`._-` + `.cfg`) |
| POST | `/config` | `{file, content}` | Бэкап + запись cfg (UTF-8) |
| GET | `/admins` | — | `admins.cfg` в виде массива |
| POST | `/admins` | `{name,auth,identity,flags,immunity,password}` | Добавить/обновить (auth: steam/name/ip), `sm_reloadadmins` |
| POST | `/admins/delete` | `{name}` | Удалить, `sm_reloadadmins` |

### Карты, ротации, режимы

| Метод | Путь | Тело | Что делает |
|---|---|---|---|
| GET | `/maps` | — | `maps[]`, `cycle[]`, `cycles[]`, `active`, `current` |
| POST | `/maps/change` | `{map}` | RCON `changelevel` |
| GET | `/mapcycle` | `?file=` | Содержимое выбранного mapcycle |
| POST | `/mapcycle` | `{maps[], file}` | Бэкап + запись (по одной карте в строке, CRLF) |
| GET | `/modes` | — | `gameTypes`/`gameModes` из `gamemodes.txt` + текущие значения |
| POST | `/modes/apply` | `{gameType, gameMode}` | Пишет `config.json`, по RCON меняет `game_type/game_mode`, `sv_skirmish_id 0`, `sv_game_mode_flags 0`, `mapcyclefile`, перезагружает карту |
| POST | `/skirmish` | `{id}` | Включает скрытый режим из `SKIRMISHES`, меняет cvars и mapcycle, перезагружает карту |

Автоподбор mapcycle по режиму (`cycleForMode`/`cycleForSkirmish`):
классика/заложники → `mapcycle.txt`, arms race/dm/aim/awp/fy → `mapcycle_armsrace.txt`,
demolition → `mapcycle_demolition.txt`, fun → `mapcycle_fun.txt`.

### Бэкапы, команды, диагностика, настройки

| Метод | Путь | Тело/параметры | Что делает |
|---|---|---|---|
| GET | `/backups` | — | До 100 последних записей `backups/index.json` |
| POST | `/backups/create` | `{file}` | Создать копию cfg-файла (только имя `*.cfg`) |
| POST | `/backups/restore` | `{id}` | Восстановить (текущий файл предварительно бэкапится) |
| POST | `/backups/delete` | `{id}` | Удалить запись и `.bak` |
| GET | `/commands` | — | Команды из `.sp` установленных плагинов, сгруппированные по плагинам + русские описания |
| GET | `/health` | — | Версия игры (`csgo/steam.inf`), SourceMod, счётчики плагинов, ошибки `errors_*.log`, битые карты в mapcycle, число карт/конфигов |
| GET | `/quick` | — | Сохранённые быстрые настройки + живые значения cvars по RCON |
| POST | `/quick` | `{friendlyFire,botDifficulty,botQuota,infiniteMoney,maxplayers}` | Сохраняет и применяет по RCON (`bot_quota` и др.); при `maxplayers` нужен рестарт |
| GET | `/settings` | — | `settings` (config) + `panel:{host,port,root}` |
| POST | `/settings` | `{port,tickrate,map,extraArgs,rconPassword}` | Валидирует, сохраняет, синхронизирует `rcon_password` в `server.cfg`; возвращает `restartRequired` |

### Логи

| Метод | Путь | Параметры | Что делает |
|---|---|---|---|
| GET | `/logs` | — | Список логов: SourceMod `L*.log`, консоль `console.log` |
| GET | `/logs/read` | `?id=sourcemod|console&name=` | Последние 512 КБ файла (защита от path traversal) |

---

## 14. Frontend (`public/`)

### Вкладки

`TABS` в `app.js`:

```text
server, players, radar, plugins, commands, configs, admins, maps, modes, health, settings
```

- `index.html`: `<button class="nav" data-tab="...">` + `<section id="tab-...">`.
- `app.js`: `showTab(name)` переключает `.active`, сохраняет вкладку в
  `localStorage` (`csco.panel.tab`) и вызывает `loaders[name]()`.
- `tick()` каждые 3 с обновляет `/state`; на вкладке «Сервер» — консоль,
  на «Игроки» при галочке «Автообновление» — список игроков.
- Радар опрашивает `/live` раз в 1 с, только когда вкладка активна и страница
  не в фоне.
- Ошибки показываются всплывающим `#toast` (успех 5 с, ошибка 8 с).

### Что есть на вкладках

| Вкладка | Возможности |
|---|---|
| Сервер | Старт/стоп/рестарт, статус, `connect`-адрес и копирование, быстрые настройки (FF, сложность/квота ботов, бесконечные деньги, maxplayers), консоль с фильтром/копированием/автопрокруткой, RCON-строка с историей, карточка состояния |
| Игроки | Список из `status`, кик/бан с причиной и временем, сообщение в чат |
| Радар | Карта с радаром, точки игроков, бомба, камеры, список игроков, выбор цели, добавить/смотреть/выйти/удалить камеру, чекбокс «Имена» |
| Плагины | Поиск, вкл/выкл кликом (файл переносится в `disabled`) |
| Команды | Поиск по командам из `.sp`, группы плагинов, русские описания из `command-desc-ru.json` |
| Конфиги | Выбор cfg, редактор, сохранение (с бэкапом), список и восстановление бэкапов |
| Админы | Форма добавления/обновления и таблица админов, удаление |
| Карты | Поиск, сетка карт с превью, смена карты, редактирование mapcycle, выбор набора |
| Режимы | Выбор game_type/game_mode, список скрытых режимов, применение |
| Диагностика | Версия игры/SourceMod, ошибки, число плагинов, проблемные карты в mapcycle, просмотр логов |
| Настройки | Порт, tickrate, стартовая карта, RCON-пароль (показать/сгенерировать), `extraArgs`, информация о панели, баннер «нужен перезапуск» |

### Как добавить вкладку/поле

1. В `index.html`: кнопка `data-tab="foo"` и секция `id="tab-foo"`.
2. В `app.js`: добавить `'foo'` в `TABS`, реализовать `loaders.foo = async () => { ... }`,
   при необходимости повесить обработчики на элементы.
3. В `style.css`: стили (если нужны).
4. Если нужен backend — добавить маршрут в `api()` в `server.js` и перезапустить панель.

### Радар на фронте

- Формула координат (`radarPoint`):

```js
px = ((x - posX) / (scale * 1024)) * 100;   // % ширины
py = ((posY - y) / (scale * 1024)) * 100;   // % высоты
```

  Где `posX/posY/scale` — из `manifest.json`, `x/y` — feet-координаты игрока
  из `csco_live.json`. Спавны `de_dust2_csco` сверены с `de_dust2.txt`
  (`CTSpawn`, `TSpawn`) — совпадение.
- Маркеры: `.radar-dot` (T — оранжевый, CT — синий, выбранный — крупнее),
  `.radar-bomb` (красный ромб), `.radar-cam` (кнопка-камера).
- Клик по точке/строке игрока выбирает цель; `Смотреть`/`Удалить` в списке
  камер; `Добавить` берёт eye-позицию выбранного игрока.
- Если карты нет в manifest — показывается «нет радара».
- Если live-карта не совпадает с выбранной — показывается сохранённый радар,
  камеры/добавление блокируются.
- Если сервер остановлен — показываются последние данные, кнопки камер
  отключаются.

---

## 15. Форматы данных

### `addons/sourcemod/data/csco_live.json`

Пишет плагин `csco_live.smx` каждые ~0.5 с (пока сервер не в hibernation):

```json
{
  "ts": 1797302139,
  "game_time": 100.5,
  "map": "de_dust2_csco",
  "players": [
    {
      "uid": 88, "name": "Xander", "team": 3,
      "x": -393, "y": 1184, "z": 80,
      "ex": -393, "ey": 1184, "ez": 144,
      "yaw": 90, "pitch": 0,
      "hp": 100, "alive": true, "bot": true
    }
  ],
  "bomb": {
    "x": 1200, "y": 2400, "z": 0,
    "defused": false, "being_defused": false,
    "blow": 135, "defuse_end": 0
  }
}
```

- `team`: 1 — спектатор, 2 — T, 3 — CT (как в Source).
- `bomb` может отсутствовать/быть пустым, если бомба не на карте.
- `readLive()` добавляет `ok`, `age` (сек по mtime) и `stale` (`age > 3`).
- Если файла нет: `{ok:false, error:"no-file", map:null, players:[]}`.

### `addons/sourcemod/configs/csco_cameras.txt`

```text
# csco cameras: map;id;name;x;y;z;pitch;yaw
de_dust2_csco;1;A site;1200;2400;100;0;180
```

- `x,y,z` — позиция глаз (eye), `pitch,yaw` — углы обзора.
- Имя чистится от `" ; \` и переводов строк, до 48 символов.
- Удаление/очистка возможны только для текущей карты сервера.
- Плагин создаёт файл сам; строки с `#` игнорируются.

### `public/radars/manifest.json`

```json
{
  "maps": {
    "de_dust2_csco": {
      "image": "/radars/de_dust2_csco.jpg",
      "width": 512,
      "height": 512,
      "posX": -2839,
      "posY": 3626,
      "scale": 5
    }
  }
}
```

- `image` — URL относительно `public/`.
- Данные берутся из `resource/overviews/<map>.txt` (`pos_x`, `pos_y`, `scale`).
- Размер изображения 512×512; формула всё равно использует `scale*1024`.

---

## 16. Плагины SourceMod

В `csco/csgo/addons/sourcemod/plugins` сейчас 20 `.smx`: 17 стандартных
SourceMod + 3 самописных:

| Плагин | Исходник | Назначение |
|---|---|---|
| `csco_live.smx` | `scripting/csco_live.sp` | Live-радар (`csco_live.json`), камеры (`sm_cam_*`) |
| `csco_bots.smx` | `scripting/csco_bots.sp` | Управление ботами: `sm_botadd`, `sm_botkick`, `sm_botkickall`, `sm_botquota`, `sm_botmode`, `sm_botdifficulty`, `sm_botfreeze`, `sm_botstatus` |
| `csco_loadout.smx` | `scripting/csco_loadout.sp` | Лоадауты/выдача оружия |

Компиляция:

```powershell
cd "<Сервер>\csco\csgo\addons\sourcemod\scripting"
.\spcomp.exe csco_live.sp    -o ..\plugins\csco_live.smx    -i include
.\spcomp.exe csco_bots.sp    -o ..\plugins\csco_bots.smx    -i include
.\spcomp.exe csco_loadout.sp -o ..\plugins\csco_loadout.smx -i include
```

После замены `.smx` на лету: `sm plugins reload csco_live` (или перезапуск
сервера). Для `csco_live.sp` уже собрана версия с `sm_cam_test` и проверкой
«цель должна быть мертва/спектатор».

### Команды `csco_live`

- `sm_live_status` — состояние (enabled, interval, map, clients, file).
- `sm_live_once` — записать JSON немедленно.
- `sm_cam_test` — проверить создание `point_viewcontrol` и `info_target`.
- `sm_cam_add <название>` — камера в текущей точке клиента.
- `sm_cam_add_at <target> <название>` — камера в eye-позиции цели (использует панель).
- `sm_cam_list` — камеры текущей карты.
- `sm_cam_del <id>`, `sm_cam_clear` — удалить камеру/все на текущей карте.
- `sm_cam_go <id> [target]` — включить вид с камеры (цель — спектатор/мёртвый).
- `sm_cam_stop [target]` — выйти из камеры.
- `sm_cam_method 1|2` — способ: 1 `point_viewcontrol` (по умолчанию),
  2 `info_target` + `SetClientViewEntity`.

### CVars и `server.cfg`

В `csco/csgo/cfg/server.cfg` кроме стандартных настроек и `rcon_password`:

```cfg
mp_autokick 0
sv_enablebunnyhopping 1
sv_autobunnyhopping 1
sv_staminamax 0
sv_staminajumpcost 0
sv_staminalandcost 0
sv_air_max_wishspeed 30
sv_airaccelerate 12
bot_join_after_player 0
sv_hibernate_when_empty 0
```

Зачем: на пустом сервере боты ждали игрока, а srcds уходил в hibernation —
live-радар «замирал» и боты не заходили. С этими cvars при старте сразу
заходят 10 ботов (по умолчанию `sm_csco_bots_count=10`, fill-режим) и
обновляется `csco_live.json`. Если боты не нужны: `sm_botquota 0`.

Известный шум в логе: `Error parsing BotProfile.db - expected '='` — возникает
при загрузке `csco/csgo/botprofile.db`, ботам не мешает (они заходят и играют).

---

## 17. Карты, превью, радары

- Список карт = все `.bsp` из `csco/csgo/maps` (37) и `csgo/maps` (39) = 76.
- 20 карт докачаны с GameBanana (дефьюз, заложники, arms race, aim/fun).
- `mapcycle*.txt`: 29 / 18 / 9 / 16 / 68 карт.
- Превью: `panel/public/previews/<map>.jpg` + `thumbs/<map>.jpg` (480×270).
  Для карты без картинки UI рисует заглушку.
- Радары: 57 карт, `panel/public/radars/<map>.jpg` + `manifest.json`.
  У 19 карт (в основном скачанные + `lobby_mapveto`) overview-файлов нет —
  для них в UI «нет радара», но live-список игроков и камеры работают.

Добавить карту:

1. Положить `<map>.bsp` в `csco/csgo/maps` (или `csgo/maps`).
2. При необходимости добавить в `mapcycle*.txt` через вкладку «Карты».
3. Превью: положить `<map>.jpg` в `previews`, сделать `thumbs/<map>.jpg`
   (ffmpeg есть в системе; команда в `README_RU.txt`).
4. Радар: сконвертировать `<map>_radar.dds` в JPG 512×512, положить в
   `public/radars/<map>.jpg`, добавить запись в `manifest.json` с
   `pos_x`, `pos_y`, `scale` из `<map>.txt`.
5. Перезагрузить страницу (картинки кэшируются на сутки — жёсткое обновление
   `Ctrl+F5` или очистка кэша).

---

## 18. Бэкапы

- Каталог: `panel/backups`, индекс: `panel/backups/index.json`.
- Формат записи: `{id, file, source, name, created, size}`; `source` — путь
  относительно корня сервера (`csco/csgo/cfg/server.cfg` и т.п.).
- Автобэкап перед записью: cfg, карта/ротация, админы (через `backupFile`),
  `rcon_password` в `server.cfg`, а также перед восстановлением.
- Хранится до 20 копий **на один источник**.
- Восстановление проверяет, что путь не выходит за `ROOT`.
- `_backup_panel_original` — снимок старой панели (до переделки); не трогать.

---

## 19. Что можно перемещать и копировать

Практическая сборка переносимого архива и пошаговое развёртывание — в **разделе 7**.
Ниже — технические нюансы для панели и отдельных файлов.

### Можно безопасно

| Что | Куда | Условия |
|---|---|---|
| **Весь сервер целиком** (`<Сервер>`) | любой диск/папка | Хранить структуру: `srcds.exe`, `csco\`, `csgo\`, `panel\` на одном уровне. `panel/server.js` вычисляет корень от своего расположения, `launch-server.cmd` пересоздаётся при старте, `start-panel.bat` использует `%~dp0`. Ярлыки/автозапуск поправить на новый путь |
| Папка `panel` с переименованием | внутри того же корня | Имя панели не важно, важно чтобы она была sibling с `csco`/`csgo`/`srcds.exe` |
| Карты `.bsp` | между `csco/csgo/maps` и `csgo/maps` | Панель увидит их после обновления списка; следить за mapcycle |
| Превью и радары | внутри `panel/public/...` | Пути в `manifest.json` (`/radars/...`) и имена файлов должны совпадать |
| Бэкапы | в другое место | Безопасно для хранения; для кнопки «Восстановить» `index.json` должен лежать в `panel/backups` и `source` — относительно корня сервера |
| `config.json` | вместе с панелью | Порт/RCON/карта привязаны к этому серверу; на другом сервере проверь RCON-пароль |
| Скрипты/исходники `.sp`, `spcomp.exe` | в `sourcemod/scripting` | Нужны для компиляции плагинов; панель ищет `.sp` в `scripting` |

### Нельзя без правок кода

- **Вынести `panel/` отдельно от корня сервера** (например, на другой диск):
  сломается `ROOT = path.resolve(__dirname, '..')`, а с ним — пути к `csco`,
  `srcds.exe`, картам, логам, RCON-конфигу. Если очень нужно — править
  константы `ROOT/GAME/SM/...` вверху `server.js`.
- **Управлять удалённым сервером только панелью**: файловые функции
  (конфиги, плагины, карты, превью, бэкапы, логи) читают локальный диск.
  По сети из коробки работает только RCON-часть, и то `findHost()` ищет
  сервер среди локальных адресов. Нужна доработка (адрес сервера в конфиге).
- **Перенести `public` в другое место**: нужно менять `PUBLIC_DIR` и
  `RADAR_DIR`/`RADAR_MANIFEST` в `server.js`; иначе 404.
- **Перенести `csco/csgo/addons/sourcemod/data` или `configs`**: сломается
  live-радар/камеры (`LIVE_FILE`, `CAMERAS_FILE` в `server.js` и пути в
  `csco_live.sp`).

### Важные нюансы при переносе

- Пути с пробелами и кириллицей в текущем расположении работают; избегай
  символов `&`, `%`, `!` в пути (проблемы у `.bat`/`cmd` и Source-игр).
- Если меняется порт srcds — поменяй `port` в `config.json` (или «Настройки»)
  и перезапусти сервер; RCON использует тот же порт.
- Порт панели меняется `PANEL_PORT` или не меняется в `config.json` (его там нет).
- При копировании сервера на другой ПК:
  1. Установить Node.js 18+.
  2. Скопировать всю папку сервера.
  3. Запустить `start-panel.bat` (или скрытый `node server.js`).
  4. При необходимости открыть UDP/TCP 27015 в брандмауэре для LAN.
  5. RCON-пароль уже в `config.json` и `server.cfg`; если нет — панель создаст.
- Менять `csco_live.smx`/`server.cfg`/`config.json` при работающем сервере
  можно, но изменения применятся после `sm plugins reload`/перезапуска.
- Не запускай два экземпляра панели на одном порту: второй завершится с
  `EADDRINUSE` (см. `server.on('error')`).

---

## 20. Логи и диагностика

| Что | Где |
|---|---|
| Консоль srcds | `csco/csgo/console.log` (вкладка «Сервер» / «Диагностика», до 500 строк, скачивание) |
| SourceMod | `csco/csgo/addons/sourcemod/logs/LYYYYMMDD.log` |
| Ошибки SourceMod | `csco/csgo/addons/sourcemod/logs/errors_*.log` (вкладка «Диагностика») |
| Live-радар | `csco/csgo/addons/sourcemod/data/csco_live.json` |
| Камеры | `csco/csgo/addons/sourcemod/configs/csco_cameras.txt` |
| Бэкапы | `panel/backups/index.json` + `*.bak` |
| Лог панели | stdout процесса `node` (при скрытом запуске не пишется в файл) |

Типовые проблемы:

- **Панель не открывается** — порт 3080 занят/панель не запущена. Проверь
  `netstat -ano | findstr :3080`, перезапусти `node server.js`.
- **`RCON не отвечает`** — пароль в `config.json` не совпадает с
  `server.cfg`, либо сервер не запущен, либо файрвол блокирует TCP 27015.
  После смены пароля перезапусти srcds.
- **`/api/live` возвращает `no-file`** — плагин `csco_live` не загружен или
  сервер ещё не стартовал. Проверь `sm plugins list`, `sm_live_status`.
- **Радар пустой/точки не там** — проверь `manifest.json` (`posX,posY,scale`),
  что карта есть в `radars`, и что live-карта совпадает с выбранной.
- **`data.stale = true`** — файл не обновляется > 3 с: сервер остановлен,
  hibernation или завис плагин. В `server.cfg` должны быть
  `sv_hibernate_when_empty 0` и `bot_join_after_player 0`.
- **Кнопка «Смотреть» не активна** — цель живая (камера обездвижит живого
  игрока) или сервер остановлен; выбери мёртвого/спектатора.
- **Камера не переключает вид** — попробуй `sm_cam_method 2` и снова
  «Смотреть» (fallback через `info_target` + `SetClientViewEntity`).
- **Превью/радар не обновились** — картинки кэшируются на 86400 с,
  сделай `Ctrl+F5`.
- **«Плагин не найден» / пусто на вкладке «Команды»** — вкладка показывает
  команды только из `.sp`-исходников плагинов, у которых есть `.smx` в
  `plugins`/`plugins/disabled`; проверь вкладку «Плагины».
- **«Launcher Error» у клиента при запущенном сервере** — в `steam_appid.txt`
  сервера не `740` (или сервер запущен не через `start.bat`/панель). Запускай
  сервер через панель или `start.bat`.
- **`CTextConsoleWin32::GetLine: !GetNumberOfConsoleInputEvents`** — `srcds.exe`
  запущен скрыто или с перенаправленным вводом-выводом. Нужно обычное окно
  консоли (`start.bat` или кнопка «Запустить» в панели).
- **Клиент не может загрузить карту** — в клиенте нет `.bsp`/`.nav` или overview:
  скопируй файлы карты из `Classic Offensive Server\csgo\maps` (или
  `csco\csgo\maps`) в такую же папку клиента и `resource\overviews`. В готовом
  архиве все 76 карт уже синхронизированы.
- **Боты не заходят / live-радар застыл** — проверь в `server.cfg`
  `bot_join_after_player 0` и `sv_hibernate_when_empty 0`, в консоли —
  `sm_botquota` (должно быть > 0, по умолчанию 10) и `sm_live_status`.
- **Спецоружие или ножи CS:GO не выдаются** — в `configs\core.cfg` должно быть
  `"FollowCSGOServerGuidelines" "no"`, в `scripts\items\csco\csgo.txt` клиента и
  сервера — defindex 543/544/545, после правок — `sm plugins reload csco_loadout`
  и перезапуск клиента.

---

## 21. Ограничения и важные факты

- **Видео с камер в браузере невозможно**: srcds не рендерит игровой мир.
  Камеры переключают вид игрока/спектатора в клиенте игры; панель показывает
  их точки на радаре и управляет включением/выключением.
- **Нет авторизации** — только localhost. Не публикуй 3080 наружу.
- **Нет hot-reload backend** — после правки `server.js` перезапусти панель.
- **19 карт без радара** — список в UI всё равно доступен.
- **`csco_live.smx` нужен для радара/камер**; `csco_bots.smx` — для команд
  ботов; без них соответствующие вкладки/плагины работать не будут.
- **Боты по умолчанию 10**; сервер с ними не засыпает. Если нужен сон
  пустого сервера — `sm_botquota 0` (и тогда live-данные застынут, пока
  никто не зайдёт).
- **`server.cfg` содержит `rcon_password` открытым текстом**; не выкладывай
  папку сервера целиком в публичный доступ.
- **Старая версия панели** — в `panel/_backup_panel_original`, для отката
  достаточно скопировать оттуда `server.js`, `public`, `config.json`,
  `start-panel.bat`, `command-desc-ru.json` (учесть, что в старой версии нет
  радара/камер/превью-кэша).

---

## 22. Быстрые проверки (PowerShell / Node)

```powershell
# состояние панели
Invoke-RestMethod http://127.0.0.1:3080/api/state | ConvertTo-Json -Depth 4

# live-радар
Invoke-RestMethod http://127.0.0.1:3080/api/live | ConvertTo-Json -Depth 5

# список радаров/камер
Invoke-RestMethod http://127.0.0.1:3080/api/radars | ConvertTo-Json -Depth 4
Invoke-RestMethod "http://127.0.0.1:3080/api/cameras?map=de_dust2_csco" | ConvertTo-Json -Depth 4

# RCON через панель
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3080/api/rcon `
  -ContentType 'application/json' -Body '{"cmd":"status"}' | ConvertTo-Json
```

Запуск srcds и проверка ботов:

```powershell
Invoke-RestMethod -Method Post http://127.0.0.1:3080/api/server/start
# подождать 5–10 с
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3080/api/rcon `
  -ContentType 'application/json' -Body '{"cmd":"sm_live_status"}'
Invoke-RestMethod http://127.0.0.1:3080/api/live
```

Остановка сервера (панель при этом остаётся работать):

```powershell
Invoke-RestMethod -Method Post http://127.0.0.1:3080/api/server/stop
```

---

## 23. Карта изменений (что уже сделано в панели)

- Базовая панель: сервер, игроки, плагины, команды, конфиги, админы, карты, режимы,
  диагностика, настройки, RCON, консоль, бэкапы.
- Превью карт: 76 исходников + 76 миниатюр, кэш картинок, MIME WebP/JPEG.
- 20 карт с GameBanana, 5 наборов mapcycle, автовыбор под режим.
- Радар и камеры: плагин `csco_live.smx`, `/api/live`, `/api/radars`,
  `/api/cameras*`, вкладка «Радар», 57 радаров + `manifest.json`, стили и
  адаптив, состояния «нет радара»/«сервер остановлен».
- Исправление ботов: `bot_join_after_player 0` и `sv_hibernate_when_empty 0`
  в `server.cfg` — боты заходят сразу, live-данные обновляются на пустом сервере.

_Обновлено: 21.12.2026 (агент: opencode)_
