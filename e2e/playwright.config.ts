import { defineConfig } from '@playwright/test';

// The backend and the frontend are started here, against the PostgreSQL and Redis named by the environment
// (POSTGRES_*, REDIS_*, JWT_SECRET). `run-local.sh` sets those up for a laptop; CI provides service containers.
// E2E_USE_SYSTEM_CHROME=1 uses the Chrome already installed instead of downloading Playwright's Chromium.
export default defineConfig({
  testDir: './tests',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:5173',
    actionTimeout: 20_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(process.env.E2E_USE_SYSTEM_CHROME ? { channel: 'chrome' } : {}),
  },
  webServer: [
    {
      command: 'node ../backend/dist/server.js',
      url: 'http://localhost:3001/ready',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: { ...process.env as Record<string, string>, PORT: '3001', RATE_LIMIT_STORE: 'memory' },
    },
    {
      command: 'npm --prefix ../frontend run dev -- --port 5173 --strictPort',
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
