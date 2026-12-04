import type Database from 'better-sqlite3';
import { createHash, randomUUID } from 'node:crypto';
import {
  capabilitiesFor,
  EVIDENCE_STATES,
  isOrgRole,
  isParticipantRole,
  ORG_ROLES,
  type CommitmentState,
  type EvidenceState,
  type OrgRole,
  type ParticipantRole,
  type UndertakingLifecycle,
  type WorkItemState,
} from './access.js';
import {
  checkCommitmentTransition,
  checkEvidenceReview,
  checkUndertakingTransition,
  checkWorkTransition,
  daysBetween,
  fail,
  isTerminalLifecycle,
  lifecycleBlocksNewWork,
  optionalDate,
  optionalNumber,
  optionalText,
  ratioPercent,
  requireText,
  validateEmail,
  validatePassword,
  type UndertakingFacts,
} from './domain.js';
import {
  hashPassword,
  newId,
  newToken,
  normaliseEmail,
  rateLimit,
  resetRateLimit,
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_TTL_MS,
  sha256,
  verifyPassword,
} from './security.js';

const EVIDENCE_KINDS = [
  'document',
  'photo',
  'measurement',
  'inspection',
  'delivery_note',
  'test_result',
  'approval',
  'other',
] as const;

const DOMAIN_PATTERN = /^[a-z][a-z0-9_-]{1,48}$/;

type Db = Database.Database;

export interface SessionBundle {
  token: string;
  csrfToken: string;
  expiresAt: string;
  person: PersonView;
  memberships: MembershipView[];
  isOperator: boolean;
}

export interface PersonView {
  id: string;
  email: string;
  displayName: string;
  kernelActorId: string | null;
  status: string;
  isOperator: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface MembershipView {
  id: string;
  organisationId: string;
  organisationName: string;
  organisationCode: string;
  organisationKind: string;
  role: OrgRole;
  status: string;
  capabilities: string[];
}

interface PersonRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  kernel_actor_id: string | null;
  status: string;
  is_operator: number;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

interface MembershipRow {
  id: string;
  organisation_id: string;
  person_id: string;
  role: string;
  status: string;
  created_at: string;
  revoked_at: string | null;
  org_name: string;
  org_code: string;
  org_kind: string;
}

interface UndertakingRow {
  id: string;
  code: string;
  title: string;
  description: string;
  domain: string;
  lifecycle: string;
  lead_organisation_id: string;
  created_by_person_id: string;
  expected_outcome: string;
  acceptance_conditions: string;
  location: string;
  planned_start: string | null;
  planned_end: string | null;
  budget_amount: number | null;
  budget_currency: string;
  block_reason: string | null;
  blocked_by_work_item_id: string | null;
  block_owner_person_id: string | null;
  block_action_required: string | null;
  block_impact: string | null;
  blocked_from: string | null;
  outcome_summary: string | null;
  completion_exception: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  activated_at: string | null;
  completed_at: string | null;
  archived_at: string | null;
  lead_organisation_name?: string;
  parent_undertaking_id?: string | null;
  template_key?: string | null;
}

interface CommitmentRow {
  id: string;
  code: string;
  undertaking_id: string;
  title: string;
  description: string;
  deliverable: string;
  quantity: number | null;
  unit: string;
  due_date: string;
  status: string;
  committing_organisation_id: string;
  committing_person_id: string;
  receiving_organisation_id: string | null;
  reviewer_person_id: string | null;
  acceptance_criteria: string;
  evidence_required: string;
  created_at: string;
  updated_at: string;
}

interface WorkItemRow {
  id: string;
  code: string;
  undertaking_id: string;
  commitment_id: string | null;
  title: string;
  description: string;
  owner_person_id: string;
  assignee_person_id: string | null;
  priority: string;
  due_date: string | null;
  status: string;
  acceptance_criteria: string;
  blocked_reason: string | null;
  created_by_person_id: string;
  created_at: string;
  updated_at: string;
}

interface EvidenceRow {
  id: string;
  code: string;
  undertaking_id: string;
  work_item_id: string | null;
  commitment_id: string | null;
  submitted_by_person_id: string;
  kind: string;
  description: string;
  content: string;
  sha256: string;
  state: string;
  version: number;
  supersedes_evidence_id: string | null;
  reviewer_person_id: string | null;
  review_decision: string | null;
  review_notes: string | null;
  submitted_at: string;
  reviewed_at: string | null;
}

interface EventRow {
  seq: number;
  id: string;
  undertaking_id: string | null;
  organisation_id: string | null;
  actor_person_id: string | null;
  event_type: string;
  subject_type: string;
  subject_id: string;
  summary: string;
  detail_json: string;
  created_at: string;
}

export interface UndertakingAccess {
  canRead: boolean;
  canManage: boolean;
  canContribute: boolean;
  canReview: boolean;
  canSubmitEvidence: boolean;
  participantRole: ParticipantRole | null;
  organisationRoles: Array<{ organisationId: string; role: OrgRole }>;
}

function nowIso(): string {
  return new Date().toISOString();
}

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function toPerson(row: PersonRow): PersonView {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    kernelActorId: row.kernel_actor_id ?? null,
    status: row.status,
    isOperator: Boolean(row.is_operator),
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  };
}

function personName(db: Db, personId: string | null): string | null {
  if (!personId) return null;
  const row = db.prepare('SELECT display_name FROM pilot_persons WHERE id = ?').get(personId) as
    | { display_name: string }
    | undefined;
  return row?.display_name ?? null;
}

function orgName(db: Db, orgId: string | null): string | null {
  if (!orgId) return null;
  const row = db.prepare('SELECT name FROM pilot_organisations WHERE id = ?').get(orgId) as
    | { name: string }
    | undefined;
  return row?.name ?? null;
}

export class PilotService {
  constructor(private db: Db) {}

  // =========================================================================
  // IDENTITY
  // =========================================================================

  personCount(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS c FROM pilot_persons').get() as { c: number };
    return row.c;
  }

  bootstrapAdmin(input: {
    email: unknown;
    password: unknown;
    displayName: unknown;
  }, allowWithoutToken: boolean): SessionBundle {
    if (this.personCount() > 0) {
      fail(409, 'ALREADY_BOOTSTRAPPED', 'An administrator already exists. Sign in instead.');
    }
    if (!allowWithoutToken) {
      fail(403, 'BOOTSTRAP_TOKEN_REQUIRED', 'Set PILOT_BOOTSTRAP_TOKEN and supply it to create the first administrator.');
    }
    const email = normaliseEmail(requireText(input.email, 'Email', 320));
    if (!validateEmail(email)) fail(400, 'VALIDATION_ERROR', 'Enter a valid email address.');
    const password = requireText(input.password, 'Password', 512);
    const problems = validatePassword(password);
    if (problems.length) fail(400, 'WEAK_PASSWORD', problems.join(' '));
    const displayName = requireText(input.displayName, 'Display name', 120);
    const now = nowIso();
    const id = newId('per');
    this.db
      .prepare(
        `INSERT INTO pilot_persons (id, email, display_name, password_hash, status, is_operator, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'active', 1, ?, ?)`
      )
      .run(id, email, displayName, hashPassword(password), now, now);
    this.appendEvent({
      undertakingId: null,
      organisationId: null,
      actorPersonId: id,
      eventType: 'pilot.bootstrap_admin',
      subjectType: 'person',
      subjectId: id,
      summary: `Platform administrator ${displayName} provisioned.`,
    });
    return this.issueSession(id);
  }

  register(input: { email: unknown; password: unknown; displayName: unknown }): SessionBundle {
    const email = normaliseEmail(requireText(input.email, 'Email', 320));
    if (!validateEmail(email)) fail(400, 'VALIDATION_ERROR', 'Enter a valid email address.');
    const existing = this.db.prepare('SELECT id FROM pilot_persons WHERE email = ?').get(email);
    if (existing) fail(409, 'EMAIL_IN_USE', 'An account with that email already exists.');
    const password = requireText(input.password, 'Password', 512);
    const problems = validatePassword(password);
    if (problems.length) fail(400, 'WEAK_PASSWORD', problems.join(' '));
    const displayName = requireText(input.displayName, 'Display name', 120);
    const now = nowIso();
    const id = newId('per');
    this.db
      .prepare(
        `INSERT INTO pilot_persons (id, email, display_name, password_hash, status, is_operator, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'active', 0, ?, ?)`
      )
      .run(id, email, displayName, hashPassword(password), now, now);
    this.appendEvent({
      undertakingId: null,
      organisationId: null,
      actorPersonId: id,
      eventType: 'pilot.account_created',
      subjectType: 'person',
      subjectId: id,
      summary: `${displayName} created an account.`,
    });
    return this.issueSession(id);
  }

