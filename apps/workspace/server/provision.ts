/**
 * Provisioning — turning a verified Supabase account into someone who can act.
 *
 * A token proves an account. It does not prove a person, an institution or a
 * membership, and the kernel refuses to act for an account that has none. This
 * module creates the four rows that make an account usable, in one transaction:
 *
 *   apt_persons              the person, bound to auth.users by auth_user_id
 *   organizations            the institution on the identity side
 *   organization_memberships the person holds inside that institution
 *   actors + actor_memberships the kernel identity the person acts through
 *
 * It is idempotent: every row is looked up before it is written, so a second
 * call returns the same identity instead of a second person or a second actor.
 *
 * The institution must already exist in the kernel. Creating one is a governed
 * act with its own permissions, not a side effect of signing in.
 */
import crypto from 'node:crypto';
import type { Pool } from 'pg';
import { IdentityError, type SupabaseClaims } from './identity.js';

/** The institution the factory seed installs. One tenant, one institution. */
export const SEED_INSTITUTION_ID = 'INST-BENBENOS';

/** What a new member may do. Nothing that binds money or verifies work. */
const MEMBER_PERMISSIONS = [
  'report_need',
  'qualify_need',
  'create_personal_undertaking',
  'log_field_activity',
  'submit_completion_claim',
  'publish_knowledge',
] as const;

export interface ProvisionOptions {
  /** Defaults to the seeded institution. */
  institutionId?: string;
  /** Identity-side role. Defaults to `member`. */
  role?: string;
  /** Kernel actor role, shown on records. Defaults to `Builder`. */
  kernelRole?: string;
  /** Kernel permissions. Defaults to MEMBER_PERMISSIONS. */
  permissions?: readonly string[];
}

export interface ProvisionResult {
  personId: string;
  actorId: string;
  organizationId: string;
  role: string;
  /** Which rows this call created. False means the row already existed. */
  created: { person: boolean; organization: boolean; membership: boolean; actor: boolean };
}

function stableId(prefix: string, seed: string, length = 16): string {
  const hash = crypto.createHash('sha256').update(seed).digest('hex').toUpperCase();
  return `${prefix}-${hash.slice(0, length)}`;
}

function monogramOf(name: string): string {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
  return initials || 'AP';
}

