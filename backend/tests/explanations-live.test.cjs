const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { skip, setupGame, fakeNamespace } = require('./gameHarness.cjs');

after(() => { try { require('../src/config/redis').redis.disconnect(); } catch { /* not loaded */ } });

// Three questions; only Q1 and Q3 have an explanation.
async function explainedGame(t, { status = 'in_progress', phase = 'question' } = {}) {
  const game = await setupGame(t, { questions: 3, status, phase });
  await game.db.query("UPDATE questions SET explanation = 'Because of one.' WHERE question_text = 'Q1'");
  await game.db.query("UPDATE questions SET explanation = 'Because of three.' WHERE question_text = 'Q3'");
  return game;
}
const secrets = ['Because of one.', 'Because of three.'];

test('question_end carries the explanation of the question that just closed, or null', { skip }, async t => {
  const { db, namespace, eventsOf } = await explainedGame(t);
  const { endQuestion } = require('../src/socket/handlers/endQuestion');
  await endQuestion(namespace, '123456', 1, 0);
  // Move on to Q2 (no explanation) and close it too.
  await db.query("UPDATE game_sessions SET phase = 'question', current_question_index = 1, due_at = now() + interval '1 hour'");
  await endQuestion(namespace, '123456', 1, 1);
  assert.deepEqual(eventsOf('question_end').map(e => [e.payload.questionIndex, e.payload.explanation]),
    [[0, 'Because of one.'], [1, null]]);
});

test('a player reconnecting during the results phase still gets the explanation', { skip }, async t => {
  const { db, playerSocket, addPlayer } = await explainedGame(t, { phase: 'results' });
  await db.query('UPDATE game_sessions SET current_question_index = 1');            // results of Q1 are showing
  const id = await addPlayer('Ann');
  const socket = playerSocket(id);
  await require('../src/services/gameSnapshot').restoreGame(socket, 1, '123456', id);
  const snapshot = socket.sent.find(e => e.event === 'reconciled').payload;
  assert.equal(snapshot.phase, 'results');
  assert.equal(snapshot.explanation, 'Because of one.');
});

test('the explanation never reaches a player before the round closes', { skip }, async t => {
  const { db, playerSocket, addPlayer } = await explainedGame(t, { phase: 'question' });
  const id = await addPlayer('Ann');
  const socket = playerSocket(id);
  await require('../src/services/gameSnapshot').restoreGame(socket, 1, '123456', id);
  const snapshot = socket.sent.find(e => e.event === 'reconciled').payload;
  assert.equal(snapshot.phase, 'question');
  assert.equal(snapshot.explanation, null);
  for (const text of secrets) assert.ok(!JSON.stringify(snapshot).includes(text), 'a question-phase snapshot leaks an explanation');

  // The question payload the server broadcasts when a question opens is built from these columns only.
  const emitted = [];
  const namespace = fakeNamespace(() => ({ emit: (event, payload) => emitted.push({ event, payload }) }));
  await db.query("UPDATE game_sessions SET phase = 'countdown', current_question_index = 0, due_at = now()");
  await require('../src/socket/handlers/advanceToQuestion').advanceToQuestion(namespace, '123456', 1, 0);
  assert.equal(emitted.length, 1, 'question_start was emitted');
  assert.equal(emitted[0].event, 'question_start');
  for (const text of secrets) assert.ok(!JSON.stringify(emitted).includes(text), 'question_start leaks an explanation');
});

test('lobby and finished-game snapshots carry no explanation', { skip }, async t => {
  const { playerSocket, addPlayer, db } = await explainedGame(t, { status: 'lobby_waiting', phase: null });
  const id = await addPlayer('Ann');
  const socket = playerSocket(id);
  await require('../src/services/gameSnapshot').restoreGame(socket, 1, '123456', id);
  assert.equal(socket.sent.find(e => e.event === 'reconciled').payload.explanation, null);
  await db.query("UPDATE game_sessions SET status = 'game_finished', phase = 'final', current_question_index = 3");
  const late = playerSocket(id);
  await require('../src/services/gameSnapshot').restoreGame(late, 1, '123456', id);
  assert.equal(late.sent.find(e => e.event === 'reconciled').payload.explanation, null);
});