  login(input: { email: unknown; password: unknown; userAgent?: string }, clientKey: string): SessionBundle {
    const email = normaliseEmail(optionalText(input.email, 'Email', 320));
    const password = optionalText(input.password, 'Password', 512);
    if (!email || !password) fail(400, 'VALIDATION_ERROR', 'Email and password are required.');

    const limiterKey = `login:${clientKey}:${email}`;
    const limit = rateLimit(this.db, limiterKey, 10, 15 * 60 * 1000);
    if (!limit.allowed) {
      fail(429, 'RATE_LIMITED', `Too many attempts. Try again in ${limit.retryAfterSeconds} seconds.`);
    }

    const row = this.db.prepare('SELECT * FROM pilot_persons WHERE email = ?').get(email) as PersonRow | undefined;
    if (!row || !verifyPassword(password, row.password_hash)) {
      fail(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }
    if (row.status !== 'active') fail(403, 'ACCOUNT_DISABLED', 'This account is suspended.');
    resetRateLimit(this.db, limiterKey);
    this.db.prepare('UPDATE pilot_persons SET last_login_at = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), row.id);
    this.appendEvent({
      undertakingId: null,
      organisationId: null,
      actorPersonId: row.id,
      eventType: 'pilot.signed_in',
      subjectType: 'person',
      subjectId: row.id,
      summary: `${row.display_name} signed in.`,
    });
    return this.issueSession(row.id, input.userAgent);
  }

  /** Issue a session for an ephemeral guest account, no credentials required.
   *  Used to test the workspace as you build, without demo accounts. The guest
   *  is linked to a kernel actor so the engine data layer still loads; it has
   *  no organisation memberships until one is created. */
  guest(userAgent = ''): SessionBundle {
    const email = 'guest@sessionless.local';
    let row = this.db.prepare('SELECT * FROM pilot_persons WHERE email = ?').get(email) as PersonRow | undefined;
    if (!row) {
      const now = nowIso();
      const id = newId('per');
      const password = randomUUID();
      this.db
        .prepare(
          `INSERT INTO pilot_persons (id, email, display_name, password_hash, kernel_actor_id, status, is_operator, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'active', 0, ?, ?)`
        )
        .run(id, email, 'Guest', hashPassword(password), 'ACT-KEMOLY', now, now);
      row = this.db.prepare('SELECT * FROM pilot_persons WHERE id = ?').get(id) as PersonRow;
      this.appendEvent({
        undertakingId: null,
        organisationId: null,
        actorPersonId: id,
        eventType: 'pilot.guest_created',
        subjectType: 'person',
        subjectId: id,
        summary: 'Sessionless guest account created.',
      });
    }
    if (row.status !== 'active') fail(403, 'ACCOUNT_DISABLED', 'This account is suspended.');
    this.db.prepare('UPDATE pilot_persons SET last_login_at = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), row.id);
    return this.issueSession(row.id, userAgent);
  }

  private issueSession(personId: string, userAgent = ''): SessionBundle {
    const person = this.db.prepare('SELECT * FROM pilot_persons WHERE id = ?').get(personId) as PersonRow;
    const token = newToken();
    const csrfToken = newToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();
    const absolute = new Date(now.getTime() + SESSION_ABSOLUTE_TTL_MS).toISOString();
    this.db
      .prepare(
        `INSERT INTO pilot_sessions
         (id, person_id, token_hash, csrf_token, created_at, expires_at, absolute_expires_at, user_agent)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(newId('ses'), personId, sha256(token), csrfToken, now.toISOString(), expiresAt, absolute, userAgent || '');
    return {
      token,
      csrfToken,
      expiresAt,
      person: toPerson(person),
      memberships: this.membershipsFor(personId),
      isOperator: Boolean(person.is_operator),
    };
  }

  /** Returns the session person, extends an active session, or null. */
  resolveSession(token: string | null, userAgent = ''): (SessionBundle & { sessionId: string }) | null {
    if (!token) return null;
    const row = this.db
      .prepare(
        `SELECT s.*, p.id AS p_id FROM pilot_sessions s
         JOIN pilot_persons p ON p.id = s.person_id
         WHERE s.token_hash = ?`
      )
      .get(sha256(token)) as
      | {
          id: string;
          person_id: string;
          csrf_token: string;
          expires_at: string;
          absolute_expires_at: string;
          revoked_at: string | null;
          user_agent: string | null;
          p_id: string;
        }
      | undefined;
    if (!row || row.revoked_at) return null;
    const now = Date.now();
    if (Date.parse(row.expires_at) <= now || Date.parse(row.absolute_expires_at) <= now) {
      this.db.prepare('UPDATE pilot_sessions SET revoked_at = ? WHERE id = ?').run(nowIso(), row.id);
      return null;
    }
    const absolute = Date.parse(row.absolute_expires_at);
    const nextExpiry = Math.min(now + SESSION_TTL_MS, absolute);
    if (Date.parse(row.expires_at) - now < SESSION_TTL_MS / 2) {
      this.db
        .prepare('UPDATE pilot_sessions SET expires_at = ?, user_agent = ? WHERE id = ?')
        .run(new Date(nextExpiry).toISOString(), userAgent || row.user_agent || '', row.id);
    }
    const person = this.db.prepare('SELECT * FROM pilot_persons WHERE id = ?').get(row.person_id) as PersonRow;
    if (!person || person.status !== 'active') return null;
    return {
      sessionId: row.id,
      token,
      csrfToken: row.csrf_token,
      expiresAt: new Date(nextExpiry).toISOString(),
      person: toPerson(person),
      memberships: this.membershipsFor(person.id),
      isOperator: Boolean(person.is_operator),
    };
  }

  logout(token: string | null): void {
    if (!token) return;
    this.db.prepare('UPDATE pilot_sessions SET revoked_at = ? WHERE token_hash = ?').run(nowIso(), sha256(token));
  }

  changePassword(personId: string, currentPassword: unknown, nextPassword: unknown): void {
    const row = this.db.prepare('SELECT * FROM pilot_persons WHERE id = ?').get(personId) as PersonRow | undefined;
    if (!row) fail(401, 'UNAUTHENTICATED', 'Session is not valid.');
    if (!verifyPassword(optionalText(currentPassword, 'Current password', 512), row.password_hash)) {
      fail(403, 'INVALID_CREDENTIALS', 'Current password is incorrect.');
    }
    const next = requireText(nextPassword, 'New password', 512);
    const problems = validatePassword(next);
    if (problems.length) fail(400, 'WEAK_PASSWORD', problems.join(' '));
    this.db
      .prepare('UPDATE pilot_persons SET password_hash = ?, updated_at = ? WHERE id = ?')
      .run(hashPassword(next), nowIso(), personId);
    this.db.prepare('UPDATE pilot_sessions SET revoked_at = ? WHERE person_id = ? AND revoked_at IS NULL').run(
      nowIso(),
      personId
    );
    this.appendEvent({
      undertakingId: null,
      organisationId: null,
      actorPersonId: personId,
      eventType: 'pilot.password_changed',
      subjectType: 'person',
      subjectId: personId,
      summary: 'Password changed; all sessions revoked.',
    });
  }

  membershipsFor(personId: string): MembershipView[] {
    const rows = this.db
      .prepare(
        `SELECT m.*, o.name AS org_name, o.code AS org_code, o.kind AS org_kind
         FROM pilot_memberships m
         JOIN pilot_organisations o ON o.id = m.organisation_id
         WHERE m.person_id = ? AND m.revoked_at IS NULL AND m.status = 'active'
         ORDER BY o.name`
      )
      .all(personId) as MembershipRow[];
    return rows.map((row) => ({
      id: row.id,
      organisationId: row.organisation_id,
      organisationName: row.org_name,
      organisationCode: row.org_code,
      organisationKind: row.org_kind,
      role: (isOrgRole(row.role) ? row.role : 'observer') as OrgRole,
      status: row.status,
      capabilities: capabilitiesFor((isOrgRole(row.role) ? row.role : 'observer') as OrgRole),
    }));
  }

  private activeMembership(personId: string, organisationId: string): MembershipRow | null {
    const row = this.db
      .prepare(
        `SELECT m.*, o.name AS org_name, o.code AS org_code, o.kind AS org_kind
         FROM pilot_memberships m JOIN pilot_organisations o ON o.id = m.organisation_id
         WHERE m.person_id = ? AND m.organisation_id = ?
           AND m.revoked_at IS NULL AND m.status = 'active'`
      )
      .get(personId, organisationId) as MembershipRow | undefined;
    return row ?? null;
  }

  private requireMember(personId: string, organisationId: string): MembershipRow {
    const membership = this.activeMembership(personId, organisationId);
    if (!membership) fail(403, 'NOT_A_MEMBER', 'You are not an active member of that organisation.');
    return membership;
  }

  private orgRoleIn(personId: string, organisationIds: string[], allowed: OrgRole[]): MembershipRow | null {
    if (!organisationIds.length) return null;
    const placeholders = organisationIds.map(() => '?').join(',');
    const row = this.db
      .prepare(
        `SELECT m.*, o.name AS org_name, o.code AS org_code, o.kind AS org_kind
         FROM pilot_memberships m JOIN pilot_organisations o ON o.id = m.organisation_id
         WHERE m.person_id = ? AND m.organisation_id IN (${placeholders})
           AND m.revoked_at IS NULL AND m.status = 'active'
           AND m.role IN (${allowed.map(() => '?').join(',')})
         LIMIT 1`
      )
      .get(personId, ...organisationIds, ...allowed) as MembershipRow | undefined;
    return row ?? null;
  }

  // =========================================================================
  // ORGANISATIONS & INVITATIONS
  // =========================================================================

  createOrganisation(personId: string, input: {
    name: unknown;
    kind: unknown;
    jurisdiction?: unknown;
  }) {
    const name = requireText(input.name, 'Organisation name', 160);
    const kind = requireText(input.kind, 'Organisation kind', 60);
    const jurisdiction = optionalText(input.jurisdiction, 'Jurisdiction', 120);
    const id = newId('org');
    const now = nowIso();
    const code = this.nextCode('ORG', 'pilot_organisations');
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO pilot_organisations (id, code, name, kind, jurisdiction, status, created_by_person_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`
        )
        .run(id, code, name, kind, jurisdiction, personId, now, now);
      this.db
        .prepare(
          `INSERT INTO pilot_memberships (id, organisation_id, person_id, role, status, created_at)
           VALUES (?, ?, ?, 'org_admin', 'active', ?)`
        )
        .run(newId('mem'), id, personId, now);
      this.appendEvent({
        undertakingId: null,
        organisationId: id,
        actorPersonId: personId,
        eventType: 'organisation.created',
        subjectType: 'organisation',
        subjectId: id,
        summary: `${name} was created.`,
      });
    });
    tx();
    return this.getOrganisation(personId, id);
  }

  searchOrganisations(personId: string, query: string) {
    const orgIds = this.membershipsFor(personId).map((m) => m.organisationId);
    if (!orgIds.length) fail(403, 'FORBIDDEN', 'Join an organisation before searching the directory.');
    const q = query.trim();
    if (q.length < 3) fail(400, 'VALIDATION_ERROR', 'Enter at least three characters to search.');
    const rows = this.db
      .prepare(
        `SELECT id, code, name, kind FROM pilot_organisations
         WHERE status = 'active' AND (name LIKE ? OR code LIKE ?)
         ORDER BY name LIMIT 10`
      )
      .all(`%${q}%`, `%${q}%`) as Array<{ id: string; code: string; name: string; kind: string }>;
    return rows;
  }

  listOrganisations(personId: string) {
    return this.membershipsFor(personId).map((m) => ({
      id: m.organisationId,
      code: m.organisationCode,
      name: m.organisationName,
      kind: m.organisationKind,
      myRole: m.role,
    }));
  }

  getOrganisation(personId: string, organisationId: string) {
    const membership = this.requireMember(personId, organisationId);
    const org = this.db.prepare('SELECT * FROM pilot_organisations WHERE id = ?').get(organisationId) as
      | { id: string; code: string; name: string; kind: string; jurisdiction: string; status: string; created_at: string }
      | undefined;
    if (!org) fail(404, 'NOT_FOUND', 'Organisation not found.');
    const members = this.db
      .prepare(
        `SELECT m.id, m.person_id, m.role, m.status, m.created_at, p.display_name, p.email
         FROM pilot_memberships m JOIN pilot_persons p ON p.id = m.person_id
         WHERE m.organisation_id = ? AND m.revoked_at IS NULL
         ORDER BY m.created_at`
      )
      .all(organisationId) as Array<{
      id: string;
      person_id: string;
      role: string;
      status: string;
      created_at: string;
      display_name: string;
      email: string;
    }>;
    const invitations =
      membership.role === 'org_admin'
        ? (this.db
            .prepare(
              `SELECT id, email, role, note, expires_at, accepted_at, revoked_at, created_at, undertaking_id, target_organisation_id
               FROM pilot_invitations WHERE organisation_id = ? ORDER BY created_at DESC`
            )
            .all(organisationId) as Array<Record<string, unknown>>)
        : [];
    const assets = this.db
      .prepare('SELECT * FROM pilot_assets WHERE organisation_id = ? ORDER BY created_at DESC')
      .all(organisationId) as Array<Record<string, unknown>>;
    return {
      organisation: {
        id: org.id,
        code: org.code,
        name: org.name,
        kind: org.kind,
        jurisdiction: org.jurisdiction,
        status: org.status,
        createdAt: org.created_at,
      },
      myRole: membership.role,
      members: members.map((m) => ({
        id: m.id,
        personId: m.person_id,
        displayName: m.display_name,
        email: m.email,
        role: m.role,
        status: m.status,
        createdAt: m.created_at,
      })),
      invitations: invitations.map((i) => ({
        id: i.id,
        email: i.email,
        role: i.role,
        note: i.note,
        undertakingId: i.undertaking_id,
        targetOrganisationId: i.target_organisation_id,
        expiresAt: i.expires_at,
        acceptedAt: i.accepted_at,
        revokedAt: i.revoked_at,
        createdAt: i.created_at,
      })),
      assets: assets.map((a) => ({
        id: a.id,
        code: a.code,
        name: a.name,
        assetType: a.asset_type,
        location: a.location,
        availability: a.availability,
        condition: a.condition,
        permittedUse: a.permitted_use,
      })),
      allocations: (this.db
        .prepare(
          `SELECT al.*, u.code AS undertaking_code, u.title AS undertaking_title
           FROM pilot_asset_allocations al
           JOIN pilot_undertakings u ON u.id = al.undertaking_id
           WHERE al.asset_id IN (SELECT id FROM pilot_assets WHERE organisation_id = ?)
             AND al.status = 'reserved'
           ORDER BY al.created_at DESC`
        )
        .all(organisationId) as Array<Record<string, unknown>>).map((al) => ({
        id: al.id,
        assetId: al.asset_id,
        undertakingId: al.undertaking_id,
        undertakingCode: al.undertaking_code,
        undertakingTitle: al.undertaking_title,
        fromDate: al.from_date,
        toDate: al.to_date,
        status: al.status,
      })),
    };
  }

  invite(personId: string, organisationId: string, input: {
    email: unknown;
    role: unknown;
    undertakingId?: unknown;
    targetOrganisationId?: unknown;
    expiresInHours?: unknown;
    note?: unknown;
  }) {
    const membership = this.requireMember(personId, organisationId);
    if (membership.role !== 'org_admin' && membership.role !== 'undertaking_lead') {
      fail(403, 'FORBIDDEN', 'Only organisation administrators or undertaking leads can invite.');
    }
    const email = normaliseEmail(requireText(input.email, 'Email', 320));
    if (!validateEmail(email)) fail(400, 'VALIDATION_ERROR', 'Enter a valid email address.');
    const role = requireText(input.role, 'Role', 40);
    if (!isOrgRole(role)) fail(400, 'VALIDATION_ERROR', `Role must be one of ${ORG_ROLES.join(', ')}.`);
    if (role === 'org_admin' && membership.role !== 'org_admin') {
      fail(403, 'FORBIDDEN', 'Only an organisation administrator can grant org_admin.');
    }
    const hoursRaw = input.expiresInHours === undefined ? 72 : Number(input.expiresInHours);
    const hours = Number.isFinite(hoursRaw) ? Math.min(Math.max(hoursRaw, 1), 24 * 30) : 72;

    let undertakingId: string | null = null;
    if (input.undertakingId) {
      undertakingId = requireText(input.undertakingId, 'Undertaking', 80);
      const access = this.undertakingAccess(personId, undertakingId);
      if (!access.canRead) fail(404, 'NOT_FOUND', 'Undertaking not found.');
      if (!access.canManage) fail(403, 'FORBIDDEN', 'You cannot invite into an undertaking you do not lead.');
    }
    // An invitation may invite an existing organisation to join an undertaking.
    // Acceptance by that organisation's own member is what creates the
    // participation record; the inviting lead cannot grant it unilaterally.
    const targetOrganisationId = optionalText(input.targetOrganisationId, 'Target organisation', 80) || null;
    if (targetOrganisationId) {
      if (!undertakingId) {
        fail(400, 'VALIDATION_ERROR', 'An organisation invitation must name the undertaking it joins.');
      }
      const target = this.db
        .prepare('SELECT id, name FROM pilot_organisations WHERE id = ?')
        .get(targetOrganisationId) as { id: string; name: string } | undefined;
      if (!target) fail(404, 'NOT_FOUND', 'Target organisation not found.');
    }

    const token = newToken();
    const now = new Date();
    const id = newId('inv');
    this.db
      .prepare(
        `INSERT INTO pilot_invitations
         (id, organisation_id, target_organisation_id, undertaking_id, email, role, note, token_hash, expires_at, created_by_person_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        organisationId,
        targetOrganisationId,
        undertakingId,
        email,
        role,
        optionalText(input.note, 'Note', 500),
        sha256(token),
        new Date(now.getTime() + hours * 3600_000).toISOString(),
        personId,
        now.toISOString()
      );
    this.appendEvent({
      undertakingId,
      organisationId,
      actorPersonId: personId,
      eventType: 'invitation.created',
      subjectType: 'invitation',
      subjectId: id,
      summary: `Invitation issued to ${email} as ${role}.`,
      detail: { email, role, undertakingId, expiresAt: new Date(now.getTime() + hours * 3600_000).toISOString() },
    });
    return {
      id,
      token,
      email,
      role,
      undertakingId,
      targetOrganisationId,
      expiresAt: new Date(now.getTime() + hours * 3600_000).toISOString(),
      invitePath: `/invite/${token}`,
    };
  }

  invitationPreview(token: string) {
    const row = this.db
      .prepare(
        `SELECT i.*, o.name AS org_name, o.code AS org_code, u.code AS und_code, u.title AS und_title,
                t.name AS target_org_name
         FROM pilot_invitations i
         JOIN pilot_organisations o ON o.id = i.organisation_id
         LEFT JOIN pilot_organisations t ON t.id = i.target_organisation_id
         LEFT JOIN pilot_undertakings u ON u.id = i.undertaking_id
         WHERE i.token_hash = ?`
      )
      .get(sha256(token)) as
      | {
          id: string;
          email: string;
          role: string;
          note: string;
          expires_at: string;
          accepted_at: string | null;
          revoked_at: string | null;
          org_name: string;
          org_code: string;
          und_code: string | null;
          und_title: string | null;
          target_org_name: string | null;
        }
      | undefined;
    if (!row) fail(404, 'INVITATION_NOT_FOUND', 'This invitation link is not valid.');
    const state = row.accepted_at
      ? 'accepted'
      : row.revoked_at
        ? 'revoked'
        : Date.parse(row.expires_at) <= Date.now()
          ? 'expired'
          : 'pending';
    return {
      id: row.id,
      state,
      email: row.email,
      role: row.role,
      note: row.note,
      organisationName: row.org_name,
      organisationCode: row.org_code,
      targetOrganisationName: row.target_org_name,
      undertakingCode: row.und_code,
      undertakingTitle: row.und_title,
      expiresAt: row.expires_at,
    };
  }

  acceptInvitation(personId: string, token: string) {
    const preview = this.invitationPreview(token);
    if (preview.state !== 'pending') {
      fail(409, 'INVITATION_CLOSED', `This invitation is ${preview.state}.`);
    }
    const person = this.db.prepare('SELECT * FROM pilot_persons WHERE id = ?').get(personId) as PersonRow;
    if (normaliseEmail(person.email) !== normaliseEmail(preview.email)) {
      fail(403, 'INVITATION_EMAIL_MISMATCH', `This invitation was issued to ${preview.email}. Sign in as that account.`);
    }
    const row = this.db.prepare('SELECT * FROM pilot_invitations WHERE id = ?').get(preview.id) as {
      id: string;
      organisation_id: string;
      target_organisation_id: string | null;
      undertaking_id: string | null;
      role: string;
      expires_at: string;
    };
    const now = nowIso();
    const tx = this.db.transaction(() => {
      if (row.target_organisation_id) {
        // External organisation participation: the accepting person must already
        // belong to that organisation, and acceptance adds the organisation to
        // the undertaking rather than granting membership in the issuer.
        if (!this.activeMembership(personId, row.target_organisation_id)) {
          fail(
            403,
            'NOT_A_MEMBER_OF_TARGET',
            'Accept this invitation from an account that belongs to the invited organisation.'
          );
        }
        if (row.undertaking_id) {
          this.ensureParticipant(row.undertaking_id, row.target_organisation_id, null, 'contributor');
        }
      } else {
        const existing = this.activeMembership(personId, row.organisation_id);
        if (!existing) {
          this.db
            .prepare(
              `INSERT INTO pilot_memberships (id, organisation_id, person_id, role, status, invited_by_person_id, created_at)
               VALUES (?, ?, ?, ?, 'active', NULL, ?)`
            )
            .run(newId('mem'), row.organisation_id, personId, row.role, now);
        }
        if (row.undertaking_id) {
          this.ensureParticipant(row.undertaking_id, row.organisation_id, null, 'contributor');
        }
      }
      this.db
        .prepare('UPDATE pilot_invitations SET accepted_at = ?, accepted_by_person_id = ? WHERE id = ?')
        .run(now, personId, row.id);
      this.appendEvent({
        undertakingId: row.undertaking_id,
        organisationId: row.organisation_id,
        actorPersonId: personId,
        eventType: 'invitation.accepted',
        subjectType: 'invitation',
        subjectId: row.id,
        summary: `${person.display_name} accepted the invitation as ${row.role}.`,
      });
    });
    tx();
    return { memberships: this.membershipsFor(personId), organisationId: row.organisation_id };
  }

  revokeInvitation(personId: string, invitationId: string) {
    const row = this.db.prepare('SELECT * FROM pilot_invitations WHERE id = ?').get(invitationId) as
      | { id: string; organisation_id: string; accepted_at: string | null }
      | undefined;
    if (!row) fail(404, 'NOT_FOUND', 'Invitation not found.');
    const membership = this.requireMember(personId, row.organisation_id);
    if (membership.role !== 'org_admin') fail(403, 'FORBIDDEN', 'Only an organisation administrator can revoke invitations.');
    if (row.accepted_at) fail(409, 'ALREADY_ACCEPTED', 'Accepted invitations cannot be revoked.');
    this.db.prepare('UPDATE pilot_invitations SET revoked_at = ? WHERE id = ?').run(nowIso(), invitationId);
    this.appendEvent({
      undertakingId: null,
      organisationId: row.organisation_id,
      actorPersonId: personId,
      eventType: 'invitation.revoked',
      subjectType: 'invitation',
      subjectId: invitationId,
      summary: 'Invitation revoked.',
    });
  }

  suspendMembership(personId: string, organisationId: string, membershipId: string, suspend: boolean) {
    const admin = this.requireMember(personId, organisationId);
    if (admin.role !== 'org_admin') fail(403, 'FORBIDDEN', 'Only an organisation administrator can change membership.');
    const target = this.db
      .prepare('SELECT * FROM pilot_memberships WHERE id = ? AND organisation_id = ? AND revoked_at IS NULL')
      .get(membershipId, organisationId) as { id: string; person_id: string; role: string } | undefined;
    if (!target) fail(404, 'NOT_FOUND', 'Membership not found.');
    if (target.person_id === personId) fail(400, 'SELF_LOCKOUT', 'You cannot suspend your own membership.');
    if (suspend && target.role === 'org_admin') {
      const admins = this.db
        .prepare(
          `SELECT COUNT(*) AS c FROM pilot_memberships
           WHERE organisation_id = ? AND role = 'org_admin' AND status = 'active' AND revoked_at IS NULL`
        )
        .get(organisationId) as { c: number };
      if (admins.c <= 1) fail(409, 'LAST_ADMIN', 'An organisation must retain at least one administrator.');
    }
    this.db
      .prepare('UPDATE pilot_memberships SET status = ? WHERE id = ?')
      .run(suspend ? 'suspended' : 'active', membershipId);
    this.appendEvent({
      undertakingId: null,
      organisationId,
      actorPersonId: personId,
      eventType: suspend ? 'membership.suspended' : 'membership.restored',
      subjectType: 'membership',
      subjectId: membershipId,
      summary: `Membership ${suspend ? 'suspended' : 'restored'}.`,
    });
  }

  // =========================================================================
  // ACCESS
  // =========================================================================

  undertakingAccess(personId: string, undertakingId: string): UndertakingAccess {
    const orgs = this.membershipsFor(personId).map((m) => ({
      organisationId: m.organisationId,
      role: m.role,
    }));
    const orgIds = orgs.map((o) => o.organisationId);
    const row = this.db
      .prepare('SELECT lead_organisation_id FROM pilot_undertakings WHERE id = ?')
      .get(undertakingId) as { lead_organisation_id: string } | undefined;
    if (!row) {
      return {
        canRead: false,
        canManage: false,
        canContribute: false,
        canReview: false,
        canSubmitEvidence: false,
        participantRole: null,
        organisationRoles: orgs,
      };
    }
    const placeholders = orgIds.length ? orgIds.map(() => '?').join(',') : "''";
    const participant = this.db
      .prepare(
        `SELECT * FROM pilot_participants
         WHERE undertaking_id = ? AND status = 'active'
           AND (person_id = ? OR organisation_id IN (${placeholders}))
         ORDER BY CASE WHEN person_id = ? THEN 0 ELSE 1 END,
           CASE role WHEN 'lead' THEN 0 WHEN 'reviewer' THEN 1 WHEN 'contributor' THEN 2 ELSE 3 END
         LIMIT 1`
      )
      .get(undertakingId, personId, ...orgIds, personId) as
      | { role: string; organisation_id: string; person_id: string | null }
      | undefined;
    const participantRole = participant && isParticipantRole(participant.role) ? participant.role : null;
    const leadMember = orgs.find((o) => o.organisationId === row.lead_organisation_id) ?? null;
    const leadAdmin =
      leadMember && (leadMember.role === 'org_admin' || leadMember.role === 'undertaking_lead') ? leadMember : null;
    const participantOrgAdmin = participant
      ? orgs.find(
          (o) =>
            o.organisationId === participant.organisation_id &&
            (o.role === 'org_admin' || o.role === 'undertaking_lead')
        ) ?? null
      : null;
    const canRead = Boolean(participant || leadMember);
    const canManage = participantRole === 'lead' || Boolean(leadAdmin);
    const canContribute =
      canManage || participantRole === 'contributor' || Boolean(participantOrgAdmin) ||
      (participantRole === 'reviewer' ? false : Boolean(participant));
    const canReview = canManage || participantRole === 'reviewer' || Boolean(participantOrgAdmin);
    return {
      canRead,
      canManage,
      canContribute,
      canReview,
      canSubmitEvidence: canContribute,
      participantRole,
      organisationRoles: orgs,
    };
  }

  private requireUndertakingRead(personId: string, undertakingId: string): UndertakingAccess {
    const access = this.undertakingAccess(personId, undertakingId);
    if (!access.canRead) fail(404, 'NOT_FOUND', 'Undertaking not found.');
    return access;
  }

  private requireUndertakingManage(personId: string, undertakingId: string): UndertakingAccess {
    const access = this.requireUndertakingRead(personId, undertakingId);
    if (!access.canManage) fail(403, 'FORBIDDEN', 'Only the undertaking lead can perform that action.');
    return access;
  }

  // =========================================================================
  // UNDERTAKINGS
  // =========================================================================

  createUndertaking(personId: string, input: Record<string, unknown>) {
    const leadOrganisationId = requireText(input.leadOrganisationId, 'Lead organisation', 80);
    const membership = this.requireMember(personId, leadOrganisationId);
    if (membership.role !== 'org_admin' && membership.role !== 'undertaking_lead') {
      fail(403, 'FORBIDDEN', 'Only an organisation administrator or undertaking lead can create an undertaking.');
    }
    const domain = requireText(input.domain, 'Domain', 60).toLowerCase();
    if (!DOMAIN_PATTERN.test(domain)) {
      fail(400, 'VALIDATION_ERROR', 'Domain must be lowercase letters, digits, hyphen or underscore.');
    }
    const title = requireText(input.title, 'Title', 200);
    const id = newId('und');
    const now = nowIso();
    const code = this.nextCode('UND', 'pilot_undertakings');
    const plannedStart = optionalDate(input.plannedStart, 'Planned start');
    const plannedEnd = optionalDate(input.plannedEnd, 'Planned end');
    if (plannedStart && plannedEnd && plannedEnd < plannedStart) {
      fail(400, 'VALIDATION_ERROR', 'Planned end cannot precede planned start.');
    }
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO pilot_undertakings
           (id, code, title, description, domain, lifecycle, lead_organisation_id, created_by_person_id,
            expected_outcome, acceptance_conditions, location, planned_start, planned_end, budget_amount,
            budget_currency, parent_undertaking_id, template_key, version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(
          id,
          code,
          title,
          optionalText(input.description, 'Description', 8000),
          domain,
          leadOrganisationId,
          personId,
          optionalText(input.expectedOutcome, 'Expected outcome', 4000),
          optionalText(input.acceptanceConditions, 'Acceptance conditions', 4000),
          optionalText(input.location, 'Location', 200),
          plannedStart,
          plannedEnd,
          optionalNumber(input.budgetAmount, 'Budget amount'),
          optionalText(input.budgetCurrency, 'Currency', 8) || 'KES',
          optionalText(input.parentUndertakingId, 'Parent undertaking', 80) || null,
          optionalText(input.templateKey, 'Template key', 80) || null,
          now,
          now
        );
      this.ensureParticipant(id, leadOrganisationId, null, 'lead');
      this.appendEvent({
        undertakingId: id,
        organisationId: leadOrganisationId,
        actorPersonId: personId,
        eventType: 'undertaking.created',
        subjectType: 'undertaking',
        subjectId: id,
        summary: `Undertaking ${code} created in DRAFT.`,
      });
    });
    tx();
    return this.getUndertaking(personId, id);
  }

  listUndertakings(personId: string, filter?: { lifecycle?: string; domain?: string; q?: string }) {
    const orgIds = this.membershipsFor(personId).map((m) => m.organisationId);
    if (!orgIds.length) return [];
    const placeholders = orgIds.map(() => '?').join(',');
    const rows = this.db
      .prepare(
        `SELECT DISTINCT u.*, o.name AS lead_organisation_name
         FROM pilot_undertakings u
         JOIN pilot_organisations o ON o.id = u.lead_organisation_id
         LEFT JOIN pilot_participants p ON p.undertaking_id = u.id AND p.status = 'active'
         WHERE u.lead_organisation_id IN (${placeholders})
            OR p.organisation_id IN (${placeholders})
            OR p.person_id = ?
         ORDER BY CASE u.lifecycle
             WHEN 'blocked' THEN 0 WHEN 'active' THEN 1 WHEN 'ready' THEN 2 WHEN 'forming' THEN 3
             WHEN 'draft' THEN 4 WHEN 'completed' THEN 5 WHEN 'archived' THEN 6 ELSE 7 END,
           u.updated_at DESC`
      )
      .all(...orgIds, ...orgIds, personId) as UndertakingRow[];
    const roleMap = new Map<string, string | null>();
    const nextActionMap = new Map<string, string | null>();
    for (const row of rows) {
      const roleRow = this.db
        .prepare(
          `SELECT p.role FROM pilot_participants p
           WHERE p.undertaking_id = ? AND p.status = 'active'
             AND (p.person_id = ? OR p.organisation_id IN (${placeholders}))
           ORDER BY CASE WHEN p.person_id = ? THEN 0 ELSE 1 END,
             CASE p.role WHEN 'lead' THEN 0 WHEN 'reviewer' THEN 1 WHEN 'contributor' THEN 2 ELSE 3 END
           LIMIT 1`
        )
        .get(row.id, personId, ...orgIds, personId) as { role: string } | undefined;
      roleMap.set(row.id, roleRow ? roleRow.role : null);
      let nextAction: string | null = null;
      if (row.lifecycle !== 'completed' && row.lifecycle !== 'archived') {
        const blockedRow = this.db
          .prepare(`SELECT w.title FROM pilot_work_items w WHERE w.undertaking_id = ? AND w.status = 'blocked' LIMIT 1`)
          .get(row.id) as { title: string } | undefined;
        const openRow = blockedRow
          ? null
          : this.db
              .prepare(
                `SELECT w.title FROM pilot_work_items w
                 WHERE w.undertaking_id = ? AND w.status IN ('open','committed','in_progress')
                 ORDER BY CASE w.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, w.created_at LIMIT 1`
              )
              .get(row.id) as { title: string } | undefined;
        const commitmentRow = blockedRow || openRow
          ? null
          : this.db
              .prepare(
                `SELECT c.title, c.status FROM pilot_commitments c
                 WHERE c.undertaking_id = ? AND c.status IN ('proposed','accepted','in_progress')
                 ORDER BY c.due_date, c.created_at LIMIT 1`
              )
              .get(row.id) as { title: string; status: string } | undefined;
        if (blockedRow) nextAction = `Unblock: ${blockedRow.title}`;
        else if (openRow) nextAction = `Advance: ${openRow.title}`;
        else if (commitmentRow) nextAction = commitmentRow.status === 'proposed' ? `Accept: ${commitmentRow.title}` : `Deliver: ${commitmentRow.title}`;
      }
      nextActionMap.set(row.id, nextAction);
    }
    let results = rows.map((row) => ({
      ...this.undertakingSummary(row),
      participantRole: roleMap.get(row.id) ?? null,
      nextAction: nextActionMap.get(row.id) ?? null,
    }));
    if (filter?.lifecycle) results = results.filter((u: any) => u.lifecycle === filter.lifecycle);
    if (filter?.domain) results = results.filter((u: any) => u.domain === filter.domain);
    if (filter?.q) {
      const q = filter.q.toLowerCase();
      results = results.filter(
        (u: any) => u.title.toLowerCase().includes(q) || u.code.toLowerCase().includes(q) || u.description.toLowerCase().includes(q)
      );
    }
    return results;
  }

  private undertakingSummary(row: UndertakingRow) {
    const counts = this.db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM pilot_commitments WHERE undertaking_id = ?) AS commitments,
           (SELECT COUNT(*) FROM pilot_commitments WHERE undertaking_id = ? AND status IN ('accepted','in_progress')) AS open_commitments,
           (SELECT COUNT(*) FROM pilot_work_items WHERE undertaking_id = ?) AS work_items,
           (SELECT COUNT(*) FROM pilot_work_items WHERE undertaking_id = ? AND status NOT IN ('accepted','cancelled')) AS open_work_items,
           (SELECT COUNT(*) FROM pilot_work_items WHERE undertaking_id = ? AND status = 'blocked') AS blocked_work,
           (SELECT COUNT(*) FROM pilot_evidence WHERE undertaking_id = ?) AS evidence,
           (SELECT COUNT(*) FROM pilot_evidence WHERE undertaking_id = ? AND state = 'verified') AS verified_evidence,
           (SELECT COUNT(*) FROM pilot_evidence WHERE undertaking_id = ? AND state = 'submitted') AS pending_evidence`
      )
      .get(...Array(8).fill(row.id)) as {
      commitments: number;
      open_commitments: number;
      work_items: number;
      open_work_items: number;
      blocked_work: number;
      evidence: number;
      verified_evidence: number;
      pending_evidence: number;
    };
    return {
      id: row.id,
      code: row.code,
      title: row.title,
      description: row.description,
      domain: row.domain,
      lifecycle: row.lifecycle as UndertakingLifecycle,
      leadOrganisationId: row.lead_organisation_id,
      leadOrganisationName: row.lead_organisation_name ?? orgName(this.db, row.lead_organisation_id),
      parentUndertakingId: row.parent_undertaking_id ?? null,
      templateKey: row.template_key ?? null,
      expectedOutcome: row.expected_outcome,
      location: row.location,
      plannedStart: row.planned_start,
      plannedEnd: row.planned_end,
      budgetAmount: row.budget_amount,
      budgetCurrency: row.budget_currency,
      version: row.version,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      block: row.block_reason
        ? {
            reason: row.block_reason,
            workItemId: row.blocked_by_work_item_id,
            ownerPersonId: row.block_owner_person_id,
            ownerName: personName(this.db, row.block_owner_person_id),
            actionRequired: row.block_action_required,
            impact: row.block_impact,
          }
        : null,
      counts: {
        commitments: counts.commitments,
        openCommitments: counts.open_commitments,
        workItems: counts.work_items,
        openWorkItems: counts.open_work_items,
        blockedWork: counts.blocked_work,
        evidence: counts.evidence,
        verifiedEvidence: counts.verified_evidence,
        pendingEvidence: counts.pending_evidence,
      },
    };
  }

  getUndertaking(personId: string, undertakingId: string) {
    const access = this.requireUndertakingRead(personId, undertakingId);
    const row = this.db
      .prepare(
        `SELECT u.*, o.name AS lead_organisation_name FROM pilot_undertakings u
         JOIN pilot_organisations o ON o.id = u.lead_organisation_id WHERE u.id = ?`
      )
      .get(undertakingId) as UndertakingRow | undefined;
    if (!row) fail(404, 'NOT_FOUND', 'Undertaking not found.');

    const participants = this.db
      .prepare(
        `SELECT p.*, o.name AS org_name, o.code AS org_code, per.display_name
         FROM pilot_participants p
         JOIN pilot_organisations o ON o.id = p.organisation_id
         LEFT JOIN pilot_persons per ON per.id = p.person_id
         WHERE p.undertaking_id = ? AND p.status = 'active'
         ORDER BY CASE p.role WHEN 'lead' THEN 0 WHEN 'reviewer' THEN 1 WHEN 'contributor' THEN 2 ELSE 3 END, o.name`
      )
      .all(undertakingId) as Array<{
      id: string;
      organisation_id: string;
      person_id: string | null;
      role: string;
      created_at: string;
      org_name: string;
      org_code: string;
      display_name: string | null;
    }>;

    const commitments = this.db
      .prepare('SELECT * FROM pilot_commitments WHERE undertaking_id = ? ORDER BY created_at')
      .all(undertakingId) as CommitmentRow[];
    const workItems = this.db
      .prepare('SELECT * FROM pilot_work_items WHERE undertaking_id = ? ORDER BY created_at')
      .all(undertakingId) as WorkItemRow[];
    const dependencies = this.db
      .prepare(
        `SELECT d.work_item_id, d.depends_on_work_item_id FROM pilot_work_dependencies d
         JOIN pilot_work_items w ON w.id = d.work_item_id WHERE w.undertaking_id = ?`
      )
      .all(undertakingId) as Array<{ work_item_id: string; depends_on_work_item_id: string }>;
    const evidence = this.db
      .prepare('SELECT * FROM pilot_evidence WHERE undertaking_id = ? ORDER BY submitted_at DESC')
      .all(undertakingId) as EvidenceRow[];
    const events = this.db
      .prepare('SELECT * FROM pilot_activity_events WHERE undertaking_id = ? ORDER BY seq DESC LIMIT 200')
      .all(undertakingId) as EventRow[];

    const workViews = workItems.map((w) =>
      this.workItemView(w, dependencies.filter((d) => d.work_item_id === w.id).map((d) => d.depends_on_work_item_id), workItems)
    );
    const verifiedByCommitment = new Map<string, number>();
    for (const e of evidence) {
      if (e.state === 'verified' && e.commitment_id) {
        verifiedByCommitment.set(e.commitment_id, (verifiedByCommitment.get(e.commitment_id) ?? 0) + 1);
      }
    }
    const metrics = this.metricsFor(undertakingId, row);

    return {
      ...this.undertakingSummary(row),
      description: row.description,
      acceptanceConditions: row.acceptance_conditions,
      createdByPersonId: row.created_by_person_id,
      outcomeSummary: row.outcome_summary,
      completionException: row.completion_exception,
      activatedAt: row.activated_at,
      completedAt: row.completed_at,
      participants: participants.map((p) => ({
        id: p.id,
        organisationId: p.organisation_id,
        organisationName: p.org_name,
        organisationCode: p.org_code,
        personId: p.person_id,
        personName: p.display_name,
        role: p.role,
        createdAt: p.created_at,
      })),
      commitments: commitments.map((c) => ({
        id: c.id,
        code: c.code,
        title: c.title,
        description: c.description,
        deliverable: c.deliverable,
        quantity: c.quantity,
        unit: c.unit,
        dueDate: c.due_date,
        status: c.status as CommitmentState,
        committingOrganisationId: c.committing_organisation_id,
        committingOrganisationName: orgName(this.db, c.committing_organisation_id),
        committingPersonId: c.committing_person_id,
        committingPersonName: personName(this.db, c.committing_person_id),
        receivingOrganisationId: c.receiving_organisation_id,
        receivingOrganisationName: orgName(this.db, c.receiving_organisation_id),
        reviewerPersonId: c.reviewer_person_id,
        reviewerName: personName(this.db, c.reviewer_person_id),
        acceptanceCriteria: c.acceptance_criteria,
        evidenceRequired: c.evidence_required,
        verifiedEvidenceCount: verifiedByCommitment.get(c.id) ?? 0,
        overdue: c.due_date < new Date().toISOString().slice(0, 10) && !['fulfilled', 'withdrawn', 'failed'].includes(c.status),
        createdAt: c.created_at,
        updatedAt: c.updated_at,
      })),
      workItems: workViews,
      evidence: evidence.map((e) => ({
        id: e.id,
        code: e.code,
        workItemId: e.work_item_id,
        workItemTitle: workItems.find((w) => w.id === e.work_item_id)?.title ?? null,
        commitmentId: e.commitment_id,
        submittedByPersonId: e.submitted_by_person_id,
        submittedByName: personName(this.db, e.submitted_by_person_id),
        kind: e.kind,
        description: e.description,
        content: e.content,
        sha256: e.sha256,
        state: e.state as EvidenceState,
        version: e.version,
        supersedesEvidenceId: e.supersedes_evidence_id,
        reviewerPersonId: e.reviewer_person_id,
        reviewerName: personName(this.db, e.reviewer_person_id),
        reviewDecision: e.review_decision,
        reviewNotes: e.review_notes,
        submittedAt: e.submitted_at,
        reviewedAt: e.reviewed_at,
        canReview:
          access.canReview && e.state === 'submitted' && e.submitted_by_person_id !== personId,
      })),
      events: events.map((e) => ({
        seq: e.seq,
        id: e.id,
        eventType: e.event_type,
        subjectType: e.subject_type,
        subjectId: e.subject_id,
        summary: e.summary,
        actorPersonId: e.actor_person_id,
        actorName: personName(this.db, e.actor_person_id),
        organisationId: e.organisation_id,
        detail: parseJson<Record<string, unknown>>(e.detail_json, {}),
        createdAt: e.created_at,
      })),
      metrics,
      myPermissions: {
        canManage: access.canManage,
        canContribute: access.canContribute,
        canReview: access.canReview,
        canSubmitEvidence: access.canSubmitEvidence,
        participantRole: access.participantRole,
      },
      availableTransitions: this.availableTransitions(row, metrics),
    };
  }

  private availableTransitions(row: UndertakingRow, metrics: { commitmentFulfilmentPct: number }) {
    const facts = this.factsFor(row);
    const targets: UndertakingLifecycle[] =
      row.lifecycle === 'blocked'
        ? ['active', 'ready', 'forming', 'cancelled']
        : row.lifecycle === 'draft'
          ? ['forming', 'cancelled']
          : row.lifecycle === 'forming'
            ? ['ready', 'blocked', 'cancelled']
            : row.lifecycle === 'ready'
              ? ['active', 'forming', 'blocked', 'cancelled']
              : row.lifecycle === 'active'
                ? ['completed', 'blocked', 'cancelled']
                : row.lifecycle === 'completed'
                  ? ['archived']
                  : [];
    return targets.map((to) => {
      const check = checkUndertakingTransition(facts, to);
      return { to, allowed: check.ok, problems: check.problems, metricHint: metrics.commitmentFulfilmentPct };
    });
  }

  private factsFor(row: UndertakingRow): UndertakingFacts {
    const counts = this.db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM pilot_participants WHERE undertaking_id = ? AND status='active') AS participants,
          (SELECT COUNT(*) FROM pilot_commitments WHERE undertaking_id = ?) AS total_commitments,
          (SELECT COUNT(*) FROM pilot_commitments WHERE undertaking_id = ? AND status IN ('accepted','in_progress','fulfilled')) AS accepted_commitments,
          (SELECT COUNT(*) FROM pilot_commitments WHERE undertaking_id = ? AND status NOT IN ('fulfilled','withdrawn')) AS unsettled,
          (SELECT COUNT(*) FROM pilot_work_items WHERE undertaking_id = ?) AS work_items,
          (SELECT COUNT(*) FROM pilot_work_items WHERE undertaking_id = ? AND assignee_person_id IS NOT NULL) AS assigned,
          (SELECT COUNT(*) FROM pilot_work_items WHERE undertaking_id = ? AND status IN ('accepted','cancelled')) AS closed_work,
          (SELECT COUNT(*) FROM pilot_work_items WHERE undertaking_id = ? AND status='blocked') AS blocked_work`
      )
      .get(...Array(8).fill(row.id)) as {
      participants: number;
      total_commitments: number;
      accepted_commitments: number;
      unsettled: number;
      work_items: number;
      assigned: number;
      closed_work: number;
      blocked_work: number;
    };
    return {
      lifecycle: row.lifecycle as UndertakingLifecycle,
      title: row.title,
      description: row.description,
      domain: row.domain,
      expectedOutcome: row.expected_outcome,
      acceptanceConditions: row.acceptance_conditions,
      leadOrganisationId: row.lead_organisation_id,
      plannedStart: row.planned_start,
      plannedEnd: row.planned_end,
      participatingOrganisations: counts.participants,
      acceptedCommitments: counts.accepted_commitments,
      totalCommitments: counts.total_commitments,
      unsettledCommitments: counts.unsettled,
      workItems: counts.work_items,
      assignedWorkItems: counts.assigned,
      acceptedOrCancelledWorkItems: counts.closed_work,
      blockedWorkItems: counts.blocked_work,
    };
  }

  updateUndertaking(personId: string, undertakingId: string, input: Record<string, unknown>) {
    const access = this.requireUndertakingManage(personId, undertakingId);
    const row = this.db.prepare('SELECT * FROM pilot_undertakings WHERE id = ?').get(undertakingId) as UndertakingRow;
    if (isTerminalLifecycle(row.lifecycle as UndertakingLifecycle)) {
      fail(409, 'TERMINAL_STATE', 'Archived or cancelled undertakings cannot be edited.');
    }
    const expectedVersion = Number(input.version);
    if (!Number.isInteger(expectedVersion) || expectedVersion !== row.version) {
      fail(409, 'VERSION_CONFLICT', 'This undertaking changed since you loaded it. Reload and reapply your edit.');
    }
    const plannedStart = input.plannedStart === undefined ? row.planned_start : optionalDate(input.plannedStart, 'Planned start');
    const plannedEnd = input.plannedEnd === undefined ? row.planned_end : optionalDate(input.plannedEnd, 'Planned end');
    if (plannedStart && plannedEnd && plannedEnd < plannedStart) {
      fail(400, 'VALIDATION_ERROR', 'Planned end cannot precede planned start.');
    }
    const next = {
      title: input.title === undefined ? row.title : requireText(input.title, 'Title', 200),
      description: input.description === undefined ? row.description : optionalText(input.description, 'Description', 8000),
      domain: input.domain === undefined ? row.domain : requireText(input.domain, 'Domain', 60).toLowerCase(),
      expectedOutcome:
        input.expectedOutcome === undefined ? row.expected_outcome : optionalText(input.expectedOutcome, 'Expected outcome', 4000),
      acceptanceConditions:
        input.acceptanceConditions === undefined
          ? row.acceptance_conditions
          : optionalText(input.acceptanceConditions, 'Acceptance conditions', 4000),
      location: input.location === undefined ? row.location : optionalText(input.location, 'Location', 200),
      plannedStart,
      plannedEnd,
      budgetAmount: input.budgetAmount === undefined ? row.budget_amount : optionalNumber(input.budgetAmount, 'Budget amount'),
      budgetCurrency: input.budgetCurrency === undefined ? row.budget_currency : optionalText(input.budgetCurrency, 'Currency', 8),
      version: row.version + 1,
    };
    const result = this.db
      .prepare(
        `UPDATE pilot_undertakings SET title=?, description=?, domain=?, expected_outcome=?, acceptance_conditions=?,
         location=?, planned_start=?, planned_end=?, budget_amount=?, budget_currency=?, version=?, updated_at=?
         WHERE id=? AND version=?`
      )
      .run(
        next.title,
        next.description,
        next.domain,
        next.expectedOutcome,
        next.acceptanceConditions,
        next.location,
        next.plannedStart,
        next.plannedEnd,
        next.budgetAmount,
        next.budgetCurrency,
        next.version,
        nowIso(),
        undertakingId,
        expectedVersion
      );
    if (result.changes !== 1) fail(409, 'VERSION_CONFLICT', 'This undertaking changed since you loaded it.');
    this.appendEvent({
      undertakingId,
      organisationId: row.lead_organisation_id,
      actorPersonId: personId,
      eventType: 'undertaking.updated',
      subjectType: 'undertaking',
      subjectId: undertakingId,
      summary: 'Undertaking details updated.',
      detail: { version: next.version },
    });
    void access;
    return this.getUndertaking(personId, undertakingId);
  }

  transitionUndertaking(personId: string, undertakingId: string, input: Record<string, unknown>) {
    const access = this.requireUndertakingManage(personId, undertakingId);
    const row = this.db.prepare('SELECT * FROM pilot_undertakings WHERE id = ?').get(undertakingId) as UndertakingRow;
    const to = requireText(input.to, 'Target state', 30) as UndertakingLifecycle;
    const facts = this.factsFor(row);
    const check = checkUndertakingTransition(facts, to);
    const exception = optionalText(input.exceptionReason, 'Exception reason', 2000);
    if (!check.ok) {
      const closableWithException =
        to === 'completed' &&
        exception &&
        check.problems.every((p) => p.startsWith('Every work item') || p.includes('commitment(s) are not fulfilled'));
      if (!closableWithException) {
        fail(409, 'TRANSITION_BLOCKED', check.problems.join(' '));
      }
    }

    const now = nowIso();
    const updates: Record<string, unknown> = { lifecycle: to, updated_at: now, version: row.version + 1 };
    if (to === 'active' && !row.activated_at) updates.activated_at = now;
    if (to === 'completed') {
      updates.completed_at = now;
      updates.outcome_summary =
        optionalText(input.outcomeSummary, 'Outcome summary', 4000) ||
        `${row.title} completed. ${facts.acceptedCommitments} commitment(s) fulfilled against verified evidence.`;
      updates.completion_exception = exception || null;
    }
    if (to === 'archived') updates.archived_at = now;
    if (to === 'blocked') {
      const reason = requireText(input.reason, 'Block reason', 1000);
      const actionRequired = requireText(input.actionRequired, 'Action required', 1000);
      const impact = requireText(input.impact, 'Impact', 1000);
      const ownerPersonId = requireText(input.ownerPersonId, 'Block owner', 80);
      const workItemId = optionalText(input.workItemId, 'Blocking work item', 80) || null;
      const ownerIsParticipant = this.db
        .prepare(
          `SELECT 1 FROM pilot_participants p
           JOIN pilot_memberships m ON m.organisation_id = p.organisation_id
           WHERE p.undertaking_id = ? AND m.person_id = ? AND m.revoked_at IS NULL AND m.status='active' LIMIT 1`
        )
        .get(undertakingId, ownerPersonId);
      if (!ownerIsParticipant) fail(400, 'VALIDATION_ERROR', 'The block owner must be a participant in the undertaking.');
      if (workItemId) {
        const wi = this.db
          .prepare('SELECT id, status FROM pilot_work_items WHERE id = ? AND undertaking_id = ?')
          .get(workItemId, undertakingId) as { id: string; status: string } | undefined;
        if (!wi) fail(400, 'VALIDATION_ERROR', 'The blocking work item does not belong to this undertaking.');
        this.db.prepare("UPDATE pilot_work_items SET status='blocked', blocked_reason=?, updated_at=? WHERE id=?").run(
          reason,
          now,
          workItemId
        );
      }
      Object.assign(updates, {
        block_reason: reason,
        blocked_by_work_item_id: workItemId,
        block_owner_person_id: ownerPersonId,
        block_action_required: actionRequired,
        block_impact: impact,
        blocked_from: row.lifecycle === 'blocked' ? row.blocked_from : row.lifecycle,
      });
    }
    if (to !== 'blocked') {
      Object.assign(updates, {
        block_reason: null,
        blocked_by_work_item_id: null,
        block_owner_person_id: null,
        block_action_required: null,
        block_impact: null,
        blocked_from: null,
      });
    }
    if (to === 'cancelled') {
      updates.outcome_summary = optionalText(input.outcomeSummary, 'Cancellation reason', 4000) || 'Undertaking cancelled.';
    }

    const tx = this.db.transaction(() => {
      const keys = Object.keys(updates);
      const result = this.db
        .prepare(
          `UPDATE pilot_undertakings SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND version = ?`
        )
        .run(...keys.map((k) => updates[k]), undertakingId, row.version);
      if (result.changes !== 1) fail(409, 'VERSION_CONFLICT', 'This undertaking changed while you acted. Reload first.');
      this.appendEvent({
        undertakingId,
        organisationId: row.lead_organisation_id,
        actorPersonId: personId,
        eventType: to === 'blocked' ? 'undertaking.blocked' : `undertaking.${to}`,
        subjectType: 'undertaking',
        subjectId: undertakingId,
        summary: `Lifecycle ${row.lifecycle.toUpperCase()} → ${to.toUpperCase()}.`,
        detail: {
          from: row.lifecycle,
          to,
          reason: input.reason ?? null,
          actionRequired: input.actionRequired ?? null,
          impact: input.impact ?? null,
          ownerPersonId: input.ownerPersonId ?? null,
          exception: exception || null,
        },
      });
    });
    tx();
    void access;
    return this.getUndertaking(personId, undertakingId);
  }

  addParticipant(personId: string, undertakingId: string, input: Record<string, unknown>) {
    const access = this.requireUndertakingManage(personId, undertakingId);
    const organisationId = requireText(input.organisationId, 'Organisation', 80);
    const role = requireText(input.role, 'Participant role', 30);
    if (!isParticipantRole(role)) fail(400, 'VALIDATION_ERROR', 'Participant role must be lead, contributor, reviewer or observer.');
    const personTarget = optionalText(input.personId, 'Person', 80) || null;
    if (personTarget) {
      const member = this.activeMembership(personTarget, organisationId);
      if (!member) fail(400, 'VALIDATION_ERROR', 'That person is not an active member of the organisation.');
    }
    this.ensureParticipant(undertakingId, organisationId, personTarget, role as ParticipantRole);
    this.appendEvent({
      undertakingId,
      organisationId,
      actorPersonId: personId,
      eventType: 'participant.added',
      subjectType: 'participant',
      subjectId: `${organisationId}:${personTarget ?? '*'}`,
      summary: `${personTarget ? personName(this.db, personTarget) : orgName(this.db, organisationId)} joined as ${role}.`,
      detail: { role },
    });
    void access;
    return this.getUndertaking(personId, undertakingId);
  }

  private ensureParticipant(
    undertakingId: string,
    organisationId: string,
    personId: string | null,
    role: ParticipantRole
  ): void {
    const existing = this.db
      .prepare(
        `SELECT * FROM pilot_participants WHERE undertaking_id = ? AND organisation_id = ?
         AND ${personId ? 'person_id = ?' : 'person_id IS NULL'}`
      )
      .get(...(personId ? [undertakingId, organisationId, personId] : [undertakingId, organisationId])) as
      | { id: string; status: string; role: string }
      | undefined;
    if (existing) {
      if (existing.status !== 'active' || existing.role !== role) {
        this.db.prepare("UPDATE pilot_participants SET status='active', role=? WHERE id=?").run(role, existing.id);
      }
      return;
    }
    this.db
      .prepare(
        `INSERT INTO pilot_participants (id, undertaking_id, organisation_id, person_id, role, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?)`
      )
      .run(newId('par'), undertakingId, organisationId, personId, role, nowIso());
  }

  // =========================================================================
  // COMMITMENTS
  // =========================================================================

  createCommitment(personId: string, undertakingId: string, input: Record<string, unknown>) {
    const access = this.requireUndertakingRead(personId, undertakingId);
    const row = this.db.prepare('SELECT * FROM pilot_undertakings WHERE id = ?').get(undertakingId) as UndertakingRow;
    if (lifecycleBlocksNewWork(row.lifecycle as UndertakingLifecycle)) {
      fail(409, 'UNDERTAKING_CLOSED', 'New commitments cannot be added to a completed, archived or cancelled undertaking.');
    }
    if (!access.canContribute) fail(403, 'FORBIDDEN', 'You are not a participant in this undertaking.');
    const committingOrganisationId = optionalText(input.committingOrganisationId, 'Committing organisation', 80) ||
      access.organisationRoles[0]?.organisationId;
    if (!committingOrganisationId) fail(400, 'VALIDATION_ERROR', 'Committing organisation is required.');
    if (!access.organisationRoles.some((o) => o.organisationId === committingOrganisationId)) {
      fail(403, 'FORBIDDEN', 'You can only commit on behalf of an organisation you belong to.');
    }
    const receivingOrganisationId = optionalText(input.receivingOrganisationId, 'Receiving organisation', 80) || null;
    if (receivingOrganisationId) {
      const isParticipant = this.db
        .prepare("SELECT 1 FROM pilot_participants WHERE undertaking_id = ? AND organisation_id = ? AND status='active'")
        .get(undertakingId, receivingOrganisationId);
      if (!isParticipant) fail(400, 'VALIDATION_ERROR', 'The receiving organisation is not a participant.');
    }
    const reviewerPersonId = optionalText(input.reviewerPersonId, 'Reviewer', 80) || null;
    const dueDate = requireText(input.dueDate, 'Due date', 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !Number.isFinite(Date.parse(`${dueDate}T00:00:00Z`))) {
      fail(400, 'VALIDATION_ERROR', 'Due date must be a real date in YYYY-MM-DD form.');
    }
    const id = newId('com');
    const now = nowIso();
    const code = this.nextCode('COM', 'pilot_commitments');
    this.db
      .prepare(
        `INSERT INTO pilot_commitments
         (id, code, undertaking_id, title, description, deliverable, quantity, unit, due_date, status,
          committing_organisation_id, committing_person_id, receiving_organisation_id, reviewer_person_id,
          acceptance_criteria, evidence_required, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'proposed', ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        code,
        undertakingId,
        requireText(input.title, 'Title', 200),
        optionalText(input.description, 'Description', 4000),
        optionalText(input.deliverable, 'Deliverable', 2000),
        optionalNumber(input.quantity, 'Quantity'),
        optionalText(input.unit, 'Unit', 40),
        dueDate,
        committingOrganisationId,
        personId,
        receivingOrganisationId,
        reviewerPersonId,
        optionalText(input.acceptanceCriteria, 'Acceptance criteria', 2000),
        optionalText(input.evidenceRequired, 'Evidence required', 2000),
        now,
        now
      );
    this.appendEvent({
      undertakingId,
      organisationId: committingOrganisationId,
      actorPersonId: personId,
      eventType: 'commitment.proposed',
      subjectType: 'commitment',
      subjectId: id,
      summary: `${code} proposed: ${String(input.title)}.`,
      detail: { dueDate, receivingOrganisationId },
    });
    return { id, code, status: 'proposed', undertakingId, dueDate, createdAt: now };
  }

