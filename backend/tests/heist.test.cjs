const assert = require('node:assert/strict');
const { test } = require('node:test');
const { skip, setupGame } = require('./gameHarness.cjs');
const { heistGame, PIN } = require('./heistGame.cjs');

test('only the host picks the game, only in the lobby', { skip }, async t => {
  const game = await setupGame(t);
  const { handleHeist } = require('../src/socket/handlers/heist.handler');
  const mode = async () => (await game.db.query('SELECT mode FROM game_sessions')).rows[0].mode;
  const host = game.hostSocket(), stranger = game.hostSocket(PIN, 2), player = game.playerSocket(1);
  for (const socket of [host, stranger, player]) handleHeist(game.namespace, socket);
  assert.equal(await mode(), 'classic');
  await stranger.fire('set_mode', { pin: PIN, mode: 'heist' });
  await player.fire('set_mode', { pin: PIN, mode: 'heist' });
  assert.equal(await mode(), 'classic');
  await host.fire('set_mode', { pin: PIN, mode: 'heist' });
  assert.equal(await mode(), 'heist');
  assert.deepEqual(game.eventsOf('mode_updated'), [{ room: PIN, event: 'mode_updated', payload: { mode: 'heist' } }]);
  await game.db.query("UPDATE game_sessions SET status = 'in_progress'");
  await host.fire('set_mode', { pin: PIN, mode: 'classic' });
  assert.equal(await mode(), 'heist');
  assert.equal(host.sent.at(-1).event, 'error');
});

test('a right answer earns three closed chests and a wrong one none', { skip }, async t => {
  const g = await heistGame(t);
  const result = await g.round({ Ann: true, Bob: true, Cy: false });
  assert.equal(result.heist.chests, 2);
  assert.ok(result.heist.tDeadline > Date.now());
  assert.doesNotMatch(JSON.stringify(result), /boxes|"kind"/);          // nothing about what is inside
  assert.equal((await g.session()).phase, 'heist');
  const { rows } = await g.db.query('SELECT participant_id, boxes FROM heist_chests ORDER BY participant_id');
  assert.deepEqual(rows.map(r => r.participant_id), [g.players.Ann.id, g.players.Bob.id]);
  for (const { boxes } of rows) {
    assert.deepEqual(boxes.map(b => b.kind + b.amount).sort(), ['points250', 'points500', 'steal500']);   // a 1000-point question
  }
});

test('a round nobody got right, and a classic game, have no heist', { skip }, async t => {
  const g = await heistGame(t);
  const none = await g.round({ Ann: false, Bob: false });
  assert.equal(none.heist, null);
  assert.equal((await g.session()).phase, 'results');
  await g.db.query("UPDATE game_sessions SET mode = 'classic', phase = 'question'");
  assert.equal((await g.round({ Ann: true }, 1)).heist, null);
  assert.equal((await g.session()).phase, 'final');
});

test('a points chest pays once, shows all three boxes, and cannot be swapped', { skip }, async t => {
  const g = await heistGame(t);
  await g.round({ Ann: true, Bob: true });
  const first = await g.open('Ann', 'points', 500);
  assert.equal(first.status, 'open');
  assert.deepEqual([first.chest.done, first.chest.gained, first.chest.boxes.length], [true, 500, 3]);
  const again = await g.open('Ann', 'points', 250);
  assert.deepEqual(again.chest, first.chest);
  assert.equal((await g.scores()).Ann, 1500);
  assert.equal((await g.call('Cy', 'open_chest', { box: 0 })).status, 'closed');     // Cy has no chest
});

test('a theft moves points from one player to the other, once', { skip }, async t => {
  const g = await heistGame(t);
  await g.round({ Ann: true, Bob: true, Cy: false });
  const opened = await g.open('Ann', 'steal');
  assert.equal(opened.chest.done, false);
  assert.deepEqual(opened.targets, [{ playerId: g.players.Bob.id, nickname: 'Bob', score: 1000 }]);   // Cy has nothing to take
  assert.equal((await g.steal('Ann', 'Cy')).status, 'empty');
  assert.equal((await g.steal('Ann', 'Ann')).status, 'refused');
  const done = await g.steal('Ann', 'Bob');
  assert.deepEqual([done.status, done.chest.stolen, done.chest.victim, done.chest.done], ['open', 500, 'Bob', true]);
  assert.equal((await g.steal('Ann', 'Bob')).chest.stolen, 500);       // asked twice, taken once
  assert.deepEqual(await g.scores(), { Ann: 1500, Bob: 500, Cy: 0 });
  assert.deepEqual(g.eventsOf('heist_move').map(e => e.payload), [{ nickname: 'Ann', victim: 'Bob', amount: 500, finished: 1, chests: 2 }]);
  assert.notEqual(g.eventsOf('heist_move')[0].room, PIN);              // host screens only
});

