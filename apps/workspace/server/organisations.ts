/**
 * The organisation itself, and the two ways a person joins one
 * (B23 prerequisites 1 and 2).
 *
 * The tree already created `pilot_organisations` and `pilot_memberships` and
 * never wrote a row to either: registration made a personal institution and
 * an actor, and stopped. So the group could not exist, nobody could be
 * invited to it, and there was nothing for a mandate to be granted over.
 *
 * Two rules are structural here rather than documented:
 *
 *  - A person is never created by being invited. An invitation names an email
 *    address and is accepted by a person who has already signed in. There is no
 *    shared group login in any code path, and none may be added.
 *  - Nothing is derived from a name, a phone number or a WhatsApp display name.
 *    Those attach to an existing person or they attach to nothing.
 */
import crypto from 'node:crypto';
import type { KernelStore } from './db/kernel/store.js';
import { AuthorityError, grantMandate } from './mandates.js';

export const ORGANISATION_KINDS = [
  'youth_group',
  'community_group',
  'cooperative',
  'company',
  'school',
  'other',
] as const;

export type OrganisationKind = (typeof ORGANISATION_KINDS)[number];

/**
 * How many organisations one person may found. Not a product limit — an abuse
 * ceiling, because founding is the one unmetered path to a chairperson mandate.
 */
export const MAX_ORGANISATIONS_PER_PERSON = 3;

export interface OrganisationSummary {
  id: string;
  name: string;
  kind: string;
  role: string;
  memberCount: number;
}

export interface OrganisationMember {
  personId: string;
  displayName: string;
  email: string;
  role: string;
  membershipId: string;
  mandate: { id: string; role: string; expiresAt: string | null; revokedAt: string | null } | null;
}

export interface InvitationRecord {
  id: string;
  organisationId: string;
  email: string;
  role: string;
  expiresAt: string;
  acceptedAt: string | null;
}

function newId(prefix: string): string {
  return prefix + '-' + crypto.randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase();
}

