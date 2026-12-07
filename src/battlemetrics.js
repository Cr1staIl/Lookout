// BattleMetrics API: сервери, гравці, онлайн-статус. Зовнішній сайт, гру не чіпає.
const BASE = 'https://api.battlemetrics.com';

async function bm(pathAndQuery, { token, method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + pathAndQuery, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 429) throw new Error('BattleMetrics: забагато запитів, повторю пізніше');
  if (res.status === 401 || res.status === 403) throw new Error('BattleMetrics: потрібен або невірний токен');
  if (!res.ok) throw new Error(`BattleMetrics ${res.status}`);
  return res.json();
}

function normServer(s) {
  if (!s) return null;
  const a = s.attributes || {};
  const d = a.details || {};
  const seed = d.rust_world_seed ?? d.seed ?? null;
  const size = d.rust_world_size ?? d.worldSize ?? null;
  return {
    bmId: s.id,
    name: a.name || 'Сервер',
    ip: a.ip || '',
    port: a.port || null,
    players: a.players ?? null,
    maxPlayers: a.maxPlayers ?? null,
    country: a.country || '',
    status: a.status || '',
    map: d.map || '',
    seed,
    size,
    lastWipe: d.rust_last_wipe || null,
    headerImage: /^https:\/\//.test(d.rust_headerimage || '') ? d.rust_headerimage : '',
    mapUrl: seed && size ? `https://rustmaps.com/map/${size}_${seed}` : null,
    bmUrl: `https://www.battlemetrics.com/servers/rust/${s.id}`,
    connect: a.ip && a.port ? `client.connect ${a.ip}:${a.port}` : '',
  };
}

async function serverInfo(serverId, token) {
  const j = await bm(`/servers/${encodeURIComponent(serverId)}`, { token });
  return normServer(j.data);
}

// Шукає сервер Rust за адресою "ip:port" (так її віддає Steam).
async function findServerByAddress(address, token) {
  const [ip, portStr] = String(address).split(':');
  if (!ip) return null;
  const port = Number(portStr);
  const j = await bm(`/servers?filter[game]=rust&filter[search]=${encodeURIComponent(ip)}&page[size]=50`, { token });
  const list = (j.data || []).filter((s) => s.attributes?.ip === ip);
  const exact = list.find((s) => s.attributes.port === port || s.attributes.portQuery === port);
  return normServer(exact || list[0] || null);
}

// Онлайн-статус гравця BattleMetrics (за його BM ID).
async function playerStatus(bmId, token) {
  const j = await bm(`/players/${encodeURIComponent(bmId)}?include=server`, { token });
  const servers = (j.included || []).filter(
    (x) => x.type === 'server' && (!x.relationships?.game || x.relationships.game.data?.id === 'rust'),
  );
  let online = null;
  let last = null;
  for (const s of servers) {
    const meta = s.meta || {};
    if (meta.online) online = s;
    if (meta.lastSeen && (!last || meta.lastSeen > last.meta.lastSeen)) last = s;
  }
  return {
    name: j.data?.attributes?.name || '',
    online: !!online,
    server: online ? normServer(online) : null,
    lastSeen: last?.meta?.lastSeen ? Date.parse(last.meta.lastSeen) : null,
    lastServer: last ? normServer(last) : null,
  };
}

// SteamID → BattleMetrics ID. Потрібен токен BattleMetrics; без нього повертає null.
async function matchSteamId(steamId, token) {
  if (!token) return null;
  try {
    const j = await bm('/players/quick-match', {
      token,
      method: 'POST',
      body: { data: [{ type: 'identifier', attributes: { type: 'steamID', identifier: steamId } }] },
    });
    for (const item of j.data || []) {
      const id = item.relationships?.player?.data?.id;
      if (id) return id;
    }
  } catch {
    // токен без потрібних прав або гравця нема в базі — не критично
  }
  return null;
}

module.exports = { serverInfo, findServerByAddress, playerStatus, matchSteamId };
