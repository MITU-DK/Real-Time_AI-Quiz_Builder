const assert = require('node:assert/strict');
const { test } = require('node:test');
const { skip: noDatabase, setupGame } = require('./gameHarness.cjs');
const { redis } = require('../src/config/redis');
const skip = noDatabase || !process.env.QUIZ_TEST_REDIS_PORT;

async function lobby(t) {
  const g = await setupGame(t);
  t.mock.method(redis, 'del', async () => 0);
  t.mock.method(redis, 'zrem', async () => 0);
  const host = g.hostSocket();
  require('../src/socket/handlers/startGame').handleStartGame(g.namespace, host);
  require('../src/socket/handlers/closeLobby.handler').handleCloseLobby(g.namespace, host);
  const status = async () => (await g.db.query('SELECT status FROM game_sessions')).rows[0]?.status ?? 'gone';
  return { ...g, host, status };
}

test('a game with nobody in it cannot be started, even by a hand-made request', { skip }, async t => {
  const { host, status, addPlayer, eventsOf } = await lobby(t);
  await host.fire('start_game', { pin: '123456' });
  assert.equal(await status(), 'lobby_waiting');
  assert.equal(host.sent.at(-1).payload, 'Wait for at least one player to join.');
  await addPlayer('Asha');
  await host.fire('start_game', { pin: '123456' });
  assert.equal(await status(), 'in_progress');
  assert.equal(eventsOf('show_countdown').length, 1);
});

test('when the host closes the lobby, the players are told and the lobby is gone', { skip }, async t => {
  const { host, status, addPlayer, emitted, hostSocket, namespace } = await lobby(t);
  await addPlayer('Asha');
  const stranger = hostSocket('123456', 2);
  require('../src/socket/handlers/closeLobby.handler').handleCloseLobby(namespace, stranger);
  await stranger.fire('close_lobby', { pin: '123456' });
  assert.equal(await status(), 'lobby_waiting', 'only its own host can close it');
  await host.fire('close_lobby', { pin: '123456' });
  assert.equal(await status(), 'gone');
  assert.ok(emitted.some(e => e.room === '123456' && e.event === 'game_closed'));
});

test('a game that has started is not closed this way', { skip }, async t => {
  const { host, status, addPlayer, emitted } = await lobby(t);
  await addPlayer('Asha');
  await host.fire('start_game', { pin: '123456' });
  await host.fire('close_lobby', { pin: '123456' });
  assert.equal(await status(), 'in_progress');
  assert.ok(!emitted.some(e => e.event === 'game_closed'));
});
