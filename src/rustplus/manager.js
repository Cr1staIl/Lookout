// Rust+ у Lookout: сопряження, підключення до сервера, карта, команда, події,
// smart-пристрої, сигналізація і чат-бот у тімчаті. Усе через офіційний Rust+.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { RustPlusClient } = require('./client');
const pairing = require('./pairing');
const { uid } = require('../store');

const CELL = 146.28571428571428;
const MARKER = { player: 1, explosion: 2, vending: 3, ch47: 4, cargo: 5, crate: 6, radius: 7, heli: 8 };

function colName(i) {
  let s = '';
  i += 1;
  while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
  return s;
}
function grid(x, y, mapSize) {
  if (!mapSize || x == null || y == null) return '?';
  const c = Math.max(0, Math.floor(x / CELL));
  const r = Math.max(0, Math.floor((mapSize - y) / CELL));
  return `${colName(c)}${r}`;
}

function defaults() {
  return {
    reg: null,
    persistentIds: [],
    servers: [],
    activeServerId: null,
    devices: [],
    bot: { enabled: true, prefix: '!', announceEvents: true, announceTeam: true, announceTracker: true },
  };
}

class RustPlusManager extends EventEmitter {
  constructor(store, t, userDataDir) {
    super();
    this.store = store;
    this.t = t;
    this.dir = path.join(userDataDir, 'rustplus');
    fs.mkdirSync(this.dir, { recursive: true });
    const saved = store.data.rplus || {};
    store.data.rplus = { ...defaults(), ...saved, bot: { ...defaults().bot, ...(saved.bot || {}) } };
    this.client = null;
    this.listener = null;
    this.timers = [];
    this.reconnectTimer = null;
    this.live = this.emptyLive();
    this.knownMarkers = new Map();
    this.afk = new Map();
    this.chatTimers = [];
  }

  get cfg() { return this.store.data.rplus; }

  emptyLive() {
    return { status: 'off', error: '', serverId: null, info: null, time: null, team: [], markers: [], chat: [], map: null, updatedAt: 0 };
  }

  publicState() {
    const c = this.cfg;
    return {
      registered: !!c.reg,
      registeredAt: c.reg?.registeredAt || null,
      servers: c.servers.map(({ playerToken, ...s }) => s),
      activeServerId: c.activeServerId,
      devices: c.devices,
      bot: c.bot,
      live: { ...this.live, map: this.live.map ? { ...this.live.map, file: undefined } : null },
    };
  }

  changed() { this.live.updatedAt = Date.now(); this.emit('changed'); }

  // ---------- старт / сопряження ----------
  start() {
    if (this.cfg.reg && !this.listener) this.startListening();
    if (this.cfg.activeServerId) this.connect(this.cfg.activeServerId);
  }

  stop() {
    if (this.listener) { this.listener.stop(); this.listener = null; }
    this.disconnect();
  }

  async register(getAuthToken) {
    const reg = await pairing.register(getAuthToken);
    this.cfg.reg = reg;
    this.cfg.persistentIds = [];
    this.store.save();
    if (this.listener) this.listener.stop();
    this.listener = null;
    this.startListening();
    this.changed();
  }

  unregister() {
    this.stop();
    this.cfg.reg = null;
    this.cfg.persistentIds = [];
    this.live = this.emptyLive();
    this.changed();
  }

  startListening() {
    const c = this.cfg;
    this.listener = pairing.listen(c.reg.fcm, c.persistentIds, (n, persistentId) => {
      if (persistentId) {
        c.persistentIds.push(persistentId);
        c.persistentIds = c.persistentIds.slice(-100);
      }
      this.onNotification(n);
      this.store.save();
    });
  }

