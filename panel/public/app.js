const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

let toastTimer = null;
function toast(msg, isErr) {
  const t = $('#toast');
  t.textContent = msg || '';
  t.className = 'toast show' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, isErr ? 8000 : 5000);
}

async function api(path, method = 'GET', body) {
  const res = await fetch('/api' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Ошибка запроса');
  return data;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v, def = '—') => (v === null || v === undefined || v === '' ? def : v);
function fmtBytes(n) {
  const b = Number(n) || 0;
  if (b < 1024) return b + ' Б';
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' КБ';
  return (b / 1024 / 1024).toFixed(1) + ' МБ';
}
function fmtDate(v) {
  try { return new Date(v).toLocaleString(); } catch { return String(v || ''); }
}
const storage = {
  get(k, def) { try { const v = localStorage.getItem(k); return v === null ? def : JSON.parse(v); } catch { return def; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

// ---------- copy ----------

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch { return false; }
  }
}

// ---------- tabs ----------

const loaders = {};
const TAB_KEY = 'csco.panel.tab';
const TABS = ['server', 'players', 'radar', 'plugins', 'commands', 'configs', 'admins', 'maps', 'modes', 'health', 'settings'];

function showTab(name, persist = true) {
  if (!TABS.includes(name)) name = 'server';
  const current = $('.tab-page.active');
  const currentName = current ? current.id.replace(/^tab-/, '') : null;
  $$('.nav').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $$('.tab-page').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + name));
  if (persist) storage.set(TAB_KEY, name);
  if (currentName !== name && loaders[name]) loaders[name]().catch((e) => toast(e.message, true));
}

$$('.nav').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

// ---------- state ----------

let serverState = null;
let stateBusy = false;

function renderJoin(s) {
  const line = s.connect || '';
  $('#joinCmd').textContent = line || 'Адрес не найден';
  $('#btnCopyConnect').disabled = !line;
  $('#joinStatus').textContent = s.running ? 'Сервер работает' : 'Сервер остановлен — друзья пока не зайдут';

  const rows = (s.addresses || []).map((a) => {
    const addr = a.address + ':' + s.port;
    const primary = a.address === s.connectHost;
    const mark = primary ? (s.running ? ' · текущий' : ' · основной') : '';
    return `<div class="item"><span class="name">${esc(a.name)}${mark}</span>` +
      `<span class="addr">${esc(addr)}</span>` +
      `<button class="btn small" data-copy="connect ${esc(addr)}">Копировать</button></div>`;
  });
  $('#joinAddrs').innerHTML = rows.join('') || '<p class="hint">Сетевые адреса не найдены.</p>';
}

function applyState(s) {
  serverState = s;
  $('#stateDot').className = 'dot ' + (s.running ? 'on' : 'off');
  $('#stateText').textContent = s.running ? 'Сервер работает' : 'Сервер остановлен';

  const badge = $('#srvBadge');
  badge.textContent = s.running ? 'работает' : 'остановлен';
  badge.className = 'pill ' + (s.running ? 'ok' : 'off');

  $('#srvState').textContent = s.running ? 'Работает' : 'Остановлен';
  $('#srvHostname').textContent = s.hostname || 'hostname не получен';
  $('#srvMap').textContent = s.running ? (s.map || '—') : '—';
  $('#srvMode').textContent = 'game_type ' + num(s.gameType) + ' / game_mode ' + num(s.gameMode) +
    (s.skirmishId ? ' · skirmish ' + s.skirmishId : '');
  $('#srvPlayers').textContent = s.players === null || s.players === undefined
    ? '—'
    : s.players + (s.maxplayers ? ' / ' + s.maxplayers : '');
  $('#srvPlayersSub').textContent = s.humans === null || s.humans === undefined
    ? (s.running ? 'RCON не ответил' : 'сервер остановлен')
    : s.humans + ' людей · ' + num(s.bots, 0) + ' ботов';
  $('#srvPort').textContent = s.port || '—';
  $('#srvRcon').textContent = !s.rconConfigured ? 'пароль не задан' : (s.rconOk ? 'подключён' : 'нет ответа');

  $('#btnStart').disabled = s.running;
  $('#btnStop').disabled = !s.running;
  $('#btnRestart').disabled = !s.running;
  $('#serverActionHint').textContent = s.running
    ? 'Окно srcds закрывать нельзя — останавливай кнопкой.'
    : 'Первый запуск занимает несколько секунд.';

  const banner = $('#rconBanner');
  if (s.running && !s.rconOk) {
    banner.hidden = false;
    banner.className = 'banner warn';
    banner.innerHTML = s.rconConfigured
      ? 'RCON не отвечает. Пароль записан в <b>server.cfg</b>, но сервер мог стартовать со старым. Перезапусти сервер, затем обнови страницу.'
      : 'RCON-пароль не задан. Открой <b>Настройки</b> и задай пароль — без него не работают кик, смена карты и плагины.';
  } else {
    banner.hidden = true;
  }

  renderSettingsBanner();
  renderJoin(s);
}

async function refreshState() {
  if (stateBusy) return;
  stateBusy = true;
  try {
    const s = await api('/state');
    applyState(s);
  } catch {
    $('#stateText').textContent = 'Панель недоступна';
    $('#stateDot').className = 'dot off';
  } finally {
    stateBusy = false;
  }
}

$('#joinAddrs').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-copy]');
  if (!btn) return;
  const ok = await copyText(btn.dataset.copy);
  toast(ok ? 'Скопировано: ' + btn.dataset.copy : 'Не удалось скопировать', !ok);
});

$('#btnCopyConnect').addEventListener('click', async () => {
  const ok = await copyText($('#joinCmd').textContent);
  toast(ok ? 'Скопировано: ' + $('#joinCmd').textContent : 'Не удалось скопировать', !ok);
});

$('#btnStart').addEventListener('click', async () => {
  const b = $('#btnStart');
  b.disabled = true;
  b.textContent = 'Запуск…';
  try {
    await api('/server/start', 'POST');
    toast('Сервер запускается. Первый запуск занимает несколько секунд.');
    setTimeout(refreshState, 2500);
  } catch (e) { toast(e.message, true); }
  b.textContent = 'Запустить';
  b.disabled = false;
});

$('#btnStop').addEventListener('click', async () => {
  if (!confirm('Остановить сервер? Все игроки будут отключены.')) return;
  const b = $('#btnStop');
  b.disabled = true;
  b.textContent = 'Остановка…';
  try {
    await api('/server/stop', 'POST');
    toast('Сервер остановлен.');
  } catch (e) { toast(e.message, true); }
  b.textContent = 'Остановить';
  b.disabled = false;
  refreshState();
});

$('#btnRestart').addEventListener('click', async () => {
  if (!confirm('Перезапустить сервер? Игроки будут отключены на время загрузки.')) return;
  const b = $('#btnRestart');
  b.disabled = true;
  b.textContent = 'Перезапуск…';
  try {
    await api('/server/restart', 'POST');
    toast('Сервер перезапущен.');
    setTimeout(refreshState, 2500);
  } catch (e) { toast(e.message, true); }
  b.textContent = 'Перезапустить';
  b.disabled = false;
});

// ---------- console ----------

let consoleLines = [];
let consoleFiltered = [];
let consoleBusy = false;

function renderConsole() {
  const el = $('#console');
  const f = $('#consoleFilter').value.trim().toLowerCase();
  consoleFiltered = f ? consoleLines.filter((l) => l.toLowerCase().includes(f)) : consoleLines;
  const box = document.createDocumentFragment();
  for (const line of consoleFiltered) {
    const div = document.createElement('div');
    div.textContent = line;
    if (/error|failed|не удалось|ошиб/i.test(line)) div.className = 'ln-err';
    else if (/warn|warning|предупр/i.test(line)) div.className = 'ln-warn';
    box.appendChild(div);
  }
  const prevScroll = el.scrollTop;
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  el.replaceChildren(box);
  if ($('#consoleFollow').checked && (atBottom || f)) el.scrollTop = el.scrollHeight;
  else el.scrollTop = prevScroll;
  $('#consoleInfo').textContent = consoleFiltered.length + ' строк' +
    (f ? ' из ' + consoleLines.length : '') + ' · обновлено ' + new Date().toLocaleTimeString();
}

