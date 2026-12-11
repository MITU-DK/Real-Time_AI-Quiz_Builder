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
  assert.deepEqual(socket.data.playerSession, { sessionId: 1, pin, playerId: 5 });
  assert.equal(socket.data.host, undefined);
  assert.equal(room.emit.mock.calls[0].arguments[0], 'player_joined');
});

test('only the joining player receives the credential used for session recovery', async (t) => {
  const { handlers, socket, room, query } = lobby(t);
  await handlers.join_room({ pin, nickname: 'Guest' });
  const [event, credential] = socket.emit.mock.calls[0].arguments;
  assert.equal(event, 'player_registered');
  const digest = require('node:crypto').createHash('sha256').update(credential.resumeToken).digest('hex');
  assert.equal(query.mock.calls[1].arguments[1][2], digest);
  assert.deepEqual(room.emit.mock.calls[0].arguments[1], {
    playerId: 5, nickname: 'Guest', totalPlayers: 1,
  });

  const reconnect = require('../src/socket/handlers/reconnect.handler').handleReconnect;
  reconnect({ to: () => room }, socket);
  delete socket.data.playerSession;
  query.mock.mockImplementation(async (sql, params) => {
    assert.match(sql, /p\.resume_token_hash = \$3/);
    const [id, gamePin, hash] = params;
    return { rows: id === 5 && gamePin === pin && hash === digest
      ? [{ nickname: 'Guest', score: 0, current_question_index: 0, session_id: 1, status: 'lobby_waiting' }]
      : [] };
  });
  t.mock.method(redis, 'hgetall', async () => ({}));
  await handlers.rejoin_room({ pin, playerId: 5 });
  await handlers.rejoin_room({ ...credential, resumeToken: '0'.repeat(64) });
  assert.equal(socket.data.playerSession, undefined);
  await handlers.rejoin_room(credential);
  assert.deepEqual(socket.data.playerSession, { sessionId: 1, pin, playerId: 5 });
});

test('answers require matching socket membership and live session identity', async (t) => {
  const { handlers, socket, room, query } = lobby(t);
  require('../src/socket/handlers/submitAnswer').handleSubmitAnswer({ to: () => room }, socket);
  socket.data.playerSession = { sessionId: 1, pin, playerId: 5 };
  const read = t.mock.method(redis, 'hgetall', async () => ({ session_id: '2', t_deadline: '1' }));
  await handlers.submit_answer({ pin: '654321', questionIndex: 0, selectedOptionIndex: 0 });
  assert.equal(read.mock.callCount(), 0);
  await handlers.submit_answer({ pin, questionIndex: 0, selectedOptionIndex: 0 });
  assert.equal(read.mock.callCount(), 1);
  assert.equal(query.mock.callCount(), 0);
});

test('redelivered answers project the original durable score', async (t) => {
  const { handlers, socket, room, query } = lobby(t);
  require('../src/socket/handlers/submitAnswer').handleSubmitAnswer({ to: () => room }, socket);
  socket.data.playerSession = { sessionId: 1, pin, playerId: 5 };
  const now = Date.now();
  t.mock.method(redis, 'hgetall', async () => ({
    session_id: '1', question_index: '0', t_start: String(now), t_deadline: String(now + 10000),
  }));
  let accepted;
  query.mock.mockImplementation(async (sql, params) => {
    if (sql.includes('SELECT q.id')) {
      return { rows: [{ id: 42, correct_option_index: 1, points: 200, time_limit_seconds: 10 }] };
    }
    if (sql.includes('INSERT INTO responses')) {
      assert.match(sql, /ON CONFLICT \(participant_id, question_id\) DO NOTHING/);
      if (accepted) return { rows: [] };
      accepted = { points_awarded: params[6] };
    }
    return { rows: [accepted] };
  });
  const project = t.mock.method(redis, 'eval', async () => 0);
  project.mock.mockImplementationOnce(async () => 1);
  redis.scard.mock.mockImplementation(async () => 2);
  const answer = { pin, questionIndex: 0, selectedOptionIndex: 1 };
  await handlers.submit_answer(answer);
  await handlers.submit_answer({ ...answer, selectedOptionIndex: 0 });
  assert.ok(accepted.points_awarded > 0);
  assert.equal(project.mock.callCount(), 2);
  assert.deepEqual(project.mock.calls[0].arguments, project.mock.calls[1].arguments);
  assert.equal(project.mock.calls[1].arguments.at(-1), accepted.points_awarded);
  assert.equal(room.emit.mock.callCount(), 1);
});