  onNotification(n) {
    const b = n.body || {};
    if (n.channelId === 'pairing' && b.type === 'server') {
      let s = this.cfg.servers.find((x) => x.ip === b.ip && String(x.port) === String(b.port));
      if (!s) { s = { id: uid() }; this.cfg.servers.push(s); }
      Object.assign(s, { ip: b.ip, port: Number(b.port), playerId: String(b.playerId), playerToken: Number(b.playerToken), name: b.name || `${b.ip}:${b.port}`, desc: b.desc || '', img: b.img || '', url: b.url || '', pairedAt: Date.now() });
      this.store.addEvent('rplus', this.t('rpPairedServer', { server: s.name }));
      this.emit('alert', this.t('rpPairedServer', { server: s.name }), { quiet: true });
      this.connect(s.id);
      return;
    }
    if (n.channelId === 'pairing' && b.type === 'entity') {
      const s = this.cfg.servers.find((x) => x.ip === b.ip && String(x.port) === String(b.port)) || this.cfg.servers.find((x) => x.id === this.cfg.activeServerId);
      if (!s) return;
      const entityId = Number(b.entityId);
      let d = this.cfg.devices.find((x) => x.serverId === s.id && x.entityId === entityId);
      if (!d) { d = { id: uid(), serverId: s.id, entityId, value: null, items: [], capacity: 0 }; this.cfg.devices.push(d); }
      d.type = Number(b.entityType) || d.type || 1;
      d.name = d.name || b.entityName || `#${entityId}`;
      this.store.addEvent('rplus', this.t('rpPairedDevice', { name: d.name }));
      if (this.client?.connected && this.live.serverId === s.id) this.refreshDevice(d);
      this.changed();
      return;
    }
    // сигналізації, смерть, інші сповіщення Rust+
    const text = [n.title, n.message].filter(Boolean).join(' — ');
    if (!text) return;
    const isAlarm = n.channelId === 'alarm';
    this.store.addEvent(isAlarm ? 'alarm' : 'rplus', (isAlarm ? '🚨 ' : '') + text);
    this.emit('alert', (isAlarm ? '🚨 ' : '') + text, { alarm: isAlarm });
    this.changed();
  }

  // ---------- з'єднання ----------
  disconnect() {
    for (const tm of this.timers) clearInterval(tm);
    this.timers = [];
    clearTimeout(this.reconnectTimer);
    if (this.client) { this.client.removeAllListeners(); this.client.disconnect(); this.client = null; }
  }

  async connect(serverId) {
    const s = this.cfg.servers.find((x) => x.id === serverId);
    if (!s) return;
    this.disconnect();
    this.cfg.activeServerId = s.id;
    this.store.save();
    const sameServer = this.live.serverId === s.id;
    this.live = { ...this.emptyLive(), serverId: s.id, status: 'connecting', map: sameServer ? this.live.map : null };
    this.knownMarkers.clear();
    this.changed();

    const attempt = async (useProxy) => {
      const c = new RustPlusClient({ ip: s.ip, port: s.port, playerId: s.playerId, playerToken: s.playerToken, useProxy });
      await c.connect();
      return c;
    };
    try {
      try { this.client = await attempt(false); } catch { this.client = await attempt(true); }
    } catch (e) {
      this.live.status = 'error';
      this.live.error = String(e.message || e);
      this.changed();
      this.reconnectTimer = setTimeout(() => this.connect(s.id), 30000);
      return;
    }
    const client = this.client;
    client.on('broadcast', (b) => this.onBroadcast(b));
    client.on('disconnected', () => {
      if (this.client !== client) return;
      this.live.status = 'error';
      this.live.error = 'disconnected';
      this.changed();
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => this.connect(s.id), 15000);
    });
    this.live.status = 'connected';
    this.changed();

    await this.safe(() => this.loadInfo());
    await this.safe(() => this.loadMap(s));
    await this.safe(() => this.loadTeam(true));
    await this.safe(() => this.loadMarkers(true));
    await this.safe(() => this.loadTime());
    await this.safe(() => this.loadChat());
    for (const d of this.cfg.devices.filter((x) => x.serverId === s.id)) await this.safe(() => this.refreshDevice(d));
    this.changed();

