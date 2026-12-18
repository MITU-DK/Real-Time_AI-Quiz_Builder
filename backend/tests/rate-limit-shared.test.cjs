const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const express = require('express');
const { once } = require('node:events');

// Needs a disposable Redis: set QUIZ_TEST_REDIS_PORT and REDIS_PORT to the same port.
const skip = !process.env.QUIZ_TEST_REDIS_PORT;

const { redis } = require('../src/config/redis');
const limiterModule = require.resolve('../src/middleware/rateLimiter');

// Loading the limiter module twice, with its cache entry purged in between, gives two copies that hold
// separate in-process state, exactly like two backend instances would.
function loadLimiters() {
  const saved = process.env.RATE_LIMIT_STORE;
  process.env.RATE_LIMIT_STORE = 'redis';
  delete require.cache[limiterModule];
  const copy = require('../src/middleware/rateLimiter');
  delete require.cache[limiterModule];
  if (saved === undefined) delete process.env.RATE_LIMIT_STORE; else process.env.RATE_LIMIT_STORE = saved;
  return copy;
}

async function appWith(t, limiter) {
  const app = express();
  app.use(express.json());
  app.post('/login', limiter, (_req, res) => res.status(401).json({ error: 'bad credentials' }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/login`;
  return email => fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'x' }),
  }).then(response => response.status);
}

async function clearCounters() {
  const keys = await redis.keys('rl:*');
  if (keys.length) await redis.del(...keys);
}

test('limits are shared between two server processes', { skip }, async t => {
  t.after(clearCounters);
  const attemptOnA = await appWith(t, loadLimiters().loginAccountLimiter);
  const attemptOnB = await appWith(t, loadLimiters().loginAccountLimiter);
  const email = 'shared@example.test';

  const first = [];
  for (let i = 0; i < 6; i++) first.push(await attemptOnA(email));
  for (let i = 0; i < 4; i++) first.push(await attemptOnB(email));
  assert.deepEqual(first, Array(10).fill(401), 'ten failed attempts split across both servers are all answered');
  assert.equal(await attemptOnB(email), 429, 'the eleventh attempt is limited on whichever server receives it');
  assert.equal(await attemptOnA(email), 429, 'and on the other server too');
  assert.equal(await attemptOnA('someone-else@example.test'), 401, 'another account is not affected');
});

test('a Redis failure lets the request through instead of failing it', { skip }, async t => {
  t.after(clearCounters);
  const attempt = await appWith(t, loadLimiters().loginAccountLimiter);
  const call = t.mock.method(redis, 'call', async () => { throw new Error('redis is down'); });
  assert.equal(await attempt('outage@example.test'), 401);
  assert.ok(call.mock.callCount() > 0, 'the limiter did try to use Redis');
});

after(() => { redis.disconnect(); });
