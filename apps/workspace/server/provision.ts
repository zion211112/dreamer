/**
 * Provisioning — turning a verified Supabase account into someone who can act.
 *
 * A token proves an account. It does not prove a person, an institution or a
 * membership, and the kernel refuses to act for an account that has none. This
 * module creates the rows that make an account usable, in one transaction:
 *
 *   apt_persons              the person, bound to auth.users by auth_user_id
 *   organizations            the institution on the identity side
 *   organization_memberships the person holds inside that institution
 *   actors + actor_memberships the kernel identity the person acts through
 *
 * It is idempotent: each row is inserted "or do nothing" and then read back, so
 * a second call returns the same identity instead of a second person. The actor
 * id is derived from the subject, because `actors` has no other natural key.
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
];

export interface ProvisionOptions {
  /** Defaults to the seeded institution. */
  institutionId?: string;
  /** Identity-side role. Defaults to `member`. */
  role?: string;
}

export interface ProvisionResult {
  personId: string;
  actorId: string;
  organizationId: string;
  role: string;
  /** Which rows this call created. False means the row already existed. */
  created: { person: boolean; organization: boolean; membership: boolean; actor: boolean };
}

function stableId(prefix: string, seed: string): string {
  const hash = crypto.createHash('sha256').update(seed).digest('hex').toUpperCase();
  return `${prefix}-${hash.slice(0, 16)}`;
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
  const name = displayName.trim();

  if (name.length < 2) {
    throw new IdentityError('PROVISION_FAILED', 400, 'A display name of two characters or more is required.');
  }
  if (typeof claims.sub !== 'string') {
    throw new IdentityError('INVALID_TOKEN', 401, 'The token names no subject to provision.');
  }

  const actorId = stableId('ACT', claims.sub);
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
    const institution = await client.query<{ name: string }>('select name from institutions where id = $1', [
      institutionId,
    ]);
    if (institution.rowCount === 0) {
      throw new IdentityError(
        'INSTITUTION_NOT_FOUND',
        409,
        `The institution ${institutionId} is not in the kernel. Seed it first; provisioning does not create institutions.`,
      );
    }

    /**
     * Insert when the row is missing, then read it back. `on conflict do
     * nothing` carries the "or it is already there" case, so no id is ever
     * reused against a row this call cannot see, and two calls for one account
     * cannot make two people.
     */
    const ensure = async (
      insert: string,
      params: readonly unknown[],
      read: string,
      readParams: readonly unknown[],
    ): Promise<{ id: string; role?: string; inserted: boolean }> => {
      const inserted = (await client.query(insert, params as unknown[])).rowCount === 1;
      const found = await client.query<{ id: string; role: string }>(read, readParams as unknown[]);
      if (found.rowCount === 0) {
        throw new IdentityError('PROVISION_FAILED', 409, 'Provisioning could not create a row.');
      }
      return { ...found.rows[0], inserted };
    };

    // 2. The person, bound to the verified subject.
    const person = await ensure(
      `insert into apt_persons (id, auth_user_id, display_name, updated_at)
       values ($1, $2, $3, now()) on conflict (auth_user_id) do nothing`,
      [crypto.randomUUID(), claims.sub, name],
      'select id from apt_persons where auth_user_id = $1',
      [claims.sub],
    );
    created.person = person.inserted;

    // 3. The organization on the identity side, keyed to the kernel institution.
    const organization = await ensure(
      `insert into organizations (id, name, standing, created_by_person_id, updated_at)
       values ($1, $2, 'provisional', $3, now()) on conflict (id) do nothing`,
      [institutionId, institution.rows[0].name, person.id],
      'select id from organizations where id = $1',
      [institutionId],
    );
    created.organization = organization.inserted;

    // 4. The membership. One active membership per person per institution.
    const membership = await ensure(
      `insert into organization_memberships (id, organization_id, person_id, role, granted_by_person_id)
       values ($1, $2, $3, $4, $3) on conflict do nothing`,
      [crypto.randomUUID(), institutionId, person.id, role],
      `select id, role from organization_memberships
        where organization_id = $1 and person_id = $2 and revoked_at is null`,
      [institutionId, person.id],
    );
    created.membership = membership.inserted;

    // 5. The kernel actor the person acts through.
    const actor = await ensure(
      `insert into actors (id, name, role, institution_id, actor_type, monogram,
            capabilities_json, certifications_json, permissions_json, summary)
       values ($1, $2, $3, $4, 'human', $5, $6, $7, $8, $9) on conflict (id) do nothing`,
      [
        actorId,
        name,
        'Builder',
        institutionId,
        monogramOf(name),
        '[]',
        '[]',
        JSON.stringify(MEMBER_PERMISSIONS),
        `Provisioned from a verified Supabase account (${claims.email ?? 'no email'}).`,
      ],
      'select id from actors where id = $1',
      [actorId],
    );
    created.actor = actor.inserted;

    // 6. Link the actor to the membership, so resolution can find it.
    await ensure(
      `insert into actor_memberships (id, organization_id, membership_id, actor_id)
       values ($1, $2, $3, $4) on conflict do nothing`,
      [crypto.randomUUID(), institutionId, membership.id, actorId],
      `select id from actor_memberships
        where membership_id = $1 and revoked_at is null`,
      [membership.id],
    );

    await client.query('commit');

    return {
      personId: person.id,
      actorId,
      organizationId: institutionId,
      role: membership.role ?? role,
      created,
    };
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}