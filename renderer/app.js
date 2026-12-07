// Lookout — інтерфейс (стиль «тактичний радар»).
const api = window.lookout;
let S = null;
const ui = {
  tab: 'profile',
  group: 'all',
  busy: false,
  newGroupColor: '#9be36f',
  bmEdit: null,
  renameGroup: false,
  form: {},
};
const COLORS = ['#9be36f', '#5ad6c8', '#f0b429', '#ff6b5a', '#b48cff'];
const TABS = [['profile', 'ПРОФІЛЬ'], ['map', 'КАРТА'], ['tracker', 'ТРЕКЕР'], ['log', 'ЖУРНАЛ'], ['settings', 'НАЛАШТУВАННЯ']];

const $ = (sel) => document.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeImg = (url) => (/^https:\/\//.test(url || '') ? esc(url) : 'logo.png');

function dur(ms) {
  if (!ms || ms < 0) return '—';
  const m = Math.floor(ms / 60000);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (d) return `${d} д ${h % 24} год`;
  if (h) return `${h} год ${m % 60} хв`;
  return `${m} хв`;
}
const ago = (ts) => (ts ? `${dur(Date.now() - ts)} тому` : '—');
const clock = (ts) => new Date(ts).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

let toastTimer = null;
function toast(text, err = false) {
  const t = $('#toast');
  t.textContent = text;
  t.className = err ? 'err' : '';
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 4000);
}

async function act(promise, okMsg) {
  ui.busy = true;
  render();
  const r = await promise;
  ui.busy = false;
  if (!r || !r.ok) toast(r?.error || 'Помилка', true);
  else if (okMsg) toast(okMsg);
  render();
  return r;
}

// ---------- екрани ----------
function loginView() {
  return `
  <div class="login"><div class="login-card">
    <img class="logo" src="logo.png" alt="">
    <h1>[ LOOKOUT ]</h1>
    <p>Профіль, твій сервер і його карта, трекер гравців і сповіщення — в одному вікні.</p>
    <button class="steam-btn" data-action="login" ${ui.busy ? 'disabled' : ''}>${ui.busy ? 'ЧЕКАЮ ВХОДУ В БРАУЗЕРІ…' : 'УВІЙТИ ЧЕРЕЗ STEAM'}</button>
    <p class="dim">${ui.busy ? 'Увійди в Steam у браузері, що відкрився, і натисни «Sign In». Потім повернись сюди.' : 'Відкриється офіційна сторінка Steam у твоєму браузері. Lookout не бачить твій пароль і не чіпає гру та її файли.'}</p>
    ${ui.busy ? '<button class="btn small" data-action="login">ВІДКРИТИ БРАУЗЕР ЩЕ РАЗ</button>' : ''}
  </div></div>`;
}

function headerView() {
  const srv = S.me?.server;
  const online = S.players.filter((p) => p.status?.online).length;
  return `
  <header class="top">
    <div class="brand"><img src="logo.png" alt="">[ LOOKOUT ]</div>
    <nav class="tabs">${TABS.map(([id, label]) => `<button class="${ui.tab === id ? 'on' : ''}" data-action="tab" data-id="${id}">${label}</button>`).join('')}</nav>
    <div class="spacer"></div>
    <span class="stat srv" title="${esc(srv?.name || '')}">SRV <b>${esc(srv ? srv.name : '—')}</b></span>
    ${srv ? `<span class="stat">POP <b>${esc(srv.players ?? '?')}/${esc(srv.maxPlayers ?? '?')}</b></span>` : ''}
    <span class="stat">ЦІЛІ <b>${online}/${S.players.length}</b></span>
    <span class="stat ${S.tracker.lastError ? 'red-c' : 'on-c'}" title="${esc(S.tracker.lastError)}">${S.tracker.lastError ? '■ ПОМИЛКА' : '■ LINK OK'}</span>
    <span class="me-chip"><img src="${safeImg(S.account.avatar)}" alt=""><span>${esc(S.account.name)}</span></span>
  </header>
  ${updateBar()}`;
}