export async function provisionPerson(
  pool: Pool,
  claims: SupabaseClaims,
  displayName: string,
  options: ProvisionOptions = {},
): Promise<ProvisionResult> {
  const institutionId = options.institutionId ?? SEED_INSTITUTION_ID;
  const role = options.role ?? 'member';
  const kernelRole = options.kernelRole ?? 'Builder';
  const permissions = options.permissions ?? MEMBER_PERMISSIONS;
  const name = displayName.trim();

  if (name.length < 2) {
    throw new IdentityError('PROVISION_FAILED', 400, 'A display name of two characters or more is required.');
  }
  if (typeof claims.sub !== 'string') {
    throw new IdentityError('INVALID_TOKEN', 401, 'The token names no subject to provision.');
  }

  const personId = stableId('PER', claims.sub);
  const actorId = stableId('ACT', claims.sub);
  const membershipId = stableId('MEM', `${claims.sub}:${institutionId}`);
  const created: ProvisionResult['created'] = {
    person: false,
    organization: false,
    membership: false,
    actor: false,
  };

  const client = await pool.connect();
  try {
    await client.query('begin');

    // 1. The institution must already be in the kernel.
    const institution = await client.query<{ id: string; name: string }>(
      'select id, name from institutions where id = $1',
      [institutionId],
    );
    if (institution.rowCount === 0) {
      throw new IdentityError(
        'INSTITUTION_NOT_FOUND',
        409,
        `The institution ${institutionId} is not in the kernel. Seed it first; provisioning does not create institutions.`,
      );
    }
    const institutionName = institution.rows[0].name;

    // 2. The person, bound to the verified subject.
    let person = await client.query<{ id: string }>('select id from apt_persons where auth_user_id = $1', [
      claims.sub,
    ]);
    if (person.rowCount === 0) {
      await client.query(
        `insert into apt_persons (id, auth_user_id, display_name, updated_at)
         values ($1, $2, $3, now())
         on conflict (auth_user_id) do nothing`,
        [personId, claims.sub, name],
      );
      person = await client.query<{ id: string }>('select id from apt_persons where auth_user_id = $1', [
        claims.sub,
      ]);
      if (person.rowCount === 0) {
        throw new IdentityError('PROVISION_FAILED', 409, 'The person could not be created.');
      }
      created.person = true;
    }
    const resolvedPersonId = person.rows[0].id;

    // 3. The organization on the identity side, keyed to the kernel institution.
    let organization = await client.query<{ id: string }>('select id from organizations where id = $1', [
      institutionId,
    ]);
    if (organization.rowCount === 0) {
      await client.query(
        `insert into organizations (id, name, standing, created_by_person_id, updated_at)
         values ($1, $2, 'provisional', $3, now())`,
        [institutionId, institutionName, resolvedPersonId],
      );
      organization = await client.query<{ id: string }>('select id from organizations where id = $1', [
        institutionId,
      ]);
      created.organization = true;
    }

    // 4. The membership. One active membership per person per institution.
    let membership = await client.query<{ id: string; role: string }>(
      `select id, role from organization_memberships
        where organization_id = $1 and person_id = $2 and revoked_at is null`,
      [institutionId, resolvedPersonId],
    );
    if (membership.rowCount === 0) {
      await client.query(
        `insert into organization_memberships (id, organization_id, person_id, role, granted_by_person_id)
         values ($1, $2, $3, $4, $5)`,
        [membershipId, institutionId, resolvedPersonId, role, resolvedPersonId],
      );
      membership = await client.query<{ id: string; role: string }>(
        `select id, role from organization_memberships
          where organization_id = $1 and person_id = $2 and revoked_at is null`,
        [institutionId, resolvedPersonId],
      );
      created.membership = true;
    }

    // 5. The kernel actor the person acts through.
    let actor = await client.query<{ id: string }>('select id from actors where id = $1', [actorId]);
    if (actor.rowCount === 0) {
      await client.query(
        `insert into actors (id, name, role, institution_id, actor_type, monogram,
           capabilities_json, certifications_json, permissions_json, summary)
         values ($1, $2, $3, $4, 'human', $5, $6, $7, $8, $9)
         on conflict (id) do nothing`,
        [
          actorId,
          name,
          kernelRole,
          institutionId,
          monogramOf(name),
          JSON.stringify([]),
          JSON.stringify([]),
          JSON.stringify([...permissions]),
          `Provisioned from a verified Supabase account (${claims.email ?? 'no email'}).`,
        ],
      );
      actor = await client.query<{ id: string }>('select id from actors where id = $1', [actorId]);
      if (actor.rowCount === 0) {
        throw new IdentityError('PROVISION_FAILED', 409, 'The actor could not be created.');
      }
      created.actor = true;
    }

    // 6. Link the actor to the membership, so resolution can find it.
    const link = await client.query<{ id: string }>(
      `select id from actor_memberships
        where membership_id = $1 and revoked_at is null`,
      [membership.rows[0].id],
    );
    if (link.rowCount === 0) {
      await client.query(
        `insert into actor_memberships (id, organization_id, membership_id, actor_id)
         values ($1, $2, $3, $4)`,
        [stableId('AM', `${claims.sub}:${institutionId}`), institutionId, membership.rows[0].id, actor.rows[0].id],
      );
    }

    await client.query('commit');

    return {
      personId: resolvedPersonId,
      actorId: actor.rows[0].id,
      organizationId: institutionId,
      role: membership.rows[0].role,
      created,
    };
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
