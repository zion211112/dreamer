import express, { type ErrorRequestHandler } from 'express';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { auth } from './auth';
import { db } from './db/client';
import { appendAudit } from './audit-chain';
import { createIntelligenceRouter } from './intelligence';
import { createFieldSyncRouter } from './field-sync';
import { buildReportBundle, signingConfigured, verifyBundle } from './vc';
import { aptPersons, auditEvents, opportunities, organizationMemberships, organizations, undertakingInterests, undertakingOffers, undertakingParticipants, undertakings, workReportArtifacts, workReports, workReviews } from './db/schema';
import { withOrganizationAuthorization } from './authorization';
import { createBenbenosRouter } from './benbenos/router';
import { createWorkbenchRouter } from './workbench/routes';
import { createStudioRouter } from './studio/routes';
import { isTrustedRequestOrigin, parseTrustedOrigins } from './trusted-origins';
import { maturityAfterAcceptance, maturityAfterSupportedReport, standingAfterReview } from '../../libs/domain/src/work-state';
import { computeArtifactHash, computeReportHash } from './report-hash';

const ARTIFACT_KINDS = ['photo', 'receipt', 'inspection_sheet', 'measurement', 'community_account', 'other'] as const;

const app = express();
app.disable('x-powered-by');
app.all('/api/auth/*splat', toNodeHandler(auth));
// Benben-OS accepts marked answer sheets, so its body limit is larger than the identity API's.
app.use('/api/benbenos', express.json({ limit: '256kb' }));
app.use(express.json({ limit: '32kb' }));
const trustedOrigins = parseTrustedOrigins(process.env['BETTER_AUTH_URL'], process.env['APT_EXTRA_TRUSTED_ORIGINS']);
app.use((req, res, next) => {
  if (!req.path.startsWith('/api/') || !['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  if (!isTrustedRequestOrigin(req.get('origin'), trustedOrigins)) {
    return res.status(403).json({ error: 'origin_forbidden' });
  }
  return next();
});

app.get('/api/health', async (_req, res) => {
  try {
    await db.execute(sql`select 1`);
    return res.json({ status: 'ok', database: 'connected' });
  } catch {
    return res.status(503).json({ status: 'unavailable', database: 'unavailable' });
  }
});

// The workbench router owns the undertaking read model and its decision routes.
app.use('/api', createWorkbenchRouter());
// The intelligence router derives rule-based findings from authorized records.
app.use('/api', createIntelligenceRouter());
// Offline field capture sync and conflict adjudication (B17).
app.use('/api', createFieldSyncRouter());
// The Studio query engine answers typed object queries and authorized neighborhoods.
app.use('/api', createStudioRouter());

app.get('/api/me/network', async (req, res) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).json({ error: 'unauthenticated' });
  const [person] = await db.select({ id: aptPersons.id }).from(aptPersons).where(eq(aptPersons.authUserId, session.user.id)).limit(1);
  if (!person) return res.status(403).json({ error: 'person_identity_missing' });
  const organizationsForPerson = await db.select({ id: organizations.id, name: organizations.name, standing: organizations.standing, role: organizationMemberships.role })
    .from(organizationMemberships).innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
    .where(and(eq(organizationMemberships.personId, person.id), isNull(organizationMemberships.revokedAt)));
  const organizationIds = organizationsForPerson.map((organization) => organization.id);
  const members = organizationIds.length ? await db.select({ id: aptPersons.id, name: aptPersons.displayName, organizationId: organizations.id, organizationName: organizations.name, role: organizationMemberships.role })
    .from(organizationMemberships).innerJoin(aptPersons, eq(aptPersons.id, organizationMemberships.personId)).innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
    .where(and(sql`${organizationMemberships.organizationId} in (${sql.join(organizationIds.map((id) => sql`${id}`), sql`, `)})`, isNull(organizationMemberships.revokedAt))) : [];
  return res.json({ data: { organizations: organizationsForPerson, members: members.filter((member) => member.id !== person.id) } });
});