async function refreshConsole() {
  if (consoleBusy) return;
  consoleBusy = true;
  try {
    const d = await api('/console?lines=400');
    consoleLines = d.lines || [];
    renderConsole();
  } catch {
    // keep previous output
  } finally {
    consoleBusy = false;
  }
}

$('#consoleFilter').addEventListener('input', renderConsole);
$('#consoleFollow').addEventListener('change', () => { if ($('#consoleFollow').checked) renderConsole(); });
$('#btnConsoleCopy').addEventListener('click', async () => {
  const text = consoleFiltered.join('\n');
  const ok = await copyText(text);
  toast(ok ? 'Консоль скопирована (' + consoleFiltered.length + ' строк).' : 'Не удалось скопировать', !ok);
});

// ---------- RCON ----------

const RCON_HISTORY_KEY = 'csco.panel.rconHistory';
let rconHistory = storage.get(RCON_HISTORY_KEY, []);
let rconPos = -1;

function pushRconHistory(cmd) {
  rconHistory = [cmd, ...rconHistory.filter((x) => x !== cmd)].slice(0, 50);
  storage.set(RCON_HISTORY_KEY, rconHistory);
  rconPos = -1;
}

$('#rconCmd').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  if (!rconHistory.length) return;
  e.preventDefault();
  if (e.key === 'ArrowUp') rconPos = Math.min(rconPos + 1, rconHistory.length - 1);
  else rconPos = Math.max(rconPos - 1, -1);
  $('#rconCmd').value = rconPos >= 0 ? rconHistory[rconPos] : '';
});

$('#rconQuick').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-cmd]');
  if (!chip) return;
  $('#rconCmd').value = chip.dataset.cmd;
  $('#rconCmd').focus();
});

$('#rconForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const cmd = $('#rconCmd').value.trim();
  if (!cmd) return;
  pushRconHistory(cmd);
  $('#rconOut').textContent = '…';
  try {
    const d = await api('/rcon', 'POST', { cmd });
    $('#rconOut').textContent = d.out || '(команда выполнена, ответа нет)';
    refreshState();
    refreshConsole();
  } catch (err) {
    $('#rconOut').textContent = err.message;
  }
});

// ---------- quick settings ----------

async function loadQuick() {
  try {
    const d = await api('/quick');
    $('#qFf').checked = !!Number(d.settings.friendlyFire);
    $('#qDiff').value = String(d.settings.botDifficulty);
    $('#qQuota').value = d.settings.botQuota;
    $('#qMoney').checked = !!d.settings.infiniteMoney;
    $('#qMax').value = d.maxplayers;
  } catch {}
}

$('#btnQuick').addEventListener('click', async () => {
  const b = $('#btnQuick');
  b.disabled = true;
  try {
    const d = await api('/quick', 'POST', {
      friendlyFire: $('#qFf').checked,
      botDifficulty: Number($('#qDiff').value),
      botQuota: Number($('#qQuota').value),
      infiniteMoney: $('#qMoney').checked,
      maxplayers: Number($('#qMax').value),
    });
    let msg = 'Настройки сохранены.';
    if (d.out) msg += '\n' + d.out;
    if (d.maxplayers > 0) msg += '\nЛимит игроков применится после перезапуска сервера.';
    toast(msg);
    loadQuick();
    refreshState();
  } catch (e) { toast(e.message, true); }
  b.disabled = false;
});

// ---------- players ----------

let playersBusy = false;

function stateRu(state) {
  return ({
    active: 'играет',
    spawning: 'спавн',
    connecting: 'подключение',
    challenge: 'авторизация',
    connected: 'подключён',
    disconnecting: 'выходит',
    zombie: 'зомби',
    bot: 'бот',
  })[state] || state || '—';
}

function renderPlayers(d) {
  const c = d.counts || {};
  $('#playersPill').textContent = c.total === undefined
    ? '—'
    : `${c.humans ?? 0} людей · ${c.bots ?? 0} ботов · ${c.total}${c.max ? ' / ' + c.max : ''}`;
  $('#playersPill').className = 'pill ' + (c.total ? 'ok' : '');
  $('#playersOff').hidden = true;

  const rows = (d.players || []).map((p) => {
    const ping = p.ping === null || p.ping === undefined ? '—' : p.ping;
    const pingCls = typeof ping === 'number' ? (ping < 60 ? 'ping-good' : ping < 120 ? 'ping-mid' : 'ping-bad') : '';
    return `<tr>
      <td class="mono">${p.userid}</td>
      <td class="name-cell">${esc(p.name)}${p.bot ? ' <span class="pill">бот</span>' : ''}</td>
      <td class="mono">${esc(p.uniqueid || '—')}</td>
      <td class="mono ${pingCls}">${esc(ping)}</td>
      <td class="mono">${p.loss === null || p.loss === undefined ? '—' : p.loss}</td>
      <td class="mono">${esc(p.time || '—')}</td>
      <td>${esc(stateRu(p.state))}</td>
      <td class="actions">
        <button class="btn small" data-kick="${p.userid}" data-name="${esc(p.name)}">Кик</button>
        <button class="btn small danger" data-ban="${p.userid}" data-name="${esc(p.name)}">Бан</button>
      </td>
    </tr>`;
  });
  $('#playersBody').innerHTML = rows.join('') ||
    '<tr><td colspan="8" class="empty">На сервере нет игроков.</td></tr>';
}

function showPlayersOff() {
  $('#playersOff').hidden = false;
  $('#playersPill').textContent = 'сервер остановлен';
  $('#playersPill').className = 'pill off';
  $('#playersBody').innerHTML = '<tr><td colspan="8" class="empty">Сервер остановлен.</td></tr>';
}

async function refreshPlayers(silent) {
  if (serverState && !serverState.running) {
    showPlayersOff();
    if (!silent) toast('Сервер не запущен.', true);
    return;
  }
  if (playersBusy) return;
  playersBusy = true;
  try {
    const d = await api('/players');
    renderPlayers(d);
  } catch (e) {
    $('#playersOff').hidden = false;
    $('#playersPill').textContent = 'нет связи';
    $('#playersPill').className = 'pill off';
    $('#playersBody').innerHTML = '<tr><td colspan="8" class="empty">Список недоступен.</td></tr>';
    if (!silent) toast(e.message, true);
  } finally {
    playersBusy = false;
  }
}

loaders.players = async () => { await refreshPlayers(true); };
$('#btnPlayersRefresh').addEventListener('click', () => refreshPlayers(false));

$('#playersBody').addEventListener('click', async (e) => {
  const kick = e.target.closest('button[data-kick]');
  const ban = e.target.closest('button[data-ban]');
  const btn = kick || ban;
  if (!btn) return;
  const userid = Number(btn.dataset.kick || btn.dataset.ban);
  const name = btn.dataset.name || ('#' + userid);
  const reason = $('#actionReason').value.trim() || 'Кикнут админом';
  btn.disabled = true;
  try {
    if (kick) {
      if (!confirm('Кикнуть игрока «' + name + '»?\nПричина: ' + reason)) { btn.disabled = false; return; }
      await api('/players/kick', 'POST', { userid, reason });
      toast('Кикнут: ' + name);
    } else {
      const minutes = Number($('#banMinutes').value) || 0;
      const when = minutes === 0 ? 'навсегда' : 'на ' + minutes + ' мин.';
      if (!confirm('Забанить игрока «' + name + '» ' + when + '?\nПричина: ' + reason)) { btn.disabled = false; return; }
      await api('/players/ban', 'POST', { userid, minutes, reason });
      toast('Забанен: ' + name + ' (' + when + ')');
    }
    await refreshPlayers(true);
    refreshState();
  } catch (err) {
    toast(err.message, true);
    btn.disabled = false;
  }
});

