// Клієнт Rust+ (офіційний протокол застосунку-компаньйона Rust).
// З'єднання йде на app.port сервера, так само як у мобільного застосунку Rust+.
const path = require('path');
const { EventEmitter } = require('events');
const WebSocket = require('ws');
const protobuf = require('protobufjs');

let protoRoot = null;
async function loadProto() {
  if (!protoRoot) protoRoot = await protobuf.load(path.join(__dirname, 'rustplus.proto'));
  return protoRoot;
}

class RustPlusClient extends EventEmitter {
  constructor({ ip, port, playerId, playerToken, useProxy = false }) {
    super();
    this.ip = ip;
    this.port = port;
    this.playerId = String(playerId);
    this.playerToken = Number(playerToken);
    this.useProxy = useProxy;
    this.seq = 0;
    this.pending = new Map();
    this.ws = null;
  }

  async connect() {
    const root = await loadProto();
    this.AppRequest = root.lookupType('rustplus.AppRequest');
    this.AppMessage = root.lookupType('rustplus.AppMessage');
    this.disconnect();
    const url = this.useProxy
      ? `wss://companion-rust.facepunch.com/game/${this.ip}/${this.port}`
      : `ws://${this.ip}:${this.port}`;
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, { handshakeTimeout: 10000 });
      this.ws = ws;
      let opened = false;
      ws.on('open', () => { opened = true; this.emit('connected'); resolve(); });
      ws.on('error', (e) => { if (!opened) reject(e); this.emit('error', e); });
      ws.on('close', () => {
        for (const p of this.pending.values()) p.reject(new Error('disconnected'));
        this.pending.clear();
        if (this.ws === ws) this.ws = null;
        this.emit('disconnected');
      });
      ws.on('message', (data) => this.onMessage(data));
    });
  }

  disconnect() {
    if (this.ws) {
      try { this.ws.terminate(); } catch { /* вже закрито */ }
      this.ws = null;
    }
  }

  get connected() {
    return !!this.ws && this.ws.readyState === WebSocket.OPEN;
  }

  onMessage(data) {
    let msg;
    try {
      msg = this.AppMessage.toObject(this.AppMessage.decode(data), { longs: String, bytes: Buffer, defaults: false });
    } catch {
      return;
    }
    if (msg.response) {
      const p = this.pending.get(msg.response.seq);
      if (p) {
        this.pending.delete(msg.response.seq);
        clearTimeout(p.timer);
        if (msg.response.error) p.reject(new Error(msg.response.error.error || 'error'));
        else p.resolve(msg.response);
        return;
      }
    }
    if (msg.broadcast) this.emit('broadcast', msg.broadcast);
  }

  request(data, timeoutMs = 10000) {
    if (!this.connected) return Promise.reject(new Error('not connected'));
    const seq = ++this.seq;
    const payload = this.AppRequest.fromObject({ seq, playerId: this.playerId, playerToken: this.playerToken, ...data });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(seq); reject(new Error('timeout')); }, timeoutMs);
      this.pending.set(seq, { resolve, reject, timer });
      this.ws.send(this.AppRequest.encode(payload).finish());
    });
  }

  getInfo() { return this.request({ getInfo: {} }).then((r) => r.info); }
  getTime() { return this.request({ getTime: {} }).then((r) => r.time); }
  getMap() { return this.request({ getMap: {} }, 30000).then((r) => r.map); }
  getTeamInfo() { return this.request({ getTeamInfo: {} }).then((r) => r.teamInfo); }
  getTeamChat() { return this.request({ getTeamChat: {} }).then((r) => r.teamChat); }
  getMapMarkers() { return this.request({ getMapMarkers: {} }).then((r) => r.mapMarkers); }
  getEntityInfo(entityId) { return this.request({ entityId, getEntityInfo: {} }).then((r) => r.entityInfo); }
  setEntityValue(entityId, value) { return this.request({ entityId, setEntityValue: { value } }); }
  sendTeamMessage(message) { return this.request({ sendTeamMessage: { message: String(message).slice(0, 128) } }); }
}

module.exports = { RustPlusClient, loadProto };
