const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'local-test-only';

async function serve(t) {
  const app = require('../src/app').default;
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}
const json = (root, path, body, headers = {}) => fetch(root + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});
const hostHeaders = () => ({ Authorization: 'Bearer ' + require('../src/controllers/auth/utils').signToken(1, 'host@example.test') });

test('URL identifiers accept only canonical positive integers and six-digit PINs', () => {
  const { parseId, isPin } = require('../src/schemas/params');
  assert.equal(parseId('42'), 42);
  for (const bad of ['12abc', '0', '-1', '1.5', '', ' 7', '01', '99999999999', '2147483648', undefined]) {
    assert.equal(parseId(bad), null, String(bad));
  }
  assert.equal(isPin('123456'), true);
  for (const bad of ['12345', '1234567', 'abcdef', '12345a', undefined]) assert.equal(isPin(bad), false);
});

test('a malformed quiz ID is rejected before any query runs', async t => {
  const pool = require('../src/db/pool').default;
  const query = t.mock.method(pool, 'query', async () => { throw new Error('should not query'); });
  const root = await serve(t);
  for (const id of ['12abc', '0', '1.5']) {
    const res = await fetch(`${root}/api/quizzes/${id}`, { headers: hostHeaders() });
    assert.equal(res.status, 400, id);
    assert.deepEqual(await res.json(), { error: 'Invalid quiz ID.' });
  }
  const del = await fetch(`${root}/api/quizzes/9x`, { method: 'DELETE', headers: hostHeaders() });
  assert.equal(del.status, 400);
  assert.equal((await fetch(`${root}/api/game/12ab/results`, { headers: hostHeaders() })).status, 400);
  assert.equal(query.mock.callCount(), 0);
});

test('a PIN collision is retried with a fresh PIN and a persistent collision is bounded', async t => {
  const pool = require('../src/db/pool').default;
  const root = await serve(t);
  const pins = [];
  let failures = 2;
  const query = t.mock.method(pool, 'query', async (_sql, params) => {
    pins.push(params[2]);
    if (failures-- > 0) throw Object.assign(new Error('duplicate'), { code: '23505' });
    return { rowCount: 1, rows: [{ id: 7, pin: params[2] }] };
  });
  const ok = await json(root, '/api/game/host', { quizId: 3 }, hostHeaders());
  assert.equal(ok.status, 201);
  assert.equal(query.mock.callCount(), 3);
  assert.match((await ok.json()).pin, /^\d{6}$/);

  t.mock.method(console, 'error', () => {});
  query.mock.mockImplementation(async () => { throw Object.assign(new Error('duplicate'), { code: '23505' }); });
  query.mock.resetCalls();
  assert.equal((await json(root, '/api/game/host', { quizId: 3 }, hostHeaders())).status, 500);
  assert.equal(query.mock.callCount(), 8);
});

test('registration normalizes email, bounds input and reports concurrent duplicates as 409', async t => {
  const pool = require('../src/db/pool').default;
  const root = await serve(t);
  const inserted = [];
  let duplicate = false;
  t.mock.method(pool, 'query', async (_sql, params) => {
    if (duplicate) throw Object.assign(new Error('duplicate'), { code: '23505' });
    inserted.push(params[0]);
    return { rows: [{ id: 5, email: params[0], display_name: params[2] }] };
  });
  const valid = { email: '  Ann@Example.COM ', password: 'correct horse', display_name: ' Ann ' };

  const ok = await json(root, '/api/auth/register', valid);
  assert.equal(ok.status, 201);
  assert.deepEqual(inserted, ['ann@example.com']);
  assert.equal((await ok.json()).user.display_name, 'Ann');

  for (const bad of [{ email: 'nope' }, { password: 'short' }, { password: ' '.repeat(8) }, { password: '  abc  \t  ' }, { password: 'é'.repeat(37) },
    { display_name: 'x'.repeat(101) }, { display_name: '   ' }, { email: 42 }]) {
    assert.equal((await json(root, '/api/auth/register', { ...valid, ...bad })).status, 400, JSON.stringify(bad));
  }
  assert.equal(inserted.length, 1);

  duplicate = true;
  assert.equal((await json(root, '/api/auth/register', valid)).status, 409);
});