$('#sayForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('#sayText').value.trim();
  if (!text) return;
  try {
    await api('/say', 'POST', { text });
    $('#sayText').value = '';
    toast('Сообщение отправлено в чат.');
  } catch (err) { toast(err.message, true); }
});

// ---------- plugins ----------

let pluginsCache = [];

function renderPlugins(plugins) {
  pluginsCache = plugins || [];
  const f = $('#pluginSearch').value.trim().toLowerCase();
  const list = pluginsCache.filter((p) => !f || p.name.toLowerCase().includes(f));
  const enabled = pluginsCache.filter((p) => p.enabled).length;
  $('#pluginsPill').textContent = `${enabled} включено · ${pluginsCache.length - enabled} выключено`;
  $('#pluginsPill').className = 'pill ' + (enabled ? 'ok' : '');

  const el = $('#pluginList');
  if (!list.length) {
    el.innerHTML = '<p class="hint">' + (pluginsCache.length ? 'Ничего не найдено.' : 'Плагины не найдены.') + '</p>';
    return;
  }
  el.innerHTML = list.map((p) => `
    <div class="item ${p.enabled ? '' : 'off'}">
      <span class="name">${esc(p.name)}</span>
      <span class="meta">${p.enabled ? 'включён' : 'выключен'}</span>
      <label class="switch" title="${p.enabled ? 'Выключить' : 'Включить'}">
        <input type="checkbox" data-plugin="${esc(p.name)}" ${p.enabled ? 'checked' : ''}>
        <span class="slider"></span>
      </label>
    </div>`).join('');
  el.querySelectorAll('input[data-plugin]').forEach((cb) => {
    cb.addEventListener('change', () => togglePlugin(cb));
  });
}

async function togglePlugin(cb) {
  const name = cb.dataset.plugin;
  cb.disabled = true;
  try {
    const d = await api('/plugins/toggle', 'POST', { name, enabled: cb.checked });
    renderPlugins(d.plugins);
    if (d.rcon && /ошиб|error|fail/i.test(d.rcon)) toast(d.rcon, true);
    else toast((cb.checked ? 'Включён: ' : 'Выключен: ') + name);
  } catch (e) {
    cb.checked = !cb.checked;
    toast(e.message, true);
  }
  cb.disabled = false;
}

loaders.plugins = async () => {
  const d = await api('/plugins');
  renderPlugins(d.plugins);
};

$('#pluginSearch').addEventListener('input', () => renderPlugins(pluginsCache));
$('#btnPluginsRefresh').addEventListener('click', () => loaders.plugins().catch((e) => toast(e.message, true)));

// ---------- commands ----------

let commandGroups = [];

function renderCommands(filter) {
  const f = String(filter || '').trim().toLowerCase();
  const parts = [];
  let shown = 0;
  for (const g of commandGroups) {
    const cmds = g.commands.filter((c) => !f ||
      c.cmd.toLowerCase().includes(f) ||
      (c.desc || '').toLowerCase().includes(f) ||
      (c.descEn || '').toLowerCase().includes(f) ||
      g.name.toLowerCase().includes(f) ||
      (c.flagsLetters || '').includes(f));
    if (!cmds.length) continue;
    shown += cmds.length;
    parts.push('<div class="cmd-group"><div class="cmd-head">' +
      `<span class="cmd-plugin">${esc(g.name)}</span>` +
      `<span class="hint">${cmds.length} · ${g.enabled ? 'включён' : 'выключен'}</span></div>` +
      cmds.map((c) => `<div class="cmd-row" data-cmd="${esc(c.cmd)}" title="Вставить в RCON">` +
        `<code class="cmd-name">${esc(c.cmd)}</code>` +
        (c.type === 'admin'
          ? `<span class="badge">${esc(c.flags || 'ADMIN')}${c.flagsLetters ? ' · ' + esc(c.flagsLetters) : ''}</span>`
          : `<span class="badge srv">${c.type === 'server' ? 'сервер' : 'игрок'}</span>`) +
        `<span class="cmd-desc"${c.descEn ? ` title="${esc(c.descEn)}"` : ''}>${esc(c.desc || 'Без описания')}</span></div>`).join('') +
      '</div>');
  }
  $('#cmdList').innerHTML = parts.join('') || '<p class="hint">Ничего не найдено.</p>';
  $('#cmdCount').textContent = shown + ' команд';
}

loaders.commands = async () => {
  const d = await api('/commands');
  commandGroups = d.groups || [];
  renderCommands($('#cmdSearch').value);
};

$('#cmdSearch').addEventListener('input', (e) => renderCommands(e.target.value));

$('#cmdList').addEventListener('click', async (e) => {
  const row = e.target.closest('.cmd-row[data-cmd]');
  if (!row) return;
  $('#rconCmd').value = row.dataset.cmd;
  const ok = await copyText(row.dataset.cmd);
  showTab('server');
  $('#rconCmd').focus();
  toast(ok ? 'Команда вставлена в RCON и скопирована.' : 'Команда вставлена в RCON.');
});

// ---------- configs ----------

let cfgFiles = [];
let cfgLoadedContent = null;
let configsOpened = false;

function updateCfgDirty() {
  const dirty = cfgLoadedContent !== null && $('#cfgText').value !== cfgLoadedContent;
  $('#cfgDirty').textContent = dirty ? 'есть несохранённые изменения' : '';
  $('#cfgDirty').className = dirty ? 'hint warn' : 'hint';
  $('#cfgText').classList.toggle('dirty', dirty);
}

loaders.configs = async () => {
  const d = await api('/configs');
  cfgFiles = d.files || [];
  $('#cfgPill').textContent = cfgFiles.length + ' файлов';
  loadBackups();
  const sel = $('#cfgSelect');
  const cur = sel.value || 'server.cfg';
  sel.innerHTML = cfgFiles.map((f) => `<option ${f === cur ? 'selected' : ''}>${esc(f)}</option>`).join('');
  // Keep unsaved edits when the user just switches tabs. Re-opening is
  // available through «Открыть заново» and by choosing another file.
  if (!configsOpened) {
    await openCfg();
    configsOpened = true;
  }
};

async function openCfg() {
  const file = $('#cfgSelect').value;
  if (!file) return;
  try {
    const d = await api('/config?file=' + encodeURIComponent(file));
    // Textareas always normalise CRLF to LF, so compare normalised text.
    const content = String(d.content).replace(/\r\n?/g, '\n');
    cfgLoadedContent = content;
    $('#cfgText').value = content;
    $('#cfgPath').textContent = 'csco/csgo/cfg/' + d.file;
    updateCfgDirty();
    // Browsers may restore the previous textarea value after load; put the
    // freshly loaded file back once restoration has settled.
    setTimeout(() => {
      if ($('#cfgSelect').value === d.file && $('#cfgText').value !== content) {
        $('#cfgText').value = content;
        updateCfgDirty();
      }
    }, 250);
  } catch (e) { toast(e.message, true); }
}

$('#cfgSelect').addEventListener('change', () => {
  if (cfgLoadedContent !== null && $('#cfgText').value !== cfgLoadedContent &&
      !confirm('Есть несохранённые изменения. Открыть другой конфиг?')) {
    return;
  }
  openCfg();
});
$('#btnCfgReload').addEventListener('click', () => {
  if (cfgLoadedContent !== null && $('#cfgText').value !== cfgLoadedContent &&
      !confirm('Отменить несохранённые изменения?')) return;
  openCfg();
});
$('#cfgText').addEventListener('input', updateCfgDirty);

$('#btnCfgSave').addEventListener('click', async () => {
  try {
    const file = $('#cfgSelect').value;
    await api('/config', 'POST', { file, content: $('#cfgText').value });
    cfgLoadedContent = $('#cfgText').value;
    updateCfgDirty();
    toast('Сохранено: ' + file + '. Для части настроек нужен перезапуск карты или сервера.');
  } catch (e) { toast(e.message, true); }
});

