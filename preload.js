// Безпечний міст між інтерфейсом і головним процесом.
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('lookout', {
  getState: call('state:get'),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  login: call('auth:login'),
  logout: call('auth:logout'),
  saveSettings: call('settings:save'),
  testTelegram: call('telegram:test'),
  createGroup: call('group:create'),
  updateGroup: call('group:update'),
  deleteGroup: call('group:delete'),
  addPlayer: call('player:add'),
  removePlayer: call('player:remove'),
  movePlayer: call('player:move'),
  updatePlayer: call('player:update'),
  setPlayerBm: call('player:setBm'),
  setMyBm: call('me:setBm'),
  setServerManual: call('server:setManual'),
  refreshServer: call('server:refresh'),
  refresh: call('tracker:refresh'),
  clearEvents: call('events:clear'),
  openExternal: call('open:external'),
  copy: call('clipboard:write'),
  checkUpdate: call('update:check'),
  installUpdate: call('update:install'),
});
