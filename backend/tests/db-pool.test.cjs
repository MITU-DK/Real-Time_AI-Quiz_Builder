const assert = require('node:assert/strict');
const { test } = require('node:test');

// Needs a disposable database: set QUIZ_TEST_DATABASE_URL.
const url = process.env.QUIZ_TEST_DATABASE_URL;

test("the app's own connections do not use the JIT compiler", { skip: !url }, async t => {
  const { hostname, port, username, password, pathname } = new URL(url);
  Object.assign(process.env, { POSTGRES_HOST: hostname, POSTGRES_PORT: port || '5432', POSTGRES_USER: decodeURIComponent(username),
    POSTGRES_PASSWORD: decodeURIComponent(password), POSTGRES_DB: pathname.slice(1) });
  const pool = require('../src/db/pool').default;
  t.after(() => pool.end());
  assert.equal((await pool.query('SHOW jit')).rows[0].jit, 'off');
});