function nowIso(): string {
  return new Date().toISOString();
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/**
 * Create an organisation together with the founding membership and mandate, in
 * one call: an organisation with no chairperson would be unreachable, and a
 * chairperson with no membership would hold authority over nothing.
 */
export async function createOrganisation(
  db: KernelStore,
  input: { name: string; kind: string; createdByPersonId: string },
): Promise<{ organisationId: string; mandateId: string }> {
  const name = String(input.name ?? '').trim();
  if (name.length < 3 || name.length > 80) {
    throw new AuthorityError('ORGANISATION_REJECTED', 400, 'An organisation name must be 3 to 80 characters.');
  }
  const kind = String(input.kind ?? '').trim();
  if (!(ORGANISATION_KINDS as readonly string[]).includes(kind)) {
    throw new AuthorityError(
      'ORGANISATION_REJECTED',
      400,
      'An organisation kind must be one of ' + ORGANISATION_KINDS.join(', ') + '.',
    );
  }

  const person = await db.one<{ id: string; status: string }>(
    'SELECT id, status FROM pilot_persons WHERE id = $1',
    [input.createdByPersonId],
  );
  if (!person || person.status !== 'active') {
    throw new AuthorityError('PERSON_NOT_FOUND', 404, 'That person does not exist.');
  }

  // Two different groups may share a name; one person creating the same name
  // twice is a double submit, and the second is refused.
  const duplicate = await db.one<{ id: string }>(
    "SELECT id FROM pilot_organisations " +
      "WHERE created_by_person_id = $1 AND lower(trim(name)) = lower(trim($2)) AND status = 'active'",
    [input.createdByPersonId, name],
  );
  if (duplicate) {
    throw new AuthorityError(
      'ORGANISATION_REJECTED',
      409,
      'You already created an organisation with that name.',
    );
  }

  // Creating an organisation is free and unmetered, so it is the one place a
  // stranger can mint authority (a founding chairperson mandate) out of
  // nothing. Five in a row succeeded on a probe before this cap existed.
  // The cap is per person, counts live organisations only, and is generous
  // enough that a real organiser never meets it.
  const owned = await db.one<{ c: number }>(
    "SELECT COUNT(*) AS c FROM pilot_organisations WHERE created_by_person_id = $1 AND status = 'active'",
    [input.createdByPersonId],
  );
  if (Number(owned?.c ?? 0) >= MAX_ORGANISATIONS_PER_PERSON) {
    throw new AuthorityError(
      'ORGANISATION_REJECTED',
      429,
      'You already founded ' +
        MAX_ORGANISATIONS_PER_PERSON +
        ' organisations. Ask an operator to raise the limit for a real portfolio.',
    );
  }

  const now = nowIso();
  const organisationId = newId('ORG');
  const membershipId = newId('MEM');

  await db.run(
    "INSERT INTO pilot_organisations (id, name, kind, created_by_person_id, status, created_at, updated_at) " +
      "VALUES ($1, $2, $3, $4, 'active', $5, $6)",
    [organisationId, name, kind, input.createdByPersonId, now, now],
  );
  await db.run(
    'INSERT INTO pilot_memberships ' +
      '(id, organisation_id, person_id, role, status, invited_by_person_id, joined_at, created_at, updated_at) ' +
      "VALUES ($1, $2, $3, 'chairperson', 'active', NULL, $4, $5, $6)",
    [membershipId, organisationId, input.createdByPersonId, now, now, now],
  );

  // The founding mandate is the root of the chain: nobody held authority in
  // this organisation before it, so there is no grantor to name.
  const mandate = await grantMandate(db, {
    organisationId,
    personId: input.createdByPersonId,
    role: 'chairperson',
    grantedByMandateId: '',
    founding: true,
  });

  return { organisationId, mandateId: mandate.id };
}

export async function listOrganisationsFor(
  db: KernelStore,
  personId: string,
): Promise<OrganisationSummary[]> {
  const rows = await db.all<{ id: string; name: string; kind: string; role: string; memberCount: number }>(
    'SELECT o.id, o.name, o.kind, m.role, ' +
      "(SELECT COUNT(*) FROM pilot_memberships mm WHERE mm.organisation_id = o.id " +
      "AND mm.status = 'active' AND mm.revoked_at IS NULL) AS memberCount " +
      'FROM pilot_memberships m JOIN pilot_organisations o ON o.id = m.organisation_id ' +
      "WHERE m.person_id = $1 AND m.status = 'active' AND m.revoked_at IS NULL " +
      "AND o.status = 'active' ORDER BY o.name",
    [personId],
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    role: row.role,
    memberCount: Number(row.memberCount),
  }));
}
/** The roster: membership is the entry, and a mandate, where one exists, hangs off it. */
export async function listMembers(
  db: KernelStore,
  organisationId: string,
): Promise<OrganisationMember[]> {
  const rows = await db.all<{
    personId: string;
    displayName: string;
    email: string;
    role: string;
    membershipId: string;
    mandateId: string | null;
    mandateRole: string | null;
    mandateExpiresAt: string | null;
    mandateRevokedAt: string | null;
  }>(
    'SELECT p.id AS personId, p.display_name AS displayName, p.email, m.role, m.id AS membershipId, ' +
      'md.id AS mandateId, md.role AS mandateRole, md.expires_at AS mandateExpiresAt, ' +
      'md.revoked_at AS mandateRevokedAt ' +
      'FROM pilot_memberships m ' +
      'JOIN pilot_persons p ON p.id = m.person_id ' +
      'LEFT JOIN pilot_mandates md ON md.organisation_id = m.organisation_id ' +
      'AND md.person_id = m.person_id AND md.revoked_at IS NULL ' +
      "WHERE m.organisation_id = $1 AND m.status = 'active' AND m.revoked_at IS NULL " +
      'ORDER BY m.role, p.display_name',
    [organisationId],
  );
  return rows.map((row) => ({
    personId: row.personId,
    displayName: row.displayName,
    email: row.email,
    role: row.role,
    membershipId: row.membershipId,
    mandate: row.mandateId
      ? {
          id: row.mandateId,
          role: row.mandateRole ?? '',
          expiresAt: row.mandateExpiresAt ?? null,
          revokedAt: row.mandateRevokedAt ?? null,
        }
      : null,
  }));
}

/**
 * Issue an invitation. The raw token is returned once and stored only as a
 * hash: whoever holds the link can accept it, and a database read cannot.
 */
