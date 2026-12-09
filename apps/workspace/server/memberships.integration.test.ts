/**
 * The invitation round trip against a real PostgreSQL database.
 *
 * Provisioning proves an account can become a person. This proves an operator
 * can decide who joins, that only the invited account may accept, and that
 * revocation ends the membership at once.
 *
 * Run with `npm run test:memberships`. The test creates its own subjects and
 * deletes every row it made.
 */
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { acceptInvitation, createInvitation, listMemberships, revokeMembership } from './memberships.js';
import { provisionPerson, SEED_INSTITUTION_ID } from './provision.js';
import { loadKernelEnv } from './db/kernel/connect.js';

loadKernelEnv();
const databaseUrl = process.env.MEMBERSHIPS_DATABASE_URL ?? process.env.DATABASE_URL ?? '';
const describeIf = databaseUrl ? describe : describe.skip;

describeIf('membership administration', () => {
  const pool = new Pool({ connectionString: databaseUrl, max: 3 });
  const suffix = randomUUID();
  const operatorSubject = randomUUID();
  const inviteeSubject = randomUUID();
  const operatorEmail = `operator-${suffix.slice(0, 8)}@example.test`;
  const inviteeEmail = `invitee-${suffix.slice(0, 8)}@example.test`;

  const created = { personIds: [] as string[], actorIds: [] as string[], membershipIds: [] as string[] };

  afterAll(async () => {
    for (const id of created.membershipIds) {
      await pool.query('delete from actor_memberships where membership_id = $1', [id]).catch(() => undefined);
      await pool.query('delete from organization_memberships where id = $1', [id]).catch(() => undefined);
    }
    for (const id of created.personIds) {
      await pool.query('delete from organization_memberships where person_id = $1', [id]).catch(() => undefined);
      await pool.query('delete from apt_persons where id = $1', [id]).catch(() => undefined);
    }
    for (const id of created.actorIds) {
      await pool.query('delete from actors where id = $1', [id]).catch(() => undefined);
    }
    await pool.query('delete from invitations where organization_id = $1', [SEED_INSTITUTION_ID]).catch(() => undefined);
    await pool.query('delete from organizations where id = $1', [SEED_INSTITUTION_ID]).catch(() => undefined);
    for (const subject of [operatorSubject, inviteeSubject]) {
      await pool.query('delete from auth.users where id = $1', [subject]).catch(() => undefined);
    }
    await pool.end();
  });

  it('invites, accepts, lists and revokes', async () => {
    await pool.query(
      `insert into auth.users (id, email, aud, role, instance_id)
       values ($1, $2, 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000')`,
      [operatorSubject, operatorEmail],
    );
    await pool.query(
      `insert into auth.users (id, email, aud, role, instance_id)
       values ($1, $2, 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000')`,
      [inviteeSubject, inviteeEmail],
    );

    // The operator provisions first, so the institution exists and a person can
    // own the invitation.
    const operator = await provisionPerson(pool, { sub: operatorSubject, email: operatorEmail, exp: 0 }, 'Nadia Osei');
    created.personIds.push(operator.personId);
    created.actorIds.push(operator.actorId);

    const invitation = await createInvitation(pool, {
      organizationId: SEED_INSTITUTION_ID,
      email: inviteeEmail.toUpperCase(),
      role: 'member',
      createdByPersonId: operator.personId,
    });
    expect(invitation.token.length).toBeGreaterThan(20);
    expect(invitation.role).toBe('member');

    // Another account cannot accept it.
    await expect(
      acceptInvitation(pool, { sub: randomUUID(), email: 'stranger@example.test', exp: 0 }, invitation.token, 'Stranger')
    ).rejects.toMatchObject({ code: 'INVITATION_REJECTED', statusCode: 403 });

    const invitee = await provisionPerson(
      pool,
      { sub: inviteeSubject, email: inviteeEmail, exp: 0 },
      'Wanjiku Njoroge',
      { institutionId: SEED_INSTITUTION_ID, role: 'member' }
    );
    created.personIds.push(invitee.personId);
    created.actorIds.push(invitee.actorId);

    const accepted = await acceptInvitation(
      pool,
      { sub: inviteeSubject, email: inviteeEmail, exp: 0 },
      invitation.token,
      'Wanjiku Njoroge'
    );
    expect(accepted.actorId).toBe(invitee.actorId);

    const rows = await listMemberships(pool, SEED_INSTITUTION_ID);
    created.membershipIds.push(...rows.map((row) => row.id));
    expect(rows.some((row) => row.actorId === invitee.actorId)).toBe(true);

    // The same token cannot be used twice.
    await expect(
      acceptInvitation(pool, { sub: inviteeSubject, email: inviteeEmail, exp: 0 }, invitation.token, 'Wanjiku Njoroge')
    ).rejects.toMatchObject({ code: 'INVITATION_REJECTED', statusCode: 409 });

    const membership = rows.find((row) => row.actorId === invitee.actorId);
    expect(membership).toBeDefined();
    await revokeMembership(pool, membership!.id);

    const after = await listMemberships(pool, SEED_INSTITUTION_ID);
    expect(after.some((row) => row.actorId === invitee.actorId)).toBe(false);
  }, 120_000);
});
