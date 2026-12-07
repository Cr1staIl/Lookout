// Трекер: раз на N секунд оновлює твій статус і статус гравців з груп.
// Джерела: Steam (статус «в Rust» + адреса сервера) і BattleMetrics (онлайн, сервер, останній візит).
const { EventEmitter } = require('events');
const steam = require('./steam');
const bmApi = require('./battlemetrics');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SERVER_CACHE_MS = 10 * 60 * 1000;

class Tracker extends EventEmitter {
  constructor(store, t) {
    super();
    this.store = store;
    this.t = t;
    this.timer = null;
    this.running = false;
    this.serverCache = new Map(); // "ip:port" → { at, server }
    this.lastError = '';
  }

  get s() { return this.store.data.settings; }

  start() {
    this.stop();
    const loop = async () => {
      await this.tick();
      const sec = Math.max(30, Number(this.s.pollSeconds) || 60);
      this.timer = setTimeout(loop, sec * 1000);
    };
    loop();
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  async serverByAddress(address) {
    if (!address) return null;
    const hit = this.serverCache.get(address);
    if (hit && Date.now() - hit.at < SERVER_CACHE_MS) return hit.server;
    const server = await bmApi.findServerByAddress(address, this.s.bmToken).catch(() => null);
    this.serverCache.set(address, { at: Date.now(), server });
    return server;
  }

  // Статус зі Steam для списку SteamID (з ключем — одним запитом, без ключа — по одному через XML).
  async steamStatuses(ids) {
    const map = new Map();
    if (!ids.length) return map;
    if (this.s.steamApiKey) return steam.summaries(ids, this.s.steamApiKey);
    for (const id of ids) {
      try { map.set(id, await steam.profileXml(id)); } catch { /* пропускаємо */ }
      await sleep(1200);
    }
    return map;
  }

  async tick() {
    if (this.running || !this.store.data.account) return;
    this.running = true;
    this.lastError = '';
    try {
      await this.updateMe();
      await this.updatePlayers();
    } catch (e) {
      this.lastError = e.message;
    } finally {
      this.running = false;
      this.store.save();
      this.emit('changed');
    }
  }

  async updateMe() {
    const acc = this.store.data.account;
    const st = this.s.steamApiKey
      ? (await steam.summaries([acc.steamId], this.s.steamApiKey)).get(acc.steamId)
      : await steam.profileXml(acc.steamId);
    if (!st) return;
    acc.name = st.name || acc.name;
    acc.avatar = st.avatar || acc.avatar;

    const prev = this.store.data.me || {};
    const me = { ...prev, online: st.online, inRust: st.inRust, isPublic: st.isPublic, checkedAt: Date.now() };

    if (st.inRust && st.serverIp) {
      const server = await this.serverByAddress(st.serverIp);
      me.serverIp = st.serverIp;
      if (server) {
        const full = await bmApi.serverInfo(server.bmId, this.s.bmToken).catch(() => server);
        me.server = full;
        me.lastPlayedAt = Date.now();
      }
    } else if (!st.inRust && acc.bmId) {
      // Профіль приватний або Steam не віддав адресу — пробуємо BattleMetrics
      const bm = await bmApi.playerStatus(acc.bmId, this.s.bmToken).catch(() => null);
      if (bm?.online && bm.server) {
        me.inRust = true;
        me.server = await bmApi.serverInfo(bm.server.bmId, this.s.bmToken).catch(() => bm.server);
        me.lastPlayedAt = Date.now();
      }
    }
    if (me.server?.bmId && me.server.bmId !== prev.server?.bmId && me.inRust) {
      this.store.addEvent('me', this.t('meServer', { server: me.server.name }));
    }
    this.store.data.me = me;
  }

  async updatePlayers() {
    const players = this.store.data.players;
    if (!players.length) return;

    const steamMap = await this.steamStatuses(players.filter((p) => p.steamId).map((p) => p.steamId)).catch((e) => {
      this.lastError = e.message;
      return new Map();
    });

    for (const p of players) {
      const st = p.steamId ? steamMap.get(p.steamId) : null;
      let bm = null;
      if (p.bmId) {
        bm = await bmApi.playerStatus(p.bmId, this.s.bmToken).catch(() => null);
        await sleep(700);
      }

      const newName = (st && st.name) || (!p.name && bm?.name) || p.name;
      p.nameHistory = p.nameHistory || (p.name ? [{ name: p.name, at: p.addedAt || Date.now() }] : []);
      if (newName && newName !== p.name) {
        if (p.name) this.store.addEvent('rename', this.t('rename', { old: p.name, name: newName }));
        p.nameHistory.unshift({ name: newName, at: Date.now() });
        p.nameHistory = p.nameHistory.slice(0, 30);
        p.name = newName;
      }
      if (st?.avatar) p.avatar = st.avatar;

      const online = !!(st?.inRust || bm?.online);
      let server = bm?.server || null;
      if (!server && st?.inRust && st.serverIp) server = await this.serverByAddress(st.serverIp);

      const prev = p.status || {};
      const now = Date.now();
      const status = {
        online,
        steamOnline: !!st?.online,
        isPublic: st ? st.isPublic : prev.isPublic,
        server: online ? server : null,
        since: online ? (prev.online ? prev.since : now) : null,
        lastSeen: online ? now : (bm?.lastSeen || prev.lastSeen || null),
        lastServer: server || bm?.lastServer || prev.lastServer || null,
        checkedAt: now,
      };

      p.sessions = p.sessions || [];
      const group = this.store.data.groups.find((g) => g.id === p.groupId);
      const label = `${p.name || p.steamId || p.bmId}${group ? ` [${group.name}]` : ''}`;

      if (online && !prev.online) {
        p.sessions.unshift({ start: now, end: null, server: server?.name || '' });
        this.notify(group, 'join', this.t('join', { name: label, server: server ? ` — ${server.name}` : '' }));
      } else if (!online && prev.online) {
        if (p.sessions[0] && !p.sessions[0].end) p.sessions[0].end = now;
        this.notify(group, 'leave', this.t('leave', { name: label }));
      } else if (online && prev.online && server?.bmId && prev.server?.bmId && server.bmId !== prev.server.bmId) {
        if (p.sessions[0] && !p.sessions[0].end) p.sessions[0].end = now;
        p.sessions.unshift({ start: now, end: null, server: server.name });
        this.notify(group, 'move', this.t('move', { name: label, server: server.name }));
      }
      p.sessions = p.sessions.slice(0, 1000);
      p.status = status;
    }
  }

  notify(group, type, text) {
    this.store.addEvent(type, text);
    if (group && group.notify === false) return;
    this.emit('alert', text);
  }
}

module.exports = { Tracker };