function updateBar() {
  const u = S.update;
  if (u.status === 'ready') return `<div class="updatebar"><b class="on-c">Оновлення v${esc(u.version)} готове.</b><button class="btn primary small" data-action="install-update">ПЕРЕЗАПУСТИТИ Й ОНОВИТИ</button></div>`;
  if (u.status === 'downloading') return `<div class="updatebar"><span class="muted">Завантажую оновлення v${esc(u.version)} — ${u.percent}%</span></div>`;
  return '';
}

function setupHints() {
  const items = [];
  if (!S.hasKeys.steam) items.push(['Steam API ключ', 'точніший статус гравців і швидші оновлення', 'https://steamcommunity.com/dev/apikey']);
    if (!S.hasKeys.telegram) items.push(['Telegram-бот', 'сповіщення на телефон тобі й друзям', 'https://t.me/BotFather']);
  if (!items.length) return '';
  return `<div class="card alert" style="margin-bottom: 20px">
    <h2 class="h2 amber-c">// НАЛАШТУЙ ДЛЯ ПОВНОЇ РОБОТИ</h2>
    ${items.map(([t, why, url]) => `<div class="row" style="margin-bottom: 6px"><b>${t}</b><span class="muted">— ${why}</span><span class="spacer" style="flex:1"></span><button class="btn small" data-action="open" data-url="${url}">ОТРИМАТИ</button></div>`).join('')}
    <button class="btn small" data-action="tab" data-id="settings" style="margin-top: 8px">ДО НАЛАШТУВАНЬ →</button>
  </div>`;
}

function serverCard(srv) {
  if (!srv) {
    return `<div class="card corner">
      <h2 class="h2">// ТВІЙ СЕРВЕР</h2>
      <p>Сервер не визначено. Зайди на будь-який сервер Rust — Lookout побачить його сам протягом хвилини.</p>
      ${S.me && S.me.isPublic === false ? '<p class="amber-c">Твій профіль Steam приватний — сервер не видно. Відкрий «Деталі гри» в налаштуваннях приватності Steam або вкажи сервер вручну.</p>' : ''}
      <label class="field" style="margin-top: 12px">Або встав посилання на сервер з BattleMetrics
        <div class="row"><input class="input" style="flex:1" data-bind="manualServer" placeholder="https://www.battlemetrics.com/servers/rust/…"><button class="btn" data-action="set-server">ОК</button></div>
      </label>
    </div>`;
  }
  return `<div class="card corner">
    <h2 class="h2">// ТВІЙ СЕРВЕР ${S.me?.inRust ? '<span class="badge on-c">ГРАЄШ ЗАРАЗ</span>' : ''}</h2>
    <div class="big-name" style="margin-bottom: 14px">${esc(srv.name)}</div>
    <div class="kv">
      <span>Онлайн</span><span>${esc(srv.players ?? '?')}/${esc(srv.maxPlayers ?? '?')}</span>
      <span>Карта</span><span>${esc(srv.map || '—')}</span>
      <span>Розмір / сид</span><span>${esc(srv.size || '—')} / ${esc(srv.seed || '—')}</span>
      <span>Останній вайп</span><span>${srv.lastWipe ? esc(clock(Date.parse(srv.lastWipe))) : '—'}</span>
      <span>Адреса</span><span>${esc(srv.ip)}:${esc(srv.port ?? '')}</span>
      ${S.me?.lastPlayedAt ? `<span>Грав тут</span><span>${ago(S.me.lastPlayedAt)}</span>` : ''}
    </div>
    <div class="row" style="margin-top: 16px; flex-wrap: wrap">
      ${srv.mapUrl ? '<button class="btn primary" data-action="tab" data-id="map">ВІДКРИТИ КАРТУ</button>' : ''}
      ${srv.connect ? `<button class="btn" data-action="copy" data-text="${esc(srv.connect)}">КОПІЮВАТИ CONNECT</button>` : ''}
      <button class="btn" data-action="open" data-url="${esc(srv.bmUrl)}">BATTLEMETRICS</button>
      <button class="btn" data-action="refresh-server">ОНОВИТИ</button>
    </div>
  </div>`;
}

