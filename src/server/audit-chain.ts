import { sql } from 'drizzle-orm';
import { auditEvents } from './db/schema';
import { canonicalJson, sha256Hex } from './canonical';

type Transaction = Parameters<Parameters<typeof import('./db/client').db.transaction>[0]>[0];
/** Either the root db client or a transaction handle. */
export type DbExecutor = typeof db | Transaction;
import { db } from './db/client';

const GENESIS = '0'.repeat(64);

export interface AuditEntryInput {
  organizationId: string | null;
  actorPersonId: string;
  action: string;
  subjectType: string;
  subjectId: string;
  details?: unknown;
  /** Extra context hashed with the entry and stored inside details. */
  payload?: unknown;
}

/**
 * Appends one hash-chained audit row. The payload is the insert's own data;
 * entryHash links on the previous row's entryHash (seq desc, nulls last).
 * Called inside the caller's transaction so state change and audit are atomic.
 */
export async function appendAudit(tx: DbExecutor, input: AuditEntryInput): Promise<void> {
  // Serialize chain appends across concurrent transactions so two writers
  // cannot read the same tail and fork the sequence.
  await tx.execute(sql`select pg_advisory_xact_lock(728192)`);
  const [last] = await tx.select({ seq: auditEvents.seq, entryHash: auditEvents.entryHash })
    .from(auditEvents)
    .orderBy(sql`${auditEvents.seq} desc nulls last`)
    .limit(1);
  const seq = (last?.seq ?? 0) + 1;
  const prevLogHash = last?.entryHash ?? GENESIS;
  const occurredAt = new Date();
  const occurredAtIso = occurredAt.toISOString();
  const details = input.payload === undefined
    ? (input.details ?? {})
    : { ...(typeof input.details === 'object' && input.details !== null ? input.details as Record<string, unknown> : {}), payload: input.payload };
  const payloadHash = sha256Hex({
    actorPersonId: input.actorPersonId,
    action: input.action,
    details,
    occurredAt: occurredAtIso,
    organizationId: input.organizationId ?? null,
    subjectId: input.subjectId,
    subjectType: input.subjectType,
  });
  const entryHash = sha256Hex({
    action: input.action,
    actorPersonId: input.actorPersonId,
    createdAt: occurredAtIso,
    payloadHash,
    prevLogHash,
    seq,
  });
  await tx.insert(auditEvents).values({
    organizationId: input.organizationId,
    actorPersonId: input.actorPersonId,
    action: input.action,
    subjectType: input.subjectType,
    subjectId: input.subjectId,
    details,
    seq,
    prevLogHash,
    payloadHash,
    entryHash,
    occurredAt,
  });
}