export async function createInvitation(
  db: KernelStore,
  input: {
    organisationId: string;
    email: string;
    role: string;
    createdByPersonId: string;
    expiresInDays?: number;
  },
): Promise<{ invitationId: string; token: string; expiresAt: string }> {
  const email = String(input.email ?? '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new AuthorityError('INVITATION_REJECTED', 400, 'An invitation needs a valid email address.');
  }
  const role = String(input.role ?? 'member').trim();
  const organisation = await db.one<{ id: string; status: string }>(
    'SELECT id, status FROM pilot_organisations WHERE id = $1',
    [input.organisationId],
  );
  if (!organisation || organisation.status !== 'active') {
    throw new AuthorityError('ORGANISATION_NOT_FOUND', 404, 'That organisation does not exist.');
  }

  // A pending invitation for the same address would make two live tokens for
  // one seat; the older one is revoked instead of leaving both usable.
  const now = nowIso();
  await db.run(
    'UPDATE pilot_invitations SET revoked_at = $1 ' +
      'WHERE organisation_id = $2 AND email = $3 AND accepted_at IS NULL AND revoked_at IS NULL',
    [now, input.organisationId, email],
  );

  const days = Number.isFinite(input.expiresInDays) ? Number(input.expiresInDays) : 14;
  const expiresAt = new Date(Date.now() + Math.max(1, Math.min(days, 90)) * 86_400_000).toISOString();
  const invitationId = newId('INV');
  const token = crypto.randomBytes(32).toString('base64url');

  await db.run(
    'INSERT INTO pilot_invitations ' +
      '(id, organisation_id, email, role, token_hash, expires_at, created_by_person_id, created_at) ' +
      'VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
    [invitationId, input.organisationId, email, role, sha256(token), expiresAt, input.createdByPersonId, now],
  );

  return { invitationId, token, expiresAt };
}

/**
 * Accept an invitation as an identified person. The email on the invitation is
 * a label the inviter chose, not a credential: what matters is that the person
 * accepting is signed in and the token is live.
 */
export async function acceptInvitation(
  db: KernelStore,
  input: { token: string; personId: string },
): Promise<{ organisationId: string; membershipId: string }> {
  const token = String(input.token ?? '').trim();
  if (token.length < 16) {
    throw new AuthorityError('INVITATION_REJECTED', 400, 'That invitation link is not complete.');
  }
  const now = nowIso();
  const invitation = await db.one<{
    id: string;
    organisationId: string;
    email: string;
    role: string;
    expiresAt: string;
    acceptedAt: string | null;
    revokedAt: string | null;
  }>(
    'SELECT id, organisation_id AS organisationId, email, role, expires_at AS expiresAt, ' +
      'accepted_at AS acceptedAt, revoked_at AS revokedAt ' +
      'FROM pilot_invitations WHERE token_hash = $1',
    [sha256(token)],
  );
  if (!invitation) {
    throw new AuthorityError('INVITATION_REJECTED', 404, 'That invitation no longer exists.');
  }
  if (invitation.acceptedAt) {
    throw new AuthorityError('INVITATION_REJECTED', 409, 'That invitation has already been accepted.');
  }
  if (invitation.revokedAt) {
    throw new AuthorityError('INVITATION_REJECTED', 403, 'That invitation was withdrawn.');
  }
  if (invitation.expiresAt <= now) {
    throw new AuthorityError('INVITATION_REJECTED', 403, 'That invitation has expired.');
  }

  // The token proves someone may take this seat; it does not prove which
  // person. Before this check a forwarded link let anybody join, which makes a
  // single leaked email a permanent membership. The invitation names an
  // address, so the accepting person must hold it.
  const person = await db.one<{ email: string | null }>(
    'SELECT email FROM pilot_persons WHERE id = $1',
    [input.personId],
  );
  if (!person) {
    throw new AuthorityError('PERSON_NOT_FOUND', 404, 'That person does not exist.');
  }
  const invitedEmail = String(invitation.email ?? '').trim().toLowerCase();
  const acceptingEmail = String(person.email ?? '').trim().toLowerCase();
  if (invitedEmail && acceptingEmail !== invitedEmail) {
    throw new AuthorityError(
      'INVITATION_REJECTED',
      403,
      'This invitation was issued to a different email address. Ask for one sent to your own.',
    );
  }

  const existing = await db.one<{ id: string }>(
    'SELECT id FROM pilot_memberships ' +
      "WHERE organisation_id = $1 AND person_id = $2 AND status = 'active' AND revoked_at IS NULL",
    [invitation.organisationId, input.personId],
  );
  if (existing) {
    throw new AuthorityError('MEMBERSHIP_REJECTED', 409, 'You are already a member of that organisation.');
  }

  const membershipId = newId('MEM');
  await db.run(
    'INSERT INTO pilot_memberships ' +
      '(id, organisation_id, person_id, role, status, invited_by_person_id, joined_at, created_at, updated_at) ' +
      "VALUES ($1, $2, $3, $4, 'active', NULL, $5, $6, $7)",
    [membershipId, invitation.organisationId, input.personId, invitation.role, now, now, now],
  );
  await db.run('UPDATE pilot_invitations SET accepted_at = $1 WHERE id = $2', [now, invitation.id]);

  return { organisationId: invitation.organisationId, membershipId };
}