/**
 * Two independent accounts inside one tenant — the authorisation proof the
 * mission asks for, run against real PostgreSQL row-level security.
 *
 * Every assertion here goes through `authenticated`, the role a Supabase JWT
 * would carry. The superuser connection only sets up fixtures and switches
 * role; a test that read as superuser would prove nothing, because a
 * superuser bypasses RLS by definition.
 *
 * Run with `npm run test:rls` after the stack is up.
 */
import { randomUUID } from 'node:crypto';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const databaseUrl =
  process.env.RLS_DATABASE_URL ??
  'postgres://apt_labs:local-only-change-me@127.0.0.1:54322/apt_labs';

describe('tenant boundary under row-level security', () => {
  const admin = new Pool({ connectionString: databaseUrl });
  const suffix = randomUUID();

  // Two people, two institutions. Nadia belongs to the first, David to the
  // second. Neither belongs to the other's.
  const nadiaAuthId = randomUUID();
  const davidAuthId = randomUUID();
  const nadiaPersonId = `person-nadia-${suffix}`;
  const davidPersonId = `person-david-${suffix}`;
  const orgOne = `org-one-${suffix}`;
  const orgTwo = `org-two-${suffix}`;
  const membershipOne = `membership-one-${suffix}`;
  const membershipTwo = `membership-two-${suffix}`;
  const nadiaEmail = `nadia-${suffix}@example.test`;
  const davidEmail = `david-${suffix}@example.test`;

  /**
   * Read as the given person, with the claims a verified JWT would carry. The
   * email claim matters: the invitation policy resolves it from the token, not
   * from a table, so leaving it out would test a different policy than the one
   * that ships.
   */
  async function asPerson<T>(
    authUserId: string,
    email: string,
    run: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await admin.connect();
    try {
      await client.query('set role authenticated');
      await client.query("select set_config('request.jwt.claims', $1, false)", [
        JSON.stringify({ sub: authUserId, email, role: 'authenticated' }),
      ]);
      await client.query("select set_config('request.jwt.claim.sub', $1, false)", [
        authUserId,
      ]);
      return await run(client);
    } finally {
      await client.query('reset role').catch(() => undefined);
      await client.query("select set_config('request.jwt.claims', '', false)");
      await client.query("select set_config('request.jwt.claim.sub', '', false)");
      client.release();
    }
  }

  beforeAll(async () => {
    await admin.query(
      `insert into auth.users (id, email, aud, role)
       values ($1, $2, 'authenticated', 'authenticated'), ($3, $4, 'authenticated', 'authenticated')`,
      [nadiaAuthId, nadiaEmail, davidAuthId, davidEmail],
    );
    await admin.query(
      'insert into apt_persons (id, auth_user_id, display_name) values ($1, $2, $3), ($4, $5, $6)',
      [nadiaPersonId, nadiaAuthId, 'Nadia Osei', davidPersonId, davidAuthId, 'David Kamau'],
    );
    await admin.query(
      `insert into organizations (id, name, created_by_person_id)
       values ($1, 'Institution One', $2), ($3, 'Institution Two', $4)`,
      [orgOne, nadiaPersonId, orgTwo, nadiaPersonId],
    );
    await admin.query(
      `insert into organization_memberships (id, organization_id, person_id, role)
       values ($1, $2, $3, 'member'), ($4, $5, $6, 'member')`,
      [membershipOne, orgOne, nadiaPersonId, membershipTwo, orgTwo, davidPersonId],
    );
    await admin.query(
      `insert into invitations (id, organization_id, email, role, token_hash, expires_at, created_by_person_id)
       values ($1, $2, $3, 'member', $4, now() + interval '1 day', $5)`,
      [`invite-${suffix}`, orgTwo, davidEmail, `hash-${suffix}`, nadiaPersonId],
    );
  });

  afterAll(async () => {
    await admin.query('delete from invitations where organization_id in ($1, $2)', [orgOne, orgTwo]);
    await admin.query('delete from organization_memberships where organization_id in ($1, $2)', [orgOne, orgTwo]);
    await admin.query('delete from organizations where id in ($1, $2)', [orgOne, orgTwo]);
    await admin.query('delete from apt_persons where id in ($1, $2)', [nadiaPersonId, davidPersonId]);
    await admin.query('delete from auth.users where id in ($1, $2)', [nadiaAuthId, davidAuthId]);
    await admin.end();
  });

  it('shows a member the institution they belong to, and no other', async () => {
    const rows = await asPerson(nadiaAuthId, nadiaEmail, (c) =>
      c.query('select id from organizations order by id'),
    );
    expect(rows.rows.map((r) => r.id)).toEqual([orgOne]);
  });

  it('gives one account no visibility into the other account institution', async () => {
    const rows = await asPerson(davidAuthId, davidEmail, (c) =>
      c.query('select id from organizations order by id'),
    );
    expect(rows.rows.map((r) => r.id)).toEqual([orgTwo]);
  });

  it('shows a person only their own person row', async () => {
    const rows = await asPerson(nadiaAuthId, nadiaEmail, (c) =>
      c.query('select id from apt_persons order by id'),
    );
    expect(rows.rows.map((r) => r.id)).toEqual([nadiaPersonId]);
  });

  it('does not let membership stand in for the right to write', async () => {
    await expect(
      asPerson(nadiaAuthId, nadiaEmail, (c) =>
        c.query(
          'insert into organizations (id, name, created_by_person_id) values ($1, $2, $3)',
          [`rogue-${suffix}`, 'Written through the boundary', nadiaPersonId],
        ),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('closes access the moment a membership is revoked', async () => {
    await admin.query('update organization_memberships set revoked_at = now() where id = $1', [membershipOne]);
    const rows = await asPerson(nadiaAuthId, nadiaEmail, (c) =>
      c.query('select id from organizations order by id'),
    );
    expect(rows.rows).toHaveLength(0);
  });

  it('reads an invitation only to the person whose email it names', async () => {
    const named = await asPerson(davidAuthId, davidEmail, (c) =>
      c.query('select id from invitations where organization_id = $1', [orgTwo]),
    );
    expect(named.rows).toHaveLength(1);

    const other = await asPerson(nadiaAuthId, nadiaEmail, (c) =>
      c.query('select id from invitations where organization_id = $1', [orgTwo]),
    );
    expect(other.rows).toHaveLength(0);
  });
});