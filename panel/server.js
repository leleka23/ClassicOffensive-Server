// Classic Offensive — local admin panel (no dependencies, Node.js >= 18)
// Binds to 127.0.0.1 only. Talks to srcds over RCON and edits server files.

const http = require('http');
const fs = require('fs');
const path = require('path');
const net = require('net');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const GAME = path.join(ROOT, 'csco', 'csgo');
const SM = path.join(GAME, 'addons', 'sourcemod');
const CFG_DIR = path.join(GAME, 'cfg');
const MAPS_DIR = path.join(GAME, 'maps');
// Stock CS:GO maps live one level above the mod and are mounted through
// gameinfo.txt SearchPaths, so the server can load them by name.
const BASE_MAPS_DIR = path.join(ROOT, 'csgo', 'maps');
const PLUGINS_DIR = path.join(SM, 'plugins');
const DISABLED_DIR = path.join(PLUGINS_DIR, 'disabled');
const ADMINS_CFG = path.join(SM, 'configs', 'admins.cfg');

const SERVER_CFG = path.join(CFG_DIR, 'server.cfg');
const CONSOLE_LOG = path.join(GAME, 'console.log');
const GAMEMODES = path.join(GAME, 'gamemodes.txt');
const APPID = path.join(ROOT, 'steam_appid.txt');
const SRCDS = path.join(ROOT, 'srcds.exe');
const CONF_FILE = path.join(__dirname, 'config.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const LIVE_FILE = path.join(SM, 'data', 'csco_live.json');
const CAMERAS_FILE = path.join(SM, 'configs', 'csco_cameras.txt');
const RADAR_DIR = path.join(PUBLIC_DIR, 'radars');
const RADAR_MANIFEST = path.join(RADAR_DIR, 'manifest.json');
const PORT = Number(process.env.PANEL_PORT) || 3080;
const HOST = process.env.PANEL_HOST || '127.0.0.1';

// ---------------- config ----------------

const DEFAULTS = {
  rconPassword: '',
  port: 27015,
  tickrate: 64,
  gameType: 0,
  gameMode: 0,
  skirmishId: 0,
  maxplayers: 0,
  quick: { friendlyFire: 0, botDifficulty: 1, botQuota: 0, infiniteMoney: false },
  map: 'de_dust2_csco',
  mapcycle: 'mapcycle.txt',
  extraArgs: '',
};

const MAP_CYCLES = ['mapcycle.txt', 'mapcycle_armsrace.txt', 'mapcycle_demolition.txt', 'mapcycle_fun.txt', 'mapcycle_all.txt'];
function checkCycle(name) {
  const clean = String(name || '').replace(/[^A-Za-z0-9_.\-]/g, '');
  return MAP_CYCLES.includes(clean) ? clean : 'mapcycle.txt';
}

// Hidden mod modes that are turned on by sv_skirmish_id.
// game_type/game_mode and flags are taken from the mod's game_alias.txt.
const SKIRMISHES = {
  0: { name: 'Обычный режим', gameType: 0, gameMode: 0, flags: 0 },
  3: { name: 'Flying Scoutsman', gameType: 0, gameMode: 0, flags: 0 },
  12: { name: 'Retakes', gameType: 0, gameMode: 0, flags: 0 },
  21: { name: 'One in the Chamber', gameType: 1, gameMode: 2, flags: 0 },
  22: { name: 'Classic Condition Zero', gameType: 0, gameMode: 0, flags: 4 },
  23: { name: 'Zombie Mod', gameType: 0, gameMode: 0, flags: 0 },
  24: { name: 'Beta Arsenal', gameType: 0, gameMode: 0, flags: 0 },
  25: { name: 'Instagib', gameType: 0, gameMode: 0, flags: 0 },
};

function loadConfig() {
  try {
    return Object.assign({}, DEFAULTS, JSON.parse(fs.readFileSync(CONF_FILE, 'utf8')));
  } catch {
    return Object.assign({}, DEFAULTS);
  }
}
function saveConfig(cfg) {
  fs.writeFileSync(CONF_FILE, JSON.stringify(cfg, null, 2), 'utf8');
}
let config = loadConfig();
config.quick = Object.assign({ friendlyFire: 0, botDifficulty: 1, botQuota: 0, infiniteMoney: false }, config.quick || {});

// read current rcon_password from server.cfg if panel config has none
function cfgGet(text, name) {
  const m = new RegExp('^\\s*' + name + '\\s+"?([^"\\r\\n]*)"?', 'im').exec(text);
  return m ? m[1].trim() : null;
}

// ---------------- RCON ----------------

function rconPacket(id, type, body) {
  const b = Buffer.from(body, 'utf8');
  const size = 10 + b.length; // id + type + body + 2 nulls
  const buf = Buffer.alloc(4 + size);
  buf.writeInt32LE(size, 0);
  buf.writeInt32LE(id, 4);
  buf.writeInt32LE(type, 8);
  b.copy(buf, 12);
  return buf;
}

async function rconExec(command, opts = {}) {
  const host = await findHost();
  if (!host) throw new Error('Сервер не запущен или RCON недоступен.');
  return rconExecHost(host, command, opts);
}

function rconExecHost(host, command, opts = {}) {
  const port = Number(config.port) || 27015;
  const password = config.rconPassword || '';
  const overall = opts.timeout || 5000;
  return new Promise((resolve, reject) => {
    if (!password) return reject(new Error('Не задан rcon пароль. Открой «Настройки» и укажи его.'));
    const sock = net.createConnection({ host, port });
    let buf = Buffer.alloc(0);
    let out = '';
    let authed = false;
    let idle = null;
    let hard = null;
    let done = false;

    const finish = (err) => {
      if (done) return;
      done = true;
      clearTimeout(idle);
      clearTimeout(hard);
      try { sock.destroy(); } catch {}
      err ? reject(err) : resolve(out.replace(/\0+$/g, ''));
    };

    hard = setTimeout(() => {
      if (!authed) finish(new Error('RCON: нет ответа от сервера (порт ' + port + ').'));
      else finish(null);
    }, overall);

    sock.on('connect', () => {
      sock.write(rconPacket(1, 3, password));
    });

    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 4) {
        const size = buf.readInt32LE(0);
        if (size < 10 || size > 1024 * 1024) { finish(new Error('RCON: плохой пакет.')); return; }
        if (buf.length < 4 + size) break;
        const id = buf.readInt32LE(4);
        const type = buf.readInt32LE(8);
        const body = buf.slice(12, 4 + size - 2).toString('utf8');
        buf = buf.slice(4 + size);

        if (!authed) {
          if (id === -1 || type === -1) { finish(new Error('Неверный rcon пароль.')); return; }
          authed = true;
          if (opts.noReply) {
            sock.write(rconPacket(2, 2, command));
            setTimeout(() => finish(null), 400);
            return;
          }
          sock.write(rconPacket(2, 2, command));
          idle = setTimeout(() => finish(null), 900);
          continue;
        }
        out += body;
        clearTimeout(idle);
        idle = setTimeout(() => finish(null), 900);
      }
    });

    sock.on('error', (e) => finish(new Error('RCON: ' + e.message)));
    sock.on('close', () => finish(null));
  });
}

// srcds with +sv_lan 1 binds to a LAN interface, not to 127.0.0.1.
// So find which local address answers before RCON.
let liveHost = null;
let hostCheck = { at: 0, host: null };

function localAddresses() {
  const out = [];
  try {
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const n of nets[name] || []) {
        if (n.family === 'IPv4' && !n.internal) out.push({ name, address: n.address });
      }
    }
  } catch {}
  return out;
}

function localHosts() {
  const list = ['127.0.0.1'];
  try {
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const n of nets[name] || []) {
        if (n.family === 'IPv4' && !n.internal && !list.includes(n.address)) list.push(n.address);
      }
    }
  } catch {}
  return list;
}

function probeHost(host, port = Number(config.port) || 27015, timeout = 350) {
  return new Promise((resolve) => {
    const s = net.createConnection({ host, port });
    let settled = false;
    const end = (v) => { if (!settled) { settled = true; try { s.destroy(); } catch {} resolve(v); } };
    s.setTimeout(timeout);
    s.on('connect', () => end(true));
    s.on('timeout', () => end(false));
    s.on('error', () => end(false));
  });
}

