const assert = require('node:assert/strict');
const { test } = require('node:test');
const { skip, setupGame } = require('./gameHarness.cjs');

// Plays one player through questions with a chosen list of answers (0 is correct, 1 is wrong, null is no answer)
// using the real answer handler, the real round close and the real question advance.
async function play(t, answers) {
  const game = await setupGame(t, { questions: answers.length, status: 'in_progress', phase: 'question' });
  const { handleSubmitAnswer } = require('../src/socket/handlers/submitAnswer');
  const { closeRound } = require('../src/socket/handlers/endQuestion');
  const { advanceToQuestion } = require('../src/socket/handlers/advanceToQuestion');
  const me = await game.addPlayer('Me');
  const other = await game.addPlayer('Other');
  const socket = game.playerSocket(me);
  handleSubmitAnswer(game.namespace, socket);
  const rounds = [];
  for (let i = 0; i < answers.length; i++) {
    if (i > 0) await advanceToQuestion(game.namespace, '123456', 1, i);
    if (answers[i] !== null) {
      await socket.fire('submit_answer', { pin: '123456', questionIndex: i, selectedOptionIndex: answers[i] }, () => {});
    }
    rounds.push(await closeRound(1, i));
  }
  return { ...game, me, other, rounds };
}

test('a run of correct answers earns 0, 50, 100, then 150 and no more', { skip }, async t => {
  const { db, me } = await play(t, [0, 0, 0, 0, 0]);
  const rows = (await db.query(
    'SELECT streak, streak_bonus, points_awarded FROM responses WHERE participant_id = $1 ORDER BY question_id', [me])).rows;
  assert.deepEqual(rows.map(r => [r.streak, r.streak_bonus]), [[1, 0], [2, 50], [3, 100], [4, 150], [5, 150]]);
  // The bonus is part of the stored points, so the participant's score is the plain sum.
  const score = (await db.query('SELECT score FROM participants WHERE id = $1', [me])).rows[0].score;
  assert.equal(score, rows.reduce((sum, r) => sum + r.points_awarded, 0));
  assert.ok(rows.every(r => r.points_awarded >= r.streak_bonus), 'every answer earned its bonus on top of nothing negative');
});

test('a wrong answer resets the run and the next correct answer earns no bonus', { skip }, async t => {
  const { db, me } = await play(t, [0, 0, 1, 0]);
  const rows = (await db.query(
    'SELECT streak, streak_bonus, points_awarded FROM responses WHERE participant_id = $1 ORDER BY question_id', [me])).rows;
  assert.deepEqual(rows.map(r => [r.streak, r.streak_bonus]), [[1, 0], [2, 50], [0, 0], [1, 0]]);
  assert.equal(rows[2].points_awarded, 0);
});

test('an unanswered question breaks the run', { skip }, async t => {
  const { db, me } = await play(t, [0, null, 0]);
  const rows = (await db.query(
    'SELECT streak, streak_bonus FROM responses WHERE participant_id = $1 ORDER BY question_id', [me])).rows;
  assert.deepEqual(rows.map(r => [r.streak, r.streak_bonus]), [[1, 0], [1, 0]], 'only two answers exist and the third starts a new run');
});

test('the round-close leaderboard shows each player their streak and bonus after the round', { skip }, async t => {
  const { rounds, me, other } = await play(t, [0, 0, 0]);
  const last = rounds[2].leaderboard;
  const mine = last.find(entry => entry.playerId === me);
  assert.equal(mine.streak, 3);
  assert.equal(mine.bonus, 100);
  const theirs = last.find(entry => entry.playerId === other);
  assert.equal(theirs.streak, 0);
  assert.equal(theirs.bonus, 0);
});

test('the receipt never reveals correctness or bonus before the round closes', { skip }, async t => {
  const game = await setupGame(t, { questions: 1, status: 'in_progress', phase: 'question' });
  const { handleSubmitAnswer } = require('../src/socket/handlers/submitAnswer');
  const me = await game.addPlayer('Me');
  const socket = game.playerSocket(me);
  handleSubmitAnswer(game.namespace, socket);
  let receipt;
  await socket.fire('submit_answer', { pin: '123456', questionIndex: 0, selectedOptionIndex: 0 }, r => { receipt = r; });
  assert.deepEqual(Object.keys(receipt).sort(), ['choice', 'pin', 'questionIndex', 'status']);
});
