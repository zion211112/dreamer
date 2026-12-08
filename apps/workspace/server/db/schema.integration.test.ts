import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const databaseUrl = 'postgres://apt_labs_test:test-only-not-a-production-secret@127.0.0.1:54330/apt_labs_test';

describe('PostgreSQL identity constraints', () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const suffix = randomUUID();
  const userId = randomUUID();
  const personId = `test-person-${suffix}`;
  const orgA = `test-org-a-${suffix}`;
  const orgB = `test-org-b-${suffix}`;
  const membershipA = `test-membership-a-${suffix}`;
  const membershipB = `test-membership-b-${suffix}`;

  // The disposable test database runs the Drizzle migrations only, so it has no
  // `auth.users` table: this suite proves the domain constraints, and the
  // foreign key to auth.users is exercised by test:rls against the Supabase
  // stack. The auth user id is still a real uuid, which is the column type.
  beforeAll(async () => {
    await pool.query('insert into apt_persons (id, auth_user_id, display_name) values ($1, $2, $3)', [personId, userId, 'Schema Test']);
    await pool.query('insert into organizations (id, name, created_by_person_id) values ($1, $2, $3), ($4, $5, $3)', [orgA, 'Test A', personId, orgB, 'Test B']);
    await pool.query(
      'insert into organization_memberships (id, organization_id, person_id, role) values ($1, $2, $3, $4), ($5, $6, $3, $4)',
      [membershipA, orgA, personId, 'member', membershipB, orgB],
    );
  });

  afterAll(async () => {
    await pool.query('delete from organizations where id in ($1, $2)', [orgA, orgB]);
    await pool.query('delete from apt_persons where id = $1', [personId]);
    await pool.end();
  });

  it('allows one person to hold memberships in two separate organizations', async () => {
    const result = await pool.query('select count(*)::int as count from organization_memberships where person_id = $1 and revoked_at is null', [personId]);
    expect(result.rows[0]?.count).toBe(2);
  });

  it('rejects duplicate active memberships but permits a new one after revocation', async () => {
    await expect(
      pool.query('insert into organization_memberships (id, organization_id, person_id, role) values ($1, $2, $3, $4)', [`duplicate-${suffix}`, orgA, personId, 'member']),
    ).rejects.toMatchObject({ code: '23505' });

    await pool.query('update organization_memberships set revoked_at = now() where id = $1', [membershipA]);
    await pool.query('insert into organization_memberships (id, organization_id, person_id, role) values ($1, $2, $3, $4)', [`replacement-${suffix}`, orgA, personId, 'member']);
  });

  it('requires an actor membership to match its organization membership tenant', async () => {
    await expect(
      pool.query('insert into actor_memberships (id, organization_id, membership_id, actor_id) values ($1, $2, $3, $4)', [`bad-actor-membership-${suffix}`, orgB, membershipA, `actor-${suffix}`]),
    ).rejects.toMatchObject({ code: '23503' });

    await pool.query('insert into actor_memberships (id, organization_id, membership_id, actor_id) values ($1, $2, $3, $4)', [`actor-membership-${suffix}`, orgB, membershipB, `actor-${suffix}`]);
  });
});
