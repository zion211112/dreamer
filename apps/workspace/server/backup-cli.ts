import { getDb } from './db.js';
import { backupKernel } from './backup.js';
import path from 'node:path';

// CLI: npm run backup
// Takes a verified snapshot of the kernel into data/backups/ (or APT_BACKUP_DIR).
// The kernel's store follows DATABASE_URL: on PostgreSQL the snapshot is a
// `pg_dump`, on the SQLite prototype it is a `VACUUM INTO` file copy.
const dir = process.env.APT_BACKUP_DIR ?? path.resolve(process.cwd(), 'data', 'backups');
const db = getDb();
try {
  const result = await backupKernel(db, dir);
  if (!result.ok) {
    console.error(`[APT-LABS BACKUP FAILED] integrity: ${result.integrity}`);
    process.exit(1);
  }
  console.log(`[APT-LABS BACKUP] ${result.backupPath} (${(result.bytes / 1024).toFixed(1)} KiB, integrity ok)`);
} catch (err) {
  console.error(`[APT-LABS BACKUP FAILED] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
