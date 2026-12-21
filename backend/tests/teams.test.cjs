const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { skip, setupGame } = require('./gameHarness.cjs');

after(() => { try { require('../src/config/redis').redis.disconnect(); } catch { /* not loaded */ } });

// ---- pure rules ----

test('the smallest team gets the next player, ties go to the lowest team number', () => {
  const { pickTeam } = require('../src/services/teams');
  assert.equal(pickTeam([2, 2]), 0);
  assert.equal(pickTeam([3, 2]), 1);
  assert.equal(pickTeam([3, 3, 2, 3]), 2);
  assert.equal(pickTeam([0, 0, 0]), 0);
});

test('players are dealt round-robin by id, so team sizes differ by at most one', () => {
  const { balancedAssignments } = require('../src/services/teams');
  const five = balancedAssignments([9, 3, 5, 1, 7], 2);
  assert.deepEqual([...five.entries()].sort((a, b) => a[0] - b[0]), [[1, 0], [3, 1], [5, 0], [7, 1], [9, 0]]);
  const two = balancedAssignments([4, 8], 4);
  assert.deepEqual([...two.entries()].sort((a, b) => a[0] - b[0]), [[4, 0], [8, 1]], 'fewer players than teams leaves teams empty');
});

test('team score is the average, so a bigger team gets no advantage', () => {
  const { teamStandings } = require('../src/services/teams');
  // Team 1 has three members who total 900 (average 300); Team 2 has one member with 400. The sum would pick Team 1.
  const standings = teamStandings([
    { teamIndex: 0, score: 300 }, { teamIndex: 0, score: 300 }, { teamIndex: 0, score: 300 }, { teamIndex: 1, score: 400 },
  ], 2);
  assert.deepEqual(standings, [
    { teamIndex: 1, name: 'Team 2', members: 1, average: 400 },
    { teamIndex: 0, name: 'Team 1', members: 3, average: 300 },
  ]);
});

test('an empty team is omitted, averages show one decimal, and ties go to the lower team number', () => {
  const { teamStandings } = require('../src/services/teams');
  assert.deepEqual(teamStandings([{ teamIndex: 2, score: 100 }, { teamIndex: 2, score: 101 }], 4),
    [{ teamIndex: 2, name: 'Team 3', members: 2, average: 100.5 }]);
  const tie = teamStandings([{ teamIndex: 1, score: 50 }, { teamIndex: 0, score: 50 }], 2);
  assert.deepEqual(tie.map(t => t.teamIndex), [0, 1]);
  assert.deepEqual(teamStandings([], 3), []);
  assert.deepEqual(teamStandings([{ teamIndex: null, score: 10 }, { teamIndex: 5, score: 10 }], 2), [], 'unassigned or out-of-range members are ignored');
  assert.deepEqual(teamStandings([{ teamIndex: 0, score: 1 }, { teamIndex: 0, score: 1 }, { teamIndex: 0, score: 2 }], 2)[0].average, 1.3);
});

// ---- the lobby, against the real schema ----

async function lobby(t) {
  const game = await setupGame(t, { questions: 2, status: 'lobby_waiting' });
  const { handleTeams } = require('../src/socket/handlers/teams.handler');
  const host = game.hostSocket();
  handleTeams(game.namespace, host);
  const teamsOf = async () => Object.fromEntries((await game.db.query('SELECT id, team_index FROM participants ORDER BY id')).rows.map(r => [r.id, r.team_index]));
  return { ...game, host, teamsOf };
}

test('turning teams on deals everyone out evenly and tells the room', { skip }, async t => {
  const { host, addPlayer, teamsOf, eventsOf, db } = await lobby(t);
  const ids = [];
  for (const name of ['A', 'B', 'C', 'D', 'E']) ids.push(await addPlayer(name));
  await host.fire('set_teams', { pin: '123456', teamCount: 2 });
  const sizes = Object.values(await teamsOf()).reduce((acc, team) => { acc[team] = (acc[team] ?? 0) + 1; return acc; }, {});
  assert.deepEqual(sizes, { 0: 3, 1: 2 });
  assert.equal((await db.query('SELECT team_count FROM game_sessions')).rows[0].team_count, 2);
  const update = eventsOf('teams_updated').at(-1);
  assert.equal(update.room, '123456:host', 'the full split is only for the host screens');
  assert.equal(update.payload.teamCount, 2);
  assert.deepEqual(update.payload.assignments.map(a => a.playerId).sort(), ids);
});

test('a player who joins after teams are on takes the smallest team, and moved players stay moved', { skip }, async t => {
  const { host, addPlayer, teamsOf } = await lobby(t);
  const { assignNewPlayer } = require('../src/services/teams');
  const [a, b, c] = [await addPlayer('A'), await addPlayer('B'), await addPlayer('C')];
  await host.fire('set_teams', { pin: '123456', teamCount: 2 });            // A,C in team 0; B in team 1
  await host.fire('move_player', { pin: '123456', playerId: a, teamIndex: 1 });   // now team 0 = C; team 1 = A,B
  const late = await addPlayer('Late');
  await assignNewPlayer(1, late);
  const teams = await teamsOf();
  assert.deepEqual([teams[a], teams[b], teams[c], teams[late]], [1, 1, 0, 0], 'the late player joined the smaller team 0; A stayed moved');
  const another = await addPlayer('Another');
  await assignNewPlayer(1, another);
  assert.equal((await teamsOf())[another], 0, 'teams are level at 2 and 2, so the lowest team number gets the next player');
  await assignNewPlayer(1, late);   // already placed: nothing changes
  assert.equal((await teamsOf())[late], 0);
});

