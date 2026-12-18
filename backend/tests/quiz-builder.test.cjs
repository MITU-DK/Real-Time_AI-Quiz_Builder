const assert = require('node:assert/strict');
const { test } = require('node:test');
const { skip } = require('./gameHarness.cjs');
const { setupApi, EVERY_TYPE } = require('./builderApi.cjs');

const quizOf = questions => ({ title: 'Mixed', topic: 'T', difficulty: 'easy', questions });
const inOrder = q => q.answer.map(i => q.options[i]);

test('a quiz with every question type is saved, and an order question is stored shuffled', { skip }, async t => {
  const { call } = await setupApi(t);
  const { status, body } = await call('POST', '/api/quizzes', quizOf(EVERY_TYPE));
  assert.equal(status, 201, JSON.stringify(body));
  const [single, , multi, order, text] = body.quiz.questions;
  assert.deepEqual([single.type, single.correct_option_index, single.answer], ['single', 1, null]);
  assert.deepEqual([multi.correct_option_index, multi.answer], [null, [0, 2]]);
  assert.deepEqual(text.answer, ['Paris', 'City of Paris']);
  assert.notDeepEqual(order.options, ['one', 'two', 'three', 'four'], 'the stored order must not give the answer away');
  assert.deepEqual(inOrder(order), ['one', 'two', 'three', 'four']);
});

test('questions that cannot be graded are refused', { skip }, async t => {
  const { call, db } = await setupApi(t);
  const base = { question_text: 'Q' };
  for (const q of [
    { ...base, options: ['a', 'b', 'c', 'd'] }, { ...base, type: 'riddle', options: ['a', 'b'], correct_option_index: 0 },
    { ...base, type: 'single', options: ['a', 'b'], correct_option_index: 2 }, { ...base, type: 'single', options: ['a'], correct_option_index: 0 },
    { ...base, type: 'true_false', options: ['x', 'y', 'z'], correct_option_index: 0 }, { ...base, type: 'multi', options: ['a', 'b'], answer: [] },
    { ...base, type: 'multi', options: ['a', 'b'], answer: [0, 0] }, { ...base, type: 'multi', options: ['a', 'b'], answer: [0, 7] },
    { ...base, type: 'order', options: ['a', 'b'] }, { ...base, type: 'order', options: ['a', 'b', ' A '] },
    { ...base, type: 'order', options: ['a', 'b', 'c'], answer: [0, 1] }, { ...base, type: 'text', options: [], answer: [] },
    { ...base, type: 'text', options: [], answer: ['  '] }, { ...base, type: 'text', options: [], answer: ['1', '2', '3', '4', '5', '6'] },
    { ...base, type: 'single', options: ['a', 'b'], correct_option_index: 0, image_id: 'nope' }, null, 'x',
  ]) assert.equal((await call('POST', '/api/quizzes', quizOf([q]))).status, 400, JSON.stringify(q));
  assert.equal((await db.query('SELECT count(*)::int n FROM quizzes')).rows[0].n, 1);
});

test('questions of a quiz nobody played can be added, removed and reordered', { skip }, async t => {
  const { call, db } = await setupApi(t);
  const { body: { quiz } } = await call('POST', '/api/quizzes', quizOf(EVERY_TYPE));
  const [single, tf, multi, order] = quiz.questions;
  const { status, body } = await call('PUT', `/api/quizzes/${quiz.id}`, {
    title: 'Mixed 2', questions: [order, { question_text: 'New', options: ['x', 'y'], correct_option_index: 1 }, single, multi] });
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.questions.map(q => q.question_text), ['Smallest first', 'New', 'Pick B', 'Even numbers']);
  assert.deepEqual(body.questions.map(q => q.question_order), [0, 1, 2, 3]);
  assert.deepEqual(inOrder(body.questions[0]), ['one', 'two', 'three', 'four']);
  assert.equal((await db.query('SELECT count(*)::int n FROM quizzes WHERE version_of IS NOT NULL')).rows[0].n, 0, 'no history, no copy');
  assert.equal((await call('PUT', `/api/quizzes/${quiz.id}`, { title: 'X', questions: [] })).status, 400);
  assert.equal((await call('PUT', `/api/quizzes/${quiz.id}`, { title: 'X', questions: [tf] })).status, 400, 'an id that is no longer in this quiz');
});

