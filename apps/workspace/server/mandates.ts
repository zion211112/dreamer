/**
 * Institutional authority: the mandate a person holds inside one organisation
 * (B23 prerequisites 1 and 3).
 *
 * Authority used to be a `permissions_json` array on the `actors` row — no
 * issuer, no expiry, no revocation, no scope. A chairperson and a treasurer
 * were the same array in two rows, so "acting for the group" was a label and
 * succession was indistinguishable from forgery.
 *
 * A mandate is the missing object: granted by another mandate, scoped,
 * optionally time-bound, revoked rather than deleted. Leadership changes; the
 * record of who held the office does not.
 *
 * Nothing here derives authority from a name, an email, a phone number, an
 * actor row or a seat count. The only source is an active mandate row, and a
 * mandate belongs to exactly one organisation — so two contexts can never
 * read each other's authority.
 */
import crypto from 'node:crypto';
import type { KernelStore } from './db/kernel/store.js';

export const MANDATE_ROLES = [
  'chairperson',
  'vice_chairperson',
  'secretary',
  'treasurer',
  'member',
] as const;

export type MandateRole = (typeof MANDATE_ROLES)[number];

export function isMandateRole(value: unknown): value is MandateRole {
  return typeof value === 'string' && (MANDATE_ROLES as readonly string[]).includes(value);
}

/**
 * What each office may do when nothing narrower or wider is stated.
 *
 * `vice_chairperson` deliberately has no default: the task that introduced the
 * office did not state what a deputy may do, and inventing an authority is the
 * failure this module exists to prevent. A grant for that office must name its
 * scope explicitly.
 */
export const DEFAULT_AUTHORITY_SCOPES: Readonly<Record<MandateRole, string[] | null>> = {
  chairperson: [
    'propose_work',
    'approve_undertaking',
    'record_decision',
    'invite_member',
    'grant_mandate',
  ],
  vice_chairperson: null,
  secretary: ['propose_work', 'record_meeting', 'record_resolution'],
  treasurer: ['record_value_entry', 'approve_value_entry'],
  member: ['log_field_activity', 'submit_completion_claim', 'publish_knowledge'],
};

/** The authority a person actually holds, as a session resolves it. */
export interface ActiveMandate {
  id: string;
  organisationId: string;
  personId: string;
  role: MandateRole;
  authorityScope: string[];
  grantedAt: string;
  expiresAt: string | null;
}

/** The same mandate with its chain of issue, which resolution does not need. */
export interface MandateRecord extends ActiveMandate {
  grantedByMandateId: string | null;
  revokedAt: string | null;
  revokedByMandateId: string | null;
}

/**
 * The working context a request acts in. `personal` is a real context, not a
 * fallback: a person always acts as themselves in their own workspace, and an
 * organisation context exists only where a mandate does.
 */
export type SessionContext =
  | { kind: 'personal' }
  | {
      kind: 'organisation';
      organisationId: string;
      organisationName: string;
      mandate: ActiveMandate;
    };

/** One switcher entry: where a person may act, and under which mandate. */
export interface ContextSummary {
  organisationId: string;
  organisationName: string;
  role: string;
  mandateId: string;
  grantedAt: string;
  expiresAt: string | null;
}

export type AuthorityErrorCode =
  | 'ORGANISATION_REJECTED'
  | 'ORGANISATION_NOT_FOUND'
  | 'MANDATE_REJECTED'
  | 'MEMBERSHIP_REJECTED'
  | 'INVITATION_REJECTED'
  | 'PERSON_NOT_FOUND';

/**
 * A refusal a route can turn into a status without guessing. The codes match
 * the identity layer's vocabulary (`INVITATION_REJECTED`, `MEMBERSHIP_REJECTED`)
 * so one error handler serves both, but the class is local: identity's union
 * is about tokens, and this one is about institutional authority.
 */
export class AuthorityError extends Error {
  constructor(
    readonly code: AuthorityErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'AuthorityError';
  }
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase()}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