app.get('/api/me/organizations', async (req, res) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).json({ error: 'unauthenticated' });
  const rows = await db.select({
    id: organizations.id,
    name: organizations.name,
    standing: organizations.standing,
    role: organizationMemberships.role,
  }).from(organizationMemberships)
    .innerJoin(aptPersons, eq(aptPersons.id, organizationMemberships.personId))
    .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
    .where(and(eq(aptPersons.authUserId, session.user.id), isNull(organizationMemberships.revokedAt)));
  return res.json({ data: rows });
});

app.post('/api/organizations', async (req, res) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).json({ error: 'unauthenticated' });
  const { name } = req.body as { name?: unknown };
  if (typeof name !== 'string' || name.trim().length < 2 || name.length > 200) {
    return res.status(400).json({ error: 'invalid_organization_name' });
  }

  const created = await db.transaction(async (tx) => {
    const [person] = await tx.select({ id: aptPersons.id }).from(aptPersons)
      .where(eq(aptPersons.authUserId, session.user.id)).limit(1);
    if (!person) return null;
    const [organization] = await tx.insert(organizations).values({
      name: name.trim(),
      createdByPersonId: person.id,
    }).returning();
    await tx.insert(organizationMemberships).values({
      organizationId: organization.id,
      personId: person.id,
      role: 'owner',
      grantedByPersonId: person.id,
    });
    return organization;
  });
  if (!created) return res.status(403).json({ error: 'person_identity_missing' });
  return res.status(201).json({ data: created });
});

app.get('/api/organizations/:organizationId/opportunities', async (req, res) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).json({ error: 'unauthenticated' });
  const result = await withOrganizationAuthorization(session.user.id, req.params['organizationId'], 'organization:read', async (tx, membership) =>
    tx.select().from(opportunities)
      .where(eq(opportunities.organizationId, membership.organizationId))
      .orderBy(desc(opportunities.createdAt)),
  );
  if (!result.authorized) return res.status(403).json({ error: 'forbidden' });
  return res.json({ data: result.value });
});

app.post('/api/organizations/:organizationId/opportunities', async (req, res) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).json({ error: 'unauthenticated' });
  const { title, scope } = req.body as { title?: unknown; scope?: unknown };
  if (typeof title !== 'string' || title.trim().length < 3 || title.length > 200 || typeof scope !== 'string' || !scope.trim() || scope.length > 10_000) {
    return res.status(400).json({ error: 'invalid_opportunity' });
  }

  const result = await withOrganizationAuthorization(session.user.id, req.params['organizationId'], 'opportunity:publish', async (tx, membership) => {
    const [created] = await tx.insert(opportunities).values({
      organizationId: membership.organizationId,
      createdByPersonId: membership.personId,
      title: title.trim(),
      scope: scope.trim(),
    }).returning();
    return created;
  });
  if (!result.authorized) return res.status(403).json({ error: 'forbidden' });
  return res.status(201).json({ data: result.value });
});

