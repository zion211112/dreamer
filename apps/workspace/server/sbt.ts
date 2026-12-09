/**
 * SBTS — soulbound tokens.
 *
 * Non-transferable, person-bound records of verified work, issued by an agent
 * or a human authority. They are not currency and cannot be traded: the issuer
 * vouches for the holder, so selling would defeat the purpose. A soulbound
 * token is removed by revocation, never by transfer.
 */
import type { KernelStore } from './db/kernel/store.js';
import crypto from 'node:crypto';

export type SbTKind = 'skill' | 'work' | 'research' | 'vision';

export interface SoulboundToken {
  id: string;
  tokenCode: string;
  actorId: string;
  personId: string | null;
  kind: SbTKind;
  title: string;
  evidenceHash: string;
  issuer: string;
  issuerName: string;
  mintedAt: string;
  status: 'minted' | 'revoked';
  revokedAt: string | null;
}

export function initSbtSchema(db: KernelStore): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS soulbound_tokens (
      id TEXT PRIMARY KEY,
      token_code TEXT NOT NULL UNIQUE,
      actor_id TEXT NOT NULL,
      person_id TEXT,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      evidence_hash TEXT NOT NULL,
      issuer TEXT NOT NULL,
      issuer_name TEXT NOT NULL,
      minted_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'minted',
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS soulbound_tokens_actor_idx ON soulbound_tokens(actor_id);
    CREATE INDEX IF NOT EXISTS soulbound_tokens_person_idx ON soulbound_tokens(person_id);
  `);
}

function mapRow(row: any): SoulboundToken {
  return {
    id: row.id,
    tokenCode: row.token_code,
    actorId: row.actor_id,
    personId: row.person_id,
    kind: row.kind,
    title: row.title,
    evidenceHash: row.evidence_hash,
    issuer: row.issuer,
    issuerName: row.issuer_name,
    mintedAt: row.minted_at,
    status: row.status,
    revokedAt: row.revoked_at,
  };
}


export async function mintSbt(
  db: KernelStore,
  input: {
    actorId: string;
    personId?: string | null;
    kind: SbTKind;
    title: string;
    evidenceHash: string;
    issuer: string;
    issuerName: string;
  }
): Promise<SoulboundToken> {
  initSbtSchema(db);
  const count = (await db.one('SELECT COUNT(*) as c FROM soulbound_tokens', []) as { c: number }).c;
  const tokenCode = `SBT-${String(count + 1).padStart(4, '0')}`;
  const id = `SBT-${crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
  const now = new Date().toISOString();
  await db.run(`INSERT INTO soulbound_tokens (id, token_code, actor_id, person_id, kind, title, evidence_hash, issuer, issuer_name, minted_at, status, revoked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'minted', NULL)`, [id, tokenCode, input.actorId, input.personId ?? null, input.kind, input.title, input.evidenceHash, input.issuer, input.issuerName, now]);
  const row = await db.one('SELECT * FROM soulbound_tokens WHERE id = $1', [id]);
  return mapRow(row);
}


export async function getSbTsForActor(db: KernelStore, actorId: string): Promise<SoulboundToken[]> {
  initSbtSchema(db);
  return (await db.all('SELECT * FROM soulbound_tokens WHERE actor_id = $1 ORDER BY minted_at DESC', [actorId]))
    .map(mapRow);
}


export async function getSbTsForPerson(db: KernelStore, personId: string): Promise<SoulboundToken[]> {
  initSbtSchema(db);
  return (await db.all('SELECT * FROM soulbound_tokens WHERE person_id = $1 ORDER BY minted_at DESC', [personId]))
    .map(mapRow);
}


export async function revokeSbt(db: KernelStore, tokenId: string): Promise<SoulboundToken> {
  initSbtSchema(db);
  const row = await db.one('SELECT * FROM soulbound_tokens WHERE id = $1', [tokenId]);
  if (!row) throw new Error('SBTS not found.');
  await db.run('UPDATE soulbound_tokens SET status = $1, revoked_at = $2 WHERE id = $3', ['revoked', new Date().toISOString(), tokenId]);
  const updated = await db.one('SELECT * FROM soulbound_tokens WHERE id = $1', [tokenId]);
  return mapRow(updated);
}
