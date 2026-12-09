import { Pool } from 'pg';
import type { KernelStore } from './store.js';
import { createPgStore } from './store.js';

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
