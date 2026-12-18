const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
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
    INSERT INTO users(email,password_hash,display_name) VALUES ('a@x.test','x','A'),('b@x.test','x','B');
    INSERT INTO quizzes(host_id,title,topic,difficulty) VALUES (1,'Quiz one','T','easy'),(1,'Gone','T','easy'),(2,'Not mine','T','easy'),(1,'Empty','T','easy');
    UPDATE quizzes SET archived_at = now() WHERE id = 2;
    INSERT INTO questions(quiz_id,question_text,options,correct_option_index,question_order,time_limit_seconds,points) VALUES
      (1,'Q1','["a","b","c","d"]',0,0,10,1000),(1,'Q2','["a","b","c","d"]',1,1,10,1000),(1,'Q3','["a","b","c","d"]',2,2,10,1000),
      (2,'Old','["a","b","c","d"]',0,0,10,1000),(3,'Other','["a","b","c","d"]',0,0,10,1000);`);
  const pool = require('../src/db/pool').default;
  t.mock.method(pool, 'query', (...args) => db.query(...args));
  t.mock.method(pool, 'connect', () => db.connect());
  t.mock.method(console, 'error', () => {});
  const app = require('../src/app').default;
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = `http://127.0.0.1:${server.address().port}/api`;
  const { signToken } = require('../src/controllers/auth/utils');
  const call = async (method, p, { body, user, token } = {}) => {
    const headers = { 'content-type': 'application/json' };
    if (user) headers.Authorization = 'Bearer ' + signToken(user, `u${user}@x.test`);
    if (token) headers['X-Attempt-Token'] = token;
    const res = await fetch(root + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { db, call };
}

const inDays = days => new Date(Date.now() + days * 86_400_000).toISOString();

test('a host creates an assignment with a valid deadline and sees it listed', { skip }, async t => {
  const { call } = await setup(t);
  assert.equal((await call('POST', '/assignments', { body: { quizId: 1, deadline: inDays(2) } })).status, 401);
  for (const deadline of [inDays(-1), inDays(91), 'tomorrow', '', null, 12345]) {
    assert.equal((await call('POST', '/assignments', { user: 1, body: { quizId: 1, deadline } })).status, 400, String(deadline));
  }
  assert.equal((await call('POST', '/assignments', { user: 1, body: { quizId: 'x', deadline: inDays(2) } })).status, 400);
  assert.equal((await call('POST', '/assignments', { user: 1, body: { quizId: 3, deadline: inDays(2) } })).status, 404, "someone else's quiz");
  assert.equal((await call('POST', '/assignments', { user: 1, body: { quizId: 2, deadline: inDays(2) } })).status, 404, 'archived quiz');

  assert.equal((await call('POST', '/assignments', { user: 1, body: { quizId: 4, deadline: inDays(2) } })).status, 400, 'a quiz with no questions');

  const created = await call('POST', '/assignments', { user: 1, body: { quizId: 1, deadline: inDays(2) } });
  assert.equal(created.status, 201);
  assert.match(created.body.code, /^[A-HJ-NP-Z2-9]{8}$/);
  const second = await call('POST', '/assignments', { user: 1, body: { quizId: 1, deadline: inDays(3) } });
  assert.notEqual(second.body.code, created.body.code);

  const list = await call('GET', '/assignments', { user: 1 });
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.assignments.map(a => [a.code, a.quizTitle, a.open, a.attempts, a.finished]),
    [[second.body.code, 'Quiz one', true, 0, 0], [created.body.code, 'Quiz one', true, 0, 0]]);
  assert.deepEqual((await call('GET', '/assignments', { user: 2 })).body.assignments, [], "another host sees none of them");
});

