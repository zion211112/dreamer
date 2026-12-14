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
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { E2E_API_PORT as API_PORT, E2E_WEB_PORT as WEB_PORT, e2eDbPath } from '../tests/e2e-env.ts';

// One source of truth for the suite's ports and database, shared with
// playwright.config.ts so the two can never disagree about what to bind.
const DB = e2eDbPath();

/**
 * A run keeps a small state file naming the process it started. A port still
 * held by an earlier run of *this* script is therefore recognisable, and only
 * that is ever stopped. A port held by anything else is reported and left
 * alone — the suite must never borrow, or kill, a server it did not start.
 */
const STATE = path.join(os.tmpdir(), `apt-e2e-run-${API_PORT}-${WEB_PORT}.json`);
const STALE_MS = 6 * 60 * 60 * 1000;

interface RunState {
  pid: number;
  startedAt: number;
  ports: number[];
  db: string;
}

function readState(): RunState | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE, 'utf8')) as RunState;
    if (!Number.isInteger(parsed?.pid) || !Number.isFinite(parsed?.startedAt)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeState(): void {
  const state: RunState = { pid: process.pid, startedAt: Date.now(), ports: [API_PORT, WEB_PORT], db: DB };
  try {
    fs.writeFileSync(STATE, JSON.stringify(state), 'utf8');
  } catch {
    // A run without a state file still works; it just cannot reclaim a
    // leftover, which is the safe direction.
  }
}

function clearState(): void {
  try {
    fs.rmSync(STATE, { force: true });
  } catch {
    // Nothing to clear.
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Stops a previous run of this script, and only a previous run of it. */
async function reclaimOwnLeftover(port: number): Promise<boolean> {
  const state = readState();
  if (!state || !state.ports.includes(port)) return false;
  if (Date.now() - state.startedAt > STALE_MS) return false;
  if (state.pid === process.pid || !alive(state.pid)) return false;
  console.warn(`[e2e] reclaiming port ${port} from the suite's own earlier run (pid ${state.pid}).`);
  try {
    if (process.platform === 'win32') {
      // The tree matters: the bootstrap spawns npm, which spawns vite and the
      // kernel. /T takes the children with it; /F because a console app on
      // Windows does not always honour a polite request.
      execFileSync('taskkill', ['/PID', String(state.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(state.pid, 'SIGTERM');
    }
  } catch {
    return false;
  }
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (await portIsFree(port)) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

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
  if (await portIsFree(port)) continue;
  if (await reclaimOwnLeftover(port)) continue;
  console.error(
    `[e2e] port ${port} (${label}) is already in use and was not started by this suite. ` +
      `The suite uses its own ports so it never borrows a developer server, and it will not ` +
      `stop a process it did not start. Free port ${port}, or set E2E_API_PORT / E2E_WEB_PORT ` +
      `to a free pair. Nothing was stopped. Database the suite would have used: ${DB}`
  );
  process.exit(1);
}

// A run begins from an empty database: leftover writes from an aborted run
// would make the next one pass on inherited state.
removeDb();
console.log(`[e2e] disposable database: ${DB}`);

const child = spawn('npm', ['run', 'dev'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: String(API_PORT), APT_API_PORT: String(API_PORT), APT_WEB_PORT: String(WEB_PORT), APT_DB_PATH: DB, APT_E2E: '1' },
  shell: process.platform === 'win32',
});

writeState();

const stop = (signal: NodeJS.Signals) => {
  try {
    child.kill(signal);
  } catch {
    // Already gone.
  }
};
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('exit', () => {
  clearState();
  removeDb();
});

child.on('exit', (code, signal) => {
  clearState();
  removeDb();
  process.exit(signal ? 1 : (code ?? 1));
});