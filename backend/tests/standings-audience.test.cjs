const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const http = require('node:http');
const { once } = require('node:events');
const { io: connect } = require('socket.io-client');
const { redis } = require('../src/config/redis');
const { initSocket } = require('../src/socket');
const { announce } = require('../src/services/audience');

// Needs a disposable Redis: set QUIZ_TEST_REDIS_PORT and REDIS_PORT to the same port.
const skip = !process.env.QUIZ_TEST_REDIS_PORT;
const PIN = '246810';
const open = [];
after(async () => {
  for (const { client } of open) client?.disconnect();
  for (const { io } of open) if (io) await new Promise(resolve => io.close(resolve));
  redis.disconnect();
});

async function startServer() {
  const httpServer = http.createServer();
  const io = initSocket(httpServer);
  httpServer.listen(0, '127.0.0.1');
  await once(httpServer, 'listening');
  open.push({ io });
  return { namespace: io.of('/game'), url: `http://127.0.0.1:${httpServer.address().port}/game` };
}

// Connects a screen in the rooms the real handlers would put it in. A playerId of null is the host.
async function connectScreen(server, playerId) {
  const client = connect(server.url, { transports: ['websocket'], reconnection: false, forceNew: true });
  open.push({ client });
  const [[socket]] = await Promise.all([once(server.namespace, 'connection'), once(client, 'connect')]);
  if (playerId === null) await socket.join([PIN, PIN + ':host']);
  else { socket.data.playerSession = { sessionId: 1, pin: PIN, playerId }; await socket.join(PIN); }
  const got = [];
  client.onAny((event, payload) => got.push([event, payload]));
  return got;
}

const board = Array.from({ length: 40 }, (_, i) => ({ playerId: i + 1, nickname: 'P' + (i + 1), score: 1000 - i }));

test('every screen on both servers gets its own part of the standings, once', { skip }, async () => {
  const [a, b] = [await startServer(), await startServer()];
  const host = await connectScreen(b, null);
  const [second, last, stranger] = [await connectScreen(a, 2), await connectScreen(b, 40), await connectScreen(b, 99)];
  await new Promise(r => setTimeout(r, 300)); // the servers hear about each other

  announce(a.namespace, PIN, 'question_end', { questionIndex: 0, correctOptionIndex: 1, correctAnswer: null, explanation: null, leaderboard: board, teams: [], heist: null });
  announce(a.namespace, PIN, 'heist_end', { questionIndex: 0, leaderboard: board, teams: [], moves: [
    { playerId: 40, victimId: 2, amount: 50 }, { playerId: 7, victimId: null, amount: 9 }, { playerId: 8, victimId: 9, amount: 3 }] });
  announce(a.namespace, PIN, 'teams_updated', { teamCount: 2, assignments: [{ playerId: 2, teamIndex: 0 }, { playerId: 40, teamIndex: 1 }] });
  announce(a.namespace, PIN, 'game_over', { finalLeaderboard: board, teams: [] });
  const screens = [host, second, last, stranger];
  for (let n = 0; n < 150 && screens.some(got => got.length < 4); n++) await new Promise(r => setTimeout(r, 20));
  await new Promise(r => setTimeout(r, 200)); // a second copy would arrive now
  for (const got of screens) assert.deepEqual(got.map(([event]) => event).sort(), ['game_over', 'heist_end', 'question_end', 'teams_updated']);

  const of = got => Object.fromEntries(got);
  assert.equal(of(host).question_end.leaderboard.length, 40);
  assert.equal(of(host).question_end.you, undefined);
  assert.equal(of(host).heist_end.moves.length, 3);
  assert.equal(of(host).teams_updated.assignments.length, 2);

  const top = board.slice(0, 5);
  assert.deepEqual([of(second).question_end.leaderboard, of(second).question_end.you], [top, { rank: 2, players: 40 }]);
  assert.equal(of(second).question_end.correctOptionIndex, 1);
  assert.deepEqual([of(last).question_end.leaderboard, of(last).question_end.you], [[...top, board[39]], { rank: 40, players: 40 }]);
  assert.deepEqual([of(last).game_over.finalLeaderboard, of(last).game_over.you], [[...top, board[39]], { rank: 40, players: 40 }]);
  assert.deepEqual([of(stranger).game_over.finalLeaderboard, of(stranger).game_over.you], [top, { rank: null, players: 40 }]);

  // The thief and the victim both hear about the theft, with the other's name. Nobody hears about other people's.
  assert.deepEqual([of(last).heist_end.moves.length, of(last).heist_end.people], [1, [{ playerId: 2, nickname: 'P2' }]]);
  assert.deepEqual([of(second).heist_end.moves.length, of(second).heist_end.people], [1, [{ playerId: 40, nickname: 'P40' }]]);
  assert.deepEqual([of(stranger).heist_end.moves, of(stranger).heist_end.people], [[], []]);
  assert.deepEqual(of(last).teams_updated, { teamCount: 2, assignments: [{ playerId: 40, teamIndex: 1 }] });
  assert.deepEqual(of(stranger).teams_updated.assignments, []);
});
