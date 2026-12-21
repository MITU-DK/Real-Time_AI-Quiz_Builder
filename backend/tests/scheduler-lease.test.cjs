const assert = require('node:assert/strict');
const { fakeNamespace } = require('./gameHarness.cjs');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// Set QUIZ_TEST_DATABASE_URL to a disposable PostgreSQL database to run these integration tests.
const skip = !process.env.QUIZ_TEST_DATABASE_URL;

async function setup(t) {
  const { Pool } = require('pg');
  const schema = 'quiz_test_' + randomUUID().replaceAll('-', '');
  const db = new Pool({ connectionString: process.env.QUIZ_TEST_DATABASE_URL, options: '-c search_path=' + schema });
  await db.query('CREATE SCHEMA ' + schema);
  t.after(async () => { try { await db.query('DROP SCHEMA ' + schema + ' CASCADE'); } finally { await db.end(); } });
  const dir = path.join(__dirname, '../src/db/migrations');
  for (const file of ['init.sql', ...fs.readdirSync(dir).filter(n => n.endsWith('.sql') && n !== 'init.sql').sort()]) {
    await db.query(fs.readFileSync(path.join(dir, file), 'utf8'));
  }
  await db.query(`
    INSERT INTO users(email,password_hash,display_name) VALUES ('t@example.test','x','Host');
    INSERT INTO quizzes(host_id,title,topic,difficulty) VALUES (1,'Quiz','Topic','easy');
    INSERT INTO questions(quiz_id,question_text,options,correct_option_index,question_order) VALUES
      (1,'Q1','["A","B","C","D"]',0,0),(1,'Q2','["A","B","C","D"]',1,1);`);
  const pool = require('../src/db/pool').default;
  const { redis } = require('../src/config/redis');
  const queryMock = t.mock.method(pool, 'query', (...args) => db.query(...args));
  t.mock.method(pool, 'connect', () => db.connect());
  t.mock.method(redis, 'del', async () => 0);
  t.mock.method(redis, 'zrem', async () => 0);
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  t.after(() => redis.disconnect());

  const events = [];
  const namespaceFor = instance => fakeNamespace(pin => ({ emit: event => events.push({ instance, pin, event }) }));
  let pinCounter = 100000;
  const addSessions = async (count, { phase, ...extra }) => {
    const pins = [];
    for (let i = 0; i < count; i++) {
      const pin = String(pinCounter++);
      pins.push(pin);
      await db.query(
        `INSERT INTO game_sessions(quiz_id,host_id,pin,status,phase,due_at,claimed_by,claim_until)
         VALUES (1,1,$1,$2,$3, now() - interval '1 second', $4, ${extra.claimUntilSql ?? 'NULL'})`,
        [pin, phase === 'final' ? 'game_finished' : 'in_progress', phase, extra.claimedBy ?? null]);
    }
    return pins;
  };
  return { db, events, namespaceFor, addSessions, queryMock };
}

test('two schedulers process each due session once', { skip }, async t => {
  const { db, events, namespaceFor, addSessions } = await setup(t);
  const { runDueTransitions } = require('../src/services/scheduler.service');

  for (const [idA, idB] of [['A', 'B'], ['same', 'same']]) {
    events.length = 0;
    await db.query('DELETE FROM game_sessions');
    await addSessions(6, { phase: 'final' });
    await Promise.all([
      runDueTransitions(namespaceFor('A'), { instanceId: idA }),
      runDueTransitions(namespaceFor('B'), { instanceId: idB }),
    ]);
    assert.equal(events.filter(e => e.event === 'game_over').length, 6, `${idA}/${idB}: one game_over per session`);
    const left = await db.query('SELECT claimed_by, claim_until FROM game_sessions WHERE claimed_by IS NOT NULL OR claim_until IS NOT NULL');
    assert.equal(left.rowCount, 0, 'no claim is left behind');
  }
});

test('a live lease is respected and an expired lease is taken over', { skip }, async t => {
  const { db, events, namespaceFor, addSessions } = await setup(t);
  const { runDueTransitions } = require('../src/services/scheduler.service');
  const [pin] = await addSessions(1, { phase: 'countdown', claimedBy: 'dead', claimUntilSql: "now() + interval '1 minute'" });

  await runDueTransitions(namespaceFor('B'), { instanceId: 'B' });
  assert.equal(events.length, 0, 'a live lease blocks other instances');
  assert.deepEqual((await db.query('SELECT claimed_by, phase FROM game_sessions WHERE pin = $1', [pin])).rows[0],
    { claimed_by: 'dead', phase: 'countdown' });

  await db.query("UPDATE game_sessions SET claim_until = now() - interval '1 second' WHERE pin = $1", [pin]);
  await runDueTransitions(namespaceFor('B'), { instanceId: 'B' });
  assert.deepEqual(events.map(e => [e.instance, e.pin, e.event]), [['B', pin, 'question_start']]);
});

test('the claim is released after a transition', { skip }, async t => {
  const { db, namespaceFor, addSessions } = await setup(t);
  const { runDueTransitions } = require('../src/services/scheduler.service');
  const [pin] = await addSessions(1, { phase: 'countdown' });
  await runDueTransitions(namespaceFor('A'), { instanceId: 'A' });
  const row = (await db.query('SELECT phase, claimed_by, claim_until FROM game_sessions WHERE pin = $1', [pin])).rows[0];
  assert.deepEqual(row, { phase: 'question', claimed_by: null, claim_until: null });
});

test('a failed transition releases the claim so the retry runs immediately', { skip }, async t => {
  const { db, events, namespaceFor, addSessions, queryMock } = await setup(t);
  const { runDueTransitions } = require('../src/services/scheduler.service');
  const [pin] = await addSessions(1, { phase: 'countdown' });
  let failed = false;
  queryMock.mock.mockImplementation((...args) => {
    if (!failed && String(args[0]).includes("SET phase = 'question'")) { failed = true; return Promise.reject(new Error('boom')); }
    return db.query(...args);
  });

  await runDueTransitions(namespaceFor('A'), { instanceId: 'A' });
  assert.equal(events.length, 0);
  assert.equal((await db.query('SELECT claimed_by FROM game_sessions WHERE pin = $1', [pin])).rows[0].claimed_by, null);

  await runDueTransitions(namespaceFor('A'), { instanceId: 'A' });
  assert.deepEqual(events.map(e => e.event), ['question_start']);
});

test('an expired lease cannot cause a duplicate question', { skip }, async t => {
  const { events, namespaceFor, addSessions } = await setup(t);
  const { runDueTransitions } = require('../src/services/scheduler.service');
  const pins = await addSessions(10, { phase: 'countdown' });
  await Promise.all([
    runDueTransitions(namespaceFor('A'), { instanceId: 'A', leaseMs: 1 }),
    runDueTransitions(namespaceFor('B'), { instanceId: 'B', leaseMs: 1 }),
  ]);
  const starts = events.filter(e => e.event === 'question_start');
  assert.equal(starts.length, 10);
  assert.deepEqual([...new Set(starts.map(e => e.pin))].sort(), [...pins].sort());
});
