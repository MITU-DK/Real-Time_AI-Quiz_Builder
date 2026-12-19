const assert = require('node:assert/strict');
const { test } = require('node:test');
const { skip, setupGame } = require('./gameHarness.cjs');
const { redis } = require('../src/config/redis');
test.after(() => redis.disconnect());
const token = letter => letter.repeat(64);

async function lobby(t) {
  const game = await setupGame(t);
  t.mock.method(redis, 'hset', async () => 1); t.mock.method(redis, 'expire', async () => 1);
  t.mock.method(redis, 'hdel', async () => 0); t.mock.method(redis, 'hlen', async () => 1);
  t.mock.method(console, 'log', () => {});
  const { handleConnection } = require('../src/socket/handlers/connection.handler');
  const join = async (nickname, resumeToken) => {
    const socket = game.makeSocket({}); handleConnection(game.namespace, socket);
    await socket.fire('join_room', { pin: '123456', nickname, resumeToken });
    return socket.sent.at(-1);
  };
  const names = async () => (await game.db.query('SELECT nickname FROM participants ORDER BY id')).rows.map(r => r.nickname);
  return { ...game, join, names };
}

test('a player who goes back and fixes their name keeps one place, under the new name', { skip }, async t => {
  const { join, names, eventsOf } = await lobby(t);
  const first = await join('Ahsa', token('a'));
  const fixed = await join('Asha', token('a'));
  assert.equal(fixed.event, 'player_registered');
  assert.deepEqual([fixed.payload.playerId, fixed.payload.nickname], [first.payload.playerId, 'Asha']);
  assert.deepEqual(await names(), ['Asha']);
  assert.equal(eventsOf('player_joined').at(-1).payload.nickname, 'Asha', 'the host screen hears the new name');
});

test('a new name that belongs to someone else is refused and the old place is kept', { skip }, async t => {
  const { join, names } = await lobby(t);
  await join('Asha', token('a')); await join('Ben', token('b'));
  assert.equal((await join('Asha', token('b'))).event, 'error');
  assert.deepEqual(await names(), ['Asha', 'Ben']);
});

test('once the game runs, its own player gets back in from the join page and a stranger does not', { skip }, async t => {
  const { join, names, db } = await lobby(t);
  const first = await join('Asha', token('a'));
  await db.query("UPDATE game_sessions SET status = 'in_progress', phase = 'question', due_at = now() + interval '20 seconds'");
  const back = await join('Someone else', token('a'));
  assert.equal(back.event, 'player_registered');
  assert.deepEqual([back.payload.playerId, back.payload.nickname], [first.payload.playerId, 'Asha'], 'names are fixed once the game has started');
  assert.equal((await join('Cara', token('c'))).event, 'error');
  assert.deepEqual(await names(), ['Asha']);
});
