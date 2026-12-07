// Тексти головного процесу (сповіщення, події, помилки) трьома мовами.
const DICT = {
  uk: {
    join: '🟢 {name} зайшов у Rust{server}',
    leave: '⚫ {name} вийшов з гри',
    move: '🔁 {name} перейшов на {server}',
    rename: '✏️ {old} змінив нік на {name}',
    meServer: 'Ти на сервері: {server}',
    loggedIn: 'Вхід виконано: {name}',
    added: 'Додано гравця {name}',
    manualServer: 'Сервер вибрано вручну: {server}',
    loginDone: 'Вхід виконано. Можеш закрити цю вкладку й повернутися в Lookout.',
    loginError: 'Помилка входу',
    loginTimeout: 'Час на вхід минув (5 хв). Спробуй ще раз.',
    groupName: 'Вкажи назву групи',
    groupNotFound: 'Групу не знайдено',
    playerNotFound: 'Гравця не знайдено',
    bmPlayerNotFound: 'Гравця BattleMetrics не знайдено',
    bmLink: 'Встав посилання на гравця BattleMetrics',
    bmMyLink: 'Встав посилання на свій профіль BattleMetrics',
    bmServerLink: 'Встав посилання на сервер з BattleMetrics',
    tgSetup: 'Спершу вкажи токен бота й chat id',
    tgTest: 'Lookout підключено ✅',
    badInput: 'Встав SteamID64, посилання на профіль Steam або BattleMetrics',
  },
  ru: {
    join: '🟢 {name} зашёл в Rust{server}',
    leave: '⚫ {name} вышел из игры',
    move: '🔁 {name} перешёл на {server}',
    rename: '✏️ {old} сменил ник на {name}',
    meServer: 'Ты на сервере: {server}',
    loggedIn: 'Вход выполнен: {name}',
    added: 'Добавлен игрок {name}',
    manualServer: 'Сервер выбран вручную: {server}',
    loginDone: 'Вход выполнен. Можешь закрыть эту вкладку и вернуться в Lookout.',
    loginError: 'Ошибка входа',
    loginTimeout: 'Время на вход истекло (5 мин). Попробуй ещё раз.',
    groupName: 'Укажи название группы',
    groupNotFound: 'Группа не найдена',
    playerNotFound: 'Игрок не найден',
    bmPlayerNotFound: 'Игрок BattleMetrics не найден',
    bmLink: 'Вставь ссылку на игрока BattleMetrics',
    bmMyLink: 'Вставь ссылку на свой профиль BattleMetrics',
    bmServerLink: 'Вставь ссылку на сервер с BattleMetrics',
    tgSetup: 'Сначала укажи токен бота и chat id',
    tgTest: 'Lookout подключён ✅',
    badInput: 'Вставь SteamID64, ссылку на профиль Steam или BattleMetrics',
  },
  en: {
    join: '🟢 {name} joined Rust{server}',
    leave: '⚫ {name} left the game',
    move: '🔁 {name} moved to {server}',
    rename: '✏️ {old} changed name to {name}',
    meServer: 'You are on: {server}',
    loggedIn: 'Signed in: {name}',
    added: 'Added player {name}',
    manualServer: 'Server set manually: {server}',
    loginDone: 'Signed in. You can close this tab and return to Lookout.',
    loginError: 'Sign-in error',
    loginTimeout: 'Sign-in timed out (5 min). Please try again.',
    groupName: 'Enter a group name',
    groupNotFound: 'Group not found',
    playerNotFound: 'Player not found',
    bmPlayerNotFound: 'BattleMetrics player not found',
    bmLink: 'Paste a BattleMetrics player link',
    bmMyLink: 'Paste your BattleMetrics profile link',
    bmServerLink: 'Paste a BattleMetrics server link',
    tgSetup: 'Set the bot token and chat id first',
    tgTest: 'Lookout connected ✅',
    badInput: 'Paste a SteamID64, a Steam profile link or a BattleMetrics link',
  },
};

function makeT(getLang) {
  return (key, vars = {}) => {
    const lang = DICT[getLang()] ? getLang() : 'uk';
    let s = DICT[lang][key] ?? DICT.uk[key] ?? key;
    for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  };
}

module.exports = { makeT, LANGS: Object.keys(DICT) };
