/**
 * E2E bootstrap. Playwright runs this as its `webServer` command, so everything
 * that must happen around the server's life happens here rather than in a
 * globalSetup/teardown hook — those run at an ordering this script cannot rely
 * on, and a hook that deletes the database after the kernel has opened it is
 * worse than no hook.
 *
 * Three jobs: prove the suite's ports are free before anything binds them, boot
 * the workspace on those ports against a disposable database, and clear that
 * database on the way out. It never stops a process it did not start.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import { E2E_API_PORT as API_PORT, E2E_WEB_PORT as WEB_PORT, e2eDbPath } from '../tests/e2e-env.ts';

// One source of truth for the suite's ports and database, shared with
// playwright.config.ts so the two can never disagree about what to bind.
const DB = e2eDbPath();

function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.once('error', () => resolve(false));
    probe.listen(port, '127.0.0.1');
  });
}

function removeDb(): void {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(DB + suffix, { force: true });
    } catch {
      // Disposable by contract; a locked file is not a failure.
    }
  }
}

for (const [label, port] of [
  ['API', API_PORT],
  ['web', WEB_PORT],
] as const) {
  const free = await portIsFree(port);
  if (!free) {
    console.error(
      `[e2e] port ${port} (${label}) is already in use. The suite uses its own ` +
        `ports so it never borrows a developer server — free this one, or set ` +
        `E2E_API_PORT / E2E_WEB_PORT to a free pair. Nothing was stopped.`
    );
    process.exit(1);
  }
}

// A run begins from an empty database: leftover writes from an aborted run
// would make the next one pass on inherited state.
removeDb();

const child = spawn('npm', ['run', 'dev'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: String(API_PORT), APT_API_PORT: String(API_PORT), APT_WEB_PORT: String(WEB_PORT), APT_DB_PATH: DB, APT_E2E: '1' },
  shell: process.platform === 'win32',
});

const stop = (signal: NodeJS.Signals) => {
  try {
    child.kill(signal);
  } catch {
    // Already gone.
  }
};
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('exit', removeDb);

child.on('exit', (code, signal) => {
  removeDb();
  process.exit(signal ? 1 : (code ?? 1));
});