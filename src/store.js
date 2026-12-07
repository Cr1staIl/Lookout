// Просте сховище: один JSON-файл у папці даних застосунку (не в папці гри).
const fs = require('fs');
const path = require('path');

const DEFAULT_SETTINGS = {
  steamApiKey: '',
  bmToken: '',
  telegramToken: '',
  telegramChatId: '',
  pollSeconds: 60,
  notifyDesktop: true,
  notifyEvents: false,
  language: 'uk',
};

function defaults() {
  return {
    account: null,        // { steamId, name, avatar, bmId, since }
    me: null,             // { online, inRust, serverIp, server, checkedAt }
    settings: { ...DEFAULT_SETTINGS },
    groups: [],           // { id, name, color, notify }
    players: [],          // { id, steamId, bmId, name, avatar, groupId, status, sessions, addedAt }
    events: [],           // { id, at, type, text }
  };
}

class Store {
  constructor(file) {
    this.file = file;
    this.data = defaults();
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      this.data = { ...defaults(), ...saved, settings: { ...DEFAULT_SETTINGS, ...(saved.settings || {}) } };
    } catch {
      // перший запуск або пошкоджений файл: починаємо з нуля
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  addEvent(type, text) {
    this.data.events.unshift({ id: uid(), at: Date.now(), type, text });
    this.data.events = this.data.events.slice(0, 500);
  }
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

module.exports = { Store, uid };