// ---------- backups ----------

function renderBackups(list) {
  const el = $('#backupList');
  if (!list.length) { el.innerHTML = '<p class="hint">Копий пока нет.</p>'; return; }
  el.innerHTML = list.map((b) => `<div class="item">
      <span class="name">${esc(b.name)}</span>
      <span class="meta">${esc(b.source)} · ${esc(fmtDate(b.created))} · ${esc(fmtBytes(b.size))}</span>
      <button class="btn small" data-restore="${esc(b.id)}">Вернуть</button>
      <button class="btn small danger" data-delbackup="${esc(b.id)}">Удалить</button>
    </div>`).join('');

  el.querySelectorAll('button[data-restore]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Вернуть эту копию? Текущий файл сначала будет сохранён в копии.')) return;
      btn.disabled = true;
      try {
        const d = await api('/backups/restore', 'POST', { id: btn.dataset.restore });
        toast('Восстановлено: ' + d.source);
        await loadBackups();
        if (d.source.endsWith('/' + $('#cfgSelect').value)) openCfg();
      } catch (e) { toast(e.message, true); btn.disabled = false; }
    });
  });

  el.querySelectorAll('button[data-delbackup]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Удалить эту резервную копию? Действие необратимо.')) return;
      btn.disabled = true;
      try {
        const d = await api('/backups/delete', 'POST', { id: btn.dataset.delbackup });
        renderBackups(d.backups || []);
        toast('Копия удалена.');
      } catch (e) { toast(e.message, true); btn.disabled = false; }
    });
  });
}

async function loadBackups() {
  try {
    const d = await api('/backups');
    renderBackups(d.backups || []);
  } catch (e) { toast(e.message, true); }
}

$('#btnBackupRefresh').addEventListener('click', loadBackups);
$('#btnBackupNow').addEventListener('click', async () => {
  const file = $('#cfgSelect').value;
  if (!file) return;
  try {
    const d = await api('/backups/create', 'POST', { file });
    renderBackups(d.backups || []);
    toast('Копия сделана: ' + file);
  } catch (e) { toast(e.message, true); }
});

// ---------- admins ----------

function renderAdmins(list) {
  const el = $('#adminList');
  if (!list.length) { el.innerHTML = '<p class="hint">Админов пока нет. Добавь первого через форму выше.</p>'; return; }
  el.innerHTML = list.map((a) => `
    <div class="item">
      <span class="name">${esc(a.name)}</span>
      <span class="meta">${esc(a.auth)}: ${esc(a.identity)} · флаги ${esc(a.flags || '—')} · иммунитет ${esc(a.immunity || '0')}</span>
      <button class="btn small danger" data-del="${esc(a.name)}">Удалить</button>
    </div>`).join('');
  el.querySelectorAll('button[data-del]').forEach((b) => {
    b.addEventListener('click', async () => {
      if (!confirm('Удалить админа «' + b.dataset.del + '»?')) return;
      try {
        const d = await api('/admins/delete', 'POST', { name: b.dataset.del });
        renderAdmins(d.admins);
        toast('Удалён: ' + b.dataset.del + (d.rcon ? '\n' + d.rcon : ''));
      } catch (e) { toast(e.message, true); }
    });
  });
}

loaders.admins = async () => {
  const d = await api('/admins');
  renderAdmins(d.admins);
};

$('#adminForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const d = await api('/admins', 'POST', {
      name: $('#admName').value,
      auth: $('#admAuth').value,
      identity: $('#admIdentity').value,
      flags: $('#admFlags').value,
      immunity: $('#admImmunity').value,
      password: $('#admPassword').value,
    });
    renderAdmins(d.admins);
    toast('Админ сохранён.' + (d.rcon ? '\n' + d.rcon : ''));
    $('#adminForm').reset();
    $('#admFlags').value = 'abcdefghijk';
    $('#admImmunity').value = '50';
  } catch (err) { toast(err.message, true); }
});

// ---------- maps ----------

let allMaps = [];
let allCycles = [];

const CYCLE_LABELS = {
  'mapcycle.txt': 'Классика и заложники',
  'mapcycle_armsrace.txt': 'Arms Race / Deathmatch',
  'mapcycle_demolition.txt': 'Demolition',
  'mapcycle_fun.txt': 'Fun / Aim / AWP',
  'mapcycle_all.txt': 'Все карты',
};

function cycleLabel(name) {
  return CYCLE_LABELS[name] || name;
}

function renderMapChips() {
  const f = $('#mapSearch').value.trim().toLowerCase();
  const list = allMaps.filter((m) => !f || m.toLowerCase().includes(f));
  const cur = $('#mapSelect').value;
  $('#mapChips').innerHTML = list.map((m) =>
    `<button type="button" class="map-card ${m === cur ? 'active' : ''}" data-map="${esc(m)}" title="${esc(m)}">
      <span class="map-thumb">
        <span class="map-ph">${esc(m)}</span>
        <img loading="lazy" src="/previews/thumbs/${encodeURIComponent(m)}.jpg" alt="" onerror="this.remove()">
      </span>
      <span class="map-name">${esc(m)}</span>
    </button>`).join('') ||
    '<p class="hint">Ничего не найдено.</p>';
}

function fillMapsTab(current) {
  const sel = $('#mapSelect');
  const prev = sel.value;
  sel.innerHTML = allMaps.map((m) => `<option>${esc(m)}</option>`).join('');
  const want = current || prev;
  if (want && allMaps.includes(want)) sel.value = want;
  renderMapChips();
}

async function loadCycleFile(file) {
  const d = await api('/mapcycle?file=' + encodeURIComponent(file));
  $('#cycleSelect').value = d.file;
  $('#cycleText').value = (d.cycle || []).join('\n');
  updateCycleInfo();
}

function fillCycleSelect(cycles, active) {
  allCycles = cycles || [];
  $('#cycleSelect').innerHTML = allCycles.map((c) =>
    `<option value="${esc(c)}">${esc(cycleLabel(c))} — ${esc(c)}</option>`).join('');
  if (allCycles.includes(active)) $('#cycleSelect').value = active;
}

loaders.maps = async () => {
  const d = await api('/maps');
  allMaps = d.maps || [];
  $('#mapsPill').textContent = allMaps.length + ' карт · ротация ' + (d.cycle || []).length;
  fillMapsTab(d.current || null);
  fillCycleSelect(d.cycles, d.active);
  $('#cycleText').value = (d.cycle || []).join('\n');
  updateCycleInfo();
};

function updateCycleInfo() {
  const n = $('#cycleText').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).length;
  const file = $('#cycleSelect').value || 'mapcycle.txt';
  $('#cycleInfo').textContent = n + ' карт · ' + cycleLabel(file);
}

$('#mapSearch').addEventListener('input', renderMapChips);
$('#mapSelect').addEventListener('change', renderMapChips);
$('#cycleText').addEventListener('input', updateCycleInfo);
$('#cycleSelect').addEventListener('change', () => {
  loadCycleFile($('#cycleSelect').value).catch((e) => toast(e.message, true));
});

$('#mapChips').addEventListener('click', (e) => {
  const card = e.target.closest('.map-card[data-map]');
  if (!card) return;
  $('#mapSelect').value = card.dataset.map;
  renderMapChips();
});

$('#btnChangeMap').addEventListener('click', async () => {
  const map = $('#mapSelect').value;
  if (!map) return;
  if (serverState && serverState.running && !confirm('Переключить сервер на карту ' + map + '? Текущий раунд прервётся.')) return;
  try {
    await api('/maps/change', 'POST', { map });
    toast('Смена карты: ' + map);
    refreshState();
  } catch (e) { toast(e.message, true); }
});

