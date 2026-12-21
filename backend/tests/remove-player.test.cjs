const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomInt, createHash } = require('node:crypto');
const { skip: noDatabase, setupGame } = require('./gameHarness.cjs');
const { redis } = require('../src/config/redis');
const skip = noDatabase || !process.env.QUIZ_TEST_REDIS_PORT;
const token = letter => letter.repeat(64);
const hash = value => createHash('sha256').update(value).digest('hex');

// A lobby or a running game with three players in Redis presence, a host socket and the handlers wired up.
async function game(t, { running = false } = {}) {
  const g = await setupGame(t, running ? { status: 'in_progress', phase: 'question' } : {});
  const pin = String(randomInt(100000, 999999));
  await g.db.query("UPDATE game_sessions SET pin = $1, due_at = CASE WHEN phase IS NULL THEN NULL ELSE now() + interval '15 seconds' END", [pin]);
  const presence = require('../src/services/presence');
  t.after(() => redis.del(presence.presenceKey(pin), presence.leftKey(pin)));
  const players = [];
  for (const [name, letter] of [['Asha', 'a'], ['Rude', 'b'], ['Cara', 'c']]) {
    const id = (await g.db.query('INSERT INTO participants(session_id,nickname,resume_token_hash) VALUES (1,$1,$2) RETURNING id', [name, hash(token(letter))])).rows[0].id;
    const socket = g.makeSocket({});
    await presence.enterRoom(g.namespace, socket, { sessionId: 1, playerId: id, pin }, name);
    require('../src/socket/handlers/submitAnswer').handleSubmitAnswer(g.namespace, socket);
    players.push({ id, socket });
  }
  const host = g.makeSocket({ host: { userId: 1, pin, expiresAt: Date.now() + 3_600_000 } });
  require('../src/socket/handlers/removePlayer.handler').handleRemovePlayer(g.namespace, host);
  const names = async () => (await g.db.query('SELECT nickname FROM participants ORDER BY id')).rows.map(r => r.nickname);
  const join = async (nickname, letter) => {
    t.mock.method(console, 'log', () => {});
    const socket = g.makeSocket({});
    require('../src/socket/handlers/connection.handler').handleConnection(g.namespace, socket);
    await socket.fire('join_room', { pin, nickname, resumeToken: token(letter) });
    return socket.sent.at(-1);
  };
  return { ...g, pin, players, host, names, join };
}

test('the host removes a player from the lobby: they are told, they leave the room, and cannot come back', { skip }, async t => {
  const { host, pin, players, names, emitted, join, makeSocket, namespace } = await game(t);
  const rude = players[1];
  await host.fire('remove_player', { pin, playerId: rude.id });
  assert.deepEqual(await names(), ['Asha', 'Cara']);
  assert.ok(emitted.some(e => e.room === rude.socket.id && e.event === 'removed_from_game'), 'the removed player hears it');
  const left = emitted.find(e => e.event === 'player_left');
  assert.deepEqual([left.room, left.payload.playerId, left.payload.totalPlayers], [pin + ':host', rude.id, 2]);
  assert.equal((await join('Rude again', 'b')).payload, 'The host removed you from this game.');
  assert.equal((await join('Dev', 'd')).event, 'player_registered', 'others can still join');

  // A reload of the game page tries to rejoin with the old credential; it is told it was removed, not shown an error.
  const reloaded = makeSocket({});
  require('../src/socket/handlers/reconnect.handler').handleReconnect(namespace, reloaded);
  await reloaded.fire('rejoin_room', { pin, playerId: rude.id, resumeToken: token('b') });
  assert.equal(reloaded.sent.at(-1).event, 'removed_from_game', JSON.stringify(reloaded.sent));
});

test('in a running game the removed player leaves the scores, and the question ends if everyone left has answered', { skip }, async t => {
  const { host, pin, players, names, eventsOf, db } = await game(t, { running: true });
  for (const { socket } of [players[0], players[2]]) await socket.fire('submit_answer', { pin, questionIndex: 0, selectedOptionIndex: 0 }, () => {});
  await players[1].socket.fire('submit_answer', { pin, questionIndex: 0, selectedOptionIndex: 1 }, () => {}); // answered, then removed
  assert.equal(eventsOf('question_end').length, 1);
  await db.query("UPDATE game_sessions SET phase = 'question', current_question_index = 1, due_at = now() + interval '15 seconds'");
  await players[0].socket.fire('submit_answer', { pin, questionIndex: 1, selectedOptionIndex: 0 }, () => {});
  await players[2].socket.fire('submit_answer', { pin, questionIndex: 1, selectedOptionIndex: 0 }, () => {});
  assert.equal(eventsOf('question_end').length, 1, 'still waiting for the third player');
  await host.fire('remove_player', { pin, playerId: players[1].id });
  assert.equal(eventsOf('question_end').length, 2, 'nobody is left to wait for');
  assert.deepEqual(eventsOf('question_end')[1].payload.leaderboard.map(e => e.nickname).sort(), ['Asha', 'Cara']);
  assert.deepEqual(await names(), ['Asha', 'Cara']);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM responses')).rows[0].n, 4, 'their answers are gone with them');
});

test('only the host of this game can remove, only its own players, and not after the game', { skip }, async t => {
  const { host, pin, players, names, db, makeSocket, namespace } = await game(t);
  const stranger = makeSocket({ host: { userId: 2, pin, expiresAt: Date.now() + 3_600_000 } });
  const player = players[0].socket;
  const handler = require('../src/socket/handlers/removePlayer.handler');
  handler.handleRemovePlayer(namespace, stranger);
  handler.handleRemovePlayer(namespace, player);
  await stranger.fire('remove_player', { pin, playerId: players[1].id });
  await player.fire('remove_player', { pin, playerId: players[1].id });
  await host.fire('remove_player', { pin, playerId: 9999 });
  await db.query("UPDATE game_sessions SET status = 'game_finished', phase = 'final'");
  await host.fire('remove_player', { pin, playerId: players[1].id });
  assert.deepEqual(await names(), ['Asha', 'Rude', 'Cara']);
  for (const socket of [stranger, player, host]) assert.equal(socket.sent.at(-1).event, 'error');
});

test('points a player stole from the removed player stay with the thief', { skip }, async t => {
  const { host, pin, players, db } = await game(t, { running: true });
  const [thief, victim] = players;
  const question = (await db.query('SELECT id FROM questions ORDER BY question_order LIMIT 1')).rows[0].id;
  await db.query(`INSERT INTO heist_chests (session_id, question_id, participant_id, boxes, picked, stolen, victim_id, done_at)
                  VALUES (1, $1, $2, '[]', 0, 300, $3, now())`, [question, thief.id, victim.id]);
  const score = async id => (await db.query('SELECT score FROM participant_scores WHERE participant_id = $1', [id])).rows[0].score;
  assert.equal(await score(thief.id), 300);
  await host.fire('remove_player', { pin, playerId: victim.id });
  assert.equal(await score(thief.id), 300);
});
