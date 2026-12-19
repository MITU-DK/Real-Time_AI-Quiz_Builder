const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { once } = require('node:events');
const jwt = require('jsonwebtoken');

// Needs a disposable Redis: set QUIZ_TEST_REDIS_PORT and REDIS_PORT to the same port.
const skip = !process.env.QUIZ_TEST_REDIS_PORT;
process.env.GENERATION_BACKOFF_MS = '20';
process.env.GENERATION_QUEUE_PREFIX = 'qa-' + Math.random().toString(36).slice(2);
process.env.JWT_SECRET = 'generation-test-secret-generation-test-secret';

const queue = require('../src/config/generationQueue');
const { startGenerationWorker } = require('../src/services/generationWorker');
const { redis } = require('../src/config/redis');

// Host IDs differ on every run, so a lock left behind by an earlier run in a reused Redis cannot interfere.
const BASE = 1_000_000 + Math.floor(Math.random() * 1_000_000);
const DRAFT = { quiz_title: 'T', quiz_difficulty: 'easy', time_limit_seconds: 10, points: 100, questions: [] };
const request = hostId => ({ hostId: BASE + hostId, topic: 'Space', difficulty: 'easy', numQuestions: 3 });
const until = async (predicate, ms = 8000) => {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('timed out waiting for condition');
    await new Promise(resolve => setTimeout(resolve, 25));
  }
};
const finished = (jobId, hostId) =>
  until(async () => { const job = await queue.getJobForHost(jobId, hostId); return job && ['done', 'failed'].includes(job.status) ? job : null; });

async function withWorker(t, generate, options = {}) {
  const worker = startGenerationWorker(generate, options);
  t.after(() => worker.close());
  await worker.waitUntilReady();
  return worker;
}

test('a successful job ends done with the draft', { skip }, async t => {
  await withWorker(t, async () => DRAFT);
  const { jobId } = await queue.enqueueGeneration(request(101));
  const job = await finished(jobId, BASE + 101);
  assert.equal(job.status, 'done');
  assert.deepEqual(job.draft, DRAFT);
});

test('a provider failure that succeeds on retry ends done', { skip }, async t => {
  let calls = 0;
  await withWorker(t, async () => { if (++calls < 2) throw new Error('provider hiccup'); return DRAFT; });
  const { jobId } = await queue.enqueueGeneration(request(102));
  assert.equal((await finished(jobId, BASE + 102)).status, 'done');
  assert.equal(calls, 2);
});

test('a permanent failure ends failed after three attempts without leaking the provider message', { skip }, async t => {
  let calls = 0;
  await withWorker(t, async () => { calls++; throw new Error('secret upstream detail sk-123'); });
  const { jobId } = await queue.enqueueGeneration(request(103));
  const job = await finished(jobId, BASE + 103);
  assert.equal(job.status, 'failed');
  assert.equal(calls, 3);
  assert.ok(job.error && !job.error.includes('sk-123') && !job.error.includes('upstream'));
});

test('a provider call that hangs is cut by the attempt timeout', { skip }, async t => {
  let calls = 0;
  await withWorker(t, () => { calls++; return new Promise(() => {}); }, { timeoutMs: 100 });
  const { jobId } = await queue.enqueueGeneration(request(104));
  assert.equal((await finished(jobId, BASE + 104)).status, 'failed');
  assert.equal(calls, 3);
});

test('another host cannot see a job', { skip }, async t => {
  await withWorker(t, async () => DRAFT);
  const { jobId } = await queue.enqueueGeneration(request(105));
  assert.equal(await queue.getJobForHost(jobId, BASE + 999), null);
  assert.equal(await queue.getJobForHost('does-not-exist', BASE + 105), null);
  await finished(jobId, BASE + 105);
});

