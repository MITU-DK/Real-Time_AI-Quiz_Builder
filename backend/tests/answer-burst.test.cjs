const assert = require('node:assert/strict');
const { test } = require('node:test');
const { skip, setupGame } = require('./gameHarness.cjs');

// A whole class answering in the same instant. It used to cost one disk write and one count per player, and a queue for
// database connections in which later answers were refused.
async function classroom(t, size) {
  const game = await setupGame(t, { status: 'in_progress', phase: 'question' });
  await game.db.query("UPDATE game_sessions SET due_at = now() + interval '15 seconds'");
  const { rows } = await game.db.query(
    "INSERT INTO participants(session_id, nickname) SELECT 1, 'P' || i FROM generate_series(1, $1) i RETURNING id", [size]);
  const { handleSubmitAnswer } = require('../src/socket/handlers/submitAnswer');
  const { redis } = require('../src/config/redis');
  t.mock.method(redis, 'hgetall', async () => ({})); // nobody left the game
  const sockets = rows.map(row => {
    const socket = game.playerSocket(row.id);
    handleSubmitAnswer(game.namespace, socket);
    return socket;
  });
  const answer = (socket, option) => new Promise(resolve => {
    void socket.fire('submit_answer', { pin: '123456', questionIndex: 0, selectedOptionIndex: option }, resolve);
  });
  const queries = pattern => game.pool.query.mock.calls.filter(call => pattern.test(call.arguments[0])).length;
  return { ...game, sockets, answer, queries };
}

test('answers sent in the same instant are all stored, in a few writes', { skip }, async t => {
  const { sockets, answer, queries, db, eventsOf, makeSocket } = await classroom(t, 300);
  const receipts = await Promise.all(sockets.map((socket, i) => answer(socket, i % 4)));
  assert.ok(receipts.every(r => r.status === 'accepted'));
  assert.deepEqual(receipts.map(r => r.choice), sockets.map((_, i) => i % 4), 'each player hears about their own answer');
  const { rows: [stored] } = await db.query(`SELECT count(*)::int AS answers, count(*) FILTER (WHERE is_correct)::int AS correct FROM responses`);
  assert.deepEqual([stored.answers, stored.correct], [300, 75]);
  assert.ok(queries(/INSERT INTO responses/) <= 5, `${queries(/INSERT INTO responses/)} writes`);

  for (let n = 0; n < 100 && !eventsOf('question_end').length; n++) await new Promise(r => setTimeout(r, 20));
  assert.equal(eventsOf('question_end').length, 1, 'the last answer ends the question, once');
  assert.equal(eventsOf('answer_count_updated').at(-1).payload.answerCount, 300);
  assert.ok(queries(/AS answers/) <= 5, 'the round is not counted once per player');

  // Opening the game page now: a player gets the top rows and their own place, the host screen gets everyone.
  const { restoreGame } = require('../src/services/gameSnapshot');
  t.mock.method(require('../src/config/redis').redis, 'hkeys', async () => sockets.map(s => String(s.data.playerSession.playerId)));
  const ranked = eventsOf('question_end')[0].payload.leaderboard;
  const [player, host] = [makeSocket({}), makeSocket({})];
  await restoreGame(player, 1, '123456', ranked[199].playerId);
  await restoreGame(host, 1, '123456');
  const [mine, all] = [player.sent[0].payload, host.sent[0].payload];
  assert.deepEqual([mine.leaderboard.map(e => e.playerId), mine.you, mine.players],
    [[...ranked.slice(0, 5), ranked[199]].map(e => e.playerId), { rank: 200, players: 300 }, []]);
  assert.equal(mine.myScore, ranked[199].score);
  assert.deepEqual([all.leaderboard.length, all.players.length, all.you], [300, 300, undefined]);
});

