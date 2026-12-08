/**
 * Identity resolution against real PostgreSQL (B22 clause 3).
 *
 * The unit suite proves a token signature. This suite proves what the kernel
 * does with a verified subject: it resolves the person, the actor and the
 * active memberships in one transaction, and it refuses an account that has no
 * person, no membership or no actor.
 *
 * Run with `npm run test:identity` after `docker compose -f
 * docker-compose.supabase.yml up -d` and both SQL layers are applied.
 */
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveSupabaseIdentity, type SupabaseClaims } from '../../identity.js';

const databaseUrl =
  process.env.RLS_DATABASE_URL ??
  'postgres://apt_labs:local-only-change-me@127.0.0.1:54322/apt_labs';

describe('Supabase identity resolution', () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const suffix = randomUUID();

  const authUserId = randomUUID();
  const personId = `person-identity-${suffix}`;
  const orgId = `org-identity-${suffix}`;
  const membershipId = `membership-identity-${suffix}`;
  const actorId = `ACT-IDENTITY-${suffix.slice(0, 8)}`;
  const email = `identity-${suffix}@example.test`;

  const claims = (overrides: Partial<SupabaseClaims> = {}): SupabaseClaims => ({
    sub: authUserId,
    email,
    role: 'authenticated',
    exp: Math.floor(Date.now() / 1000) + 600,
    ...overrides,
  });

  beforeAll(async () => {
    await pool.query(
      `insert into auth.users (id, email, aud, role)
       values ($1, $2, 'authenticated', 'authenticated')`,
      [authUserId, email],
    );
    await pool.query(
      'insert into apt_persons (id, auth_user_id, display_name) values ($1, $2, $3)',
      [personId, authUserId, 'Nadia Osei'],
    );
    await pool.query(
      `insert into organizations (id, name, created_by_person_id)
       values ($1, 'Identity Institution', $2)`,
      [orgId, personId],
    );
    await pool.query(
      `insert into organization_memberships (id, organization_id, person_id, role)
       values ($1, $2, $3, 'member')`,
      [membershipId, orgId, personId],
    );
    await pool.query(
      `insert into actor_memberships (id, organization_id, membership_id, actor_id)
       values ($1, $2, $3, $4)`,
      [`actor-membership-${suffix}`, orgId, membershipId, actorId],
    );
  });

  afterAll(async () => {
    await pool.query('delete from actor_memberships where organization_id = $1', [orgId]);
    await pool.query('delete from organization_memberships where organization_id = $1', [orgId]);
    await pool.query('delete from organizations where id = $1', [orgId]);
    await pool.query('delete from apt_persons where id = $1', [personId]);
    await pool.query('delete from auth.users where id = $1', [authUserId]);
    await pool.end();
  });

  it('resolves a verified subject to a person, an actor and their memberships', async () => {
    const identity = await resolveSupabaseIdentity(pool, claims());

    expect(identity).toMatchObject({
      personId,
      authUserId,
      displayName: 'Nadia Osei',
      email,
      actorId,
      isOperator: false,
    });
    expect(identity.memberships).toEqual([
      { organizationId: orgId, organizationName: 'Identity Institution', role: 'member', actorId },
    ]);
  });

  it('takes the operator flag from server-controlled metadata only', async () => {
    const identity = await resolveSupabaseIdentity(
      pool,
      claims({ app_metadata: { apt_operator: true } }),
    );
    expect(identity.isOperator).toBe(true);

    // A top-level claim of the same name is ordinary user-writable metadata and
    // must not be read.
    const forged = await resolveSupabaseIdentity(
      pool,
      claims({ is_operator: true } as Partial<SupabaseClaims>),
    );
    expect(forged.isOperator).toBe(false);
  });

  it('refuses an account that is not linked to a person', async () => {
    await expect(
      resolveSupabaseIdentity(pool, claims({ sub: randomUUID() })),
    ).rejects.toMatchObject({ code: 'PERSON_NOT_PROVISIONED', statusCode: 403 });
  });

  it('refuses a person with no active membership, and closes access on revocation', async () => {
    await pool.query(
      'update organization_memberships set revoked_at = now() where id = $1',
      [membershipId],
    );
    try {
      await expect(resolveSupabaseIdentity(pool, claims())).rejects.toMatchObject({
        code: 'MEMBERSHIP_REQUIRED',
        statusCode: 403,
      });
    } finally {
      await pool.query(
        'update organization_memberships set revoked_at = null where id = $1',
        [membershipId],
      );
    }
  });

  it('refuses a membership that has no actor identity to act through', async () => {
    await pool.query('update actor_memberships set revoked_at = now() where membership_id = $1', [
      membershipId,
    ]);
    try {
      await expect(resolveSupabaseIdentity(pool, claims())).rejects.toMatchObject({
        code: 'ACTOR_NOT_PROVISIONED',
        statusCode: 403,
      });
    } finally {
      await pool.query(
        'update actor_memberships set revoked_at = null where membership_id = $1',
        [membershipId],
      );
    }
  });
});
