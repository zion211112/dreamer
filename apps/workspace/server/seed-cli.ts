import { getDb } from './db.js';
import { seedIfEmpty } from './seed.js';

const db = getDb();
await seedIfEmpty(db);
const actors = (await db.one('SELECT COUNT(*) as c FROM actors', []) as { c: number }).c;
const institutions = (await db.one('SELECT COUNT(*) as c FROM institutions', []) as { c: number }).c;
const undertakings = (await db.one('SELECT COUNT(*) as c FROM undertakings', []) as { c: number }).c;
console.log(`[seed] ${actors} actors, ${institutions} institutions, ${undertakings} undertakings`);
