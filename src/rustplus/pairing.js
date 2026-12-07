// Підключення до Rust+ так само, як це робить офіційний застосунок Rust+:
// 1) реєструємо пристрій для сповіщень (Google FCM → Expo),
// 2) входимо через Steam на сайті Rust Companion (Facepunch) і отримуємо токен,
// 3) реєструємо пристрій у Facepunch. Після цього кнопка «Pair» у грі
//    надсилає дані сервера/пристрою сюди, як на телефон.
// Значення нижче — публічні ідентифікатори застосунку Rust+ (як у rustplus.js, MIT).
const crypto = require('crypto');

const FCM = {
  apiKey: 'AIzaSyB5y2y-Tzqb4-I4Qnlsh_9naYv_TD8pCvY',
  projectId: 'rust-companion-app',
  gcmSenderId: '976529667804',
  gmsAppId: '1:976529667804:android:d6f1ddeb4403b338fea619',
  androidPackageName: 'com.facepunch.rust.companion',
  androidPackageCert: 'E28D05345FB78A7A1A63D70F4A302DBF426CA5AD',
};
const EXPO_PROJECT_ID = '49451aca-a822-41e6-ad59-955718d0ff9c';

function pushReceiver() {
  return require('@liamcottle/push-receiver');
}

async function registerFcm() {
  const { AndroidFCM } = pushReceiver();
  return AndroidFCM.register(FCM.apiKey, FCM.projectId, FCM.gcmSenderId, FCM.gmsAppId, FCM.androidPackageName, FCM.androidPackageCert);
}

async function getExpoPushToken(fcmToken) {
  const res = await fetch('https://exp.host/--/api/v2/push/getExpoPushToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'fcm',
      deviceId: crypto.randomUUID(),
      development: false,
      appId: 'com.facepunch.rust.companion',
      deviceToken: fcmToken,
      projectId: EXPO_PROJECT_ID,
    }),
  });
  const json = await res.json().catch(() => null);
  const token = json?.data?.expoPushToken;
  if (!token) throw new Error('Expo push token');
  return token;
}

async function registerWithFacepunch(authToken, expoPushToken) {
  const res = await fetch('https://companion-rust.facepunch.com:443/api/push/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ AuthToken: authToken, DeviceId: 'lookout', PushKind: 3, PushToken: expoPushToken }),
  });
  if (!res.ok) throw new Error(`Rust Companion ${res.status}`);
}

// Повна реєстрація. getAuthToken — функція, що показує вхід Steam на сайті Rust Companion.
async function register(getAuthToken) {
  const fcm = await registerFcm();
  const expoPushToken = await getExpoPushToken(fcm.fcm.token);
  const authToken = await getAuthToken();
  await registerWithFacepunch(authToken, expoPushToken);
  return { fcm, expoPushToken, authToken, registeredAt: Date.now() };
}

// Розбір сповіщення від Rust Companion.
function parseNotification(object) {
  const data = {};
  for (const item of object?.appData || []) data[item.key] = item.value;
  let body = {};
  try { body = data.body ? JSON.parse(data.body) : {}; } catch { body = {}; }
  return { channelId: data.channelId || '', title: data.title || '', message: data.message || '', body };
}

function listen(credentials, persistentIds, onNotification) {
  const { Client } = pushReceiver();
  const client = new Client(credentials.gcm.androidId, credentials.gcm.securityToken, persistentIds || []);
  client.on('ON_DATA_RECEIVED', (object) => onNotification(parseNotification(object), object.persistentId));
  let stopped = false;
  const start = () => client.connect().catch(() => { if (!stopped) setTimeout(start, 15000); });
  start();
  return { client, stop: () => { stopped = true; try { client.destroy(); } catch { /* вже зупинено */ } } };
}

module.exports = { register, listen, parseNotification };
