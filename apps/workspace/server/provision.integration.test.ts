/**
 * Provisioning against a real PostgreSQL database.
 *
 * The unit suite cannot prove this: it needs the identity tables, the kernel
 * tables and the seeded institution in one database. Run it with
 * `npm run test:provision` against the database the server uses.
 *
 * The test creates its own subject and deletes every row it made, so a run
 * leaves the database as it found it.
 */
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { provisionPerson, SEED_INSTITUTION_ID } from './provision.js';
import { loadKernelEnv } from './db/kernel/connect.js';

loadKernelEnv();
const databaseUrl = process.env.PROVISION_DATABASE_URL ?? process.env.DATABASE_URL ?? '';
const describeIf = databaseUrl ? describe : describe.skip;

describeIf('provisioning', () => {
  const pool = new Pool({ connectionString: databaseUrl, max: 3 });
  const subject = randomUUID();
  const email = `provision-${subject.slice(0, 8)}@example.test`;
  let personId = '';
  let actorId = '';
  let organizationCreated = false;

  beforeAll(async () => {
    await pool.query(
      `insert into auth.users (id, email, aud, role, instance_id)
       values ($1, $2, 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000')`,
      [subject, email],
    );
  });

  afterAll(async () => {
    // Reverse order of the foreign keys.
    await pool.query('delete from actor_memberships where actor_id = $1', [actorId]).catch(() => undefined);
    await pool.query('delete from organization_memberships where person_id = $1', [personId]).catch(() => undefined);
    await pool.query('delete from apt_persons where auth_user_id = $1', [subject]).catch(() => undefined);
    await pool.query('delete from actors where id = $1', [actorId]).catch(() => undefined);
    if (organizationCreated) {
      await pool.query('delete from organizations where id = $1', [SEED_INSTITUTION_ID]).catch(() => undefined);
    }
    await pool.query('delete from auth.users where id = $1', [subject]).catch(() => undefined);
    await pool.end();
  });

  // Every query crosses a network link to the hosted database.
  it('turns a verified subject into a person, a membership and an actor', async () => {
    const first = await provisionPerson(pool, { sub: subject, email, exp: 0 }, 'Nadia Osei');

    expect(first.created.person).toBe(true);
    expect(first.created.actor).toBe(true);
    expect(first.created.membership).toBe(true);
    expect(first.actorId).toMatch(/^ACT-/);
    expect(first.role).toBe('member');
    personId = first.personId;
    actorId = first.actorId;
    organizationCreated = first.created.organization;

    const actor = await pool.query<{ name: string; institution_id: string; permissions_json: string }>(
      'select name, institution_id, permissions_json from actors where id = $1',
      [actorId],
    );
    expect(actor.rowCount).toBe(1);
    expect(actor.rows[0].institution_id).toBe(SEED_INSTITUTION_ID);
    expect(JSON.parse(actor.rows[0].permissions_json)).toContain('report_need');

    // A second call returns the same identity; it does not make a second person.
    const second = await provisionPerson(pool, { sub: subject, email, exp: 0 }, 'Nadia Osei');
    expect(second.created.person).toBe(false);
    expect(second.created.actor).toBe(false);
    expect(second.actorId).toBe(actorId);
    expect(second.personId).toBe(personId);
  }, 60_000);

  it('refuses a name it cannot use', async () => {
    await expect(
      provisionPerson(pool, { sub: randomUUID(), email, exp: 0 }, ' ')
    ).rejects.toMatchObject({ code: 'PROVISION_FAILED' });
  }, 60_000);
});
