const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { once } = require('node:events');
const { makePdf } = require('./pdfFixtures.cjs');

// Needs a disposable Redis: set QUIZ_TEST_REDIS_PORT and REDIS_PORT to the same port.
const skip = !process.env.QUIZ_TEST_REDIS_PORT;
process.env.GENERATION_BACKOFF_MS = '20';
process.env.GENERATION_QUEUE_PREFIX = 'qa-' + Math.random().toString(36).slice(2);

const queue = require('../src/config/generationQueue');
const { startGenerationWorker } = require('../src/services/generationWorker');
const { redis } = require('../src/config/redis');
const { signToken } = require('../src/controllers/auth/utils');

const BASE = 2_000_000 + Math.floor(Math.random() * 1_000_000);
const DRAFT = { quiz_title: 'T', quiz_difficulty: 'easy', time_limit_seconds: 10, points: 100, questions: [] };
const PASSAGE = 'The mitochondria is the organelle that produces most of the cell energy as ATP. '.repeat(3).trim();

let nextHost = 0;
let nextIp = 0;
const newHost = () => ({ id: BASE + ++nextHost });
const auth = (host) => ({ Authorization: 'Bearer ' + signToken(host.id, `h${host.id}@example.test`) });

async function serve(t) {
  const app = require('../src/app').default;
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

// A different forwarded address per request keeps the generation rate limit (5 per 5 minutes) out of these tests.
const post = (root, host, fields, file) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
  if (file) form.append(file.field ?? 'file', new Blob([file.data]), file.name);
  return fetch(root + '/api/quizzes/generate-from-material', {
    method: 'POST', body: form,
    headers: { ...(host ? auth(host) : {}), 'X-Forwarded-For': `10.9.${Math.floor(++nextIp / 250)}.${nextIp % 250}` },
  });
};
const options = { difficulty: 'easy', numQuestions: 3 };
const until = async (predicate, ms = 8000) => {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('timed out waiting for condition');
    await new Promise(resolve => setTimeout(resolve, 25));
  }
};
const finished = (jobId, host) =>
  until(async () => { const job = await queue.getJobForHost(jobId, host.id); return job && ['done', 'failed'].includes(job.status) ? job : null; });
const queued = async (host) => redis.get(`gen:active:${host.id}`);

// Runs jobs with a recording fake in place of the AI provider.
async function withWorker(t, fail = false) {
  const seen = [];
  const worker = startGenerationWorker(async () => DRAFT, {
    generateFromMaterial: async (material, difficulty, count) => {
      seen.push({ material, difficulty, count });
      if (fail) throw new Error('provider down');
      return DRAFT;
    },
  });
  t.after(() => worker.close());
  await worker.waitUntilReady();
  return seen;
}

test('an uploaded text file is queued, generated from its cleaned text, and then forgotten', { skip }, async t => {
  const root = await serve(t); const seen = await withWorker(t); const host = newHost();
  const res = await post(root, host, options, { name: 'notes.txt', data: `  ${PASSAGE}\r\n\r\n\r\n\r\nSecond paragraph.  ` });
  assert.equal(res.status, 202);
  const body = await res.json();
  assert.deepEqual(Object.keys(body), ['jobId']);
  assert.equal((await finished(body.jobId, host)).status, 'done');
  assert.deepEqual(seen.map(s => [s.difficulty, s.count]), [['easy', 3]]);
  assert.equal(seen[0].material, `${PASSAGE}\n\nSecond paragraph.`);
  const stored = await queue.generationQueue().getJob(body.jobId);
  assert.equal(stored.data.material, undefined, 'the material is not kept in Redis after the job');
  assert.equal(stored.data.hostId, host.id);
});

test('pasted text is accepted the same way', { skip }, async t => {
  const root = await serve(t); const seen = await withWorker(t); const host = newHost();
  const res = await post(root, host, { ...options, text: PASSAGE });
  assert.equal(res.status, 202);
  assert.equal((await finished((await res.json()).jobId, host)).status, 'done');
  assert.equal(seen[0].material, PASSAGE);
});

test('a real PDF upload is read and queued', { skip }, async t => {
  const root = await serve(t); const seen = await withWorker(t); const host = newHost();
  const res = await post(root, host, options, { name: 'bio.pdf', data: makePdf([[PASSAGE.slice(0, 80)], [PASSAGE.slice(80)]]) });
  assert.equal(res.status, 202);
  await finished((await res.json()).jobId, host);
  assert.match(seen[0].material, /mitochondria is the organelle/);
});

