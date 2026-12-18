const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// Set QUIZ_TEST_DATABASE_URL to a disposable PostgreSQL database to run these integration tests.
const skip = !process.env.QUIZ_TEST_DATABASE_URL;

test('the report gives plain counts, including an unanswered question and a silent player', { skip }, async t => {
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
    INSERT INTO quizzes(host_id,title,topic,difficulty) VALUES (1,'Quiz','T','easy');
    INSERT INTO questions(quiz_id,question_text,options,correct_option_index,question_order) VALUES
      (1,'Q1','["a","b","c","d"]',0,0),(1,'Q2','["a","b","c","d"]',1,1),
      (1,'Q3','["a","b","c","d"]',2,2),(1,'Q4','["a","b","c","d"]',3,3);
    INSERT INTO game_sessions(quiz_id,host_id,pin,status) VALUES (1,1,'111111','game_finished'),(1,1,'222222','in_progress');
    INSERT INTO participants(session_id,nickname,score,final_rank) VALUES (1,'Ann',300,1),(1,'Bob',200,2),(1,'Cy',0,3);`);
  const answer = (player, question, option, ms) => db.query(
    `INSERT INTO responses(session_id,participant_id,question_id,selected_option_index,is_correct,response_time_ms)
     VALUES (1,$1,$2,$3,(SELECT correct_option_index = $3 FROM questions WHERE id = $2),$4)`, [player, question, option, ms]);
  await answer(1, 1, 0, 1000); await answer(2, 1, 2, 3000);   // Q1: one right, one wrong
  await answer(1, 2, 1, 2000); await answer(2, 2, 1, 4000);   // Q2: both right
  await answer(1, 4, 0, 5000); await answer(2, 4, 1, 7000);   // Q4: both wrong, a tie between options 0 and 1

  const pool = require('../src/db/pool').default;
  t.mock.method(pool, 'query', (...args) => db.query(...args));
  t.mock.method(console, 'error', () => {});
  const app = require('../src/app').default;
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const { signToken } = require('../src/controllers/auth/utils');
  const get = (pin, user = 1) => fetch(`http://127.0.0.1:${server.address().port}/api/game/${pin}/report`,
    { headers: { Authorization: 'Bearer ' + signToken(user, `u${user}@x.test`) } });

  const res = await get('111111');
  assert.equal(res.status, 200);
  const report = await res.json();
  assert.equal(report.pin, '111111');
  assert.deepEqual(report.questions.map(q => ({
    order: q.order, answered: q.answered, correctPercent: q.correctPercent, averageTimeMs: q.averageTimeMs,
    optionCounts: q.optionCounts, mostChosenWrongOption: q.mostChosenWrongOption, correct: q.correctOptionIndex,
  })), [
    { order: 0, answered: 2, correctPercent: 50, averageTimeMs: 2000, optionCounts: [1, 0, 1, 0], mostChosenWrongOption: 2, correct: 0 },
    { order: 1, answered: 2, correctPercent: 100, averageTimeMs: 3000, optionCounts: [0, 2, 0, 0], mostChosenWrongOption: null, correct: 1 },
    { order: 2, answered: 0, correctPercent: 0, averageTimeMs: null, optionCounts: [0, 0, 0, 0], mostChosenWrongOption: null, correct: 2 },
    { order: 3, answered: 2, correctPercent: 0, averageTimeMs: 6000, optionCounts: [1, 1, 0, 0], mostChosenWrongOption: 0, correct: 3 },
  ]);
  assert.deepEqual(report.questions[0].options, ['a', 'b', 'c', 'd']);
  assert.equal(report.questions[0].text, 'Q1');
  assert.deepEqual(report.players.map(p => [p.nickname, p.finalRank, p.score, p.correctAnswers, p.answered]),
    [['Ann', 1, 300, 2, 3], ['Bob', 2, 200, 1, 3], ['Cy', 3, 0, 0, 0]]);

  assert.equal((await get('111111', 2)).status, 404, "another host cannot read it");
  assert.equal((await get('222222')).status, 409, 'an unfinished game has no report');
  assert.equal((await get('999999')).status, 404);
  assert.equal((await get('12ab')).status, 400);
});
