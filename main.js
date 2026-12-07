// Lookout — головний процес Electron.
// Застосунок працює окремим вікном і НЕ чіпає файли чи процес гри.
const { app, BrowserWindow, ipcMain, Notification, shell, clipboard } = require('electron');
const path = require('path');
const { Store, uid } = require('./src/store');
const steam = require('./src/steam');
const bmApi = require('./src/battlemetrics');
const { Tracker } = require('./src/tracker');
const { sendTelegram } = require('./src/telegram');
const { makeT, LANGS } = require('./src/i18n');
const { RustPlusManager } = require('./src/rustplus/manager');
const t = makeT(() => store?.data?.settings?.language || 'uk');

let autoUpdater = null;
try { ({ autoUpdater } = require('electron-updater')); } catch { /* у режимі розробки може бути відсутній */ }

let win = null;
let store = null;
let tracker = null;
let rplus = null;
let updateState = { status: 'idle', version: null, percent: 0, error: '' };

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.setAppUserModelId('app.lookout.desktop');

function publicState() {
  const d = store.data;
  return {
    account: d.account,
    me: d.me,
    settings: { ...d.settings, steamApiKey: d.settings.steamApiKey ? '••••' + d.settings.steamApiKey.slice(-4) : '', bmToken: d.settings.bmToken ? '••••' + d.settings.bmToken.slice(-4) : '', telegramToken: d.settings.telegramToken ? '••••' : '' },
    hasKeys: { steam: !!d.settings.steamApiKey, bm: !!d.settings.bmToken, telegram: !!(d.settings.telegramToken && d.settings.telegramChatId) },
    groups: d.groups,
    players: d.players,
    events: d.events.slice(0, 150),
    tracker: { running: tracker?.running || false, lastError: tracker?.lastError || '' },
    update: updateState,
    version: app.getVersion(),
    rplus: rplus ? rplus.publicState() : null,
  };
}

function push() {
  if (win && !win.isDestroyed()) win.webContents.send('state', publicState());
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1040,
    minHeight: 680,
    backgroundColor: '#0d130f',
    title: 'Lookout',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Зовнішні посилання — у браузері
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // Вбудована карта: дозволяємо лише rustmaps.com, без доступу до Node
  win.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    if (!/^https:\/\/(www\.)?rustmaps\.com\//.test(params.src)) event.preventDefault();
  });
}

// ---------- Вхід через Steam ----------
// Вхід відкривається у твоєму звичайному браузері (там Steam зазвичай уже залогінений,
// працює Steam Guard і QR-код). Steam повертає тебе на тимчасову локальну адресу
// 127.0.0.1, Lookout перевіряє відповідь у Steam і закриває цю адресу.
const LOGIN_PAGE = (title, text) => `<!doctype html><meta charset="utf-8"><title>Lookout</title>
<body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0d130f;color:#d3e6cf;font:16px Consolas,monospace">
<div style="text-align:center"><h1 style="color:#9be36f;letter-spacing:4px">${title}</h1><p>${text}</p></div></body>`;

