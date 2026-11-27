import { Router } from 'express';
import { and, desc, eq, sql } from 'drizzle-orm';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from './auth';
import { db } from './db/client';
import { aptPersons, fieldActivities, undertakings } from './db/schema';
import { appendAudit } from './audit-chain';

import { withOrganizationAuthorization } from './authorization';
import { isManagingRole } from '../../libs/domain/src/undertaking-policy';

/**
 * Offline field capture sync (B17). Bi-temporal by construction; conflicts
 * land flagged, never silently merged; resolution is an explicit managing-role
 * decision. Device capture text is retained verbatim in device_summary.
 */

interface FieldSyncItem {
  workPackageTitle?: unknown;
  summary?: unknown;
  observedAt?: unknown;
  deviceId?: unknown;
}

function validText(value: unknown, min: number, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length >= min && trimmed.length <= max ? trimmed : null;
}

function validDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function createFieldSyncRouter(): Router {
  const router = Router();

  router.post('/undertakings/:undertakingId/field-sync', async (req, res) => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) return res.status(401).json({ error: 'unauthenticated' });
    const body = req.body as { items?: unknown };
    if (!Array.isArray(body?.items) || body.items.length === 0 || body.items.length > 50) {
      return res.status(400).json({ error: 'invalid_batch' });
    }
    const results: Array<{ status: 'synced' | 'conflict' | 'duplicate' | 'invalid'; activityId?: string }> = [];
    let participant = false;
    let closed = false;
    await db.transaction(async (tx) => {
      const [person] = await tx.select({ id: aptPersons.id }).from(aptPersons).where(eq(aptPersons.authUserId, session.user.id)).limit(1);
      const [undertaking] = person ? await tx.select({ id: undertakings.id, organizationId: undertakings.organizationId, status: undertakings.status })
        .from(undertakings).innerJoin(sql`undertaking_participants`, sql`undertaking_participants.undertaking_id = ${undertakings.id} and undertaking_participants.person_id = ${person.id}`)
        .where(eq(undertakings.id, req.params['undertakingId'])).limit(1) : [];
      if (!person || !undertaking) {
        for (let i = 0; i < body.items.length; i++) results.push({ status: 'invalid' });
        return;
      }
      participant = true;
      if (undertaking.status === 'closed') {
        closed = true;
        return;
      }
      for (const item of body.items as FieldSyncItem[]) {
        const workPackageTitle = validText(item.workPackageTitle, 1, 160);
        const summary = validText(item.summary, 1, 4000);
        const observedAt = validDate(item.observedAt);
        const deviceId = validText(item.deviceId, 1, 80);
        if (!workPackageTitle || !summary || !observedAt || !deviceId) {
          results.push({ status: 'invalid' });
          continue;
        }
        const [duplicate] = await tx.select({ id: fieldActivities.id }).from(fieldActivities)
          .where(and(
            eq(fieldActivities.undertakingId, undertaking.id),
            eq(fieldActivities.authorPersonId, person.id),
            eq(fieldActivities.deviceId, deviceId),
            eq(fieldActivities.observedAt, observedAt),
            eq(fieldActivities.summary, summary),
          )).limit(1);
        if (duplicate) {
          results.push({ status: 'duplicate' });
          continue;
        }
        // Conflict: the same undertaking work package was already recorded by
        // a DIFFERENT device after this item's observation. The item lands
        // flagged for explicit adjudication; nothing is merged.
        const [conflictWith] = await tx.select({ id: fieldActivities.id }).from(fieldActivities)
          .where(and(
            eq(fieldActivities.undertakingId, undertaking.id),
            sql`lower(${fieldActivities.workPackageTitle}) = ${workPackageTitle.toLowerCase()}`,
            sql`${fieldActivities.deviceId} <> ${deviceId}`,
            sql`${fieldActivities.syncedAt} > ${observedAt.toISOString()}`,
            sql`${fieldActivities.conflictStatus} <> 'resolved'`,
          )).limit(1);
        const conflict = Boolean(conflictWith);
        const [created] = await tx.insert(fieldActivities).values({
          undertakingId: undertaking.id,
          authorPersonId: person.id,
          workPackageTitle,
          summary,
          deviceSummary: summary,
          observedAt,
          deviceId,
          conflictStatus: conflict ? 'conflict' : 'none',
        }).returning();
        await appendAudit(tx, {
          organizationId: undertaking.organizationId,
          actorPersonId: person.id,
          action: conflict ? 'field.activity_conflict' : 'field.activity_synced',
          subjectType: 'field_activity',
          subjectId: created.id,
          details: { workPackageTitle, deviceId, observedAt: observedAt.toISOString() },
        });
        results.push({ status: conflict ? 'conflict' : 'synced', activityId: created.id });
      }
    });
    if (!participant) return res.status(403).json({ error: 'participant_required' });
    if (closed) return res.status(409).json({ error: 'undertaking_closed' });
    return res.json({ data: { results } });
  });

  router.post('/organizations/:organizationId/field-activities/:activityId/resolve', async (req, res) => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) return res.status(401).json({ error: 'unauthenticated' });
    const { choice, note } = req.body as { choice?: unknown; note?: unknown };
    if (choice !== 'adopt_field' && choice !== 'adopt_server') return res.status(400).json({ error: 'invalid_resolution' });
    if (typeof note !== 'string' || !note.trim() || note.trim().length > 500) return res.status(400).json({ error: 'note_required' });
    const outcome = await withOrganizationAuthorization(session.user.id, req.params['organizationId'], 'undertaking:decide', async (tx, membership) => {
      if (!isManagingRole(membership.role)) return { kind: 'forbidden' as const };
      const [activity] = await tx.select({ activity: fieldActivities, organizationId: undertakings.organizationId })
        .from(fieldActivities).innerJoin(undertakings, eq(undertakings.id, fieldActivities.undertakingId))
        .where(eq(fieldActivities.id, req.params['activityId'])).limit(1);
      if (!activity || activity.organizationId !== membership.organizationId) return { kind: 'not_found' as const };
      if (activity.activity.conflictStatus !== 'conflict') return { kind: 'not_conflict' as const };
      await tx.update(fieldActivities).set({
        conflictStatus: 'resolved',
        resolution: choice,
        resolutionNote: note.trim(),
        resolvedByPersonId: membership.personId,
      }).where(eq(fieldActivities.id, activity.activity.id));
      await appendAudit(tx, {
        organizationId: membership.organizationId,
        actorPersonId: membership.personId,
        action: 'field.conflict_resolved',
        subjectType: 'field_activity',
        subjectId: activity.activity.id,
        details: { choice },
      });
      return { kind: 'resolved' as const };
    });
    if (!outcome.authorized) return res.status(403).json({ error: 'forbidden' });
    if (outcome.value.kind === 'forbidden') return res.status(403).json({ error: 'manager_required' });
    if (outcome.value.kind === 'not_found') return res.status(404).json({ error: 'activity_not_found' });
    if (outcome.value.kind === 'not_conflict') return res.status(409).json({ error: 'activity_not_conflict' });
    return res.json({ data: { resolved: true } });
  });

  router.get('/organizations/:organizationId/field-activities/pending', async (req, res) => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) return res.status(401).json({ error: 'unauthenticated' });
    const outcome = await withOrganizationAuthorization(session.user.id, req.params['organizationId'], 'organization:read', async (tx) => {
      const rows = await tx.select({ activity: fieldActivities, authorName: aptPersons.displayName })
        .from(fieldActivities)
        .innerJoin(undertakings, eq(undertakings.id, fieldActivities.undertakingId))
        .innerJoin(aptPersons, eq(aptPersons.id, fieldActivities.authorPersonId))
        .where(and(eq(undertakings.organizationId, req.params['organizationId']), eq(fieldActivities.conflictStatus, 'conflict')))
        .orderBy(desc(fieldActivities.observedAt)).limit(50);
      return rows;
    });
    if (!outcome.authorized) return res.status(403).json({ error: 'forbidden' });
    return res.json({ data: { conflicts: outcome.value.map((row) => ({
      id: row.activity.id,
      undertakingId: row.activity.undertakingId,
      workPackageTitle: row.activity.workPackageTitle,
      authorName: row.authorName,
      observedAt: row.activity.observedAt,
      deviceId: row.activity.deviceId,
      summary: row.activity.summary,
    })) } });
  });

  return router;
}
