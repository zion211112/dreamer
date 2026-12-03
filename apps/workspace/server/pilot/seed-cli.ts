import { getDb } from '../db.js';
import { DEMO_PASSWORD, resetPilotData, seedPilotDemo } from './seed.js';

const db = getDb();
if (process.argv.includes('--reset')) {
  resetPilotData(db);
  console.log('[pilot seed] pilot records cleared (prototype kernel untouched).');
}
const result = seedPilotDemo(db);
if (result.skipped) {
  console.log('[pilot seed] skipped: pilot accounts already exist. Use --reset for a clean demo.');
} else {
  console.log('[pilot seed] DEMO data created. All organisations and people are synthetic.');
  console.log(`[pilot seed] demo password for every account: ${DEMO_PASSWORD}`);
  for (const account of result.accounts) {
    console.log(`  ${account.email}  ${account.role.padEnd(18)} ${account.organisation}`);
  }
  for (const u of result.undertakings) {
    console.log(`  ${u.code}  ${u.lifecycle.padEnd(10)} ${u.title}`);
  }
}
