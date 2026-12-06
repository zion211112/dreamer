/**
 * E2E accounts — test scaffolding, never shipped.
 *
 * The demo door is gone: `auth.ts` signs in real registered people and nothing
 * else. The browser suite still needs a known operator to sign in as, so these
 * synthetic people exist only when APT_E2E=1 and only in the suite's throwaway
 * database. They are ordinary sign-ins through POST /api/auth/login, not a
 * bypass.
 */
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import { hashPassword } from '../auth.js';

export const E2E_EMAIL = 'operator@e2e.aptlabs.local';
export const E2E_NAME = 'Nadia Osei';
export const E2E_PASSWORD = 'PilotE2E!2026';

/** Kernel actor ids the E2E dataset already references. */
const ACCOUNTS: { email: string; name: string; actorId: string }[] = [
  { email: E2E_EMAIL, name: E2E_NAME, actorId: 'ACT-NADIA' },
  { email: 'wanjiku@e2e.aptlabs.local', name: 'Dr. Wanjiku Njoroge', actorId: 'ACT-WANJIKU' },
  { email: 'kamau@e2e.aptlabs.local', name: 'Eng. David Kamau', actorId: 'ACT-KAMAU' },
  { email: 'amina@e2e.aptlabs.local', name: 'Eng. Amina Odhiambo', actorId: 'ACT-AMINA' },
];

export function ensureE2eAccounts(db: Database.Database): void {
  const count = db.prepare('SELECT COUNT(*) AS c FROM pilot_persons').get() as { c: number };
  if (count.c > 0) return;
  const insert = db.prepare(
    `INSERT INTO pilot_persons
       (id, email, display_name, password_hash, kernel_actor_id, status, is_operator, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`
  );
  const now = new Date().toISOString();
  for (const account of ACCOUNTS) {
    insert.run(
      `PER-${crypto.randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase()}`,
      account.email,
      account.name,
      hashPassword(E2E_PASSWORD),
      account.actorId,
      account.actorId === 'ACT-NADIA' ? 1 : 0,
      now,
      now
    );
  }
}