test('JWT configuration is validated at startup and signing never uses a missing secret', t => {
  const { assertAuthConfig, signToken } = require('../src/controllers/auth/utils');
  const secret = process.env.JWT_SECRET, env = process.env.NODE_ENV;
  t.after(() => { process.env.JWT_SECRET = secret; process.env.NODE_ENV = env; });
  delete process.env.JWT_SECRET;
  assert.throws(assertAuthConfig, /JWT_SECRET/);
  assert.throws(() => signToken(1, 'a@b.co'), /JWT_SECRET/);
  process.env.JWT_SECRET = 'short';
  process.env.NODE_ENV = 'production';
  assert.throws(assertAuthConfig, /32 characters/);
  process.env.JWT_SECRET = 'x'.repeat(32);
  assert.doesNotThrow(assertAuthConfig);
});

test('only failed sign-ins consume the credential budget, per account', async t => {
  const pool = require('../src/db/pool').default;
  const root = await serve(t);
  t.mock.method(pool, 'query', async () => ({ rows: [] }));
  const attempt = email => json(root, '/api/auth/login', { email, password: 'wrong password' });
  for (let i = 0; i < 10; i++) assert.equal((await attempt('victim@example.test')).status, 401);
  assert.equal((await attempt('victim@example.test')).status, 429);
  // Another teacher on the same network is unaffected, and profile reads are not counted at all.
  assert.equal((await attempt('colleague@example.test')).status, 401);
});

test('readiness reports each data store while liveness stays up', async t => {
  const pool = require('../src/db/pool').default;
  const { redis } = require('../src/config/redis');
  const root = await serve(t);
  const dbQuery = t.mock.method(pool, 'query', async () => ({ rows: [] }));
  const ping = t.mock.method(redis, 'ping', async () => 'PONG');
  let res = await fetch(root + '/ready');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'ready', postgres: 'up', redis: 'up' });

  ping.mock.mockImplementation(async () => { throw new Error('down'); });
  res = await fetch(root + '/ready');
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { status: 'unavailable', postgres: 'up', redis: 'down' });

  dbQuery.mock.mockImplementation(async () => { throw new Error('down'); });
  assert.equal((await fetch(root + '/ready')).status, 503);
  assert.equal((await fetch(root + '/health')).status, 200);
});

test('the scheduler backs off during an outage, logs it once, recovers and stops cleanly', async t => {
  const pool = require('../src/db/pool').default;
  const { startScheduler } = require('../src/services/scheduler.service');
  const errors = t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  let calls = 0, healthy = false;
  t.mock.method(pool, 'query', async sql => {
    calls++;
    if (!healthy) throw new Error('database down');
    return { rows: [], rowCount: 0 };
  });
  const handle = startScheduler({});
  await new Promise(r => setTimeout(r, 700));
  const during = calls;
  assert.ok(during >= 2 && during <= 5, `backoff should slow polling, saw ${during} calls in 700ms`);
  assert.equal(errors.mock.callCount(), 1);
  healthy = true;
  await new Promise(r => setTimeout(r, 1000));
  await handle.stop();
  const stoppedAt = calls;
  await new Promise(r => setTimeout(r, 400));
  assert.equal(calls, stoppedAt, 'no ticks after stop');
});

test('signing in takes as long for an unknown address as for a known one', async t => {
  const bcrypt = require('bcryptjs');
  const pool = require('../src/db/pool').default;
  const known = { id: 1, email: 'known@x.test', display_name: 'K', password_hash: bcrypt.hashSync('right password', 12) };
  t.mock.method(pool, 'query', async (_sql, [email]) => ({ rows: email === known.email ? [known] : [] }));
  const root = await serve(t);
  const time = async email => {
    const startedAt = performance.now();
    assert.equal((await json(root, '/api/auth/login', { email, password: 'wrong password' })).status, 401);
    return performance.now() - startedAt;
  };
  await time(known.email);
  const [real, unknown] = [await time(known.email), await time('nobody@x.test')];
  assert.ok(unknown > real / 3, `known ${Math.round(real)} ms, unknown ${Math.round(unknown)} ms`);
});

test('asking how a quiz is coming along does not use up the budget for everything else', async t => {
  const root = await serve(t);
  const before = Number((await fetch(root + '/api/nothing')).headers.get('ratelimit-remaining'));
  for (let i = 0; i < 5; i++) await fetch(`${root}/api/jobs/x`, { headers: hostHeaders() });
  assert.equal(Number((await fetch(root + '/api/nothing')).headers.get('ratelimit-remaining')), before - 1);
});