$('#btnAddCycle').addEventListener('click', () => {
  const map = $('#mapSelect').value;
  if (!map) return;
  const lines = $('#cycleText').value.split('\n').map((s) => s.trim()).filter(Boolean);
  if (!lines.includes(map)) lines.push(map);
  $('#cycleText').value = lines.join('\n');
  updateCycleInfo();
  toast('Добавлено в ротацию. Нажми «Сохранить ротацию».');
});

$('#btnSaveCycle').addEventListener('click', async () => {
  try {
    const maps = $('#cycleText').value.split('\n');
    const d = await api('/mapcycle', 'POST', { maps, file: $('#cycleSelect').value });
    $('#cycleText').value = d.cycle.join('\n');
    updateCycleInfo();
    toast('Ротация сохранена: ' + cycleLabel(d.file) + '.');
  } catch (e) { toast(e.message, true); }
});

// ---------- live radar & cameras ----------

let radarMaps = [];
let radarLive = null;
let radarSelected = '';
let radarCameras = [];
let radarTargetUid = null;
let radarFollow = true;
let radarBusy = false;
let radarTimer = null;
let radarOptionsKey = '';

function radarTeamClass(team) {
  return team === 2 ? 't' : team === 3 ? 'ct' : 'spec';
}

function radarTeamName(team) {
  return team === 2 ? 'T' : team === 3 ? 'CT' : 'SPEC';
}

function radarPlayers() {
  return radarLive && radarLive.ok && radarLive.map === radarSelected
    ? (radarLive.players || [])
    : [];
}

function radarTarget() {
  return radarPlayers().find((p) => p.uid === radarTargetUid) || null;
}

function radarSameMap() {
  return !!(radarLive && radarLive.ok && radarLive.map === radarSelected);
}

function radarCanView() {
  const t = radarTarget();
  return !!(t && (!t.alive || t.team === 1));
}

function fillRadarMapSelect() {
  const liveMap = radarLive && radarLive.map ? radarLive.map : '';
  const key = radarMaps.map((m) => m.map).join('|') + '#' + liveMap;
  if (key === radarOptionsKey) {
    if ($('#radarMap').value !== radarSelected) $('#radarMap').value = radarSelected;
    return;
  }
  radarOptionsKey = key;

  const maps = radarMaps.slice();
  if (liveMap && !maps.some((m) => m.map === liveMap)) maps.unshift({ map: liveMap, noRadar: true });
  if (radarSelected && !maps.some((m) => m.map === radarSelected)) maps.push({ map: radarSelected, noRadar: true });

  $('#radarMap').innerHTML = maps.map((m) =>
    `<option value="${esc(m.map)}">${esc(m.map)}${m.noRadar ? ' — нет радара' : ''}</option>`).join('');
  if (radarSelected) $('#radarMap').value = radarSelected;
}

function radarPoint(meta, x, y) {
  if (!meta) return null;
  const span = Number(meta.scale) * 1024;
  const px = ((Number(x) - Number(meta.posX)) / span) * 100;
  const py = ((Number(meta.posY) - Number(y)) / span) * 100;
  if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
  if (px < -2 || px > 102 || py < -2 || py > 102) return null;
  return { left: Math.max(0, Math.min(100, px)), top: Math.max(0, Math.min(100, py)) };
}

function radarStatus() {
  const pill = $('#radarPill');
  if (!radarLive || !radarLive.ok) {
    pill.textContent = 'нет данных';
    pill.className = 'pill warn';
  } else {
    const n = (radarLive.players || []).length;
    pill.textContent = (radarLive.map || '—') + ' · ' + n;
    pill.className = 'pill ' + (radarLive.stale ? 'warn' : 'ok');
  }

  const updated = $('#radarUpdated');
  if (!radarLive || !radarLive.ok) {
    updated.textContent = 'плагин не пишет данные';
  } else if (serverState && !serverState.running) {
    updated.textContent = 'сервер остановлен · последние данные';
  } else if (radarLive.age === null || radarLive.age === undefined) {
    updated.textContent = radarLive.stale ? 'данные устарели' : '';
  } else if (serverState && serverState.running && (radarLive.players || []).length === 0 && radarLive.stale) {
    updated.textContent = 'сервер пуст · данные обновятся после входа игрока';
  } else {
    updated.textContent = 'обновлено ' + Number(radarLive.age).toFixed(1) + ' с назад' +
      (radarLive.stale ? ' · данные устарели' : '');
  }

  $('#radarPluginHint').hidden = !(radarLive && !radarLive.ok && radarLive.error === 'no-file');
  const hint = $('#radarHint');
  if (serverState && !serverState.running) {
    hint.textContent = 'Сервер остановлен. Показаны последние полученные данные.';
  } else if (!radarLive || !radarLive.ok) {
    hint.textContent = 'Нет live-данных. Проверьте, что плагин csco_live включён, и запустите сервер.';
  } else if (!radarSameMap()) {
    hint.textContent = 'Сейчас идёт ' + (radarLive.map || 'другая карта') + '. Показана сохранённая карта радара; камеры можно смотреть только на текущей карте.';
  } else {
    hint.textContent = 'Позиции игроков обновляются автоматически. Камера переключает вид выбранного игрока в игре.';
  }
}

function renderRadar() {
  const meta = radarMaps.find((m) => m.map === radarSelected) || null;
  const players = radarPlayers();
  const same = radarSameMap();
  const showNames = $('#radarNames').checked;

  const img = $('#radarImg');
  if (meta) {
    if (img.getAttribute('src') !== meta.image) img.src = meta.image;
    img.hidden = false;
  } else {
    img.removeAttribute('src');
    img.hidden = true;
  }

  const uids = players.map((p) => p.uid);
  if (!uids.includes(radarTargetUid)) radarTargetUid = players[0] ? players[0].uid : null;

  const markers = [];
  if (meta && same) {
    for (const p of players) {
      if (!p.alive || p.team === 1) continue;
      const pos = radarPoint(meta, p.x, p.y);
      if (!pos) continue;
      const sel = p.uid === radarTargetUid ? ' selected' : '';
      const title = p.name + ' · ' + radarTeamName(p.team) + ' · ' + (p.hp || 0) + ' HP' + (p.bot ? ' · BOT' : '');
      const label = showNames ? `<span class="radar-label">${esc(p.name)}</span>` : '';
      markers.push(`<span class="radar-dot team-${radarTeamClass(p.team)}${sel}" data-uid="${p.uid}" style="left:${pos.left.toFixed(2)}%;top:${pos.top.toFixed(2)}%" title="${esc(title)}">${label}</span>`);
    }

    if (radarLive && radarLive.bomb) {
      const b = radarLive.bomb;
      const pos = radarPoint(meta, b.x, b.y);
      if (pos) {
        let title = 'бомба';
        if (b.defused) title = 'бомба обезврежена';
        else if (b.being_defused) title = 'бомбу разминируют';
        else if (Number.isFinite(b.blow) && Number.isFinite(radarLive.game_time)) {
          title = 'бомба: ' + Math.max(0, Math.ceil(b.blow - radarLive.game_time)) + ' с';
        }
        markers.push(`<span class="radar-bomb" style="left:${pos.left.toFixed(2)}%;top:${pos.top.toFixed(2)}%" title="${esc(title)}"></span>`);
      }
    }
  }

  if (meta) {
    for (const c of radarCameras) {
      const pos = radarPoint(meta, c.x, c.y);
      if (!pos) continue;
      markers.push(`<button type="button" class="radar-cam" data-cam-id="${c.id}" style="left:${pos.left.toFixed(2)}%;top:${pos.top.toFixed(2)}%" title="${esc(c.name)}">◉</button>`);
    }
  }

  $('#radarMarkers').innerHTML = markers.join('');

  const empty = $('#radarEmpty');
  if (!meta) {
    empty.hidden = false;
    empty.textContent = 'Для этой карты нет радара. Live-позиции есть, но наложить их не на что.';
  } else if (!same) {
    empty.hidden = false;
    empty.textContent = radarLive && radarLive.map
      ? 'Сейчас идёт ' + radarLive.map + '. Выбрана другая карта.'
      : 'Нет live-данных. Включите плагин csco_live и запустите сервер.';
  } else {
    empty.hidden = true;
  }

  const humans = players.filter((p) => !p.bot).length;
  const bots = players.filter((p) => p.bot).length;
  $('#radarCount').textContent = same
    ? humans + ' людей · ' + bots + ' ботов'
    : 'нет live-данных';

  $('#radarPlayers').innerHTML = players.length ? players.map((p) => {
    const state = p.team === 1 ? 'спектатор' : (p.alive ? (p.hp || 0) + ' HP' : 'мёртв');
    const active = p.uid === radarTargetUid ? ' active' : '';
    const dead = p.alive ? '' : ' dead';
    return `<div class="radar-player${active}${dead}" data-uid="${p.uid}" title="Выбрать целью">
      <span class="radar-team ${radarTeamClass(p.team)}"></span>
      <span class="name">${esc(p.name)}${p.bot ? ' <span class="hint">BOT</span>' : ''}</span>
      <span class="meta">${radarTeamName(p.team)} · ${state}</span>
    </div>`;
  }).join('') : '<p class="hint">Нет подключённых игроков.</p>';

  const targetHtml = '<option value="">Выберите игрока…</option>' + players.map((p) => {
    const state = p.team === 1 ? 'спектатор' : (p.alive ? 'живой' : 'мёртв');
    return `<option value="${p.uid}">${esc(p.name)} — ${radarTeamName(p.team)} · ${state}</option>`;
  }).join('');
  if ($('#radarTarget').innerHTML !== targetHtml) {
    $('#radarTarget').innerHTML = targetHtml;
  }
  $('#radarTarget').value = radarTargetUid === null ? '' : String(radarTargetUid);

  $('#btnRadarAddCam').disabled = !(same && radarTarget() && serverState && serverState.running);
  $('#btnRadarStopCam').disabled = !(radarTarget() && serverState && serverState.running);
  renderRadarCameras();
  radarStatus();
}

