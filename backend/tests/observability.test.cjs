const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fakeNamespace } = require('./gameHarness.cjs');

test('log lines are structured JSON and omit participant data and driver row values', t => {
  const { logger } = require('../src/services/logger');
  const lines = [];
  t.mock.method(console, 'log', line => lines.push(line));
  t.mock.method(console, 'error', line => lines.push(line));
  const dbError = Object.assign(new Error('duplicate key value violates unique constraint "participants_session_id_nickname_key"'),
    { code: '23505', constraint: 'participants_session_id_nickname_key', detail: 'Key (nickname)=(Alice Smith) already exists.' });
  logger.info('player_joined', { sessionId: 7, participantId: 3, nickname: 'Alice Smith', pin: '123456', selectedOptionIndex: 2, resumeToken: 'secret' });
  logger.error('join_room_failed', { err: dbError });
  const text = lines.join('\n');
  for (const secret of ['Alice Smith', '123456', 'secret', 'selectedOptionIndex', 'Key (nickname)']) {
    assert.ok(!text.includes(secret), `leaked ${secret}`);
  }
  const [joined, failed] = lines.map(line => JSON.parse(line));
  assert.deepEqual({ event: joined.event, sessionId: joined.sessionId, participantId: joined.participantId },
    { event: 'player_joined', sessionId: 7, participantId: 3 });
  assert.equal(failed.level, 'error');
  assert.equal(failed.err.code, '23505');
  assert.equal(failed.err.constraint, 'participants_session_id_nickname_key');
  assert.match(joined.ts, /^\d{4}-\d{2}-\d{2}T/);
});

test('a session that keeps failing is counted, retried and reported as stalled without per-tick log spam', async t => {
  const pool = require('../src/db/pool').default;
  const { runDueTransitions } = require('../src/services/scheduler.service');
  const { snapshot, resetMetrics } = require('../src/services/metrics');
  resetMetrics();
  const lines = [];
  t.mock.method(console, 'log', line => lines.push(line));
  t.mock.method(console, 'error', line => lines.push(line));
  t.mock.method(pool, 'query', async () => ({ rows: [{ id: 9, pin: '654321', phase: 'question', current_question_index: 1, late_ms: 12 }] }));
  t.mock.method(pool, 'connect', async () => { throw new Error('connection refused'); });

  for (let i = 0; i < 60; i++) await runDueTransitions(fakeNamespace(() => ({ emit() {} })));

  const { counters, gauges } = snapshot();
  assert.equal(counters['scheduler.transition_failures'], 60);
  assert.equal(counters['scheduler.transition_retries'], 59);
  assert.equal(gauges['scheduler.stalled_sessions'], 1);
  const events = lines.map(line => JSON.parse(line));
  assert.ok(events.length <= 8, `expected sparse logging, saw ${events.length} lines`);
  assert.deepEqual(events.map(e => e.attempt).slice(0, 4), [1, 2, 4, 8]);
  assert.equal(events.at(-1).event, 'transition_stalled');
  assert.deepEqual([events[0].sessionId, events[0].phase, events[0].questionIndex], [9, 'question', 1]);
  assert.ok(!lines.join('\n').includes('654321'), 'the PIN is not logged');
});

test('a successful transition records lateness and duration', async t => {
  const pool = require('../src/db/pool').default;
  const { runDueTransitions } = require('../src/services/scheduler.service');
  const { snapshot, resetMetrics } = require('../src/services/metrics');
  resetMetrics();
  let calls = 0;
  t.mock.method(pool, 'query', async () => {
    calls++;
    return calls === 1 ? { rows: [{ id: 4, pin: '111111', phase: 'countdown', current_question_index: 0, late_ms: 40 }] } :
      { rows: [{ question_text: 'Q', options: [], players: 0, due_at: new Date() }] };          // the question that starts
  });
  await runDueTransitions(fakeNamespace(() => ({ emit() {} })));
  const { counters, timings } = snapshot();
  assert.equal(counters['scheduler.transitions.countdown'], 1);
  assert.equal(timings['scheduler.lateness_ms'].maxMs, 40);
  assert.equal(timings['scheduler.transition_ms'].count, 1);
});

test('the metrics endpoint is off without a token and private with one', async t => {
  const app = require('../src/app').default;
  const server = app.listen(0, '127.0.0.1');
  await require('node:events').once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = 'http://127.0.0.1:' + server.address().port;
  const saved = process.env.METRICS_TOKEN;
  t.after(() => { if (saved === undefined) delete process.env.METRICS_TOKEN; else process.env.METRICS_TOKEN = saved; });
  delete process.env.METRICS_TOKEN;
  assert.equal((await fetch(root + '/metrics')).status, 404);
  process.env.METRICS_TOKEN = 'metrics-secret';
  assert.equal((await fetch(root + '/metrics')).status, 401);
  const ok = await fetch(root + '/metrics', { headers: { Authorization: 'Bearer metrics-secret' } });
  assert.equal(ok.status, 200);
  assert.ok('counters' in await ok.json());
});