app.get('/api/records', async (req, res) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).json({ error: 'unauthenticated' });
  const [person] = await db.select({ id: aptPersons.id }).from(aptPersons).where(eq(aptPersons.authUserId, session.user.id)).limit(1);
  if (!person) return res.status(403).json({ error: 'person_identity_missing' });
  const visibleUndertakings = await db.select({ id: undertakings.id, organizationId: undertakings.organizationId, organizationName: organizations.name, organizationStanding: organizations.standing, title: undertakings.title, scope: undertakings.scope, status: undertakings.status, createdAt: undertakings.createdAt })
    .from(undertakings).innerJoin(organizations, eq(organizations.id, undertakings.organizationId))
    .where(sql`${undertakings.status} = 'open' or exists (select 1 from organization_memberships m where m.organization_id = ${undertakings.organizationId} and m.person_id = ${person.id} and m.revoked_at is null) or exists (select 1 from undertaking_participants p where p.undertaking_id = ${undertakings.id} and p.person_id = ${person.id})`)
    .orderBy(desc(undertakings.createdAt)).limit(100);
  const events = await db.select({ id: auditEvents.id, organizationId: auditEvents.organizationId, organizationName: organizations.name, actorName: aptPersons.displayName, action: auditEvents.action, subjectType: auditEvents.subjectType, subjectId: auditEvents.subjectId, occurredAt: auditEvents.occurredAt, seq: auditEvents.seq, prevLogHash: auditEvents.prevLogHash, entryHash: auditEvents.entryHash, payloadHash: auditEvents.payloadHash })
    .from(auditEvents).leftJoin(organizations, eq(organizations.id, auditEvents.organizationId)).innerJoin(aptPersons, eq(aptPersons.id, auditEvents.actorPersonId))
    .where(sql`(
      exists (select 1 from organization_memberships m where m.organization_id = ${auditEvents.organizationId} and m.person_id = ${person.id} and m.revoked_at is null)
      or (${auditEvents.actorPersonId} = ${person.id} and exists (select 1 from undertaking_participants p where p.person_id = ${person.id} and ((p.undertaking_id = ${auditEvents.subjectId} and ${auditEvents.subjectType} = 'undertaking') or exists (select 1 from undertaking_offers o where o.id = ${auditEvents.subjectId} and o.undertaking_id = p.undertaking_id and ${auditEvents.subjectType} = 'offer') or exists (select 1 from work_reports r where r.id = ${auditEvents.subjectId} and r.undertaking_id = p.undertaking_id and ${auditEvents.subjectType} = 'report') or exists (select 1 from participant_reflections pr where pr.id = ${auditEvents.subjectId} and pr.undertaking_id = p.undertaking_id and pr.author_person_id = ${person.id} and ${auditEvents.subjectType} = 'participant_reflection'))))
    ) and (
      ${auditEvents.subjectType} <> 'participant_reflection'
      or (${auditEvents.actorPersonId} = ${person.id} and ${auditEvents.subjectType} = 'participant_reflection')
      or exists (select 1 from participant_reflections pr join undertakings u on u.id = pr.undertaking_id join organization_memberships m on m.organization_id = u.organization_id where pr.id = ${auditEvents.subjectId} and m.person_id = ${person.id} and m.revoked_at is null and m.role in ('owner', 'administrator', 'manager'))
    )`)
    .orderBy(desc(auditEvents.occurredAt)).limit(150);
  return res.json({ data: { undertakings: visibleUndertakings, events } });
});

app.post('/api/organizations/:organizationId/undertakings', async (req, res) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).json({ error: 'unauthenticated' });
  const { title, scope } = req.body as { title?: unknown; scope?: unknown };
  if (typeof title !== 'string' || title.trim().length < 3 || title.length > 200 || typeof scope !== 'string' || !scope.trim() || scope.length > 10_000) {
    return res.status(400).json({ error: 'invalid_undertaking' });
  }
  const result = await withOrganizationAuthorization(session.user.id, req.params['organizationId'], 'undertaking:create', async (tx, membership) => {
    const [created] = await tx.insert(undertakings).values({
      organizationId: membership.organizationId,
      createdByPersonId: membership.personId,
      title: title.trim(),
      scope: scope.trim(),
    }).returning();
    await appendAudit(tx, { organizationId: membership.organizationId, actorPersonId: membership.personId, action: 'undertaking.created', subjectType: 'undertaking', subjectId: created.id });
    return created;
  });
  if (!result.authorized) return res.status(403).json({ error: 'forbidden' });
  return res.status(201).json({ data: result.value });
});

