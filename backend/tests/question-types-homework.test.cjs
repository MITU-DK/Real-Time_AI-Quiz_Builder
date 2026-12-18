const assert = require('node:assert/strict');
const { test } = require('node:test');
const { skip } = require('./gameHarness.cjs');
const { setupApi, EVERY_TYPE } = require('./builderApi.cjs');

test('homework grades every question type like a live game and reveals the key only after the answer', { skip }, async t => {
  const { call, root } = await setupApi(t);
  const { body: { quiz } } = await call('POST', '/api/quizzes', { title: 'M', topic: 'T', difficulty: 'easy', questions: EVERY_TYPE });
  const { body: { id, code } } = await call('POST', '/api/assignments', { quizId: quiz.id, deadline: new Date(Date.now() + 3_600_000).toISOString() });
  const started = await call('POST', `/api/a/${code}/start`, { nickname: 'Ann' });
  const token = started.body.attemptToken;
  const answer = async body => {
    const res = await fetch(`${root}/api/a/${code}/answer`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Attempt-Token': token }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  assert.equal(started.body.state.question.type, 'single');

  assert.equal((await answer({ questionIndex: 0, answer: 'Paris' })).status, 400, 'an answer that does not fit is refused, not marked wrong');
  const sent = [{ selectedOptionIndex: 1 }, { selectedOptionIndex: 1 }, { answer: [2, 0] }, { answer: quiz.questions[3].answer }, { answer: 'city of paris' }];
  const want = [true, false, true, true, true];
  let last;
  for (let i = 0; i < 5; i++) {
    last = await answer({ questionIndex: i, ...sent[i] });
    assert.deepEqual([last.body.status, last.body.correct], ['accepted', want[i]], `question ${i}: ${JSON.stringify(last.body)}`);
    assert.deepEqual([last.body.correctOptionIndex, last.body.correctAnswer], [quiz.questions[i].correct_option_index, quiz.questions[i].answer]);
    const next = last.body.state.question;
    if (next) for (const key of ['answer', 'correct_option_index', 'correctAnswer', 'correctOptionIndex']) assert.ok(!(key in next), key);
  }
  assert.equal(last.body.state.phase, 'finished');

  const report = (await call('GET', `/api/assignments/${id}/report`)).body;
  assert.deepEqual(report.questions.map(q => q.optionCounts), [[0, 1, 0], [0, 1], [1, 0, 1, 0], [], []]);
  assert.deepEqual(report.questions[4].topAnswers, [{ text: 'city of paris', count: 1, correct: true }]);
});
