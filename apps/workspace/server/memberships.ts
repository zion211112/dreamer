/**
 * Membership administration.
 *
 * Provisioning lets a verified account become a person. It cannot let an
 * operator decide WHO may act, or take it back. These three actions close that:
 * an invitation names an email and a role, acceptance binds the account that
 * presents it, and revocation ends the membership at once.
 *
 * Every row here is server-controlled. No request may name a person id, an
 * organization id or an actor id: the organization comes from the caller's own
 * resolved membership, and the actor comes from provisioning.
 */
import crypto from 'node:crypto';
import type { Pool } from 'pg';
import { IdentityError, type SupabaseClaims } from './identity.js';
import { provisionPerson, type ProvisionResult } from './provision.js';

const INVITATION_TTL_DAYS = 7;
const ROLES = new Set(['owner', 'member', 'viewer']);

function stableId(prefix: string, seed: string, length = 16): string {
  const hash = crypto.createHash('sha256').update(seed).digest('hex').toUpperCase();
  return `${prefix}-${hash.slice(0, length)}`;
}

export function hashInvitationToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export interface InvitationResult {
  id: string;
  email: string;
  role: string;
  token: string;
  expiresAt: string;
}

/**
 * Create an invitation. The token is returned once and never stored: the table
 * keeps only its hash, so a leaked database does not leak live invitations.
 */
export async function createInvitation(
  pool: Pool,
  input: { organizationId: string; email: string; role: string; createdByPersonId: string },
): Promise<InvitationResult> {
  const email = input.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new IdentityError('PROVISION_FAILED', 400, 'The invitation needs a valid email address.');
  }
  const role = ROLES.has(input.role) ? input.role : 'member';

  const token = crypto.randomBytes(24).toString('base64url');
  const id = stableId('INV', `${email}:${input.organizationId}:${Date.now()}`);
  const expiresAt = new Date(Date.now() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000);

  await pool.query(
    `insert into invitations (id, organization_id, email, role, token_hash, expires_at, created_by_person_id)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [id, input.organizationId, email, role, hashInvitationToken(token), expiresAt, input.createdByPersonId],
  );

  return { id, email, role, token, expiresAt: expiresAt.toISOString() };
}

export interface MembershipRow {
  id: string;
  name: string;
  role: string;
  actorId: string | null;
  createdAt: string;
}

/** The people who may act in one institution, with the actor each holds. */
export async function listMemberships(pool: Pool, organizationId: string): Promise<MembershipRow[]> {
  const result = await pool.query<{
    id: string;
    name: string;
    role: string;
    actor_id: string | null;
    created_at: string;
  }>(
    `select m.id, p.display_name as name, m.role, am.actor_id, m.created_at
       from organization_memberships m
       join apt_persons p on p.id = m.person_id
       left join actor_memberships am on am.membership_id = m.id and am.revoked_at is null
      where m.organization_id = $1 and m.revoked_at is null
      order by m.created_at`,
    [organizationId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    role: row.role,
    actorId: row.actor_id,
    createdAt: row.created_at,
  }));
}

/**
 * Accept an invitation with a verified bearer token.
 *
 * The token must name the caller's own email. Accepting someone else's
 * invitation would let any account join any institution it guessed an email
 * for, so the check is on the verified claim, not on the request body.
 */
export async function acceptInvitation(
  pool: Pool,
  claims: SupabaseClaims,
  token: string,
  displayName: string,
): Promise<ProvisionResult> {
  const email = (claims.email ?? '').trim().toLowerCase();
  if (!email) {
    throw new IdentityError('PROVISION_FAILED', 400, 'The token carries no email address.');
  }

  const found = await pool.query<{
    id: string;
    organization_id: string;
    email: string;
    role: string;
    expires_at: string;
    accepted_at: string | null;
    revoked_at: string | null;
  }>(
    `select id, organization_id, email, role, expires_at, accepted_at, revoked_at
       from invitations where token_hash = $1`,
    [hashInvitationToken(token)],
  );
  if (found.rowCount === 0) {
    throw new IdentityError('PROVISION_FAILED', 404, 'That invitation does not exist.');
  }
  const invitation = found.rows[0];
  if (invitation.accepted_at || invitation.revoked_at) {
    throw new IdentityError('PROVISION_FAILED', 409, 'That invitation is already closed.');
  }
  if (new Date(invitation.expires_at).getTime() < Date.now()) {
    throw new IdentityError('PROVISION_FAILED', 410, 'That invitation has expired.');
  }
  if (invitation.email !== email) {
    throw new IdentityError('PROVISION_FAILED', 403, 'That invitation belongs to another account.');
  }

  const provisioned = await provisionPerson(pool, claims, displayName, {
    institutionId: invitation.organization_id,
    role: invitation.role,
  });

  await pool.query('update invitations set accepted_at = now() where id = $1', [invitation.id]);

  return { ...provisioned, role: invitation.role };
}

/**
 * Revoke a membership. The actor link goes with it, so the next request from
 * that person resolves to no membership and is refused.
 */
export async function revokeMembership(pool: Pool, membershipId: string): Promise<void> {
  const result = await pool.query(
    `update organization_memberships set revoked_at = now()
      where id = $1 and revoked_at is null`,
    [membershipId],
  );
  if (result.rowCount === 0) {
    throw new IdentityError('PROVISION_FAILED', 404, 'That membership is not active.');
  }
  await pool.query('update actor_memberships set revoked_at = now() where membership_id = $1 and revoked_at is null', [
    membershipId,
  ]);
}
