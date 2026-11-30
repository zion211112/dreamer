// Freezes the current local kernel into the immutable demo dataset that ships
// with the deployed function. VACUUM INTO writes one self-contained file with
// no WAL sidecars, so the copy handed to /tmp is always consistent.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const source = path.resolve('apps/workspace/data/aptlabs.db');
const target = path.resolve('apps/workspace/data/demo-snapshot.db');

fs.rmSync(target, { force: true });
const db = new Database(source, { readonly: true });
db.exec(`VACUUM INTO '${target.split(path.sep).join('/')}'`);
db.close();

const kb = Math.round(fs.statSync(target).size / 1024);
console.log(`[snapshot] ${path.relative(process.cwd(), target)} ${kb} kB`);
