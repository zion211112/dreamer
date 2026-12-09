import type { KernelStore } from './db/kernel/store.js';

/**
 * Kernel metrics — honest aggregates, computed by SQL at read time.
 *
 * Every number here is a COUNT/SUM over the kernel's own tables in the same
 * database the commands write to. No cache, no sampling, no invented series:
 * what the ledger holds is what the metrics say. Values are scoped to the
 * whole kernel (an operator-grade lens), not one actor's visibility slice —
 * the route marks that clearly and requires a session.
 */
export interface WorkspaceMetrics {
  generatedAt: string;
  undertakings: { state: string; count: number }[];
  commitments: { state: string; count: number }[];
  claims: { assuranceState: string; count: number }[];
  provenance: {
    totalEntries: number;
    last7d: number;
    last30d: number;
    latestSeq: number;
  };
  value: { dimension: string; total: number; unitCount: number }[];
  knowledge: { records: number; reuseTotal: number };
  sbts: { active: number; revoked: number };
  fieldSync: { pendingBatches: number };
}


export async function getWorkspaceMetrics(db: KernelStore): Promise<WorkspaceMetrics> {
  const group = async (sql: string): Promise<{ key: string; count: number }[]> =>
    (await db.all(sql, [])) as { key: string; count: number }[];

  const undertakings = await group(
    "SELECT lifecycle_state AS key, COUNT(*) AS count FROM undertakings GROUP BY lifecycle_state ORDER BY count DESC"
  );
  const commitments = await group(
    "SELECT obligation_state AS key, COUNT(*) AS count FROM commitments GROUP BY obligation_state ORDER BY count DESC"
  );
  const claims = await group(
    "SELECT assurance_state AS key, COUNT(*) AS count FROM claims GROUP BY assurance_state ORDER BY count DESC"
  );

  // The clock is read in the kernel, not in SQL: `datetime('now', ...)` is a
  // SQLite function, and the cutoffs must be the same string on either store.
  const DAY_MS = 24 * 60 * 60 * 1000;
  const weekAgo = new Date(Date.now() - 7 * DAY_MS).toISOString();
  const monthAgo = new Date(Date.now() - 30 * DAY_MS).toISOString();
  const prov = (await db.one(
    `SELECT
         (SELECT COUNT(*) FROM provenance_log) AS totalEntries,
         (SELECT COUNT(*) FROM provenance_log WHERE created_at >= $1) AS last7d,
         (SELECT COUNT(*) FROM provenance_log WHERE created_at >= $2) AS last30d,
         (SELECT COALESCE(MAX(seq), 0) FROM provenance_log) AS latestSeq`,
    [weekAgo, monthAgo]
  )) as { totalEntries: number; last7d: number; last30d: number; latestSeq: number };

  const value = (
    await db.all(`SELECT dimension AS key, SUM(monetary_ref_kes) AS total, COUNT(*) AS unitCount
         FROM value_entries GROUP BY dimension ORDER BY total DESC`, []) as { key: string; total: number | null; unitCount: number }[]
  ).map((r) => ({ dimension: r.key, total: r.total ?? 0, unitCount: r.unitCount }));

  const knowledge = await db.one('SELECT COUNT(*) AS records, COALESCE(SUM(reuse_count), 0) AS reuseTotal FROM knowledge_records', []) as { records: number; reuseTotal: number };

  const sbtsRows = await db.all('SELECT status AS key, COUNT(*) AS count FROM soulbound_tokens GROUP BY status', []) as { key: string; count: number }[];
  const sbts = {
    active: sbtsRows.find((r) => r.key === 'active')?.count ?? 0,
    revoked: sbtsRows.find((r) => r.key === 'revoked')?.count ?? 0,
  };

  // Offline sync backlog: field captures observed but not yet synced.
  const fieldSync = await db.one("SELECT COUNT(*) AS pending FROM activities WHERE synced_at IS NULL AND device_id IS NOT NULL", []) as { pending: number };

  return {
    generatedAt: new Date().toISOString(),
    undertakings: undertakings.map((r) => ({ state: r.key, count: r.count })),
    commitments: commitments.map((r) => ({ state: r.key, count: r.count })),
    claims: claims.map((r) => ({ assuranceState: r.key, count: r.count })),
    provenance: prov,
    value,
    knowledge: { records: knowledge.records, reuseTotal: knowledge.reuseTotal },
    sbts,
    fieldSync: { pendingBatches: fieldSync.pending },
  };
}
