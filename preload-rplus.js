// Вікно входу на сайті Rust Companion (Facepunch).
// Сайт після входу через Steam передає токен застосунку через ReactNativeWebView.postMessage,
// так само як у мобільному Rust+. Ми ловимо саме це повідомлення.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ReactNativeWebView', {
  postMessage: (message) => ipcRenderer.send('rplus-auth', String(message)),
});