async function findHost() {
  if (Date.now() - hostCheck.at < 1500) return hostCheck.host;
  let found = null;
  if (liveHost) {
    if (await probeHost(liveHost)) found = liveHost;
    else liveHost = null;
  }
  if (!found) {
    for (const h of localHosts()) {
      if (await probeHost(h)) { found = h; liveHost = h; break; }
    }
  }
  hostCheck = { at: Date.now(), host: found };
  return found;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function parseStatus(text) {
  const mapM = /^\s*map\s*:\s*([^\s]+)/im.exec(text) || /map\s*:\s*([^\s]+)/i.exec(text) || /^\s*map\s+([^\s]+)/im.exec(text);
  // CS:GO/CSCO may print either:
  //   players : 3 (20 max)
  //   players : 0 humans, 1 bots (20/0 max) (hibernating)
  const plM = /players\s*:\s*(\d+)(?:\s+humans?)?(?:\s*,\s*(\d+)\s+bots?)?(?:\s*\(\s*(\d+)(?:\s*\/\s*\d+)?\s*max\s*\))?/i.exec(text);
  const hostM = /^\s*hostname\s*:\s*(.*)$/im.exec(text);
  const verM = /^\s*version\s*:\s*(.*)$/im.exec(text);
  const typeM = /^\s*type\s*:\s*(.*)$/im.exec(text);
  const humans = plM ? Number(plM[1]) : null;
  const bots = plM && plM[2] !== undefined ? Number(plM[2]) : null;
  return {
    hostname: hostM ? hostM[1].trim() : null,
    version: verM ? verM[1].trim() : null,
    type: typeM ? typeM[1].trim() : null,
    map: mapM ? mapM[1].replace(/\s+at.*$/, '') : null,
    humans,
    bots,
    // "0 humans, 1 bots" — the first number alone is not the player total.
    players: humans === null ? null : (bots === null ? humans : humans + bots),
    maxplayers: plM && plM[3] ? Number(plM[3]) : null,
  };
}

// Player rows look like:
// # 12 1 "Nickname" STEAM_1:0:1234567 03:12 48 0 active 196608
// # 13 2 "Bot" BOT active
// The exact columns differ a little between games, so parse tolerantly.
function parsePlayers(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith('#')) continue;
    const head = /^#\s*(\d+)(?:\s+\d+)?\s+(.*)$/.exec(line);
    if (!head) continue;
    const userid = Number(head[1]);
    let rest = head[2];
    const nameM = /"([^"]*)"/.exec(rest);
    let name = '';
    if (nameM) name = nameM[1];
    else name = rest.split(/\s+/).slice(0, 1).join(' ');
    if (!nameM && /^userid$/i.test(name)) continue;

    let tail = nameM ? rest.slice(nameM.index + nameM[0].length) : rest.slice(name.length);
    tail = tail.trim();

    const uidM = /(STEAM_[0-9]:[0-9]:\d+|\[[A-Z]:[^\]]+\]|BOT)(?=\s|$)/i.exec(tail);
    let uniqueid = uidM ? uidM[1] : '';
    let afterUid = uidM ? tail.slice(uidM.index + uidM[0].length).trim() : tail;

    const nums = afterUid.split(/\s+/);
    let time = null;
    let ping = null;
    let loss = null;
    let state = '';
    for (let i = 0; i < nums.length; i++) {
      const t = nums[i];
      if (/^\d+:\d{2}(?::\d{2})?$/.test(t) && time === null) time = t;
      else if (/^\d+$/.test(t) && ping === null && time !== null) ping = Number(t);
      else if (/^\d+$/.test(t) && loss === null && ping !== null) loss = Number(t);
      else if (/^[a-z]+$/i.test(t) && /^(active|spawning|connecting|challenge|connected|disconnecting|zombie|bot)$/i.test(t)) state = t.toLowerCase();
    }
    out.push({
      userid,
      name,
      uniqueid,
      time,
      ping,
      loss,
      state,
      bot: uniqueid.toUpperCase() === 'BOT' || /bot/i.test(name) && !uniqueid,
    });
  }
  return out;
}

async function getPlayers() {
  const host = await findHost();
  if (!host) throw new Error('Сервер не запущен.');
  const text = await rconExec('status', { timeout: 4000 });
  const info = parseStatus(text);
  const players = parsePlayers(text);
  const bots = info.bots !== null && info.bots !== undefined
    ? info.bots
    : players.filter((p) => p.bot).length;
  const total = info.players !== null && info.players !== undefined ? info.players : players.length;
  return {
    running: true,
    info,
    players,
    counts: {
      total,
      bots,
      humans: Math.max(0, total - bots),
      max: info.maxplayers || Number(config.maxplayers) || null,
    },
  };
}

function mapFromLog() {
  try {
    const size = fs.statSync(CONSOLE_LOG).size;
    const start = Math.max(0, size - 128 * 1024);
    const fd = fs.openSync(CONSOLE_LOG, 'r');
    const b = Buffer.alloc(size - start);
    fs.readSync(fd, b, 0, b.length, start);
    fs.closeSync(fd);
    const text = b.toString('utf8');
    // CSCO prints several map-change formats, and not every map has the
    // "CHostage::Precache ... for map" line, so parse all known variants.
    const re = /\*\*\*\s*Map Load:\s*([A-Za-z0-9_]+)|Mapchange to ([A-Za-z0-9_]+)|Started map "([^"]+)"|Loading map "([^"]+)"|CHostage::Precache: .*for map ([A-Za-z0-9_]+)/g;
    let m;
    let last = null;
    while ((m = re.exec(text))) last = m[1] || m[2] || m[3] || m[4] || m[5];
    return last;
  } catch {
    return null;
  }
}

let stateCache = { at: 0, value: null };
let stateInflight = null;
async function getState() {
  if (Date.now() - stateCache.at < 1200) return stateCache.value;
  if (stateInflight) return stateInflight;
  stateInflight = computeState().finally(() => { stateInflight = null; });
  return stateInflight;
}
async function computeState() {
  const host = await findHost();
  const running = !!host;
  const port = Number(config.port) || 27015;
  const addrs = localAddresses();
  const preferred = host || (addrs.find((a) => /radmin/i.test(a.name)) || addrs[0] || {}).address || null;
  let map = null;
  let players = null;
  let maxplayers = null;
  let hostname = null;
  let bots = null;
  let rconOk = false;
  if (running) {
    try {
      const st = await rconExec('status', { timeout: 2500 });
      const p = parseStatus(st);
      const list = parsePlayers(st);
      map = p.map;
      players = p.players !== null ? p.players : list.length;
      maxplayers = p.maxplayers;
      hostname = p.hostname;
      bots = p.bots !== null && p.bots !== undefined ? p.bots : list.filter((x) => x.bot).length;
      rconOk = true;
    } catch {}
  }
  const value = {
    running,
    map: map || mapFromLog(),
    players,
    maxplayers,
    bots,
    humans: players !== null && bots !== null ? Math.max(0, players - bots) : null,
    hostname,
    rconOk,
    rconConfigured: !!config.rconPassword,
    gameType: config.gameType,
    gameMode: config.gameMode,
    skirmishId: config.skirmishId || 0,
    port,
    launchMap: config.map,
    addresses: addrs,
    connectHost: preferred,
    connect: preferred ? 'connect ' + preferred + ':' + port : null,
  };
  stateCache = { at: Date.now(), value };
  return value;
}

// ---------------- server process ----------------

const LAUNCH_BAT = path.join(__dirname, 'launch-server.cmd');

function quoteArg(a) {
  a = String(a);
  return /\s/.test(a) ? '"' + a + '"' : a;
}