test('choosing the same number of teams again keeps the host\'s moves; Off clears everything', { skip }, async t => {
  const { host, addPlayer, teamsOf } = await lobby(t);
  const [a] = [await addPlayer('A'), await addPlayer('B'), await addPlayer('C')];
  await host.fire('set_teams', { pin: '123456', teamCount: 3 });
  await host.fire('move_player', { pin: '123456', playerId: a, teamIndex: 2 });
  await host.fire('set_teams', { pin: '123456', teamCount: 3 });
  assert.equal((await teamsOf())[a], 2);
  await host.fire('set_teams', { pin: '123456', teamCount: 2 });   // a different count deals again
  assert.ok(Object.values(await teamsOf()).every(team => team === 0 || team === 1));
  await host.fire('set_teams', { pin: '123456', teamCount: 0 });
  assert.ok(Object.values(await teamsOf()).every(team => team === null));
});

test('only the host can change teams, only in the lobby, and only to real teams', { skip }, async t => {
  const game = await lobby(t);
  const { host, addPlayer, teamsOf, db, namespace, hostSocket, playerSocket } = game;
  const { handleTeams } = require('../src/socket/handlers/teams.handler');
  const a = await addPlayer('A');
  await host.fire('set_teams', { pin: '123456', teamCount: 2 });
  const before = await teamsOf();

  const refused = async (socket, event, payload) => {
    const errors = socket.sent.length;
    await socket.fire(event, payload);
    assert.equal(socket.sent.length, errors + 1, `${event} ${JSON.stringify(payload)} should be refused with an error`);
    assert.equal(socket.sent.at(-1).event, 'error');
  };
  const player = playerSocket(a); handleTeams(namespace, player);
  await refused(player, 'set_teams', { pin: '123456', teamCount: 4 });
  const otherHost = hostSocket('123456', 2); handleTeams(namespace, otherHost);
  await refused(otherHost, 'set_teams', { pin: '123456', teamCount: 4 });
  const wrongPin = hostSocket('999999'); handleTeams(namespace, wrongPin);
  await refused(wrongPin, 'move_player', { pin: '123456', playerId: a, teamIndex: 0 });
  await refused(host, 'move_player', { pin: '123456', playerId: a, teamIndex: 2 });       // only 2 teams exist
  await refused(host, 'move_player', { pin: '123456', playerId: 9999, teamIndex: 0 });    // not in this game
  assert.deepEqual(await teamsOf(), before);

  await db.query("UPDATE game_sessions SET status = 'in_progress'");
  await refused(host, 'set_teams', { pin: '123456', teamCount: 4 });
  await refused(host, 'move_player', { pin: '123456', playerId: a, teamIndex: 1 });
  assert.deepEqual(await teamsOf(), before, 'a started game keeps its teams');
  assert.equal((await db.query('SELECT team_count FROM game_sessions')).rows[0].team_count, 2);
});

test('joining through the real join handler puts the player on a team and tells the room', { skip }, async t => {
  const { namespace, makeSocket, host, addPlayer, teamsOf, eventsOf } = await lobby(t);
  const { handleConnection } = require('../src/socket/handlers/connection.handler');
  const { redis } = require('../src/config/redis');
  const { presenceKey } = require('../src/services/presence');
  t.after(() => redis.del(presenceKey('123456')));
  await addPlayer('Existing'); await addPlayer('Other');
  await host.fire('set_teams', { pin: '123456', teamCount: 2 });

  const socket = makeSocket({});
  handleConnection(namespace, socket);
  await socket.fire('join_room', { pin: '123456', nickname: 'Newbie' });
  const registered = socket.sent.find(m => m.event === 'player_registered');
  assert.ok(registered, 'the player joined');
  const teams = await teamsOf();
  assert.ok([0, 1].includes(teams[registered.payload.playerId]));
  const update = eventsOf('teams_updated').at(-1);
  assert.ok(update.payload.assignments.some(a => a.playerId === registered.payload.playerId));
});

test('players joining at the same moment still end up on balanced teams', { skip }, async t => {
  const { host, addPlayer, teamsOf } = await lobby(t);
  const { assignNewPlayer } = require('../src/services/teams');
  await host.fire('set_teams', { pin: '123456', teamCount: 3 });
  const ids = [];
  for (let i = 0; i < 9; i++) ids.push(await addPlayer('P' + i));
  await Promise.all(ids.map(id => assignNewPlayer(1, id)));
  const sizes = Object.values(await teamsOf()).reduce((acc, team) => { acc[team] = (acc[team] ?? 0) + 1; return acc; }, {});
  assert.deepEqual(sizes, { 0: 3, 1: 3, 2: 3 });
});