function renderRadarCameras() {
  const same = radarSameMap();
  const canView = radarCanView();
  const online = !!(serverState && serverState.running);
  $('#radarCamCount').textContent = radarCameras.length ? radarCameras.length + ' шт.' : 'нет';

  $('#radarCameras').innerHTML = radarCameras.length ? radarCameras.map((c) =>
    `<div class="radar-camera">
      <span class="id">#${c.id}</span>
      <span class="name" title="${esc(c.name)}">${esc(c.name)}</span>
      <span class="acts">
        <button class="btn small" data-cam-go="${c.id}" ${same && canView && online ? '' : 'disabled'}>Смотреть</button>
        <button class="btn small danger" data-cam-del="${c.id}" ${same && online ? '' : 'disabled'}>Удалить</button>
      </span>
    </div>`).join('') : '<p class="hint">Камер пока нет. Встаньте в игре в нужную точку и выполните <code>sm_cam_add &lt;название&gt;</code>, либо добавьте камеру с позиции выбранного игрока выше.</p>';
}

async function refreshRadarCameras() {
  if (!radarSelected) {
    radarCameras = [];
    return;
  }
  try {
    const d = await api('/cameras?map=' + encodeURIComponent(radarSelected));
    radarCameras = d.cameras || [];
  } catch {
    radarCameras = [];
  }
}

async function radarTick() {
  if (!radarTimer || document.hidden || !$('#tab-radar').classList.contains('active')) return;
  if (radarBusy) return;
  radarBusy = true;
  try {
    radarLive = await api('/live');
    if (radarFollow && radarLive.map && radarLive.map !== radarSelected) {
      radarSelected = radarLive.map;
      fillRadarMapSelect();
      await refreshRadarCameras();
    }
    renderRadar();
  } catch {
    // keep the last good state; the main state indicator shows server problems
  }
  radarBusy = false;
}

async function addRadarCamera() {
  const t = radarTarget();
  if (!serverState || !serverState.running) { toast('Сервер остановлен.', true); return; }
  if (!t) { toast('Сначала выберите игрока.', true); return; }
  if (!radarSameMap()) { toast('Камеру можно добавить только на текущей карте.', true); return; }
  const name = $('#radarCamName').value.trim() || ('Камера ' + (radarCameras.length + 1));
  try {
    const d = await api('/cameras/add', 'POST', { userid: t.uid, name });
    $('#radarCamName').value = '';
    toast('Камера «' + (d.name || name) + '» добавлена.');
    await refreshRadarCameras();
    renderRadar();
  } catch (e) { toast(e.message, true); }
}

async function goRadarCamera(id) {
  const t = radarTarget();
  if (!serverState || !serverState.running) { toast('Сервер остановлен.', true); return; }
  if (!t) { toast('Сначала выберите игрока-цель.', true); return; }
  if (t.alive && t.team !== 1) { toast('Камера обездвижит живого игрока. Выберите спектатора или мёртвого.', true); return; }
  try {
    await api('/cameras/go', 'POST', { id, userid: t.uid });
    toast('Камера #' + id + ' включена для ' + t.name + '.');
  } catch (e) { toast(e.message, true); }
}

async function stopRadarCamera() {
  const t = radarTarget();
  if (!serverState || !serverState.running) { toast('Сервер остановлен.', true); return; }
  if (!t) { toast('Сначала выберите игрока-цель.', true); return; }
  try {
    await api('/cameras/stop', 'POST', { userid: t.uid });
    toast('Камера выключена для ' + t.name + '.');
  } catch (e) { toast(e.message, true); }
}

loaders.radar = async () => {
  const [r, live] = await Promise.all([api('/radars'), api('/live')]);
  radarMaps = r.radars || [];
  radarLive = live;
  if (!radarSelected) radarSelected = live.map || (radarMaps[0] && radarMaps[0].map) || '';
  fillRadarMapSelect();
  await refreshRadarCameras();
  renderRadar();
  if (!radarTimer) radarTimer = setInterval(radarTick, 1000);
};

$('#radarMap').addEventListener('change', async () => {
  radarSelected = $('#radarMap').value;
  radarFollow = false;
  await refreshRadarCameras();
  renderRadar();
});

$('#btnRadarCurrent').addEventListener('click', async () => {
  if (!radarLive || !radarLive.map) { toast('Текущая карта неизвестна.', true); return; }
  radarFollow = true;
  radarSelected = radarLive.map;
  fillRadarMapSelect();
  await refreshRadarCameras();
  renderRadar();
});

$('#btnRadarRefresh').addEventListener('click', () => {
  loaders.radar().catch((e) => toast(e.message, true));
});

$('#radarNames').addEventListener('change', renderRadar);

$('#radarPlayers').addEventListener('click', (e) => {
  const row = e.target.closest('.radar-player[data-uid]');
  if (!row) return;
  radarTargetUid = Number(row.dataset.uid) || null;
  renderRadar();
});

$('#radarTarget').addEventListener('change', () => {
  radarTargetUid = Number($('#radarTarget').value) || null;
  renderRadar();
});

$('#radarMarkers').addEventListener('click', (e) => {
  const dot = e.target.closest('.radar-dot[data-uid]');
  if (dot) {
    radarTargetUid = Number(dot.dataset.uid) || null;
    renderRadar();
    return;
  }
  const cam = e.target.closest('.radar-cam[data-cam-id]');
  if (cam) goRadarCamera(Number(cam.dataset.camId));
});

$('#radarCameras').addEventListener('click', async (e) => {
  const go = e.target.closest('[data-cam-go]');
  if (go) { await goRadarCamera(Number(go.dataset.camGo)); return; }
  const del = e.target.closest('[data-cam-del]');
  if (del) {
    const id = Number(del.dataset.camDel);
    if (!confirm('Удалить камеру #' + id + '?')) return;
    try {
      await api('/cameras/delete', 'POST', { id, map: radarSelected });
      toast('Камера #' + id + ' удалена.');
      await refreshRadarCameras();
      renderRadar();
    } catch (err) { toast(err.message, true); }
  }
});

