/**
 * Wallet — what a person holds, and the pilot token ledger.
 *
 * PROTOTYPE. Two ledgers live in this tree and they are not the same thing:
 *
 *   user_wallets / wallet_movements (server/humanFlow.ts)
 *     The money ledger: KSh a person can actually settle. This module never
 *     writes either table. Not a single shilling and no movement row is
 *     created here, because a pilot token must never be able to reach money.
 *
 *   pilot_token_ledger (this file)
 *     A pilot record that completed work was counted. It is NOT money, NOT a
 *     currency, and NOT withdrawable. VERIFIED: neither this module nor the
 *     two routes that serve it contains a withdrawal, transfer, purchase or
 *     conversion function, and none may be added by renaming the balance.
 *
 * TARGET. When the pilot ends, this ledger is read as history. It never
 * becomes a cash claim: the values below are points of record, not price.
 */
import crypto from 'node:crypto';
import type { KernelStore } from './db/kernel/store.js';
import { getSbTsForActor, type SoulboundToken } from './sbt.js';

/* ---------- the pilot rules ---------- */

export type PilotSourceKind =
  | 'publish_knowledge'
  | 'submit_completion_claim'
  | 'log_field_activity'
  | 'verify_claim'
  | 'join_asset_collaborator'
  | 'attend_meeting';

/**
 * What one completed piece of work is worth in pilot tokens.
 *
 * These are records of work done, not price. A pilot token buys nothing here:
 * the numbers are small, fixed, and identical for everyone, so the ledger can
 * never be read as a wage, a valuation or an investment.
 *
 * The client states these rules from the API rather than repeating them, so
 * the two can never drift apart.
 */
export const PILOT_TOKEN_RULES: Record<PilotSourceKind, number> = {
  publish_knowledge: 25,
  submit_completion_claim: 40,
  log_field_activity: 5,
  verify_claim: 30,
  join_asset_collaborator: 15,
  attend_meeting: 10,
};

/**
 * The same rules in the order a person reads them. Every rule is listed even
 * with no work yet, so the surface states the whole rule set instead of
 * hiding the ones this person has not used.
 */
const SOURCE_ORDER: readonly PilotSourceKind[] = [
  'publish_knowledge',
  'submit_completion_claim',
  'verify_claim',
  'log_field_activity',
  'join_asset_collaborator',
  'attend_meeting',
];

/** The one sentence every response carries. It is not decoration. */
export const PILOT_TOKEN_NOTICE =
  'Pilot tokens are a record that work was counted, not money. They are non-withdrawable, cannot be transferred, bought or converted, and carry no monetary value.';

const LABELS: Record<PilotSourceKind, string> = {
  publish_knowledge: 'Publish a lesson to institutional memory',
  submit_completion_claim: 'Submit a completion claim with evidence',
  verify_claim: 'Independently verify someone else’s claim',
  log_field_activity: 'Log a field activity',
  join_asset_collaborator: 'Join an asset as a collaborator',
  attend_meeting: 'Attend a meeting that was held',
};

/* ---------- errors ---------- */

export type WalletErrorCode =
  | 'INVALID_REQUEST'
  | 'UNVERIFIED_SOURCE'
  | 'MINING_NOT_OPEN'
  | 'UNKNOWN_SOURCE_KIND';

export class WalletError extends Error {
  constructor(
    readonly code: WalletErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'WalletError';
  }
}

/* ---------- shapes ---------- */

export interface PilotTokenEntry {
  id: string;
  amount: number;
  reason: string;
  sourceKind: string;
  sourceId: string;
  createdAt: string;
}

export interface WalletMiningRule {
  sourceKind: string;
  label: string;
  award: number;
  count: number;
  total: number;
}

export interface Wallet {
  actorId: string;
  pilotTokens: number;
  /** Literal false: there is no code path that makes this true. */
  withdrawable: false;
  /** Stated on the response itself, so no caller has to remember to say it. */
  notice: string;
  mining: WalletMiningRule[];
  ledger: PilotTokenEntry[];
  sbts: SoulboundToken[];
}

/* ---------- schema ---------- */

