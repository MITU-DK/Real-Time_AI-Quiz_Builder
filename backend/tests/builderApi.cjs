// A signed-in HTTP client for the app, on top of the shared throwaway game database.
const { once } = require('node:events');
const { setupGame } = require('./gameHarness.cjs');

async function setupApi(t, options) {
  const game = await setupGame(t, options);
  const app = require('../src/app').default;
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = 'http://127.0.0.1:' + server.address().port;
  const { signToken } = require('../src/controllers/auth/utils');
  const auth = userId => ({ Authorization: 'Bearer ' + signToken(userId, `u${userId}@x.test`) });
  const call = async (method, path, body, user = 1) => {
    const res = await fetch(root + path, { method, headers: { 'Content-Type': 'application/json', ...auth(user) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  return { ...game, root, auth, call };
}

// One question of every type, as the builder sends them. The right sequence of an "order" question is the order given.
const EVERY_TYPE = [
  { type: 'single', question_text: 'Pick B', options: ['A', 'B', 'C'], correct_option_index: 1, time_limit_seconds: 20, points: 1000 },
  { type: 'true_false', question_text: 'Water is wet', options: ['True', 'False'], correct_option_index: 0, time_limit_seconds: 20, points: 1000 },
  { type: 'multi', question_text: 'Even numbers', options: ['2', '3', '4', '5'], answer: [0, 2], time_limit_seconds: 20, points: 1000 },
  { type: 'order', question_text: 'Smallest first', options: ['one', 'two', 'three', 'four'], time_limit_seconds: 20, points: 1000 },
  { type: 'text', question_text: 'Capital of France', options: [], answer: ['Paris', 'City of Paris'], time_limit_seconds: 20, points: 1000 },
];

module.exports = { setupApi, EVERY_TYPE };
