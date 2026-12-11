const assert = require('node:assert/strict');
const { test } = require('node:test');
const { signToken } = require('../src/controllers/auth/utils');
const { handleConnection } = require('../src/socket/handlers/connection.handler');
const { handleStartGame } = require('../src/socket/handlers/startGame');
const pool = require('../src/db/pool').default;
const { redis } = require('../src/config/redis');

const pin = '123456';
const session = { id: 1, host_id: 12, status: 'lobby_waiting', total_questions: '1' };

function lobby(t) {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-only-host-auth';
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  const handlers = {};
  const socket = {
    data: {}, on: (event, fn) => { handlers[event] = fn; },
    join: t.mock.fn(), emit: t.mock.fn(),
  };
  const room = { emit: t.mock.fn() };
  const namespace = { to: () => room };
  const query = t.mock.method(pool, 'query', async (sql) => ({
    rows: sql.includes('INSERT INTO participants') ? [{ id: 5 }] : [session],
  }));
  for (const method of ['scard', 'sadd', 'hset', 'expire']) {
    t.mock.method(redis, method, async () => 1);
  }
  t.mock.method(redis, 'smembers', async () => []);
  handleConnection(namespace, socket);
  handleStartGame(namespace, socket);
  return { handlers, socket, room, query };
}

test('authenticated owner can start only the lobby they joined', async (t) => {
  const { handlers, socket, room } = lobby(t);
  await handlers.join_as_host({ pin, token: signToken(12, 'owner@example.test') });
  assert.deepEqual(socket.join.mock.calls[0].arguments, [pin]);
  await handlers.start_game({ pin: '654321' });
  assert.equal(room.emit.mock.callCount(), 0);
  t.mock.method(global, 'setTimeout', () => {});
  await handlers.start_game({ pin });
  assert.equal(room.emit.mock.calls[0].arguments[0], 'show_countdown');
  socket.data.host.expiresAt = Date.now();
  await handlers.start_game({ pin });
  assert.equal(room.emit.mock.callCount(), 1);
});

test('missing credentials and another signed-in host receive no host grant', async (t) => {
  const { handlers, socket, room, query } = lobby(t);
  await handlers.join_as_host({ pin });
  assert.equal(query.mock.callCount(), 0);
  await handlers.join_as_host({ pin, token: signToken(99, 'other@example.test') });
  await handlers.start_game({ pin });
  assert.equal(socket.data.host, undefined);
  assert.equal(socket.join.mock.callCount(), 0);
  assert.equal(room.emit.mock.callCount(), 0);
});

test('a guest can join as a player without acquiring host privileges', async (t) => {
  const { handlers, socket, room } = lobby(t);
  await handlers.join_room({ pin, nickname: 'Guest' });
  assert.equal(socket.data.playerId, 5);
  assert.equal(socket.data.host, undefined);
  assert.equal(room.emit.mock.calls[0].arguments[0], 'player_joined');
});
