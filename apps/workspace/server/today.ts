import type { KernelStore } from './db/kernel/store.js';
import { getBootstrap } from './engine.js';
import type { TodayItem, TodayPayload, TodaySeverity } from '../shared/types.js';

const DAY_MS = 86_400_000;

const KES = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 0 });

function formatKes(amount: number): string {
  return `KES ${KES.format(Math.abs(amount))}`;
}

function rank(severity: TodaySeverity): number {
  if (severity === 'critical') return 0;
  if (severity === 'attention') return 1;
  return 2;
}

function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / DAY_MS);
}

/**
 * Today is the only surface that decides what needs a person next. It is
 * computed here rather than in the browser for one reason: the attention set
 * must be derived at the session actor's visibility scope, with the same
 * redaction rules the rest of the kernel applies. Anything the actor cannot
 * read must never appear in their queue, not even as a count of one.
 */
export async function getToday(
  db: KernelStore,
  actorId: string,
  now: Date = new Date()
): Promise<TodayPayload> {
  const boot = await getBootstrap(db, actorId);
  const actor = await boot.currentActor;
  const institution = await boot.currentInstitution;
  const institutions = new Map(await boot.institutions.map((i) => [i.id, i]));
  const undertakings = new Map(await boot.undertakings.map((u) => [u.id, u]));
  const actors = new Map(await boot.actors.map((a) => [a.id, a]));
  const items: TodayItem[] = [];

  // The queue names the action the reader could take, not the one the system
  // would like taken: an adjudicator sees "Adjudicate account", everyone else
  // sees the dossier, where the gate explains the mandate they are missing.
  const canAdjudicate = actor.permissions.includes('adjudicate_dispute');
  const canVerify = actor.permissions.includes('verify_claim');

  // ---- Assurance: contested accounts first, then work waiting on a reviewer.
  for (const claim of await boot.claims) {
    const undertaking = undertakings.get(claim.undertakingId);
    const mine = claim.submittedBy === actor.id;
    const submitter = actors.get(claim.submittedBy)?.name ?? claim.submittedBy;
    const contested =
      claim.assuranceState === 'contested' ||
      claim.assuranceState === 'rejected' ||
      claim.assuranceState === 'revoked' ||
      claim.reviewDisposition === 'challenged';

    if (contested) {
      items.push({
        id: `claim-contested:${claim.id}`,
        kind: 'claim_contested',
        severity: 'critical',
        title: claim.title,
        detail:
          claim.reviewNotes ??
          claim.assertionText,
        // The row appends the undertaking code; repeating it here read as a
        // duplicate. Who filed the account is the fact that distinguishes two
        // claims that share a title.
        meta: `${claim.code} · filed by ${submitter}`,
        undertakingId: claim.undertakingId,
        undertakingCode: undertaking?.code ?? null,
        entityId: claim.id,
        actionLabel: mine
          ? 'Open your evidence'
          : canAdjudicate
            ? 'Adjudicate account'
            : 'Open the account',
        target: { surface: 'work', undertakingId: claim.undertakingId, stratum: 'claims' },
      });
      continue;
    }

    if (claim.reviewDisposition === 'pending' && !mine) {
      items.push({
        id: `claim-review:${claim.id}`,
        kind: 'claim_pending_review',
        severity: 'attention',
        title: claim.title,
        detail: claim.assertionText,
        meta: `${claim.code} · filed by ${submitter} · awaiting verification`,
        undertakingId: claim.undertakingId,
        undertakingCode: undertaking?.code ?? null,
        entityId: claim.id,
        actionLabel: canVerify ? 'Review evidence' : 'Open the account',
        target: { surface: 'work', undertakingId: claim.undertakingId, stratum: 'claims' },
      });
    }
  }

  // ---- Commitments: an obligation that has slipped is the most expensive kind
  // of silence in this system, so it outranks ordinary queued work.
  for (const commitment of await boot.commitments) {
    if (commitment.obligationState === 'fulfilled' || commitment.obligationState === 'breached') {
      continue;
    }
    const undertaking = undertakings.get(commitment.undertakingId);
    const due = new Date(commitment.dueDate);
    if (Number.isNaN(due.getTime())) continue;
    const days = daysBetween(now, due);
    const promisor = institutions.get(commitment.promisorInstitutionId)?.code ?? commitment.promisorInstitutionId;
    const promisee = institutions.get(commitment.promiseeInstitutionId)?.code ?? commitment.promiseeInstitutionId;

    if (days < 0) {
      items.push({
        id: `commitment-overdue:${commitment.id}`,
        kind: 'commitment_overdue',
        severity: 'critical',
        title: commitment.title,
        detail: `Due ${commitment.dueDate}, ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ago and still bound. ${commitment.deliverableSummary}`,
        meta: `${commitment.code} · ${promisor} → ${promisee}`,
        undertakingId: commitment.undertakingId,
        undertakingCode: undertaking?.code ?? null,
        entityId: commitment.id,
        actionLabel: canVerify ? 'Resolve obligation' : 'Open the obligation',
        target: { surface: 'work', undertakingId: commitment.undertakingId, stratum: 'commitments' },
      });
    } else if (days <= 14) {
      items.push({
        id: `commitment-due:${commitment.id}`,
        kind: 'commitment_due',
        severity: 'attention',
        title: commitment.title,
        detail: `Due ${commitment.dueDate} — ${days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`}. ${commitment.deliverableSummary}`,
        meta: `${commitment.code} · ${promisor} → ${promisee}`,
        undertakingId: commitment.undertakingId,
        undertakingCode: undertaking?.code ?? null,
        entityId: commitment.id,
        actionLabel: canVerify || actor.permissions.includes('log_field_activity')
          ? 'Confirm progress'
          : 'Open the commitment',
        target: { surface: 'work', undertakingId: commitment.undertakingId, stratum: 'commitments' },
      });
    }
  }

  // ---- Resource collisions: the same capacity promised twice.
  for (const encumbrance of await boot.encumbrances) {
    if (encumbrance.status !== 'conflict') continue;
    const undertaking = undertakings.get(encumbrance.undertakingId);
    const resource = await boot.resources.find((r) => r.id === encumbrance.resourceId);
    items.push({
      id: `encumbrance:${encumbrance.id}`,
      kind: 'encumbrance_conflict',
      severity: 'attention',
      title: resource ? `${resource.name} is committed twice` : 'Resource committed twice',
      detail:
        encumbrance.notes ??
        `Reserved ${encumbrance.qty} units from ${encumbrance.startDate} to ${encumbrance.endDate}.`,
      meta: `${encumbrance.id} · ${undertaking?.code ?? encumbrance.undertakingId} · ${encumbrance.reservedBy}`,
      undertakingId: encumbrance.undertakingId,
      undertakingCode: undertaking?.code ?? null,
      entityId: encumbrance.id,
      actionLabel: actor.permissions.includes('resolve_encumbrance')
        ? 'Resolve collision'
        : 'Open the collision',
      target: { surface: 'work', undertakingId: encumbrance.undertakingId, stratum: 'commitments' },
    });
  }

  // ---- Field sync conflicts still open.
  for (const activity of await boot.activities) {
    if (!activity.syncConflict || activity.syncConflict.resolved) continue;
    const undertaking = undertakings.get(activity.undertakingId);
    items.push({
      id: `sync:${activity.syncConflict.conflictId}`,
      kind: 'sync_conflict',
      severity: 'critical',
      title: activity.syncConflict.field,
      detail: `Field device reported “${activity.syncConflict.fieldValue}”; server holds “${activity.syncConflict.serverValue}”.`,
      meta: `${activity.code} · ${undertaking?.code ?? activity.undertakingId} · ${activity.syncConflict.deviceId}`,
      undertakingId: activity.undertakingId,
      undertakingCode: undertaking?.code ?? null,
      entityId: activity.id,
      actionLabel: actor.permissions.includes('resolve_sync_conflict')
        ? 'Reconcile record'
        : 'Open the conflict',
      target: { surface: 'work', undertakingId: activity.undertakingId, stratum: 'claims' },
    });
  }

  // ---- Outbound events that never left the building.
  const undelivered = await boot.outbox.filter((o) => o.deliveryStatus !== 'delivered');
  if (undelivered.length > 0) {
    items.push({
      id: 'outbox:undelivered',
      kind: 'outbox_pending',
      severity: 'attention',
      title: `${undelivered.length} outbound event${undelivered.length === 1 ? '' : 's'} not yet delivered`,
      detail: undelivered
        .slice(0, 3)
        .map((o) => `${o.eventType} → ${o.targetSystem}`)
        .join('; '),
      meta: 'Connect · dispatch outbox',
      undertakingId: null,
      undertakingCode: null,
      entityId: null,
      actionLabel: actor.permissions.includes('connect_dispatch') ? 'Open outbox' : 'Open records',
      target: { surface: 'records', lens: 'outbox' },
    });
  }

  // ---- Money that has been sent but not confirmed. A pending top-up is the
  // reader's own money in limbo; it outranks ordinary context because silence
  // here reads as a lost payment.
  for (const movement of await boot.human.movements) {
    if (movement.status !== 'pending') continue;
    items.push({
      id: `payment:${movement.id}`,
      kind: 'payment_pending',
      severity: 'attention',
      title: `Top-up of ${formatKes(movement.amountKes)} awaiting confirmation`,
      detail: `${movement.note}. It is held in pending until the ${movement.rail} rail confirms, then it becomes spendable.`,
      meta: `${movement.id} · ${movement.rail}`,
      undertakingId: null,
      undertakingCode: null,
      entityId: movement.id,
      actionLabel: 'Open the money ledger',
      target: { surface: 'records', lens: 'money' },
    });
  }

  // ---- Team decisions the reader owes, and their own requests still await open.
  for (const request of await boot.human.teamRequests) {
    if (request.status !== 'pending') continue;
    const asset = await boot.human.assets.find((a) => a.id === request.assetId);
    items.push({
      id: `team:${request.id}`,
      kind: 'team_request',
      severity: 'attention',
      title: `${request.actorName} asked to join ${asset?.name ?? request.assetId}`,
      detail: request.note || `Requested role: ${request.role}.`,
      meta: `${request.id} · ${request.role}`,
      undertakingId: null,
      undertakingCode: null,
      entityId: request.id,
      actionLabel: 'Open Community',
      target: { surface: 'community' },
    });
  }

  // ---- Agent work that needs a human decision before anything is written.
  for (const proposal of await boot.human.proposals) {
    if (proposal.status !== 'awaiting_approval') continue;
    items.push({
      id: `proposal:${proposal.id}`,
      kind: 'proposal',
      severity: 'attention',
      title: proposal.title,
      detail: `${proposal.agentName} drafted this for ${proposal.target}. Nothing is written until you approve it.`,
      meta: `${proposal.id} · ${proposal.agentKind}`,
      undertakingId: null,
      undertakingCode: null,
      entityId: proposal.id,
      actionLabel: 'Review the draft',
      target: { surface: 'community' },
    });
  }

  // ---- Honest scope note: withheld is stated, never hidden.
  if (await boot.sovereigntyStats.redactedPrivateCount > 0) {
    items.push({
      id: 'scope:redacted',
      kind: 'scope_notice',
      severity: 'info',
      title: `${await boot.sovereigntyStats.redactedPrivateCount} private record${await boot.sovereigntyStats.redactedPrivateCount === 1 ? '' : 's'} withheld`,
      detail:
        'Institutional-private and bilateral material stays outside your scope. The count is disclosed so the absence of a record is never mistaken for its absence in reality.',
      meta: await boot.sovereigntyStats.activeScopeLabel,
      undertakingId: null,
      undertakingCode: null,
      entityId: null,
      actionLabel: 'Understand scope',
      target: { surface: 'records', lens: null },
    });
  }

  items.sort((a, b) => rank(a.severity) - rank(b.severity) || a.title.localeCompare(b.title));

  const counts = {
    critical: items.filter((i) => i.severity === 'critical').length,
    attention: items.filter((i) => i.severity === 'attention').length,
    info: items.filter((i) => i.severity === 'info').length,
  };

  return {
    generatedAt: now.toISOString(),
    actorId: actor.id,
    actorName: actor.name,
    institutionName: institution.name,
    counts,
    items,
    scope: {
      visibleUndertakings: await boot.undertakings.length,
      totalUndertakings: await boot.sovereigntyStats.totalNetworkUndertakings,
      redactedPrivate: await boot.sovereigntyStats.redactedPrivateCount,
    },
  };
}
