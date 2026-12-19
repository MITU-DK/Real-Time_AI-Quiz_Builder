const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { once } = require('node:events');
const { skip: noDatabase, setupGame } = require('./gameHarness.cjs');

process.env.GROQ_API_KEY = process.env.GROQ_API_KEY || 'test-key-not-used';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'local-test-only';
// The summary takes a short Redis lock, so these tests need both a database and a Redis.
const skip = noDatabase || !process.env.QUIZ_TEST_REDIS_PORT;
const { groq } = require('../src/config/groq');
const { redis } = require('../src/config/redis');
after(() => redis.disconnect());

const BULLETS = ['Many players missed Q1.', 'Option B tempted people on Q2.', 'Q3 was answered well.'];
const reply = (bullets = BULLETS) => ({ choices: [{ message: { content: JSON.stringify({ bullets }) } }] });
let ip = 0;

// A finished game of three questions with two named players: Q1 answered by both (one right), Q2 by one (wrong), Q3 by nobody.
async function finishedGame(t, { answers = true } = {}) {
  const game = await setupGame(t, { questions: 3, status: 'game_finished', phase: 'final' });
  const zorblax = await game.addPlayer('Zorblax');
  const quenby = await game.addPlayer('Quenby');
  if (answers) {
    const answer = (player, question, option) => game.db.query(
      `INSERT INTO responses(session_id,participant_id,question_id,selected_option_index,is_correct,response_time_ms)
       VALUES (1,$1,$2,$3,$3 = 0,1000)`, [player, question, option]);
    await answer(zorblax, 1, 0); await answer(quenby, 1, 2); await answer(quenby, 2, 1);
  }
  const app = require('../src/app').default;
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = 'http://127.0.0.1:' + server.address().port;
  const { signToken } = require('../src/controllers/auth/utils');
  const call = (method, path, { user = 1, body, auth = true } = {}) => fetch(root + path, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.7.${Math.floor(++ip / 250)}.${ip % 250}`,
      ...(auth ? { Authorization: 'Bearer ' + signToken(user, `u${user}@x.test`) } : {}) },
  });
  const summarise = (options) => call('POST', '/api/game/123456/summary', { body: {}, ...options });
  const report = async () => (await (await call('GET', '/api/game/123456/report')).json());
  return { ...game, call, summarise, report };
}
const model = (t, impl = async () => reply()) => {
  const calls = [];
  t.mock.method(groq.chat.completions, 'create', async (args, options) => { calls.push({ args, options }); return impl(args, calls.length); });
  return calls;
};

test('the model receives question text and counts and nothing about players', { skip }, async t => {
  const { summarise } = await finishedGame(t);
  const calls = model(t);
  assert.equal((await summarise()).status, 200);
  const sent = JSON.stringify(calls[0].args.messages);
  for (const secret of ['Zorblax', 'Quenby', 'nickname', 'playerId', 'participant']) assert.ok(!sent.includes(secret), `the prompt contains "${secret}"`);
  const user = JSON.parse(calls[0].args.messages.find(m => m.role === 'user').content);
  assert.deepEqual(user.questions[0], { number: 1, text: 'Q1', answered: 2, correct: 1, optionCounts: [1, 0, 1, 0], correctOption: 'A' });
  assert.deepEqual(user.questions.map(q => q.answered), [2, 1, 0]);
  assert.ok(calls[0].options?.timeout > 0, 'the call has a timeout');
});

test('three bullets are returned, stored, and served from the cache until a regeneration is asked for', { skip }, async t => {
  const { summarise, report, db } = await finishedGame(t);
  const calls = model(t, async (_args, n) => reply([`first ${n}`, 'b', 'c']));
  const first = await (await summarise()).json();
  assert.deepEqual(first.bullets, ['first 1', 'b', 'c']);
  assert.equal(first.cached, false);
  assert.ok(first.generatedAt);

  const again = await (await summarise()).json();
  assert.deepEqual(again.bullets, ['first 1', 'b', 'c']);
  assert.equal(again.cached, true);
  assert.equal(calls.length, 1, 'the cached summary did not call the model');
  assert.deepEqual((await report()).summary.bullets, ['first 1', 'b', 'c']);

  const fresh = await (await summarise({ body: { regenerate: true } })).json();
  assert.deepEqual(fresh.bullets, ['first 2', 'b', 'c']);
  assert.equal(calls.length, 2);
  assert.deepEqual((await db.query('SELECT weak_spots_summary FROM game_sessions WHERE id = 1')).rows[0].weak_spots_summary, ['first 2', 'b', 'c']);
});

test('the report has no summary until one is written', { skip }, async t => {
  const { report } = await finishedGame(t);
  assert.equal((await report()).summary, null);
});

test('only the owner of a finished game can ask, and a bad request is refused', { skip }, async t => {
  const { summarise, call, db } = await finishedGame(t);
  const calls = model(t);
  assert.equal((await summarise({ auth: false })).status, 401);
  assert.equal((await summarise({ user: 2 })).status, 404);
  assert.equal((await call('POST', '/api/game/12ab/summary', { body: {} })).status, 400);
  assert.equal((await summarise({ body: { regenerate: 'yes' } })).status, 400);
  await db.query("UPDATE game_sessions SET status = 'in_progress'");
  assert.equal((await summarise()).status, 409);
  assert.equal(calls.length, 0, 'no model call was made for any refused request');
});

test('a game nobody answered is refused instead of getting an invented summary', { skip }, async t => {
  const { summarise } = await finishedGame(t, { answers: false });
  const calls = model(t);
  const res = await summarise();
  assert.equal(res.status, 422);
  assert.match((await res.json()).error, /nobody answered/i);
  assert.equal(calls.length, 0);
});

test('a failed or malformed model reply gives a clean error and keeps the earlier summary', { skip }, async t => {
  const { summarise, report } = await finishedGame(t);
  model(t, async (_args, n) => {
    if (n === 1) return reply();
    if (n === 2) throw new Error('provider exploded sk-secret-123');
    if (n === 3) return reply(['only two', 'bullets']);
    return { choices: [{ message: { content: 'not json at all' } }] };
  });
  assert.equal((await summarise()).status, 200);
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await summarise({ body: { regenerate: true } });
    assert.equal(res.status, 502);
    const text = JSON.stringify(await res.json());
    assert.ok(!text.includes('sk-secret') && !text.includes('exploded'), 'the provider message does not reach the client');
  }
  assert.deepEqual((await report()).summary.bullets, BULLETS);
});

test('two clicks at once make one model call and one is told to wait', { skip }, async t => {
  const { summarise } = await finishedGame(t);
  const calls = model(t, async () => { await new Promise(resolve => setTimeout(resolve, 300)); return reply(); });
  const results = await Promise.all([summarise({ body: { regenerate: true } }), summarise({ body: { regenerate: true } })]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal(calls.length, 1);
  // The lock is released afterwards, so a later request works.
  assert.equal((await summarise({ body: { regenerate: true } })).status, 200);
});

test('buildSummaryInput gives counts and the correct option letter only', () => {
  const { buildSummaryInput } = require('../src/services/weakSpots');
  const rows = [{ id: 9, question_order: 3, question_text: 'Why?', options: ['a', 'b', 'c', 'd'], correct_option_index: 2, answered: 4, correct: 1,
    average_time_ms: 1200, c0: 1, c1: 1, c2: 1, c3: 1 }];
  assert.deepEqual(buildSummaryInput(rows), { questions: [{ number: 4, text: 'Why?', answered: 4, correct: 1, optionCounts: [1, 1, 1, 1], correctOption: 'C' }] });
});

test('after 20 summaries in a day a new one is refused, but a stored one is still shown', { skip }, async t => {
  const { summarise } = await finishedGame(t);
  const calls = model(t);
  assert.equal((await summarise()).status, 200);
  const key = `${process.env.AI_QUOTA_PREFIX}:${new Date().toISOString().slice(0, 10)}:summary:1`;
  await redis.set(key, 20, 'EX', 60);
  t.after(() => redis.del(key));
  const refused = await summarise({ body: { regenerate: true } });
  assert.equal(refused.status, 429);
  assert.match((await refused.json()).error, /20 class summaries/);
  assert.equal((await summarise()).status, 200, 'the stored summary costs nothing');
  assert.equal(calls.length, 1);
});