test('a host has at most one active job, and can start another after it finishes', { skip }, async t => {
  const first = await queue.enqueueGeneration(request(106)); // no worker yet, so it stays queued
  const second = await queue.enqueueGeneration(request(106));
  assert.equal(second.busy, true);
  assert.equal(second.jobId, first.jobId);
  assert.equal((await queue.getJobForHost(first.jobId, BASE + 106)).status, 'queued');
  await withWorker(t, async () => DRAFT); // jobs enqueued before the worker started now run
  assert.equal((await finished(first.jobId, BASE + 106)).status, 'done');
  const third = await until(async () => { const r = await queue.enqueueGeneration(request(106)); return r.busy ? null : r; });
  assert.ok(third.jobId && third.jobId !== first.jobId);
  await finished(third.jobId, BASE + 106);
});

// Cancel on the page only stops waiting. Asking for another topic next must not bring back the quiz about the first one.
test('a different request takes over from the one still waiting, and gets its own quiz', { skip }, async t => {
  const first = await queue.enqueueGeneration(request(108));
  const second = await queue.enqueueGeneration({ ...request(108), topic: 'Volcanoes' });
  assert.ok(!second.busy && second.jobId !== first.jobId);
  const again = await queue.enqueueGeneration({ ...request(108), topic: 'Volcanoes' });
  assert.deepEqual([again.busy, again.jobId], [true, second.jobId], 'the same request twice is still one job');
  const asked = [];
  await withWorker(t, async topic => { asked.push(topic); return { ...DRAFT, quiz_title: topic }; });
  assert.equal((await finished(second.jobId, BASE + 108)).draft.quiz_title, 'Volcanoes');
  assert.deepEqual(asked, ['Volcanoes'], 'the abandoned request costs no AI call');
});

test('finished jobs are kept for one hour', { skip }, async () => {
  const job = await queue.generationQueue().getJob((await queue.enqueueGeneration(request(107))).jobId);
  assert.equal(job.opts.removeOnComplete.age, 3600);
  assert.equal(job.opts.removeOnFail.age, 3600);
  assert.equal(job.opts.attempts, 3);
});

test('HTTP: invalid body is 400, valid is 202, another host gets 404, a repeat is 409', { skip }, async t => {
  const app = require('../src/app').default;
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const token = userId => jwt.sign({ userId, email: `u${userId}@example.test` }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
  const call = (path, userId, body) => fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token(userId)}` },
    body: body ? JSON.stringify(body) : undefined,
  });

  assert.equal((await call('/quizzes/generate', BASE + 201, { topic: '', difficulty: 'easy' })).status, 400);
  const accepted = await call('/quizzes/generate', BASE + 201, { topic: 'Space', difficulty: 'easy', numQuestions: 3 });
  assert.equal(accepted.status, 202);
  const { jobId } = await accepted.json();
  assert.ok(jobId);
  const repeat = await call('/quizzes/generate', BASE + 201, { topic: 'Space', difficulty: 'easy', numQuestions: 3 });
  assert.equal(repeat.status, 409);
  assert.equal((await repeat.json()).jobId, jobId);
  assert.equal((await call(`/jobs/${jobId}`, BASE + 202)).status, 404);
  const own = await call(`/jobs/${jobId}`, BASE + 201);
  assert.equal(own.status, 200);
  assert.equal((await own.json()).status, 'queued');
});

test('a job that finishes while its status is being read is never reported done without its draft', { skip }, async t => {
  const hostId = BASE + 301;
  const stale = { data: { hostId }, returnvalue: undefined, getState: async () => 'completed' };
  const finishedJob = { data: { hostId }, returnvalue: DRAFT };
  const lookups = [stale, finishedJob];
  t.mock.method(queue.generationQueue(), 'getJob', async () => lookups.shift());
  const view = await queue.getJobForHost('job-1', hostId);
  assert.equal(view.status, 'done');
  assert.deepEqual(view.draft, DRAFT);
});

after(async () => { await queue.closeGeneration(); redis.disconnect(); });