$('#btnRadarAddCam').addEventListener('click', addRadarCamera);
$('#btnRadarStopCam').addEventListener('click', stopRadarCamera);

// ---------- modes ----------

let modeTypes = [];
let currentSkirmish = 0;
let currentMode = { gameType: 0, gameMode: 0 };

const MODE_INFO = {
  'classic/casual': 'Классика 10 на 10: броня и набор для разминирования бесплатно, деньги за раунды. До 20 игроков.',
  'classic/competitive': 'Соревновательный 5 на 5: закупка, деньги за раунды, победа по счёту. До 10 игроков.',
  'classic/scrimcomp2v2': 'Малый соревновательный 2 на 2, как Wingman. До 4 игроков.',
  'classic/scrimcomp5v5': 'Устаревший режим, своего конфига у него нет. Не выбирай его.',
  'gungame/gungameprogressive': 'Arms Race: новое оружие за каждое убийство. Побеждает тот, кто дошёл до ножа.',
  'gungame/gungametrbomb': 'Demolition: прогрессия оружия за убийства плюс закладка и разминирование бомбы.',
  'gungame/deathmatch': 'Deathmatch: свободное возрождение, очки за убийства. До 16 игроков.',
  'training/training': 'Тренировка для одного игрока на карте tr_firingrange_csco.',
  'custom/custom': 'Свободный режим для своих правил. Что включишь в gamemode_custom.cfg, то и играется.',
  'cooperative/cooperative': 'Кооп против волн ботов (Guardian). Играют вместе против компьютера.',
  'cooperative/coopmission': 'Кооп-миссия против ботов на подготовленной карте.',
  'skirmish/skirmish': 'Короткие матчи на аренах, в основном для одиночной игры.',
  'freeforall/survival': 'Survival / Danger Zone: королевская битва, побеждает последний живой.',
};

const EXTRA_MODES = [
  { id: 12, name: 'Retakes', key: 'sv_skirmish_id 12', desc: 'Бомба уже стоит на точке. Одна команда отбивает точку, вторая держит. Быстрые раунды.' },
  { id: 21, name: 'One in the Chamber (OITC)', key: 'sv_skirmish_id 21', desc: 'Только дигл с одним патроном. Каждый выстрел убивает, промах — без патронов.' },
  { id: 22, name: 'Classic Condition Zero', key: 'sv_skirmish_id 22', desc: 'Правила и арсенал из Condition Zero: старые оружия и старый баланс.' },
  { id: 23, name: 'Zombie Mod', key: 'sv_skirmish_id 23', desc: 'Заражение: зомби с большим запасом HP и очень сильным ножом, люди отстреливаются.' },
  { id: 24, name: 'Beta Arsenal', key: 'sv_skirmish_id 24', desc: 'Старый арсенал Beta 6.5: урезанный список оружия и старые настройки.' },
  { id: 25, name: 'Instagib', key: 'sv_skirmish_id 25', desc: 'Без закупки, один выстрел убивает. Только прицельные и нож.' },
  { id: 3, name: 'Flying Scoutsman', key: 'sv_skirmish_id 3', desc: 'Только скаут и нож, низкая гравитация.' },
  { name: 'Surf', key: 'карты surf_', desc: 'Серф: разгон по наклонным поверхностям, ботов нет.' },
  { name: 'Kreedz (KZ)', key: 'карты kz_', desc: 'Прыжки по карте на время: bhop, чекпоинты, респавн после падения.' },
  { name: 'Fightyard', key: 'карты fy_, aim_, awp_', desc: 'Быстрые дуэли на маленьких картах, у всех USP.' },
  { name: 'Hostage', key: 'карты cs_', desc: 'Заложники: бомбы нет, одна команда спасает заложников, другая мешает.' },
  { name: 'Assassination', key: 'карты as_', desc: 'Одна команда защищает VIP, вторая убивает его.' },
  { name: 'Escape', key: 'карты es_', desc: 'Побег: одна команда уходит с карты, вторая не даёт.' },
];

function fillModes() {
  const tSel = $('#modeType');
  tSel.innerHTML = modeTypes.map((t) => `<option value="${esc(t.name)}" data-value="${esc(t.value)}">${esc(t.name)} (${esc(t.value)})</option>`).join('');
  const curType = modeTypes.find((t) => Number(t.value) === Number(currentMode.gameType));
  if (curType) tSel.value = curType.name;
  fillModeList();
  renderModeLegend();
}

function fillModeList() {
  const t = modeTypes.find((x) => x.name === $('#modeType').value) || modeTypes[0];
  const mSel = $('#modeMode');
  mSel.innerHTML = t ? t.modes.map((m) => `<option value="${esc(m.value)}">${esc(m.name)} (${esc(m.value)})</option>`).join('') : '';
  if (t && Number(t.value) === Number(currentMode.gameType)) {
    const cur = t.modes.find((m) => Number(m.value) === Number(currentMode.gameMode));
    if (cur) mSel.value = cur.value;
  }
  updateModeDesc();
}

function updateModeDesc() {
  const t = modeTypes.find((x) => x.name === $('#modeType').value);
  const m = t && t.modes.find((x) => x.value === $('#modeMode').value);
  const key = t && m ? t.name + '/' + m.name : '';
  const text = MODE_INFO[key] || 'Для этого режима описания пока нет.';
  $('#modeDesc').textContent = (t && m ? t.name + ' / ' + m.name + ': ' : '') + text;
}

function renderModeLegend() {
  const rows = [];
  for (const t of modeTypes) {
    for (const m of t.modes) {
      const info = MODE_INFO[t.name + '/' + m.name] || 'Описания нет.';
      const active = !currentSkirmish && Number(t.value) === Number(currentMode.gameType) &&
        Number(m.value) === Number(currentMode.gameMode);
      rows.push(`<div class="item ${active ? 'active' : ''}"><div class="mode-text"><div class="mode-name">${esc(t.name)} / ${esc(m.name)}${active ? ' — сейчас' : ''}</div>${esc(info)}</div><span class="mode-key">${esc(t.value)}/${esc(m.value)}</span></div>`);
    }
  }
  $('#modeLegend').innerHTML = rows.join('');
  $('#extraLegend').innerHTML = EXTRA_MODES.map((x) => {
    const active = x.id !== undefined && x.id === currentSkirmish;
    const btn = x.id !== undefined
      ? `<button class="btn small ${active ? 'danger' : 'primary'}" data-skim="${active ? 0 : x.id}">${active ? 'Выключить' : 'Включить'}</button>`
      : '';
    return `<div class="item ${active ? 'active' : ''}"><div class="mode-text"><div class="mode-name">${esc(x.name)}${active ? ' — включён' : ''}</div>${esc(x.desc)}</div><span class="mode-key">${esc(x.key)}</span>${btn}</div>`;
  }).join('');
  $$('#extraLegend button[data-skim]').forEach((btn) => {
    btn.addEventListener('click', () => applySkirmish(Number(btn.dataset.skim)));
  });
}

async function applySkirmish(id) {
  const info = EXTRA_MODES.find((x) => x.id === id);
  try {
    const d = await api('/skirmish', 'POST', { id });
    const msg = id ? 'Включён режим: ' + (info ? info.name : id) : 'Скрытый режим выключен.';
    toast(msg + (d.out ? '\n' + d.out : '\nКарта перезагружается.'));
    await loaders.modes();
    refreshState();
  } catch (e) {
    toast(e.message, true);
  }
}

loaders.modes = async () => {
  const d = await api('/modes');
  modeTypes = d.types || [];
  currentSkirmish = d.current.skirmishId || 0;
  currentMode = { gameType: d.current.gameType, gameMode: d.current.gameMode };
  fillModes();
  $('#modeNow').textContent = 'сейчас: game_type ' + d.current.gameType + ', game_mode ' + d.current.gameMode +
    (currentSkirmish ? ', sv_skirmish_id ' + currentSkirmish : '') +
    (d.current.mapcycle ? ' · карты: ' + cycleLabel(d.current.mapcycle) : '');
};

