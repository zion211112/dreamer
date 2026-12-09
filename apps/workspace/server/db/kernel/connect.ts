import { Pool, types } from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { createPgStore, type KernelStore } from './store.js';

// PostgreSQL reports COUNT(*) as int8, which node-pg returns as text. The
// kernel counts everywhere, so the parser is set once, here, and every reader
// on every pool sees a number.
types.setTypeParser(types.builtins.INT8, (value: string) => Number(value));

/**
 * Fill the process environment from the nearest .env, upward, so the server and
 * the scripts agree on one address. Node reads the file and leaves a variable
 * that is already set alone, which is the rule the scripts rely on.
 */
let envLoaded = false;
export function loadKernelEnv(): void {
  if (envLoaded) return;
  envLoaded = true;
  let dir = path.resolve(process.cwd());
  for (let hop = 0; hop < 8; hop += 1) {
    const file = path.join(dir, '.env');
    if (fs.existsSync(file)) {
      process.loadEnvFile(file);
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
function isLocalHost(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

/** The one way this codebase opens the kernel database. */
export function kernelPool(url: string): Pool {
  const wantsTls = !isLocalHost(url) && !/[?&]sslmode=disable\b/.test(url);
  return new Pool({
    connectionString: url,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
    ssl: wantsTls ? { rejectUnauthorized: false } : undefined,
  });
}

export function kernelUrlFromEnv(): string {
  loadKernelEnv();
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error('DATABASE_URL is not set: the kernel store has no address.');
  if (/\[YOUR-|YOUR-PASSWORD|<password>/i.test(url)) {
    throw new Error('DATABASE_URL still contains a placeholder password, not a real one.');
  }
  return url;
}

export function kernelStoreFromEnv(): KernelStore {
  return createPgStore(kernelPool(kernelUrlFromEnv()));
}