/**
 * One table, created on first use — the initSbtSchema pattern. It is additive
 * and idempotent, so an existing kernel file gains it on the next call and
 * keeps every row it already held.
 *
 * WHY THE UNIQUE INDEX: the same completed piece of work must never be mined
 * twice. Either a person double-clicks, a retry replays, or a second caller
 * awards the same record — the unique index on (actor_id, source_kind,
 * source_id) makes the second attempt a no-op that returns the row already
 * written, never a second credit. Idempotency is the whole point of this
 * table, not a side effect of it.
 */
export async function initPilotTokenSchema(db: KernelStore): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS pilot_token_ledger (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      amount INTEGER NOT NULL,
      reason TEXT NOT NULL,
      source_kind TEXT NOT NULL,
      source_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS pilot_token_ledger_once_idx
      ON pilot_token_ledger(actor_id, source_kind, source_id);
    CREATE INDEX IF NOT EXISTS pilot_token_ledger_actor_idx
      ON pilot_token_ledger(actor_id, created_at);
  `);
}

function mapEntry(row: any): PilotTokenEntry {
  return {
    id: row.id,
    amount: Number(row.amount),
    reason: row.reason,
    sourceKind: row.source_kind,
    sourceId: row.source_id,
    createdAt: row.created_at,
  };
}

/* ---------- authority: is the work real, and is it this person's? ---------- */

export interface VerifiedMiningSource {
  sourceKind: PilotSourceKind;
  sourceId: string;
  /** The record's own title, cited in the ledger so the entry is readable. */
  title: string;
}

/**
 * The server's own check that a piece of work exists and belongs to this
 * person. The client names a record; it never gets to assert that the record
 * exists. VERIFIED: the two kinds below are looked up in the kernel tables
 * that the work itself writes to.
 *
 *   publish_knowledge        knowledge_records by this author_id
 *   submit_completion_claim  claims submitted_by this actor
 *
 * Everything else is refused with MINING_NOT_OPEN rather than paid out on
 * trust: field activity, verification, collaboration and attendance have no
 * server-side record wired to this wallet yet, so there is nothing to check.
 * Refusing is the honest half-measure; paying would be a lie about what was
 * verified.
 */
export async function verifyMiningSource(
  db: KernelStore,
  input: { actorId: string; sourceKind: string; sourceId: string },
): Promise<VerifiedMiningSource> {
  const sourceId = input.sourceId.trim();
  if (!sourceId) {
    throw new WalletError('INVALID_REQUEST', 400, 'Name the record this award belongs to.');
  }

  if (input.sourceKind === 'publish_knowledge') {
    // The author column is the ownership proof: a lesson someone else wrote is
    // not this person's work to mine.
    const row = await db.one<{ id: string; title: string }>(
      'SELECT id, title FROM knowledge_records WHERE (id = $1 OR code = $2) AND author_id = $3',
      [sourceId, sourceId, input.actorId],
    );
    if (!row) {
      throw new WalletError(
        'UNVERIFIED_SOURCE',
        409,
        'No knowledge record ' + sourceId + ' was written by you, so there is no work to count.',
      );
    }
    return { sourceKind: 'publish_knowledge', sourceId: row.id, title: row.title };
  }

  if (input.sourceKind === 'submit_completion_claim') {
    // A claim is the evidenced act: the kernel signs it and stores its
    // artifacts. The ownership column is the check — any claim this person
    // submitted is work they did. Deciding whether the claim itself is true is
    // a verifier's job and a different award, so that is not asked here.
    const row = await db.one<{ id: string; title: string }>(
      'SELECT id, title FROM claims WHERE (id = $1 OR code = $2) AND submitted_by = $3',
      [sourceId, sourceId, input.actorId],
    );
    if (!row) {
      throw new WalletError(
        'UNVERIFIED_SOURCE',
        409,
        'No completion claim ' + sourceId + ' was submitted by you, so there is no work to count.',
      );
    }
    return { sourceKind: 'submit_completion_claim', sourceId: row.id, title: row.title };
  }

  throw new WalletError(
    'MINING_NOT_OPEN',
    422,
    'Pilot mining is not open for ' + (input.sourceKind || 'that kind of work') + ' yet. Nothing is awarded on trust.',
  );
}

/* ---------- award ---------- */

/**
 * Credit one completed piece of work, once.
 *
 * Idempotent by construction: the unique index refuses a second row for the
 * same (actor, kind, source), and this function returns the row that already
 * exists instead of writing a second credit. `created` says which happened, so
 * a caller can tell a first award from a replay without guessing.
 *
 * The amount comes from PILOT_TOKEN_RULES, never from the caller. Exported for
 * the work flows themselves (engine commands, governance) — they know, on the
 * server, that the work was done and can award without a round trip.
 */
export async function awardPilotTokens(
  db: KernelStore,
  input: { actorId: string; sourceKind: string; sourceId: string; reason?: string },
): Promise<{ entry: PilotTokenEntry; created: boolean }> {
  await initPilotTokenSchema(db);

  const rule = (PILOT_TOKEN_RULES as Record<string, number | undefined>)[input.sourceKind];
  if (rule === undefined) {
    throw new WalletError(
      'UNKNOWN_SOURCE_KIND',
      422,
      'There is no pilot rule for ' + (input.sourceKind || 'that kind of work') + '.',
    );
  }

  const sourceId = input.sourceId.trim();
  if (!input.actorId || !sourceId) {
    throw new WalletError('INVALID_REQUEST', 400, 'An award needs a person and the record it belongs to.');
  }

  const amount = Math.max(0, Math.round(Number(rule) || 0));
  const id = 'PTL-' + crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase();
  const now = new Date().toISOString();
  const reason =
    (input.reason ?? '').trim().slice(0, 240) || LABELS[input.sourceKind as PilotSourceKind] || 'Pilot work';

  await db.run(
    `INSERT INTO pilot_token_ledger (id, actor_id, amount, reason, source_kind, source_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
    [id, input.actorId, amount, reason, input.sourceKind, sourceId, now],
  );

  const row = await db.one(
    'SELECT * FROM pilot_token_ledger WHERE actor_id = $1 AND source_kind = $2 AND source_id = $3',
    [input.actorId, input.sourceKind, sourceId],
  );
  if (!row) {
    throw new WalletError('UNVERIFIED_SOURCE', 409, 'The award was refused by the ledger; nothing was credited.');
  }
  // The row the unique index handed back is the one already credited, so a
  // replay reports created:false — and a different amount would still not win.
  return { entry: mapEntry(row), created: (row as any).id === id };
}

