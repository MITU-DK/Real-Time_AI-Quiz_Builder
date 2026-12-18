const assert = require('node:assert/strict');
const { test } = require('node:test');
const { skip } = require('./gameHarness.cjs');
const { setupApi, EVERY_TYPE } = require('./builderApi.cjs');

const KEYS = ['correctOptionIndex', 'correctAnswer', 'correct_option_index', 'answer', 'explanation'];

// Plays the whole quiz with a player who is always right and one who is always wrong.
test('every question type is played live, graded by the server, and never leaks its key early', { skip }, async t => {
  const { call, db, namespace, eventsOf, playerSocket, makeSocket, addPlayer } = await setupApi(t, { questions: 0, status: 'in_progress', phase: 'countdown' });
  const { body: { quiz } } = await call('POST', '/api/quizzes', { title: 'M', topic: 'T', difficulty: 'easy', questions: EVERY_TYPE });
  await db.query('UPDATE game_sessions SET quiz_id = $1', [quiz.id]);
  const right = await addPlayer('Right'), wrong = await addPlayer('Wrong');
  const { handleSubmitAnswer } = require('../src/socket/handlers/submitAnswer');
  const { advanceToQuestion } = require('../src/socket/handlers/advanceToQuestion');
  const { redis } = require('../src/config/redis');
  t.mock.method(redis, 'hkeys', async () => []);
  const { restoreGame } = require('../src/services/gameSnapshot');
  const sockets = [right, wrong].map(id => { const s = playerSocket(id); handleSubmitAnswer(namespace, s); return s; });
  const submit = (socket, payload) => new Promise(resolve => socket.fire('submit_answer', { pin: '123456', ...payload }, resolve));
  const snapshot = async playerId => { const s = makeSocket({}); await restoreGame(s, 1, '123456', playerId); return s.sent[0].payload; };

  const orderKey = quiz.questions[3].answer;
  const answers = [
    [{ selectedOptionIndex: 1 }, { selectedOptionIndex: 0 }], [{ selectedOptionIndex: 0 }, { selectedOptionIndex: 1 }],
    [{ answer: [2, 0] }, { answer: [0] }], [{ answer: orderKey }, { answer: [...orderKey].reverse() }], [{ answer: ' paris ' }, { answer: 'Rome' }],
  ];
  const misfits = [{ answer: 'x' }, { selectedOptionIndex: 3 }, { selectedOptionIndex: 0 }, { answer: [0] }, { answer: [0, 1] }];

  for (let i = 0; i < 5; i++) {
    await advanceToQuestion(namespace, '123456', 1, i);
    const start = eventsOf('question_start')[i].payload;
    assert.equal(start.type, EVERY_TYPE[i].type);
    for (const key of KEYS) assert.ok(!(key in start), `question_start must not carry ${key}`);

    assert.equal((await submit(sockets[0], { questionIndex: i, ...misfits[i] })).status, 'closed', 'a misfit is not stored');
    const receipt = await submit(sockets[0], { questionIndex: i, ...answers[i][0] });
    const sent = answers[i][0].answer ?? answers[i][0].selectedOptionIndex;
    assert.deepEqual([receipt.status, receipt.choice], ['accepted', sent]);
    const again = await submit(sockets[0], { questionIndex: i, ...answers[i][1] });
    assert.deepEqual([again.status, again.choice], ['duplicate', sent], 'the first answer counts');

    const mid = await snapshot(right);
    assert.deepEqual([mid.phase, mid.myAnswer, mid.correctOptionIndex, mid.correctAnswer, mid.myCorrect], ['question', sent, null, null, null]);
    assert.ok(!KEYS.some(key => key in mid.question));

    await submit(sockets[1], { questionIndex: i, ...answers[i][1] });      // the last answer closes the round
    // The receipt is sent before the round closes, so wait for the event itself.
    for (let n = 0; n < 100 && eventsOf('question_end').length <= i; n++) await new Promise(r => setTimeout(r, 20));
    const end = eventsOf('question_end')[i].payload;
    assert.deepEqual([end.correctOptionIndex, end.correctAnswer], [quiz.questions[i].correct_option_index, quiz.questions[i].answer]);
    const entry = id => end.leaderboard.find(row => row.playerId === id);
    assert.deepEqual([entry(right).streak, entry(wrong).streak], [i + 1, 0]);
    if (i < 4) assert.deepEqual([(await snapshot(right)).myCorrect, (await snapshot(wrong)).myCorrect], [true, false]);
  }

  const report = (await call('GET', '/api/game/123456/report')).body;
  assert.deepEqual(report.questions.map(q => [q.type, q.answered, q.correctPercent]), EVERY_TYPE.map(q => [q.type, 2, 50]));
  assert.deepEqual(report.questions.map(q => q.optionCounts), [[1, 1, 0], [1, 1], [2, 0, 1, 0], [], []]);
  assert.deepEqual(report.questions[4].topAnswers, [{ text: 'paris', count: 1, correct: true }, { text: 'rome', count: 1, correct: false }]);
  assert.deepEqual(report.questions[2].answer, [0, 2]);
  assert.deepEqual(report.questions.map(q => q.mostChosenWrongOption), [0, 1, null, null, null]);
});

test('the socket gate accepts each answer shape and nothing else', () => {
  const { validateEvents } = require('../src/socket/validateEvent');
  const passes = payload => {
    let gate, ok = false;
    validateEvents({ use: fn => { gate = fn; }, emit: () => {} });
    gate(['submit_answer', { pin: '123456', questionIndex: 0, ...payload }], () => { ok = true; });
    return ok;
  };
  for (const good of [{ selectedOptionIndex: 3 }, { answer: [0, 1] }, { answer: [3] }, { answer: 'Paris' }]) assert.ok(passes(good), JSON.stringify(good));
  for (const bad of [{}, { selectedOptionIndex: 4 }, { answer: [] }, { answer: [0, 0] }, { answer: [4] }, { answer: ['0'] }, { answer: '' }, { answer: '  ' },
    { answer: 'x'.repeat(101) }, { answer: { a: 1 } }, { answer: null }, { answer: [0], selectedOptionIndex: 0 }]) assert.ok(!passes(bad), JSON.stringify(bad));
});