$('#modeType').addEventListener('change', fillModeList);
$('#modeMode').addEventListener('change', updateModeDesc);

$('#btnApplyMode').addEventListener('click', async () => {
  const t = modeTypes.find((x) => x.name === $('#modeType').value);
  const gt = Number(t ? t.value : 0);
  const gm = Number($('#modeMode').value);
  if (serverState && serverState.running && !confirm('Применить режим? Текущая карта перезагрузится.')) return;
  try {
    const d = await api('/modes/apply', 'POST', { gameType: gt, gameMode: gm });
    $('#modeOut').textContent = d.out || 'Режим сохранён. Он применится при следующем запуске.';
    toast('Режим сохранён.');
    await loaders.modes();
    refreshState();
  } catch (e) { toast(e.message, true); }
});

// ---------- health ----------

let logFiles = [];

loaders.health = async () => {
  const h = await api('/health');
  const rows = [
    ['Версия игры', h.game ? `${h.game.patch} (клиент ${h.game.client}, ${h.game.date})` : 'Файл steam.inf не найден'],
    ['SourceMod', h.sourcemod || 'версия не найдена в логах'],
    ['Плагины', `${h.plugins.enabled} включено, ${h.plugins.disabled} выключено`],
    ['Конфиги', `${h.configs} файлов`],
    ['Карты', `${h.maps} шт.`],
    ['Ошибки SourceMod', h.errors.count ? `${h.errors.count} в ${h.errors.file}` : 'нет'],
  ];
  $('#healthList').innerHTML = rows.map(([name, value]) =>
    `<div class="item"><span class="name">${esc(name)}</span><span class="meta">${esc(value)}</span></div>`).join('');

  $('#healthErrFile').textContent = h.errors.file ? 'Файл: ' + h.errors.file : '';
  $('#healthErrors').textContent = h.errors.lines.length ? h.errors.lines.join('\n') : 'Ошибок нет.';

  if (!h.mapcycleBad.length) {
    $('#healthCycle').innerHTML = '<p class="hint">Все карты из ротации есть на диске.</p>';
  } else {
    $('#healthCycle').innerHTML = '<p class="hint">В ротации есть карты, которых нет на диске:</p>' +
      h.mapcycleBad.map((m) => `<div class="item"><span class="name">${esc(m)}</span><span class="meta">нет .bsp</span></div>`).join('');
  }

  try {
    const l = await api('/logs');
    const prev = $('#logSelect').value;
    logFiles = l.logs || [];
    $('#logSelect').innerHTML = logFiles.map((f) =>
      `<option value="${esc(f.id + '|' + f.name)}">${esc(f.source)} · ${esc(f.name)} · ${esc(fmtBytes(f.size))}</option>`).join('') ||
      '<option value="">Журналов нет</option>';
    if (prev && logFiles.some((f) => f.id + '|' + f.name === prev)) $('#logSelect').value = prev;
  } catch {}
};

async function loadLog() {
  const v = $('#logSelect').value;
  if (!v) return;
  const [id, name] = v.split('|');
  $('#logView').textContent = 'Загрузка…';
  try {
    const d = await api('/logs/read?id=' + encodeURIComponent(id) + '&name=' + encodeURIComponent(name));
    $('#logView').textContent = d.content || '(пусто)';
    $('#logView').scrollTop = 0;
    $('#logInfo').textContent = fmtBytes(d.size) + (d.truncated ? ' · показаны последние 512 КБ' : '');
  } catch (e) {
    $('#logView').textContent = e.message;
    toast(e.message, true);
  }
}

$('#btnLogLoad').addEventListener('click', loadLog);
$('#logSelect').addEventListener('change', loadLog);
$('#btnHealthRefresh').addEventListener('click', () => loaders.health().catch((e) => toast(e.message, true)));

// ---------- settings ----------

let settingsBusy = false;

function fillSettingsMaps(selected) {
  $('#setMap').innerHTML = allMaps.map((m) => `<option>${esc(m)}</option>`).join('');
  if (selected && allMaps.includes(selected)) $('#setMap').value = selected;
}

loaders.settings = async () => {
  const d = await api('/settings');
  const s = d.settings;
  const panel = d.panel || { host: '127.0.0.1', port: 3080, root: '' };
  const mapData = await api('/maps');
  allMaps = mapData.maps || [];
  fillSettingsMaps(s.map);
  $('#setPort').value = s.port;
  $('#setTickrate').value = s.tickrate;
  $('#setRcon').value = s.rconPassword || '';
  $('#setExtra').value = s.extraArgs || '';
  $('#panelAddr').textContent = panel.host + ':' + panel.port;
  renderSettingsBanner();
  $('#aboutList').innerHTML = [
    ['Адрес панели', 'http://' + panel.host + ':' + panel.port],
    ['Папка сервера', panel.root || '—'],
    ['RCON', s.rconPassword ? 'пароль задан' : 'пароль не задан'],
    ['Резервные копии', 'panel/backups (до 20 на файл)'],
  ].map(([name, value]) => `<div class="item"><span class="name">${esc(name)}</span><span class="meta">${esc(value)}</span></div>`).join('');
};

function renderSettingsBanner() {
  const b = $('#settingsBanner');
  if (serverState && serverState.running && serverState.rconConfigured && !serverState.rconOk) {
    b.hidden = false;
    b.className = 'banner warn';
    b.textContent = 'RCON не отвечает на текущем порту. Если пароль только что изменён — перезапусти сервер.';
  } else if (serverState && !serverState.rconConfigured) {
    b.hidden = false;
    b.className = 'banner err';
    b.textContent = 'RCON-пароль пуст. Без него не работают кик, смена карты, плагины и reload админов.';
  } else {
    b.hidden = true;
  }
}

$('#btnRconShow').addEventListener('click', () => {
  const inp = $('#setRcon');
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  $('#btnRconShow').textContent = show ? 'Скрыть' : 'Показать';
});

$('#btnRconGenerate').addEventListener('click', () => {
  const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(16);
  (window.crypto || window.msCrypto).getRandomValues(bytes);
  const pass = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  $('#setRcon').value = pass;
  $('#setRcon').type = 'text';
  $('#btnRconShow').textContent = 'Скрыть';
  $('#settingsHint').textContent = 'Пароль сгенерирован — нажми «Сохранить», затем перезапусти сервер.';
});

$('#settingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (settingsBusy) return;
  settingsBusy = true;
  try {
    const d = await api('/settings', 'POST', {
      port: Number($('#setPort').value),
      tickrate: Number($('#setTickrate').value),
      map: $('#setMap').value,
      rconPassword: $('#setRcon').value,
      extraArgs: $('#setExtra').value,
    });
    let msg = 'Настройки сохранены.';
    if (d.restartRequired && d.running) msg += '\nИзменения применятся после перезапуска сервера.';
    if (!d.settings.rconPassword) msg += '\nRCON пароль пуст: кик, смена карты и плагины на ходу не работают.';
    toast(msg);
    $('#settingsHint').textContent = d.restartRequired && d.running ? 'Нужен перезапуск сервера.' : 'Сохранено.';
    refreshState();
    renderSettingsBanner();
  } catch (err) { toast(err.message, true); }
  settingsBusy = false;
});

// ---------- mobile / boot ----------

function tick() {
  refreshState();
  if ($('#tab-server').classList.contains('active')) refreshConsole();
  if ($('#tab-players').classList.contains('active') && $('#playersAuto').checked) refreshPlayers(true);
}

refreshState();
refreshConsole();
loadQuick();
showTab(storage.get(TAB_KEY, 'server'), false);
setInterval(tick, 3000);
window.addEventListener('focus', () => { refreshState(); if ($('#tab-server').classList.contains('active')) refreshConsole(); });
