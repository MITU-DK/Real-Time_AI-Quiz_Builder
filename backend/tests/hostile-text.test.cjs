const assert = require('node:assert/strict');
const { test } = require('node:test');
const { skip, setupGame } = require('./gameHarness.cjs');
const { setupApi } = require('./builderApi.cjs');
const { redis } = require('../src/config/redis');
test.after(() => redis.disconnect());

// Text pasted from PDFs and phones can hold a NUL or half an emoji. PostgreSQL stores neither.
test('text with a NUL or half an emoji is saved without it, not answered with an error', { skip }, async t => {
  const { call } = await setupApi(t);
  const saved = await call('POST', '/api/quizzes', {
    title: 'A\u0000 title', topic: 'x\ud83d', difficulty: 'easy',
    questions: [{ question_text: 'Q\u0000?', options: ['a\u0000', 'b\ud800', 'c', '\ud83d\ude00'], correct_option_index: 0 }],
  });
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  assert.deepEqual([saved.body.quiz.title, saved.body.quiz.topic, saved.body.quiz.questions[0].options], ['A title', 'x', ['a', 'b', 'c', '\ud83d\ude00']]);
  assert.equal((await call('POST', '/api/auth/login', { email: 'a\u0000b@x.test', password: 'whatever' })).status, 401);
});

test('a question whose answers repeat each other is refused: only one of two equal answers would count', { skip }, async t => {
  const { call } = await setupApi(t);
  const save = question => call('POST', '/api/quizzes', { title: 'T', topic: 'x', difficulty: 'easy', questions: [{ question_text: 'Q?', correct_option_index: 0, ...question }] });
  assert.equal((await save({ options: ['Paris', 'Rome', ' Paris ', 'Oslo'] })).status, 400);
  assert.equal((await save({ type: 'multi', options: ['a', 'a', 'b'], answer: [0] })).status, 400);
  assert.equal((await save({ options: ['mA', 'MA'] })).status, 201, 'capital letters can be the whole point of a question');
});

test('names are cleaned: nothing invisible, nothing that flips the text, no look-alikes by spacing', () => {
  const { cleanName } = require('../src/schemas/text');
  assert.equal(cleanName('  Asha \t Rao ', 50), 'Asha Rao');
  assert.equal(cleanName('Asha\u200b', 50), 'Asha');
  assert.equal(cleanName('\u202eevil', 50), 'evil');
  assert.equal(cleanName('A\u0000B', 50), 'AB');
  for (const nothing of ['', '   ', '\u200b', '\u3164', '\u2800', '\u200d', null, 7]) assert.equal(cleanName(nothing, 50), null, JSON.stringify(nothing));
  for (const real of ['आशा', 'ക്‍ഷ', '👨‍👩‍👧', 'José', '李', '🙂']) assert.equal(cleanName(real, 50), real, real);
  assert.equal(cleanName('x'.repeat(51), 50), null);
});

test('a live game refuses an invisible nickname and treats " Asha" as Asha', { skip }, async t => {
  const game = await setupGame(t);
  t.mock.method(redis, 'hset', async () => 1); t.mock.method(redis, 'expire', async () => 1);
  t.mock.method(redis, 'hdel', async () => 0); t.mock.method(redis, 'hlen', async () => 1);
  t.mock.method(console, 'log', () => {});
  const { handleConnection } = require('../src/socket/handlers/connection.handler');
  const join = async (nickname, token) => {
    const socket = game.makeSocket({}); handleConnection(game.namespace, socket);
    await socket.fire('join_room', { pin: '123456', nickname, resumeToken: token.repeat(64) });
    return socket.sent.at(-1);
  };
  assert.equal((await join('Asha', 'a')).event, 'player_registered');
  assert.equal((await join(' Asha\u200b', 'b')).event, 'error');
  assert.equal((await join('\u200b', 'c')).event, 'error');
  assert.deepEqual((await game.db.query('SELECT nickname FROM participants')).rows, [{ nickname: 'Asha' }]);
});

test('a typed answer with a NUL is graded, not failed', { skip }, async t => {
  const game = await setupGame(t, { status: 'in_progress', phase: 'question' });
  await game.db.query(`UPDATE questions SET type = 'text', options = '[]', correct_option_index = NULL, answer = '["Paris"]' WHERE question_order = 0`);
  await game.db.query("UPDATE game_sessions SET due_at = now() + interval '15 seconds'");
  const one = await game.addPlayer('One'); await game.addPlayer('Two');
  const socket = game.playerSocket(one);
  t.mock.method(redis, 'hgetall', async () => ({}));
  require('../src/socket/handlers/submitAnswer').handleSubmitAnswer(game.namespace, socket);
  const receipts = [];
  await socket.fire('submit_answer', { pin: '123456', questionIndex: 0, answer: 'par\u0000is' }, r => receipts.push(r));
  assert.equal(receipts[0]?.status, 'accepted');
  assert.equal((await game.db.query('SELECT is_correct FROM responses')).rows[0].is_correct, true);
});