    this.timers.push(setInterval(() => this.safe(() => this.loadMarkers()).then(() => this.changed()), 10000));
    this.timers.push(setInterval(() => this.safe(() => this.loadTeam()).then(() => this.changed()), 10000));
    this.timers.push(setInterval(() => this.safe(() => this.loadTime()), 60000));
    this.timers.push(setInterval(() => this.safe(() => this.loadInfo()), 60000));
  }

  async safe(fn) {
    try { return await fn(); } catch (e) { this.live.error = String(e.message || e); return null; }
  }

  async loadInfo() { this.live.info = await this.client.getInfo(); }
  async loadTime() { this.live.time = await this.client.getTime(); }

  async loadMap(s) {
    const info = this.live.info || {};
    const file = path.join(this.dir, `map-${s.id}-${info.wipeTime || 0}.jpg`);
    const metaFile = file + '.json';
    if (fs.existsSync(file) && fs.existsSync(metaFile)) {
      this.live.map = { ...JSON.parse(fs.readFileSync(metaFile, 'utf8')), file };
      return;
    }
    const m = await this.client.getMap();
    fs.writeFileSync(file, Buffer.from(m.jpgImage));
    const meta = { width: m.width, height: m.height, oceanMargin: m.oceanMargin, mapSize: info.mapSize, monuments: (m.monuments || []).map((x) => ({ token: x.token, x: x.x, y: x.y })) };
    fs.writeFileSync(metaFile, JSON.stringify(meta));
    this.live.map = { ...meta, file };
  }

  mapImage() {
    const f = this.live.map?.file;
    if (!f || !fs.existsSync(f)) return null;
    return `data:image/jpeg;base64,${fs.readFileSync(f).toString('base64')}`;
  }

  mapSize() { return this.live.info?.mapSize || this.live.map?.mapSize || 0; }

  async loadChat() {
    const chat = await this.client.getTeamChat();
    this.live.chat = (chat?.messages || []).slice(-50).map((m) => ({ name: m.name, message: m.message, time: m.time * 1000, steamId: String(m.steamId) }));
  }

  async loadTeam(initial = false) {
    const ti = await this.client.getTeamInfo();
    const ms = this.mapSize();
    const team = (ti?.members || []).map((m) => ({ steamId: String(m.steamId), name: m.name, x: m.x, y: m.y, isOnline: !!m.isOnline, isAlive: !!m.isAlive, grid: grid(m.x, m.y, ms), leader: String(ti.leaderSteamId) === String(m.steamId) }));
    if (!initial) this.teamDiff(this.live.team, team);
    this.live.team = team;
  }

  teamDiff(prev, next) {
    const byId = new Map(prev.map((m) => [m.steamId, m]));
    const now = Date.now();
    for (const m of next) {
      const p = byId.get(m.steamId);
      if (!p) continue;
      if (!p.isOnline && m.isOnline) this.teamEvent(this.t('rpTeamJoin', { name: m.name }));
      if (p.isOnline && !m.isOnline) this.teamEvent(this.t('rpTeamLeave', { name: m.name }));
      if (p.isAlive && !m.isAlive && m.isOnline) this.teamEvent(this.t('rpTeamDeath', { name: m.name, grid: p.grid }));
      // AFK: не рухається 5+ хвилин
      const a = this.afk.get(m.steamId) || { x: m.x, y: m.y, since: now, flagged: false };
      if (Math.abs(a.x - m.x) > 1 || Math.abs(a.y - m.y) > 1 || !m.isOnline) {
        if (a.flagged && m.isOnline) this.teamEvent(this.t('rpTeamBack', { name: m.name }), false);
        this.afk.set(m.steamId, { x: m.x, y: m.y, since: now, flagged: false });
      } else if (!a.flagged && m.isOnline && m.isAlive && now - a.since > 5 * 60000) {
        a.flagged = true;
        this.teamEvent(this.t('rpTeamAfk', { name: m.name, grid: m.grid }), false);
      }
    }
  }

  teamEvent(text, notify = true) {
    this.store.addEvent('team', text);
    if (this.cfg.bot.enabled && this.cfg.bot.announceTeam) this.say(text);
    if (notify) this.emit('alert', text, { quiet: true });
  }

  async loadMarkers(initial = false) {
    const res = await this.client.getMapMarkers();
    const ms = this.mapSize();
    const markers = (res?.markers || []).map((m) => ({ id: m.id, type: m.type, x: m.x, y: m.y, name: m.name || '', grid: grid(m.x, m.y, ms), outOfStock: !!m.outOfStock, sellOrders: m.sellOrders ? m.sellOrders.length : 0 }));
    const seen = new Set();
    for (const m of markers) {
      if (![MARKER.cargo, MARKER.heli, MARKER.ch47, MARKER.crate].includes(m.type)) continue;
      seen.add(m.id);
      if (!this.knownMarkers.has(m.id) && !initial) {
        const key = { [MARKER.cargo]: 'rpCargo', [MARKER.heli]: 'rpHeli', [MARKER.ch47]: 'rpChinook', [MARKER.crate]: 'rpCrate' }[m.type];
        this.serverEvent(this.t(key, { grid: m.grid }));
      }
      this.knownMarkers.set(m.id, m);
    }
    for (const [id, m] of this.knownMarkers) {
      if (seen.has(id)) continue;
      this.knownMarkers.delete(id);
      if (!initial && m.type === MARKER.cargo) this.serverEvent(this.t('rpCargoLeft'));
      if (!initial && m.type === MARKER.heli) this.serverEvent(this.t('rpHeliLeft', { grid: m.grid }));
    }
    this.live.markers = markers.filter((m) => m.type !== MARKER.player);
  }

  serverEvent(text) {
    this.store.addEvent('event', text);
    if (this.cfg.bot.enabled && this.cfg.bot.announceEvents) this.say(text);
    this.emit('alert', text, { quiet: true });
  }

  // ---------- пристрої ----------
  async refreshDevice(d) {
    const info = await this.client.getEntityInfo(d.entityId);
    this.applyPayload(d, info.payload || {});
    if (info.type) d.type = info.type;
    d.error = '';
  }

  applyPayload(d, p) {
    if (p.value !== undefined) d.value = !!p.value;
    if (p.items) d.items = p.items.map((i) => ({ itemId: i.itemId, quantity: i.quantity, bp: !!i.itemIsBlueprint }));
    if (p.capacity !== undefined) d.capacity = p.capacity;
    if (p.hasProtection !== undefined) d.hasProtection = !!p.hasProtection;
    if (p.protectionExpiry !== undefined) d.protectionExpiry = p.protectionExpiry * 1000;
    d.updatedAt = Date.now();
  }

  async setSwitch(deviceId, value) {
    const d = this.cfg.devices.find((x) => x.id === deviceId);
    if (!d || !this.client?.connected) throw new Error(this.t('rpNotConnected'));
    await this.client.setEntityValue(d.entityId, !!value);
    d.value = !!value;
    this.changed();
  }

  onBroadcast(b) {
    if (b.entityChanged) {
      const sid = this.live.serverId;
      const d = this.cfg.devices.find((x) => x.serverId === sid && x.entityId === b.entityChanged.entityId);
      if (d) {
        const was = d.value;
        this.applyPayload(d, b.entityChanged.payload || {});
        if (d.type === 2 && d.value && !was) {
          d.lastTriggered = Date.now();
          const text = this.t('rpAlarm', { name: d.name });
          this.store.addEvent('alarm', text);
          this.emit('alert', text, { alarm: true });
        }
        this.store.save();
        this.changed();
      }
    }
    if (b.teamMessage?.message) {
      const m = b.teamMessage.message;
      const entry = { name: m.name, message: m.message, time: (m.time || Date.now() / 1000) * 1000, steamId: String(m.steamId) };
      this.live.chat = [...this.live.chat, entry].slice(-50);
      this.handleCommand(entry);
      this.changed();
    }
    if (b.teamChanged) this.safe(() => this.loadTeam()).then(() => this.changed());
  }

  // ---------- чат і бот ----------
  async say(text) {
    if (!this.client?.connected) return;
    try { await this.client.sendTeamMessage(`[Lookout] ${text}`); } catch { /* не критично */ }
  }

  async sendChat(text) {
    if (!this.client?.connected) throw new Error(this.t('rpNotConnected'));
    await this.client.sendTeamMessage(String(text).slice(0, 128));
  }

  gameTimeText() {
    const tm = this.live.time;
    if (!tm) return '?';
    const h = Math.floor(tm.time);
    const mm = String(Math.floor((tm.time - h) * 60)).padStart(2, '0');
    const isDay = tm.time >= tm.sunrise && tm.time < tm.sunset;
    const gameHours = isDay ? tm.sunset - tm.time : (tm.sunrise - tm.time + 24) % 24;
    const realMin = Math.max(0, Math.round((gameHours / 24) * (tm.dayLengthMinutes || 60)));
    return this.t(isDay ? 'rpTimeDay' : 'rpTimeNight', { time: `${h}:${mm}`, min: realMin });
  }

  handleCommand(entry) {
    const bot = this.cfg.bot;
    if (!bot.enabled || !entry.message.startsWith(bot.prefix)) return;
    const [cmdRaw, ...args] = entry.message.slice(bot.prefix.length).trim().split(/\s+/);
    const cmd = (cmdRaw || '').toLowerCase();
    const info = this.live.info;
    const findType = (type) => this.live.markers.filter((m) => m.type === type).map((m) => m.grid);
    switch (cmd) {
      case 'time': this.say(this.gameTimeText()); break;
      case 'pop': if (info) this.say(this.t('rpPop', { p: info.players, max: info.maxPlayers, q: info.queuedPlayers || 0 })); break;
      case 'team': {
        const on = this.live.team.filter((m) => m.isOnline).map((m) => m.name);
        this.say(this.t('rpTeamOnline', { n: on.length, names: on.join(', ') || '—' }));
        break;
      }
      case 'heli': case 'cargo': case 'chinook': case 'ch47': {
        const type = { heli: MARKER.heli, cargo: MARKER.cargo, chinook: MARKER.ch47, ch47: MARKER.ch47 }[cmd];
        const at = findType(type);
        this.say(at.length ? this.t('rpWhere', { what: cmd, grid: at.join(', ') }) : this.t('rpNone', { what: cmd }));
        break;
      }
      case 'online': {
        const q = args.join(' ').toLowerCase();
        const groups = this.store.data.groups.filter((g) => !q || g.name.toLowerCase().includes(q));
        const lines = groups.map((g) => {
          const on = this.store.data.players.filter((p) => p.groupId === g.id && p.status?.online).map((p) => p.name);
          return `${g.name}: ${on.length ? on.join(', ') : '—'}`;
        });
        this.say(lines.join(' | ').slice(0, 120) || this.t('rpNoGroups'));
        break;
      }
      case 'timer': {
        const m = /^(\d+)(m|min|хв|м)?$/i.exec(args[0] || '');
        if (!m) { this.say(this.t('rpTimerUsage', { p: bot.prefix })); break; }
        const minutes = Math.min(180, Number(m[1]));
        const label = args.slice(1).join(' ') || '⏰';
        this.say(this.t('rpTimerSet', { min: minutes, label }));
        this.chatTimers.push(setTimeout(() => this.say(this.t('rpTimerDone', { label })), minutes * 60000));
        break;
      }
      case 'help': this.say(this.t('rpHelp', { p: bot.prefix })); break;
      default: break;
    }
  }

  // Повідомлення трекера (гравці з груп зайшли/вийшли) — у тімчат
  announceTracker(text) {
    if (this.cfg.bot.enabled && this.cfg.bot.announceTracker) this.say(text);
  }

  updateBot(patch) {
    const b = this.cfg.bot;
    for (const k of ['enabled', 'announceEvents', 'announceTeam', 'announceTracker']) if (typeof patch[k] === 'boolean') b[k] = patch[k];
    if (typeof patch.prefix === 'string' && /^\S{1,3}$/.test(patch.prefix)) b.prefix = patch.prefix;
    this.changed();
  }

  renameDevice(id, name) {
    const d = this.cfg.devices.find((x) => x.id === id);
    if (d && name.trim()) d.name = name.trim().slice(0, 40);
    this.changed();
  }

  removeDevice(id) {
    this.cfg.devices = this.cfg.devices.filter((x) => x.id !== id);
    this.changed();
  }

  removeServer(id) {
    this.cfg.servers = this.cfg.servers.filter((x) => x.id !== id);
    this.cfg.devices = this.cfg.devices.filter((x) => x.serverId !== id);
    if (this.cfg.activeServerId === id) { this.cfg.activeServerId = null; this.disconnect(); this.live = this.emptyLive(); }
    this.changed();
  }
}

module.exports = { RustPlusManager, grid, MARKER };
