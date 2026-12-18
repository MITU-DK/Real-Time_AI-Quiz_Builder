const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateDraft } = require('../src/schemas/quizValidation');
const { allowedOrigin } = require('../src/config/origins');
const { validateEvents } = require('../src/socket/validateEvent');

test('generated questions match the supported storage and editor format', () => {
  const draft = { quiz_title: 'Quiz', quiz_difficulty: 'easy', time_limit_seconds: 10, points: 200,
    questions: [{ question_text: 'Which?', options: ['A','B','C','D'], correct_option_index: 0 }] };
  const parse = value => validateDraft(JSON.stringify(value), 1, 'easy');
  // Every question comes back with an explanation field; null when the model gave none.
  assert.deepEqual(parse(draft), { ...draft, questions: [{ ...draft.questions[0], explanation: null }] });
  for (const overrides of [{ points: -1 }, { time_limit_seconds: 45 }, { questions: [] },
    { questions: [null] }, { questions: [{ ...draft.questions[0], options: ['A','B','C',' '] }] }]) {
    assert.throws(() => parse({ ...draft, ...overrides }));
  }
});

test('origin and per-connection packet checks run before game handlers', () => {
  assert.equal(allowedOrigin('http://localhost:5173.invalid'), false);
  let middleware;
  const errors = [];
  validateEvents({ use: fn => { middleware = fn; }, emit: (_, error) => errors.push(error) });
  let passed = 0;
  const next = () => { passed++; };
  middleware(['join_room', null], next);
  for (let i = 0; i < 6; i++) middleware(['join_room', { pin: '123456', nickname: 'Player' }], next);
  assert.equal(passed, 4);
  assert.equal(errors.length, 2);
  middleware(['sync_time', { t0: Date.now() }], next);
  assert.equal(passed, 5);
});

test('disconnecting an old socket preserves the resumed player', { skip: !process.env.QUIZ_TEST_REDIS_PORT }, async () => {
  const { redis } = require('../src/config/redis');
  const { enterRoom, leaveRoom, presenceKey } = require('../src/services/presence');
  assert.equal(redis.options.port, Number(process.env.QUIZ_TEST_REDIS_PORT));
  const pin = 'test-' + require('node:crypto').randomUUID();
  const member = { pin, sessionId: 1, playerId: 10 };
  const old = { id: 'old', data: {}, join() {} }, fresh = { id: 'fresh', data: {}, join() {} };
  const events = [];
  const ns = { to: () => ({ emit: name => events.push(name) }) };
  try {
    await enterRoom(ns, old, member, 'Player');
    await enterRoom(ns, fresh, member, 'Player');
    await leaveRoom(ns, old);
    assert.equal(await redis.hget(presenceKey(pin), '10'), 'fresh');
    await leaveRoom(ns, fresh);
    assert.deepEqual(events, ['player_joined','player_left']);
  } finally {
    await redis.del(presenceKey(pin));
    redis.disconnect();
  }
});

test('a failed quiz database checkout returns JSON and the HTTP server remains available', async t => {
  const app = require('../src/app').default;
  const pool = require('../src/db/pool').default;
  const { signToken } = require('../src/controllers/auth/utils');
  const original = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'local-test-only';
  t.after(() => { if (original === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = original; });
  t.mock.method(pool, 'connect', async () => { throw new Error('test checkout failure'); });
  t.mock.method(console, 'error', () => {});
  const server = app.listen(0, '127.0.0.1');
  await require('node:events').once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = 'http://127.0.0.1:' + server.address().port;
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + signToken(1, 'host@example.test') };
  const quiz = { title: 'Quiz', topic: 'Topic', difficulty: 'easy', questions: [null] };
  const send = () => fetch(root + '/api/quizzes', { method: 'POST', headers, body: JSON.stringify(quiz) });
  assert.equal((await send()).status, 400);
  quiz.questions = [{ question_text: 'Which?', options: ['A','B','C','D'], correct_option_index: 0 }];
  const response = await send();
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: 'Internal server error.' });
  assert.equal((await fetch(root + '/health')).status, 200);
});