test('a thief must first have opened the steal box, and cannot rob a teammate or another game', { skip }, async t => {
  const g = await heistGame(t, { teams: [0, 0, 1] });
  await g.round({ Ann: true, Bob: true, Cy: true });
  assert.equal((await g.steal('Ann', 'Cy')).status, 'refused');
  const opened = await g.open('Ann', 'steal');
  assert.deepEqual(opened.targets.map(x => x.nickname), ['Cy']);
  assert.equal((await g.steal('Ann', 'Bob')).status, 'refused');
  await g.db.query("INSERT INTO game_sessions(quiz_id,host_id,pin) VALUES (1,1,'654321')");
  const other = (await g.db.query("INSERT INTO participants(session_id,nickname) VALUES (2,'Zed') RETURNING id")).rows[0].id;
  assert.equal((await g.call('Ann', 'steal_from', { playerId: other })).status, 'refused');
  assert.deepEqual(await g.scores().then(s => [s.Ann, s.Bob, s.Cy]), [1000, 1000, 1000]);
});

test('with nobody to rob, the steal box pays the small prize', { skip }, async t => {
  const g = await heistGame(t);
  await g.round({ Ann: true, Bob: false, Cy: false });
  const opened = await g.open('Ann', 'steal');
  assert.deepEqual([opened.chest.done, opened.chest.gained], [true, 250]);
});

test('the heist ends early once every chest is finished, and the leaderboard includes it', { skip }, async t => {
  const g = await heistGame(t);
  await g.round({ Ann: true, Bob: true });
  await g.open('Bob', 'points', 250);
  const left = async () => (await g.db.query('SELECT EXTRACT(EPOCH FROM due_at - clock_timestamp())::float AS s FROM game_sessions')).rows[0].s;
  assert.ok(await left() > 10);
  await g.open('Ann', 'steal');
  await g.steal('Ann', 'Bob');
  assert.ok(await left() <= 2, 'two seconds are left, for the last player to see what they got');
  await g.db.query('UPDATE game_sessions SET due_at = clock_timestamp()');
  const { runDueTransitions } = require('../src/services/scheduler.service');
  await Promise.all([runDueTransitions(g.namespace, { instanceId: 'a' }), runDueTransitions(g.namespace, { instanceId: 'b' })]);
  const [end, ...more] = g.eventsOf('heist_end');
  assert.equal(more.length, 0);
  assert.equal(end.room, PIN + ':host', 'the full standings are only for the host screens');
  assert.deepEqual(end.payload.leaderboard.map(e => [e.nickname, e.score]), [['Ann', 1500], ['Bob', 750], ['Cy', 0]]);
  assert.deepEqual(end.payload.moves, [{ playerId: g.players.Ann.id, victimId: g.players.Bob.id, amount: 500 },
    { playerId: g.players.Bob.id, victimId: null, amount: 250 }]);
  assert.equal((await g.session()).phase, 'results');
  assert.equal((await g.call('Ann', 'open_chest', { box: 0 })).status, 'closed');
});

test('the scheduler ends a heist that ran out of time, and the last one decides the final ranking', { skip }, async t => {
  const g = await heistGame(t, { questions: 1 });
  await g.round({ Ann: true, Bob: true });
  assert.equal((await g.session()).status, 'in_progress');
  await g.open('Bob', 'steal');
  await g.steal('Bob', 'Ann');
  await g.db.query("UPDATE game_sessions SET due_at = now() - interval '1 second'");
  assert.equal((await g.open('Ann', 'points', 500)).status, 'closed');  // too late
  const { runDueTransitions } = require('../src/services/scheduler.service');
  await runDueTransitions(g.namespace, { instanceId: 'a' });
  assert.equal(g.eventsOf('heist_end').length, 1);
  const { status, phase } = await g.session();
  assert.deepEqual([status, phase], ['game_finished', 'final']);
  const { rows } = await g.db.query('SELECT nickname, score, final_rank FROM participants ORDER BY final_rank');
  assert.deepEqual(rows.map(r => [r.nickname, r.score]), [['Bob', 1500], ['Ann', 500], ['Cy', 0]]);
});

test('a refresh in the middle of a theft brings back the open box and whom to rob, but never the closed ones', { skip }, async t => {
  const g = await heistGame(t);
  await g.round({ Ann: true, Bob: true });
  const { redis } = require('../src/config/redis');
  t.mock.method(redis, 'hkeys', async () => []);
  const { restoreGame } = require('../src/services/gameSnapshot');
  const snapshot = async name => {
    const socket = g.makeSocket({});
    await restoreGame(socket, 1, PIN, name && g.players[name].id);
    return socket.sent.find(e => e.event === 'reconciled').payload;
  };
  await g.open('Ann', 'steal');
  const ann = await snapshot('Ann');
  assert.deepEqual([ann.phase, ann.mode, ann.myCorrect, ann.correctOptionIndex], ['heist', 'heist', true, 0]);
  assert.equal(ann.heist.chests, 2);
  assert.equal(ann.heist.mine.boxes.length, 3);
  assert.deepEqual(ann.heist.targets.map(x => x.nickname), ['Bob']);
  const bob = await snapshot('Bob');
  assert.deepEqual(bob.heist.mine, { picked: null, boxes: null, gained: 0, stolen: 0, victim: null, done: false });
  assert.equal((await snapshot('Cy')).heist.mine, null);
  assert.equal((await snapshot()).heist.mine, null);                    // the host
});
