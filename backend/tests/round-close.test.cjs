const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
after(() => require('../src/config/redis').redis.disconnect());

// Set QUIZ_TEST_DATABASE_URL to a disposable PostgreSQL database to run this integration test.
test('round close settles accepted answers once and publishes final ranks atomically', {
  skip: !process.env.QUIZ_TEST_DATABASE_URL,
}, async (t) => {
  const { Pool } = require('pg');
  const schema = 'quiz_test_' + randomUUID().replaceAll('-', '');
  const db = new Pool({ connectionString: process.env.QUIZ_TEST_DATABASE_URL,
    options: '-c search_path=' + schema });
  const pool = require('../src/db/pool').default;
  const { redis } = require('../src/config/redis');
  const { closeRound } = require('../src/socket/handlers/endQuestion');
  const { handleSubmitAnswer } = require('../src/socket/handlers/submitAnswer');
  await db.query('CREATE SCHEMA ' + schema);
  let writer;
  let released = false;
  t.after(async () => {
    if (writer && !released) { await writer.query('ROLLBACK'); writer.release(); }
    try { await db.query('DROP SCHEMA ' + schema + ' CASCADE'); }
    finally { await db.end(); }
  });
  const dir = path.join(__dirname, '../src/db/migrations');
  for (const file of ['init.sql', ...fs.readdirSync(dir).filter(n => n.endsWith('.sql') && n !== 'init.sql').sort()]) {
    await db.query(fs.readFileSync(path.join(dir, file), 'utf8'));
  }
  await db.query(`
    INSERT INTO users(email,password_hash,display_name) VALUES ('test@example.test','test','Host');
    INSERT INTO quizzes(host_id,title,topic,difficulty) VALUES (1,'Quiz','Topic','easy');
    INSERT INTO questions(quiz_id,question_text,options,correct_option_index)
      VALUES (1,'Question','["A","B","C","D"]',0);
    INSERT INTO game_sessions(quiz_id,host_id,pin,status,phase,due_at) VALUES (1,1,'123456','in_progress','question',now()+interval '20 seconds');
    INSERT INTO participants(session_id,nickname) VALUES (1,'A'),(1,'B');
  `);
  t.mock.method(pool, 'connect', () => db.connect());
  writer = await db.connect();
  let submit;
  const socket = {
    data: { playerSession: { pin: '123456', sessionId: 1, playerId: 1 } },
    on: (_, handler) => { submit = handler; }, emit: t.mock.fn(),
  };
  const room = { emit: t.mock.fn() };
  const namespace = require('./gameHarness.cjs').fakeNamespace(() => room);
  handleSubmitAnswer(namespace, socket);
  const answer = { pin: '123456', questionIndex: 0, selectedOptionIndex: 0 };
  // Force a rank-write failure and verify the close claim also rolls back.
  await db.query('ALTER TABLE participants ADD CHECK (final_rank IS NULL OR final_rank > 1)');
  await assert.rejects(closeRound(1, 0), { code: '23514' });
  const before = await db.query('SELECT status, current_question_index FROM game_sessions');
  assert.deepEqual(before.rows[0], { status: 'in_progress', current_question_index: 0 });
  assert.equal((await db.query('SELECT * FROM participants WHERE final_rank IS NOT NULL')).rowCount, 0);
  await db.query('ALTER TABLE participants DROP CONSTRAINT participants_final_rank_check');

  const response = { status(code) { this.code = code; return this; }, json(value) { this.body = value; } };
  const { deleteQuiz } = require('../src/controllers/quiz/deleteQuiz');
  const { hostGame } = require('../src/controllers/game/hostGame');
  const { getGameResults } = require('../src/controllers/game/results');
  t.mock.method(pool, 'query', (...args) => db.query(...args));
  await deleteQuiz({ params: { id: '1' }, user: { userId: 1 } }, response);
  assert.equal(response.code, 200);
  await hostGame({ body: { quizId: 1 }, user: { userId: 1 } }, response);
  assert.equal(response.code, 404);

  await writer.query('BEGIN');
  pool.query.mock.mockImplementation((...args) => writer.query(...args));
  const receipts = [];
  await submit(answer, receipt => receipts.push(receipt));
  await submit({ ...answer, selectedOptionIndex: 1 }, receipt => receipts.push(receipt));
  assert.deepEqual(receipts.map(r => [r.status, r.choice]), [['accepted', 0], ['duplicate', 0]]);
  assert.equal(room.emit.mock.callCount(), 1);
  assert.equal(socket.emit.mock.callCount(), 0);
  assert.equal((await writer.query('SELECT * FROM responses')).rowCount, 1);
  const closing = Promise.all([closeRound(1, 0), closeRound(1, 0)]);
  await writer.query('COMMIT');
  const winners = (await closing).filter(Boolean);
  assert.equal(winners.length, 1);
  const standings = winners[0].leaderboard;
  assert.equal(standings.length, 2);
  assert.ok(standings[0].score > 0);
  socket.data.playerSession.playerId = 2;
  await submit(answer, receipt => assert.equal(receipt.status, 'closed'));
  assert.equal((await db.query('SELECT * FROM responses')).rowCount, 1);
  writer.release();
  released = true;
  const history = await db.query('SELECT score, final_rank FROM participants ORDER BY final_rank');
  assert.deepEqual(history.rows, standings.map((entry, i) => ({ score: entry.score, final_rank: i + 1 })));
  assert.equal((await db.query('SELECT status FROM game_sessions')).rows[0].status, 'game_finished');

  pool.query.mock.mockImplementation((...args) => db.query(...args));
  t.mock.method(redis, 'hkeys', async () => ['1', '2']);
  const { restoreGame } = require('../src/services/gameSnapshot');
  await restoreGame(socket, 1, '123456', 1);
  assert.equal(socket.emit.mock.calls.at(-1).arguments[1].phase, 'game_over');

  await getGameResults({ params: { pin: '123456' }, user: { userId: 2 } }, response);
  assert.equal(response.code, 404);
  await getGameResults({ params: { pin: '123456' }, user: { userId: 1 } }, response);
  assert.equal(response.code, 200);
  assert.equal(response.body.players[0].score, standings[0].score);

  // A fresh scheduler can continue a saved countdown and intermission.
  await db.query(`
    INSERT INTO questions(quiz_id,question_order,question_text,options,correct_option_index)
      VALUES (1,1,'Second','["A","B","C","D"]',0);
    INSERT INTO game_sessions(quiz_id,host_id,pin) VALUES (1,1,'654321');
    INSERT INTO participants(session_id,nickname) VALUES (2,'Early bird'); -- a game needs someone to play it
  `);
  const { handleStartGame } = require('../src/socket/handlers/startGame');
  let start;
  handleStartGame(namespace, { data: { host: { pin: '654321', userId: 1, expiresAt: Infinity } },
    on: (_, fn) => { start = fn; }, emit() {} });
  await Promise.all([start({ pin: '654321' }), start({ pin: '654321' })]);
  assert.equal(room.emit.mock.calls.filter(c => c.arguments[0] === 'show_countdown').length, 1);
  const { runDueTransitions } = require('../src/services/scheduler.service');
  t.mock.method(redis, 'del', async () => 1);
  t.mock.method(redis, 'zrem', async () => 1);
  const tick = async () => {
    await db.query("UPDATE game_sessions SET due_at = now() WHERE id = 2");
    await runDueTransitions(namespace);
  };
  await tick();
  await db.query("INSERT INTO participants(session_id,nickname) VALUES (2,'Returning'),(2,'Other')");
  socket.data.playerSession = { sessionId: 2, pin: '654321', playerId: 3 };
  await submit({ ...answer, pin: '654321' });
  await restoreGame(socket, 2, '654321', 3);
  const active = socket.emit.mock.calls.at(-1).arguments[1];
  assert.equal(active.phase, 'question');
  assert.equal(active.myAnswer, 0);
  assert.equal(active.question.timeLimitSeconds, 20);
  assert.equal(active.correctOptionIndex, null);
  await tick();
  await restoreGame(socket, 2, '654321', 3);
  assert.equal(socket.emit.mock.calls.at(-1).arguments[1].phase, 'results');
  await tick();
  assert.equal(room.emit.mock.calls.at(-1).arguments[1].questionIndex, 1);
});
