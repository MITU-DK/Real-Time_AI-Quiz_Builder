const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { skip, setupGame } = require('./gameHarness.cjs');

after(() => { try { require('../src/config/redis').redis.disconnect(); } catch { /* not loaded */ } });

// A session whose next question does not exist (for example a legacy game left at "countdown, question 5" on a
// five-question quiz). Before the fix the scheduler retried it every 100 ms for ever without changing anything.
async function strandedGame(t, { phase, index = 3 }) {
  const game = await setupGame(t, { questions: 3, status: 'in_progress', phase });
  const ann = await game.addPlayer('Ann');
  const bo = await game.addPlayer('Bo');
  const answer = (player, question, points) => game.db.query(
    `INSERT INTO responses(session_id,participant_id,question_id,selected_option_index,is_correct,response_time_ms,points_awarded)
     VALUES (1,$1,$2,0,true,1000,$3)`, [player, question, points]);
  await answer(ann, 1, 900); await answer(ann, 2, 800); await answer(bo, 1, 500);
  await game.db.query("UPDATE game_sessions SET current_question_index = $1, due_at = clock_timestamp() - interval '1 minute'", [index]);
  return { ...game, ann, bo };
}
const session = db => db.query('SELECT status, phase, due_at FROM game_sessions WHERE id = 1').then(r => r.rows[0]);

for (const phase of ['countdown', 'results']) {
  test(`a ${phase} with no next question ends the game with standings from the real answers`, { skip }, async t => {
    const { db, namespace, eventsOf, ann, bo } = await strandedGame(t, { phase });
    const { runDueTransitions } = require('../src/services/scheduler.service');
    await runDueTransitions(namespace, { instanceId: 't1', leaseMs: 1000 });
    const ended = await session(db);
    assert.deepEqual([ended.status, ended.phase], ['game_finished', 'final']);
    const ranks = (await db.query('SELECT id, score, final_rank FROM participants ORDER BY final_rank')).rows;
    assert.deepEqual(ranks, [{ id: ann, score: 1700, final_rank: 1 }, { id: bo, score: 500, final_rank: 2 }]);

    // The very next tick delivers game_over and stops scheduling the session: no endless retry.
    await runDueTransitions(namespace, { instanceId: 't1', leaseMs: 1000 });
    assert.equal(eventsOf('game_over').length, 1);
    assert.deepEqual(eventsOf('game_over')[0].payload.finalLeaderboard.map(row => row.nickname), ['Ann', 'Bo']);
    assert.equal((await session(db)).due_at, null);
    await runDueTransitions(namespace, { instanceId: 't1', leaseMs: 1000 });
    assert.equal(eventsOf('game_over').length, 1, 'game_over is sent once, not on every tick');
  });
}

test('a countdown whose question exists still advances normally and is not finished', { skip }, async t => {
  const { db, namespace, eventsOf } = await strandedGame(t, { phase: 'countdown', index: 1 });
  const { runDueTransitions } = require('../src/services/scheduler.service');
  await runDueTransitions(namespace, { instanceId: 't2', leaseMs: 1000 });
  assert.deepEqual(eventsOf('question_start').map(e => e.payload.questionIndex), [1]);
  const now = await session(db);
  assert.deepEqual([now.status, now.phase], ['in_progress', 'question']);
});