let loginInProgress = null;
function steamLogin() {
  if (loginInProgress) {
    shell.openExternal(loginInProgress.url);
    return loginInProgress.promise;
  }
  const http = require('http');
  let server;
  let timer;
  const promise = new Promise((resolve, reject) => {
    server = http.createServer(async (req, res) => {
      const base = `http://127.0.0.1:${server.address().port}`;
      const full = base + req.url;
      if (!req.url.startsWith('/auth')) { res.writeHead(404); res.end(); return; }
      try {
        const steamId = await steam.verifyLogin(full, `${base}/auth`);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(LOGIN_PAGE('[ LOOKOUT ]', t('loginDone')));
        resolve(steamId);
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(LOGIN_PAGE(t('loginError'), String(e.message).replace(/[<>&]/g, '')));
        reject(e);
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      const url = steam.loginUrl(`${base}/auth`, `${base}/`);
      loginInProgress.url = url;
      shell.openExternal(url);
    });
    timer = setTimeout(() => reject(new Error(t('loginTimeout'))), 5 * 60 * 1000);
  }).finally(() => {
    clearTimeout(timer);
    setTimeout(() => server.close(), 1000);
    loginInProgress = null;
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  loginInProgress = { promise, url: '' };
  return promise;
}

// ---------- Оновлення ----------
function setupUpdates() {
  if (!autoUpdater || !app.isPackaged) {
    updateState = { status: 'dev', version: null, percent: 0, error: '' };
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => { updateState = { ...updateState, status: 'checking', error: '' }; push(); });
  autoUpdater.on('update-available', (info) => { updateState = { status: 'downloading', version: info.version, percent: 0, error: '' }; push(); });
  autoUpdater.on('update-not-available', () => { updateState = { status: 'latest', version: null, percent: 0, error: '' }; push(); });
  autoUpdater.on('download-progress', (p) => { updateState = { ...updateState, status: 'downloading', percent: Math.round(p.percent) }; push(); });
  autoUpdater.on('update-downloaded', (info) => { updateState = { status: 'ready', version: info.version, percent: 100, error: '' }; push(); });
  autoUpdater.on('error', (e) => { updateState = { ...updateState, status: 'error', error: String(e?.message || e) }; push(); });
  autoUpdater.checkForUpdates().catch(() => {});
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 6 * 60 * 60 * 1000);
}

// ---------- Сповіщення ----------
const recentAlerts = new Map();
async function alert(text, opts = {}) {
  const now = Date.now();
  for (const [k, at] of recentAlerts) if (now - at > 30000) recentAlerts.delete(k);
  if (recentAlerts.has(text)) return;
  recentAlerts.set(text, now);
  const s = store.data.settings;
  if (opts.quiet && !(s.notifyEvents)) return;
  if (s.notifyDesktop && Notification.isSupported()) {
    new Notification({ title: opts.alarm ? t('rpRaidTitle') : 'Lookout', body: text, icon: path.join(__dirname, 'build', 'icon.png'), urgency: opts.alarm ? 'critical' : 'normal', silent: false }).show();
  }
  if (opts.alarm && win && !win.isDestroyed()) win.flashFrame(true);
  sendTelegram(s.telegramToken, s.telegramChatId, `Lookout: ${text}`).catch(() => {});
}

// Вхід на сайті Rust Companion (Facepunch) для підключення Rust+
const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
function rustCompanionLogin() {
  return new Promise((resolve, reject) => {
    const w = new BrowserWindow({
      width: 860,
      height: 760,
      parent: win,
      title: 'Rust+',
      autoHideMenuBar: true,
      backgroundColor: '#171a21',
      webPreferences: { preload: path.join(__dirname, 'preload-rplus.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, partition: 'persist:rustplus' },
    });
    w.webContents.setUserAgent(CHROME_UA);
    w.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\/(companion-rust\.facepunch\.com|steamcommunity\.com|store\.steampowered\.com)\//.test(url)) {
        w.loadURL(url);
      }
      return { action: 'deny' };
    });
    let done = false;
    const onAuth = (event, message) => {
      if (event.sender !== w.webContents) return;
      try {
        const data = JSON.parse(message);
        if (!data.Token) return;
        done = true;
        ipcMain.removeListener('rplus-auth', onAuth);
        resolve(data.Token);
        w.close();
      } catch { /* інші повідомлення сайту ігноруємо */ }
    };
    ipcMain.on('rplus-auth', onAuth);
    const timer = setTimeout(() => { if (!done) w.close(); }, 10 * 60 * 1000);
    w.on('closed', () => {
      clearTimeout(timer);
      ipcMain.removeListener('rplus-auth', onAuth);
      if (!done) reject(new Error(t('rpLoginClosed')));
    });
    w.loadURL('https://companion-rust.facepunch.com/login');
  });
}

// ---------- IPC ----------
function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      const result = await fn(...args);
      store.save();
      push();
      return { ok: true, result };
    } catch (e) {
      return { ok: false, error: e.message || String(e) };
    }
  });
}