  transitionCommitment(personId: string, commitmentId: string, input: Record<string, unknown>) {
    const row = this.db.prepare('SELECT * FROM pilot_commitments WHERE id = ?').get(commitmentId) as
      | CommitmentRow
      | undefined;
    if (!row) fail(404, 'NOT_FOUND', 'Commitment not found.');
    const access = this.requireUndertakingRead(personId, row.undertaking_id);
    const to = requireText(input.to, 'Target state', 30) as CommitmentState;
    const myOrgs = access.organisationRoles.map((o) => o.organisationId);
    const isPromisor = myOrgs.includes(row.committing_organisation_id);
    const isPromisee = Boolean(row.receiving_organisation_id && myOrgs.includes(row.receiving_organisation_id));
    const orgRolesForPromisor = access.organisationRoles.filter((o) => o.organisationId === row.committing_organisation_id);
    const promisorCanAct =
      isPromisor && (access.canManage || orgRolesForPromisor.some((o) => o.role !== 'observer' && o.role !== 'reviewer'));

    if (to === 'accepted') {
      const allowed = access.canManage || (isPromisee && !isPromisor);
      if (!allowed) {
        fail(403, 'FORBIDDEN', 'Only the receiving organisation or the undertaking lead can accept a commitment.');
      }
    } else if (to === 'in_progress' || to === 'fulfilled' || to === 'withdrawn') {
      if (!promisorCanAct) fail(403, 'FORBIDDEN', 'Only the committing organisation can change this commitment.');
    } else if (to === 'failed') {
      if (!access.canManage && !access.canReview) {
        fail(403, 'FORBIDDEN', 'Only the undertaking lead or a reviewer can fail a commitment.');
      }
    }

    const verified = this.db
      .prepare("SELECT COUNT(*) AS c FROM pilot_evidence WHERE commitment_id = ? AND state = 'verified'")
      .get(commitmentId) as { c: number };
    const check = checkCommitmentTransition(row.status as CommitmentState, to, {
      verifiedEvidence: verified.c,
      dueDate: row.due_date,
    });
    if (!check.ok) fail(409, 'TRANSITION_BLOCKED', check.problems.join(' '));

    this.db
      .prepare('UPDATE pilot_commitments SET status = ?, updated_at = ? WHERE id = ? AND status = ?')
      .run(to, nowIso(), commitmentId, row.status);
    this.appendEvent({
      undertakingId: row.undertaking_id,
      organisationId: row.committing_organisation_id,
      actorPersonId: personId,
      eventType: `commitment.${to}`,
      subjectType: 'commitment',
      subjectId: commitmentId,
      summary: `${row.code} ${row.status.toUpperCase()} → ${to.toUpperCase()}.`,
      detail: { from: row.status, to },
    });
    return this.getUndertaking(personId, row.undertaking_id);
  }