function buildArgs() {
  const args = [
    '-game', 'csco/csgo',
    '-console', '-condebug', '-usercon',
    '-tickrate', String(config.tickrate || 64),
    '+game_type', String(config.gameType || 0),
    '+game_mode', String(config.gameMode || 0),
    '+sv_skirmish_id', String(config.skirmishId || 0),
    '+sv_game_mode_flags', String((SKIRMISHES[config.skirmishId] || SKIRMISHES[0]).flags),
    '+mapcyclefile', checkCycle(config.mapcycle),
    '+map', config.map || 'de_dust2_csco',
    '+exec', 'server.cfg',
    '-port', String(config.port || 27015),
    '+sv_pure', '0',
    '-insecure', '+sv_lan', '1',
  ];
  if (config.maxplayers > 0) args.push('-maxplayers_override', String(config.maxplayers));
  if (config.extraArgs && config.extraArgs.trim()) args.push(...config.extraArgs.trim().split(/\s+/));
  return args;
}

// srcds needs a real console window, otherwise it stops with
// "CTextConsoleWin32::GetLine: !GetNumberOfConsoleInputEvents".
// So we write a launcher .bat (same as start.bat) and run it in a new console.
function startServer() {
  if (!fs.existsSync(SRCDS)) throw new Error('srcds.exe не найден в ' + ROOT);
  fs.writeFileSync(APPID, '740', 'utf8');
  const bat = [
    '@echo off',
    'cd /d "' + ROOT + '"',
    'title Classic Offensive Server',
    '>steam_appid.txt echo 740',
    '"' + SRCDS + '" ' + buildArgs().map(quoteArg).join(' '),
  ].join('\r\n') + '\r\n';
  fs.writeFileSync(LAUNCH_BAT, bat, 'utf8');
  const psExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const ps = spawn(psExe, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
    'Start-Process -FilePath "' + LAUNCH_BAT + '" -WorkingDirectory "' + ROOT + '"'], {
    cwd: ROOT,
    windowsHide: true,
    stdio: 'ignore',
  });
  ps.on('error', () => {});
  ps.unref();
  stateCache.at = 0;
  hostCheck.at = 0;
  return true;
}

function findServerPids() {
  return new Promise((resolve) => {
    const script =
      "$p = Get-CimInstance Win32_Process -Filter \"Name='srcds.exe'\" | " +
      "Where-Object { $_.CommandLine -like '*-game csco/csgo*' } | ForEach-Object { $_.ProcessId }; " +
      "$p -join ','";
    const ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let out = '';
    ps.stdout.on('data', (d) => { out += d; });
    ps.on('close', () => resolve(out.trim().split(',').filter(Boolean).map(Number)));
    ps.on('error', () => resolve([]));
  });
}

async function stopServer() {
  if (await findHost()) {
    try { await rconExec('quit', { noReply: true, timeout: 2000 }); } catch {}
  }
  for (let i = 0; i < 10 && (await findHost()); i++) await wait(500);
  if (await findHost()) {
    const pids = await findServerPids();
    for (const pid of pids) spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
    await wait(1500);
  }
  stateCache.at = 0;
  hostCheck.at = 0;
  if (await findHost()) throw new Error('Сервер не остановился. Закрой окно srcds вручную.');
  return true;
}

// ---------------- files ----------------

function safePlugins() {
  const list = [];
  const read = (dir, enabled) => {
    let files = [];
    try { files = fs.readdirSync(dir); } catch { return; }
    for (const f of files) {
      if (!f.toLowerCase().endsWith('.smx')) continue;
      list.push({ name: f.slice(0, -4), file: f, enabled });
    }
  };
  read(PLUGINS_DIR, true);
  read(DISABLED_DIR, false);
  list.sort((a, b) => a.name.localeCompare(b.name));
  return list;
}

function movePlugin(name, enable) {
  const file = String(name).replace(/\.smx$/i, '') + '.smx';
  const from = enable ? path.join(DISABLED_DIR, file) : path.join(PLUGINS_DIR, file);
  const to = enable ? path.join(PLUGINS_DIR, file) : path.join(DISABLED_DIR, file);
  if (!fs.existsSync(from)) throw new Error('Файл плагина не найден: ' + file);
  fs.mkdirSync(DISABLED_DIR, { recursive: true });
  fs.renameSync(from, to);
}

function listConfigs() {
  try {
    return fs.readdirSync(CFG_DIR).filter((f) => f.toLowerCase().endsWith('.cfg')).sort();
  } catch {
    return [];
  }
}

function checkCfgName(name) {
  if (!/^[A-Za-z0-9_.\-]+\.cfg$/.test(name)) throw new Error('Недопустимое имя файла конфига.');
  return path.join(CFG_DIR, name);
}

// ---------------- VDF (simple) ----------------

function parseVdf(text) {
  text = text.replace(/\/\/[^\n\r]*/g, '');
  const tokens = [];
  const re = /"([^"]*)"|\{|\}/g;
  let m;
  while ((m = re.exec(text))) tokens.push(m[1] !== undefined ? m[1] : m[0]);
  let i = 0;
  function block() {
    const obj = {};
    while (i < tokens.length) {
      const t = tokens[i++];
      if (t === '}') return obj;
      if (t === '{') continue;
      const v = tokens[i];
      if (v === undefined) break;
      if (v === '{') { i++; obj[t] = block(); }
      else { obj[t] = v; i++; }
    }
    return obj;
  }
  const root = {};
  while (i < tokens.length) {
    const key = tokens[i++];
    if (tokens[i] === '{') { i++; root[key] = block(); }
    else i++;
  }
  return root;
}

function listModes() {
  try {
    const vdf = parseVdf(fs.readFileSync(GAMEMODES, 'utf8'));
    const root = vdf['GameModes.txt'] || {};
    const types = root.gameTypes || {};
    return Object.entries(types).map(([name, t]) => ({
      name,
      value: t && t.value !== undefined ? String(t.value) : '',
      modes: Object.entries((t && t.gameModes) || {}).map(([mn, mo]) => ({
        name: mn,
        value: mo && mo.value !== undefined ? String(mo.value) : '',
        maxplayers: mo && mo.maxplayers ? String(mo.maxplayers) : '',
      })),
    }));
  } catch {
    return [];
  }
}

// Each mode gets a fitting mapcycle so rotation does not switch from
// arms race to a defuse map after the first round ends.
function cycleForMode(gt, gm) {
  const t = listModes().find((x) => Number(x.value) === Number(gt));
  const m = t && t.modes.find((x) => Number(x.value) === Number(gm));
  const tn = t ? t.name : '';
  const mn = m ? m.name : '';
  if (tn === 'gungame') {
    if (mn === 'gungameprogressive') return 'mapcycle_armsrace.txt';
    if (mn === 'gungametrbomb') return 'mapcycle_demolition.txt';
    if (mn === 'deathmatch') return 'mapcycle_fun.txt';
  }
  if (tn === 'classic' || tn === 'training') return 'mapcycle.txt';
  return 'mapcycle_all.txt';
}

function cycleForSkirmish(id) {
  if ([3, 21, 25].includes(Number(id))) return 'mapcycle_fun.txt';
  if (Number(id) === 24) return 'mapcycle_armsrace.txt';
  if (Number(id) === 22) return 'mapcycle.txt';
  return 'mapcycle_all.txt';
}

// ---------------- admins ----------------

function findBlock(text, key) {
  const re = new RegExp('(^|[\\r\\n])[ \\t]*' + key + '[ \\t]*\\r?\\n?[ \\t]*\\{', 'i');
  const m = re.exec(text);
  if (!m) return null;
  const lead = m[1] ? m[1].length : 0;
  const start = m.index + lead; // start of the key line, not of the brace
  const brace = m.index + m[0].length - 1;
  let depth = 0;
  for (let i = brace; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') { depth--; if (depth === 0) return { start, end: i }; }
  }
  return null;
}

function readAdmins() {
  let text = '';
  try { text = fs.readFileSync(ADMINS_CFG, 'utf8'); } catch { return []; }
  const b = findBlock(text, 'Admins');
  const body = b ? text.slice(b.start + 1, b.end) : '';
  const list = [];
  const entryRe = /"([^"]+)"\s*\{([^}]*)\}/g;
  let m;
  while ((m = entryRe.exec(body))) {
    const props = {};
    const kv = /"([^"]+)"\s+"([^"]*)"/g;
    let p;
    while ((p = kv.exec(m[2]))) props[p[1].toLowerCase()] = p[2];
    list.push({
      name: m[1],
      auth: props.auth || 'steam',
      identity: props.identity || '',
      flags: props.flags || '',
      immunity: props.immunity || '0',
      password: props.password || '',
      group: props.group || '',
    });
  }
  return list;
}

