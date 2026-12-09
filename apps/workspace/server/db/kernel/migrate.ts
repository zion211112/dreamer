/**
 * Applies db/kernel/schema.sql to the database in DATABASE_URL.
 *
 * Idempotent: every statement is CREATE ... IF NOT EXISTS, so a second run is a
 * no-op. Run with `npm run db:kernel:migrate`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { kernelPool, kernelUrlFromEnv } from './connect.js';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

/** Loads the nearest .env, so the command works from the root or the workspace. */
function loadEnv(): string | null {
  let dir = process.cwd();
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(dir, '.env');
    if (fs.existsSync(candidate)) {
      for (const raw of fs.readFileSync(candidate, 'utf8').split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const eq = line.indexOf('=');
        if (eq < 1) continue;
        const key = line.slice(0, eq).trim();
        if (process.env[key] === undefined) process.env[key] = line.slice(eq + 1).trim();
      }
      return candidate;
    }
    dir = path.dirname(dir);
  }
  return null;
}

async function main(): Promise<void> {
  const sql = fs.readFileSync(path.join(here, 'schema.sql'), 'utf8');
  const envFile = loadEnv();
  if (envFile) console.log(`env: ${path.relative(process.cwd(), envFile) || '.env'}`);
  const url = kernelUrlFromEnv();
  const pool = kernelPool(url);
  const host = new URL(url).hostname;

  try {
    const before = await tableCount(pool);
    await pool.query(sql);
    const after = await tableCount(pool);
    console.log(`schema applied to ${host}: ${before} -> ${after} tables`);
    if (after < 40) {
      console.error(`expected at least 40 kernel tables, found ${after}`);
      process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

async function tableCount(pool: ReturnType<typeof kernelPool>): Promise<number> {
  const result = await pool.query(
    `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'`
  );
  return result.rows[0].n as number;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
