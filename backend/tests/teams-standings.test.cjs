const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { skip, setupGame, fakeNamespace } = require('./gameHarness.cjs');

after(() => { try { require('../src/config/redis').redis.disconnect(); } catch { /* not loaded */ } });

// Three players in two teams: Team 1 has Ann and Bo (300 each, total 600), Team 2 has Cy alone with 400.
// A sum would put Team 1 first; the average puts Team 2 first.
async function unevenGame(t, { teamCount = 2, status = 'in_progress', phase = 'question' } = {}) {
  const game = await setupGame(t, { questions: 1, status, phase });
  await game.db.query('UPDATE game_sessions SET team_count = $1', [teamCount]);
  const ann = await game.addPlayer('Ann', { teamIndex: 0 });
  const bo = await game.addPlayer('Bo', { teamIndex: 0 });
  const cy = await game.addPlayer('Cy', { teamIndex: 1 });
  const answer = (player, points) => game.db.query(
    `INSERT INTO responses(session_id,participant_id,question_id,selected_option_index,is_correct,response_time_ms,points_awarded)
     VALUES (1,$1,1,0,true,1000,$2)`, [player, points]);
  await answer(ann, 300); await answer(bo, 300); await answer(cy, 400);
  return { ...game, ann, bo, cy };
}

test('question_end ranks teams by average, so the smaller team with the higher average wins', { skip }, async t => {
  const { namespace, eventsOf, ann, cy } = await unevenGame(t);
  const { endQuestion } = require('../src/socket/handlers/endQuestion');
  await endQuestion(namespace, '123456', 1, 0);
  const end = eventsOf('question_end')[0].payload;
  assert.deepEqual(end.teams, [
    { teamIndex: 1, name: 'Team 2', members: 1, average: 400 },
    { teamIndex: 0, name: 'Team 1', members: 2, average: 300 },
  ]);
  assert.equal(end.leaderboard.find(e => e.playerId === ann).teamIndex, 0);
  assert.equal(end.leaderboard.find(e => e.playerId === cy).teamIndex, 1);
  assert.equal(end.leaderboard[0].playerId, cy, 'the individual leaderboard is unchanged');
});

test('a game without teams sends an empty team list and nothing else changes', { skip }, async t => {
  const { namespace, eventsOf, db } = await unevenGame(t, { teamCount: 0 });
  await db.query('UPDATE participants SET team_index = NULL');
  const { endQuestion } = require('../src/socket/handlers/endQuestion');
  await endQuestion(namespace, '123456', 1, 0);
  const end = eventsOf('question_end')[0].payload;
  assert.deepEqual(end.teams, []);
  assert.equal(end.leaderboard.length, 3);
});

test('the final standings and the stored results include teams, and an empty team is not listed', { skip }, async t => {
  const { namespace, db } = await unevenGame(t, { teamCount: 3 });   // Team 3 has nobody
  const { endQuestion } = require('../src/socket/handlers/endQuestion');
  await endQuestion(namespace, '123456', 1, 0);
  const { loadFinalStandings } = require('../src/services/standings');
  const final = await loadFinalStandings(1);
  assert.deepEqual(final.teams.map(team => [team.name, team.members, team.average]), [['Team 2', 1, 400], ['Team 1', 2, 300]]);
  assert.deepEqual(final.finalLeaderboard.map(e => [e.nickname, e.teamIndex]), [['Cy', 1], ['Bo', 0], ['Ann', 0]]);

  const { getGameResults } = require('../src/controllers/game/results');
  const res = { status(code) { this.code = code; return this; }, json(value) { this.body = value; } };
  await getGameResults({ params: { pin: '123456' }, user: { userId: 1 } }, res);
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.teams.map(team => team.name), ['Team 2', 'Team 1']);
  assert.equal(res.body.players.find(p => p.nickname === 'Cy').teamIndex, 1);
  assert.equal((await db.query('SELECT 1 FROM participants WHERE final_rank IS NOT NULL')).rowCount, 3);
});

test('a team whose members have all left the room keeps its standing when someone reconnects', { skip }, async t => {
  const { makeSocket, cy, ann } = await unevenGame(t);
  const { endQuestion } = require('../src/socket/handlers/endQuestion');
  const { restoreGame } = require('../src/services/gameSnapshot');
  const { redis } = require('../src/config/redis');
  const { presenceKey } = require('../src/services/presence');
  await redis.del(presenceKey('123456'));                       // nobody is connected: Ann and Bo (all of Team 1) are gone
  await endQuestion(fakeNamespace(() => ({ emit() {} })), '123456', 1, 0);

  const host = makeSocket({});
  await restoreGame(host, 1, '123456');
  const snapshot = host.sent.find(m => m.event === 'reconciled').payload;
  assert.equal(snapshot.phase, 'game_over');
  assert.deepEqual(snapshot.teams.map(team => [team.name, team.members, team.average]), [['Team 2', 1, 400], ['Team 1', 2, 300]]);
  assert.equal(snapshot.teamCount, 2);
  assert.deepEqual(snapshot.assignments.map(a => [a.playerId, a.teamIndex]).sort((a, b) => a[0] - b[0]), [[ann, 0], [ann + 1, 0], [cy, 1]]);
});

test('a reconnecting lobby player is told the teams', { skip }, async t => {
  const game = await setupGame(t, { questions: 1, status: 'lobby_waiting' });
  await game.db.query('UPDATE game_sessions SET team_count = 2');
  const a = await game.addPlayer('A', { teamIndex: 1 });
  const { restoreGame } = require('../src/services/gameSnapshot');
  const socket = game.makeSocket({});
  await restoreGame(socket, 1, '123456', a);
  const snapshot = socket.sent.find(m => m.event === 'reconciled').payload;
  assert.equal(snapshot.phase, 'lobby');
  assert.equal(snapshot.teamCount, 2);
  assert.deepEqual(snapshot.assignments, [{ playerId: a, teamIndex: 1 }]);
  assert.deepEqual(snapshot.teams, []);
});
