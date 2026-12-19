const assert = require('node:assert/strict');
const { test } = require('node:test');
const { skip: noDatabase } = require('./gameHarness.cjs');
const { setupApi } = require('./builderApi.cjs');
const { redis } = require('../src/config/redis');
test.after(() => require('../src/config/generationQueue').closeGeneration());
const skip = noDatabase || !process.env.QUIZ_TEST_REDIS_PORT;
process.env.GENERATION_QUEUE_PREFIX = 'quota-' + Math.random().toString(36).slice(2);

// Every signed-in teacher gets a daily allowance of AI work, so one account cannot spend the whole provider budget.
async function api(t) {
  const setup = await setupApi(t);
  const { groq } = require('../src/config/groq');
  t.mock.method(groq.chat.completions, 'create', async () => ({ choices: [{ message: { content: JSON.stringify(
    { question_text: 'New?', options: ['w', 'x', 'y', 'z'], correct_option_index: 0, explanation: 'Because.' }) } }] }));
  const user = 500_000 + Math.floor(Math.random() * 400_000); // a fresh account on every run
  // Each request from its own address, so the per-address limits do not get in the way of the per-account one.
  let address = 0;
  const call = async (method, path, body) => {
    const res = await fetch(setup.root + path, { method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.9.${address >> 8}.${address++ & 255}`, ...setup.auth(user) } });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { ...setup, call, user };
}
const rewrite = { topic: 'Space', difficulty: 'easy', question: { question_text: 'Old?', options: ['a', 'b', 'c', 'd'], correct_option_index: 0 } };

test('a teacher can rewrite 40 questions a day, then is told when it comes back', { skip }, async t => {
  const { call } = await api(t);
  for (let i = 0; i < 40; i++) assert.equal((await call('POST', '/api/quizzes/regenerate-question', rewrite)).status, 200, `rewrite ${i + 1}`);
  const refused = await call('POST', '/api/quizzes/regenerate-question', rewrite);
  assert.equal(refused.status, 429);
  assert.match(refused.body.error, /40 .*today/);
  assert.match(refused.body.error, /midnight UTC/);
});

test('a teacher can start 20 quizzes a day, counting topic and material together, and a refused request costs nothing', { skip }, async t => {
  const { call } = await api(t);
  const { generationQueue } = require('../src/config/generationQueue');
  t.after(() => generationQueue().obliterate({ force: true }));
  assert.equal((await call('POST', '/api/quizzes/generate', { topic: '', difficulty: 'easy' })).status, 400);
  for (let i = 0; i < 20; i++) {
    const res = await call('POST', '/api/quizzes/generate', { topic: `Topic ${i}`, difficulty: 'easy', numQuestions: 3 });
    assert.equal(res.status, 202, `quiz ${i + 1}: ${JSON.stringify(res.body)}`);
  }
  assert.equal((await call('POST', '/api/quizzes/generate', { topic: 'Topic 19', difficulty: 'easy', numQuestions: 3 })).status, 409, 'the same request again is not a new quiz');
  const refused = await call('POST', '/api/quizzes/generate', { topic: 'One more', difficulty: 'easy', numQuestions: 3 });
  assert.equal(refused.status, 429);
  const usage = await call('GET', '/api/usage');
  assert.deepEqual(usage.body.quiz, { used: 20, limit: 20 });
  assert.deepEqual(usage.body.rewrite, { used: 0, limit: 40 });
});

test('the whole site stops at its own daily limit, whoever asks', { skip }, async t => {
  const { call, user } = await api(t);
  const { siteKey } = require('../src/services/aiQuota');
  await redis.set(siteKey(), 10_000, 'EX', 60);
  t.after(() => redis.del(siteKey()));
  const refused = await call('POST', '/api/quizzes/regenerate-question', rewrite);
  assert.equal(refused.status, 429);
  assert.match(refused.body.error, /everyone/i);
  assert.equal((await call('GET', '/api/usage')).body.rewrite.used, 0, `user ${user} was not charged`);
});

test('without Redis the AI still works: a counting failure never blocks a teacher', { skip }, async t => {
  const { call } = await api(t);
  t.mock.method(redis, 'eval', async () => { throw new Error('redis is down'); });
  t.mock.method(console, 'error', () => {});
  assert.equal((await call('POST', '/api/quizzes/regenerate-question', rewrite)).status, 200);
});

test('a rewrite the AI could not write is not counted', { skip }, async t => {
  const { call } = await api(t);
  const { groq } = require('../src/config/groq');
  groq.chat.completions.create.mock.mockImplementation(async () => { throw new Error('provider down'); });
  t.mock.method(console, 'error', () => {});
  assert.equal((await call('POST', '/api/quizzes/regenerate-question', rewrite)).status, 502);
  assert.equal((await call('GET', '/api/usage')).body.rewrite.used, 0);
});
