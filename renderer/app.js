// Lookout — інтерфейс (стиль «тактичний радар»).
const api = window.lookout;
let S = null;
const ui = {
  tab: 'profile',
  animate: true,
  group: 'all',
  busy: false,
  newGroupColor: '#9be36f',
  renameGroup: false,
  groupNotes: false,
  player: null,
  bmEdit: false,
  tool: 'decay',
  form: {},
};
const COLORS = ['#9be36f', '#5ad6c8', '#f0b429', '#ff6b5a', '#b48cff'];
const TABS = ['profile', 'map', 'tracker', 'tools', 'log', 'settings'];

const $ = (sel) => document.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeImg = (url) => (/^https:\/\//.test(url || '') ? esc(url) : 'logo.png');

// ---------- мова ----------
const lang = () => (S?.settings?.language && I18N[S.settings.language] ? S.settings.language : 'uk');
function t(key, vars = {}) {
  let s = I18N[lang()][key] ?? I18N.uk[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}
const LOCALE = { uk: 'uk-UA', ru: 'ru-RU', en: 'en-GB' };

function dur(ms) {
  if (!ms || ms < 0) return '—';
  const m = Math.floor(ms / 60000);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (d) return `${d} ${t('u_d')} ${h % 24} ${t('u_h')}`;
  if (h) return `${h} ${t('u_h')} ${m % 60} ${t('u_m')}`;
  return `${m} ${t('u_m')}`;
}
const ago = (ts) => (ts ? t('ago', { t: dur(Date.now() - ts) }) : '—');
const clock = (ts) => new Date(ts).toLocaleString(LOCALE[lang()], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

let toastTimer = null;
function toast(text, err = false) {
  const el = $('#toast');
  el.textContent = text;
  el.className = err ? 'err show' : 'show';
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

async function act(promise, okMsg) {
  ui.busy = true;
  render();
  const r = await promise;
  ui.busy = false;
  if (!r || !r.ok) toast(r?.error || t('error'), true);
  else if (okMsg) toast(okMsg);
  render();
  return r;
}

function langSelect(cls = '') {
  return `<select class="input lang ${cls}" data-action="lang" aria-label="${t('language')}">
    ${[['uk', 'UA', 'UA · Українська'], ['ru', 'RU', 'RU · Русский'], ['en', 'EN', 'EN · English']].map(([v, short, long]) => `<option value="${v}" ${lang() === v ? 'selected' : ''}>${cls === 'mini' ? short : long}</option>`).join('')}
  </select>`;
}

// ---------- вхід ----------
function loginView() {
  return `
  <div class="login"><div class="login-card enter">
    <img class="logo" src="logo.png" alt="">
    <h1>[ LOOKOUT ]</h1>
    <p>${t('loginTagline')}</p>
    <button class="steam-btn" data-action="login" ${ui.busy ? 'disabled' : ''}>${ui.busy ? t('loginWaiting') : t('loginBtn')}</button>
    <p class="dim">${ui.busy ? t('loginHintBusy') : t('loginHint')}</p>
    ${ui.busy ? `<button class="btn small" data-action="login">${t('loginReopen')}</button>` : ''}
    ${langSelect()}
  </div></div>`;
}

// ---------- шапка ----------
function headerView() {
  const srv = S.me?.server;
  const online = S.players.filter((p) => p.status?.online).length;
  return `
  <header class="top">
    <div class="brand"><img src="logo.png" alt="">[ LOOKOUT ]</div>
    <nav class="tabs">${TABS.map((id) => `<button class="${ui.tab === id ? 'on' : ''}" data-action="tab" data-id="${id}">${t('tab_' + id)}</button>`).join('')}</nav>
    <div class="spacer"></div>
    <span class="stat srv" title="${esc(srv?.name || '')}">SRV <b>${esc(srv ? srv.name : '—')}</b></span>
    ${srv ? `<span class="stat">POP <b>${esc(srv.players ?? '?')}/${esc(srv.maxPlayers ?? '?')}</b></span>` : ''}
    <span class="stat">${t('targets')} <b>${online}/${S.players.length}</b></span>
    <span class="stat ${S.tracker.lastError ? 'red-c' : 'on-c'}" title="${esc(S.tracker.lastError)}">${S.tracker.lastError ? t('linkErr') : '■ LINK OK'}</span>
    ${langSelect('mini')}
    <span class="me-chip"><img src="${safeImg(S.account.avatar)}" alt=""><span>${esc(S.account.name)}</span></span>
  </header>
  ${updateBar()}`;
}

function updateBar() {
  const u = S.update;
  if (u.status === 'ready') return `<div class="updatebar"><b class="on-c">${t('updReady', { v: esc(u.version) })}</b><button class="btn primary small" data-action="install-update">${t('updRestart')}</button></div>`;
  if (u.status === 'downloading') return `<div class="updatebar"><span class="muted">${t('updDownloading', { v: esc(u.version), p: u.percent })}</span></div>`;
  return '';
}

// ---------- профіль ----------
function setupHints() {
  const items = [];
  if (!S.hasKeys.steam) items.push([t('keySteam'), t('keySteamWhy'), 'https://steamcommunity.com/dev/apikey']);
  if (!S.hasKeys.telegram) items.push([t('keyTg'), t('keyTgWhy'), 'https://t.me/BotFather']);
  if (!items.length) return '';
  return `<div class="card alert" style="margin-bottom: 20px">
    <h2 class="h2 amber-c">${t('setupTitle')}</h2>
    ${items.map(([name, why, url]) => `<div class="row" style="margin-bottom: 6px"><b>${name}</b><span class="muted">— ${why}</span><span style="flex:1"></span><button class="btn small" data-action="open" data-url="${url}">${t('get')}</button></div>`).join('')}
    <button class="btn small" data-action="tab" data-id="settings" style="margin-top: 8px">${t('toSettings')}</button>
  </div>`;
}

function serverCard(srv) {
  if (!srv) {
    return `<div class="card corner">
      <h2 class="h2">${t('yourServer')}</h2>
      <p>${t('noServer')}</p>
      ${S.me && S.me.isPublic === false ? `<p class="amber-c">${t('privateProfile')}</p>` : ''}
      <label class="field" style="margin-top: 12px">${t('manualServer')}
        <div class="row"><input class="input" style="flex:1" data-bind="manualServer" placeholder="https://www.battlemetrics.com/servers/rust/…"><button class="btn" data-action="set-server">OK</button></div>
      </label>
    </div>`;
  }
  return `<div class="card corner">
    <h2 class="h2">${t('yourServer')} ${S.me?.inRust ? `<span class="badge on-c">${t('playingNow')}</span>` : ''}</h2>
    <div class="big-name" style="margin-bottom: 14px">${esc(srv.name)}</div>
    <div class="kv">
      <span>${t('online')}</span><span>${esc(srv.players ?? '?')}/${esc(srv.maxPlayers ?? '?')}</span>
      <span>${t('map')}</span><span>${esc(srv.map || '—')}</span>
      <span>${t('sizeSeed')}</span><span>${esc(srv.size || '—')} / ${esc(srv.seed || '—')}</span>
      <span>${t('lastWipe')}</span><span>${srv.lastWipe ? esc(clock(Date.parse(srv.lastWipe))) : '—'}</span>
      <span>${t('address')}</span><span>${esc(srv.ip)}:${esc(srv.port ?? '')}</span>
      ${S.me?.lastPlayedAt ? `<span>${t('playedHere')}</span><span>${ago(S.me.lastPlayedAt)}</span>` : ''}
    </div>
    <div class="row" style="margin-top: 16px; flex-wrap: wrap">
      ${srv.mapUrl ? `<button class="btn primary" data-action="tab" data-id="map">${t('openMap')}</button>` : ''}
      ${srv.connect ? `<button class="btn" data-action="copy" data-text="${esc(srv.connect)}">${t('copyConnect')}</button>` : ''}
      <button class="btn" data-action="open" data-url="${esc(srv.bmUrl)}">BATTLEMETRICS</button>
      <button class="btn" data-action="refresh-server">${t('refresh')}</button>
    </div>
  </div>`;
}

function profileView() {
  const a = S.account;
  const me = S.me || {};
  const status = me.inRust ? `<span class="badge on-c">${t('inRust')}</span>` : me.online ? `<span class="badge amber-c">${t('onlineSteam')}</span>` : `<span class="badge off-c">${t('offline')}</span>`;
  const online = S.players.filter((p) => p.status?.online).length;
  return `
  ${setupHints()}
  <div class="grid2">
    <div class="card corner">
      <h2 class="h2">${t('profile')}</h2>
      <div class="row" style="gap: 16px; align-items: flex-start">
        <img class="avatar-lg" src="${safeImg(a.avatar)}" alt="">
        <div style="display: flex; flex-direction: column; gap: 8px">
          <div class="big-name">${esc(a.name)}</div>
          <div>${status}</div>
          <div class="muted">SteamID: ${esc(a.steamId)}</div>
          <div class="muted">BattleMetrics: ${a.bmId ? `<a href="#" data-action="open" data-url="https://www.battlemetrics.com/players/${esc(a.bmId)}">${esc(a.bmId)}</a>` : t('notLinked')}</div>
        </div>
      </div>
      ${!a.bmId ? `<label class="field" style="margin-top: 14px">${t('linkMyBm')}
        <div class="row"><input class="input" style="flex:1" data-bind="myBm" placeholder="https://www.battlemetrics.com/players/…"><button class="btn" data-action="set-my-bm">OK</button></div></label>` : ''}
      <div class="row" style="margin-top: 18px; gap: 24px">
        <span class="stat">${t('groupsCount')} <b>${S.groups.length}</b></span>
        <span class="stat">${t('playersCount')} <b>${S.players.length}</b></span>
        <span class="stat">${t('inGameNow')} <b class="on-c">${online}</b></span>
      </div>
    </div>
    ${serverCard(me.server)}
  </div>
  <div class="card" style="margin-top: 20px">
    <h2 class="h2">${t('lastEvents')}</h2>
    ${eventsList(S.events.slice(0, 8))}
  </div>`;
}

// ---------- карта ----------
function mapView() {
  const srv = S.me?.server;
  if (!srv) return `<div class="card corner"><p>${t('mapNoServer')}</p></div>`;
  return `
  <div class="mapbar">
    <b>${esc(srv.name)}</b>
    <span class="stat">${t('size')} <b>${esc(srv.size || '—')}</b></span>
    <span class="stat">${t('seed')} <b>${esc(srv.seed || '—')}</b></span>
    <span style="flex:1"></span>
    ${srv.mapUrl ? `<button class="btn small" data-action="open" data-url="${esc(srv.mapUrl)}">${t('openBrowser')}</button>` : ''}
    ${srv.connect ? `<button class="btn small" data-action="copy" data-text="${esc(srv.connect)}">${t('copyConnect')}</button>` : ''}
  </div>
  <div id="mapAnchor"></div>
  ${srv.mapUrl ? '' : `<div class="card"><p>${t('mapNoSeed')}</p></div>`}`;
}

// ---------- трекер ----------
function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
// Скільки часу гравець провів у грі за кожен з останніх N днів.
function perDay(p, days = 14) {
  const out = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = days - 1; i >= 0; i--) {
    const start = today.getTime() - i * 86400000;
    out.push({ start, end: start + 86400000, ms: 0 });
  }
  for (const s of p.sessions || []) {
    const sEnd = s.end || Date.now();
    for (const d of out) {
      const ov = Math.min(sEnd, d.end) - Math.max(s.start, d.start);
      if (ov > 0) d.ms += ov;
    }
  }
  return out;
}

function playerTodayMs(p) {
  const d = perDay(p, 1)[0];
  return d.ms;
}

function trackerView() {
  const sel = ui.group;
  const list = S.players.filter((p) => sel === 'all' || (sel === 'none' ? !p.groupId : p.groupId === sel));
  list.sort((a, b) => (b.status?.online ? 1 : 0) - (a.status?.online ? 1 : 0) || String(a.name).localeCompare(String(b.name)));
  const g = S.groups.find((x) => x.id === sel);
  const count = (fn) => { const ps = S.players.filter(fn); return `${ps.filter((p) => p.status?.online).length}/${ps.length}`; };
  const selected = S.players.find((p) => p.id === ui.player);

  const groupsHtml = `
    <button class="group-btn ${sel === 'all' ? 'on' : ''}" data-action="group" data-id="all"><span class="dot" style="background: var(--text)"></span>${t('allPlayers')}<span class="cnt">${count(() => true)}</span></button>
    ${S.groups.map((x) => `<button class="group-btn ${sel === x.id ? 'on' : ''}" data-action="group" data-id="${esc(x.id)}"><span class="dot" style="background: ${esc(x.color)}"></span><span class="gname">${esc(x.name)}</span><span class="cnt">${count((p) => p.groupId === x.id)}</span></button>`).join('')}
    <button class="group-btn ${sel === 'none' ? 'on' : ''}" data-action="group" data-id="none"><span class="dot" style="background: var(--dim)"></span>${t('noGroup')}<span class="cnt">${count((p) => !p.groupId)}</span></button>
    <div class="card" style="margin-top: 12px; padding: 14px">
      <h2 class="h2">${t('newGroup')}</h2>
      <input class="input" style="width: 100%" data-bind="newGroup" placeholder="${t('newGroupPh')}" maxlength="40">
      <div class="row" style="margin-top: 10px; justify-content: space-between">
        <div class="colors">${COLORS.map((c) => `<button aria-label="${c}" class="${ui.newGroupColor === c ? 'on' : ''}" style="background: ${c}" data-action="group-color" data-color="${c}"></button>`).join('')}</div>
        <button class="btn small primary" data-action="create-group">${t('create')}</button>
      </div>
    </div>`;

  const head = g ? `
    <div class="row" style="margin-bottom: 12px; flex-wrap: wrap">
      ${ui.renameGroup
        ? `<input class="input" data-bind="groupRename" maxlength="40"><button class="btn small primary" data-action="rename-group-save">${t('save')}</button>`
        : `<span class="big-name" style="color: ${esc(g.color)}">${esc(g.name)}</span><button class="btn small" data-action="rename-group">${t('rename')}</button>`}
      <button class="btn small ${ui.groupNotes ? 'on' : ''}" data-action="group-notes">${t('notes')}${g.notes ? ' •' : ''}</button>
      <label class="row muted"><input type="checkbox" data-action="group-notify" ${g.notify !== false ? 'checked' : ''}> ${t('notify')}</label>
      <span style="flex:1"></span>
      <button class="btn small danger" data-action="delete-group">${t('deleteGroup')}</button>
    </div>
    ${ui.groupNotes ? `<div class="notes-box"><textarea class="input" rows="3" data-bind="groupNotesText" placeholder="${t('groupNotesPh')}"></textarea><button class="btn small primary" data-action="group-notes-save">${t('save')}</button></div>` : ''}
  ` : `<div class="big-name" style="margin-bottom: 12px">${sel === 'none' ? t('noGroup') : t('allPlayers')}</div>`;

  const rows = list.map((p) => {
    const st = p.status || {};
    const where = st.online ? esc(st.server?.name || t('serverUnknown')) : (st.lastSeen ? `${t('wasSeen', { t: ago(st.lastSeen) })}${st.lastServer ? ` · ${esc(st.lastServer.name)}` : ''}` : t('notChecked'));
    const badge = st.online ? '<span class="badge on-c">ONLINE</span>' : '<span class="badge off-c">OFF</span>';
    const warn = st.isPublic === false && !p.bmId ? ` <span class="amber-c" title="${t('privateWarn')}">⚠</span>` : '';
    const grp = S.groups.find((x) => x.id === p.groupId);
    return `<tr class="${st.online ? '' : 'off'} ${ui.player === p.id ? 'sel' : ''}" data-action="player" data-id="${esc(p.id)}">
      <td><div class="name"><img class="av" src="${safeImg(p.avatar)}" alt=""><span>${esc(p.name || p.steamId || p.bmId)}${warn}${p.notes ? ' <span class="muted" title="' + esc(p.notes) + '">✎</span>' : ''}</span></div></td>
      <td>${badge}</td>
      <td class="where" title="${where.replace(/"/g, '&quot;')}">${where}</td>
      <td>${st.online ? dur(Date.now() - st.since) : '—'}</td>
      <td>${dur(playerTodayMs(p))}</td>
      <td>${grp ? `<span class="gtag" style="border-color: ${esc(grp.color)}; color: ${esc(grp.color)}">${esc(grp.name)}</span>` : '<span class="dim">—</span>'}</td>
    </tr>`;
  }).join('');

  return `<div class="tracker ${selected ? 'with-detail' : ''}">
    <div class="groups">${groupsHtml}</div>
    <div class="card" style="min-width: 0">
      ${head}
      <div class="row" style="margin-bottom: 6px">
        <input class="input" style="flex:1" data-bind="addPlayer" placeholder="${t('addPh')}">
        <button class="btn primary" data-action="add-player" ${ui.busy ? 'disabled' : ''}>${g ? t('addToGroup') : t('add')}</button>
        <button class="btn" data-action="refresh" title="${t('refresh')}" aria-label="${t('refresh')}">⟳</button>
      </div>
      <p class="dim" style="margin: 0 0 14px">${t('f7Hint')}</p>
      ${list.length ? `<table class="ptable"><thead><tr><th>${t('thPlayer')}</th><th>${t('thStatus')}</th><th>${t('thWhere')}</th><th>${t('thSession')}</th><th>${t('thToday')}</th><th>${t('thGroup')}</th></tr></thead><tbody>${rows}</tbody></table>`
        : `<p class="muted">${t('emptyGroup')}</p>`}
    </div>
    ${selected ? playerDetail(selected) : ''}
  </div>`;
}

function playerDetail(p) {
  const st = p.status || {};
  const days = perDay(p, 14);
  const max = Math.max(3600000, ...days.map((d) => d.ms));
  const week = days.slice(-7).reduce((a, d) => a + d.ms, 0);
  const wd = (ts) => new Date(ts).toLocaleDateString(LOCALE[lang()], { weekday: 'short' });
  const bars = days.map((d) => `<div class="bar" title="${esc(new Date(d.start).toLocaleDateString(LOCALE[lang()]))}: ${dur(d.ms)}"><span style="height: ${Math.round((d.ms / max) * 100)}%"></span><em>${wd(d.start).slice(0, 2)}</em></div>`).join('');
  const sessions = (p.sessions || []).slice(0, 8).map((s) => `<div class="srow"><span>${esc(clock(s.start))}</span><b>${s.end ? dur(s.end - s.start) : `<span class="on-c">${t('nowPlaying')}</span>`}</b><span class="muted ell">${esc(s.server || '')}</span></div>`).join('');
  const names = (p.nameHistory || []).map((n) => `<div class="srow"><b>${esc(n.name)}</b><span class="muted">${esc(clock(n.at))}</span></div>`).join('');
  const groupOptions = `<select class="input" data-action="move" data-id="${esc(p.id)}"><option value="">${t('noGroup')}</option>${S.groups.map((x) => `<option value="${esc(x.id)}" ${p.groupId === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`;

  return `<aside class="card detail ${ui.animDetail ? 'slide-in' : ''}">
    <div class="row" style="justify-content: space-between">
      <h2 class="h2" style="margin: 0">${t('playerCard')}</h2>
      <button class="btn small" data-action="close-player" aria-label="${t('close')}">✕</button>
    </div>
    <div class="row" style="gap: 14px; margin: 14px 0">
      <img class="avatar-md" src="${safeImg(p.avatar)}" alt="">
      <div style="min-width: 0">
        <div class="big-name ell">${esc(p.name || p.steamId || p.bmId)}</div>
        <div>${st.online ? '<span class="badge on-c">ONLINE</span>' : '<span class="badge off-c">OFF</span>'} <span class="muted">${st.online ? esc(st.server?.name || '') : (st.lastSeen ? t('wasSeen', { t: ago(st.lastSeen) }) : '')}</span></div>
      </div>
    </div>
    <div class="row" style="flex-wrap: wrap; margin-bottom: 14px">
      ${p.steamId ? `<button class="btn small" data-action="copy" data-text="${esc(p.steamId)}">SteamID</button><button class="btn small" data-action="open" data-url="https://steamcommunity.com/profiles/${esc(p.steamId)}">STEAM</button>` : ''}
      ${p.bmId ? `<button class="btn small" data-action="open" data-url="https://www.battlemetrics.com/players/${esc(p.bmId)}">BATTLEMETRICS</button>` : `<button class="btn small" data-action="bm-edit">+ BATTLEMETRICS</button>`}
    </div>
    ${ui.bmEdit ? `<div class="row" style="margin-bottom: 14px"><input class="input" style="flex:1" data-bind="bmLink" placeholder="https://www.battlemetrics.com/players/…"><button class="btn small primary" data-action="bm-save" data-id="${esc(p.id)}">OK</button></div>` : ''}
    <label class="field">${t('thGroup')}${groupOptions}</label>

    <h3 class="h3">${t('activity14')} · ${t('week')}: ${dur(week)}</h3>
    <div class="bars">${bars}</div>

    <h3 class="h3">${t('sessions')}</h3>
    ${sessions || `<p class="dim">${t('noSessions')}</p>`}

    <h3 class="h3">${t('nickHistory')}</h3>
    ${names || '<p class="dim">—</p>'}

    <h3 class="h3">${t('notes')}</h3>
    <textarea class="input" rows="3" style="width: 100%" data-bind="playerNotes" placeholder="${t('playerNotesPh')}"></textarea>
    <div class="row" style="margin-top: 8px; justify-content: space-between">
      <button class="btn small primary" data-action="player-notes-save" data-id="${esc(p.id)}">${t('save')}</button>
      <button class="btn small danger" data-action="remove" data-id="${esc(p.id)}">${t('removePlayer')}</button>
    </div>
  </aside>`;
}

// ---------- інструменти ----------
// Час повного гниття за ванільними налаштуваннями (без шафи / без ресурсів у шафі).
const DECAY = [['twig', 1], ['wood', 3], ['stone', 5], ['metal', 8], ['hqm', 12]];

// Коди камер CCTV на монументах (можуть змінитись з оновленнями Rust).
const CAMERAS = [
  ['mon_smallrig', ['OILRIG1HELI', 'OILRIG1DOCK', 'OILRIG1EXHAUST', 'OILRIG1L1', 'OILRIG1L2', 'OILRIG1L3', 'OILRIG1L4']],
  ['mon_largerig', ['OILRIG2HELI', 'OILRIG2DOCK', 'OILRIG2EXHAUST', 'OILRIG2L1', 'OILRIG2L2', 'OILRIG2L3A', 'OILRIG2L3B', 'OILRIG2L4', 'OILRIG2L5', 'OILRIG2L6']],
  ['mon_outpost', ['COMPOUNDSTREET', 'COMPOUNDCHILL', 'COMPOUNDCRUDE', 'COMPOUNDMUSIC']],
  ['mon_bandit', ['TOWNWEAPONS', 'CASINO']],
  ['mon_dome', ['DOME1', 'DOMETOP']],
  ['mon_airfield', ['AIRFIELDHELIPAD']],
];

// Генетика: вага генів при скрещуванні. Червоні (W, X) сильніші за зелені (G, Y, H).
const GENE_W = { G: 0.6, Y: 0.6, H: 0.6, W: 1, X: 1 };
const GENE_SCORE = { G: 2, Y: 2, H: 1, W: -3, X: -3, '?': -2 };
function crossbreed(neighbors, target) {
  let out = '';
  for (let i = 0; i < 6; i++) {
    const sum = {};
    for (const n of neighbors) sum[n[i]] = (sum[n[i]] || 0) + GENE_W[n[i]];
    const best = Math.max(...Object.values(sum));
    const top = Object.keys(sum).filter((k) => Math.abs(sum[k] - best) < 1e-9);
    out += best < 1e-9 ? target[i] : (top.length === 1 ? top[0] : '?');
  }
  return out;
}
const geneScore = (g) => [...g].reduce((a, c) => a + (GENE_SCORE[c] ?? 0), 0);
function bestCrosses(plants) {
  const res = [];
  const n = plants.length;
  for (let ti = 0; ti < n; ti++) {
    const others = plants.map((p, i) => i).filter((i) => i !== ti);
    const combos = [];
    const pick = (start, acc) => {
      if (acc.length) combos.push([...acc]);
      if (acc.length === 4) return;
      for (let k = start; k < others.length; k++) { acc.push(others[k]); pick(k + 1, acc); acc.pop(); }
    };
    pick(0, []);
    for (const c of combos) {
      const result = crossbreed(c.map((i) => plants[i]), plants[ti]);
      res.push({ target: ti, neighbors: c, result, score: geneScore(result) - c.length * 0.01 });
    }
  }
  res.sort((a, b) => b.score - a.score);
  const seen = new Set(plants);
  return res.filter((r) => (seen.has(r.result) ? false : seen.add(r.result))).slice(0, 5);
}

function toolsView() {
  const tabs = ['decay', 'cams', 'genes'].map((id) => `<button class="pill ${ui.tool === id ? 'on' : ''}" data-action="tool" data-id="${id}">${t('tool_' + id)}</button>`).join('');
  let body = '';
  if (ui.tool === 'decay') {
    const tier = ui.form.decayTier || 'stone';
    const hp = Math.min(100, Math.max(1, Number(ui.form.decayHp || 100)));
    const hours = (DECAY.find((d) => d[0] === tier) || DECAY[2])[1] * (hp / 100);
    body = `<div class="grid2">
      <div class="card corner" style="display: flex; flex-direction: column; gap: 14px">
        <label class="field">${t('decayTier')}<select class="input" data-bind="decayTier" data-action="rerender">${DECAY.map(([k]) => `<option value="${k}" ${tier === k ? 'selected' : ''}>${t('tier_' + k)}</option>`).join('')}</select></label>
        <label class="field">${t('decayHp')}<input class="input" type="number" min="1" max="100" data-bind="decayHp" data-action="rerender" value="${hp}"></label>
        <div class="result"><span class="muted">${t('decayResult')}</span><b class="on-c">${dur(hours * 3600000)}</b></div>
        <p class="dim">${t('decayNote')}</p>
      </div>
      <div class="card">
        <h2 class="h2">${t('decayTable')}</h2>
        <div class="kv">${DECAY.map(([k, h]) => `<span>${t('tier_' + k)}</span><span>${dur(h * 3600000)}</span>`).join('')}</div>
      </div>
    </div>`;
  } else if (ui.tool === 'cams') {
    body = `<p class="dim">${t('camsNote')}</p><div class="cams">${CAMERAS.map(([mon, codes]) => `<div class="card"><h2 class="h2">${t(mon)}</h2>${codes.map((c) => `<button class="code" data-action="copy" data-text="${c}">${c}</button>`).join('')}</div>`).join('')}</div>`;
  } else {
    const raw = String(ui.form.genes || '').toUpperCase();
    const plants = raw.split(/[\s,;]+/).filter((g) => /^[GYHWX]{6}$/.test(g)).slice(0, 12);
    const best = plants.length >= 2 ? bestCrosses(plants) : [];
    const colorGene = (g) => [...g].map((c) => `<span class="gene g-${c === '?' ? 'q' : c}">${c}</span>`).join('');
    body = `<div class="grid2">
      <div class="card corner">
        <h2 class="h2">${t('genesInput')}</h2>
        <textarea class="input" rows="7" style="width: 100%" data-bind="genes" data-action="rerender-later" placeholder="GGYYHW&#10;YGGXHY&#10;GYGYHH"></textarea>
        <p class="dim">${t('genesHint')}</p>
        <div class="genes-list">${plants.map((g, i) => `<div><span class="muted">#${i + 1}</span> ${colorGene(g)}</div>`).join('')}</div>
        <button class="btn small" data-action="genes-calc">${t('calc')}</button>
      </div>
      <div class="card">
        <h2 class="h2">${t('genesBest')}</h2>
        ${best.length ? best.map((b) => `<div class="cross"><div class="row">${colorGene(b.result)}</div><div class="muted">${t('genesHow', { target: b.target + 1, n: b.neighbors.map((i) => '#' + (i + 1)).join(', ') })}</div></div>`).join('') : `<p class="muted">${t('genesNeed')}</p>`}
        <p class="dim">${t('genesNote')}</p>
      </div>
    </div>`;
  }
  return `<div class="row" style="margin-bottom: 16px">${tabs}</div>${body}`;
}

// ---------- журнал ----------
function eventsList(events) {
  if (!events.length) return `<p class="muted">${t('noEvents')}</p>`;
  const cls = { join: 'on-c', leave: 'off-c', move: 'amber-c', me: 'on-c', add: 'muted', rename: 'amber-c' };
  const tag = { join: 'JOIN', leave: 'LEAVE', move: 'MOVE', me: 'ME', add: 'ADD', rename: 'NICK' };
  return `<div class="log">${events.map((e) => `<div><time>${esc(clock(e.at))}</time><b class="${cls[e.type] || ''}" style="width: 52px">${tag[e.type] || 'INFO'}</b><span>${esc(e.text)}</span></div>`).join('')}</div>`;
}

function logView() {
  return `<div class="card"><div class="row" style="margin-bottom: 12px"><h2 class="h2" style="margin: 0; flex: 1">${t('log')}</h2><button class="btn small" data-action="clear-log">${t('clear')}</button></div>${eventsList(S.events)}</div>`;
}

// ---------- налаштування ----------
function settingsView() {
  const s = S.settings;
  const f = (key, label, ph, hint) => `<label class="field">${label}<input class="input" data-bind="set_${key}" placeholder="${esc(ph)}">${hint ? `<span class="dim">${hint}</span>` : ''}</label>`;
  const updStatus = { idle: t('upd_idle'), dev: t('upd_dev'), checking: t('upd_checking'), latest: t('upd_latest'), downloading: t('upd_downloading', { p: S.update.percent }), ready: t('upd_ready', { v: esc(S.update.version) }), error: t('upd_error') }[S.update.status] || '';
  return `<div class="grid2">
    <div class="card corner" style="display: flex; flex-direction: column; gap: 14px">
      <h2 class="h2">${t('keysTitle')}</h2>
      <label class="field">${t('language')}${langSelect()}</label>
      ${f('steamApiKey', t('keySteamLabel'), s.steamApiKey || t('notSet'), t('keySteamHint'))}
      ${f('bmToken', t('keyBmLabel'), s.bmToken || t('notSet'), t('keyBmHint'))}
      ${f('telegramToken', t('keyTgLabel'), s.telegramToken || t('notSet'), t('keyTgHint'))}
      ${f('telegramChatId', 'Telegram chat id', s.telegramChatId || t('notSet'), t('chatIdHint'))}
      <label class="field">${t('pollLabel')}<input class="input" type="number" min="30" max="600" data-bind="set_pollSeconds" placeholder="${esc(s.pollSeconds)}"></label>
      <label class="row"><input type="checkbox" data-bind="set_notifyDesktop" ${s.notifyDesktop ? 'checked' : ''}> ${t('notifyWin')}</label>
      <div class="row">
        <button class="btn primary" data-action="save-settings">${t('save')}</button>
        <button class="btn" data-action="test-telegram">${t('testTg')}</button>
      </div>
    </div>
    <div style="display: flex; flex-direction: column; gap: 20px">
      <div class="card">
        <h2 class="h2">${t('updates')}</h2>
        <p>${t('version')} ${esc(S.version)} · ${updStatus}</p>
        <div class="row">
          <button class="btn" data-action="check-update">${t('check')}</button>
          ${S.update.status === 'ready' ? `<button class="btn primary" data-action="install-update">${t('install')}</button>` : ''}
        </div>
      </div>
      <div class="card">
        <h2 class="h2">${t('account')}</h2>
        <p>${esc(S.account.name)} · ${esc(S.account.steamId)}</p>
        <button class="btn danger" data-action="logout">${t('logout')}</button>
      </div>
      <div class="card">
        <h2 class="h2">${t('fairPlay')}</h2>
        <p class="muted">${t('fairPlayText')}</p>
      </div>
    </div>
  </div>`;
}

// ---------- рендер ----------
function render() {
  if (!S) return;
  document.documentElement.lang = lang();
  const app = $('#app');
  const focused = document.activeElement?.dataset?.bind;
  const caret = focused ? document.activeElement.selectionStart : null;

  if (!S.account) {
    app.innerHTML = loginView();
    $('#mapHost').hidden = true;
    return;
  }
  const views = { profile: profileView, map: mapView, tracker: trackerView, tools: toolsView, log: logView, settings: settingsView };
  app.innerHTML = `${headerView()}<main id="content"><div class="view ${ui.animate ? 'enter' : ''}">${views[ui.tab]()}</div></main>`;
  ui.animate = false;
  ui.animDetail = false;

  // відновлюємо введений текст і фокус
  app.querySelectorAll('[data-bind]').forEach((el) => {
    const k = el.dataset.bind;
    if (el.type === 'checkbox') { if (k in ui.form) el.checked = !!ui.form[k]; } else if (k in ui.form) el.value = ui.form[k];
    if (k === focused) { el.focus(); try { el.setSelectionRange(caret, caret); } catch { /* number/select */ } }
  });
  updateMap();
}

function switchTab(id) {
  if (ui.tab === id) return;
  ui.tab = id;
  ui.animate = true;
  ui.bmEdit = false;
  ui.renameGroup = false;
  render();
}

// Вбудована карта живе окремо від перерисовки, щоб не перезавантажуватись.
function updateMap() {
  const host = $('#mapHost');
  const url = S.me?.server?.mapUrl;
  const anchor = $('#mapAnchor');
  if (ui.tab !== 'map' || !url || !anchor) { host.hidden = true; host.classList.remove('show'); return; }
  host.style.top = `${anchor.getBoundingClientRect().top}px`;
  host.hidden = false;
  requestAnimationFrame(() => host.classList.add('show'));
  let wv = host.querySelector('webview');
  if (!wv) { wv = document.createElement('webview'); host.appendChild(wv); }
  if (wv.getAttribute('src') !== url) wv.setAttribute('src', url);
}
window.addEventListener('resize', () => S && updateMap());

// ---------- події ----------
document.addEventListener('input', (e) => {
  const k = e.target.dataset?.bind;
  if (!k) return;
  ui.form[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  if (e.target.dataset.action === 'rerender') render();
});

document.addEventListener('change', async (e) => {
  const el = e.target;
  const k = el.dataset?.bind;
  if (k) ui.form[k] = el.type === 'checkbox' ? el.checked : el.value;
  const a = el.dataset.action;
  if (a === 'move') await act(api.movePlayer(el.dataset.id, el.value));
  if (a === 'group-notify') await act(api.updateGroup(ui.group, { notify: el.checked }));
  if (a === 'lang') { await act(api.saveSettings({ language: el.value })); }
  if (a === 'rerender' || a === 'rerender-later') render();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && ui.player) { ui.player = null; render(); return; }
  if (e.key !== 'Enter' || e.target.tagName === 'TEXTAREA') return;
  const k = e.target.dataset?.bind;
  const map = { addPlayer: 'add-player', newGroup: 'create-group', manualServer: 'set-server', myBm: 'set-my-bm', bmLink: 'bm-save', groupRename: 'rename-group-save' };
  const btn = map[k] && document.querySelector(`[data-action="${map[k]}"]`);
  if (btn) btn.click();
});

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'SELECT' || el.type === 'checkbox' || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type !== 'button')) return;
  const a = el.dataset.action;
  const id = el.dataset.id;
  if (el.tagName === 'A') e.preventDefault();

  switch (a) {
    case 'login': await act(api.login(), t('welcome')); break;
    case 'logout': await act(api.logout()); ui.tab = 'profile'; break;
    case 'tab': switchTab(id); break;
    case 'open': api.openExternal(el.dataset.url); break;
    case 'copy': await api.copy(el.dataset.text); toast(t('copied', { x: el.dataset.text })); break;
    case 'group': ui.group = id; ui.renameGroup = false; ui.groupNotes = false; ui.animate = true; render(); break;
    case 'group-color': ui.newGroupColor = el.dataset.color; render(); break;
    case 'create-group': {
      const r = await act(api.createGroup(ui.form.newGroup, ui.newGroupColor), t('groupCreated'));
      if (r.ok) { ui.form.newGroup = ''; ui.group = r.result.id; render(); }
      break;
    }
    case 'rename-group': ui.renameGroup = true; ui.form.groupRename = S.groups.find((g) => g.id === ui.group)?.name || ''; render(); break;
    case 'rename-group-save': {
      const r = await act(api.updateGroup(ui.group, { name: ui.form.groupRename || '' }));
      if (r.ok) { ui.renameGroup = false; render(); }
      break;
    }
    case 'group-notes':
      ui.groupNotes = !ui.groupNotes;
      ui.form.groupNotesText = S.groups.find((g) => g.id === ui.group)?.notes || '';
      render();
      break;
    case 'group-notes-save': await act(api.updateGroup(ui.group, { notes: ui.form.groupNotesText || '' }), t('saved')); break;
    case 'delete-group': {
      if (el.dataset.confirm !== '1') { el.dataset.confirm = '1'; el.textContent = t('sureDelete'); return; }
      await act(api.deleteGroup(ui.group), t('groupDeleted'));
      ui.group = 'all';
      render();
      break;
    }
    case 'add-player': {
      const groupId = ['all', 'none'].includes(ui.group) ? null : ui.group;
      const r = await act(api.addPlayer(ui.form.addPlayer, groupId), t('playerAdded'));
      if (r.ok) { ui.form.addPlayer = ''; render(); }
      break;
    }
    case 'player': {
      ui.player = ui.player === id ? null : id;
      ui.animDetail = true;
      ui.bmEdit = false;
      ui.form.playerNotes = S.players.find((p) => p.id === id)?.notes || '';
      render();
      break;
    }
    case 'close-player': ui.player = null; render(); break;
    case 'player-notes-save': await act(api.updatePlayer(id, { notes: ui.form.playerNotes || '' }), t('saved')); break;
    case 'remove': {
      if (el.dataset.confirm !== '1') { el.dataset.confirm = '1'; el.textContent = t('sureDelete'); return; }
      await act(api.removePlayer(id));
      ui.player = null;
      render();
      break;
    }
    case 'bm-edit': ui.bmEdit = !ui.bmEdit; ui.form.bmLink = ''; render(); break;
    case 'bm-save': {
      const r = await act(api.setPlayerBm(id, ui.form.bmLink), t('bmLinked'));
      if (r.ok) { ui.bmEdit = false; render(); }
      break;
    }
    case 'refresh': await act(api.refresh(), t('statusesUpdated')); break;
    case 'set-server': await act(api.setServerManual(ui.form.manualServer), t('serverSet')); break;
    case 'set-my-bm': await act(api.setMyBm(ui.form.myBm), t('bmLinked')); break;
    case 'refresh-server': await act(api.refreshServer(), t('serverUpdated')); break;
    case 'clear-log': await act(api.clearEvents()); break;
    case 'tool': ui.tool = id; ui.animate = true; render(); break;
    case 'genes-calc': render(); break;
    case 'save-settings': {
      const patch = {};
      for (const k of ['steamApiKey', 'bmToken', 'telegramToken', 'telegramChatId', 'pollSeconds', 'notifyDesktop']) {
        if (`set_${k}` in ui.form) patch[k] = ui.form[`set_${k}`];
      }
      const r = await act(api.saveSettings(patch), t('settingsSaved'));
      if (r.ok) { for (const k of Object.keys(ui.form)) if (k.startsWith('set_')) delete ui.form[k]; render(); }
      break;
    }
    case 'test-telegram': await act(api.testTelegram(), t('tgSent')); break;
    case 'check-update': await api.checkUpdate(); toast(t('checkingUpd')); break;
    case 'install-update': api.installUpdate(); break;
    default: break;
  }
});

// Оновлюємо таймери сесій раз на хвилину
setInterval(() => { if (S?.account && !document.activeElement?.dataset?.bind) render(); }, 60000);

(async () => {
  S = await api.getState();
  api.onState((s) => { S = s; render(); });
  render();
})();
