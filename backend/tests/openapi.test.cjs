const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

const app = require('../src/app').default;
const specPath = path.join(__dirname, '../openapi.yaml');
const loadSpec = () => YAML.parse(fs.readFileSync(specPath, 'utf8'));

// Walks Express's routing table and returns "METHOD /full/path" with :id written as {id}.
function listRoutes(stack, prefix = '') {
  const found = [];
  for (const layer of stack) {
    if (layer.route) {
      for (const method of Object.keys(layer.route.methods)) {
        found.push(`${method.toUpperCase()} ${prefix}${layer.route.path}`.replace(/:(\w+)/g, '{$1}'));
      }
    } else if (layer.name === 'router' && layer.handle.stack) {
      const mount = layer.regexp.source.replace('^', '').replace('\\/?(?=\\/|$)', '').replace(/\\\//g, '/');
      found.push(...listRoutes(layer.handle.stack, prefix + mount));
    }
  }
  return found;
}

const realRoutes = () => listRoutes(app._router.stack)
  .map(route => route.replace(/\/$/, '') || route)
  .filter(route => !route.includes(' /api/docs'));

const METHODS = ['get', 'post', 'put', 'delete', 'patch'];
const specRoutes = spec => Object.entries(spec.paths).flatMap(([route, operations]) =>
  Object.keys(operations).filter(key => METHODS.includes(key))
    .map(method => `${method.toUpperCase()} ${route}`));

test('the route finder sees the real API', () => {
  const routes = realRoutes();
  for (const expected of ['POST /api/auth/login', 'GET /api/quizzes/{id}', 'GET /api/jobs/{id}', 'GET /api/game/{pin}/results', 'GET /ready']) {
    assert.ok(routes.includes(expected), `route finder missed ${expected}; found ${routes.join(', ')}`);
  }
});

test('every route has an OpenAPI entry and every entry is a real route', () => {
  const spec = loadSpec();
  const real = new Set(realRoutes());
  const documented = new Set(specRoutes(spec));
  const undocumented = [...real].filter(route => !documented.has(route));
  const phantom = [...documented].filter(route => !real.has(route));
  assert.deepEqual(undocumented, [], `routes missing from openapi.yaml: ${undocumented.join(', ')}`);
  assert.deepEqual(phantom, [], `openapi.yaml lists routes that do not exist: ${phantom.join(', ')}`);
});

test('every operation documents its responses and signed-in routes declare bearer auth', () => {
  const spec = loadSpec();
  assert.match(spec.openapi, /^3\./);
  const openRoutes = new Set(['POST /api/auth/register', 'POST /api/auth/login', 'GET /health', 'GET /ready',
    'GET /api/a/{code}', 'POST /api/a/{code}/start', 'GET /api/images/{id}',
    'GET /api/library', 'GET /api/library/{id}', 'POST /api/practice']);
  for (const [route, operations] of Object.entries(spec.paths)) {
    for (const [method, operation] of Object.entries(operations).filter(([key]) => METHODS.includes(key))) {
      const name = `${method.toUpperCase()} ${route}`;
      assert.ok(operation.summary, `${name} needs a summary`);
      assert.ok(operation.responses && Object.keys(operation.responses).length, `${name} needs responses`);
      if (!openRoutes.has(name)) assert.ok(operation.security?.length, `${name} must declare its security`);
    }
  }
});

test('the docs page and the JSON spec are served without inline scripts', async t => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const root = `http://127.0.0.1:${server.address().port}`;

  const page = await fetch(root + '/api/docs');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  const html = await page.text();
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), 'no inline <script> (the default CSP would block it)');

  const json = await (await fetch(root + '/api/docs/openapi.json')).json();
  assert.deepEqual(json.paths, loadSpec().paths);
  assert.equal((await fetch(root + '/api/docs/assets/swagger-ui-bundle.js', { method: 'HEAD' })).status, 200);
});