app.post('/api/undertakings/:undertakingId/interests', async (req, res) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).json({ error: 'unauthenticated' });
  const { message } = req.body as { message?: unknown };
  if (typeof message !== 'string' || !message.trim() || message.length > 4_000) return res.status(400).json({ error: 'invalid_interest' });
  const result = await db.transaction(async (tx) => {
    const [person] = await tx.select({ id: aptPersons.id }).from(aptPersons).where(eq(aptPersons.authUserId, session.user.id)).limit(1);
    const [undertaking] = await tx.select().from(undertakings).where(and(eq(undertakings.id, req.params['undertakingId']), eq(undertakings.status, 'open'))).limit(1);
    if (!person || !undertaking) return { kind: 'unavailable' as const };
    const [membership] = await tx.select({ id: organizationMemberships.id }).from(organizationMemberships).where(and(eq(organizationMemberships.personId, person.id), eq(organizationMemberships.organizationId, undertaking.organizationId), isNull(organizationMemberships.revokedAt))).limit(1);
    if (membership) return { kind: 'member' as const };
    const [created] = await tx.insert(undertakingInterests).values({ undertakingId: undertaking.id, personId: person.id, message: message.trim() }).onConflictDoNothing().returning();
    if (!created) return { kind: 'duplicate' as const };
    await appendAudit(tx, { organizationId: undertaking.organizationId, actorPersonId: person.id, action: 'undertaking.interest_submitted', subjectType: 'undertaking', subjectId: undertaking.id });
    return { kind: 'created' as const, data: created };
  }, { isolationLevel: 'serializable' });
  if (result.kind === 'unavailable') return res.status(404).json({ error: 'undertaking_unavailable' });
  if (result.kind === 'member') return res.status(403).json({ error: 'organization_members_do_not_submit_interest' });
  if (result.kind === 'duplicate') return res.status(409).json({ error: 'interest_already_submitted' });
  return res.status(201).json({ data: result.data });
});

app.post('/api/organizations/:organizationId/undertakings/:undertakingId/offers', async (req, res) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).json({ error: 'unauthenticated' });
  const { interestId, proposal } = req.body as { interestId?: unknown; proposal?: unknown };
  if (typeof interestId !== 'string' || typeof proposal !== 'string' || !proposal.trim() || proposal.length > 4_000) return res.status(400).json({ error: 'invalid_offer' });
  const result = await withOrganizationAuthorization(session.user.id, req.params['organizationId'], 'undertaking:decide', async (tx, membership) => {
    const [parent] = await tx.select({ id: undertakings.id, organizationId: undertakings.organizationId, status: undertakings.status }).from(undertakings)
      .where(and(eq(undertakings.id, req.params['undertakingId']), eq(undertakings.organizationId, membership.organizationId))).limit(1);
    const [interest] = await tx.select().from(undertakingInterests).where(and(eq(undertakingInterests.id, interestId), eq(undertakingInterests.undertakingId, req.params['undertakingId']))).limit(1);
    if (!parent || !interest) return { kind: 'not_found' as const };
    if (parent.status === 'closed') return { kind: 'closed' as const };
    const [offer] = await tx.insert(undertakingOffers).values({ undertakingId: parent.id, interestId: interest.id, issuedByPersonId: membership.personId, offeredToPersonId: interest.personId, proposal: proposal.trim() }).onConflictDoNothing().returning();
    if (!offer) return { kind: 'conflict' as const };
    await appendAudit(tx, { organizationId: membership.organizationId, actorPersonId: membership.personId, action: 'undertaking.offer_issued', subjectType: 'offer', subjectId: offer.id });
    return { kind: 'created' as const, data: offer };
  });
  if (!result.authorized) return res.status(403).json({ error: 'forbidden' });
  if (result.value.kind === 'not_found') return res.status(404).json({ error: 'interest_not_found' });
  if (result.value.kind === 'closed') return res.status(409).json({ error: 'undertaking_closed' });
  if (result.value.kind === 'conflict') return res.status(409).json({ error: 'offer_already_exists' });
  return res.status(201).json({ data: result.value.data });
});