  // =========================================================================
  // WORK ITEMS
  // =========================================================================

  createWorkItem(personId: string, undertakingId: string, input: Record<string, unknown>) {
    const access = this.requireUndertakingRead(personId, undertakingId);
    const row = this.db.prepare('SELECT * FROM pilot_undertakings WHERE id = ?').get(undertakingId) as UndertakingRow;
    if (lifecycleBlocksNewWork(row.lifecycle as UndertakingLifecycle)) {
      fail(409, 'UNDERTAKING_CLOSED', 'New work cannot be added to a completed, archived or cancelled undertaking.');
    }
    if (!access.canContribute) fail(403, 'FORBIDDEN', 'You are not a participant in this undertaking.');
    const commitmentId = optionalText(input.commitmentId, 'Commitment', 80) || null;
    if (commitmentId) {
      const c = this.db
        .prepare('SELECT id FROM pilot_commitments WHERE id = ? AND undertaking_id = ?')
        .get(commitmentId, undertakingId);
      if (!c) fail(400, 'VALIDATION_ERROR', 'Commitment does not belong to this undertaking.');
    }
    const ownerPersonId = optionalText(input.ownerPersonId, 'Owner', 80) || personId;
    const assigneePersonId = optionalText(input.assigneePersonId, 'Assignee', 80) || null;
    for (const person of [ownerPersonId, ...(assigneePersonId ? [assigneePersonId] : [])]) {
      if (!this.isParticipantPerson(undertakingId, person)) {
        fail(400, 'VALIDATION_ERROR', 'Work can only be owned or assigned to an undertaking participant.');
      }
    }
    const deps = Array.isArray(input.dependsOn) ? (input.dependsOn as unknown[]) : [];
    for (const dep of deps) {
      const depId = String(dep);
      const exists = this.db
        .prepare('SELECT id FROM pilot_work_items WHERE id = ? AND undertaking_id = ?')
        .get(depId, undertakingId);
      if (!exists) fail(400, 'VALIDATION_ERROR', 'A dependency does not belong to this undertaking.');
    }
    const id = newId('wrk');
    const now = nowIso();
    const code = this.nextCode('WRK', 'pilot_work_items');
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO pilot_work_items
           (id, code, undertaking_id, commitment_id, title, description, owner_person_id, assignee_person_id,
            priority, due_date, status, acceptance_criteria, created_by_person_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?, ?)`
        )
        .run(
          id,
          code,
          undertakingId,
          commitmentId,
          requireText(input.title, 'Title', 200),
          optionalText(input.description, 'Description', 4000),
          ownerPersonId,
          assigneePersonId,
          optionalText(input.priority, 'Priority', 20) || 'medium',
          optionalDate(input.dueDate, 'Due date'),
          optionalText(input.acceptanceCriteria, 'Acceptance criteria', 2000),
          personId,
          now,
          now
        );
      for (const dep of deps) {
        this.db
          .prepare(
            'INSERT INTO pilot_work_dependencies (id, work_item_id, depends_on_work_item_id, created_at) VALUES (?, ?, ?, ?)'
          )
          .run(newId('dep'), id, String(dep), now);
      }
      this.assertNoDependencyCycle(undertakingId);
      this.appendEvent({
        undertakingId,
        organisationId: row.lead_organisation_id,
        actorPersonId: personId,
        eventType: 'work.created',
        subjectType: 'work_item',
        subjectId: id,
        summary: `${code} created: ${String(input.title)}.`,
        detail: { assigneePersonId, commitmentId, dependsOn: deps.map(String) },
      });
    });
    tx();
    return { id, code, status: 'todo', undertakingId, createdAt: now };
  }

  updateWorkItem(personId: string, workItemId: string, input: Record<string, unknown>) {
    const row = this.db.prepare('SELECT * FROM pilot_work_items WHERE id = ?').get(workItemId) as WorkItemRow | undefined;
    if (!row) fail(404, 'NOT_FOUND', 'Work item not found.');
    const access = this.requireUndertakingRead(personId, row.undertaking_id);
    const isOwnerOrAssignee = row.owner_person_id === personId || row.assignee_person_id === personId;
    if (!access.canManage && !isOwnerOrAssignee) {
      fail(403, 'FORBIDDEN', 'Only the lead, owner or assignee can update this work item.');
    }
    if (['accepted', 'cancelled'].includes(row.status)) {
      fail(409, 'TERMINAL_STATE', 'Closed work items cannot be edited.');
    }
    const expectedVersion = input.version === undefined ? null : Number(input.version);
    const assignee = input.assigneePersonId === undefined
      ? row.assignee_person_id
      : optionalText(input.assigneePersonId, 'Assignee', 80) || null;
    if (assignee && !this.isParticipantPerson(row.undertaking_id, assignee)) {
      fail(400, 'VALIDATION_ERROR', 'The assignee must be an undertaking participant.');
    }
    if (assignee && assignee !== row.owner_person_id && assignee !== personId && !access.canManage) {
      fail(403, 'FORBIDDEN', 'Only the undertaking lead can assign work to another person.');
    }
    this.db
      .prepare(
        `UPDATE pilot_work_items SET title=?, description=?, assignee_person_id=?, priority=?, due_date=?,
         acceptance_criteria=?, updated_at=? WHERE id=?`
      )
      .run(
        input.title === undefined ? row.title : requireText(input.title, 'Title', 200),
        input.description === undefined ? row.description : optionalText(input.description, 'Description', 4000),
        assignee,
        input.priority === undefined ? row.priority : optionalText(input.priority, 'Priority', 20),
        input.dueDate === undefined ? row.due_date : optionalDate(input.dueDate, 'Due date'),
        input.acceptanceCriteria === undefined
          ? row.acceptance_criteria
          : optionalText(input.acceptanceCriteria, 'Acceptance criteria', 2000),
        nowIso(),
        workItemId
      );
    this.appendEvent({
      undertakingId: row.undertaking_id,
      organisationId: null,
      actorPersonId: personId,
      eventType: 'work.updated',
      subjectType: 'work_item',
      subjectId: workItemId,
      summary: `${row.code} updated.`,
      detail: { version: expectedVersion, assigneePersonId: assignee },
    });
    return this.getUndertaking(personId, row.undertaking_id);
  }

  transitionWorkItem(personId: string, workItemId: string, input: Record<string, unknown>) {
    const row = this.db.prepare('SELECT * FROM pilot_work_items WHERE id = ?').get(workItemId) as WorkItemRow | undefined;
    if (!row) fail(404, 'NOT_FOUND', 'Work item not found.');
    const access = this.requireUndertakingRead(personId, row.undertaking_id);
    const isOwnerOrAssignee = row.owner_person_id === personId || row.assignee_person_id === personId;
    if (!access.canManage && !isOwnerOrAssignee) {
      fail(403, 'FORBIDDEN', 'Only the lead, owner or assignee can advance this work item.');
    }
    const to = requireText(input.to, 'Target state', 30) as WorkItemState;
    if (to === 'accepted' && row.assignee_person_id === personId && !access.canManage) {
      fail(403, 'SOD_SELF_ACCEPT', 'The assignee cannot accept their own work. A lead or reviewer must accept it.');
    }
    if (to === 'accepted' && !access.canManage && !access.canReview) {
      fail(403, 'FORBIDDEN', 'Only the lead or a reviewer can accept work.');
    }
    const unresolved = this.db
      .prepare(
        `SELECT COUNT(*) AS c FROM pilot_work_dependencies d
         JOIN pilot_work_items w ON w.id = d.depends_on_work_item_id
         WHERE d.work_item_id = ? AND w.status NOT IN ('accepted','cancelled')`
      )
      .get(workItemId) as { c: number };
    const blockedReason = optionalText(input.reason, 'Reason', 1000);
    const check = checkWorkTransition(row.status as WorkItemState, to, {
      unresolvedDependencies: unresolved.c,
      blockedReason,
    });
    if (!check.ok) fail(409, 'TRANSITION_BLOCKED', check.problems.join(' '));
    this.db
      .prepare('UPDATE pilot_work_items SET status = ?, blocked_reason = ?, updated_at = ? WHERE id = ? AND status = ?')
      .run(to, to === 'blocked' ? blockedReason : null, nowIso(), workItemId, row.status);
    this.appendEvent({
      undertakingId: row.undertaking_id,
      organisationId: null,
      actorPersonId: personId,
      eventType: `work.${to}`,
      subjectType: 'work_item',
      subjectId: workItemId,
      summary: `${row.code} ${row.status.toUpperCase()} → ${to.toUpperCase()}.`,
      detail: { from: row.status, to, reason: blockedReason || null },
    });
    return this.getUndertaking(personId, row.undertaking_id);
  }

  addWorkDependency(personId: string, workItemId: string, dependsOnWorkItemId: string) {
    const row = this.db.prepare('SELECT * FROM pilot_work_items WHERE id = ?').get(workItemId) as WorkItemRow | undefined;
    if (!row) fail(404, 'NOT_FOUND', 'Work item not found.');
    const access = this.requireUndertakingManage(personId, row.undertaking_id);
    const dep = this.db.prepare('SELECT * FROM pilot_work_items WHERE id = ?').get(dependsOnWorkItemId) as
      | WorkItemRow
      | undefined;
    if (!dep || dep.undertaking_id !== row.undertaking_id) {
      fail(400, 'VALIDATION_ERROR', 'Dependency must be a work item in the same undertaking.');
    }
    if (workItemId === dependsOnWorkItemId) fail(400, 'VALIDATION_ERROR', 'A work item cannot depend on itself.');
    try {
      this.db
        .prepare(
          'INSERT INTO pilot_work_dependencies (id, work_item_id, depends_on_work_item_id, created_at) VALUES (?, ?, ?, ?)'
        )
        .run(newId('dep'), workItemId, dependsOnWorkItemId, nowIso());
    } catch {
      fail(409, 'DUPLICATE', 'That dependency already exists.');
    }
    this.assertNoDependencyCycle(row.undertaking_id);
    this.appendEvent({
      undertakingId: row.undertaking_id,
      organisationId: null,
      actorPersonId: personId,
      eventType: 'work.dependency_added',
      subjectType: 'work_item',
      subjectId: workItemId,
      summary: `${row.code} now depends on ${dep.code}.`,
      detail: { dependsOnWorkItemId },
    });
    void access;
    return this.getUndertaking(personId, row.undertaking_id);
  }

  private assertNoDependencyCycle(undertakingId: string): void {
    const edges = this.db
      .prepare(
        `SELECT d.work_item_id, d.depends_on_work_item_id FROM pilot_work_dependencies d
         JOIN pilot_work_items w ON w.id = d.work_item_id WHERE w.undertaking_id = ?`
      )
      .all(undertakingId) as Array<{ work_item_id: string; depends_on_work_item_id: string }>;
    const adjacency = new Map<string, string[]>();
    for (const e of edges) {
      const list = adjacency.get(e.work_item_id) ?? [];
      list.push(e.depends_on_work_item_id);
      adjacency.set(e.work_item_id, list);
    }
    const state = new Map<string, number>();
    const visit = (node: string): void => {
      if (state.get(node) === 1) fail(409, 'DEPENDENCY_CYCLE', 'That dependency would create a cycle.');
      if (state.get(node) === 2) return;
      state.set(node, 1);
      for (const next of adjacency.get(node) ?? []) visit(next);
      state.set(node, 2);
    };
    for (const node of adjacency.keys()) visit(node);
  }

  private isParticipantPerson(undertakingId: string, personId: string): boolean {
    return Boolean(
      this.db
        .prepare(
          `SELECT 1 FROM pilot_participants p
           JOIN pilot_memberships m ON m.organisation_id = p.organisation_id
           WHERE p.undertaking_id = ? AND m.person_id = ? AND m.revoked_at IS NULL AND m.status='active'
             AND p.status='active'
           UNION
           SELECT 1 FROM pilot_participants p
           WHERE p.undertaking_id = ? AND p.person_id = ? AND p.status='active'`
        )
        .get(undertakingId, personId, undertakingId, personId)
    );
  }

  private workItemView(row: WorkItemRow, dependsOn: string[], all: WorkItemRow[]) {
    const deps = dependsOn.map((id) => {
      const dep = all.find((w) => w.id === id);
      return {
        id,
        code: dep?.code ?? id,
        title: dep?.title ?? 'Unknown work item',
        status: dep?.status ?? 'unknown',
        satisfied: Boolean(dep && ['accepted', 'cancelled'].includes(dep.status)),
      };
    });
    const openDeps = deps.filter((d) => !d.satisfied);
    return {
      id: row.id,
      code: row.code,
      commitmentId: row.commitment_id,
      title: row.title,
      description: row.description,
      ownerPersonId: row.owner_person_id,
      ownerName: personName(this.db, row.owner_person_id),
      assigneePersonId: row.assignee_person_id,
      assigneeName: personName(this.db, row.assignee_person_id),
      priority: row.priority,
      dueDate: row.due_date,
      status: row.status as WorkItemState,
      acceptanceCriteria: row.acceptance_criteria,
      blockedReason: row.blocked_reason,
      dependencies: deps,
      blockedByDependency: openDeps.length > 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  // =========================================================================
  // EVIDENCE
  // =========================================================================

  submitEvidence(personId: string, undertakingId: string, input: Record<string, unknown>) {
    const access = this.requireUndertakingRead(personId, undertakingId);
    if (!access.canSubmitEvidence) fail(403, 'FORBIDDEN', 'You cannot submit evidence for this undertaking.');
    const workItemId = optionalText(input.workItemId, 'Work item', 80) || null;
    const commitmentId = optionalText(input.commitmentId, 'Commitment', 80) || null;
    if (!workItemId && !commitmentId) {
      fail(400, 'VALIDATION_ERROR', 'Evidence must reference a work item or a commitment.');
    }
    if (workItemId) {
      const wi = this.db
        .prepare('SELECT id, assignee_person_id FROM pilot_work_items WHERE id = ? AND undertaking_id = ?')
        .get(workItemId, undertakingId) as { id: string; assignee_person_id: string | null } | undefined;
      if (!wi) fail(400, 'VALIDATION_ERROR', 'Work item does not belong to this undertaking.');
    }
    if (commitmentId) {
      const c = this.db
        .prepare('SELECT id FROM pilot_commitments WHERE id = ? AND undertaking_id = ?')
        .get(commitmentId, undertakingId);
      if (!c) fail(400, 'VALIDATION_ERROR', 'Commitment does not belong to this undertaking.');
    }
    const kind = optionalText(input.kind, 'Evidence type', 40) || 'document';
    if (!(EVIDENCE_KINDS as readonly string[]).includes(kind)) {
      fail(400, 'VALIDATION_ERROR', `Evidence type must be one of ${EVIDENCE_KINDS.join(', ')}.`);
    }
    const description = requireText(input.description, 'Evidence description', 4000);
    const content = optionalText(input.content, 'Evidence content', 20000);
    const submittedAt = nowIso();
    const digestInput = `${kind}|${description}|${content}|${personId}|${submittedAt}`;
    const digest = createHash('sha256').update(digestInput).digest('hex');

    // Re-submission for the same subject supersedes the previous verified
    // record explicitly, preserving the original instead of overwriting it.
    const prior = workItemId
      ? this.db
          .prepare(
            `SELECT * FROM pilot_evidence WHERE undertaking_id = ? AND work_item_id = ? AND state IN ('verified','submitted')
             ORDER BY submitted_at DESC LIMIT 1`
          )
          .get(undertakingId, workItemId)
      : this.db
          .prepare(
            `SELECT * FROM pilot_evidence WHERE undertaking_id = ? AND commitment_id = ? AND state IN ('verified','submitted')
             ORDER BY submitted_at DESC LIMIT 1`
          )
          .get(undertakingId, commitmentId);
    const id = newId('evd');
    const code = this.nextCode('EVD', 'pilot_evidence');
    const priorVersion = workItemId
      ? (this.db.prepare('SELECT COUNT(*) AS c FROM pilot_evidence WHERE work_item_id = ?').get(workItemId) as { c: number }).c
      : (this.db.prepare('SELECT COUNT(*) AS c FROM pilot_evidence WHERE commitment_id = ?').get(commitmentId) as { c: number }).c;
    const version = priorVersion + 1;
    const tx = this.db.transaction(() => {
      if (prior) {
        this.db.prepare("UPDATE pilot_evidence SET state='superseded' WHERE id = ?").run((prior as EvidenceRow).id);
      }
      this.db
        .prepare(
          `INSERT INTO pilot_evidence
           (id, code, undertaking_id, work_item_id, commitment_id, submitted_by_person_id, kind, description,
            content, sha256, state, version, supersedes_evidence_id, submitted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?, ?)`
        )
        .run(
          id,
          code,
          undertakingId,
          workItemId,
          commitmentId,
          personId,
          kind,
          description,
          content,
          digest,
          version,
          prior ? (prior as EvidenceRow).id : null,
          submittedAt
        );
      this.appendEvent({
        undertakingId,
        organisationId: null,
        actorPersonId: personId,
        eventType: 'evidence.submitted',
        subjectType: 'evidence',
        subjectId: id,
        summary: `${code} submitted (v${version}) for ${workItemId ? 'work item' : 'commitment'}.`,
        detail: { workItemId, commitmentId, sha256: digest, supersedes: prior ? (prior as EvidenceRow).id : null },
      });
    });
    tx();
    return { id, code, state: 'submitted', version, sha256: digest, undertakingId, submittedAt };
  }

  reviewEvidence(personId: string, evidenceId: string, input: Record<string, unknown>) {
    const row = this.db.prepare('SELECT * FROM pilot_evidence WHERE id = ?').get(evidenceId) as EvidenceRow | undefined;
    if (!row) fail(404, 'NOT_FOUND', 'Evidence not found.');
    const access = this.requireUndertakingRead(personId, row.undertaking_id);
    if (row.submitted_by_person_id === personId) {
      fail(403, 'SOD_SELF_REVIEW', 'The submitter cannot review their own evidence.');
    }
    if (!access.canReview) fail(403, 'FORBIDDEN', 'You are not authorised to review evidence in this undertaking.');
    const decisionRaw = requireText(input.decision, 'Decision', 20);
    if (decisionRaw !== 'verified' && decisionRaw !== 'rejected') {
      fail(400, 'VALIDATION_ERROR', 'Decision must be verified or rejected.');
    }
    const notes = optionalText(input.notes, 'Review notes', 4000);
    if (decisionRaw === 'rejected' && !notes) fail(400, 'VALIDATION_ERROR', 'A rejection needs a reason.');
    const check = checkEvidenceReview(
      { state: row.state, submittedByPersonId: row.submitted_by_person_id },
      personId,
      decisionRaw
    );
    if (!check.ok) fail(409, 'REVIEW_BLOCKED', check.problems.join(' '));
    const now = nowIso();
    this.db
      .prepare(
        `UPDATE pilot_evidence SET state=?, reviewer_person_id=?, review_decision=?, review_notes=?, reviewed_at=?
         WHERE id=? AND state='submitted'`
      )
      .run(decisionRaw, personId, decisionRaw, notes, now, evidenceId);
    this.appendEvent({
      undertakingId: row.undertaking_id,
      organisationId: null,
      actorPersonId: personId,
      eventType: `evidence.${decisionRaw}`,
      subjectType: 'evidence',
      subjectId: evidenceId,
      summary: `${row.code} ${decisionRaw} by ${personName(this.db, personId)}.`,
      detail: { decision: decisionRaw, notes, sha256: row.sha256 },
    });
    if (decisionRaw === 'verified' && row.work_item_id) {
      const wi = this.db.prepare('SELECT status FROM pilot_work_items WHERE id = ?').get(row.work_item_id) as
        | { status: string }
        | undefined;
      if (wi && wi.status === 'in_progress') {
        // Evidence submission is a signal to the assignee, not an automatic
        // acceptance: the work still belongs to its owner.
      }
    }
    return this.getUndertaking(personId, row.undertaking_id);
  }

  // =========================================================================
  // METRICS, QUEUE, INTELLIGENCE, RECORDS
  // =========================================================================

  metricsFor(undertakingId: string, row?: UndertakingRow) {
    const u = row ?? (this.db.prepare('SELECT * FROM pilot_undertakings WHERE id = ?').get(undertakingId) as UndertakingRow);
    const counts = this.db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM pilot_commitments WHERE undertaking_id = ?) AS commitments_total,
          (SELECT COUNT(*) FROM pilot_commitments WHERE undertaking_id = ? AND status='fulfilled') AS commitments_fulfilled,
          (SELECT COUNT(*) FROM pilot_commitments WHERE undertaking_id = ? AND status='failed') AS commitments_failed,
          (SELECT COUNT(*) FROM pilot_commitments WHERE undertaking_id = ? AND status NOT IN ('fulfilled','withdrawn','failed')) AS commitments_open,
          (SELECT COUNT(*) FROM pilot_work_items WHERE undertaking_id = ?) AS work_total,
          (SELECT COUNT(*) FROM pilot_work_items WHERE undertaking_id = ? AND status='accepted') AS work_accepted,
          (SELECT COUNT(*) FROM pilot_work_items WHERE undertaking_id = ? AND status='blocked') AS work_blocked,
          (SELECT COUNT(*) FROM pilot_evidence WHERE undertaking_id = ?) AS evidence_total,
          (SELECT COUNT(*) FROM pilot_evidence WHERE undertaking_id = ? AND state='verified') AS evidence_verified,
          (SELECT COUNT(*) FROM pilot_evidence WHERE undertaking_id = ? AND state='rejected') AS evidence_rejected,
          (SELECT COUNT(*) FROM pilot_evidence WHERE undertaking_id = ? AND state='submitted') AS evidence_pending,
          (SELECT COUNT(*) FROM pilot_participants WHERE undertaking_id = ? AND status='active') AS orgs,
          (SELECT COUNT(*) FROM pilot_commitments WHERE undertaking_id = ? AND status IN ('accepted','in_progress') AND due_date < ?) AS overdue`
      )
      .get(
        ...Array(13).fill(undertakingId),
        new Date().toISOString().slice(0, 10)
      ) as {
      commitments_total: number;
      commitments_fulfilled: number;
      commitments_failed: number;
      commitments_open: number;
      work_total: number;
      work_accepted: number;
      work_blocked: number;
      evidence_total: number;
      evidence_verified: number;
      evidence_rejected: number;
      evidence_pending: number;
      orgs: number;
      overdue: number;
    };
    return {
      commitmentsTotal: counts.commitments_total,
      commitmentsFulfilled: counts.commitments_fulfilled,
      commitmentsFailed: counts.commitments_failed,
      commitmentsOpen: counts.commitments_open,
      commitmentFulfilmentPct: ratioPercent(counts.commitments_fulfilled, counts.commitments_total),
      workItemsTotal: counts.work_total,
      workItemsAccepted: counts.work_accepted,
      workItemsBlocked: counts.work_blocked,
      evidenceSubmitted: counts.evidence_total,
      evidenceVerified: counts.evidence_verified,
      evidenceRejected: counts.evidence_rejected,
      evidencePending: counts.evidence_pending,
      participantOrganisations: counts.orgs,
      cycleTimeDays: daysBetween(u.activated_at, u.completed_at),
      overdueCommitments: counts.overdue,
      measuredAt: nowIso(),
    };
  }

  todayQueue(personId: string) {
    const visible = this.listUndertakings(personId);
    const items: Array<{
      id: string;
      kind: string;
      title: string;
      detail: string;
      undertakingId: string;
      undertakingCode: string;
      dueDate: string | null;
      severity: 'critical' | 'attention' | 'info';
      action: string;
    }> = [];
    for (const u of visible) {
      const access = this.undertakingAccess(personId, u.id);
      if (u.lifecycle === 'blocked' && (access.canManage || u.block?.ownerPersonId === personId)) {
        items.push({
          id: `block:${u.id}`,
          kind: 'blocked_undertaking',
          title: `${u.code} is blocked`,
          detail: u.block?.reason ?? 'Blocked',
          undertakingId: u.id,
          undertakingCode: u.code,
          dueDate: null,
          severity: 'critical',
          action: u.block?.actionRequired || 'Resolve the blocking dependency',
        });
      }
      if (u.lifecycle === 'ready' && access.canManage) {
        items.push({
          id: `activate:${u.id}`,
          kind: 'ready_to_activate',
          title: `${u.code} is ready to activate`,
          detail: 'Prerequisites are satisfied; work can begin.',
          undertakingId: u.id,
          undertakingCode: u.code,
          dueDate: null,
          severity: 'attention',
          action: 'Activate undertaking',
        });
      }
      const commitments = this.db
        .prepare(
          `SELECT * FROM pilot_commitments WHERE undertaking_id = ?
           AND status IN ('accepted','in_progress','proposed')`
        )
        .all(u.id) as CommitmentRow[];
      for (const c of commitments) {
        const mine = access.organisationRoles.some((o) => o.organisationId === c.committing_organisation_id);
        if (c.status === 'proposed' && (access.canManage || (mine && access.canContribute))) {
          items.push({
            id: `com:${c.id}`,
            kind: 'commitment_awaiting_binding',
            title: `${c.code} awaits acceptance`,
            detail: c.title,
            undertakingId: u.id,
            undertakingCode: u.code,
            dueDate: c.due_date,
            severity: 'attention',
            action: 'Accept the commitment or withdraw it',
          });
        } else if (c.status !== 'proposed' && c.due_date < new Date().toISOString().slice(0, 10)) {
          items.push({
            id: `due:${c.id}`,
            kind: 'commitment_overdue',
            title: `${c.code} is overdue`,
            detail: `${c.title} · due ${c.due_date}`,
            undertakingId: u.id,
            undertakingCode: u.code,
            dueDate: c.due_date,
            severity: 'critical',
            action: mine ? 'Deliver or record why it failed' : 'Review with the committing organisation',
          });
        }
      }
      const work = this.db
        .prepare(
          `SELECT * FROM pilot_work_items WHERE undertaking_id = ?
           AND status NOT IN ('accepted','cancelled') AND (assignee_person_id = ? OR owner_person_id = ?)`
        )
        .all(u.id, personId, personId) as WorkItemRow[];
      for (const w of work) {
        items.push({
          id: `work:${w.id}`,
          kind: w.status === 'blocked' ? 'work_blocked' : 'work_assigned',
          title: `${w.code} · ${w.title}`,
          detail: w.status === 'blocked' ? w.blocked_reason ?? 'Blocked' : `Status ${w.status}`,
          undertakingId: u.id,
          undertakingCode: u.code,
          dueDate: w.due_date,
          severity: w.status === 'blocked' ? 'critical' : 'info',
          action: w.status === 'blocked' ? 'Resolve the block' : 'Advance the work item',
        });
      }
      if (access.canReview) {
        const pending = this.db
          .prepare(
            `SELECT * FROM pilot_evidence WHERE undertaking_id = ? AND state='submitted' AND submitted_by_person_id != ?`
          )
          .all(u.id, personId) as EvidenceRow[];
        for (const e of pending) {
          items.push({
            id: `evd:${e.id}`,
            kind: 'evidence_awaiting_review',
            title: `${e.code} awaiting review`,
            detail: e.description,
            undertakingId: u.id,
            undertakingCode: u.code,
            dueDate: null,
            severity: 'attention',
            action: 'Verify or reject with a reason',
          });
        }
      }
    }
    const order = { critical: 0, attention: 1, info: 2 };
    return items.sort((a, b) => order[a.severity] - order[b.severity]);
  }

  intelligenceSummary(personId: string) {
    const undertakings = this.listUndertakings(personId);
    const byLifecycle: Record<string, number> = {};
    const byDomain: Record<string, number> = {};
    let commitments = 0;
    let fulfilled = 0;
    let evidence = 0;
    let verified = 0;
    let blocked = 0;
    let cycleSum = 0;
    let cycleCount = 0;
    for (const u of undertakings) {
      byLifecycle[u.lifecycle] = (byLifecycle[u.lifecycle] ?? 0) + 1;
      byDomain[u.domain] = (byDomain[u.domain] ?? 0) + 1;
      commitments += u.counts.commitments;
      evidence += u.counts.evidence;
      verified += u.counts.verifiedEvidence;
      blocked += u.counts.blockedWork;
      const m = this.metricsFor(u.id);
      fulfilled += m.commitmentsFulfilled;
      if (m.cycleTimeDays !== null) {
        cycleSum += m.cycleTimeDays;
        cycleCount += 1;
      }
    }
    return {
      undertakingsTotal: undertakings.length,
      byLifecycle,
      byDomain,
      commitmentsTotal: commitments,
      commitmentsFulfilled: fulfilled,
      commitmentFulfilmentPct: ratioPercent(fulfilled, commitments),
      evidenceTotal: evidence,
      evidenceVerified: verified,
      evidenceVerificationPct: ratioPercent(verified, evidence),
      blockedWorkItems: blocked,
      averageCycleTimeDays: cycleCount ? Math.round((cycleSum / cycleCount) * 10) / 10 : null,
      measuredFromRecords: true,
      measuredAt: nowIso(),
    };
  }

  listEvents(personId: string, undertakingId?: string, limit = 100) {
    if (undertakingId) {
      this.requireUndertakingRead(personId, undertakingId);
      const rows = this.db
        .prepare('SELECT * FROM pilot_activity_events WHERE undertaking_id = ? ORDER BY seq DESC LIMIT ?')
        .all(undertakingId, Math.min(limit, 500)) as EventRow[];
      return rows.map((e) => this.eventView(e));
    }
    const orgIds = this.membershipsFor(personId).map((m) => m.organisationId);
    if (!orgIds.length) return [];
    const placeholders = orgIds.map(() => '?').join(',');
    const rows = this.db
      .prepare(
        `SELECT * FROM pilot_activity_events WHERE organisation_id IN (${placeholders})
         ORDER BY seq DESC LIMIT ?`
      )
      .all(...orgIds, Math.min(limit, 500)) as EventRow[];
    return rows.map((e) => this.eventView(e));
  }

  private eventView(e: EventRow) {
    return {
      seq: e.seq,
      id: e.id,
      undertakingId: e.undertaking_id,
      organisationId: e.organisation_id,
      eventType: e.event_type,
      subjectType: e.subject_type,
      subjectId: e.subject_id,
      summary: e.summary,
      actorPersonId: e.actor_person_id,
      actorName: personName(this.db, e.actor_person_id),
      detail: parseJson<Record<string, unknown>>(e.detail_json, {}),
      createdAt: e.created_at,
    };
  }

  listKnowledge(personId: string, organisationId?: string) {
    const orgIds = this.membershipsFor(personId).map((m) => m.organisationId);
    if (!orgIds.length) return [];
    const target = organisationId ?? orgIds[0];
    if (!orgIds.includes(target)) fail(403, 'FORBIDDEN', 'You are not a member of that organisation.');
    const rows = this.db
      .prepare('SELECT * FROM pilot_knowledge WHERE organisation_id = ? ORDER BY created_at DESC')
      .all(target) as Array<{
      id: string;
      code: string;
      undertaking_id: string | null;
      organisation_id: string;
      kind: string;
      title: string;
      summary: string;
      body: string;
      tags: string;
      created_by_person_id: string;
      status: string;
      created_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      undertakingId: r.undertaking_id,
      organisationId: r.organisation_id,
      kind: r.kind,
      title: r.title,
      summary: r.summary,
      body: r.body,
      tags: r.tags ? r.tags.split(',') : [],
      createdByPersonId: r.created_by_person_id,
      authorName: personName(this.db, r.created_by_person_id),
      status: r.status,
      createdAt: r.created_at,
    }));
  }

  createKnowledge(personId: string, input: Record<string, unknown>) {
    const organisationId = requireText(input.organisationId, 'Organisation', 80);
    this.requireMember(personId, organisationId);
    const id = newId('kno');
    const now = nowIso();
    const kind = optionalText(input.kind, 'Kind', 40) || 'method';
    this.db
      .prepare(
        `INSERT INTO pilot_knowledge
         (id, code, undertaking_id, organisation_id, kind, title, summary, body, tags, created_by_person_id, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`
      )
      .run(
        id,
        this.nextCode('KNO', 'pilot_knowledge'),
        optionalText(input.undertakingId, 'Undertaking', 80) || null,
        organisationId,
        kind,
        requireText(input.title, 'Title', 200),
        optionalText(input.summary, 'Summary', 2000),
        optionalText(input.body, 'Body', 20000),
        Array.isArray(input.tags) ? (input.tags as unknown[]).map(String).join(',') : optionalText(input.tags, 'Tags', 500),
        personId,
        now
      );
    this.appendEvent({
      undertakingId: optionalText(input.undertakingId, 'Undertaking', 80) || null,
      organisationId,
      actorPersonId: personId,
      eventType: 'knowledge.created',
      subjectType: 'knowledge',
      subjectId: id,
      summary: `Knowledge record created: ${String(input.title)}.`,
    });
    return this.listKnowledge(personId, organisationId);
  }

  createAsset(personId: string, organisationId: string, input: Record<string, unknown>) {
    this.requireMember(personId, organisationId);
    const id = newId('ast');
    this.db
      .prepare(
        `INSERT INTO pilot_assets
         (id, code, organisation_id, name, asset_type, location, availability, condition, permitted_use, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        this.nextCode('AST', 'pilot_assets'),
        organisationId,
        requireText(input.name, 'Asset name', 200),
        requireText(input.assetType, 'Asset type', 60),
        optionalText(input.location, 'Location', 200),
        optionalText(input.availability, 'Availability', 40) || 'available',
        optionalText(input.condition, 'Condition', 40) || 'operational',
        optionalText(input.permittedUse, 'Permitted use', 1000),
        nowIso()
      );
    this.appendEvent({
      undertakingId: null,
      organisationId,
      actorPersonId: personId,
      eventType: 'asset.registered',
      subjectType: 'asset',
      subjectId: id,
      summary: `Asset registered: ${String(input.name)}.`,
    });
    return this.getOrganisation(personId, organisationId);
  }

  /**
   * Bind a registered tool to a specific undertaking. An asset carries one
   * active reservation at a time: double-booking is refused rather than
   * silently collapsed, because two crews cannot use one machine.
   */
  allocateAsset(personId: string, organisationId: string, assetId: string, input: Record<string, unknown>) {
    const membership = this.requireMember(personId, organisationId);
    if (membership.role === 'observer') {
      fail(403, 'FORBIDDEN', 'Observers cannot reserve assets.');
    }
    const asset = this.db
      .prepare('SELECT id, code, name FROM pilot_assets WHERE id = ? AND organisation_id = ?')
      .get(assetId, organisationId) as { id: string; code: string; name: string } | undefined;
    if (!asset) fail(404, 'NOT_FOUND', 'Asset not found in this organisation.');

    const undertakingId = requireText(input.undertakingId, 'Undertaking', 80);
    const access = this.requireUndertakingRead(personId, undertakingId);
    if (!access.canContribute) fail(403, 'FORBIDDEN', 'You are not a participant in this undertaking.');
    if (!access.organisationRoles.some((o) => o.organisationId === organisationId)) {
      fail(403, 'FORBIDDEN', 'This asset belongs to an organisation outside the undertaking.');
    }

    const clash = this.db
      .prepare("SELECT id FROM pilot_asset_allocations WHERE asset_id = ? AND status = 'reserved'")
      .get(assetId) as { id: string } | undefined;
    if (clash) fail(409, 'ASSET_RESERVED', `${asset.name} already has an active reservation.`);

    const fromDate = optionalDate(input.fromDate, 'From date') ?? nowIso().slice(0, 10);
    const toDate =
      optionalDate(input.toDate, 'To date') ?? new Date(Date.parse(`${fromDate}T00:00:00Z`) + 7 * 86400000).toISOString().slice(0, 10);
    if (toDate < fromDate) fail(400, 'VALIDATION_ERROR', 'Reservation end cannot precede its start.');

    const id = newId('alc');
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO pilot_asset_allocations
           (id, asset_id, undertaking_id, allocated_by_person_id, from_date, to_date, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'reserved', ?)`
        )
        .run(id, assetId, undertakingId, personId, fromDate, toDate, nowIso());
      this.db.prepare("UPDATE pilot_assets SET availability = 'allocated' WHERE id = ?").run(assetId);
      this.appendEvent({
        undertakingId,
        organisationId,
        actorPersonId: personId,
        eventType: 'asset.allocated',
        subjectType: 'asset',
        subjectId: assetId,
        summary: `${asset.name} reserved for this undertaking (${fromDate} → ${toDate}).`,
        detail: { allocationId: id, fromDate, toDate },
      });
    });
    tx();
    return this.getOrganisation(personId, organisationId);
  }

  // =========================================================================
  // HELPERS
  // =========================================================================

  private nextCode(prefix: string, table: string): string {
    const year = new Date().getUTCFullYear();
    const like = `${prefix}-${year}-%`;
    const row = this.db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE code LIKE ?`).get(like) as { c: number };
    let n = row.c + 1;
    for (let attempt = 0; attempt < 1000; attempt += 1) {
      const candidate = `${prefix}-${year}-${String(n).padStart(4, '0')}`;
      const exists = this.db.prepare(`SELECT 1 FROM ${table} WHERE code = ?`).get(candidate);
      if (!exists) return candidate;
      n += 1;
    }
    return `${prefix}-${year}-${randomUUID().slice(0, 8).toUpperCase()}`;
  }

  appendEvent(input: {
    undertakingId: string | null;
    organisationId: string | null;
    actorPersonId: string | null;
    eventType: string;
    subjectType: string;
    subjectId: string;
    summary: string;
    detail?: Record<string, unknown>;
  }): void {
    this.db
      .prepare(
        `INSERT INTO pilot_activity_events
         (id, undertaking_id, organisation_id, actor_person_id, event_type, subject_type, subject_id, summary, detail_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        newId('evt'),
        input.undertakingId,
        input.organisationId,
        input.actorPersonId,
        input.eventType,
        input.subjectType,
        input.subjectId,
        input.summary,
        JSON.stringify(input.detail ?? {}),
        nowIso()
      );
  }
}

