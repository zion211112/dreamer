import { getDb } from './db.js';
import { seedIfEmpty } from './seed.js';

const db = getDb();
seedIfEmpty(db);
const actors = (db.prepare('SELECT COUNT(*) as c FROM actors').get() as { c: number }).c;
const institutions = (db.prepare('SELECT COUNT(*) as c FROM institutions').get() as { c: number }).c;
const undertakings = (db.prepare('SELECT COUNT(*) as c FROM undertakings').get() as { c: number }).c;
console.log(`[seed] ${actors} actors, ${institutions} institutions, ${undertakings} undertakings`);