app.post('/api/undertaking-offers/:offerId/decision', async (req, res) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).json({ error: 'unauthenticated' });
  const { decision } = req.body as { decision?: unknown };
  if (decision !== 'accepted' && decision !== 'declined') return res.status(400).json({ error: 'invalid_decision' });
  const result = await db.transaction(async (tx) => {
    const [person] = await tx.select({ id: aptPersons.id }).from(aptPersons).where(eq(aptPersons.authUserId, session.user.id)).limit(1);
    if (!person) return { kind: 'forbidden' as const };
    const [offer] = await tx.select({ offer: undertakingOffers, organizationId: undertakings.organizationId, status: undertakings.status, maturity: undertakings.maturity }).from(undertakingOffers)
      .innerJoin(undertakings, eq(undertakings.id, undertakingOffers.undertakingId)).where(eq(undertakingOffers.id, req.params['offerId'])).limit(1);
    if (!offer || offer.offer.offeredToPersonId !== person.id) return { kind: 'unavailable' as const };
    if (offer.status === 'closed') return { kind: 'closed' as const };
    if (offer.offer.status !== 'pending') return { kind: 'unavailable' as const };
    const [changed] = await tx.update(undertakingOffers).set({ status: decision, decidedByPersonId: person.id, decidedAt: new Date() })
      .where(and(eq(undertakingOffers.id, offer.offer.id), eq(undertakingOffers.status, 'pending'))).returning();
    if (!changed) return { kind: 'conflict' as const };
    if (decision === 'accepted') {
      await tx.insert(undertakingParticipants).values({ undertakingId: offer.offer.undertakingId, personId: person.id, offerId: offer.offer.id }).onConflictDoNothing();
      // Four-axis state: acceptance is a recorded lifecycle event that also
      // makes the work real (planned -> prototype). Server-set, idempotent.
      const maturity = maturityAfterAcceptance(offer.maturity);
      await tx.update(undertakings).set({ status: 'active', maturity }).where(eq(undertakings.id, offer.offer.undertakingId));
      if (maturity !== offer.maturity) {
        await appendAudit(tx, { organizationId: offer.organizationId, actorPersonId: person.id, action: 'undertaking.maturity_advanced', subjectType: 'undertaking', subjectId: offer.offer.undertakingId, details: { from: offer.maturity, to: maturity, reason: 'offer_accepted' } });
      }
    }
    await appendAudit(tx, { organizationId: offer.organizationId, actorPersonId: person.id, action: `undertaking.offer_${decision}`, subjectType: 'offer', subjectId: offer.offer.id });
    return { kind: 'decided' as const, data: changed };
  }, { isolationLevel: 'serializable' });
  if (result.kind === 'forbidden') return res.status(403).json({ error: 'forbidden' });
  if (result.kind === 'unavailable') return res.status(404).json({ error: 'offer_unavailable' });
  if (result.kind === 'closed') return res.status(409).json({ error: 'undertaking_closed' });
  if (result.kind === 'conflict') return res.status(409).json({ error: 'offer_already_decided' });
  return res.json({ data: result.data });
});

