const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { randomInt } = require('node:crypto');

// Needs a disposable Redis: set QUIZ_TEST_REDIS_PORT and REDIS_PORT to the same port.
const skip = !process.env.QUIZ_TEST_REDIS_PORT;

const { redis } = require('../src/config/redis');
after(() => { redis.disconnect(); });

const freshPin = () => String(randomInt(100000, 1000000));

function setup(pin, playerId = 1) {
  const { handleReaction } = require('../src/socket/handlers/reaction.handler');
  const sent = [];
  const namespace = { to: room => ({ emit: (event, payload) => sent.push({ room, event, payload }) }) };
  const handlers = new Map();
  const socket = {
    data: { playerSession: { sessionId: 1, pin, playerId }, nickname: 'Ann' },
    on: (event, handler) => handlers.set(event, handler), emit: (event, payload) => sent.push({ room: 'self', event, payload }),
  };
  handleReaction(namespace, socket);
  return { sent, send: payload => handlers.get('send_reaction')(payload) };
}

test('there are exactly five reactions', () => {
  const { ALLOWED_REACTIONS } = require('../src/config/reactions');
  assert.equal(ALLOWED_REACTIONS.length, 5);
  assert.equal(new Set(ALLOWED_REACTIONS).size, 5);
});

test('a reaction goes to the host room only, with the sender nickname', { skip }, async () => {
  const pin = freshPin();
  const { sent, send } = setup(pin);
  await send({ pin, emoji: '🔥' });
  assert.deepEqual(sent, [{ room: `${pin}:host`, event: 'reaction', payload: { emoji: '🔥', nickname: 'Ann' } }]);
});

test('a made-up emoji, another game, or a non-member is not relayed', { skip }, async () => {
  const pin = freshPin();
  const { sent, send } = setup(pin);
  await send({ pin, emoji: '💣' });
  await send({ pin, emoji: '🔥🔥' });
  await send({ pin: freshPin(), emoji: '🔥' });
  assert.deepEqual(sent.filter(m => m.event === 'reaction'), []);

  const { handleReaction } = require('../src/socket/handlers/reaction.handler');
  const handlers = new Map();
  const seen = [];
  handleReaction({ to: () => ({ emit: (...args) => seen.push(args) }) }, { data: {}, on: (e, h) => handlers.set(e, h), emit: () => {} });
  await handlers.get('send_reaction')({ pin, emoji: '🔥' });
  assert.deepEqual(seen, [], 'a socket that has not joined a game cannot react');
});

test('one reaction per second per player, and other players are not affected', { skip }, async () => {
  const pin = freshPin();
  const ann = setup(pin, 1);
  const bob = setup(pin, 2);
  await ann.send({ pin, emoji: '👍' });
  await ann.send({ pin, emoji: '😂' });          // inside the second: dropped
  await bob.send({ pin, emoji: '😮' });          // a different player: delivered
  assert.equal(ann.sent.filter(m => m.event === 'reaction').length, 1);
  assert.equal(bob.sent.filter(m => m.event === 'reaction').length, 1);
  await new Promise(resolve => setTimeout(resolve, 1100));
  await ann.send({ pin, emoji: '👏' });
  assert.equal(ann.sent.filter(m => m.event === 'reaction').length, 2, 'allowed again after a second');
});

test('reactions are not stored anywhere', () => {
  const source = require('node:fs').readFileSync(require.resolve('../src/socket/handlers/reaction.handler.ts'), 'utf8');
  assert.doesNotMatch(source, /pool\.|INSERT|UPDATE/);
});

test('the packet check accepts only the five emoji and a pin', () => {
  const { validateEvents } = require('../src/socket/validateEvent');
  let middleware;
  const errors = [];
  validateEvents({ use: fn => { middleware = fn; }, emit: (_, e) => errors.push(e) });
  let passed = 0;
  const next = () => { passed++; };
  middleware(['send_reaction', { pin: '123456', emoji: '🔥' }], next);
  middleware(['send_reaction', { pin: '123456', emoji: '💣' }], next);
  middleware(['send_reaction', { pin: '123456' }], next);
  middleware(['send_reaction', { pin: 'abc', emoji: '🔥' }], next);
  assert.equal(passed, 1);
  assert.equal(errors.length, 3);
});
