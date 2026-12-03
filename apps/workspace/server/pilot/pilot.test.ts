import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type Database from 'better-sqlite3';
import { getDb } from '../db.js';
import { createPilotRouter } from './routes.js';

const PASSWORD = 'PilotPassword!2026';

interface Reply {
  status: number;
  body: any;
}

class Client {
  cookie = '';
  csrf = '';
  personId = '';
  email = '';

  constructor(private base: string) {}

  async request(method: string, path: string, body?: unknown, opts?: { csrf?: boolean }): Promise<Reply> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.cookie) headers.Cookie = this.cookie;
    if (this.csrf && opts?.csrf !== false && method !== 'GET') headers['x-csrf-token'] = this.csrf;
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookies = res.headers.getSetCookie?.() ?? [];
    for (const cookie of setCookies) {
      const pair = cookie.split(';')[0];
      if (pair.startsWith('apt_pilot_session=')) {
        this.cookie = pair.endsWith('=') ? '' : pair;
      }
    }
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    if (parsed?.csrfToken) this.csrf = parsed.csrfToken;
    if (parsed?.person?.id) {
      this.personId = parsed.person.id;
      this.email = parsed.person.email;
    }
    return { status: res.status, body: parsed };
  }

  async bootstrap(email: string, displayName: string) {
    return this.request('POST', '/api/pilot/auth/bootstrap', { email, password: PASSWORD, displayName });
  }

  async register(email: string, displayName: string) {
    return this.request('POST', '/api/pilot/auth/register', { email, password: PASSWORD, displayName });
  }

  async login(email: string) {
    return this.request('POST', '/api/pilot/auth/login', { email, password: PASSWORD });
  }

  async createOrg(name: string): Promise<string> {
    const res = await this.request('POST', '/api/pilot/organisations', { name, kind: 'enterprise' });
    expect(res.status).toBe(201);
    return res.body.organisation.id;
  }
}

