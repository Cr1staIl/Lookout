// Перевірка перед збіркою: протокол Rust+ розбирається, бібліотеки на місці.
const assert = require('assert');
const { loadProto } = require('../src/rustplus/client');

(async () => {
  const root = await loadProto();
  const Req = root.lookupType('rustplus.AppRequest');
  const Msg = root.lookupType('rustplus.AppMessage');
  const buf = Req.encode(Req.fromObject({ seq: 1, playerId: '76561198000000000', playerToken: -12345, getInfo: {} })).finish();
  const back = Req.toObject(Req.decode(buf), { longs: String });
  assert.strictEqual(back.playerId, '76561198000000000');
  assert.strictEqual(back.playerToken, -12345);
  const m = Msg.encode(Msg.fromObject({ response: { seq: 1, info: { name: 'x', headerImage: '', url: '', map: 'Procedural Map', mapSize: 4500, wipeTime: 1, players: 1, maxPlayers: 2, queuedPlayers: 0 } } })).finish();
  assert.strictEqual(Msg.decode(m).response.info.mapSize, 4500);

  const pr = require('@liamcottle/push-receiver');
  assert.strictEqual(typeof pr.AndroidFCM.register, 'function');
  assert.strictEqual(typeof pr.Client, 'function');
  require('ws');
  require('./../src/rustplus/manager');
  require('./../src/rustplus/pairing');
  console.log('selftest ok');
})().catch((e) => { console.error(e); process.exit(1); });