export { EVIDENCE_STATES };

type CommunityTab = 'opportunities' | 'people' | 'knowledge';

/**
 * Session-scoped community discovery. Returns only records the session actor is
 * authorised to see, derived from their active organisation memberships.
 * Each record carries its own evidence label; the response is not blanket-labelled.
 * Shipped labelled PROTOTYPE: this is a discovery surface, not a verified record system.
 */
export function communityFeed(db: Db, personId: string, tab: CommunityTab) {
  const orgs = (
    db
      .prepare(
        `SELECT o.id, o.name, o.code, o.kind, m.role
         FROM pilot_memberships m
         JOIN pilot_organisations o ON o.id = m.organisation_id
         WHERE m.person_id = ? AND m.revoked_at IS NULL AND m.status = 'active'
         ORDER BY o.name`
      )
      .all(personId) as Array<{ id: string; name: string; code: string; kind: string; role: string }>
  );
  if (!orgs.length) return { evidenceLabel: 'PROTOTYPE', tab, items: [] };

  const orgIds = orgs.map((o) => o.id);
  const orgNames = new Map(orgs.map((o) => [o.id, o.name]));
  const placeholders = orgIds.map(() => '?').join(',');

  if (tab === 'opportunities') {
    // Undertakings the actor's organisations lead or participate in,
    // currently in forming / ready / active lifecycle — the open work.
    const rows = db
      .prepare(
        `SELECT u.id, u.code, u.title, u.domain, u.lifecycle, u.lead_organisation_id,
                u.planned_start, u.planned_end, u.expected_outcome
         FROM pilot_undertakings u
         WHERE u.lead_organisation_id IN (${placeholders})
            OR u.id IN (
                 SELECT undertaking_id FROM pilot_participants
                 WHERE organisation_id IN (${placeholders}) AND status = 'active'
               )
         AND u.lifecycle IN ('forming', 'ready', 'active', 'blocked')
         ORDER BY CASE u.lifecycle
           WHEN 'blocked' THEN 0 WHEN 'active' THEN 1 WHEN 'ready' THEN 2 WHEN 'forming' THEN 3 ELSE 4 END,
           u.updated_at DESC
         LIMIT 50`
      )
      .all(...orgIds, ...orgIds) as Array<{
      id: string; code: string; title: string; domain: string; lifecycle: string;
      lead_organisation_id: string; planned_start: string | null; planned_end: string | null;
      expected_outcome: string;
    }>;
    return {
      evidenceLabel: 'PROTOTYPE',
      tab,
      items: rows.map((r) => ({
        id: r.id,
        code: r.code,
        title: r.title,
        domain: r.domain,
        lifecycle: r.lifecycle,
        leadOrganisation: orgNames.get(r.lead_organisation_id) ?? r.lead_organisation_id,
        plannedStart: r.planned_start,
        plannedEnd: r.planned_end,
        expectedOutcome: r.expected_outcome,
      })),
    };
  }

  if (tab === 'people') {
    // People across the actor's organisations, with their role and capability
    // inferred from their memberships. No external directory is consulted.
    const rows = db
      .prepare(
        `SELECT p.id, p.display_name, p.email, m.role, m.status,
                o.name AS org_name, o.code AS org_code
         FROM pilot_memberships m
         JOIN pilot_persons p ON p.id = m.person_id
         JOIN pilot_organisations o ON o.id = m.organisation_id
         WHERE m.organisation_id IN (${placeholders}) AND m.revoked_at IS NULL AND m.status = 'active'
         ORDER BY o.name, p.display_name
         LIMIT 100`
      )
      .all(...orgIds) as Array<{
      id: string; display_name: string; email: string; role: string;
      status: string; org_name: string; org_code: string;
    }>;
    return {
      evidenceLabel: 'PROTOTYPE',
      tab,
      items: rows.map((r) => ({
        personId: r.id,
        name: r.display_name,
        email: r.email,
        role: r.role,
        organisation: r.org_name,
        organisationCode: r.org_code,
      })),
    };
  }

  // knowledge
  const rows = db
    .prepare(
      `SELECT k.id, k.code, k.kind, k.title, k.summary, k.tags, k.status, k.created_at,
              o.name AS org_name
       FROM pilot_knowledge k
       JOIN pilot_organisations o ON o.id = k.organisation_id
       WHERE k.organisation_id IN (${placeholders})
       ORDER BY k.created_at DESC
       LIMIT 50`
    )
    .all(...orgIds) as Array<{
    id: string; code: string; kind: string; title: string; summary: string;
    tags: string; status: string; created_at: string; org_name: string;
  }>;
  return {
    evidenceLabel: 'PROTOTYPE',
    tab,
    items: rows.map((r) => ({
      id: r.id,
      code: r.code,
      kind: r.kind,
      title: r.title,
      summary: r.summary,
      tags: r.tags ? r.tags.split(',') : [],
      status: r.status,
      organisation: r.org_name,
      createdAt: r.created_at,
    })),
  };
}