function profileView() {
  const a = S.account;
  const me = S.me || {};
  const status = me.inRust ? '<span class="badge on-c">У RUST</span>' : me.online ? '<span class="badge amber-c">ОНЛАЙН У STEAM</span>' : '<span class="badge off-c">ОФЛАЙН</span>';
  const online = S.players.filter((p) => p.status?.online).length;
  return `
  ${setupHints()}
  <div class="grid2">
    <div class="card corner">
      <h2 class="h2">// ПРОФІЛЬ</h2>
      <div class="row" style="gap: 16px; align-items: flex-start">
        <img src="${safeImg(a.avatar)}" alt="" style="width: 96px; height: 96px; border: 1px solid var(--line2)">
        <div style="display: flex; flex-direction: column; gap: 8px">
          <div class="big-name">${esc(a.name)}</div>
          <div>${status}</div>
          <div class="muted">SteamID: ${esc(a.steamId)}</div>
          <div class="muted">BattleMetrics: ${a.bmId ? `<a href="#" data-action="open" data-url="https://www.battlemetrics.com/players/${esc(a.bmId)}">${esc(a.bmId)}</a>` : 'не прив’язано'}</div>
        </div>
      </div>
      ${!a.bmId ? `<label class="field" style="margin-top: 14px">Прив’язати свій профіль BattleMetrics (необов’язково)
        <div class="row"><input class="input" style="flex:1" data-bind="myBm" placeholder="https://www.battlemetrics.com/players/…"><button class="btn" data-action="set-my-bm">ОК</button></div></label>` : ''}
      <div class="row" style="margin-top: 18px; gap: 24px">
        <span class="stat">ГРУП <b>${S.groups.length}</b></span>
        <span class="stat">ГРАВЦІВ <b>${S.players.length}</b></span>
        <span class="stat">ЗАРАЗ У ГРІ <b class="on-c">${online}</b></span>
      </div>
    </div>
    ${serverCard(me.server)}
  </div>
  <div class="card" style="margin-top: 20px">
    <h2 class="h2">// ОСТАННІ ПОДІЇ</h2>
    ${eventsList(S.events.slice(0, 8))}
  </div>`;
}

function mapView() {
  const srv = S.me?.server;
  if (!srv) return `<div class="card corner"><p>Карта з’явиться, щойно Lookout визначить твій сервер. Зайди в Rust або вкажи сервер вручну у вкладці «Профіль».</p></div>`;
  return `
  <div class="mapbar">
    <b>${esc(srv.name)}</b>
    <span class="stat">РОЗМІР <b>${esc(srv.size || '—')}</b></span>
    <span class="stat">СИД <b>${esc(srv.seed || '—')}</b></span>
    <span class="spacer" style="flex:1"></span>
    ${srv.mapUrl ? `<button class="btn small" data-action="open" data-url="${esc(srv.mapUrl)}">ВІДКРИТИ В БРАУЗЕРІ</button>` : ''}
    ${srv.connect ? `<button class="btn small" data-action="copy" data-text="${esc(srv.connect)}">КОПІЮВАТИ CONNECT</button>` : ''}
  </div>
  <div id="mapAnchor"></div>
  ${srv.mapUrl ? '' : '<div class="card"><p>Сервер не повідомляє сид і розмір карти (можливо, кастомна карта). Відкрий його сторінку на BattleMetrics, щоб подивитись карту.</p></div>'}`;
}

function groupName(id) {
  return S.groups.find((g) => g.id === id)?.name || 'Без групи';
}