function writeAdmins(list) {
  backupFile(ADMINS_CFG);
  let text = '';
  try { text = fs.readFileSync(ADMINS_CFG, 'utf8'); } catch { text = ''; }
  // SourceMod's flatfile parser does not skip /* ... */ blocks: it reads the
  // example inside the default header as a real admin and then fails with
  // "A property was declared outside of a section". Strip such blocks.
  text = text.replace(/\/\*[\s\S]*?\*\//g, '');
  if (!text.trim()) text = '// Админы Classic Offensive\r\nAdmins\r\n{\r\n}\r\n';
  const eol = '\r\n';
  const lines = ['Admins', '{'];
  for (const a of list) {
    lines.push('\t"' + String(a.name).replace(/"/g, '') + '"');
    lines.push('\t{');
    lines.push('\t\t"auth"\t\t"' + String(a.auth || 'steam') + '"');
    lines.push('\t\t"identity"\t"' + String(a.identity || '') + '"');
    if (a.flags) lines.push('\t\t"flags"\t\t"' + String(a.flags) + '"');
    if (a.group) lines.push('\t\t"group"\t\t"' + String(a.group) + '"');
    if (a.password) lines.push('\t\t"password"\t"' + String(a.password) + '"');
    lines.push('\t\t"immunity"\t"' + String(a.immunity || '0') + '"');
    lines.push('\t}');
  }
  lines.push('}');
  const block = lines.join(eol);
  const found = findBlock(text, 'Admins');
  if (found) text = text.slice(0, found.start) + block + text.slice(found.end + 1);
  else text = text.replace(/\s*$/, '') + eol + block + eol;
  fs.writeFileSync(ADMINS_CFG, text, 'utf8');
}

// ---------------- maps ----------------

function listMaps() {
  const names = new Set();
  for (const dir of [MAPS_DIR, BASE_MAPS_DIR]) {
    try {
      for (const f of fs.readdirSync(dir)) {
        if (f.toLowerCase().endsWith('.bsp')) names.add(f.slice(0, -4));
      }
    } catch {}
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b, 'en'));
}

// ---------------- live radar & cameras ----------------

let liveCache = { key: '', data: null };
function readLive() {
  try {
    const st = fs.statSync(LIVE_FILE);
    const key = st.mtimeMs + ':' + st.size;
    if (liveCache.key !== key || !liveCache.data) {
      const data = JSON.parse(fs.readFileSync(LIVE_FILE, 'utf8'));
      if (!data || typeof data !== 'object' || !Array.isArray(data.players)) throw new Error('bad live file');
      liveCache = { key, data };
    }
    const age = Math.max(0, (Date.now() - st.mtimeMs) / 1000);
    return Object.assign({}, liveCache.data, {
      ok: true,
      age: Math.round(age * 10) / 10,
      stale: age > 3,
    });
  } catch (e) {
    if (liveCache.data) {
      return Object.assign({}, liveCache.data, {
        ok: true,
        age: null,
        stale: true,
        error: e.message,
      });
    }
    return {
      ok: false,
      age: null,
      stale: true,
      error: e.code === 'ENOENT' ? 'no-file' : e.message,
      map: null,
      players: [],
    };
  }
}

function readCameras(map) {
  const out = [];
  let text = '';
  try { text = fs.readFileSync(CAMERAS_FILE, 'utf8'); } catch { return out; }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(';');
    if (parts.length < 8 || parts[0].trim() !== map) continue;
    const id = Number(parts[1]);
    const x = Number(parts[3]);
    const y = Number(parts[4]);
    const z = Number(parts[5]);
    const pitch = Number(parts[6]);
    const yaw = Number(parts[7]);
    if (!Number.isInteger(id) || ![x, y, z, pitch, yaw].every(Number.isFinite)) continue;
    out.push({ id, name: parts[2].trim() || 'Camera #' + id, x, y, z, pitch, yaw });
  }
  return out.sort((a, b) => a.id - b.id);
}

let radarCache = { at: 0, value: [] };
function listRadars() {
  try {
    const at = fs.statSync(RADAR_MANIFEST).mtimeMs;
    if (radarCache.at === at) return radarCache.value;
    const data = JSON.parse(fs.readFileSync(RADAR_MANIFEST, 'utf8'));
    const list = Object.entries(data.maps || {}).map(([map, v]) => ({
      map,
      image: v.image,
      width: v.width,
      height: v.height,
      posX: v.posX,
      posY: v.posY,
      scale: v.scale,
    })).filter((r) => r.image && Number.isFinite(r.posX) && Number.isFinite(r.posY) && Number.isFinite(r.scale) && r.scale > 0)
      .sort((a, b) => a.map.localeCompare(b.map, 'en'));
    radarCache = { at, value: list };
    return list;
  } catch {
    return [];
  }
}

function cleanCameraName(value) {
  return String(value || '').replace(/[";\\\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 48);
}

function rconPluginError(out, fallback) {
  const text = String(out || '').trim();
  if (/unknown command/i.test(text)) return new Error('Плагин csco_live.smx не загружен. Перезапустите сервер или выполните sm plugins load csco_live.');
  if (/\[CAM\].*(not found|could not|usage:)/i.test(text)) return new Error(text.replace(/^.*?\[CAM\]\s*/i, ''));
  if (!text && fallback) return new Error(fallback);
  return null;
}

function cyclePath(name) {
  return path.join(GAME, checkCycle(name));
}

function readMapcycle(name) {
  try {
    return fs.readFileSync(cyclePath(name || config.mapcycle), 'utf8')
      .split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function writeMapcycle(maps, name) {
  const clean = maps
    .map((m) => String(m).trim())
    .filter((m) => /^[A-Za-z0-9_.\-]+$/.test(m));
  const file = cyclePath(name || config.mapcycle);
  backupFile(file);
  fs.writeFileSync(file, clean.join('\r\n') + '\r\n', 'utf8');
}

// ---------------- backups ----------------

const BACKUP_DIR = path.join(__dirname, 'backups');
const BACKUP_KEEP = 20;

function readBackupIndex() {
  try { return JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, 'index.json'), 'utf8')); } catch { return []; }
}

function writeBackupIndex(list) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  fs.writeFileSync(path.join(BACKUP_DIR, 'index.json'), JSON.stringify(list, null, 2), 'utf8');
}

function backupFile(absPath) {
  try {
    if (!absPath || !fs.existsSync(absPath)) return null;
    const id = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-' + Math.random().toString(36).slice(2, 6);
    const fileName = id + '.bak';
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    fs.copyFileSync(absPath, path.join(BACKUP_DIR, fileName));
    const list = readBackupIndex();
    list.unshift({
      id,
      file: fileName,
      source: path.relative(ROOT, absPath).split(path.sep).join('/'),
      name: path.basename(absPath),
      created: new Date().toISOString(),
      size: fs.statSync(absPath).size,
    });
    const counts = {};
    const kept = list.filter((b) => {
      counts[b.source] = (counts[b.source] || 0) + 1;
      return counts[b.source] <= BACKUP_KEEP;
    });
    writeBackupIndex(kept);
    return id;
  } catch {
    return null;
  }
}

function restoreBackup(id) {
  const b = readBackupIndex().find((x) => x.id === id);
  if (!b) throw new Error('Копия не найдена.');
  const from = path.join(BACKUP_DIR, b.file);
  const to = path.resolve(ROOT, b.source);
  const rootPrefix = ROOT.endsWith(path.sep) ? ROOT : ROOT + path.sep;
  if (to !== ROOT && !to.startsWith(rootPrefix)) throw new Error('Плохой путь копии.');
  if (!fs.existsSync(from)) throw new Error('Файл копии пропал.');
  if (fs.existsSync(to)) backupFile(to);
  fs.copyFileSync(from, to);
  return b;
}

// ---------------- commands from .sp sources ----------------

let COMMAND_DESC_RU = {};
try {
  COMMAND_DESC_RU = JSON.parse(fs.readFileSync(path.join(__dirname, 'command-desc-ru.json'), 'utf8'));
} catch (e) {
  console.log('command-desc-ru.json not loaded:', e.message);
}

const FLAG_LETTERS = {
  RESERVE: 'a', GENERIC: 'b', KICK: 'c', BAN: 'd', UNBAN: 'e', SLAY: 'f',
  CHANGEMAP: 'g', CVAR: 'h', CONVARS: 'h', CONFIG: 'i', CHAT: 'j', VOTE: 'k',
  PASSWORD: 'l', RCON: 'm', CHEATS: 'n', ROOT: 'z',
};

function splitCallArgs(body) {
  const args = [];
  let cur = '';
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (const ch of body) {
    if (inStr) {
      cur += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; cur += ch; continue; }
    if (ch === '(') { depth++; cur += ch; continue; }
    if (ch === ')') { depth--; cur += ch; continue; }
    if (ch === ',' && depth === 0) { args.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) args.push(cur.trim());
  return args;
}

function stringLiteral(arg) {
  if (!arg) return null;
  const m = /^"((?:[^"\\]|\\.)*)"$/.exec(arg.trim());
  if (!m) return null;
  return m[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
}