test('submissions and the report count what students did, including partial and empty attempts', { skip }, async t => {
  const { db, call } = await setup(t);
  await db.query(`
    INSERT INTO assignments(quiz_id,host_id,code,deadline) VALUES (1,1,'ABCD2345', now() + interval '1 day');
    INSERT INTO assignment_attempts(assignment_id,nickname,resume_token_hash,current_question_index,score,status,finished_at) VALUES
      (1,'Ann','h1',3,1500,'finished', now() - interval '2 minutes'),
      (1,'Bob','h2',1,400,'in_progress', NULL),
      (1,'Cy','h3',0,0,'in_progress', NULL),
      (1,'Dev','h4',3,1500,'finished', now() - interval '1 minute');`);
  const answer = (attempt, question, option, ms, points) => db.query(
    `INSERT INTO attempt_answers(attempt_id,question_id,selected_option_index,is_correct,response_time_ms,points_awarded)
     VALUES ($1,$2,$3,(SELECT correct_option_index = $3 FROM questions WHERE id = $2),$4,$5)`, [attempt, question, option, ms, points]);
  await answer(1, 1, 0, 1000, 500); await answer(1, 2, 1, 2000, 500); await answer(1, 3, 2, 3000, 500);
  await answer(2, 1, 2, 4000, 0);                                  // Bob: wrong, then stopped
  await answer(4, 1, 0, 1000, 500); await answer(4, 2, 1, 2000, 500); await answer(4, 3, 3, 3000, 500);

  const subs = await call('GET', '/assignments/1/submissions', { user: 1 });
  assert.equal(subs.status, 200);
  assert.equal(subs.body.assignment.code, 'ABCD2345');
  assert.deepEqual(subs.body.submissions.map(s => [s.rank, s.nickname, s.score, s.answered, s.total, s.status]), [
    [1, 'Ann', 1500, 3, 3, 'finished'],   // same score as Dev but finished earlier
    [2, 'Dev', 1500, 3, 3, 'finished'],
    [3, 'Bob', 400, 1, 3, 'in_progress'],
    [4, 'Cy', 0, 0, 3, 'in_progress'],
  ]);

  const report = await call('GET', '/assignments/1/report', { user: 1 });
  assert.equal(report.status, 200);
  assert.equal(report.body.code, 'ABCD2345');
  assert.deepEqual(report.body.questions.map(q => [q.answered, q.correctPercent, q.optionCounts, q.mostChosenWrongOption]), [
    [3, 67, [2, 0, 1, 0], 2],      // Ann and Dev right, Bob picked C
    [2, 100, [0, 2, 0, 0], null],
    [2, 50, [0, 0, 1, 1], 3],      // Ann right, Dev picked D
  ]);
  assert.deepEqual(report.body.players.map(p => [p.nickname, p.finalRank, p.correctAnswers, p.answered]),
    [['Ann', 1, 3, 3], ['Dev', 2, 2, 3], ['Bob', 3, 0, 1], ['Cy', 4, 0, 0]]);

  assert.equal((await call('GET', '/assignments/1/submissions', { user: 2 })).status, 404, "another host's assignment");
  assert.equal((await call('GET', '/assignments/1/report', { user: 2 })).status, 404);
  assert.equal((await call('GET', '/assignments/99/report', { user: 1 })).status, 404);
  assert.equal((await call('GET', '/assignments/abc/report', { user: 1 })).status, 400);
  assert.equal((await call('GET', '/assignments/1/report')).status, 401);
});

test('a quiz cannot be edited while an open assignment uses it, but can after the deadline', { skip }, async t => {
  const { db, call } = await setup(t);
  await db.query("INSERT INTO assignments(quiz_id,host_id,code,deadline) VALUES (1,1,'EDIT2345', now() + interval '1 day')");
  const ids = (await db.query('SELECT id FROM questions WHERE quiz_id = 1 ORDER BY question_order')).rows.map(r => r.id);
  const edit = () => call('PUT', '/quizzes/1', { user: 1, body: {
    title: 'Renamed', questions: ids.map(id => ({ id, question_text: 'Changed?', options: ['a', 'b', 'c', 'd'], correct_option_index: 0 })),
  } });
  const blocked = await edit();
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.error, /homework/i);
  assert.equal((await db.query("SELECT title FROM quizzes WHERE id = 1")).rows[0].title, 'Quiz one');
  await db.query("UPDATE assignments SET deadline = now() - interval '1 minute'");
  assert.equal((await edit()).status, 200);
});

test('a classroom on one address is not blocked, but a single attempt token is rate limited', { skip }, async t => {
  const { db, call } = await setup(t);
  await db.query("INSERT INTO assignments(quiz_id,host_id,code,deadline) VALUES (1,1,'RATE2345', now() + interval '1 day')");
  const tokens = [];
  for (let i = 0; i < 40; i++) {
    const started = await call('POST', '/a/RATE2345/start', { body: { nickname: 'Student ' + i } });
    assert.equal(started.status, 201, `student ${i}`);
    tokens.push(started.body.attemptToken);
  }
  // Far beyond the global 300 per 15 minutes per address that every other route shares.
  for (let i = 0; i < 350; i++) assert.equal((await call('GET', '/a/RATE2345')).status, 200, `info ${i}`);
  for (const token of tokens) assert.equal((await call('GET', '/a/RATE2345/attempt', { token })).status, 200);

  // One token hammering the server is stopped without affecting the others.
  const hammer = tokens[0];
  let limited = 0;
  for (let i = 0; i < 130; i++) if ((await call('GET', '/a/RATE2345/attempt', { token: hammer })).status === 429) limited++;
  assert.ok(limited > 0, 'the per-token limit applies');
  assert.equal((await call('GET', '/a/RATE2345/attempt', { token: tokens[1] })).status, 200);
});