test('every log line carries the instance ID', t => {
  const { logger } = require('../src/services/logger');
  const { INSTANCE_ID } = require('../src/config/instance');
  const lines = [];
  t.mock.method(console, 'log', line => lines.push(line));
  logger.info('probe');
  assert.equal(JSON.parse(lines[0]).instance, INSTANCE_ID);
});

test('the instance ID comes from the environment and the lease length is validated', t => {
  const saved = { id: process.env.INSTANCE_ID, lease: process.env.SCHEDULER_LEASE_MS };
  t.after(() => {
    for (const [key, value] of [['INSTANCE_ID', saved.id], ['SCHEDULER_LEASE_MS', saved.lease]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    delete require.cache[require.resolve('../src/config/instance')];
  });
  const load = () => { delete require.cache[require.resolve('../src/config/instance')]; return require('../src/config/instance'); };
  delete process.env.INSTANCE_ID; delete process.env.SCHEDULER_LEASE_MS;
  assert.match(load().INSTANCE_ID, new RegExp(`-${process.pid}$`));
  assert.equal(load().SCHEDULER_LEASE_MS, 5000);
  process.env.INSTANCE_ID = ' backend-2 '; process.env.SCHEDULER_LEASE_MS = '1500';
  assert.equal(load().INSTANCE_ID, 'backend-2');
  assert.equal(load().SCHEDULER_LEASE_MS, 1500);
  for (const bad of ['0', '-5', 'abc', '1.5']) {
    process.env.SCHEDULER_LEASE_MS = bad;
    assert.equal(load().SCHEDULER_LEASE_MS, 5000, bad);
  }
});

test('/health reports the serving instance', async t => {
  const app = require('../src/app').default;
  const { INSTANCE_ID } = require('../src/config/instance');
  const server = app.listen(0, '127.0.0.1');
  await require('node:events').once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const body = await (await fetch('http://127.0.0.1:' + server.address().port + '/health')).json();
  assert.equal(body.instance, INSTANCE_ID);
  assert.equal(body.status, 'ok');
});

test('metrics render in Prometheus text format', () => {
  const m = require('../src/services/metrics');
  m.resetMetrics();
  m.increment('scheduler.transitions.countdown', 3);
  m.setGauge('scheduler.stalled_sessions', 2);
  m.observe('scheduler.lateness_ms', 10);
  m.observe('scheduler.lateness_ms', 30);
  const lines = m.prometheusText().trim().split('\n');
  assert.ok(lines.includes('# TYPE quizmat_scheduler_transitions_countdown_total counter'));
  assert.ok(lines.includes('quizmat_scheduler_transitions_countdown_total 3'));
  assert.ok(lines.includes('# TYPE quizmat_scheduler_stalled_sessions gauge'));
  assert.ok(lines.includes('quizmat_scheduler_stalled_sessions 2'));
  assert.ok(lines.includes('quizmat_scheduler_lateness_ms_count 2'));
  assert.ok(lines.includes('quizmat_scheduler_lateness_ms_sum 40'));
  assert.ok(lines.includes('quizmat_scheduler_lateness_ms_max 30'));
  for (const line of lines) assert.match(line, /^(# TYPE \w+ (counter|gauge|summary)|\w+ -?\d+(\.\d+)?)$/);
  m.resetMetrics();
});

test('the Prometheus endpoint uses the same token as /metrics', async t => {
  const app = require('../src/app').default;
  const server = app.listen(0, '127.0.0.1');
  await require('node:events').once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = 'http://127.0.0.1:' + server.address().port;
  const saved = process.env.METRICS_TOKEN;
  t.after(() => { if (saved === undefined) delete process.env.METRICS_TOKEN; else process.env.METRICS_TOKEN = saved; });
  delete process.env.METRICS_TOKEN;
  assert.equal((await fetch(root + '/metrics/prometheus')).status, 404);
  process.env.METRICS_TOKEN = 'metrics-secret';
  assert.equal((await fetch(root + '/metrics/prometheus')).status, 401);
  const ok = await fetch(root + '/metrics/prometheus', { headers: { Authorization: 'Bearer metrics-secret' } });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-type'), /^text\/plain;.*version=0\.0\.4/);
});