app.post('/api/undertakings/:undertakingId/reports', async (req, res) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).json({ error: 'unauthenticated' });
  const { report, artifacts, contradictsReportId } = req.body as { report?: unknown; artifacts?: unknown; contradictsReportId?: unknown };
  if (typeof report !== 'string' || !report.trim() || report.length > 10_000) return res.status(400).json({ error: 'invalid_report' });
  if (artifacts !== undefined && !Array.isArray(artifacts)) return res.status(400).json({ error: 'invalid_artifacts' });
  const artifactList = (Array.isArray(artifacts) ? artifacts : []) as Array<{ label?: unknown; summary?: unknown; kind?: unknown }>;
  if (artifactList.length > 10) return res.status(400).json({ error: 'invalid_artifacts' });
  for (const artifact of artifactList) {
    if (typeof artifact.label !== 'string' || !artifact.label.trim() || artifact.label.trim().length > 120
      || typeof artifact.summary !== 'string' || !artifact.summary.trim() || artifact.summary.trim().length > 1000
      || !ARTIFACT_KINDS.includes(artifact.kind as typeof ARTIFACT_KINDS[number])) {
      return res.status(400).json({ error: 'invalid_artifacts' });
    }
  }
  if (contradictsReportId !== undefined && (typeof contradictsReportId !== 'string' || !contradictsReportId)) {
    return res.status(400).json({ error: 'invalid_contradiction' });
  }
  const result = await db.transaction(async (tx) => {
    const [person] = await tx.select({ id: aptPersons.id }).from(aptPersons).where(eq(aptPersons.authUserId, session.user.id)).limit(1);
    const [undertaking] = person ? await tx.select({ organizationId: undertakings.organizationId, status: undertakings.status, evidenceRequired: undertakings.evidenceRequired }).from(undertakings).where(eq(undertakings.id, req.params['undertakingId'])).limit(1) : [];
    const [participation] = person && undertaking ? await tx.select({ id: undertakingParticipants.id }).from(undertakingParticipants).where(and(eq(undertakingParticipants.undertakingId, req.params['undertakingId']), eq(undertakingParticipants.personId, person.id))).limit(1) : [];
    if (!person || !undertaking || !participation) return { kind: 'forbidden' as const };
    if (undertaking.status === 'closed') return { kind: 'closed' as const };
    // Evidence guard as data: refusal is itself on the audit record.
    if (undertaking.evidenceRequired > 0 && artifactList.length < undertaking.evidenceRequired) {
      await appendAudit(tx, { organizationId: undertaking.organizationId, actorPersonId: person.id, action: 'undertaking.report_refused_evidence_guard', subjectType: 'undertaking', subjectId: req.params['undertakingId'], details: { required: undertaking.evidenceRequired, provided: artifactList.length } });
      return { kind: 'evidence_guard' as const, required: undertaking.evidenceRequired, provided: artifactList.length };
    }
    if (typeof contradictsReportId === 'string') {
      const [contradicted] = await tx.select({ id: workReports.id }).from(workReports)
        .where(and(eq(workReports.id, contradictsReportId), eq(workReports.undertakingId, req.params['undertakingId']))).limit(1);
      if (!contradicted) return { kind: 'invalid_contradiction' as const };
    }
    // The canonical timestamp is fixed at insert (never the DB default) so
    // the stored hash anchor can be recomputed exactly by the Phase 6 verifier.
    const occurredAt = new Date();
    const [created] = await tx.insert(workReports).values({
      undertakingId: req.params['undertakingId'],
      authorPersonId: person.id,
      report: report.trim(),
      standing: 'reported',
      contradictsReportId: typeof contradictsReportId === 'string' ? contradictsReportId : null,
      hashAnchor: computeReportHash({ undertakingId: req.params['undertakingId'], authorPersonId: person.id, report: report.trim(), createdAt: occurredAt.toISOString() }),
      createdAt: occurredAt,
    }).returning();
    const artifactRows = artifactList.length ? await tx.insert(workReportArtifacts).values(artifactList.map((artifact) => ({
      reportId: created.id,
      label: String(artifact.label).trim(),
      kind: artifact.kind as (typeof ARTIFACT_KINDS)[number],
      summary: String(artifact.summary).trim(),
      sha256: computeArtifactHash({ label: String(artifact.label).trim(), kind: String(artifact.kind), summary: String(artifact.summary).trim(), capturedAt: occurredAt.toISOString() }),
      capturedAt: occurredAt,
    }))).returning() : [];
    await appendAudit(tx, { organizationId: undertaking.organizationId, actorPersonId: person.id, action: 'undertaking.report_submitted', subjectType: 'report', subjectId: created.id, details: { artifacts: artifactRows.length } });
    if (typeof contradictsReportId === 'string') {
      await appendAudit(tx, { organizationId: undertaking.organizationId, actorPersonId: person.id, action: 'undertaking.contradiction_filed', subjectType: 'report', subjectId: created.id, details: { contradictsReportId } });
    }
    return { kind: 'created' as const, data: { ...created, artifacts: artifactRows.map((row) => ({ ...row, capturedAt: row.capturedAt.toISOString() })) } };
  });
  if (result.kind === 'forbidden') return res.status(403).json({ error: 'participant_required' });
  if (result.kind === 'closed') return res.status(409).json({ error: 'undertaking_closed' });
  if (result.kind === 'evidence_guard') return res.status(409).json({ error: 'evidence_guard', detail: { required: result.required, provided: result.provided } });
  if (result.kind === 'invalid_contradiction') return res.status(400).json({ error: 'invalid_contradiction' });
  return res.status(201).json({ data: result.data });
});