/* ---------- read ---------- */

/**
 * Everything this person holds that this wallet is allowed to show: the pilot
 * record, the rules with their counts, and the soulbound tokens.
 *
 * Reads only. No function in this module moves, converts or settles anything —
 * `withdrawable` is the literal false, and there is no other value to give it.
 */
export async function getWallet(db: KernelStore, actorId: string): Promise<Wallet> {
  await initPilotTokenSchema(db);

  const rows = await db.all(
    'SELECT * FROM pilot_token_ledger WHERE actor_id = $1 ORDER BY created_at DESC, id DESC',
    [actorId],
  );
  const ledger = rows.map(mapEntry);
  const pilotTokens = ledger.reduce((sum, entry) => sum + entry.amount, 0);

  // Mining totals are computed from the ledger, never stored: a balance anyone
  // could assert would be a second truth to keep in step.
  const totals = new Map<string, { count: number; total: number }>();
  for (const entry of ledger) {
    const seen = totals.get(entry.sourceKind) ?? { count: 0, total: 0 };
    totals.set(entry.sourceKind, { count: seen.count + 1, total: seen.total + entry.amount });
  }
  const mining: WalletMiningRule[] = SOURCE_ORDER.map((sourceKind) => {
    const seen = totals.get(sourceKind) ?? { count: 0, total: 0 };
    return {
      sourceKind,
      label: LABELS[sourceKind],
      award: PILOT_TOKEN_RULES[sourceKind],
      count: seen.count,
      total: seen.total,
    };
  });

  const sbts = await getSbTsForActor(db, actorId);

  return {
    actorId,
    pilotTokens,
    withdrawable: false,
    notice: PILOT_TOKEN_NOTICE,
    mining,
    ledger,
    sbts,
  };
}
