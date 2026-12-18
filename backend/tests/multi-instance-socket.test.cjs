const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const http = require('node:http');
const { once } = require('node:events');
const { io: connect } = require('socket.io-client');

// Needs a disposable Redis: set QUIZ_TEST_REDIS_PORT and REDIS_PORT to the same port.
const skip = !process.env.QUIZ_TEST_REDIS_PORT;

const { redis } = require('../src/config/redis');
const { initSocket } = require('../src/socket');

const servers = [];
const clients = [];

async function startServer() {
  const httpServer = http.createServer();
  const io = initSocket(httpServer);
  // Test-only handler: join the same rooms a host and a player would, and say whether the session was recovered.
  io.of('/game').on('connection', async socket => {
    if (!socket.recovered) { await socket.join('R'); await socket.join('R:host'); }
    socket.emit('joined', socket.recovered);
  });
  httpServer.listen(0, '127.0.0.1');
  await once(httpServer, 'listening');
  const server = { io, httpServer, url: `http://127.0.0.1:${httpServer.address().port}/game` };
  servers.push(server);
  return server;
}

async function startClient(server, extra = {}) {
  const client = connect(server.url, { transports: ['websocket'], reconnection: false, forceNew: true, ...extra });
  clients.push(client);
  const joined = once(client, 'joined');
  await Promise.race([joined, once(client, 'connect_error').then(([error]) => { throw error; })]);
  return client;
}

const count = (client, event) => {
  const seen = [];
  client.on(event, (...args) => seen.push(args));
  return seen;
};
const until = async (predicate, ms = 3000) => {
  const deadline = Date.now() + ms;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for condition');
    await new Promise(resolve => setTimeout(resolve, 20));
  }
};

test('a broadcast on one server reaches a room joined through the other server', { skip }, async () => {
  const [a, b] = [await startServer(), await startServer()];
  const [onA, onB] = [await startClient(a), await startClient(b)];
  const [seenA, seenB] = [count(onA, 'probe'), count(onB, 'probe')];

  a.io.of('/game').to('R').emit('probe', 1);
  await until(() => seenB.length === 1);
  b.io.of('/game').to('R:host').emit('probe', 2);
  await until(() => seenA.length === 2 && seenB.length === 2);
  assert.deepEqual(seenB.map(args => args[0]), [1, 2]);
});

test('each client receives a broadcast exactly once', { skip }, async () => {
  const [a, b] = [await startServer(), await startServer()];
  const clientsOnBoth = [await startClient(a), await startClient(b), await startClient(a)];
  const seen = clientsOnBoth.map(client => count(client, 'once'));
  a.io.of('/game').to('R').emit('once', 'x');
  await until(() => seen.every(list => list.length >= 1));
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual(seen.map(list => list.length), [1, 1, 1]);
});

test('a client resumes its session and rooms on the other server after an abrupt disconnect', { skip }, async () => {
  const [a, b] = [await startServer(), await startServer()];
  const first = await startClient(a);
  const seen = count(first, 'probe');
  a.io.of('/game').to('R').emit('probe', 'before');
  await until(() => seen.length === 1);

  // Socket.IO's recovery handshake: the new connection presents the old session ID and the last offset it saw.
  const { _pid: pid, _lastOffset: offset } = first;
  assert.ok(pid && offset, 'client tracked a session ID and an offset');
  first.io.engine.close();
  await new Promise(resolve => setTimeout(resolve, 300)); // let server A persist the session in Redis

  const second = connect(b.url, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { pid, offset } });
  clients.push(second);
  const [recovered] = await once(second, 'joined');
  assert.equal(recovered, true, 'server B recovered the session that server A stored');

  const afterRecovery = count(second, 'probe');
  a.io.of('/game').to('R').emit('probe', 'after');
  await until(() => afterRecovery.length === 1);
});

test('closing the servers releases every adapter connection so the process can exit', { skip }, async () => {
  for (const client of clients) client.close();
  await Promise.all(servers.map(server => server.io.close()));
  redis.disconnect();
});

after(() => { redis.disconnect(); });