app.post('/api/organizations/:organizationId/reports/:reportId/reviews', async (req, res) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).json({ error: 'unauthenticated' });
  const { decision, rationale } = req.body as { decision?: unknown; rationale?: unknown };
  if (!['accepted', 'disputed', 'needs_revision'].includes(String(decision)) || typeof rationale !== 'string' || !rationale.trim() || rationale.length > 4_000) return res.status(400).json({ error: 'invalid_review' });
  const result = await withOrganizationAuthorization(session.user.id, req.params['organizationId'], 'undertaking:decide', async (tx, membership) => {
    const [report] = await tx.select({ report: workReports, undertakingOrganizationId: undertakings.organizationId, undertakingId: undertakings.id, undertakingStatus: undertakings.status, undertakingMaturity: undertakings.maturity }).from(workReports).innerJoin(undertakings, eq(undertakings.id, workReports.undertakingId)).where(eq(workReports.id, req.params['reportId'])).limit(1);
    if (!report || report.undertakingOrganizationId !== membership.organizationId) return { kind: 'not_found' as const };
    // A closed undertaking accepts no new review (canReviewReport status term):
    // axis mutations never fire on a concluded record.
    if (report.undertakingStatus === 'closed') return { kind: 'closed' as const };
    if (report.report.authorPersonId === membership.personId) {
      // The refusal itself is on the record: separation of duties is audited.
      await appendAudit(tx, { organizationId: membership.organizationId, actorPersonId: membership.personId, action: 'undertaking.review_denied_self_review', subjectType: 'report', subjectId: report.report.id, details: { reason: 'author_cannot_review_own_report' } });
      return { kind: 'self_review' as const };
    }
    const [review] = await tx.insert(workReviews).values({ reportId: report.report.id, reviewerPersonId: membership.personId, decision: decision as 'accepted' | 'disputed' | 'needs_revision', rationale: rationale.trim() }).onConflictDoNothing().returning();
    if (!review) return { kind: 'already_reviewed' as const };
    // Four-axis state: the appended review decision deterministically moves
    // the report's evidence standing (one review per report, so at most once).
    const standing = standingAfterReview(decision as 'accepted' | 'disputed' | 'needs_revision');
    if (standing !== report.report.standing) {
      await tx.update(workReports).set({ standing }).where(eq(workReports.id, report.report.id));
      await appendAudit(tx, { organizationId: membership.organizationId, actorPersonId: membership.personId, action: 'report.standing_changed', subjectType: 'report', subjectId: report.report.id, details: { from: report.report.standing, to: standing, decision } });
    }
    // An accepted review is the first assessment showing the work functioning
    // (prototype -> operational only; planned -> operational is forbidden).
    if (decision === 'accepted') {
      const maturity = maturityAfterSupportedReport(report.undertakingMaturity);
      if (maturity !== report.undertakingMaturity) {
        await tx.update(undertakings).set({ maturity }).where(eq(undertakings.id, report.undertakingId));
        await appendAudit(tx, { organizationId: membership.organizationId, actorPersonId: membership.personId, action: 'undertaking.maturity_advanced', subjectType: 'undertaking', subjectId: report.undertakingId, details: { from: report.undertakingMaturity, to: maturity, reason: 'report_supported' } });
      }
    }
    await appendAudit(tx, { organizationId: membership.organizationId, actorPersonId: membership.personId, action: `undertaking.review_${decision}`, subjectType: 'report', subjectId: report.report.id });
    return { kind: 'created' as const, data: review };
  });
  if (!result.authorized) return res.status(403).json({ error: 'forbidden' });
  if (result.value.kind === 'not_found') return res.status(404).json({ error: 'report_not_found' });
  if (result.value.kind === 'closed') return res.status(409).json({ error: 'undertaking_closed' });
  if (result.value.kind === 'self_review') return res.status(403).json({ error: 'author_cannot_review_own_report' });
  if (result.value.kind === 'already_reviewed') return res.status(409).json({ error: 'report_already_reviewed' });
  return res.status(201).json({ data: result.value.data });
});