test('waiting for a slow write is not counted as thinking time', { skip }, async t => {
  const { sockets, answer, pool, db } = await classroom(t, 4);
  let slow = true;
  pool.query.mock.mockImplementation(async (sql, ...rest) => {
    if (slow && /INSERT INTO responses/.test(sql)) { slow = false; await new Promise(r => setTimeout(r, 600)); }
    return db.query(sql, ...rest);
  });
  // The first write takes 600 ms, and the other three answers wait for it.
  await Promise.all(sockets.map(socket => answer(socket, 0)));
  const { rows } = await db.query('SELECT response_time_ms AS ms FROM responses ORDER BY ms');
  const waited = rows[0].ms; // the fastest of the three that waited
  assert.ok(rows[3].ms - waited >= 500, `the three get their 600 ms back: ${rows.map(row => row.ms)}`);
});

test('two different answers from one player in the same instant: one counts, the other is a duplicate', { skip }, async t => {
  const { sockets: [one, two], answer, db } = await classroom(t, 3);
  // The first answer is written alone, so both of this player's answers wait for the same next write.
  const [other, first, second] = await Promise.all([answer(two, 2), answer(one, 0), answer(one, 1)]);
  assert.deepEqual([first.status, second.status, other.status], ['accepted', 'duplicate', 'accepted']);
  assert.equal(second.choice, 0, 'the duplicate says which answer counts');
  assert.equal((await db.query('SELECT 1 FROM responses')).rowCount, 2);
});

test('a player removed a moment ago does not take the others down with them', { skip, timeout: 20_000 }, async t => {
  const { sockets, answer, db } = await classroom(t, 6);
  await db.query('DELETE FROM participants WHERE id = $1', [sockets[2].data.playerSession.playerId]);
  // The first answer is written alone; the removed player's is in the next write, together with the rest.
  const rest = sockets.filter((_, i) => i !== 2).map(socket => answer(socket, 0));
  void answer(sockets[2], 0);
  assert.deepEqual((await Promise.all(rest)).map(r => r.status), Array(5).fill('accepted'));
  for (let n = 0; n < 50 && !sockets[2].sent.length; n++) await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(sockets[2].sent, [{ event: 'error', payload: 'Failed to process your answer.' }]);
  assert.equal((await db.query('SELECT 1 FROM responses')).rowCount, 5);
});

test('an answer that does not fit the question is refused without touching the others', { skip }, async t => {
  const { sockets, answer, db } = await classroom(t, 3);
  const receipts = await Promise.all([answer(sockets[0], 0), answer(sockets[1], 9), answer(sockets[2], 1)]);
  assert.deepEqual(receipts.map(r => r.status), ['accepted', 'closed', 'accepted']);
  assert.equal((await db.query('SELECT 1 FROM responses')).rowCount, 2);
});

test('a failed count after a stored answer is not reported to the player', { skip }, async t => {
  const { sockets, answer, pool, db } = await classroom(t, 3);
  pool.query.mock.mockImplementation((sql, ...rest) => (/AS answers/.test(sql) ? Promise.reject(new Error('no connection')) : db.query(sql, ...rest)));
  assert.equal((await answer(sockets[0], 0)).status, 'accepted');
  await new Promise(r => setTimeout(r, 50));
  assert.deepEqual(sockets[0].sent, []);
});

test('shareRun: callers during a run share the next one, and a failed run does not block it', async () => {
  const { shareRun } = require('../src/services/shareRun');
  const starts = [];
  let release;
  const work = () => new Promise((resolve, reject) => { starts.push(true); release = { resolve, reject }; });
  const first = shareRun('k', work);
  const [second, third] = [shareRun('k', work), shareRun('k', work)];
  assert.equal(starts.length, 1);
  release.reject(new Error('first run'));
  await assert.rejects(first, /first run/);
  await new Promise(r => setImmediate(r));
  assert.equal(starts.length, 2, 'one run for both callers');
  const fourth = shareRun('k', work); // arrives during the second run, so it needs one that starts later
  release.resolve();
  await Promise.all([second, third]);
  await new Promise(r => setImmediate(r));
  assert.equal(starts.length, 3);
  release.resolve();
  await fourth;
  const fresh = shareRun('k', work);
  assert.equal(starts.length, 4, 'nothing is left behind once it is quiet');
  release.resolve();
  await fresh;
});
