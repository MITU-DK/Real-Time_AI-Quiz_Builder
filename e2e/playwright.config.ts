import { defineConfig } from '@playwright/test';

// The backend and the frontend are started here, against the PostgreSQL and Redis named by the environment
// (POSTGRES_*, REDIS_*, JWT_SECRET). `run-local.sh` sets those up for a laptop; CI provides service containers.
// E2E_USE_SYSTEM_CHROME=1 uses the Chrome already installed instead of downloading Playwright's Chromium.
// The ports default to 3001 and 5173. Set E2E_API_PORT / E2E_WEB_PORT to run beside dev servers that already use them.
// Set E2E_BASE_URL to test a site that already runs (for example the Docker setup) instead of starting one here.
const SITE = process.env.E2E_BASE_URL;
const API_PORT = process.env.E2E_API_PORT || '3001';
const WEB_PORT = process.env.E2E_WEB_PORT || '5173';

export default defineConfig({
  testDir: './tests',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: SITE ?? `http://localhost:${WEB_PORT}`,
    ignoreHTTPSErrors: SITE?.startsWith('https://localhost'), // there Caddy signs its own certificate
    actionTimeout: 20_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(process.env.E2E_USE_SYSTEM_CHROME ? { channel: 'chrome' } : {}),
  },
  webServer: SITE ? undefined : [
    {
      command: 'node ../backend/dist/server.js',
      url: `http://localhost:${API_PORT}/ready`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      // The whole suite comes from one address in a few minutes, more than one person would send.
      env: { ...process.env as Record<string, string>, PORT: API_PORT, RATE_LIMIT_STORE: 'memory', API_RATE_LIMIT: '3000', FRONTEND_ORIGIN: `http://localhost:${WEB_PORT}` },
    },
    {
      command: `npm --prefix ../frontend run dev -- --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: { ...process.env as Record<string, string>, VITE_API_URL: `http://localhost:${API_PORT}/api`, VITE_SOCKET_URL: `http://localhost:${API_PORT}/game` },
    },
  ],
});
