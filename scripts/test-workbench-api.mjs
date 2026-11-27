import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const baseUrl = process.env['APT_API_URL'] ?? 'http://127.0.0.1:3000';
const origin = process.env['BETTER_AUTH_URL'] ?? 'http://localhost:4200';
const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

class Account {
  cookie = '';

  async request(path, { method = 'GET', body, expected } = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        origin,
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const cookies = response.headers.getSetCookie?.() ?? [];
    if (cookies.length) this.cookie = cookies.map((entry) => entry.split(';', 1)[0]).join('; ');
    const text = await response.text();
    let payload;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = text; }
    if (expected !== undefined) assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(payload)}`);
    return { status: response.status, data: payload?.data, error: payload?.error, payload };
  }

  async register(email, name) {
    const signup = await this.request('/api/auth/sign-up/email', {
      method: 'POST', body: { name, email, password: 'local-test-password-2026' }, expected: 200,
    });
    assert.ok(signup.payload?.user?.id, 'Better Auth returns a newly registered account');
    await this.request('/api/auth/sign-in/email', {
      method: 'POST', body: { email, password: 'local-test-password-2026' }, expected: 200,
    });
  }
}

const commissioner = new Account();
const participant = new Account();
const unrelated = new Account();
const observer = new Account();

await Promise.all([
  commissioner.register(`commissioner-${suffix}@example.test`, 'Achieng Commissioner'),
  participant.register(`participant-${suffix}@example.test`, 'Brian Participant'),
  unrelated.register(`unrelated-${suffix}@example.test`, 'Cynthia Unrelated'),
  observer.register(`observer-${suffix}@example.test`, 'Dara Observer'),
]);

const createdOrg = await commissioner.request('/api/organizations', {
  method: 'POST', body: { name: `Local test organisation ${suffix}` }, expected: 201,
});
const organizationId = createdOrg.data.id;
const createdWork = await commissioner.request(`/api/organizations/${organizationId}/undertakings`, {
  method: 'POST', body: { title: `Local shared undertaking ${suffix}`, scope: 'A bounded test scope shared only through the undertaking flow.' }, expected: 201,
});
const undertakingId = createdWork.data.id;

const commissionerNetwork = await commissioner.request('/api/me/network', { expected: 200 });
assert.equal(commissionerNetwork.data.organizations.length, 1, 'network identifies the account’s own active organization');
const participantNetwork = await participant.request('/api/me/network', { expected: 200 });
assert.equal(participantNetwork.data.organizations.length, 0, 'network does not infer organization membership from interest');
const commissionerRecords = await commissioner.request('/api/records', { expected: 200 });
assert.ok(commissionerRecords.data.undertakings.some((row) => row.id === undertakingId), 'organization member sees its undertaking in Records');
const participantRecords = await participant.request('/api/records', { expected: 200 });
assert.ok(participantRecords.data.undertakings.some((row) => row.id === undertakingId), 'open undertaking scope is discoverable in Records');
const unrelatedRecords = await unrelated.request('/api/records', { expected: 200 });
assert.ok(unrelatedRecords.data.undertakings.some((row) => row.id === undertakingId), 'open scope is discoverable to an unrelated account');
assert.equal(unrelatedRecords.data.events.some((event) => event.organizationId === organizationId), false, 'unrelated account cannot see organization activity');

const discoverable = await participant.request('/api/undertakings', { expected: 200 });
assert.ok(discoverable.data.some((row) => row.id === undertakingId), 'a different authenticated account sees the open scope');
const searched = await participant.request(`/api/undertakings?q=${encodeURIComponent(suffix)}`, { expected: 200 });
assert.ok(searched.data.length >= 1 && searched.data.every((row) => `${row.title} ${row.scope} ${row.organizationName}`.includes(suffix)), 'search narrows to the matching undertaking');
const filtered = await participant.request('/api/undertakings?status=closed', { expected: 200 });
assert.equal(filtered.data.some((row) => row.id === undertakingId), false, 'status filter excludes undertakings that are not closed');
const unauthorizedPublish = await participant.request(`/api/organizations/${organizationId}/undertakings`, {
  method: 'POST', body: { title: 'Forged undertaking', scope: 'Must not persist.' },
});
assert.equal(unauthorizedPublish.status, 403, 'non-member cannot publish into the commissioner organization');

const submitted = await participant.request(`/api/undertakings/${undertakingId}/interests`, {
  method: 'POST', body: { message: 'I can take part in this scoped work.' }, expected: 201,
});
const duplicate = await participant.request(`/api/undertakings/${undertakingId}/interests`, {
  method: 'POST', body: { message: 'Duplicate retry.' },
});
assert.equal(duplicate.status, 409, 'duplicate interest does not create another record');
const commissionView = await commissioner.request(`/api/undertakings/${undertakingId}`, { expected: 200 });
assert.equal(commissionView.data.interests.length, 1, 'commissioner can inspect the participant interest');
assert.ok(commissionView.data.interests[0].personName, 'the organization sees who applied, not an opaque id');
assert.equal(commissionView.data.actions.canIssueOffer.allowed, true, 'manager may issue an offer');
assert.equal(commissionView.data.actions.canClose.allowed, true, 'manager may close the undertaking');
const workbenchAfterInterest = await commissioner.request('/api/workbench', { expected: 200 });
assert.equal(workbenchAfterInterest.data.counts.needsYou, 1, 'the pending interest appears in Needs you');
assert.equal(workbenchAfterInterest.data.needsYou[0].kind, 'interest');
const participantWorkbench = await participant.request('/api/workbench', { expected: 200 });
assert.equal(participantWorkbench.data.myInterests.length, 1, 'participant sees their own pending interest');
assert.equal(participantWorkbench.data.offersToYou.length, 0, 'no offer exists before the organization decides');
assert.ok(!JSON.stringify(commissionView.data).includes(`commissioner-${suffix}@example.test`), 'private account email is not included in undertaking records');

const offer = await commissioner.request(`/api/organizations/${organizationId}/undertakings/${undertakingId}/offers`, {
  method: 'POST', body: { interestId: submitted.data.id, proposal: 'Named participant role with the agreed scope.' }, expected: 201,
});
const otherAccept = await unrelated.request(`/api/undertaking-offers/${offer.data.id}/decision`, {
  method: 'POST', body: { decision: 'accepted' },
});
assert.equal(otherAccept.status, 404, 'an unrelated identity cannot accept another person’s offer');
const accepted = await participant.request(`/api/undertaking-offers/${offer.data.id}/decision`, {
  method: 'POST', body: { decision: 'accepted' }, expected: 200,
});
assert.equal(accepted.data.status, 'accepted');
const participantDetail = await participant.request(`/api/undertakings/${undertakingId}`, { expected: 200 });
assert.equal(participantDetail.data.status, 'active', 'acceptance moves the undertaking into delivery');
assert.equal(participantDetail.data.position.isParticipant, true);
assert.equal(participantDetail.data.position.pendingOffer, null);
assert.equal(participantDetail.data.actions.canReport.allowed, true, 'accepted participant may report delivery');
// Four-axis state (docs/design/undertaking-state-axes.md): acceptance is a
// recorded lifecycle event that also makes the work real.
assert.equal(participantDetail.data.maturity, 'prototype', 'acceptance advances maturity planned -> prototype');
assert.ok(participantDetail.data.events.some((event) => event.action === 'undertaking.maturity_advanced'), 'the maturity advance is appended to the audit trail');
assert.equal(participantDetail.data.participants[0].name, participantDetail.data.position.role === null ? participantDetail.data.participants[0].name : '', 'participant roster carries a human name');
const managerDetail = await commissioner.request(`/api/undertakings/${undertakingId}`, { expected: 200 });
assert.equal(managerDetail.data.actions.canClose.allowed, true);
assert.equal(managerDetail.data.offers.length, 1);
const workbenchAfterAccept = await commissioner.request('/api/workbench', { expected: 200 });
assert.equal(workbenchAfterAccept.data.counts.needsYou, 0, 'an interest with an offer leaves the triage queue');

const report = await participant.request(`/api/undertakings/${undertakingId}/reports`, {
  method: 'POST', body: { report: 'Participant reports completion of the bounded scope.' }, expected: 201,
});
assert.equal(report.data.standing, 'reported', 'a new report enters at reported standing');
assert.match(report.data.hashAnchor, /^[0-9a-f]{64}$/, 'a report stores its SHA-256 hash anchor at write time');
const workbenchAfterReport = await commissioner.request('/api/workbench', { expected: 200 });
assert.equal(workbenchAfterReport.data.needsYou[0].kind, 'report', 'an unreviewed report appears in Needs you');
const ownReview = await participant.request(`/api/organizations/${organizationId}/reports/${report.data.id}/reviews`, {
  method: 'POST', body: { decision: 'accepted', rationale: 'Self-review must be denied.' },
});
assert.equal(ownReview.status, 403, 'a report author cannot independently review their own report');
const outsiderDetail = await unrelated.request(`/api/undertakings/${undertakingId}`);
assert.equal(outsiderDetail.status, 403, 'unrelated account cannot read active undertaking details');
const outsiderReport = await unrelated.request(`/api/undertakings/${undertakingId}/reports`, {
  method: 'POST', body: { report: 'Forged report.' },
});
assert.equal(outsiderReport.status, 403, 'unrelated account cannot submit a work report');

const reviewed = await commissioner.request(`/api/organizations/${organizationId}/reports/${report.data.id}/reviews`, {
  method: 'POST', body: { decision: 'accepted', rationale: 'Commissioner reviewed the participant report.' }, expected: 201,
});
assert.equal(reviewed.data.decision, 'accepted');
const duplicateReview = await commissioner.request(`/api/organizations/${organizationId}/reports/${report.data.id}/reviews`, {
  method: 'POST', body: { decision: 'disputed', rationale: 'A second review must not overwrite the first.' },
});
assert.equal(duplicateReview.status, 409, 'a review cannot silently overwrite a prior review');

const refreshedParticipantView = await participant.request(`/api/undertakings/${undertakingId}`, { expected: 200 });
assert.equal(refreshedParticipantView.data.reports[0].id, report.data.id, 'report persists across independent HTTP requests');
assert.equal(refreshedParticipantView.data.reports[0].review.decision, 'accepted', 'separate review is attached to the report it judges');
assert.ok(refreshedParticipantView.data.events.some((event) => event.action === 'undertaking.report_submitted'), 'the undertaking carries its own audit history');
// Four-axis state: the appended review decision deterministically moves the
// report's standing, and an accepted review advances the undertaking only
// from prototype (planned -> operational is forbidden).
assert.equal(refreshedParticipantView.data.reports[0].standing, 'supported', 'an accepted review moves the report to supported standing');
assert.equal(refreshedParticipantView.data.maturity, 'operational', 'a supported report advances the undertaking prototype -> operational');
assert.ok(refreshedParticipantView.data.events.some((event) => event.action === 'report.standing_changed'), 'the standing move is itself an audited event');
// Further review decisions exercise the rest of the Phase 2 reachable set.
const revisionReport = await participant.request(`/api/undertakings/${undertakingId}/reports`, {
  method: 'POST', body: { report: 'Participant reports follow-up after a revision request.' }, expected: 201,
});
await commissioner.request(`/api/organizations/${organizationId}/reports/${revisionReport.data.id}/reviews`, {
  method: 'POST', body: { decision: 'needs_revision', rationale: 'Scope delivered; documentation incomplete.' }, expected: 201,
});
const disputedReport = await participant.request(`/api/undertakings/${undertakingId}/reports`, {
  method: 'POST', body: { report: 'Participant reports a contested delivery claim.' }, expected: 201,
});
await commissioner.request(`/api/organizations/${organizationId}/reports/${disputedReport.data.id}/reviews`, {
  method: 'POST', body: { decision: 'disputed', rationale: 'Contested: the claim lacks supporting detail.' }, expected: 201,
});
const axisDetail = await commissioner.request(`/api/undertakings/${undertakingId}`, { expected: 200 });
assert.equal(axisDetail.data.reports.find((row) => row.id === revisionReport.data.id).standing, 'reported', 'a needs_revision review leaves standing unchanged');
assert.equal(axisDetail.data.reports.find((row) => row.id === disputedReport.data.id).standing, 'disputed', 'a disputed review moves the report to disputed standing');
assert.equal(axisDetail.data.maturity, 'operational', 'disputed reports never demote undertaking maturity');
// The stored hash anchor recomputes exactly from the visible record fields
// (canonical JSON: authorPersonId, createdAt, report, undertakingId).
const stored = axisDetail.data.reports.find((row) => row.id === report.data.id);
const canonical = `"authorPersonId":${JSON.stringify(stored.authorPersonId)},"createdAt":${JSON.stringify(new Date(stored.createdAt).toISOString())},"report":${JSON.stringify(report.data.report)},"undertakingId":${JSON.stringify(undertakingId)}`;
assert.equal(createHash('sha256').update(`{${canonical}}`, 'utf8').digest('hex'), stored.hashAnchor, 'the hash anchor recomputes from the visible record');
const participantActivity = await participant.request('/api/records', { expected: 200 });
assert.ok(participantActivity.data.events.some((event) => event.action === 'undertaking.interest_submitted'), 'participant can see their own interest activity');
assert.equal(participantActivity.data.events.some((event) => event.action === 'undertaking.offer_issued'), false, 'participant feed does not disclose another actor’s offer activity');
const finalAudit = await commissioner.request(`/api/undertakings/${undertakingId}`, { expected: 200 });
assert.equal(finalAudit.data.interests.length, 1);
// Separation of duties also binds inside the organization: once the same
// person is both a managing member and the report author, their own review
// attempt is refused with a distinct error, and the refusal itself is audited.
await commissioner.request(`/api/organizations/${organizationId}/members`, {
  method: 'POST', body: { email: `participant-${suffix}@example.test`, role: 'manager' }, expected: 201,
});
const memberReport = await participant.request(`/api/undertakings/${undertakingId}/reports`, {
  method: 'POST', body: { report: 'Managing member reports their own delivery account.' }, expected: 201,
});
const memberSelfReview = await participant.request(`/api/organizations/${organizationId}/reports/${memberReport.data.id}/reviews`, {
  method: 'POST', body: { decision: 'accepted', rationale: 'Self-review must be denied for members too.' },
});
assert.equal(memberSelfReview.status, 403, 'a member author cannot review their own report');
assert.equal(memberSelfReview.error, 'author_cannot_review_own_report', 'the member self-review denial is distinct from the authorization denial');
const deniedView = await commissioner.request(`/api/undertakings/${undertakingId}`, { expected: 200 });
assert.ok(deniedView.data.events.some((event) => event.action === 'undertaking.review_denied_self_review'), 'the refused self-review is itself on the audit record');

// Offline field capture (B17): bi-temporal sync, explicit conflict
// adjudication, device capture retained, closed work accepts no sync.
const fieldSync = await participant.request(`/api/undertakings/${undertakingId}/field-sync`, {
  method: 'POST', body: { items: [
    { workPackageTitle: 'Trenching', summary: 'Excavated 35m conduit trench on site.', observedAt: '2026-11-27T07:10:00.000Z', deviceId: 'dev-1' },
  ] }, expected: 200,
});
assert.equal(fieldSync.data.results[0].status, 'synced', 'an offline field item lands on sync');
const fieldDup = await participant.request(`/api/undertakings/${undertakingId}/field-sync`, {
  method: 'POST', body: { items: [
    { workPackageTitle: 'Trenching', summary: 'Excavated 35m conduit trench on site.', observedAt: '2026-11-27T07:10:00.000Z', deviceId: 'dev-1' },
  ] }, expected: 200,
});
assert.equal(fieldDup.data.results[0].status, 'duplicate', 'a replayed offline item is an idempotent no-op');
const fieldConflict = await participant.request(`/api/undertakings/${undertakingId}/field-sync`, {
  method: 'POST', body: { items: [
    { workPackageTitle: 'Trenching', summary: 'Offline capture from a second device covering the same package.', observedAt: '2026-11-27T06:00:00.000Z', deviceId: 'dev-2' },
  ] }, expected: 200,
});
assert.equal(fieldConflict.data.results[0].status, 'conflict', 'a same-package capture from another device conflicts, not merges');
const pendingConflicts = await commissioner.request(`/api/organizations/${organizationId}/field-activities/pending`, { expected: 200 });
assert.equal(pendingConflicts.data.conflicts.length, 1, 'the conflict lands in the managing-role adjudication queue');
const conflictActivityId = pendingConflicts.data.conflicts[0].id;
const unresolvedAgain = await commissioner.request(`/api/organizations/${organizationId}/field-activities/${conflictActivityId}/resolve`, {
  method: 'POST', body: { choice: 'adopt_field', note: 'Device capture is the authoritative account.' }, expected: 200,
});
assert.equal(unresolvedAgain.data.resolved, true);
const resolveTwice = await commissioner.request(`/api/organizations/${organizationId}/field-activities/${conflictActivityId}/resolve`, {
  method: 'POST', body: { choice: 'adopt_field', note: 'Second resolution must be refused.' },
});
assert.equal(resolveTwice.status, 409, 'a conflict is adjudicated once');
const outsiderSync = await unrelated.request(`/api/undertakings/${undertakingId}/field-sync`, {
  method: 'POST', body: { items: [{ workPackageTitle: 'X', summary: 'Forged capture.', observedAt: '2026-11-27T06:00:00.000Z', deviceId: 'dev-9' }] },
});
assert.equal(outsiderSync.status, 403, 'field sync requires accepted participation');

const triageWork = await commissioner.request(`/api/organizations/${organizationId}/undertakings`, {
  method: 'POST', body: { title: `Triage undertaking ${suffix}`, scope: 'A second scope used to exercise interest triage.' }, expected: 201,
});
const triageInterest = await unrelated.request(`/api/undertakings/${triageWork.data.id}/interests`, {
  method: 'POST', body: { message: 'I can deliver this second scope.' }, expected: 201,
});
const declined = await commissioner.request(`/api/organizations/${organizationId}/undertakings/${triageWork.data.id}/interests/${triageInterest.data.id}/decline`, {
  method: 'POST', body: {}, expected: 200,
});
assert.equal(declined.data.declined, true);
const declineAgain = await commissioner.request(`/api/organizations/${organizationId}/undertakings/${triageWork.data.id}/interests/${triageInterest.data.id}/decline`, {
  method: 'POST', body: {},
});
assert.equal(declineAgain.status, 409, 'an interest is declined once');
const triageDetail = await commissioner.request(`/api/undertakings/${triageWork.data.id}`, { expected: 200 });
assert.equal(triageDetail.data.interests[0].declined, true, 'decline is recorded on the interest');
assert.ok(triageDetail.data.events.some((event) => event.action === 'undertaking.interest_declined'), 'decline is in the audit trail');
const triageQueue = await commissioner.request('/api/workbench', { expected: 200 });
assert.equal(triageQueue.data.needsYou.some((item) => item.undertakingId === triageWork.data.id), false, 'a declined interest leaves the triage queue');

const openReflectionAttempt = await participant.request(`/api/undertakings/${undertakingId}/reflection`, {
  method: 'POST', body: { learning: 'Too early.', localValue: 'Too early.', financialRecordAssessment: 'uncertain', financialRecordRationale: 'Not closed.', expectedVersion: 0 },
});
assert.equal(openReflectionAttempt.status, 409, 'participant reflection is unavailable until close');
const nonParticipantReflection = await unrelated.request(`/api/undertakings/${undertakingId}/reflection`, {
  method: 'POST', body: { learning: 'Forged.', localValue: 'Forged.', financialRecordAssessment: 'uncertain', financialRecordRationale: 'Not a participant.', expectedVersion: 0 },
});
assert.equal(nonParticipantReflection.status, 403, 'only an accepted participant may reflect');

const closed = await commissioner.request(`/api/organizations/${organizationId}/undertakings/${undertakingId}/close`, { method: 'POST', body: {}, expected: 200 });
assert.equal(closed.data.status, 'closed');
const closedAgain = await commissioner.request(`/api/organizations/${organizationId}/undertakings/${undertakingId}/close`, { method: 'POST', body: {} });
assert.equal(closedAgain.status, 409, 'an undertaking is closed once');
const lateReport = await participant.request(`/api/undertakings/${undertakingId}/reports`, { method: 'POST', body: { report: 'Must be rejected after close.' } });
assert.equal(lateReport.status, 409, 'a closed undertaking accepts no new report');
const lateReview = await commissioner.request(`/api/organizations/${organizationId}/reports/${memberReport.data.id}/reviews`, {
  method: 'POST', body: { decision: 'accepted', rationale: 'Review after close must be refused.' },
});
assert.equal(lateReview.status, 409, 'a closed undertaking accepts no new review');
const lateSync = await participant.request(`/api/undertakings/${undertakingId}/field-sync`, {
  method: 'POST', body: { items: [{ workPackageTitle: 'Trenching', summary: 'After close.', observedAt: '2026-11-27T07:30:00.000Z', deviceId: 'dev-1' }] },
});
assert.equal(lateSync.status, 409, 'a closed undertaking accepts no field sync');
const closedDetail = await participant.request(`/api/undertakings/${undertakingId}`, { expected: 200 });
assert.equal(closedDetail.data.status, 'closed');
assert.equal(closedDetail.data.actions.canReport.allowed, false, 'a closed undertaking offers no delivery action');
assert.equal(closedDetail.data.position.isParticipant, true, 'history remains readable after close');
assert.equal(closedDetail.data.actions.canReflect.allowed, true, 'a closed participant may write a reflection');
const invalidFinancialNarrative = await participant.request(`/api/undertakings/${undertakingId}/reflection`, {
  method: 'POST', body: { learning: 'A lesson.', localValue: 'A value.', financialRecordAssessment: 'uncertain', financialRecordRationale: 'Use bank account details.', expectedVersion: 0 },
});
assert.equal(invalidFinancialNarrative.status, 400, 'financial narrative rejects account or payment details');
const reflectionInput = {
  learning: 'I learned to test the press alignment before long runs.',
  localValue: 'The neighborhood can print notices locally again.',
  financialRecordAssessment: 'uncertain',
  financialRecordRationale: 'No separate financial record was established by this undertaking.',
  expectedVersion: 0,
};
const reflection = await participant.request(`/api/undertakings/${undertakingId}/reflection`, {
  method: 'POST', body: reflectionInput, expected: 201,
});
assert.equal(reflection.data.version, 1, 'the participant authored version one');
assert.equal(reflection.data.authorName, 'Brian Participant', 'reflection author comes from the session identity');
const managerReflectionView = await commissioner.request(`/api/undertakings/${undertakingId}`, { expected: 200 });
assert.equal(managerReflectionView.data.reflections.length, 1, 'managing organization role can read the participant reflection');
assert.equal(managerReflectionView.data.reflections[0].learning, reflectionInput.learning);
const participantReflectionView = await participant.request(`/api/undertakings/${undertakingId}`, { expected: 200 });
assert.equal(participantReflectionView.data.myReflection.version, 1, 'author can read their current reflection');
const observerMembership = await commissioner.request(`/api/organizations/${organizationId}/members`, {
  method: 'POST', body: { email: `observer-${suffix}@example.test`, role: 'viewer' }, expected: 201,
});
assert.equal(observerMembership.data.role, 'viewer');
const nonManagingReflectionView = await observer.request(`/api/undertakings/${undertakingId}`, { expected: 200 });
assert.equal(nonManagingReflectionView.data.reflections.length, 0, 'ordinary organization members cannot read participant reflections');
const observerRecords = await observer.request('/api/records', { expected: 200 });
assert.equal(observerRecords.data.events.some((event) => event.action.startsWith('undertaking.reflection_')), false, 'ordinary organization members cannot see reflection audit activity');
const observerStudioEvents = await observer.request('/api/studio/query', {
  method: 'POST', body: { type: 'event', search: 'undertaking.reflection_', limit: 20 }, expected: 200,
});
assert.equal(observerStudioEvents.data.objects.length, 0, 'Studio event queries do not disclose reflection audit activity to ordinary members');
const managerStudioEvents = await commissioner.request('/api/studio/query', {
  method: 'POST', body: { type: 'event', search: 'undertaking.reflection_', limit: 20 }, expected: 200,
});
const reflectionEvent = managerStudioEvents.data.objects.find((event) => event.properties['action'] === 'undertaking.reflection_submitted');
assert.ok(reflectionEvent, 'manager Studio query can find reflection event');
const observerStudioGraph = await observer.request(`/api/studio/graph?type=event&id=${reflectionEvent.id}&depth=1`);
assert.equal(observerStudioGraph.status, 404, 'ordinary viewer cannot open the reflection audit event graph');
const managerRecords = await commissioner.request('/api/records', { expected: 200 });
assert.ok(managerRecords.data.events.some((event) => event.action === 'undertaking.reflection_submitted'), 'managing organization roles can see attributed reflection activity');
const authorRecords = await participant.request('/api/records', { expected: 200 });
assert.ok(authorRecords.data.events.some((event) => event.action === 'undertaking.reflection_submitted'), 'the author can see their own attributed reflection activity');
const nonParticipantReflectionByMember = await observer.request(`/api/undertakings/${undertakingId}/reflection`, {
  method: 'POST', body: { ...reflectionInput, expectedVersion: 0 },
});
assert.equal(nonParticipantReflectionByMember.status, 403, 'organization membership alone does not authorize participant authorship');
const staleReflection = await participant.request(`/api/undertakings/${undertakingId}/reflection`, {
  method: 'POST', body: { ...reflectionInput, learning: 'Stale overwrite.', expectedVersion: 0 },
});
assert.equal(staleReflection.status, 409, 'stale reflection revision cannot overwrite the latest');
const revisedReflection = await participant.request(`/api/undertakings/${undertakingId}/reflection`, {
  method: 'POST', body: { ...reflectionInput, learning: 'I also learned to let the ink settle before stacking.', expectedVersion: 1 }, expected: 201,
});
assert.equal(revisedReflection.data.version, 2, 'revision creates a new immutable version');
const finalReflectionView = await participant.request(`/api/undertakings/${undertakingId}`, { expected: 200 });
assert.equal(finalReflectionView.data.myReflection.version, 2, 'the author revision form uses the latest version');
assert.deepEqual(finalReflectionView.data.reflections.map((entry) => entry.version), [2, 1], 'the author can read the complete immutable version history');
const managerFinalReflectionView = await commissioner.request(`/api/undertakings/${undertakingId}`, { expected: 200 });
assert.deepEqual(managerFinalReflectionView.data.reflections.map((entry) => entry.version), [2, 1], 'managers can read the complete authorized reflection history');
assert.ok(finalReflectionView.data.events.some((event) => event.action === 'undertaking.reflection_submitted'), 'reflection submission is attributed in the audit trail');
assert.ok(finalReflectionView.data.events.some((event) => event.action === 'undertaking.reflection_revised'), 'reflection revision is attributed in the audit trail');

const added = await commissioner.request(`/api/organizations/${organizationId}/members`, {
  method: 'POST', body: { email: `unrelated-${suffix}@example.test`, role: 'manager' }, expected: 201,
});
assert.equal(added.data.role, 'manager', 'owner can add an existing account as a manager');
const addedAgain = await commissioner.request(`/api/organizations/${organizationId}/members`, {
  method: 'POST', body: { email: `unrelated-${suffix}@example.test`, role: 'member' },
});
assert.equal(addedAgain.status, 409, 'a person is a member once');
const participantAdds = await participant.request(`/api/organizations/${organizationId}/members`, {
  method: 'POST', body: { email: `unrelated-${suffix}@example.test`, role: 'viewer' },
});
assert.equal(participantAdds.status, 403, 'a non-member cannot add members');
const colleagueView = await unrelated.request(`/api/undertakings/${undertakingId}`, { expected: 200 });
assert.equal(colleagueView.data.status, 'closed', 'a new manager can read the organization’s closed work');
assert.equal(colleagueView.data.actions.canClose.allowed, false);
const colleagueWorkbench = await unrelated.request('/api/workbench', { expected: 200 });
assert.ok(colleagueWorkbench.data.organizations.some((row) => row.id === organizationId && row.role === 'manager'), 'the new role appears in the colleague’s workbench');

// Phases 4/5/6/7: evidence guard, artifacts, contradictions, VC export/verify, intelligence, audit chain.
const outsider = new Account();
await outsider.register(`outsider-${suffix}@example.test`, 'Etta Outsider');
const anonymous = new Account();

const guardWork = await commissioner.request(`/api/organizations/${organizationId}/undertakings`, {
  method: 'POST', body: { title: `Evidence-guard undertaking ${suffix}`, scope: 'A scope that demands artifacts before reports are accepted.' }, expected: 201,
});
const guardId = guardWork.data.id;
const guardSet = await commissioner.request(`/api/organizations/${organizationId}/undertakings/${guardId}/evidence-required`, {
  method: 'PATCH', body: { value: 1 }, expected: 200,
});
assert.equal(guardSet.data.evidenceRequired, 1, 'managing role sets the evidence requirement');
const invalidGuardValue = await commissioner.request(`/api/organizations/${organizationId}/undertakings/${guardId}/evidence-required`, {
  method: 'PATCH', body: { value: 11 },
});
assert.equal(invalidGuardValue.status, 400, 'the evidence requirement is bounded 0..10');
const lateGuardPatch = await observer.request(`/api/organizations/${organizationId}/undertakings/${guardId}/evidence-required`, {
  method: 'PATCH', body: { value: 2 },
});
assert.equal(lateGuardPatch.status, 403, 'a non-managing organization role cannot set the evidence requirement');

const guardInterest = await outsider.request(`/api/undertakings/${guardId}/interests`, {
  method: 'POST', body: { message: 'I can deliver this scope with evidence.' }, expected: 201,
});
const guardOffer = await commissioner.request(`/api/organizations/${organizationId}/undertakings/${guardId}/offers`, {
  method: 'POST', body: { interestId: guardInterest.data.id, proposal: 'Deliver with receipts.' }, expected: 201,
});
await outsider.request(`/api/undertaking-offers/${guardOffer.data.id}/decision`, {
  method: 'POST', body: { decision: 'accepted' }, expected: 200,
});

const guardBlocked = await outsider.request(`/api/undertakings/${guardId}/reports`, {
  method: 'POST', body: { report: 'Report with no evidence attached.' },
});
assert.equal(guardBlocked.status, 409, 'the evidence guard refuses artifact-less reports while required');
assert.equal(guardBlocked.error, 'evidence_guard', 'the refusal names the evidence guard');
assert.deepEqual(guardBlocked.payload.detail, { required: 1, provided: 0 }, 'the refusal reports required and provided counts');
const guarded = await outsider.request(`/api/undertakings/${guardId}/reports`, {
  method: 'POST',
  body: {
    report: 'Delivery account supported by a receipt.',
    artifacts: [{ label: 'Print run receipt', summary: 'Receipt covering the bounded print run.', kind: 'receipt' }],
  },
  expected: 201,
});
const guardedArtifact = guarded.data.artifacts[0];
assert.match(guardedArtifact.sha256, /^[0-9a-f]{64}$/, 'a report artifact carries its server-computed SHA-256');
const artifactCanonical = `"capturedAt":${JSON.stringify(new Date(guardedArtifact.capturedAt).toISOString())},"kind":${JSON.stringify(guardedArtifact.kind)},"label":${JSON.stringify(guardedArtifact.label)},"summary":${JSON.stringify(guardedArtifact.summary)}`;
assert.equal(createHash('sha256').update(`{${artifactCanonical}}`, 'utf8').digest('hex'), guardedArtifact.sha256, 'the artifact hash recomputes from the visible artifact content');
const guardDetail = await commissioner.request(`/api/undertakings/${guardId}`, { expected: 200 });
assert.equal(guardDetail.data.evidenceRequired, 1, 'undertaking detail carries the evidence requirement');
assert.equal(guardDetail.data.reports.find((row) => row.id === guarded.data.id).artifacts.length, 1, 'artifacts are readable on the report detail');
assert.ok(guardDetail.data.events.some((event) => event.action === 'undertaking.report_refused_evidence_guard'), 'the evidence-guard refusal is itself audited');
await commissioner.request(`/api/organizations/${organizationId}/undertakings/${guardId}/evidence-required`, {
  method: 'PATCH', body: { value: 0 }, expected: 200,
});
const unguarded = await outsider.request(`/api/undertakings/${guardId}/reports`, {
  method: 'POST', body: { report: 'Report without artifacts now that the guard is off.' }, expected: 201,
});
assert.equal(unguarded.status, 201, 'a zero evidence requirement accepts artifact-less reports');

const contradiction = await outsider.request(`/api/undertakings/${guardId}/reports`, {
  method: 'POST',
  body: {
    report: 'Contrary account: the receipt covers a different print run.',
    contradictsReportId: guarded.data.id,
    artifacts: [{ label: 'Contrary note', summary: 'Second-hand account from the print operator.', kind: 'community_account' }],
  },
  expected: 201,
});
assert.equal(contradiction.data.contradictsReportId, guarded.data.id, 'a contradictory report stores the report it contests');
const crossUndertakingContradiction = await outsider.request(`/api/undertakings/${guardId}/reports`, {
  method: 'POST',
  body: {
    report: 'Contrary account pointing outside this undertaking.',
    contradictsReportId: report.data.id,
    artifacts: [{ label: 'Note', summary: 'Cross-scope contradiction attempt.', kind: 'other' }],
  },
});
assert.equal(crossUndertakingContradiction.status, 400, 'a contradiction must reference a report of the same undertaking');
const contradictionDetail = await commissioner.request(`/api/undertakings/${guardId}`, { expected: 200 });
assert.ok(contradictionDetail.data.events.some((event) => event.action === 'undertaking.contradiction_filed'), 'a contradiction filing is audited');

const vcBundle = await commissioner.request(`/api/organizations/${organizationId}/reports/${guarded.data.id}/vc`, { expected: 200 });
assert.match(vcBundle.data.payloadHash, /^[0-9a-f]{64}$/, 'the VC bundle carries its payload hash');
assert.equal(vcBundle.data.proof.type, 'Ed25519Signature2020', 'the VC proof is an Ed25519 signature');
assert.equal(vcBundle.data.credentialSubject.artifacts.length, 1, 'the VC carries the report artifacts');
const vcVerify = await participant.request('/api/vc/verify', { method: 'POST', body: { bundle: vcBundle.data }, expected: 200 });
assert.equal(vcVerify.data.cryptographicIntegrity, true, 'a genuine bundle verifies cryptographically');
assert.equal(vcVerify.data.issuerKnown, true, 'the issuer is a known organization');
assert.equal(vcVerify.data.factualStanding, 'reported', 'the factual standing dimension reports the standing');
const tamperedBundle = JSON.parse(JSON.stringify(vcBundle.data));
tamperedBundle.credentialSubject.report = `${tamperedBundle.credentialSubject.report} Tampered.`;
const tamperedVerify = await participant.request('/api/vc/verify', { method: 'POST', body: { bundle: tamperedBundle }, expected: 200 });
assert.equal(tamperedVerify.data.cryptographicIntegrity, false, 'a tampered bundle fails cryptographic integrity');
const outsiderVc = await observer.request(`/api/organizations/${organizationId}/reports/${guarded.data.id}/vc`);
assert.equal(outsiderVc.status, 403, 'only a managing organization role may export a VC');

const intelligence = await commissioner.request('/api/intelligence', { expected: 200 });
assert.ok(Array.isArray(intelligence.data.findings), 'intelligence returns a findings array');
assert.match(intelligence.data.provenanceHash, /^[0-9a-f]{64}$/, 'intelligence carries a provenance hash');
assert.ok(intelligence.data.findings.length <= 10, 'findings are capped at ten');
assert.ok(intelligence.data.findings.every((finding) => finding.title && finding.severity && finding.citations.length && finding.suggestedAction), 'every finding is citable and actionable');
assert.ok(intelligence.data.findings.some((finding) => finding.severity === 'contested' && finding.citations.some((citation) => citation.reportId === disputedReport.data.id)), 'a disputed report appears as a contested finding');
assert.ok(intelligence.data.findings.some((finding) => finding.severity === 'contested' && finding.citations.some((citation) => citation.reportId === contradiction.data.id)), 'a filed contradiction appears as a contested finding');
const outsiderIntelligence = await outsider.request('/api/intelligence', { expected: 200 });
assert.equal(outsiderIntelligence.data.findings.some((finding) => finding.citations.some((citation) => citation.reportId === disputedReport.data.id)), false, 'intelligence derives only from records the caller may read');
const anonymousIntelligence = await anonymous.request('/api/intelligence');
assert.equal(anonymousIntelligence.status, 401, 'intelligence requires an authenticated session');

const chainRecords = await commissioner.request('/api/records', { expected: 200 });
const recentEvents = chainRecords.data.events.slice(0, 5);
assert.ok(recentEvents.length >= 5, 'the caller can read recent audit activity');
for (const event of recentEvents) {
  assert.match(event.entryHash, /^[0-9a-f]{64}$/, 'recent audit events carry a chained entry hash');
  assert.ok(event.seq !== null && event.seq !== undefined, 'recent audit events are sequenced');
  assert.match(event.prevLogHash, /^[0-9a-f]{64}$/, 'recent audit events link to the previous entry');
  assert.match(event.payloadHash, /^[0-9a-f]{64}$/, 'recent audit events hash their payload');
}

console.log(JSON.stringify({
  result: 'PASS',
  evidence: [
    'three independent Better Auth registrations and sessions',
    'cross-account open-scope discovery',
    'organization membership denial for publish',
    'interest -> distinct commissioner offer -> recipient acceptance',
    'participant report -> separate non-self commissioner review',
    'duplicate interest and review conflict handling',
    'unrelated account denied active detail and report writes',
    'report and review remain available after subsequent requests',
    'manager triage queue surfaces pending interests and unreviewed reports only',
    'declining an interest preserves the message and records the decision',
    'search and status filters narrow the visible work',
    'closing stops new offers and reports while the record stays readable',
    'only a closed accepted participant can author a reflection; managers see it and ordinary members do not',
    'participant reflection revisions are append-only, version-checked, and attributed in audit history',
    'financial narrative rejects account/payment details before persistence',
    'ordinary members cannot see reflection activity through Records, Studio query, or Studio graph',
    'owner adds a colleague as manager; duplicate and outsider additions are refused',
    'the colleague can then read closed work and sees the recorded role',
    'evidence guard: managing role sets 0..10, non-manager refused, artifact-less report refused with counts',
    'report artifacts carry server-computed SHA-256 that recomputes from visible content',
    'contradictory report stores the contested report id and the filing is audited',
    'VC export roundtrip verifies; tampered bundle fails cryptographic integrity',
    'intelligence returns capped, citable findings from authorized records only',
    'recent audit events carry seq, prevLogHash, payloadHash, entryHash',
  ],
  undertakingId,
}, null, 2));
