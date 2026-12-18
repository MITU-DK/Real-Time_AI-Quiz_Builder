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
    INSERT INTO users(email,password_hash,display_name) VALUES ('h@x.test','x','Host');
    INSERT INTO quizzes(host_id,title,topic,difficulty) VALUES (1,'Homework quiz','T','easy');
    INSERT INTO questions(quiz_id,question_text,options,correct_option_index,question_order,time_limit_seconds,points) VALUES
      (1,'Q1','["a","b","c","d"]',0,0,10,1000),(1,'Q2','["a","b","c","d"]',1,1,20,500),(1,'Q3','["a","b","c","d"]',2,2,10,100);
    INSERT INTO assignments(quiz_id,host_id,code,deadline) VALUES
      (1,1,'OPEN2345', now() + interval '2 days'),(1,1,'SHUT2345', now() - interval '1 hour');`);
  const pool = require('../src/db/pool').default;
  t.mock.method(pool, 'query', (...args) => db.query(...args));
  t.mock.method(pool, 'connect', () => db.connect());
  t.mock.method(console, 'error', () => {});
  const app = require('../src/app').default;
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = `http://127.0.0.1:${server.address().port}/api/a`;
  const call = async (method, p, body, token) => {
    const res = await fetch(root + p, {
      method, headers: { 'content-type': 'application/json', ...(token ? { 'X-Attempt-Token': token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { db, call };
}

test('a student starts, is refused a taken name or a closed assignment, and sees public info', { skip }, async t => {
  const { call } = await setup(t);
  const info = await call('GET', '/OPEN2345');
  assert.equal(info.status, 200);
  assert.deepEqual({ title: info.body.title, open: info.body.open, questionCount: info.body.questionCount },
    { title: 'Homework quiz', open: true, questionCount: 3 });
  assert.equal((await call('GET', '/SHUT2345')).body.open, false);
  assert.equal((await call('GET', '/NOPE2345')).status, 404);

  const first = await call('POST', '/OPEN2345/start', { nickname: '  Rahul ' });
  assert.equal(first.status, 201);
  assert.equal(first.body.state.nickname, 'Rahul');
  assert.match(first.body.attemptToken, /^[a-f0-9]{64}$/);
  assert.equal((await call('POST', '/OPEN2345/start', { nickname: 'Rahul' })).status, 409);
  assert.equal((await call('POST', '/OPEN2345/start', { nickname: 'rAHUL' })).status, 409, 'names differ only by case');
  assert.equal((await call('POST', '/SHUT2345/start', { nickname: 'Late' })).status, 410, 'deadline passed');
  for (const bad of ['', '   ', 'x'.repeat(51), 5, null]) {
    assert.equal((await call('POST', '/OPEN2345/start', { nickname: bad })).status, 400, JSON.stringify(bad));
  }
  assert.equal((await call('POST', '/NOPE2345/start', { nickname: 'Z' })).status, 404);
});

test('the server owns the timer: refresh does not restart it, late answers score nothing', { skip }, async t => {
  const { db, call } = await setup(t);
  const { body: started } = await call('POST', '/OPEN2345/start', { nickname: 'Asha' });
  const token = started.attemptToken;
  assert.equal(started.state.phase, 'question');
  assert.equal(started.state.question.index, 0);
  assert.equal(started.state.question.text, 'Q1');
  assert.ok(started.state.question.msLeft > 0 && started.state.question.msLeft <= 10_000);
  assert.ok(!('correct_option_index' in started.state.question) && !('correctOptionIndex' in started.state.question));

  const stamp = async () => (await db.query('SELECT question_started_at FROM assignment_attempts')).rows[0].question_started_at.getTime();
  const before = await stamp();
  await new Promise(resolve => setTimeout(resolve, 60));
  const refreshed = await call('GET', '/OPEN2345/attempt', null, token);
  assert.equal(refreshed.body.question.index, 0);
  assert.equal(await stamp(), before, 'a refresh keeps the original start time');
  assert.ok(refreshed.body.question.msLeft < started.state.question.msLeft);

  // Five seconds into a ten second question, answered correctly: 1000 * (1 - 5000 / 20000) = 750.
  await db.query("UPDATE assignment_attempts SET question_started_at = now() - interval '5 seconds'");
  const right = await call('POST', '/OPEN2345/answer', { questionIndex: 0, selectedOptionIndex: 0 }, token);
  assert.equal(right.body.status, 'accepted');
  assert.equal(right.body.correct, true);
  assert.equal(right.body.correctOptionIndex, 0);
  assert.ok(right.body.pointsAwarded >= 745 && right.body.pointsAwarded <= 750, String(right.body.pointsAwarded));
  assert.equal(right.body.state.score, right.body.pointsAwarded);
  assert.equal(right.body.state.question.index, 1, 'the next question is served');

  assert.equal((await call('POST', '/OPEN2345/answer', { questionIndex: 0, selectedOptionIndex: 0 }, token)).body.status, 'duplicate');
  assert.equal((await call('POST', '/OPEN2345/answer', { questionIndex: 2, selectedOptionIndex: 0 }, token)).body.status, 'wrong_question');

  // Past the 20 second limit: the answer is refused, scores nothing, and the attempt moves on.
  await db.query("UPDATE assignment_attempts SET question_started_at = now() - interval '21 seconds'");
  const late = await call('POST', '/OPEN2345/answer', { questionIndex: 1, selectedOptionIndex: 1 }, token);
  assert.equal(late.body.status, 'late');
  assert.equal(late.body.pointsAwarded, 0);
  assert.equal(late.body.state.score, right.body.pointsAwarded);
  assert.equal(late.body.state.question.index, 2);
  const stored = await db.query('SELECT count(*)::int AS n FROM attempt_answers');
  assert.equal(stored.rows[0].n, 1, 'a late answer is not stored as an answer');
});

test('a wrong answer scores nothing, the last answer finishes the attempt, and resume works after a refresh', { skip }, async t => {
  const { db, call } = await setup(t);
  const { body: started } = await call('POST', '/OPEN2345/start', { nickname: 'Meena' });
  const token = started.attemptToken;
  const wrong = await call('POST', '/OPEN2345/answer', { questionIndex: 0, selectedOptionIndex: 3 }, token);
  assert.equal(wrong.body.correct, false);
  assert.equal(wrong.body.pointsAwarded, 0);

  const resumed = await call('GET', '/OPEN2345/attempt', null, token); // "refresh"
  assert.equal(resumed.body.nickname, 'Meena');
  assert.equal(resumed.body.question.index, 1);
  assert.equal(resumed.body.answered, 1);

  await call('POST', '/OPEN2345/answer', { questionIndex: 1, selectedOptionIndex: 1 }, token);
  const done = await call('POST', '/OPEN2345/answer', { questionIndex: 2, selectedOptionIndex: 2 }, token);
  assert.equal(done.body.state.phase, 'finished');
  assert.equal(done.body.state.question, undefined);
  assert.equal(done.body.state.answered, 3);
  assert.ok(done.body.state.score > 0);
  assert.equal((await call('GET', '/OPEN2345/attempt', null, token)).body.phase, 'finished');
  assert.equal((await call('POST', '/OPEN2345/answer', { questionIndex: 2, selectedOptionIndex: 2 }, token)).body.status, 'duplicate');

  const row = (await db.query('SELECT status, finished_at, resume_token_hash FROM assignment_attempts')).rows[0];
  assert.equal(row.status, 'finished');
  assert.ok(row.finished_at);
  assert.notEqual(row.resume_token_hash, token, 'only a hash of the token is stored');
  assert.match(row.resume_token_hash, /^[a-f0-9]{64}$/);
});

test('a missing, wrong or other-assignment token is refused', { skip }, async t => {
  const { call } = await setup(t);
  const { body: started } = await call('POST', '/OPEN2345/start', { nickname: 'Ravi' });
  assert.equal((await call('GET', '/OPEN2345/attempt')).status, 401);
  assert.equal((await call('GET', '/OPEN2345/attempt', null, 'f'.repeat(64))).status, 401);
  assert.equal((await call('GET', '/OPEN2345/attempt', null, 'not-hex')).status, 401);
  assert.equal((await call('GET', '/SHUT2345/attempt', null, started.attemptToken)).status, 401, 'a token works only for its own assignment');
  assert.equal((await call('POST', '/OPEN2345/answer', { questionIndex: 0, selectedOptionIndex: 9 }, started.attemptToken)).status, 400);
});
