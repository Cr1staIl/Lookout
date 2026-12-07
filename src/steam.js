// Steam: вхід через офіційний OpenID, дані профілю, статус «в грі».
// Нічого не читає з гри — лише відкриті сторінки та API Steam.

const OPENID = 'https://steamcommunity.com/openid/login';
const RETURN_TO = 'http://localhost/lookout/auth';
const REALM = 'http://localhost/';
const RUST_APP_ID = '252490';

function loginUrl() {
  const p = new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'checkid_setup',
    'openid.return_to': RETURN_TO,
    'openid.realm': REALM,
    'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
    'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select',
  });
  return `${OPENID}?${p}`;
}

// Перевіряє відповідь Steam (check_authentication) і повертає SteamID64.
async function verifyLogin(url) {
  const params = new URL(url).searchParams;
  if (params.get('openid.mode') !== 'id_res') throw new Error('Вхід скасовано');
  if (params.get('openid.op_endpoint') !== OPENID) throw new Error('Невідомий сервер входу');
  if (params.get('openid.return_to') !== RETURN_TO) throw new Error('Невірна адреса повернення');

  const check = new URLSearchParams(params);
  check.set('openid.mode', 'check_authentication');
  const res = await fetch(OPENID, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: check.toString(),
  });
  const text = await res.text();
  if (!/is_valid\s*:\s*true/.test(text)) throw new Error('Steam не підтвердив вхід');

  const m = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/.exec(params.get('openid.claimed_id') || '');
  if (!m) throw new Error('Не вдалося отримати SteamID');
  return m[1];
}

function xmlTag(xml, name) {
  const m = new RegExp(`<${name}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${name}>`).exec(xml);
  return m ? m[1].trim() : '';
}

// Профіль через публічний XML (ключ не потрібен).
async function profileXml(steamIdOrVanityUrl) {
  const base = /^\d{17}$/.test(steamIdOrVanityUrl)
    ? `https://steamcommunity.com/profiles/${steamIdOrVanityUrl}`
    : steamIdOrVanityUrl.replace(/\/+$/, '');
  const res = await fetch(`${base}/?xml=1`, { headers: { 'Accept-Language': 'en' } });
  if (!res.ok) throw new Error(`Steam ${res.status}`);
  const xml = await res.text();
  const steamId = xmlTag(xml, 'steamID64');
  if (!steamId) throw new Error('Профіль Steam не знайдено');
  const gameLink = xmlTag(xml, 'gameLink');
  const inRust = gameLink.includes(`/app/${RUST_APP_ID}`) || /^Rust$/i.test(xmlTag(xml, 'gameName'));
  return {
    steamId,
    name: xmlTag(xml, 'steamID'),
    avatar: xmlTag(xml, 'avatarFull') || xmlTag(xml, 'avatarMedium'),
    isPublic: xmlTag(xml, 'privacyState') === 'public',
    online: xmlTag(xml, 'onlineState') !== 'offline',
    inRust,
    serverIp: inRust ? xmlTag(xml, 'inGameServerIP') : '',
  };
}

// Пакетний статус через Steam Web API (потрібен безкоштовний ключ).
async function summaries(steamIds, key) {
  const out = new Map();
  for (let i = 0; i < steamIds.length; i += 100) {
    const ids = steamIds.slice(i, i + 100).join(',');
    const res = await fetch(`https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(key)}&steamids=${ids}`);
    if (res.status === 403) throw new Error('Невірний Steam API ключ');
    if (!res.ok) throw new Error(`Steam API ${res.status}`);
    const json = await res.json();
    for (const p of json?.response?.players || []) {
      const inRust = p.gameid === RUST_APP_ID;
      out.set(p.steamid, {
        steamId: p.steamid,
        name: p.personaname,
        avatar: p.avatarfull,
        isPublic: p.communityvisibilitystate === 3,
        online: p.personastate > 0,
        inRust,
        serverIp: inRust ? (p.gameserverip || '') : '',
      });
    }
  }
  return out;
}

// Розбір того, що користувач вставив: SteamID64, посилання на профіль або BattleMetrics.
async function parsePlayerInput(input, key) {
  const s = String(input || '').trim();
  if (/^\d{17}$/.test(s)) return { steamId: s };

  let m = /steamcommunity\.com\/profiles\/(\d{17})/.exec(s);
  if (m) return { steamId: m[1] };

  m = /battlemetrics\.com\/(?:rcon\/)?players\/(\d+)/.exec(s);
  if (m) return { bmId: m[1] };

  m = /steamcommunity\.com\/id\/([^/?#\s]+)/.exec(s);
  const vanity = m ? m[1] : (/^[A-Za-z0-9_-]{2,32}$/.test(s) ? s : null);
  if (vanity) {
    if (key) {
      const res = await fetch(`https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?key=${encodeURIComponent(key)}&vanityurl=${encodeURIComponent(vanity)}`);
      const json = await res.json().catch(() => null);
      if (json?.response?.success === 1) return { steamId: json.response.steamid };
    }
    const p = await profileXml(`https://steamcommunity.com/id/${encodeURIComponent(vanity)}`);
    return { steamId: p.steamId };
  }
  throw new Error('Встав SteamID64, посилання на профіль Steam або BattleMetrics');
}

module.exports = { loginUrl, verifyLogin, profileXml, summaries, parsePlayerInput, RETURN_TO };