async function addPlayerFromInput(input, groupId) {
  let parsed;
  try {
    parsed = await steam.parsePlayerInput(input, store.data.settings.steamApiKey);
  } catch (e) {
    throw e.code === 'BAD_INPUT' ? new Error(t('badInput')) : e;
  }
  const d = store.data;
  const exists = d.players.find((p) => (parsed.steamId && p.steamId === parsed.steamId) || (parsed.bmId && p.bmId === parsed.bmId));
  if (exists) {
    exists.groupId = groupId || exists.groupId;
    return exists;
  }
  const player = { id: uid(), steamId: parsed.steamId || '', bmId: parsed.bmId || '', name: '', avatar: '', groupId: groupId || null, status: null, sessions: [], nameHistory: [], notes: '', addedAt: Date.now() };
  if (player.steamId) {
    const prof = await steam.profileXml(player.steamId).catch(() => null);
    if (prof) { player.name = prof.name; player.avatar = prof.avatar; player.nameHistory = [{ name: prof.name, at: Date.now() }]; }
    player.bmId = (await bmApi.matchSteamId(player.steamId, d.settings.bmToken)) || '';
  } else if (player.bmId) {
    const st = await bmApi.playerStatus(player.bmId, d.settings.bmToken).catch(() => null);
    if (!st) throw new Error(t('bmPlayerNotFound'));
    player.name = st.name;
    player.nameHistory = [{ name: st.name, at: Date.now() }];
  }
  d.players.push(player);
  store.addEvent('add', t('added', { name: player.name || player.steamId || player.bmId }));
  setTimeout(() => tracker.tick(), 500);
  return player;
}

