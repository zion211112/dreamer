import Database from 'better-sqlite3';
import type { KernelStore } from './db/kernel/store.js';
import fs from 'node:fs';
import path from 'node:path';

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
    // A SQLite snapshot cannot be taken from PostgreSQL. The hosted database is
    // backed up by Supabase itself; a kernel-side dump needs pg_dump, which is
    // not installed in the API image. Refusing beats writing a false "ok".
    throw new Error(
      'BACKUP_NOT_AVAILABLE: the kernel runs on PostgreSQL. Take the snapshot with Supabase backup or pg_dump, not the kernel.'
    );
  }
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `aptlabs-${stamp}.db`);
  // VACUUM INTO cannot target an existing file, which is exactly the safety
  // property wanted here: a backup never silently overwrites another.
  await db.run(`VACUUM INTO $1`, [backupPath]);
  const row = await db.one(`SELECT integrity_check AS report FROM integrity_check LIMIT 1`, []) as { report: string } | undefined;
  // The check above ran against the LIVE db; the snapshot gets its own check
  // through a throwaway connection so the copy itself is proven readable.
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