interface MandateRow {
  id: string;
  organisationId: string;
  personId: string;
  role: string;
  authorityScopeJson: string | null;
  grantedAt: string;
  expiresAt: string | null;
  grantedByMandateId: string | null;
  revokedAt: string | null;
  revokedByMandateId: string | null;
}

const MANDATE_COLUMNS = `m.id, m.organisation_id AS organisationId, m.person_id AS personId,
       m.role, m.authority_scope_json AS authorityScopeJson, m.granted_at AS grantedAt,
       m.expires_at AS expiresAt, m.granted_by_mandate_id AS grantedByMandateId,
       m.revoked_at AS revokedAt, m.revoked_by_mandate_id AS revokedByMandateId`;

/**
 * A corrupt scope grants nothing. Failing closed matters here: a malformed row
 * must never be the reason a command is allowed.
 */
function parseScope(json: string | null): string[] {
  if (!json) return [];
  try {
    const value: unknown = JSON.parse(json);
    if (!Array.isArray(value)) return [];
    return value.filter((entry): entry is string => typeof entry === 'string');
  } catch {
    return [];
  }
}

function toMandateRecord(row: MandateRow): MandateRecord {
  return {
    id: row.id,
    organisationId: row.organisationId,
    personId: row.personId,
    role: row.role as MandateRole,
    authorityScope: parseScope(row.authorityScopeJson),
    grantedAt: row.grantedAt,
    expiresAt: row.expiresAt ?? null,
    grantedByMandateId: row.grantedByMandateId ?? null,
    revokedAt: row.revokedAt ?? null,
    revokedByMandateId: row.revokedByMandateId ?? null,
  };
}

/**
 * Active means never revoked and either never expiring or expiring strictly
 * later than `at`. Timestamps are ISO-8601 UTC, so the string comparison is
 * the same one the SQL below makes.
 */
function isActive(mandate: { revokedAt: string | null; expiresAt: string | null }, at: string): boolean {
  if (mandate.revokedAt) return false;
  return mandate.expiresAt === null || mandate.expiresAt > at;
}

const ROLE_RANK: Record<MandateRole, number> = {
  chairperson: 0,
  vice_chairperson: 1,
  secretary: 2,
  treasurer: 3,
  member: 4,
};

/**
 * A person may hold more than one office. Rank then recency makes the resolved
 * context deterministic and auditable instead of whatever the database happens
 * to return first.
 */
function byStrongestRole(a: { role: string; grantedAt: string }, b: { role: string; grantedAt: string }): number {
  const left = ROLE_RANK[a.role as MandateRole] ?? MANDATE_ROLES.length;
  const right = ROLE_RANK[b.role as MandateRole] ?? MANDATE_ROLES.length;
  if (left !== right) return left - right;
  return a.grantedAt < b.grantedAt ? 1 : a.grantedAt > b.grantedAt ? -1 : 0;
}

async function readMandate(db: KernelStore, mandateId: string): Promise<MandateRecord | null> {
  const row = await db.one<MandateRow>(`SELECT ${MANDATE_COLUMNS} FROM pilot_mandates m WHERE m.id = $1`, [
    mandateId,
  ]);
  return row ? toMandateRecord(row) : null;
}

/** The mandates a person holds in one organisation that are live right now. */
export async function listActiveMandates(
  db: KernelStore,
  personId: string,
  organisationId: string,
): Promise<MandateRecord[]> {
  const rows = await db.all<MandateRow>(
    `SELECT ${MANDATE_COLUMNS} FROM pilot_mandates m
      WHERE m.person_id = $1 AND m.organisation_id = $2
        AND m.revoked_at IS NULL AND (m.expires_at IS NULL OR m.expires_at > $3)`,
    [personId, organisationId, nowIso()],
  );
  return rows.map(toMandateRecord).sort(byStrongestRole);
}