function registerIpc() {
  ipcMain.handle('state:get', () => publicState());

  handle('auth:login', async () => {
    const steamId = await steamLogin();
    const prof = await steam.profileXml(steamId).catch(() => null);
    store.data.account = { steamId, name: prof?.name || steamId, avatar: prof?.avatar || '', bmId: '', since: Date.now() };
    store.data.account.bmId = (await bmApi.matchSteamId(steamId, store.data.settings.bmToken)) || '';
    store.addEvent('me', t('loggedIn', { name: store.data.account.name }));
    tracker.start();
    rplus.start();
    return store.data.account;
  });

  handle('auth:logout', async () => {
    tracker.stop();
    store.data.account = null;
    store.data.me = null;
  });

  handle('settings:save', async (patch) => {
    const s = store.data.settings;
    for (const k of ['steamApiKey', 'bmToken', 'telegramToken', 'telegramChatId']) {
      if (typeof patch[k] === 'string' && !patch[k].startsWith('••••')) s[k] = patch[k].trim();
    }
    if (patch.pollSeconds) s.pollSeconds = Math.min(600, Math.max(30, Number(patch.pollSeconds) || 60));
    if (typeof patch.notifyDesktop === 'boolean') s.notifyDesktop = patch.notifyDesktop;
    if (typeof patch.notifyEvents === 'boolean') s.notifyEvents = patch.notifyEvents;
    if (LANGS.includes(patch.language)) s.language = patch.language;
    if (Object.keys(patch).length === 1 && patch.language) return;
    if (store.data.account && !store.data.account.bmId && s.bmToken) {
      store.data.account.bmId = (await bmApi.matchSteamId(store.data.account.steamId, s.bmToken)) || '';
    }
    tracker.start();
  });

  handle('telegram:test', async () => {
    const s = store.data.settings;
    if (!s.telegramToken || !s.telegramChatId) throw new Error(t('tgSetup'));
    await sendTelegram(s.telegramToken, s.telegramChatId, t('tgTest'));
  });

  handle('group:create', async (name, color) => {
    const n = String(name || '').trim().slice(0, 40);
    if (!n) throw new Error(t('groupName'));
    const g = { id: uid(), name: n, color: color || '#9be36f', notify: true, notes: '' };
    store.data.groups.push(g);
    return g;
  });
  handle('group:update', async (id, patch) => {
    const g = store.data.groups.find((x) => x.id === id);
    if (!g) throw new Error(t('groupNotFound'));
    if (typeof patch.name === 'string' && patch.name.trim()) g.name = patch.name.trim().slice(0, 40);
    if (typeof patch.color === 'string') g.color = patch.color;
    if (typeof patch.notify === 'boolean') g.notify = patch.notify;
    if (typeof patch.notes === 'string') g.notes = patch.notes.slice(0, 2000);
  });
  handle('group:delete', async (id) => {
    store.data.groups = store.data.groups.filter((g) => g.id !== id);
    for (const p of store.data.players) if (p.groupId === id) p.groupId = null;
  });

  handle('player:add', addPlayerFromInput);
  handle('player:remove', async (id) => { store.data.players = store.data.players.filter((p) => p.id !== id); });
  handle('player:move', async (id, groupId) => {
    const p = store.data.players.find((x) => x.id === id);
    if (p) p.groupId = groupId || null;
  });
  handle('player:update', async (id, patch) => {
    const p = store.data.players.find((x) => x.id === id);
    if (!p) throw new Error(t('playerNotFound'));
    if (typeof patch.notes === 'string') p.notes = patch.notes.slice(0, 2000);
  });
  handle('player:setBm', async (id, link) => {
    const p = store.data.players.find((x) => x.id === id);
    if (!p) throw new Error(t('playerNotFound'));
    const m = /(\d+)\/?$/.exec(String(link).trim());
    if (!m) throw new Error(t('bmLink'));
    p.bmId = m[1];
    setTimeout(() => tracker.tick(), 300);
  });

  handle('me:setBm', async (link) => {
    const m = /(\d+)\/?$/.exec(String(link).trim());
    if (!m || !store.data.account) throw new Error(t('bmMyLink'));
    store.data.account.bmId = m[1];
    setTimeout(() => tracker.tick(), 300);
  });

  handle('server:setManual', async (link) => {
    const m = /servers\/rust\/(\d+)/.exec(String(link)) || /^(\d+)$/.exec(String(link).trim());
    if (!m) throw new Error(t('bmServerLink'));
    const server = await bmApi.serverInfo(m[1], store.data.settings.bmToken);
    store.data.me = { ...(store.data.me || {}), server, manual: true };
    store.addEvent('me', t('manualServer', { server: server.name }));
  });

  handle('server:refresh', async () => {
    const id = store.data.me?.server?.bmId;
    if (id) store.data.me.server = await bmApi.serverInfo(id, store.data.settings.bmToken);
  });

  handle('tracker:refresh', async () => { await tracker.tick(); });
  handle('events:clear', async () => { store.data.events = []; });

  handle('rplus:register', async () => { await rplus.register(rustCompanionLogin); });
  handle('rplus:unregister', async () => { rplus.unregister(); });
  handle('rplus:connect', async (serverId) => { await rplus.connect(serverId); });
  handle('rplus:removeServer', async (id) => { rplus.removeServer(id); });
  handle('rplus:switch', async (id, value) => { await rplus.setSwitch(id, value); });
  handle('rplus:renameDevice', async (id, name) => { rplus.renameDevice(id, String(name || '')); });
  handle('rplus:removeDevice', async (id) => { rplus.removeDevice(id); });
  handle('rplus:refreshDevices', async () => {
    const sid = rplus.live.serverId;
    for (const d of rplus.cfg.devices.filter((x) => x.serverId === sid)) {
      try { await rplus.refreshDevice(d); } catch (e) { d.error = String(e.message || e); }
    }
  });
  handle('rplus:chat', async (text) => { await rplus.sendChat(text); });
  handle('rplus:bot', async (patch) => { rplus.updateBot(patch || {}); });
  ipcMain.handle('rplus:mapImage', () => rplus.mapImage());

  ipcMain.handle('open:external', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
  ipcMain.handle('clipboard:write', (_e, text) => { clipboard.writeText(String(text)); });
  ipcMain.handle('update:check', () => { if (autoUpdater && app.isPackaged) autoUpdater.checkForUpdates().catch(() => {}); return publicState().update; });
  ipcMain.handle('update:install', () => { if (autoUpdater && updateState.status === 'ready') autoUpdater.quitAndInstall(); });
}

app.whenReady().then(() => {
  store = new Store(path.join(app.getPath('userData'), 'lookout.json'));
  tracker = new Tracker(store, t);
  tracker.on('changed', push);
  tracker.on('alert', (text) => { alert(text); rplus.announceTracker(text); });
  rplus = new RustPlusManager(store, t, app.getPath('userData'));
  rplus.on('changed', () => { store.save(); push(); });
  rplus.on('alert', (text, opts) => alert(text, opts));
  registerIpc();
  createWindow();
  setupUpdates();
  if (store.data.account) { tracker.start(); rplus.start(); }
});

app.on('before-quit', () => { try { rplus?.stop(); } catch { /* закриваємось */ } });

app.on('window-all-closed', () => app.quit());