test('a file over 5 MB is refused with 413 and nothing is queued', { skip }, async t => {
  const root = await serve(t); const host = newHost();
  const res = await post(root, host, options, { name: 'big.txt', data: Buffer.alloc(5 * 1024 * 1024 + 1024, 'a') });
  assert.equal(res.status, 413);
  assert.match((await res.json()).error, /5 MB/);
  assert.equal(await queued(host), null);
});

test('a scanned PDF and a PDF over 30 pages get a clear 422 and nothing is queued', { skip }, async t => {
  const root = await serve(t); const host = newHost();
  const scan = await post(root, host, options, { name: 'scan.pdf', data: makePdf([[], []]) });
  assert.equal(scan.status, 422);
  assert.match((await scan.json()).error, /scanned/i);
  const long = await post(root, host, options, { name: 'long.pdf', data: makePdf(Array.from({ length: 31 }, () => ['page text here'])) });
  assert.equal(long.status, 422);
  assert.match((await long.json()).error, /31 pages/);
  assert.equal(await queued(host), null);
});

test('files that are not PDFs or text are refused with 422', { skip }, async t => {
  const root = await serve(t); const host = newHost();
  for (const [name, data] of [['x.pdf', 'plain text named pdf'], ['x.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2])], ['x.pdf', '%PDF-1.4 damaged']]) {
    const res = await post(root, host, options, { name, data });
    assert.equal(res.status, 422, name);
  }
  assert.equal(await queued(host), null);
});

test('missing, empty, too short, too long and doubled material are refused', { skip }, async t => {
  const root = await serve(t); const host = newHost();
  assert.equal((await post(root, host, options)).status, 400);                                                         // nothing sent
  assert.equal((await post(root, host, { ...options, text: PASSAGE }, { name: 'a.txt', data: PASSAGE })).status, 400); // both
  assert.equal((await post(root, host, { ...options, text: '   ' })).status, 422);
  assert.equal((await post(root, host, { ...options, text: 'too short' })).status, 422);
  const long = await post(root, host, { ...options, text: 'word '.repeat(25_000) });
  assert.equal(long.status, 422);
  assert.match((await long.json()).error, /limit/);
  assert.equal(await queued(host), null);
});

test('bad difficulty, bad question counts and a wrong file field are 400', { skip }, async t => {
  const root = await serve(t); const host = newHost();
  assert.equal((await post(root, host, { ...options, difficulty: 'impossible', text: PASSAGE })).status, 400);
  for (const numQuestions of ['0', '21', 'abc', '2.5', '']) {
    assert.equal((await post(root, host, { ...options, numQuestions, text: PASSAGE })).status, 400, numQuestions);
  }
  assert.equal((await post(root, host, options, { field: 'upload', name: 'a.txt', data: PASSAGE })).status, 400);
  const json = await fetch(root + '/api/quizzes/generate-from-material', {
    method: 'POST', headers: { ...auth(host), 'Content-Type': 'application/json', 'X-Forwarded-For': '10.8.0.1' },
    body: JSON.stringify({ ...options, text: PASSAGE }),
  });
  assert.equal(json.status, 400);
  assert.equal(await queued(host), null);
});

test('without a login nothing is accepted', { skip }, async t => {
  const root = await serve(t);
  assert.equal((await post(root, null, { ...options, text: PASSAGE })).status, 401);
});

test('a second request while one is running gets 409 with the running job', { skip }, async t => {
  const root = await serve(t); const host = newHost();
  const first = await post(root, host, { ...options, text: PASSAGE });
  assert.equal(first.status, 202);
  const { jobId } = await first.json();
  const second = await post(root, host, { ...options, text: PASSAGE });
  assert.equal(second.status, 409);
  assert.equal((await second.json()).jobId, jobId);
  await (await queue.generationQueue().getJob(jobId)).remove();
  await queue.releaseGenerationLock(host.id, jobId);
});

test('after the last failed attempt the material is gone from the job too', { skip }, async t => {
  const root = await serve(t); const seen = await withWorker(t, true); const host = newHost();
  const res = await post(root, host, { ...options, text: PASSAGE });
  const { jobId } = await res.json();
  const job = await finished(jobId, host);
  assert.equal(job.status, 'failed');
  assert.equal(seen.length, 3, 'all three attempts still received the material');
  const stored = await queue.generationQueue().getJob(jobId);
  assert.equal(stored.data.material, undefined);
  assert.ok(!JSON.stringify(job).includes('mitochondria'));
});

after(async () => { await queue.closeGeneration(); redis.disconnect(); });