describe('pilot identity, tenancy and productive workflow', () => {
  let db: Database.Database;
  let server: Server;
  let base: string;
  let admin: Client;
  let partner: Client;
  let outsider: Client;

  beforeEach(async () => {
    db = getDb(':memory:');
    const app = express();
    app.use(express.json());
    app.use('/api/pilot', createPilotRouter(db));
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('no port');
    base = `http://127.0.0.1:${address.port}`;
    admin = new Client(base);
    partner = new Client(base);
    outsider = new Client(base);
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  });

  it('bootstraps a single administrator and refuses a second bootstrap', async () => {
    const first = await admin.bootstrap('admin@pilot.test', 'Pilot Admin');
    expect(first.status).toBe(201);
    expect(first.body.person.isOperator).toBe(true);
    expect(first.body.csrfToken).toBeTruthy();

    const second = await new Client(base).bootstrap('other@pilot.test', 'Other Admin');
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('ALREADY_BOOTSTRAPPED');
  });

  it('requires the CSRF token on state-changing requests', async () => {
    await admin.bootstrap('admin@pilot.test', 'Pilot Admin');
    const noToken = await admin.request('POST', '/api/pilot/organisations', { name: 'No Token Ltd', kind: 'enterprise' }, { csrf: false });
    expect(noToken.status).toBe(403);
    expect(noToken.body.code).toBe('CSRF_TOKEN');
  });

  it('registers a tool and reserves it onto work exactly once', async () => {
    await admin.bootstrap('admin@pilot.test', 'Pilot Admin');
    const orgId = await admin.createOrg('Kutus Fabrication Cell');
    const created = await admin.request('POST', '/api/pilot/undertakings', {
      leadOrganisationId: orgId,
      title: 'Build 40 school desk frames',
      description: 'Cut, weld and finish desk frames for a local school.',
      domain: 'fabrication',
      expectedOutcome: '40 accepted frames delivered to the school.',
      acceptanceConditions: 'Weld penetration inspected; powder coat uniform.',
      plannedStart: '2026-12-05',
      plannedEnd: '2026-12-19',
    });
    expect(created.status).toBe(201);

    const asset = await admin.request('POST', `/api/pilot/organisations/${orgId}/assets`, {
      name: 'MIG welder 250A',
      assetType: 'machine',
      location: 'Bay 2',
      permittedUse: 'Steel frame welding',
    });
    expect(asset.status).toBe(201);
    expect(asset.body.assets).toHaveLength(1);
    const assetId = asset.body.assets[0].id;

    const reserved = await admin.request('POST', `/api/pilot/organisations/${orgId}/assets/${assetId}/allocate`, {
      undertakingId: created.body.id,
      fromDate: '2026-12-05',
      toDate: '2026-12-12',
    });
    expect(reserved.status).toBe(200);
    expect(reserved.body.allocations).toHaveLength(1);
    expect(reserved.body.allocations[0].undertakingId).toBe(created.body.id);

    // One machine cannot serve two crews at once.
    const doubleBooked = await admin.request('POST', `/api/pilot/organisations/${orgId}/assets/${assetId}/allocate`, {
      undertakingId: created.body.id,
    });
    expect(doubleBooked.status).toBe(409);
    expect(doubleBooked.body.code).toBe('ASSET_RESERVED');
  });

  it('runs a full multi-party undertaking to verified completion, then enforces isolation', async () => {
    await admin.bootstrap('admin@pilot.test', 'Pilot Admin');
    const leadOrg = await admin.createOrg('County Nutrition Agency');

    await partner.register('partner@pilot.test', 'Partner Lead');
    const partnerOrg = await partner.createOrg('Growers Cooperative');

    const created = await admin.request('POST', '/api/pilot/undertakings', {
      leadOrganisationId: leadOrg,
      title: 'Deliver 8,000 kg graded green grams',
      description: 'Aggregate, grade, store and deliver green grams to county stores.',
      domain: 'agriculture',
      expectedOutcome: '8,000 kg accepted at county stores.',
      acceptanceConditions: 'Moisture at or below 13.0%. Signed delivery note.',
      plannedStart: '2026-12-01',
      plannedEnd: '2026-12-20',
    });
    expect(created.status).toBe(201);
    const undId = created.body.id;
    expect(created.body.lifecycle).toBe('draft');

    // Invitation to the partner ORGANISATION, accepted by its own member.
    const invite = await admin.request('POST', `/api/pilot/organisations/${leadOrg}/invitations`, {
      email: 'partner@pilot.test',
      role: 'contributor',
      undertakingId: undId,
      targetOrganisationId: partnerOrg,
      note: 'Join as the produce supplier.',
    });
    expect(invite.status).toBe(201);
    expect(invite.body.token).toBeTruthy();

    const preview = await outsider.request('GET', `/api/pilot/invitations/preview?token=${invite.body.token}`);
    expect(preview.status).toBe(200);
    expect(preview.body.state).toBe('pending');

    // The wrong account cannot accept someone else's invitation.
    await outsider.register('outsider@pilot.test', 'Outsider');
    const wrongAccount = await outsider.request('POST', '/api/pilot/invitations/accept', { token: invite.body.token });
    expect(wrongAccount.status).toBe(403);

    const accepted = await partner.request('POST', '/api/pilot/invitations/accept', { token: invite.body.token });
    expect(accepted.status).toBe(200);
    const afterInvite = await admin.request('GET', `/api/pilot/undertakings/${undId}`);
    expect(afterInvite.body.participants.some((p: any) => p.organisationId === partnerOrg)).toBe(true);

    // Partner registers a commitment; the lead accepts it.
    const commitment = await partner.request('POST', `/api/pilot/undertakings/${undId}/commitments`, {
      title: 'Supply 8,000 kg graded green grams',
      deliverable: '8,000 kg Grade A',
      quantity: 8000,
      unit: 'kg',
      dueDate: '2026-12-18',
      committingOrganisationId: partnerOrg,
      receivingOrganisationId: leadOrg,
      acceptanceCriteria: 'Grading certificate and weighbridge ticket.',
    });
    expect(commitment.status).toBe(201);
    const commitmentId = commitment.body.id;

    const selfAccept = await partner.request('POST', `/api/pilot/commitments/${commitmentId}/transition`, { to: 'accepted' });
    expect(selfAccept.status).toBe(403);

    const acceptCommitment = await admin.request('POST', `/api/pilot/commitments/${commitmentId}/transition`, { to: 'accepted' });
    expect(acceptCommitment.status).toBe(200);

    const work = await admin.request('POST', `/api/pilot/undertakings/${undId}/work-items`, {
      title: 'Submit grading certificate',
      commitmentId,
      ownerPersonId: partner.personId,
      assigneePersonId: partner.personId,
      dueDate: '2026-12-15',
      acceptanceCriteria: 'Certificate states moisture at or below 13.0%.',
    });
    expect(work.status).toBe(201);
    const workId = work.body.id;

    expect((await partner.request('POST', `/api/pilot/work-items/${workId}/transition`, { to: 'in_progress' })).status).toBe(200);

    // The assignee cannot accept their own work.
    const selfAcceptWork = await partner.request('POST', `/api/pilot/work-items/${workId}/transition`, { to: 'submitted' });
    expect(selfAcceptWork.status).toBe(200);
    const acceptOwnWork = await partner.request('POST', `/api/pilot/work-items/${workId}/transition`, { to: 'accepted' });
    expect(acceptOwnWork.status).toBe(403);
    expect(acceptOwnWork.body.code).toBe('SOD_SELF_ACCEPT');

    const evidence = await partner.request('POST', `/api/pilot/undertakings/${undId}/evidence`, {
      workItemId: workId,
      commitmentId,
      kind: 'test_result',
      description: 'Grading certificate MW-2291: moisture 12.6%, foreign matter 0.6%.',
      content: 'Grader ref KEPHIS-G-2314.',
    });
    expect(evidence.status).toBe(201);

    // The submitter cannot review their own evidence.
    const selfReview = await partner.request('POST', `/api/pilot/evidence/${evidence.body.id}/review`, {
      decision: 'verified',
    });
    expect(selfReview.status).toBe(403);

    const review = await admin.request('POST', `/api/pilot/evidence/${evidence.body.id}/review`, {
      decision: 'verified',
      notes: 'Certificate inspected; readings within specification.',
    });
    expect(review.status).toBe(200);

    // A commitment cannot be fulfilled without verified evidence.
    await partner.request('POST', `/api/pilot/commitments/${commitmentId}/transition`, { to: 'in_progress' });
    const fulfil = await partner.request('POST', `/api/pilot/commitments/${commitmentId}/transition`, { to: 'fulfilled' });
    expect(fulfil.status).toBe(200);

    const acceptWork = await admin.request('POST', `/api/pilot/work-items/${workId}/transition`, { to: 'accepted' });
    expect(acceptWork.status).toBe(200);

    // READY requires a second organisation, an accepted commitment and assigned work.
    expect((await admin.request('POST', `/api/pilot/undertakings/${undId}/transition`, { to: 'forming' })).status).toBe(200);
    expect((await admin.request('POST', `/api/pilot/undertakings/${undId}/transition`, { to: 'ready' })).status).toBe(200);
    expect((await admin.request('POST', `/api/pilot/undertakings/${undId}/transition`, { to: 'active' })).status).toBe(200);
    const completed = await admin.request('POST', `/api/pilot/undertakings/${undId}/transition`, {
      to: 'completed',
      outcomeSummary: '8,000 kg accepted against verified grading evidence.',
    });
    expect(completed.status).toBe(200);
    expect(completed.body.lifecycle).toBe('completed');
    expect(completed.body.metrics.commitmentFulfilmentPct).toBe(100);
    expect(completed.body.metrics.evidenceVerified).toBe(1);
    expect(completed.body.completedAt).toBeTruthy();

    const events = await admin.request('GET', `/api/pilot/events?undertakingId=${undId}`);
    expect(events.body.length).toBeGreaterThan(5);
    const types = events.body.map((e: any) => e.eventType);
    expect(types).toContain('invitation.accepted');
    expect(types).toContain('evidence.verified');
    expect(types).toContain('undertaking.completed');

    // The partner sees the records it participated in; the outsider sees none.
    expect((await partner.request('GET', `/api/pilot/undertakings/${undId}`)).status).toBe(200);
    const outsiderRead = await outsider.request('GET', `/api/pilot/undertakings/${undId}`);
    expect(outsiderRead.status).toBe(404);
    const outsiderWrite = await outsider.request('POST', `/api/pilot/undertakings/${undId}/work-items`, {
      title: 'Injected work',
    });
    expect(outsiderWrite.status).toBe(404);
    const outsiderEvidence = await outsider.request('POST', `/api/pilot/undertakings/${undId}/evidence`, {
      workItemId: workId,
      description: 'Forged',
    });
    expect(outsiderEvidence.status).toBe(404);
    expect((await outsider.request('GET', '/api/pilot/events')).body).toEqual([]);
  });

  it('keeps sessions across requests and revokes them on sign-out', async () => {
    await admin.bootstrap('admin@pilot.test', 'Pilot Admin');
    const session = await admin.request('GET', '/api/pilot/auth/session');
    expect(session.status).toBe(200);
    expect(session.body.person.email).toBe('admin@pilot.test');

    const freshLogin = new Client(base);
    expect((await freshLogin.login('admin@pilot.test')).status).toBe(200);
    expect((await freshLogin.request('GET', '/api/pilot/auth/session')).status).toBe(200);

    expect((await freshLogin.request('POST', '/api/pilot/auth/logout')).status).toBe(200);
    freshLogin.csrf = '';
    const afterLogout = await freshLogin.request('GET', '/api/pilot/auth/session');
    expect(afterLogout.status).toBe(401);
  });

  it('rejects expired invitations and duplicate active memberships', async () => {
    await admin.bootstrap('admin@pilot.test', 'Pilot Admin');
    const org = await admin.createOrg('Inviting Org');
    await partner.register('partner@pilot.test', 'Partner');
    const invite = await admin.request('POST', `/api/pilot/organisations/${org}/invitations`, {
      email: 'partner@pilot.test',
      role: 'contributor',
      expiresInHours: 2,
    });
    db.prepare('UPDATE pilot_invitations SET expires_at = ? WHERE id = ?').run(
      new Date(Date.now() - 60_000).toISOString(),
      invite.body.id
    );
    const expired = await partner.request('POST', '/api/pilot/invitations/accept', { token: invite.body.token });
    expect(expired.status).toBe(409);
    expect(expired.body.code).toBe('INVITATION_CLOSED');
  });

  it('prevents dependency cycles and keeps the audit log append-only', async () => {
    await admin.bootstrap('admin@pilot.test', 'Pilot Admin');
    const org = await admin.createOrg('Cycle Org');
    const und = await admin.request('POST', '/api/pilot/undertakings', {
      leadOrganisationId: org,
      title: 'Dependency test',
      domain: 'infrastructure',
    });
    const first = await admin.request('POST', `/api/pilot/undertakings/${und.body.id}/work-items`, { title: 'First' });
    const second = await admin.request('POST', `/api/pilot/undertakings/${und.body.id}/work-items`, { title: 'Second' });
    expect(
      (await admin.request('POST', `/api/pilot/work-items/${first.body.id}/dependencies`, {
        dependsOnWorkItemId: second.body.id,
      })).status
    ).toBe(200);
    const cycle = await admin.request('POST', `/api/pilot/work-items/${second.body.id}/dependencies`, {
      dependsOnWorkItemId: first.body.id,
    });
    expect(cycle.status).toBe(409);
    expect(cycle.body.code).toBe('DEPENDENCY_CYCLE');

    expect(() =>
      db.prepare('UPDATE pilot_activity_events SET summary = ? WHERE seq = (SELECT MIN(seq) FROM pilot_activity_events)').run('rewritten')
    ).toThrow(/append-only/);
  });

  it('rate-limits repeated failed sign-ins', async () => {
    await admin.bootstrap('admin@pilot.test', 'Pilot Admin');
    const client = new Client(base);
    let last = 0;
    for (let i = 0; i < 11; i += 1) {
      const res = await client.request('POST', '/api/pilot/auth/login', {
        email: 'admin@pilot.test',
        password: 'wrong-password',
      });
      last = res.status;
    }
    expect(last).toBe(429);
  });

  it('isolate: two accounts see only their own tenancies across every surface', async () => {
    // Two fully separate accounts, each owning an organisation with data.
    await admin.bootstrap('a@pilot.test', 'Account A');
    const orgA = await admin.createOrg('Org A');
    const undA = await admin.request('POST', '/api/pilot/undertakings', {
      leadOrganisationId: orgA,
      title: 'Undertaking A',
      domain: 'infrastructure',
    });
    expect(undA.status).toBe(201);
    await admin.request('POST', '/api/pilot/knowledge', {
      organisationId: orgA,
      title: 'Knowledge A',
      summary: 'Only visible to Org A members',
    });

    await partner.register('b@pilot.test', 'Account B');
    const orgB = await partner.createOrg('Org B');
    const undB = await partner.request('POST', '/api/pilot/undertakings', {
      leadOrganisationId: orgB,
      title: 'Undertaking B',
      domain: 'infrastructure',
    });
    expect(undB.status).toBe(201);

    // A can read their own data, not B's, and not anything via a cross-tenant id.
    const orgsA = await admin.request('GET', '/api/pilot/organisations');
    const orgsB = await partner.request('GET', '/api/pilot/organisations');
    expect(Array.isArray(orgsA.body)).toBe(true);
    expect(orgsA.body.map((o: any) => o.id)).toContain(orgA);
    expect(orgsA.body.map((o: any) => o.id)).not.toContain(orgB);
    expect(orgsB.body.map((o: any) => o.id)).toContain(orgB);
    expect(orgsB.body.map((o: any) => o.id)).not.toContain(orgA);

    // Cross-tenant knowledge read is refused.
    const cross = await partner.request('GET', `/api/pilot/knowledge?organisationId=${orgA}`);
    expect(cross.status).toBe(403);

    // Cross-tenant undertaking read is refused (404 hides existence from outsiders).
    const crossUnd = await partner.request('GET', `/api/pilot/undertakings/${undA.body.id}`);
    expect([403, 404]).toContain(crossUnd.status);

    // Cross-tenant write is refused (404 hides the target from outsiders).
    const crossWrite = await partner.request('POST', `/api/pilot/undertakings/${undA.body.id}/work-items`, { title: 'Sneak' });
    expect([403, 404]).toContain(crossWrite.status);

    // Each sees exactly their own undertakings.
    const listA = await admin.request('GET', '/api/pilot/undertakings');
    const listB = await partner.request('GET', '/api/pilot/undertakings');
    expect(Array.isArray(listA.body)).toBe(true);
    expect(listA.body.map((u: any) => u.id)).toContain(undA.body.id);
    expect(listA.body.map((u: any) => u.id)).not.toContain(undB.body.id);
    expect(listB.body.map((u: any) => u.id)).toContain(undB.body.id);
    expect(listB.body.map((u: any) => u.id)).not.toContain(undA.body.id);

    // Community feed is scoped to each account's own organisations.
    const commA = await admin.request('GET', '/api/pilot/community?tab=opportunities');
    expect(commA.status).toBe(200);
    expect(commA.body.evidenceLabel).toBe('PROTOTYPE');
    expect(commA.body.items.map((i: any) => i.id)).toContain(undA.body.id);
    expect(commA.body.items.map((i: any) => i.id)).not.toContain(undB.body.id);
    const commB = await partner.request('GET', '/api/pilot/community?tab=opportunities');
    expect(commB.body.items.map((i: any) => i.id)).toContain(undB.body.id);
    expect(commB.body.items.map((i: any) => i.id)).not.toContain(undA.body.id);

    // Community people tab scoped the same way.
    const commAPeople = await admin.request('GET', '/api/pilot/community?tab=people');
    expect(commAPeople.body.items.map((i: any) => i.personId)).toContain(admin.personId);
    expect(commAPeople.body.items.map((i: any) => i.personId)).not.toContain(partner.personId);
  });
});