/**
 * Bounded community graph. `totals` count the whole authorised scope; the returned
 * slice is capped per organisation so the browser receives a layout-sized graph
 * rather than an unbounded network. Selection is deterministic (newest first), and
 * every node is derived from the same membership scope as `communityFeed`.
 */
export function communityGraph(db: Db, personId: string, options: { maxNodes?: number } = {}) {
  const requested = Number.isFinite(options.maxNodes) ? Number(options.maxNodes) : 240;
  const maxNodes = Math.min(Math.max(Math.trunc(requested), 40), 800);

  const orgs = db
    .prepare(
      `SELECT o.id, o.name, o.code, o.kind
       FROM pilot_memberships m
       JOIN pilot_organisations o ON o.id = m.organisation_id
       WHERE m.person_id = ? AND m.revoked_at IS NULL AND m.status = 'active'
       ORDER BY o.name`
    )
    .all(personId) as Array<{ id: string; name: string; code: string; kind: string }>;

  if (!orgs.length) {
    return {
      evidenceLabel: 'PROTOTYPE' as const,
      nodes: [],
      edges: [],
      totals: { organisations: 0, people: 0, undertakings: 0, knowledge: 0, returned: 0, truncated: false },
      caps: { perOrganisation: 0, maxNodes },
    };
  }

  const orgIds = orgs.map((o) => o.id);
  const placeholders = orgIds.map(() => '?').join(',');
  const countOf = (sql: string): number =>
    ((db.prepare(sql).get(...orgIds) as { c: number } | undefined)?.c ?? 0);

  const totals = {
    organisations: orgs.length,
    people: countOf(
      `SELECT COUNT(DISTINCT person_id) AS c FROM pilot_memberships
       WHERE organisation_id IN (${placeholders}) AND revoked_at IS NULL AND status = 'active'`
    ),
    undertakings: countOf(
      `SELECT COUNT(*) AS c FROM pilot_undertakings WHERE lead_organisation_id IN (${placeholders})`
    ),
    knowledge: countOf(`SELECT COUNT(*) AS c FROM pilot_knowledge WHERE organisation_id IN (${placeholders})`),
  };

  // Budget: organisations + up to three entity kinds per organisation.
  const perOrganisation = Math.max(4, Math.floor((maxNodes - orgs.length) / (orgs.length * 3)));

  const nodes: Array<{ id: string; kind: string; label: string; sublabel: string }> = [];
  const edges: Array<{ id: string; source: string; target: string; kind: string }> = [];
  let people = 0;
  let undertakings = 0;
  let knowledge = 0;

  for (const org of orgs) {
    const orgNodeId = `org:${org.id}`;
    nodes.push({
      id: orgNodeId,
      kind: 'organisation',
      label: org.name,
      sublabel: `${org.code} · ${org.kind.replace(/_/g, ' ')}`,
    });

    const memberRows = db
      .prepare(
        `SELECT p.id, p.display_name, m.role
         FROM pilot_memberships m
         JOIN pilot_persons p ON p.id = m.person_id
         WHERE m.organisation_id = ? AND m.revoked_at IS NULL AND m.status = 'active'
         ORDER BY m.role, p.display_name
         LIMIT ?`
      )
      .all(org.id, perOrganisation) as Array<{ id: string; display_name: string; role: string }>;
    for (const row of memberRows) {
      const id = `per:${row.id}`;
      nodes.push({
        id,
        kind: 'person',
        label: row.display_name,
        sublabel: `${row.role.replace(/_/g, ' ')} · ${org.code}`,
      });
      edges.push({ id: `e:${id}:${orgNodeId}`, source: id, target: orgNodeId, kind: 'member' });
      people += 1;
    }

    const undertakingRows = db
      .prepare(
        `SELECT id, code, title, lifecycle, domain
         FROM pilot_undertakings
         WHERE lead_organisation_id = ?
         ORDER BY updated_at DESC
         LIMIT ?`
      )
      .all(org.id, perOrganisation) as Array<{
      id: string;
      code: string;
      title: string;
      lifecycle: string;
      domain: string;
    }>;
    for (const row of undertakingRows) {
      const id = `und:${row.id}`;
      nodes.push({
        id,
        kind: 'undertaking',
        label: row.title,
        sublabel: `${row.code} · ${row.lifecycle} · ${row.domain}`,
      });
      edges.push({ id: `e:${id}:${orgNodeId}`, source: id, target: orgNodeId, kind: 'leads' });
      undertakings += 1;
    }

    const knowledgeRows = db
      .prepare(
        `SELECT id, code, title, kind, status
         FROM pilot_knowledge
         WHERE organisation_id = ?
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(org.id, perOrganisation) as Array<{
      id: string;
      code: string;
      title: string;
      kind: string;
      status: string;
    }>;
    for (const row of knowledgeRows) {
      const id = `kno:${row.id}`;
      nodes.push({
        id,
        kind: 'knowledge',
        label: row.title,
        sublabel: `${row.code} · ${row.kind} · ${row.status}`,
      });
      edges.push({ id: `e:${id}:${orgNodeId}`, source: id, target: orgNodeId, kind: 'holds' });
      knowledge += 1;
    }
  }

  return {
    evidenceLabel: 'PROTOTYPE' as const,
    nodes,
    edges,
    totals: {
      ...totals,
      returned: nodes.length,
      truncated: people < totals.people || undertakings < totals.undertakings || knowledge < totals.knowledge,
    },
    caps: { perOrganisation, maxNodes },
  };
}
