import type Database from 'better-sqlite3';
import { generateInstitutionKeypair } from './crypto.js';

/**
 * Seed the kernel with exactly one real institution: BenbenOS — the collective
 * that builds the BenbenOS operating system and the APT-LABS platform.
 *
 * Every prototype persona, school, contractor, county body and demo undertaking
 * that once shipped in this file is gone. The workspace is factory-ready: it
 * starts empty, and real work is created by real people signing up.
 */
export function seedIfEmpty(db: Database.Database): void {
  const existing = db.prepare('SELECT COUNT(*) as c FROM institutions').get() as { c: number };
  if (existing.c > 0) return;

  const kp = generateInstitutionKeypair();
  db.prepare(
    `INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'INST-BENBENOS',
    'BENBENOS',
    'BenbenOS',
    'builder_collective',
    'Self-hosted',
    kp.fingerprint,
    kp.publicKeyPem,
    kp.privateKeyPem,
    'authority',
    'Core software, operating-system, and productive-asset engineering collective building BenbenOS and APT-LABS.'
  );
}
