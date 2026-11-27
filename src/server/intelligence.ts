import { Router } from 'express';
import { and, eq, sql } from 'drizzle-orm';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from './auth';
import { db } from './db/client';
import { aptPersons, undertakings, workReports } from './db/schema';
import { appendAudit } from './audit-chain';
import { sha256Hex } from './canonical';

interface Finding {
  title: string;
  severity: 'contested' | 'attention' | 'neutral';
  citations: Array<{ undertakingId: string; reportId: string }>;
  suggestedAction: string;
}

/** Same record visibility as /api/records: member, participant, or open scope. */
function visibleUndertakings(personId: string) {
  return sql`(${undertakings.status} = 'open'
    or exists (select 1 from organization_memberships m where m.organization_id = ${undertakings.organizationId} and m.person_id = ${personId} and m.revoked_at is null)
    or exists (select 1 from undertaking_participants p where p.undertaking_id = ${undertakings.id} and p.person_id = ${personId}))`;
}

export function createIntelligenceRouter(): Router {
  const router = Router();

  /**
   * Rule-based findings (Phase 7): no model, no invented data. Every finding
   * cites visible records only, and each query run is audited.
   */
  router.get('/intelligence', async (req, res) => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) return res.status(401).json({ error: 'unauthenticated' });
    const [person] = await db.select({ id: aptPersons.id }).from(aptPersons).where(eq(aptPersons.authUserId, session.user.id)).limit(1);
    if (!person) return res.status(403).json({ error: 'person_identity_missing' });

    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().slice(0, 200) : '';
    const like = q ? `%${q.replace(/[\\%_]/g, (character) => `\\${character}`)}%` : null;
    const textMatch = like
      ? sql`(${undertakings.title} ilike ${like} or ${undertakings.scope} ilike ${like} or ${workReports.report} ilike ${like})`
      : sql`true`;
    const visibility = visibleUndertakings(person.id);

    const base = { undertakingId: undertakings.id, title: undertakings.title, status: undertakings.status, reportId: workReports.id, report: workReports.report };

    const disputed = await db.select(base)
      .from(workReports).innerJoin(undertakings, eq(undertakings.id, workReports.undertakingId))
      .where(and(visibility, eq(workReports.standing, 'disputed'), textMatch)).limit(10);

    const contradictions = await db.select(base)
      .from(workReports).innerJoin(undertakings, eq(undertakings.id, workReports.undertakingId))
      .where(and(visibility, sql`${workReports.contradictsReportId} is not null`, textMatch)).limit(10);

    const staleUnreviewed = await db.select(base)
      .from(workReports).innerJoin(undertakings, eq(undertakings.id, workReports.undertakingId))
      .where(and(
        visibility,
        textMatch,
        sql`not exists (select 1 from work_reviews r where r.report_id = ${workReports.id})`,
        sql`${workReports.createdAt} < now() - interval '24 hours'`,
        sql`${workReports.standing} = 'reported'`,
      )).limit(10);

    const neverAssessed = await db.select({ ...base, reportCount: sql<number>`count(*)` })
      .from(workReports).innerJoin(undertakings, eq(undertakings.id, workReports.undertakingId))
      .where(and(visibility, eq(undertakings.status, 'closed'), eq(workReports.standing, 'reported'), textMatch,
        sql`not exists (select 1 from work_reviews r join work_reports rr on rr.id = r.report_id where rr.undertaking_id = ${undertakings.id})`))
      .groupBy(undertakings.id, workReports.id, undertakings.title, undertakings.status, workReports.report)
      .limit(10);

    const findings: Finding[] = [];
    for (const row of disputed) findings.push({
      title: `Disputed report on ${row.title}`,
      severity: 'contested',
      citations: [{ undertakingId: row.undertakingId, reportId: row.reportId }],
      suggestedAction: 'Review the disputed report and record a decision.',
    });
    for (const row of contradictions) findings.push({
      title: `Contradictory account filed on ${row.title}`,
      severity: 'contested',
      citations: [{ undertakingId: row.undertakingId, reportId: row.reportId }],
      suggestedAction: 'Compare the contradictory account against the report it contests.',
    });
    for (const row of staleUnreviewed) findings.push({
      title: `Report awaiting review on ${row.title}`,
      severity: 'attention',
      citations: [{ undertakingId: row.undertakingId, reportId: row.reportId }],
      suggestedAction: 'Assign an independent reviewer to the unreviewed report.',
    });
    for (const row of neverAssessed) findings.push({
      title: `Closed work never assessed: ${row.title}`,
      severity: 'neutral',
      citations: [{ undertakingId: row.undertakingId, reportId: row.reportId }],
      suggestedAction: 'Close the evidence loop before the record is relied on.',
    });
    const capped = findings.slice(0, 10);

    const generatedAt = new Date();
    const provenanceHash = sha256Hex(capped);
    await appendAudit(db, {
      organizationId: null,
      actorPersonId: person.id,
      action: 'intelligence.query_executed',
      subjectType: 'intelligence_query',
      subjectId: person.id,
      details: { query: q, findings: capped.length },
    });
    return res.json({ data: { generatedAt: generatedAt.toISOString(), provenanceHash, findings: capped } });
  });

  return router;
}
