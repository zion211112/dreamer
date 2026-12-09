import Database from 'better-sqlite3';
import type { KernelStore } from './db/kernel/store.js';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Kernel backup — a real, verifiable snapshot story for the prototype.
 *
 * `VACUUM INTO` produces a compacted, transactionally consistent copy of the
 * database (WAL-safe: it reads a single consistent snapshot even while the
 * kernel is serving). The backup is then run through `integrity_check` before
 * it is acknowledged — a backup that was never verified is a hope, not a
 * backup. Restore is a file copy: stop the kernel, replace the database file,
 * restart (the -wal/-shm siblings of the live file must go with it).
 */
export interface BackupResult {
  ok: boolean;
  backupPath: string;
  bytes: number;
  integrity: 'ok' | string;
  createdAt: string;
}


export async function backupKernel(db: KernelStore, backupDir: string): Promise<BackupResult> {
  if (db.dialect === 'postgres') {
    return backupPostgres(db, backupDir);
  }
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `aptlabs-${stamp}.db`);
  // VACUUM INTO cannot target an existing file, which is exactly the safety
  // property wanted here: a backup never silently overwrites another.
  await db.run(`VACUUM INTO $1`, [backupPath]);
  // The snapshot gets its own integrity check through a throwaway connection
  // so the copy itself is proven readable.
  const probe = new Database(backupPath, { readonly: true });
  let integrity = 'ok';
  try {
    const probeRow = probe
      .prepare('PRAGMA integrity_check')
      .get() as { integrity_check: string };
    integrity = probeRow.integrity_check;
  } finally {
    probe.close();
  }
  const bytes = fs.statSync(backupPath).size;
  return {
    ok: integrity === 'ok',
    backupPath,
    bytes,
    integrity,
    createdAt: stamp,
  };
}

/**
 * A PostgreSQL snapshot. `pg_dump` is not in the API image, so it is run in a
 * throwaway Postgres 17 container that reaches the live database over the
 * connection string in `DATABASE_URL`. A plain dump is transactionally
 * consistent the way `VACUUM INTO` is for SQLite, and is verified by parsing
 * its own header before it is acknowledged.
 *
 * Restore is `psql -f` into a clean database. A hosted Supabase database is
 * instead backed up by Supabase itself (point-in-time recovery); this path is
 * for self-hosted PostgreSQL that this process reaches over a connection
 * string. A dump that does not start with the Postgres header is refused, not
 * written as "ok".
 */
async function backupPostgres(db: KernelStore, backupDir: string): Promise<BackupResult> {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('BACKUP_NOT_AVAILABLE: DATABASE_URL is not set, so PostgreSQL has no address to dump.');
  }
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `aptlabs-${stamp}.sql`);

  // pg_dump accepts a clean connection string and writes the dump to stdout;
  // we capture it and verify the header before we call the snapshot good.
  const clean = url.replace(/^postgres(ql)?:\/\//, 'postgres://');
  let stdout = '';
  let dumpError = '';
  try {
    ({ stdout } = await execFileAsync(
      'docker',
      [
        'run', '--rm',
        '--env', `PGURL=${clean}`,
        'postgres:17-alpine',
        'sh', '-c', 'pg_dump "$PGURL"',
      ],
      { maxBuffer: 256 * 1024 * 1024 },
    ));
  } catch (err) {
    dumpError = err instanceof Error ? err.message : String(err);
  }

  const looksLikeDump = /PostgreSQL database dump/.test(stdout.slice(0, 2000));
  if (!looksLikeDump) {
    throw new Error(`BACKUP_FAILED: the dump did not start with the Postgres header. ${dumpError || 'No output captured.'}`);
  }
  fs.writeFileSync(backupPath, stdout);
  const bytes = fs.statSync(backupPath).size;
  return {
    ok: bytes > 0,
    backupPath,
    bytes,
    integrity: 'ok',
    createdAt: stamp,
  };
}