function trackerView() {
  const sel = ui.group;
  const list = S.players.filter((p) => sel === 'all' || (sel === 'none' ? !p.groupId : p.groupId === sel));
  list.sort((a, b) => (b.status?.online ? 1 : 0) - (a.status?.online ? 1 : 0) || String(a.name).localeCompare(String(b.name)));
  const g = S.groups.find((x) => x.id === sel);
  const count = (fn) => { const ps = S.players.filter(fn); return `${ps.filter((p) => p.status?.online).length}/${ps.length}`; };

  const groupsHtml = `
    <button class="group-btn ${sel === 'all' ? 'on' : ''}" data-action="group" data-id="all"><span class="dot" style="background: var(--text)"></span>Усі гравці<span class="cnt">${count(() => true)}</span></button>
    ${S.groups.map((x) => `<button class="group-btn ${sel === x.id ? 'on' : ''}" data-action="group" data-id="${esc(x.id)}"><span class="dot" style="background: ${esc(x.color)}"></span>${esc(x.name)}<span class="cnt">${count((p) => p.groupId === x.id)}</span></button>`).join('')}
    <button class="group-btn ${sel === 'none' ? 'on' : ''}" data-action="group" data-id="none"><span class="dot" style="background: var(--dim)"></span>Без групи<span class="cnt">${count((p) => !p.groupId)}</span></button>
    <div class="card" style="margin-top: 12px; padding: 14px">
      <h2 class="h2">+ НОВА ГРУПА</h2>
      <input class="input" style="width: 100%" data-bind="newGroup" placeholder="Назва, напр. «Сусіди з півночі»" maxlength="40">
      <div class="row" style="margin-top: 10px; justify-content: space-between">
        <div class="colors">${COLORS.map((c) => `<button aria-label="Колір ${c}" class="${ui.newGroupColor === c ? 'on' : ''}" style="background: ${c}" data-action="group-color" data-color="${c}"></button>`).join('')}</div>
        <button class="btn small primary" data-action="create-group">СТВОРИТИ</button>
      </div>
    </div>`;

  const head = g ? `
    <div class="row" style="margin-bottom: 14px; flex-wrap: wrap">
      ${ui.renameGroup
        ? `<input class="input" data-bind="groupRename" maxlength="40"><button class="btn small primary" data-action="rename-group-save">ЗБЕРЕГТИ</button>`
        : `<span class="big-name" style="color: ${esc(g.color)}">${esc(g.name)}</span><button class="btn small" data-action="rename-group">ПЕРЕЙМЕНУВАТИ</button>`}
      <label class="row muted"><input type="checkbox" data-action="group-notify" ${g.notify !== false ? 'checked' : ''}> сповіщати</label>
      <span style="flex:1"></span>
      <button class="btn small danger" data-action="delete-group">ВИДАЛИТИ ГРУПУ</button>
    </div>` : `<div class="big-name" style="margin-bottom: 14px">${sel === 'none' ? 'Без групи' : 'Усі гравці'}</div>`;

  const groupOptions = (p) => `<select class="input" data-action="move" data-id="${esc(p.id)}"><option value="">Без групи</option>${S.groups.map((x) => `<option value="${esc(x.id)}" ${p.groupId === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`;

  const rows = list.map((p) => {
    const st = p.status || {};
    const where = st.online ? esc(st.server?.name || 'сервер невідомий') : (st.lastSeen ? `був ${ago(st.lastSeen)}${st.lastServer ? ` · ${esc(st.lastServer.name)}` : ''}` : 'ще не перевірено');
    const badge = st.online ? '<span class="badge on-c">ONLINE</span>' : '<span class="badge off-c">OFF</span>';
    const warn = st.isPublic === false && !p.bmId ? ' <span class="amber-c" title="Приватний профіль Steam: прив’яжи BattleMetrics для точного статусу">⚠</span>' : '';
    return `<tr class="${st.online ? '' : 'off'}">
      <td><div class="name"><img class="av" src="${safeImg(p.avatar)}" alt="">${esc(p.name || p.steamId || p.bmId)}${warn}</div></td>
      <td>${badge}</td>
      <td style="white-space: normal">${where}</td>
      <td>${st.online ? dur(Date.now() - st.since) : '—'}</td>
      <td>${groupOptions(p)}</td>
      <td style="white-space: nowrap">
        ${p.steamId ? `<button class="btn small" data-action="open" data-url="https://steamcommunity.com/profiles/${esc(p.steamId)}">STEAM</button>` : ''}
        ${p.bmId ? `<button class="btn small" data-action="open" data-url="https://www.battlemetrics.com/players/${esc(p.bmId)}">BM</button>` : `<button class="btn small" data-action="bm-edit" data-id="${esc(p.id)}">+BM</button>`}
        <button class="btn small danger" data-action="remove" data-id="${esc(p.id)}" aria-label="Видалити">✕</button>
      </td>
    </tr>
    ${ui.bmEdit === p.id ? `<tr><td colspan="6"><div class="row"><input class="input" style="flex:1" data-bind="bmLink" placeholder="Посилання на гравця BattleMetrics"><button class="btn small primary" data-action="bm-save" data-id="${esc(p.id)}">ПРИВ’ЯЗАТИ</button></div></td></tr>` : ''}`;
  }).join('');

  return `<div class="tracker">
    <div class="groups">${groupsHtml}</div>
    <div class="card" style="min-width: 0">
      ${head}
      <div class="row" style="margin-bottom: 16px">
        <input class="input" style="flex:1" data-bind="addPlayer" placeholder="SteamID64, посилання на профіль Steam або BattleMetrics">
        <button class="btn primary" data-action="add-player" ${ui.busy ? 'disabled' : ''}>ДОДАТИ${g ? ' В ГРУПУ' : ''}</button>
        <button class="btn" data-action="refresh" title="Оновити статуси">⟳</button>
      </div>
      ${list.length ? `<table class="ptable"><thead><tr><th>ГРАВЕЦЬ</th><th>СТАТУС</th><th>ДЕ</th><th>СЕСІЯ</th><th>ГРУПА</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
        : '<p class="muted">Тут поки порожньо. Встав SteamID64 або посилання на профіль і натисни «Додати».</p>'}
    </div>
  </div>`;
}

function eventsList(events) {
  if (!events.length) return '<p class="muted">Подій поки немає.</p>';
  const cls = { join: 'on-c', leave: 'off-c', move: 'amber-c', me: 'on-c', add: 'muted' };
  const tag = { join: 'JOIN', leave: 'LEAVE', move: 'MOVE', me: 'ME', add: 'ADD' };
  return `<div class="log">${events.map((e) => `<div><time>${esc(clock(e.at))}</time><b class="${cls[e.type] || ''}" style="width: 52px">${tag[e.type] || 'INFO'}</b><span>${esc(e.text)}</span></div>`).join('')}</div>`;
}

function logView() {
  return `<div class="card"><div class="row" style="margin-bottom: 12px"><h2 class="h2" style="margin: 0; flex: 1">// ЖУРНАЛ</h2><button class="btn small" data-action="clear-log">ОЧИСТИТИ</button></div>${eventsList(S.events)}</div>`;
}

function settingsView() {
  const s = S.settings;
  const f = (key, label, ph, hint) => `<label class="field">${label}<input class="input" data-bind="set_${key}" placeholder="${esc(ph)}" value="">${hint ? `<span class="dim">${hint}</span>` : ''}</label>`;
  return `<div class="grid2">
    <div class="card corner" style="display: flex; flex-direction: column; gap: 14px">
      <h2 class="h2">// КЛЮЧІ ТА СПОВІЩЕННЯ</h2>
      ${f('steamApiKey', 'Steam Web API ключ', s.steamApiKey || 'не задано', 'Безкоштовно: steamcommunity.com/dev/apikey (домен можна вказати будь-який, напр. localhost)')}
      ${f('bmToken', 'Токен BattleMetrics', s.bmToken || 'не задано', 'Необов’язково, лише з платною підпискою BattleMetrics. Без нього все працює, гравців з приватним профілем прив’язуй кнопкою +BM')}
      ${f('telegramToken', 'Токен Telegram-бота', s.telegramToken || 'не задано', 'Створи бота в @BotFather')}
      ${f('telegramChatId', 'Telegram chat id', s.telegramChatId || 'не задано', 'Твій id або id групи з друзями')}
      <label class="field">Оновлювати статуси кожні (секунд)
        <input class="input" type="number" min="30" max="600" data-bind="set_pollSeconds" placeholder="${esc(s.pollSeconds)}"></label>
      <label class="row"><input type="checkbox" data-bind="set_notifyDesktop" ${s.notifyDesktop ? 'checked' : ''}> Сповіщення Windows</label>
      <div class="row">
        <button class="btn primary" data-action="save-settings">ЗБЕРЕГТИ</button>
        <button class="btn" data-action="test-telegram">ТЕСТ TELEGRAM</button>
      </div>
    </div>
    <div style="display: flex; flex-direction: column; gap: 20px">
      <div class="card">
        <h2 class="h2">// ОНОВЛЕННЯ</h2>
        <p>Версія ${esc(S.version)} · ${{ idle: 'очікування', dev: 'режим розробки', checking: 'перевіряю…', latest: 'актуальна версія', downloading: `завантажую ${S.update.percent}%`, ready: `готово v${esc(S.update.version)}`, error: 'помилка перевірки' }[S.update.status] || ''}</p>
        <div class="row">
          <button class="btn" data-action="check-update">ПЕРЕВІРИТИ</button>
          ${S.update.status === 'ready' ? '<button class="btn primary" data-action="install-update">ВСТАНОВИТИ</button>' : ''}
        </div>
      </div>
      <div class="card">
        <h2 class="h2">// АКАУНТ</h2>
        <p>${esc(S.account.name)} · ${esc(S.account.steamId)}</p>
        <button class="btn danger" data-action="logout">ВИЙТИ</button>
      </div>
      <div class="card">
        <h2 class="h2">// ЧЕСНА ГРА</h2>
        <p class="muted">Lookout не читає файли й пам’ять Rust і нічого не вбудовує в гру. Дані беруться лише зі Steam і BattleMetrics.</p>
      </div>
    </div>
  </div>`;
}

// ---------- рендер ----------
function render() {
  if (!S) return;
  const app = $('#app');
  const focused = document.activeElement?.dataset?.bind;
  const caret = focused ? document.activeElement.selectionStart : null;

  if (!S.account) {
    app.innerHTML = loginView();
    $('#mapHost').hidden = true;
    return;
  }
  const views = { profile: profileView, map: mapView, tracker: trackerView, log: logView, settings: settingsView };
  app.innerHTML = `${headerView()}<main id="content">${views[ui.tab]()}</main>`;

  // відновлюємо введений текст і фокус
  app.querySelectorAll('[data-bind]').forEach((el) => {
    const k = el.dataset.bind;
    if (el.type === 'checkbox') { if (k in ui.form) el.checked = !!ui.form[k]; } else if (k in ui.form) el.value = ui.form[k];
    if (k === focused) { el.focus(); try { el.setSelectionRange(caret, caret); } catch { /* number */ } }
  });
  updateMap();
}

// Вбудована карта живе окремо від перерисовки, щоб не перезавантажуватись.
function updateMap() {
  const host = $('#mapHost');
  const url = S.me?.server?.mapUrl;
  const anchor = $('#mapAnchor');
  if (ui.tab !== 'map' || !url || !anchor) { host.hidden = true; return; }
  host.style.top = `${anchor.getBoundingClientRect().top}px`;
  host.hidden = false;
  let wv = host.querySelector('webview');
  if (!wv) { wv = document.createElement('webview'); host.appendChild(wv); }
  if (wv.getAttribute('src') !== url) wv.setAttribute('src', url);
}
window.addEventListener('resize', () => S && updateMap());

// ---------- події ----------
document.addEventListener('input', (e) => {
  const k = e.target.dataset?.bind;
  if (k) ui.form[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset.action === 'move') await act(api.movePlayer(t.dataset.id, t.value));
  if (t.dataset.action === 'group-notify') await act(api.updateGroup(ui.group, { notify: t.checked }));
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const k = e.target.dataset?.bind;
  const map = { addPlayer: 'add-player', newGroup: 'create-group', manualServer: 'set-server', myBm: 'set-my-bm', bmLink: 'bm-save', groupRename: 'rename-group-save' };
  const btn = map[k] && document.querySelector(`[data-action="${map[k]}"]`);
  if (btn) btn.click();
});

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'SELECT' || el.type === 'checkbox') return;
  const a = el.dataset.action;
  const id = el.dataset.id;
  if (el.tagName === 'A') e.preventDefault();

  switch (a) {
    case 'login': await act(api.login(), 'Вітаю в Lookout!'); break;
    case 'logout': await act(api.logout()); ui.tab = 'profile'; break;
    case 'tab': ui.tab = id; ui.bmEdit = null; ui.renameGroup = false; render(); break;
    case 'open': api.openExternal(el.dataset.url); break;
    case 'copy': await api.copy(el.dataset.text); toast('Скопійовано — встав у консоль F1'); break;
    case 'group': ui.group = id; ui.renameGroup = false; render(); break;
    case 'group-color': ui.newGroupColor = el.dataset.color; render(); break;
    case 'create-group': {
      const r = await act(api.createGroup(ui.form.newGroup, ui.newGroupColor), 'Групу створено');
      if (r.ok) { ui.form.newGroup = ''; ui.group = r.result.id; render(); }
      break;
    }
    case 'rename-group': ui.renameGroup = true; ui.form.groupRename = S.groups.find((g) => g.id === ui.group)?.name || ''; render(); break;
    case 'rename-group-save': {
      const r = await act(api.updateGroup(ui.group, { name: ui.form.groupRename || '' }));
      if (r.ok) { ui.renameGroup = false; render(); }
      break;
    }
    case 'delete-group': {
      if (el.dataset.confirm !== '1') { el.dataset.confirm = '1'; el.textContent = 'ТОЧНО ВИДАЛИТИ?'; return; }
      await act(api.deleteGroup(ui.group), 'Групу видалено, гравці залишились');
      ui.group = 'all';
      render();
      break;
    }
    case 'add-player': {
      const groupId = ['all', 'none'].includes(ui.group) ? null : ui.group;
      const r = await act(api.addPlayer(ui.form.addPlayer, groupId), 'Гравця додано, перевіряю статус…');
      if (r.ok) { ui.form.addPlayer = ''; render(); }
      break;
    }
    case 'remove': await act(api.removePlayer(id)); break;
    case 'bm-edit': ui.bmEdit = ui.bmEdit === id ? null : id; ui.form.bmLink = ''; render(); break;
    case 'bm-save': {
      const r = await act(api.setPlayerBm(id, ui.form.bmLink), 'BattleMetrics прив’язано');
      if (r.ok) { ui.bmEdit = null; render(); }
      break;
    }
    case 'refresh': await act(api.refresh(), 'Статуси оновлено'); break;
    case 'set-server': await act(api.setServerManual(ui.form.manualServer), 'Сервер вибрано'); break;
    case 'set-my-bm': await act(api.setMyBm(ui.form.myBm), 'Профіль BattleMetrics прив’язано'); break;
    case 'refresh-server': await act(api.refreshServer(), 'Дані сервера оновлено'); break;
    case 'clear-log': await act(api.clearEvents()); break;
    case 'save-settings': {
      const patch = {};
      for (const k of ['steamApiKey', 'bmToken', 'telegramToken', 'telegramChatId', 'pollSeconds', 'notifyDesktop']) {
        if (`set_${k}` in ui.form) patch[k] = ui.form[`set_${k}`];
      }
      const r = await act(api.saveSettings(patch), 'Налаштування збережено');
      if (r.ok) { for (const k of Object.keys(ui.form)) if (k.startsWith('set_')) delete ui.form[k]; render(); }
      break;
    }
    case 'test-telegram': await act(api.testTelegram(), 'Повідомлення надіслано в Telegram'); break;
    case 'check-update': await api.checkUpdate(); toast('Перевіряю оновлення…'); break;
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