function flagsInfo(raw) {
  if (!raw) return { text: '', letters: '' };
  const names = [];
  const letters = new Set();
  for (const part of String(raw).split('|')) {
    const m = /ADMFLAG_([A-Z0-9_]+)/.exec(part);
    if (!m) continue;
    const key = m[1];
    names.push(key);
    if (FLAG_LETTERS[key]) letters.add(FLAG_LETTERS[key]);
  }
  return { text: names.join('|'), letters: [...letters].sort().join('') };
}

function parseCommandRegistrations(text) {
  const out = [];
  const re = /Reg(Admin|Console|Server)Cmd\s*\(/g;
  let m;
  while ((m = re.exec(text))) {
    const type = m[1];
    let i = re.lastIndex;
    let depth = 1;
    let inStr = false;
    let esc = false;
    for (; i < text.length; i++) {
      const ch = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') { inStr = true; continue; }
      if (ch === '(') depth++;
      else if (ch === ')') { depth--; if (depth === 0) break; }
    }
    const args = splitCallArgs(text.slice(re.lastIndex, i));
    const cmd = stringLiteral(args[0]);
    if (!cmd) continue;
    const desc = type === 'Admin' ? stringLiteral(args[3]) : stringLiteral(args[2]);
    const flags = type === 'Admin' ? flagsInfo(args[2]) : { text: '', letters: '' };
    out.push({
      cmd,
      type: type.toLowerCase(),
      flags: flags.text,
      flagsLetters: flags.letters,
      desc: desc || '',
    });
  }
  return out;
}

function listCommands() {
  const dir = path.join(SM, 'scripting');
  const installed = new Set(safePlugins().map((p) => p.name));
  const enabled = new Set(safePlugins().filter((p) => p.enabled).map((p) => p.name));
  const groups = [];

  const walk = (base, rel) => {
    let entries = [];
    try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const relPath = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) {
        if (rel) continue; // one level only
        if (e.name === 'testsuite' || e.name === 'include') continue;
        walk(path.join(base, e.name), e.name);
        continue;
      }
      if (!e.name.toLowerCase().endsWith('.sp')) continue;
      const groupName = rel || e.name.replace(/\.sp$/i, '');
      if (!installed.has(groupName)) continue;
      let text = '';
      try { text = fs.readFileSync(path.join(base, e.name), 'utf8'); } catch { continue; }
      const cmds = parseCommandRegistrations(text);
      if (!cmds.length) continue;
      let group = groups.find((g) => g.name === groupName);
      if (!group) {
        group = { name: groupName, enabled: enabled.has(groupName), files: [], commands: [] };
        groups.push(group);
      }
      group.files.push(relPath);
      for (const c of cmds) {
        if (!group.commands.some((x) => x.cmd === c.cmd && x.type === c.type)) group.commands.push(c);
      }
    }
  };
  walk(dir, '');

  for (const g of groups) {
    for (const c of g.commands) {
      const ru = COMMAND_DESC_RU[c.cmd];
      if (ru) {
        c.descEn = c.desc;
        c.desc = ru;
      }
    }
  }

  groups.sort((a, b) => (b.enabled - a.enabled) || a.name.localeCompare(b.name));
  for (const g of groups) g.commands.sort((a, b) => a.cmd.localeCompare(b.cmd));
  const total = groups.reduce((n, g) => n + g.commands.length, 0);
  return { groups, total };
}

// ---------------- health ----------------

function latestFile(dir, re) {
  try {
    const files = fs.readdirSync(dir).filter((f) => re.test(f)).sort();
    return files.length ? path.join(dir, files[files.length - 1]) : null;
  } catch {
    return null;
  }
}

function readHealth() {
  const out = {
    game: null,
    sourcemod: null,
    plugins: { total: 0, enabled: 0, disabled: 0 },
    errors: { count: 0, lines: [], file: null },
    mapcycleBad: [],
    maps: 0,
    configs: 0,
  };

  try {
    const inf = fs.readFileSync(path.join(ROOT, 'csgo', 'steam.inf'), 'utf8');
    const kv = {};
    for (const line of inf.split(/\r?\n/)) {
      const i = line.indexOf('=');
      if (i > 0) kv[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
    out.game = { patch: kv.PatchVersion || null, client: kv.ClientVersion || null, date: kv.VersionDate || null };
  } catch {}

  const plugins = safePlugins();
  out.plugins.total = plugins.length;
  out.plugins.enabled = plugins.filter((p) => p.enabled).length;
  out.plugins.disabled = plugins.filter((p) => !p.enabled).length;

  const logsDir = path.join(SM, 'logs');
  const smLog = latestFile(logsDir, /^L\d+\.log$/);
  if (smLog) {
    try {
      const head = fs.readFileSync(smLog, 'utf8').slice(0, 4000);
      const m = /Version "([^"]+)"/.exec(head);
      out.sourcemod = m ? m[1] : null;
    } catch {}
  }

  const errFile = latestFile(logsDir, /^errors_\d+\.log$/);
  if (errFile) {
    try {
      out.errors.file = path.basename(errFile);
      const lines = fs.readFileSync(errFile, 'utf8').split(/\r?\n/).filter(Boolean);
      const real = lines.filter((l) => !/session started|Info \(map/.test(l));
      out.errors.count = real.length;
      out.errors.lines = real.slice(-12);
    } catch {}
  }

  const cycle = readMapcycle();
  const maps = listMaps();
  out.maps = maps.length;
  out.configs = listConfigs().length;
  out.mapcycleBad = cycle.filter((m) => !maps.includes(m));
  return out;
}

// ---------------- logs ----------------

const LOG_DIRS = [
  { id: 'sourcemod', name: 'SourceMod', dir: path.join(SM, 'logs'), re: /\.log$/i },
  { id: 'console', name: 'Консоль сервера', dir: GAME, re: /^console\.log$/i },
];

function listLogs() {
  const out = [];
  for (const L of LOG_DIRS) {
    let files = [];
    try { files = fs.readdirSync(L.dir); } catch { continue; }
    for (const f of files) {
      if (!L.re.test(f)) continue;
      const file = path.join(L.dir, f);
      let st;
      try { st = fs.statSync(file); } catch { continue; }
      if (!st.isFile()) continue;
      out.push({
        id: L.id,
        name: f,
        size: st.size,
        modified: st.mtime.toISOString(),
        source: L.name,
      });
    }
  }
  out.sort((a, b) => b.modified.localeCompare(a.modified));
  return out;
}

function readLogFile(id, name) {
  const L = LOG_DIRS.find((x) => x.id === id);
  if (!L) throw new Error('Неизвестный журнал.');
  if (!/^[A-Za-z0-9_.\-]+$/.test(name) || !L.re.test(name)) throw new Error('Плохое имя файла.');
  const file = path.join(L.dir, name);
  if (path.dirname(path.resolve(file)) !== path.resolve(L.dir)) throw new Error('Плохой путь.');
  const stat = fs.statSync(file);
  if (!stat.isFile()) throw new Error('Это не файл.');
  const max = 512 * 1024;
  const start = Math.max(0, stat.size - max);
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(stat.size - start);
  fs.readSync(fd, buf, 0, buf.length, start);
  fs.closeSync(fd);
  return { id, name, size: stat.size, truncated: start > 0, content: buf.toString('utf8') };
}

// ---------------- http helpers ----------------

function json(res, code, obj) {
  const b = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' });
  res.end(b);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 2 * 1024 * 1024) throw new Error('Слишком большой запрос.');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new Error('Плохой JSON в запросе.'); }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function serveStatic(res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  rel = rel.replace(/\.\./g, '');
  const file = path.join(PUBLIC_DIR, rel);
  const publicPrefix = PUBLIC_DIR.endsWith(path.sep) ? PUBLIC_DIR : PUBLIC_DIR + path.sep;
  if (file !== PUBLIC_DIR && !file.startsWith(publicPrefix)) { res.writeHead(403); return res.end('403'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Не найдено'); }
    const ext = path.extname(file).toLowerCase();
    const isImage = ['.png', '.jpg', '.jpeg', '.webp', '.svg'].includes(ext);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': isImage ? 'public, max-age=86400' : 'no-store',
    });
    res.end(data);
  });
}

