const assert = require('node:assert/strict');
const { test } = require('node:test');
const { skip } = require('./gameHarness.cjs');
const { heistGame } = require('./heistGame.cjs');

const total = scores => Object.values(scores).reduce((sum, n) => sum + n, 0);

test('many thefts from one player at the same moment never create, lose or overdraw points', { skip }, async t => {
  const thieves = Array.from({ length: 8 }, (_, i) => 'T' + i);
  const g = await heistGame(t, { names: ['Rich', ...thieves] });
  await g.round(Object.fromEntries(['Rich', ...thieves].map(n => [n, true])));
  for (const name of thieves) await g.open(name, 'steal');
  const before = await g.scores();
  const results = await Promise.all(thieves.map(name => g.steal(name, 'Rich')));
  const after = await g.scores();
  assert.equal(total(after), total(before));
  assert.equal(after.Rich, 0);                                         // 1000 points, 500 a theft: two succeed, the rest find nothing
  assert.deepEqual(results.map(r => r.status).sort(), [...Array(6).fill('empty'), 'open', 'open']);
});

test('players robbing each other in a circle do not deadlock', { skip }, async t => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F'];
  const g = await heistGame(t, { names });
  await g.round(Object.fromEntries(names.map(n => [n, true])));
  for (const name of names) await g.open(name, 'steal');
  const results = await Promise.all(names.map((name, i) => g.steal(name, names[(i + 1) % names.length])));
  assert.ok(results.every(r => r.status === 'open' && r.chest.stolen === 500));
  assert.equal(total(await g.scores()), 6000);
});

test('one chest used twice at the same moment robs one player once', { skip }, async t => {
  const g = await heistGame(t, { names: ['Ann', 'Bob', 'Cy', 'Di'] });
  await g.round({ Ann: true, Bob: true, Cy: true, Di: true });
  await g.open('Ann', 'steal');
  await Promise.all([g.steal('Ann', 'Bob'), g.steal('Ann', 'Cy'), g.steal('Ann', 'Bob'), g.steal('Ann', 'Cy')]);
  const after = await g.scores();
  assert.equal(after.Ann, 1500);
  assert.equal(after.Bob + after.Cy, 1500);
});

test('the end of the phase waits for a theft that is already under way', { skip }, async t => {
  const g = await heistGame(t, { questions: 1 });
  const { endHeist } = require('../src/socket/handlers/heist.handler');
  await g.round({ Ann: true, Bob: true });
  await g.open('Ann', 'steal');
  // Holding Bob's row stops the theft halfway, after it has joined the phase and before it takes anything.
  const holder = await g.db.connect();
  await holder.query('BEGIN');
  await holder.query('SELECT 1 FROM participants WHERE id = $1 FOR UPDATE', [g.players.Bob.id]);
  const waiting = async n => {
    for (let i = 0; i < 100; i++) {
      const { rows } = await g.db.query("SELECT COUNT(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()");
      if (rows[0].n >= n) return;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail('nothing is waiting');
  };
  const theft = g.steal('Ann', 'Bob');
  let end;
  try {
    await waiting(1);
    end = endHeist(g.namespace, '123456', 1, 1);
    await waiting(2);
  } finally {
    await holder.query('COMMIT');   // whatever happened, let the others go
    holder.release();
  }
  assert.equal((await theft).status, 'open');
  await end;
  const { rows } = await g.db.query('SELECT nickname, score FROM participants ORDER BY id');
  assert.deepEqual(Object.fromEntries(rows.map(r => [r.nickname, r.score])), { Ann: 1500, Bob: 500, Cy: 0 });
});
