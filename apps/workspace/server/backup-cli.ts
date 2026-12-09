import { getDb } from './db.js';
import { backupKernel } from './backup.js';
import path from 'node:path';

// CLI: npm run backup
// Takes a verified snapshot of the kernel into data/backups/ (or APT_BACKUP_DIR).
const db = getDb();
const dir = process.env.APT_BACKUP_DIR ?? path.resolve(process.cwd(), 'data', 'backups');
const result = await backupKernel(db, dir);
if (!await result.ok) {
  console.error(`[APT-LABS BACKUP FAILED] integrity: ${await result.integrity}`);
  process.exit(1);
}
console.log(`[APT-LABS BACKUP] ${await result.backupPath} (${(await result.bytes / 1024).toFixed(1)} KiB, integrity ok)`);
