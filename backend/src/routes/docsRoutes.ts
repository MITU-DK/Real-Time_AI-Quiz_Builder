import { Router } from 'express';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

// API documentation: the OpenAPI document (backend/openapi.yaml) rendered with Swagger UI. The page loads its own
// script and style files from this server and has no inline script, so the default Content-Security-Policy applies.
const specFile = path.resolve(__dirname, '../../openapi.yaml');
const spec = YAML.parse(fs.readFileSync(specFile, 'utf8'));
const assets = path.dirname(require.resolve('swagger-ui-dist/package.json'));

const PAGE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>QuizArena API</title>
  <link rel="stylesheet" href="/api/docs/assets/swagger-ui.css">
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="/api/docs/assets/swagger-ui-bundle.js"></script>
  <script src="/api/docs/init.js"></script>
</body>
</html>`;

const INIT = `window.ui = SwaggerUIBundle({ url: '/api/docs/openapi.json', dom_id: '#swagger-ui', deepLinking: true });`;

const router = Router();
router.get('/', (_req, res) => { res.type('html').send(PAGE); });
router.get('/openapi.json', (_req, res) => { res.json(spec); });
router.get('/init.js', (_req, res) => { res.type('js').send(INIT); });
router.use('/assets', express.static(assets, { index: false }));

export default router;
