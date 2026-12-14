/**
 * The browser suite's own address space.
 *
 * These ports exist so `npm run test:e2e` can never touch a developer's
 * `npm run dev`. They are fixed rather than random because two suites cannot
 * run at once anyway, and a fixed pair makes a failure reproducible: the same
 * two numbers appear in the error, the config and the kernel log.
 */
import os from 'node:os';
import path from 'node:path';

export const E2E_API_PORT = Number(process.env.E2E_API_PORT) || 3100;
export const E2E_WEB_PORT = Number(process.env.E2E_WEB_PORT) || 5199;

export const E2E_API_URL = `http://127.0.0.1:${E2E_API_PORT}`;
export const E2E_WEB_URL = `http://127.0.0.1:${E2E_WEB_PORT}`;

/**
 * A disposable database, deleted before and after every run. A per-run file
 * name keyed to the ports means a stale file from an aborted run is reused and
 * cleared rather than accumulating, and nothing here can ever name the
 * developer's `aptlabs.db`.
 *
 * `APT_DB_PATH` is honoured only inside the OS temp folder. The bootstrap
 * deletes this file before and after every run, so inheriting the variable
 * blindly would let a developer's own exported `APT_DB_PATH` aim that deletion
 * at their working database. A path outside temp is refused instead.
 */
export function e2eDbPath(): string {
  const fallback = path.join(os.tmpdir(), `apt-workspace-e2e-${E2E_API_PORT}-${E2E_WEB_PORT}.db`);
  const explicit = process.env.APT_DB_PATH?.trim();
  if (!explicit) return fallback;

  const resolved = path.resolve(explicit);
  const relative = path.relative(path.resolve(os.tmpdir()), resolved);
  const insideTemp = relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
  if (!insideTemp) {
    throw new Error(
      `[e2e] APT_DB_PATH (${resolved}) is outside the temp folder. The browser suite ` +
        `deletes its database before and after every run, so it refuses to aim that at a ` +
        `working database. Unset APT_DB_PATH, or point it inside the OS temp folder.`,
    );
  }
  return resolved;
}