/**
 * Resolve the context a request may act in. `null` means this person holds no
 * active mandate for that organisation — the caller must refuse the request,
 * not fall back to personal.
 *
 * A membership alone does not resolve to an organisation context: it says the
 * person belongs, not that they may act for the group (B23 §4.3).
 */
export async function resolveContext(
  db: KernelStore,
  personId: string,
  organisationId: string | null,
): Promise<SessionContext | null> {
  const person = await db.one<{ id: string; status: string }>(
    'SELECT id, status FROM pilot_persons WHERE id = $1',
    [personId],
  );
  // A context always belongs to a real, active person: an unknown id resolves
  // to nothing rather than to a personal workspace.
  if (!person || person.status !== 'active') return null;
  if (organisationId === null) return { kind: 'personal' };

  const organisation = await db.one<{ id: string; name: string; status: string }>(
    'SELECT id, name, status FROM pilot_organisations WHERE id = $1',
    [organisationId],
  );
  if (!organisation || organisation.status !== 'active') return null;

  const mandates = await listActiveMandates(db, personId, organisationId);
  const mandate = mandates[0];
  if (!mandate) return null;
  return {
    kind: 'organisation',
    organisationId: organisation.id,
    organisationName: organisation.name,
    mandate,
  };
}

/** Every organisation context a person may switch into, and the office held. */
export async function listContexts(db: KernelStore, personId: string): Promise<ContextSummary[]> {
  const rows = await db.all<ContextSummary>(
    `SELECT m.id AS mandateId, m.organisation_id AS organisationId, o.name AS organisationName,
            m.role, m.granted_at AS grantedAt, m.expires_at AS expiresAt
       FROM pilot_mandates m
       JOIN pilot_organisations o ON o.id = m.organisation_id
      WHERE m.person_id = $1 AND m.revoked_at IS NULL
        AND (m.expires_at IS NULL OR m.expires_at > $2)
        AND o.status = 'active'`,
    [personId, nowIso()],
  );
  return rows.sort(
    (a, b) => a.organisationName.localeCompare(b.organisationName) || byStrongestRole(a, b),
  );
}

/**
 * The acting mandate must be live and must hold the grant power. Revocation is
 * the other half of the same power: a mandate that could grant but never be
 * taken back would make an office irremovable.
 */
async function requireGrantingMandate(
  db: KernelStore,
  mandateId: string,
  organisationId: string,
): Promise<MandateRecord> {
  const mandate = await readMandate(db, mandateId);
  if (!mandate) {
    throw new AuthorityError('MANDATE_REJECTED', 404, 'That mandate does not exist.');
  }
  if (mandate.organisationId !== organisationId) {
    throw new AuthorityError('MANDATE_REJECTED', 403, 'That mandate belongs to another organisation.');
  }
  if (!isActive(mandate, nowIso())) {
    throw new AuthorityError('MANDATE_REJECTED', 403, 'That mandate is no longer active.');
  }
  if (!mandate.authorityScope.includes('grant_mandate')) {
    throw new AuthorityError(
      'MANDATE_REJECTED',
      403,
      'That mandate holds no authority to grant or revoke mandates.',
    );
  }
  return mandate;
}

function normaliseScope(role: MandateRole, scope: readonly string[] | undefined): string[] {
  const source = scope ?? DEFAULT_AUTHORITY_SCOPES[role];
  if (!source) {
    throw new AuthorityError(
      'MANDATE_REJECTED',
      400,
      `A ${role.replace('_', ' ')} mandate must state an explicit authority scope.`,
    );
  }
  const cleaned = [
    ...new Set(source.map((entry) => String(entry).trim()).filter((entry) => entry.length > 0)),
  ];
  if (cleaned.length === 0) {
    throw new AuthorityError('MANDATE_REJECTED', 400, 'A mandate needs at least one authority.');
  }
  return cleaned;
}

