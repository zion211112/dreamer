import { Pool, types } from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import type { KernelStore } from './store.js';
import { createPgStore } from './store.js';

/**
 * Fill the process environment from the nearest .env, upward. The server and
 * the scripts must agree on one address; dotenv is not a dependency here, and
 * the file is a flat KEY=value list.
 */
let envLoaded = false;
export function loadKernelEnv(start: string = process.cwd()): void {
  if (envLoaded) return;
  envLoaded = true;
  let dir = path.resolve(start);
  for (let hop = 0; hop < 8; hop += 1) {
    const file = path.join(dir, '.env');
    if (fs.existsSync(file)) {
      for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
        const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
        if (!match) continue;
        const key = match[1];
        if (process.env[key] !== undefined) continue;
        process.env[key] = match[2].trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
      }
      return;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

/**
 * Hosted Supabase Postgres is reached over TLS; the local Docker stack on
 * 127.0.0.1 is not. `sslmode` in the URI wins if it is present.
 */
export function isLocalHost(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

export function kernelPool(url: string): Pool {
  // PostgreSQL reports COUNT(*) as int8, which node-pg returns as text. The
  // kernel counts everywhere, so the parser is set once, here, and every
  // reader sees a number on both stores.
  types.setTypeParser(types.builtins.INT8, (value: string) => Number(value));
  const wantsTls = !isLocalHost(url) && !/[?&]sslmode=disable\b/.test(url);
  return new Pool({
    connectionString: url,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    ssl: wantsTls ? { rejectUnauthorized: false } : undefined,
  });
}

export function kernelUrlFromEnv(env: NodeJS.ProcessEnv = process.env): string {
  loadKernelEnv();
  const url = env.DATABASE_URL?.trim();
  if (!url) throw new Error('DATABASE_URL is not set: the kernel store has no address.');
  if (/\[YOUR-|YOUR-PASSWORD|<password>/i.test(url)) {
    throw new Error('DATABASE_URL still contains a placeholder password, not a real one.');
  }
  return url;
}

export function kernelStoreFromEnv(env: NodeJS.ProcessEnv = process.env): KernelStore {
  return createPgStore(kernelPool(kernelUrlFromEnv(env)));
}
