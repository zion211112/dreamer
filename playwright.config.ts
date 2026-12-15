import { defineConfig, devices } from '@playwright/test';
import { E2E_WEB_URL } from './tests/e2e-env';

/**
 * Browser suite for the workspace.
 *
 * Coverage, stated honestly: the landing door, the sign-in, the four task
 * surfaces an operator touches — Today, My work into a dossier, Community's
 * publish flow, and the Records ledger — and the Connect console: the registry
 * plus the gateway journey (open a connection, run a tool, read the lineage).
 * Network and Studio are NOT covered here yet; that is tracked work, not a
 * claim.
 *
 * The suite owns its own ports and its own disposable database, and it refuses
 * to adopt a server it did not start. A developer's `npm run dev` on 3000/5173
 * is never the thing under test, and nothing here stops a running process.
 */
const workspaceUrl = process.env.WORKSPACE_URL ?? E2E_WEB_URL;

export default defineConfig({
  testDir: './tests',
  timeout: 120_000,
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
    // The bootstrap script owns the suite's ports, its disposable database and
    // its shutdown. It checks the ports are free before anything binds them and
    // refuses to start if not, so a collision reads as a collision instead of
    // as fourteen sign-in failures.
    command: 'node scripts/e2e-dev.ts',
    url: E2E_WEB_URL,
    // Never adopt a server this config did not start: a reused `npm run dev`
    // would run against the developer's own database without APT_E2E, and the
    // suite would fail for a reason that has nothing to do with the code.
    reuseExistingServer: false,
    // A cold vite start re-optimises dependencies; on a loaded machine that has
    // taken over three minutes. The budget covers the boot, not a hang.
    timeout: 300_000,
  },
});