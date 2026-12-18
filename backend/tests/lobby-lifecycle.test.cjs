const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// Set QUIZ_TEST_DATABASE_URL to a disposable PostgreSQL database to run this integration test.
test('failed joins release their nickname and abandoned lobbies are reaped', {
  skip: !process.env.QUIZ_TEST_DATABASE_URL,
}, async (t) => {
  const { Pool } = require('pg');
  const schema = 'quiz_test_' + randomUUID().replaceAll('-', '');
  const db = new Pool({ connectionString: process.env.QUIZ_TEST_DATABASE_URL, options: '-c search_path=' + schema });
  await db.query('CREATE SCHEMA ' + schema);
  t.after(async () => { try { await db.query('DROP SCHEMA ' + schema + ' CASCADE'); } finally { await db.end(); } });
  await db.query(fs.readFileSync(path.join(__dirname, '../src/db/migrations/init.sql'), 'utf8'));
  await db.query(`
    INSERT INTO users(email,password_hash,display_name) VALUES ('t@example.test','x','Host');
    INSERT INTO quizzes(host_id,title,topic,difficulty) VALUES (1,'Quiz','Topic','easy');
    INSERT INTO game_sessions(quiz_id,host_id,pin) VALUES (1,1,'111111');
    INSERT INTO game_sessions(quiz_id,host_id,pin,created_at) VALUES (1,1,'222222', now() - interval '13 hours');
    INSERT INTO game_sessions(quiz_id,host_id,pin,created_at,status,phase) VALUES (1,1,'333333', now() - interval '13 hours','in_progress','question');
    INSERT INTO participants(session_id,nickname) VALUES (2,'Orphan');
  `);
  const pool = require('../src/db/pool').default;
  const { redis } = require('../src/config/redis');
  t.mock.method(pool, 'query', (...args) => db.query(...args));
  t.mock.method(console, 'log', () => {});
  t.after(() => redis.disconnect());

  const { handleConnection } = require('../src/socket/handlers/connection.handler');
  const handlers = {};
  const socket = { id: 's1', data: {}, on: (event, fn) => { handlers[event] = fn; }, join: async () => {}, emit: t.mock.fn(), disconnected: false };
  handleConnection({ to: () => ({ emit() {} }) }, socket);

  // Redis presence write fails after the participant row exists: the nickname must not stay reserved.
  t.mock.method(redis, 'hset', async () => { throw new Error('redis unavailable'); });
  t.mock.method(console, 'error', () => {});
  await handlers.join_room({ pin: '111111', nickname: 'Ann', resumeToken: 'a'.repeat(64) });
  assert.equal((await db.query("SELECT 1 FROM participants WHERE nickname = 'Ann'")).rowCount, 0);
  assert.equal(socket.emit.mock.calls.at(-1).arguments[0], 'error');

  // A resumed participant survives the same failure: only rows created by this attempt are removed.
  await db.query("INSERT INTO participants(session_id,nickname,resume_token_hash) VALUES (1,'Bob',$1)",
    [require('node:crypto').createHash('sha256').update('b'.repeat(64)).digest('hex')]);
  await handlers.join_room({ pin: '111111', nickname: 'Bob', resumeToken: 'b'.repeat(64) });
  assert.equal((await db.query("SELECT 1 FROM participants WHERE nickname = 'Bob'")).rowCount, 1);

  const { reapAbandonedLobbies } = require('../src/services/lobbyReaper');
  t.mock.method(redis, 'del', async () => 0);
  t.mock.method(redis, 'zrem', async () => 0);
  assert.equal(await reapAbandonedLobbies(), 1);
  const left = await db.query('SELECT pin FROM game_sessions ORDER BY id');
  assert.deepEqual(left.rows.map(r => r.pin), ['111111', '333333']);
  assert.equal((await db.query("SELECT 1 FROM participants WHERE nickname = 'Orphan'")).rowCount, 0);
});
