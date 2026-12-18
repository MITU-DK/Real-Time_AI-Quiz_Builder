const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'local-test-only';

// Set QUIZ_TEST_DATABASE_URL to a disposable PostgreSQL database to run this integration test.
test('quiz library pages, session history is owner-scoped, and quiz edits keep game history', {
  skip: !process.env.QUIZ_TEST_DATABASE_URL,
}, async (t) => {
  const { Pool } = require('pg');
  const schema = 'quiz_test_' + randomUUID().replaceAll('-', '');
  const db = new Pool({ connectionString: process.env.QUIZ_TEST_DATABASE_URL, options: '-c search_path=' + schema });
  await db.query('CREATE SCHEMA ' + schema);
  t.after(async () => { try { await db.query('DROP SCHEMA ' + schema + ' CASCADE'); } finally { await db.end(); } });
  const dir = path.join(__dirname, '../src/db/migrations');
  for (const file of ['init.sql', ...fs.readdirSync(dir).filter(n => n.endsWith('.sql') && n !== 'init.sql').sort()]) {
    await db.query(fs.readFileSync(path.join(dir, file), 'utf8'));
  }
  await db.query(`INSERT INTO users(email,password_hash,display_name) VALUES ('a@x.test','x','A'),('b@x.test','x','B')`);
  for (let i = 1; i <= 5; i++) {
    await db.query(`INSERT INTO quizzes(host_id,title,topic,difficulty) VALUES (1,'Quiz ${i}','T','easy')`);
  }
  await db.query(`INSERT INTO quizzes(host_id,title,topic,difficulty) VALUES (2,'Other','T','easy')`); // id 6, host 2
  await db.query(`INSERT INTO questions(quiz_id,question_text,options,correct_option_index,question_order) VALUES
    (1,'Q1','["A","B","C","D"]',0,0),(1,'Q2','["A","B","C","D"]',1,1)`);
  await db.query(`INSERT INTO game_sessions(quiz_id,host_id,pin,status,phase) VALUES
    (1,1,'111111','game_finished','final'),(1,1,'222222','lobby_waiting',NULL),(2,1,'333333','game_finished','final'),
    (6,2,'444444','game_finished','final')`);
  await db.query(`INSERT INTO participants(session_id,nickname) VALUES (1,'p1'),(1,'p2'),(3,'p3')`);

  const pool = require('../src/db/pool').default;
  t.mock.method(pool, 'query', (...args) => db.query(...args));
  t.mock.method(pool, 'connect', () => db.connect());
  t.mock.method(console, 'error', () => {});
  const app = require('../src/app').default;
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = 'http://127.0.0.1:' + server.address().port;
  const { signToken } = require('../src/controllers/auth/utils');
  const as = userId => ({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + signToken(userId, `u${userId}@x.test`) });
  const get = (p, user = 1) => fetch(root + p, { headers: as(user) });
  const put = (p, body, user = 1) => fetch(root + p, { method: 'PUT', headers: as(user), body: JSON.stringify(body) });

  // Library pages: newest first, stable cursor, accurate total, never another host's quizzes.
  let page = await (await get('/api/quizzes?limit=2')).json();
  assert.deepEqual(page.quizzes.map(q => q.id), [5, 4]);
  assert.equal(page.total, 5);
  const seen = [...page.quizzes.map(q => q.id)];
  while (page.nextCursor) {
    page = await (await get(`/api/quizzes?limit=2&cursor=${page.nextCursor}`)).json();
    seen.push(...page.quizzes.map(q => q.id));
  }
  assert.deepEqual(seen, [5, 4, 3, 2, 1]);
  for (const bad of ['limit=0', 'limit=101', 'limit=x', 'cursor=0', 'cursor=1.5']) {
    assert.equal((await get('/api/quizzes?' + bad)).status, 400, bad);
  }

  // Session history: started games only, own games only, filterable and paged.
  let sessions = await (await get('/api/game/sessions')).json();
  assert.deepEqual(sessions.sessions.map(s => s.pin), ['333333', '111111']);
  assert.deepEqual(sessions.sessions.map(s => s.player_count), [1, 2]);
  assert.equal(sessions.sessions[1].quiz_title, 'Quiz 1');
  sessions = await (await get('/api/game/sessions?quizId=1')).json();
  assert.deepEqual(sessions.sessions.map(s => s.pin), ['111111']);
  sessions = await (await get('/api/game/sessions?limit=1')).json();
  assert.equal(sessions.sessions.length, 1);
  assert.ok(sessions.nextCursor);
  assert.deepEqual((await (await get('/api/game/sessions', 2)).json()).sessions.map(s => s.pin), ['444444']);
  assert.equal((await get('/api/game/sessions?quizId=abc')).status, 400);

  // Editing: the live quiz changes, and the finished game keeps the version it was played with.
  const questions = (await (await get('/api/quizzes/1')).json()).questions;
  const edited = questions.map(q => ({ id: q.id, question_text: q.question_text + ' (fixed)', options: q.options, correct_option_index: 3 }));
  let res = await put('/api/quizzes/1', { title: 'Renamed', questions: edited });
  assert.equal(res.status, 200);
  const saved = await res.json();
  assert.equal(saved.title, 'Renamed');
  assert.deepEqual(saved.questions.map(q => [q.question_text, q.correct_option_index]),
    questions.map(q => [q.question_text + ' (fixed)', 3]));
  const played = await db.query("SELECT q.question_text FROM questions q JOIN game_sessions s ON s.quiz_id = q.quiz_id WHERE s.pin = '111111' ORDER BY q.question_order");
  assert.deepEqual(played.rows.map(r => r.question_text), ['Q1', 'Q2']); // history intact

  // Rejections: ids from before the last edit, a question sent twice, malformed options, another host, a running game.
  assert.equal((await put('/api/quizzes/1', { title: 'X', questions: edited })).status, 400);
  edited.forEach((q, i) => { q.id = saved.questions[i].id; });
  assert.equal((await put('/api/quizzes/1', { title: 'X', questions: [...edited.slice(1), { ...edited[1] }] })).status, 400);
  assert.equal((await put('/api/quizzes/1', { title: 'X', questions: edited.map(q => ({ ...q, options: ['A', 'B', 'C'] })) })).status, 400);
  assert.equal((await put('/api/quizzes/1', { title: '  ', questions: edited })).status, 400);
  assert.equal((await put('/api/quizzes/1', { title: 'X', questions: edited }, 2)).status, 404);
  assert.equal((await put('/api/quizzes/1x', { title: 'X', questions: edited })).status, 400);
  await db.query(`INSERT INTO game_sessions(quiz_id,host_id,pin,status,phase,due_at) VALUES (1,1,'555555','in_progress','question',now()+interval '20 seconds')`);
  res = await put('/api/quizzes/1', { title: 'During', questions: edited });
  assert.equal(res.status, 409);
  assert.equal((await db.query('SELECT title FROM quizzes WHERE id = 1')).rows[0].title, 'Renamed');
});