// ---------------- API ----------------

async function api(req, res, u) {
  const p = u.pathname.replace(/^\/api/, '');
  const method = req.method.toUpperCase();
  let b = null;

  if (p === '/state' && method === 'GET') return json(res, 200, await getState());

  if (p === '/server/start' && method === 'POST') {
    if (await findHost()) return json(res, 200, { ok: true, already: true });
    startServer();
    return json(res, 200, { ok: true });
  }

  if (p === '/server/stop' && method === 'POST') {
    await stopServer();
    return json(res, 200, { ok: true });
  }

  if (p === '/server/restart' && method === 'POST') {
    await stopServer();
    startServer();
    return json(res, 200, { ok: true });
  }

  if (p === '/rcon' && method === 'POST') {
    b = await readBody(req);
    const cmd = String(b.cmd || '').trim();
    if (!cmd) throw new Error('Пустая команда.');
    const out = await rconExec(cmd);
    stateCache.at = 0;
    return json(res, 200, { out });
  }

  if (p === '/players' && method === 'GET') {
    return json(res, 200, await getPlayers());
  }

  if (p === '/players/kick' && method === 'POST') {
    b = await readBody(req);
    const userid = Number(b.userid);
    if (!Number.isInteger(userid) || userid < 1) throw new Error('Плохой userid.');
    const reason = String(b.reason || 'Кикнут админом').replace(/["\r\n\t]/g, ' ').slice(0, 180).trim();
    await rconExec('kickid ' + userid + (reason ? ' "' + reason + '"' : ''), { timeout: 2500 });
    stateCache.at = 0;
    return json(res, 200, { ok: true });
  }

  if (p === '/players/ban' && method === 'POST') {
    b = await readBody(req);
    const userid = Number(b.userid);
    if (!Number.isInteger(userid) || userid < 1) throw new Error('Плохой userid.');
    const minutes = Math.max(0, Math.min(525600, Math.round(Number(b.minutes) || 0)));
    const reason = String(b.reason || 'Забанен админом').replace(/["\r\n\t]/g, ' ').slice(0, 180).trim();
    await rconExec('banid ' + minutes + ' ' + userid, { timeout: 2500 });
    await rconExec('writeid', { timeout: 2500 });
    await rconExec('kickid ' + userid + (reason ? ' "' + reason + '"' : ''), { timeout: 2500 });
    stateCache.at = 0;
    return json(res, 200, { ok: true, minutes });
  }

  if (p === '/say' && method === 'POST') {
    b = await readBody(req);
    const msg = String(b.text || '').replace(/["\r\n\t]/g, ' ').trim().slice(0, 220);
    if (!msg) throw new Error('Пустое сообщение.');
    let out = '';
    try {
      out = await rconExec('sm_say "' + msg + '"', { timeout: 3000 });
      if (/unknown command/i.test(out)) out = await rconExec('say "' + msg + '"', { timeout: 3000 });
    } catch (e) {
      out = await rconExec('say "' + msg + '"', { timeout: 3000 });
    }
    return json(res, 200, { ok: true, out });
  }

  if (p === '/live' && method === 'GET') {
    return json(res, 200, readLive());
  }

  if (p === '/radars' && method === 'GET') {
    return json(res, 200, { radars: listRadars() });
  }

  if (p === '/cameras' && method === 'GET') {
    const map = String(u.searchParams.get('map') || '');
    if (!listMaps().includes(map)) throw new Error('Нет такой карты: ' + map);
    return json(res, 200, { map, cameras: readCameras(map) });
  }

  if (p === '/cameras/add' && method === 'POST') {
    b = await readBody(req);
    const userid = Number(b.userid);
    if (!Number.isInteger(userid) || userid < 1) throw new Error('Сначала выберите игрока-цель.');
    const name = cleanCameraName(b.name) || 'Camera';
    const out = await rconExec('sm_cam_add_at #' + userid + ' "' + name + '"', { timeout: 5000 });
    const err = rconPluginError(out);
    if (err) throw err;
    return json(res, 200, { ok: true, name, out });
  }

  if (p === '/cameras/go' && method === 'POST') {
    b = await readBody(req);
    const id = Number(b.id);
    const userid = Number(b.userid);
    if (!Number.isInteger(id) || id < 1) throw new Error('Плохой номер камеры.');
    if (!Number.isInteger(userid) || userid < 1) throw new Error('Сначала выберите игрока-цель.');
    const out = await rconExec('sm_cam_go ' + id + ' #' + userid, { timeout: 5000 });
    const err = rconPluginError(out);
    if (err) throw err;
    return json(res, 200, { ok: true, out });
  }

  if (p === '/cameras/stop' && method === 'POST') {
    b = await readBody(req);
    const userid = Number(b.userid);
    if (!Number.isInteger(userid) || userid < 1) throw new Error('Сначала выберите игрока-цель.');
    const out = await rconExec('sm_cam_stop #' + userid, { timeout: 5000 });
    const err = rconPluginError(out);
    if (err) throw err;
    return json(res, 200, { ok: true, out });
  }

  if (p === '/cameras/delete' && method === 'POST') {
    b = await readBody(req);
    const id = Number(b.id);
    const map = String(b.map || '');
    if (!Number.isInteger(id) || id < 1) throw new Error('Плохой номер камеры.');
    if (!listMaps().includes(map)) throw new Error('Нет такой карты: ' + map);
    const live = readLive();
    if (live.map && live.map !== map) throw new Error('Удалять камеры можно только на текущей карте.');
    const out = await rconExec('sm_cam_del ' + id, { timeout: 5000 });
    const err = rconPluginError(out);
    if (err) throw err;
    return json(res, 200, { ok: true, out });
  }

  if (p === '/cameras/clear' && method === 'POST') {
    b = await readBody(req);
    const map = String(b.map || '');
    if (!listMaps().includes(map)) throw new Error('Нет такой карты: ' + map);
    const live = readLive();
    if (live.map && live.map !== map) throw new Error('Очищать камеры можно только на текущей карте.');
    const out = await rconExec('sm_cam_clear', { timeout: 5000 });
    const err = rconPluginError(out);
    if (err) throw err;
    return json(res, 200, { ok: true, out });
  }

  if (p === '/console' && method === 'GET') {
    const want = Math.min(500, Math.max(20, Number(u.searchParams.get('lines')) || 200));
    try {
      const size = fs.statSync(CONSOLE_LOG).size;
      const start = Math.max(0, size - 256 * 1024);
      const fd = fs.openSync(CONSOLE_LOG, 'r');
      const buf = Buffer.alloc(size - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      fs.closeSync(fd);
      const lines = buf.toString('utf8').split(/\r?\n/);
      return json(res, 200, { lines: lines.slice(Math.max(0, lines.length - want)) });
    } catch {
      return json(res, 200, { lines: [] });
    }
  }

  if (p === '/console/download' && method === 'GET') {
    let text = '';
    try {
      const size = fs.statSync(CONSOLE_LOG).size;
      const start = Math.max(0, size - 1024 * 1024);
      const fd = fs.openSync(CONSOLE_LOG, 'r');
      const buf = Buffer.alloc(size - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      fs.closeSync(fd);
      text = buf.toString('utf8');
    } catch {
      text = 'Лог консоли пуст.';
    }
    const b = Buffer.from(text, 'utf8');
    res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Length': b.length,
      'Content-Disposition': 'attachment; filename="console.log"',
      'Cache-Control': 'no-store',
    });
    return res.end(b);
  }

  if (p === '/logs' && method === 'GET') {
    return json(res, 200, { logs: listLogs() });
  }

  if (p === '/logs/read' && method === 'GET') {
    return json(res, 200, readLogFile(String(u.searchParams.get('id') || ''), String(u.searchParams.get('name') || '')));
  }

  if (p === '/plugins' && method === 'GET') {
    return json(res, 200, { plugins: safePlugins() });
  }

  if (p === '/plugins/toggle' && method === 'POST') {
    b = await readBody(req);
    const name = String(b.name || '').replace(/\.smx$/i, '');
    if (!/^[A-Za-z0-9_.\-]+$/.test(name)) throw new Error('Недопустимое имя плагина.');
    const enable = !!b.enabled;
    movePlugin(name, enable);
    let rcon = '';
    if (await findHost()) {
      try {
        rcon = await rconExec((enable ? 'sm plugins load ' : 'sm plugins unload ') + name, { timeout: 4000 });
      } catch (e) { rcon = 'RCON: ' + e.message; }
    }
    return json(res, 200, { ok: true, rcon, plugins: safePlugins() });
  }

  if (p === '/configs' && method === 'GET') return json(res, 200, { files: listConfigs() });

  if (p === '/config' && method === 'GET') {
    const file = checkCfgName(u.searchParams.get('file') || '');
    return json(res, 200, { file: path.basename(file), content: fs.readFileSync(file, 'utf8') });
  }

  if (p === '/config' && method === 'POST') {
    b = await readBody(req);
    const file = checkCfgName(String(b.file || ''));
    backupFile(file);
    fs.writeFileSync(file, String(b.content ?? ''), 'utf8');
    return json(res, 200, { ok: true });
  }

  if (p === '/admins' && method === 'GET') return json(res, 200, { admins: readAdmins() });

  if (p === '/admins' && method === 'POST') {
    b = await readBody(req);
    const admin = {
      name: String(b.name || '').trim(),
      auth: ['steam', 'name', 'ip'].includes(b.auth) ? b.auth : 'steam',
      identity: String(b.identity || '').trim(),
      flags: String(b.flags || '').trim(),
      immunity: String(b.immunity || '0').trim(),
      password: String(b.password || '').trim(),
    };
    if (!admin.name || !admin.identity) throw new Error('Нужны имя и SteamID/IP.');
    if (/[{}"\r\n]/.test(admin.name) || /[{}"\r\n]/.test(admin.identity)) {
      throw new Error('Имя и SteamID/IP не должны содержать кавычки, фигурные скобки и переводы строк.');
    }
    if (admin.flags && !/^[a-z]+$/i.test(admin.flags)) throw new Error('Флаги — только латинские буквы, например abcdef.');
    if (/["\r\n]/.test(admin.password)) throw new Error('Пароль не должен содержать кавычки и переводы строк.');
    if (!/^\d+$/.test(admin.immunity)) admin.immunity = '0';
    const list = readAdmins();
    const idx = list.findIndex((a) => a.name.toLowerCase() === admin.name.toLowerCase());
    if (idx >= 0) {
      admin.group = list[idx].group || '';
      list[idx] = admin;
    } else {
      list.push(admin);
    }
    writeAdmins(list);
    let rcon = '';
    if (await findHost()) {
      try { rcon = await rconExec('sm_reloadadmins'); } catch (e) { rcon = 'RCON: ' + e.message; }
    }
    return json(res, 200, { ok: true, rcon, admins: list });
  }

  if (p === '/admins/delete' && method === 'POST') {
    b = await readBody(req);
    const name = String(b.name || '');
    const list = readAdmins().filter((a) => a.name !== name);
    writeAdmins(list);
    let rcon = '';
    if (await findHost()) {
      try { rcon = await rconExec('sm_reloadadmins'); } catch (e) { rcon = 'RCON: ' + e.message; }
    }
    return json(res, 200, { ok: true, rcon, admins: list });
  }

  if (p === '/maps' && method === 'GET') {
    return json(res, 200, {
      maps: listMaps(),
      cycle: readMapcycle(config.mapcycle),
      cycles: MAP_CYCLES,
      active: checkCycle(config.mapcycle),
      current: mapFromLog(),
    });
  }

  if (p === '/mapcycle' && method === 'GET') {
    const file = checkCycle(u.searchParams.get('file') || config.mapcycle);
    return json(res, 200, { file, cycle: readMapcycle(file) });
  }

  if (p === '/maps/change' && method === 'POST') {
    b = await readBody(req);
    const map = String(b.map || '');
    if (!listMaps().includes(map)) throw new Error('Нет такой карты: ' + map);
    const out = await rconExec('changelevel ' + map, { timeout: 6000 });
    stateCache.at = 0;
    return json(res, 200, { ok: true, out });
  }

  if (p === '/mapcycle' && method === 'POST') {
    b = await readBody(req);
    const file = checkCycle(b.file || config.mapcycle);
    writeMapcycle(Array.isArray(b.maps) ? b.maps : [], file);
    return json(res, 200, { ok: true, file, cycle: readMapcycle(file) });
  }

  if (p === '/modes' && method === 'GET') {
    return json(res, 200, {
      types: listModes(),
      current: {
        gameType: config.gameType,
        gameMode: config.gameMode,
        skirmishId: config.skirmishId || 0,
        mapcycle: checkCycle(config.mapcycle),
      },
    });
  }

  if (p === '/modes/apply' && method === 'POST') {
    b = await readBody(req);
    const gt = Number(b.gameType);
    const gm = Number(b.gameMode);
    if (!Number.isInteger(gt) || !Number.isInteger(gm)) throw new Error('Плохие номера режима.');
    config.gameType = gt;
    config.gameMode = gm;
    config.skirmishId = 0; // normal mode turns off hidden skirmish modes
    config.mapcycle = cycleForMode(gt, gm);
    saveConfig(config);
    const results = [];
    if (await findHost()) {
      try {
        results.push(await rconExec('sv_skirmish_id 0'));
        results.push(await rconExec('sv_game_mode_flags 0'));
        results.push(await rconExec('game_type ' + gt));
        results.push(await rconExec('game_mode ' + gm));
        results.push(await rconExec('mapcyclefile ' + config.mapcycle));
        const cur = (await getState()).map;
        if (cur) results.push(await rconExec('changelevel ' + cur, { timeout: 6000 }));
      } catch (e) { results.push('RCON: ' + e.message); }
      stateCache.at = 0;
    }
    return json(res, 200, { ok: true, out: results.join('\n').trim() });
  }

  if (p === '/skirmish' && method === 'POST') {
    b = await readBody(req);
    const id = Number(b.id);
    const s = SKIRMISHES[id];
    if (!s) throw new Error('Неизвестный скрытый режим.');
    config.skirmishId = id;
    config.gameType = s.gameType;
    config.gameMode = s.gameMode;
    config.mapcycle = cycleForSkirmish(id);
    saveConfig(config);
    const results = [];
    if (await findHost()) {
      try {
        results.push(await rconExec('sv_skirmish_id ' + id));
        results.push(await rconExec('sv_game_mode_flags ' + s.flags));
        results.push(await rconExec('game_type ' + s.gameType));
        results.push(await rconExec('game_mode ' + s.gameMode));
        results.push(await rconExec('mapcyclefile ' + config.mapcycle));
        const cur = (await getState()).map;
        if (cur) results.push(await rconExec('changelevel ' + cur, { timeout: 6000 }));
      } catch (e) { results.push('RCON: ' + e.message); }
      stateCache.at = 0;
    }
    return json(res, 200, { ok: true, out: results.join('\n').trim(), skirmishId: id });
  }

  if (p === '/backups' && method === 'GET') {
    return json(res, 200, { backups: readBackupIndex().slice(0, 100) });
  }

  if (p === '/backups/create' && method === 'POST') {
    b = await readBody(req);
    const file = checkCfgName(String(b.file || ''));
    const id = backupFile(file);
    if (!id) throw new Error('Не удалось сделать копию.');
    return json(res, 200, { ok: true, id, backups: readBackupIndex().slice(0, 100) });
  }

  if (p === '/backups/restore' && method === 'POST') {
    b = await readBody(req);
    const info = restoreBackup(String(b.id || ''));
    return json(res, 200, { ok: true, source: info.source, backups: readBackupIndex().slice(0, 100) });
  }

  if (p === '/backups/delete' && method === 'POST') {
    b = await readBody(req);
    const id = String(b.id || '');
    const list = readBackupIndex();
    const entry = list.find((x) => x.id === id);
    if (!entry) throw new Error('Копия не найдена.');
    try { fs.unlinkSync(path.join(BACKUP_DIR, entry.file)); } catch {}
    writeBackupIndex(list.filter((x) => x.id !== id));
    return json(res, 200, { ok: true, backups: readBackupIndex().slice(0, 100) });
  }

  if (p === '/commands' && method === 'GET') {
    return json(res, 200, listCommands());
  }

  if (p === '/health' && method === 'GET') {
    return json(res, 200, readHealth());
  }

  if (p === '/quick' && method === 'GET') {
    const live = {};
    const running = !!(await findHost());
    if (running) {
      const cvars = [['friendlyFire', 'mp_friendlyfire'], ['botDifficulty', 'bot_difficulty'], ['botQuota', 'bot_quota'], ['startMoney', 'mp_startmoney']];
      await Promise.all(cvars.map(async ([key, cvar]) => {
        try {
          const r = await rconExec(cvar);
          const m = /=\s*"([^"]*)"/.exec(r);
          if (m) live[key] = m[1];
        } catch {}
      }));
    }
    return json(res, 200, { settings: config.quick, maxplayers: config.maxplayers || 0, live, running });
  }

  if (p === '/quick' && method === 'POST') {
    b = await readBody(req);
    const q = config.quick;
    const int = (v, lo, hi, def) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : def;
    };
    if (b.friendlyFire !== undefined) q.friendlyFire = b.friendlyFire ? 1 : 0;
    if (b.botDifficulty !== undefined) q.botDifficulty = int(b.botDifficulty, 0, 3, 1);
    if (b.botQuota !== undefined) q.botQuota = int(b.botQuota, 0, 30, 0);
    if (b.infiniteMoney !== undefined) q.infiniteMoney = !!b.infiniteMoney;
    if (b.maxplayers !== undefined) config.maxplayers = int(b.maxplayers, 0, 64, 0);
    saveConfig(config);

    const results = [];
    if (await findHost()) {
      const cmds = [
        'mp_friendlyfire ' + q.friendlyFire,
        'bot_difficulty ' + q.botDifficulty,
        'bot_quota ' + q.botQuota,
      ];
      if (q.infiniteMoney) cmds.push('mp_startmoney 16000', 'mp_maxmoney 16000', 'mp_playercashawards 0', 'mp_teamcashawards 0');
      else cmds.push('mp_startmoney 800', 'mp_maxmoney 16000', 'mp_playercashawards 1', 'mp_teamcashawards 1');
      for (const c of cmds) {
        try { results.push((await rconExec(c)).trim()); } catch (e) { results.push('RCON: ' + e.message); break; }
      }
      stateCache.at = 0;
    }
    return json(res, 200, { ok: true, out: results.filter(Boolean).join('\n'), settings: q, maxplayers: config.maxplayers, restart: config.maxplayers > 0 });
  }

  if (p === '/settings' && method === 'GET') {
    return json(res, 200, {
      settings: config,
      panel: { host: HOST, port: PORT, root: ROOT },
    });
  }

  if (p === '/settings' && method === 'POST') {
    b = await readBody(req);
    const before = {
      port: config.port,
      tickrate: config.tickrate,
      map: config.map,
      extraArgs: config.extraArgs,
      rconPassword: config.rconPassword,
    };
    if (b.port !== undefined) {
      const v = Number(b.port);
      if (!Number.isInteger(v) || v < 1 || v > 65535) throw new Error('Плохой порт.');
      config.port = v;
    }
    if (b.tickrate !== undefined) {
      const v = Number(b.tickrate);
      if (!Number.isInteger(v) || v < 1 || v > 300) throw new Error('Плохой tickrate.');
      config.tickrate = v;
    }
    if (b.map !== undefined) {
      const v = String(b.map);
      if (!listMaps().includes(v)) throw new Error('Нет такой карты: ' + v);
      config.map = v;
    }
    if (b.extraArgs !== undefined) {
      const v = String(b.extraArgs).slice(0, 2000);
      if (/[\r\n]/.test(v)) throw new Error('Доп. аргументы не должны содержать перевод строки.');
      config.extraArgs = v;
    }
    if (b.rconPassword !== undefined) {
      const v = String(b.rconPassword).trim();
      if (/[\r\n"]/.test(v)) throw new Error('Пароль не должен содержать кавычки и переводы строк.');
      config.rconPassword = v;
      setServerCfg('rcon_password', v || null);
    }
    saveConfig(config);
    const restartRequired = before.port !== config.port || before.tickrate !== config.tickrate ||
      before.map !== config.map || before.extraArgs !== config.extraArgs ||
      before.rconPassword !== config.rconPassword;
    return json(res, 200, { ok: true, settings: config, restartRequired, running: !!(await findHost()) });
  }

  json(res, 404, { error: 'Неизвестный запрос: ' + method + ' ' + p });
}

function setServerCfg(name, value) {
  backupFile(SERVER_CFG);
  let text = '';
  try { text = fs.readFileSync(SERVER_CFG, 'utf8'); } catch { text = ''; }
  const re = new RegExp('^[ \\t]*' + name + '[ \\t]+.*(\\r?\\n)?', 'im');
  if (value === null || value === '') {
    text = text.replace(re, '');
  } else {
    const line = name + ' "' + String(value).replace(/"/g, '') + '"';
    if (re.test(text)) text = text.replace(re, line + '\r\n');
    else text = text.replace(/\s*$/, '') + '\r\n' + line + '\r\n';
  }
  fs.writeFileSync(SERVER_CFG, text, 'utf8');
}

// RCON is what makes the live part of the panel work. If there is no password
// anywhere yet, generate one and put it into server.cfg (applies after restart).
try {
  if (!config.rconPassword) {
    const v = cfgGet(fs.readFileSync(SERVER_CFG, 'utf8'), 'rcon_password');
    if (v) {
      config.rconPassword = v;
      saveConfig(config);
    } else {
      const generated = crypto.randomBytes(12).toString('hex').slice(0, 16);
      config.rconPassword = generated;
      setServerCfg('rcon_password', generated);
      saveConfig(config);
      console.log('RCON пароль был пуст — создан новый и записан в server.cfg.');
      console.log('Чтобы RCON заработал, перезапусти сервер (кнопка «Перезапустить»).');
    }
  }
} catch {}

// ---------------- start ----------------

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://' + HOST);
  if (!u.pathname.startsWith('/api/')) return serveStatic(res, u.pathname);
  api(req, res, u).catch((err) => json(res, 400, { error: err.message }));
});

server.on('error', (e) => {
  console.error('Ошибка панели: ' + e.message);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('Панель сервера: http://' + HOST + ':' + PORT);
  console.log('Папка сервера: ' + ROOT);
});
