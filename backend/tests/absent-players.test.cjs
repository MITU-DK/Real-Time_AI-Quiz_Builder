const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomInt } = require('node:crypto');
const { skip: noDatabase, setupGame } = require('./gameHarness.cjs');
const { redis } = require('../src/config/redis');
const skip = noDatabase || !process.env.QUIZ_TEST_REDIS_PORT;
test.after(() => redis.disconnect());

// Three players; the third one disconnected `goneMs` ago. Returns how many rounds were closed after the first two answered.
async function play(t, goneMs, { comesBack = false } = {}) {
  const game = await setupGame(t, { status: 'in_progress', phase: 'question' });
  const pin = String(randomInt(100000, 999999));
  await game.db.query("UPDATE game_sessions SET pin = $1, due_at = now() + interval '15 seconds'", [pin]);
  const presence = require('../src/services/presence');
  const { handleSubmitAnswer } = require('../src/socket/handlers/submitAnswer');
  t.after(() => redis.del(presence.presenceKey(pin), presence.leftKey(pin)));
  const sockets = [];
  for (const name of ['One', 'Two', 'Three']) {
    const socket = game.makeSocket({});
    await presence.enterRoom(game.namespace, socket, { sessionId: 1, playerId: await game.addPlayer(name), pin }, name);
    handleSubmitAnswer(game.namespace, socket);
    sockets.push(socket);
  }
  const [one, two, three] = sockets;
  if (goneMs !== null) {
    await presence.leaveRoom(game.namespace, three);
    await redis.hset(presence.leftKey(pin), String(three.data.playerSession.playerId), Date.now() - goneMs);
    if (comesBack) await presence.enterRoom(game.namespace, game.makeSocket({}), three.data.playerSession, 'Three');
  }
  for (const socket of [one, two]) await socket.fire('submit_answer', { pin, questionIndex: 0, selectedOptionIndex: 0 }, () => {});
  return game.eventsOf('question_end').length;
}

test('a question ends when everyone who is still there has answered', { skip }, async t => assert.equal(await play(t, 30_000), 1));
test('a player who dropped a moment ago is still waited for', { skip }, async t => assert.equal(await play(t, 2_000), 0));
test('a player who came back is waited for again', { skip }, async t => assert.equal(await play(t, 30_000, { comesBack: true }), 0));
test('a connected player who has not answered is always waited for', { skip }, async t => assert.equal(await play(t, null), 0));