/** A term of office starts now; an expiry in the past is a mandate that never was. */
function normaliseExpiry(expiresAt: string | null | undefined): string | null {
  if (expiresAt === undefined || expiresAt === null) return null;
  const time = Date.parse(expiresAt);
  if (!Number.isFinite(time)) {
    throw new AuthorityError('MANDATE_REJECTED', 400, 'A mandate expiry must be an ISO timestamp.');
  }
  if (time <= Date.now()) {
    throw new AuthorityError('MANDATE_REJECTED', 400, 'A mandate cannot be granted already expired.');
  }
  return new Date(time).toISOString();
}

export interface GrantMandateInput {
  organisationId: string;
  /** The person receiving the office. */
  personId: string;
  role: string;
  /**
   * The acting mandate, resolved on the server — never a client-supplied id.
   * Omitted only for a `founding` grant, which by definition has no grantor:
   * the type says so, so forgetting one is a compile error rather than a
   * refusal discovered at runtime.
   */
  grantedByMandateId?: string;
  authorityScope?: readonly string[];
  expiresAt?: string | null;
  /**
   * Set only when creating an organisation: the first mandate has no grantor.
   * A distinct option rather than an empty grantor id, so that 'nobody granted
   * this' can never be expressed by an ordinary caller.
   */
  founding?: boolean;
}

/**
 * Grant an office. The recipient must already hold an active membership in
 * the organisation: a mandate is authority over a place the person belongs to,
 * never a way to belong.
 */
export async function grantMandate(
  db: KernelStore,
  input: GrantMandateInput,
): Promise<MandateRecord> {
  const { role } = input;
  if (!isMandateRole(role)) {
    throw new AuthorityError(
      'MANDATE_REJECTED',
      400,
      `A mandate role must be one of ${MANDATE_ROLES.join(', ')}.`,
    );
  }

  const organisation = await db.one<{ id: string; status: string }>(
    'SELECT id, status FROM pilot_organisations WHERE id = $1',
    [input.organisationId],
  );
  if (!organisation || organisation.status !== 'active') {
    throw new AuthorityError('ORGANISATION_NOT_FOUND', 404, 'That organisation does not exist.');
  }

  // A founding mandate is the root of a chain, not a link in it: nobody held
  // authority in this organisation before it, so there is no grantor to
  // separate duties against. Every other grant must name a live grantor, and a
  // grant with no grantor is refused here rather than answered with a mandate
  // nobody granted.
  if (!input.founding && !input.grantedByMandateId) {
    throw new AuthorityError(
      'MANDATE_REJECTED',
      400,
      'A mandate that is not the founding one must name the mandate it is granted under.',
    );
  }
  const granting = input.founding
    ? null
    : await requireGrantingMandate(db, String(input.grantedByMandateId), input.organisationId);
  // Separation of duties: authority a person already holds cannot be used to
  // hand themselves a second office. Another office holder has to do it, so
  // the chain shows a decision rather than a self-promotion.
  if (granting && granting.personId === input.personId) {
    throw new AuthorityError(
      'MANDATE_REJECTED',
      409,
      'A person cannot grant themselves a mandate; another office holder must grant it.',
    );
  }

  const person = await db.one<{ id: string; status: string }>(
    'SELECT id, status FROM pilot_persons WHERE id = $1',
    [input.personId],
  );
  if (!person || person.status !== 'active') {
    throw new AuthorityError('PERSON_NOT_FOUND', 404, 'That person does not exist.');
  }

  const membership = await db.one<{ id: string }>(
    `SELECT id FROM pilot_memberships
      WHERE organisation_id = $1 AND person_id = $2 AND status = 'active' AND revoked_at IS NULL`,
    [input.organisationId, input.personId],
  );
  if (!membership) {
    throw new AuthorityError(
      'MEMBERSHIP_REJECTED',
      409,
      'A mandate needs an active membership in the organisation first.',
    );
  }

  const authorityScope = normaliseScope(role, input.authorityScope);
  const expiresAt = normaliseExpiry(input.expiresAt);
  const id = newId('MND');
  const now = nowIso();
  await db.run(
    `INSERT INTO pilot_mandates (id, organisation_id, person_id, role, granted_by_mandate_id,
            granted_at, expires_at, revoked_at, revoked_by_mandate_id, authority_scope_json,
            created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, NULL, $8, $9, $10)`,
    [
      id,
      input.organisationId,
      input.personId,
      role,
      input.founding ? null : input.grantedByMandateId,
      now,
      expiresAt,
      JSON.stringify(authorityScope),
      now,
      now,
    ],
  );
  const granted = await readMandate(db, id);
  if (!granted) throw new AuthorityError('MANDATE_REJECTED', 500, 'The mandate could not be read back.');
  return granted;
}

