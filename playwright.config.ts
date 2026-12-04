import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * One browser against the running workspace. These tests cover the doors and
 * the four task surfaces an operator actually touches: the demo sign-in, Today,
 * My work into a dossier, Community's publish flow, and the Records ledger.
 * They run against a throwaway SQLite file so a local `npm run dev` on the
 * demo database is never the thing under test.
 */
const workspaceUrl = process.env.WORKSPACE_URL ?? 'http://127.0.0.1:5173';

// A per-run database. Reusing one file meant a run inherited the previous run's
// writes — a suite that passes because of leftover state is not a test.
const e2eDbPath = process.env.APT_DB_PATH ?? path.join(os.tmpdir(), `apt-workspace-e2e-${process.pid}.db`);

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: workspaceUrl,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev',
    url: workspaceUrl,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      ...process.env,
      APT_DB_PATH: e2eDbPath,
    } as Record<string, string>,
  },
});
