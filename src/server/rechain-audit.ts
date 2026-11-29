import { sql } from 'drizzle-orm';
import { db } from './db/client';
import { auditEvents } from './db/schema';
import { canonicalJson, sha256Hex } from './canonical';

/**
 * One-shot maintenance: recomputes payload_hash and entry_hash for every
 * audit row with the exact appendAudit canonical math. Repairs the migration
 * 0007 SQL backfill, whose hand-built payload JSON was not canonical. The
 * append-only trigger is dropped and recreated around the pass.
 *
 * Run once: `npx tsx src/server/rechain-audit.ts`
 */

async function rechain(): Promise<void> {
  await db.execute(sql`drop trigger if exists audit_events_append_only on audit_events`);
  const rows = await db.select().from(auditEvents).orderBy(sql`${auditEvents.occurredAt} asc`, sql`${auditEvents.id} asc`);
  const GENESIS = '0'.repeat(64);
  let prevLogHash = GENESIS;
  let seq = 0;
  for (const row of rows) {
    seq += 1;
    const occurredAtIso = row.occurredAt.toISOString();
    const payloadHash = sha256Hex({
      actorPersonId: row.actorPersonId,
      action: row.action,
      details: row.details ?? {},
      occurredAt: occurredAtIso,
      organizationId: row.organizationId ?? null,
      subjectId: row.subjectId,
      subjectType: row.subjectType,
    });
    const entryHash = sha256Hex({
      action: row.action,
      actorPersonId: row.actorPersonId,
      createdAt: occurredAtIso,
      payloadHash,
      prevLogHash,
      seq,
    });
    await db.execute(sql`update audit_events set seq = ${seq}, payload_hash = ${payloadHash}, prev_log_hash = ${prevLogHash}, entry_hash = ${entryHash} where id = ${row.id}`);
    prevLogHash = entryHash;
  }
  await db.execute(sql`create trigger audit_events_append_only before update or delete on audit_events for each row execute function apt_audit_events_no_mutation()`);
  console.log(`re-chained ${rows.length} audit rows`);
}

rechain().then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