test('changing a played quiz leaves the old report exactly as it was', { skip }, async t => {
  const { call, db, addPlayer } = await setupApi(t, { status: 'game_finished', phase: 'final' });
  const player = await addPlayer('Ann');
  await db.query(`INSERT INTO responses(session_id,participant_id,question_id,selected_option_index,is_correct,response_time_ms,points_awarded)
                  SELECT 1,$1,id,0,true,1000,900 FROM questions WHERE quiz_id=1`, [player]);
  await db.query("INSERT INTO assignments(quiz_id,host_id,code,deadline) VALUES (1,1,'ABCDEFGH',now() - interval '1 day')");
  const before = (await call('GET', '/api/game/123456/report')).body;
  const homeworkBefore = (await call('GET', '/api/assignments/1/report')).body;

  const questions = (await call('GET', '/api/quizzes/1')).body.questions;
  const edited = await call('PUT', '/api/quizzes/1', { title: 'Renamed', questions: [{ ...questions[2], question_text: 'Changed' }, questions[0]] });
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  assert.deepEqual(edited.body.questions.map(q => q.question_text), ['Changed', 'Q1']);

  assert.deepEqual((await call('GET', '/api/game/123456/report')).body, before);
  assert.deepEqual((await call('GET', '/api/assignments/1/report')).body, homeworkBefore);
  const library = (await call('GET', '/api/quizzes')).body;
  assert.deepEqual([library.total, library.quizzes.map(q => q.id)], [1, [1]], 'the old version is not in the library');
  const history = (await call('GET', '/api/game/sessions?quizId=1')).body.sessions;
  assert.deepEqual(history.map(s => [s.pin, s.quiz_id]), [['123456', 1]], 'the game is still listed under the quiz it belongs to');
  const version = (await db.query('SELECT id FROM quizzes WHERE version_of = 1')).rows[0].id;
  assert.equal((await call('GET', `/api/quizzes/${version}`)).status, 404);
  assert.equal((await call('POST', '/api/game/host', { quizId: version })).status, 404);
});

test('renaming a played quiz makes no copy, and an open lobby follows the edited quiz', { skip }, async t => {
  const { call, db } = await setupApi(t, { status: 'game_finished', phase: 'final' });
  await db.query("INSERT INTO game_sessions(quiz_id,host_id,pin) VALUES (1,1,'222222')");
  const questions = (await call('GET', '/api/quizzes/1')).body.questions;
  await call('PUT', '/api/quizzes/1', { title: 'Renamed', questions });
  assert.equal((await db.query('SELECT count(*)::int n FROM quizzes')).rows[0].n, 1);
  await call('PUT', '/api/quizzes/1', { title: 'Renamed', questions: questions.slice(1) });
  const rows = (await db.query('SELECT pin, quiz_id FROM game_sessions ORDER BY pin')).rows;
  assert.deepEqual(rows.map(r => [r.pin, r.quiz_id === 1]), [['123456', false], ['222222', true]]);
});

test('renaming a quiz with an order question makes no copy when the builder sends it in the right order', { skip }, async t => {
  const { call, db } = await setupApi(t);
  const { body: { quiz } } = await call('POST', '/api/quizzes', quizOf([EVERY_TYPE[3]]));
  await db.query("INSERT INTO game_sessions(quiz_id,host_id,pin,status) VALUES ($1,1,'333333','game_finished')", [quiz.id]);
  const q = quiz.questions[0];
  const { body } = await call('PUT', `/api/quizzes/${quiz.id}`, { title: 'New name', questions: [{ ...q, options: inOrder(q), answer: undefined }] });
  assert.equal(body.title, 'New name');
  assert.deepEqual(body.questions[0], q);
});

test('a quiz can be duplicated by its owner only, and the copy is independent', { skip }, async t => {
  const { call } = await setupApi(t);
  const { body: { quiz } } = await call('POST', '/api/quizzes', quizOf(EVERY_TYPE));
  assert.equal((await call('POST', `/api/quizzes/${quiz.id}/duplicate`, undefined, 2)).status, 404);
  const { status, body } = await call('POST', `/api/quizzes/${quiz.id}/duplicate`);
  assert.equal(status, 201);
  assert.equal(body.quiz.title, 'Copy of Mixed');
  assert.deepEqual(body.quiz.questions.map(q => [q.type, q.options, q.correct_option_index, q.answer]),
    quiz.questions.map(q => [q.type, q.options, q.correct_option_index, q.answer]));
  await call('PUT', `/api/quizzes/${body.quiz.id}`, { title: 'Mine', questions: body.quiz.questions.slice(0, 1) });
  assert.equal((await call('GET', `/api/quizzes/${quiz.id}`)).body.questions.length, 5);
});