/** W3C VC 2.0 export of one work report; managing role of the owning organization only. */
app.get('/api/organizations/:organizationId/reports/:reportId/vc', async (req, res) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).json({ error: 'unauthenticated' });
  if (!signingConfigured()) return res.status(503).json({ error: 'signing_unconfigured' });
  const result = await withOrganizationAuthorization(session.user.id, req.params['organizationId'], 'undertaking:decide', async (tx, membership) => {
    const [report] = await tx.select({ id: workReports.id, report: workReports.report, standing: workReports.standing, hashAnchor: workReports.hashAnchor, createdAt: workReports.createdAt, undertakingId: workReports.undertakingId }).from(workReports)
      .innerJoin(undertakings, eq(undertakings.id, workReports.undertakingId))
      .where(and(eq(workReports.id, req.params['reportId']), eq(undertakings.organizationId, membership.organizationId))).limit(1);
    if (!report) return null;
    const [organization] = await tx.select({ id: organizations.id, name: organizations.name }).from(organizations).where(eq(organizations.id, membership.organizationId)).limit(1);
    const artifacts = await tx.select({ id: workReportArtifacts.id, label: workReportArtifacts.label, kind: workReportArtifacts.kind, summary: workReportArtifacts.summary, sha256: workReportArtifacts.sha256, capturedAt: workReportArtifacts.capturedAt })
      .from(workReportArtifacts).where(eq(workReportArtifacts.reportId, report.id)).orderBy(workReportArtifacts.capturedAt);
    return buildReportBundle({
      reportId: report.id,
      undertakingId: report.undertakingId,
      report: report.report,
      standing: report.standing,
      hashAnchor: report.hashAnchor,
      artifacts: artifacts.map((row) => ({ ...row, capturedAt: row.capturedAt.toISOString() })),
      createdAt: report.createdAt.toISOString(),
    }, { orgId: organization.id, orgName: organization.name });
  });
  if (!result.authorized) return res.status(403).json({ error: 'forbidden' });
  if (!result.value) return res.status(404).json({ error: 'report_not_found' });
  return res.json({ data: result.value });
});

/** Three-dimension verification of an untrusted bundle; any authenticated user. */
app.post('/api/vc/verify', async (req, res) => {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (!session) return res.status(401).json({ error: 'unauthenticated' });
  const { bundle } = req.body as { bundle?: unknown };
  if (typeof bundle !== 'object' || bundle === null) return res.status(400).json({ error: 'invalid_bundle' });
  const issuer = (bundle as { issuer?: { orgId?: unknown; orgName?: unknown } }).issuer;
  let issuerKnown = false;
  if (issuer && typeof issuer.orgId === 'string' && typeof issuer.orgName === 'string') {
    const [organization] = await db.select({ id: organizations.id }).from(organizations).where(and(eq(organizations.id, issuer.orgId), eq(organizations.name, issuer.orgName))).limit(1);
    issuerKnown = Boolean(organization);
  }
  return res.json({ data: verifyBundle(bundle, issuerKnown) });
});

app.use('/api/benbenos', createBenbenosRouter({
  db,
  identify: async (req) => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) return null;
    return { authUserId: session.user.id, email: session.user.email, name: session.user.name };
  },
}));

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  console.error('Request failed', error instanceof Error ? error.message : 'unknown error');
  return res.status(500).json({ error: 'internal_error' });
};
app.use(errorHandler);

const port = Number(process.env['PORT'] ?? 3000);
app.listen(port, '127.0.0.1', () => console.log(`APT-LABS workspace server listening on 127.0.0.1:${port}`));