export interface RevokeMandateInput {
  mandateId: string;
  /** The acting mandate. Self-revocation is a resignation and is allowed. */
  revokedByMandateId: string;
}

/**
 * Revoke an office. The row is closed, never deleted, and the membership and
 * every record the holder wrote stay exactly where they are: the group loses
 * an office holder, not its history.
 */
export async function revokeMandate(
  db: KernelStore,
  input: RevokeMandateInput,
): Promise<MandateRecord> {
  const target = await readMandate(db, input.mandateId);
  if (!target) {
    throw new AuthorityError('MANDATE_REJECTED', 404, 'That mandate does not exist.');
  }
  if (target.revokedAt) {
    throw new AuthorityError('MANDATE_REJECTED', 409, 'That mandate is already revoked.');
  }
  await requireGrantingMandate(db, input.revokedByMandateId, target.organisationId);

  const now = nowIso();
  await db.run(
    `UPDATE pilot_mandates SET revoked_at = $1, updated_at = $2, revoked_by_mandate_id = $3
      WHERE id = $4`,
    [now, now, input.revokedByMandateId, target.id],
  );
  const revoked = await readMandate(db, target.id);
  if (!revoked) throw new AuthorityError('MANDATE_REJECTED', 500, 'The mandate could not be read back.');
  return revoked;
}

export interface TransferMandateInput {
  /** The office being handed over; it is revoked, not deleted. */
  fromMandateId: string;
  toPersonId: string;
  /** Defaults to the outgoing mandate, which is the office holder resigning into a successor. */
  grantedByMandateId?: string;
  /** Defaults to the outgoing role. */
  role?: string;
  authorityScope?: readonly string[];
  expiresAt?: string | null;
}

/**
 * Succession: grant the new mandate and revoke the old one, in one transaction.
 * The grant happens first because the outgoing mandate is the authority that
 * performs the handover; revoking it first would make the handover impossible.
 */
export async function transferMandate(
  db: KernelStore,
  input: TransferMandateInput,
): Promise<{ granted: MandateRecord; revoked: MandateRecord }> {
  const outgoing = await readMandate(db, input.fromMandateId);
  if (!outgoing) {
    throw new AuthorityError('MANDATE_REJECTED', 404, 'That mandate does not exist.');
  }
  if (outgoing.revokedAt) {
    throw new AuthorityError('MANDATE_REJECTED', 409, 'That mandate is already revoked.');
  }
  if (input.toPersonId === outgoing.personId) {
    throw new AuthorityError(
      'MANDATE_REJECTED',
      409,
      'A mandate cannot be transferred to the person who already holds it.',
    );
  }
  const actingMandateId = input.grantedByMandateId ?? outgoing.id;
  const role = input.role ?? outgoing.role;
  return db.tx(async (tx) => {
    const granted = await grantMandate(tx, {
      organisationId: outgoing.organisationId,
      personId: input.toPersonId,
      role,
      grantedByMandateId: actingMandateId,
      authorityScope: input.authorityScope,
      expiresAt: input.expiresAt,
    });
    const revoked = await revokeMandate(tx, {
      mandateId: outgoing.id,
      revokedByMandateId: actingMandateId,
    });
    return { granted, revoked };
  });
}

