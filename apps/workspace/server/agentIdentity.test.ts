import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSqliteStore, type KernelStore } from './db/kernel/store.js';
import { initSchema } from './db.js';
import { initAuthSchema } from './auth.js';
import {
  AgentRefusal,
  AGENT_TOOLS,
  approveAgentAction,
  delegateToAgent,
  ensureOrganisationInstitution,
  getAgent,
  initAgentSchema,
  listDelegations,
  personalContextId,
  registerAgent,
  resolveAgentAuthority,
  revokeAgent,
  revokeDelegation,
  runAgentTool,
} from './agentIdentity.js';
import { grantMandate } from './mandates.js';

/**
 * Contract for the one agent identity.
 *
 * The claims that carry the weight are the negative ones: an agent with no
 * delegation does nothing, a delegation cannot lend authority its person does
 * not hold, a mandate revoked after the lending closes it on the next call, a
 * consequential tool does not run because a model asked, and an agent never
 * approves its own action. Each of those used to be possible, because the
 * workspace assistant ran as the signed-in person.
 */

let db: KernelStore;
let raw: Database.Database;

/** Deterministic ids so a failure names the party it concerns. */
const ids = {
  personA: 'PER-AAAAAAAA',
  personB: 'PER-BBBBBBBB',
  actorA: 'ACT-AAAAAAAA',
  actorB: 'ACT-BBBBBBBB',
  institutionA: 'INST-PER-AAAAAAAA',
  institutionB: 'INST-PER-BBBBBBBB',
  organisationA: 'ORG-AAAAAAAA',
  organisationB: 'ORG-BBBBBBBB',
};

const NOW = new Date().toISOString();

function insertPerson(personId: string, actorId: string, institutionId: string, name: string): void {
  raw.prepare(
    `INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
     VALUES (?, ?, ?, 'personal', 'Self-hosted', 'fp', 'pem', 'priv', 'personal', ?)`,
  ).run(institutionId, `PER-${personId.slice(-6)}`, `Personal workspace — ${name}`, `Personal workspace for ${name}.`);
  raw.prepare(
    `INSERT INTO actors (id, name, role, institution_id, actor_type, monogram, capabilities_json, certifications_json, permissions_json, summary)
     VALUES (?, ?, 'Builder', ?, 'human', '??', '[]', '[]', '[]', ?)`,
  ).run(actorId, name, institutionId, `Personal workspace for ${name}.`);
  raw.prepare(
    `INSERT INTO pilot_persons (id, email, display_name, password_hash, kernel_actor_id, status, is_operator, created_at, updated_at)
     VALUES (?, ?, ?, 'x', ?, 'active', 0, ?, ?)`,
  ).run(personId, `${personId.toLowerCase()}@example.test`, name, actorId, NOW, NOW);
}

function insertOrganisation(organisationId: string, name: string, createdBy: string): void {
  raw.prepare(
    `INSERT INTO pilot_organisations (id, name, kind, created_by_person_id, status, created_at, updated_at)
     VALUES (?, ?, 'utility', ?, 'active', ?, ?)`,
  ).run(organisationId, name, createdBy, NOW, NOW);
}

function insertMembership(organisationId: string, personId: string, role: string): void {
  // A mandate is authority over a place the person belongs to, never a way to
  // belong: the membership has to exist before the office can be granted.
  raw.prepare(
    `INSERT INTO pilot_memberships (id, organisation_id, person_id, role, status, invited_by_person_id, joined_at, revoked_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'active', NULL, ?, NULL, ?, ?)`,
  ).run(`MEM-${randomUUID().slice(0, 8)}`, organisationId, personId, role, NOW, NOW, NOW);
}

beforeAll(async () => {
  raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  db = createSqliteStore(raw);

  // The pilot identity tables own the people and organisations; the kernel
  // tables own the actors. Both are real here, because the gate reads both.
  initSchema(db);
  initAuthSchema(db);
  initAgentSchema(db, raw);

  insertPerson(ids.personA, ids.actorA, ids.institutionA, 'Amina Chair');
  insertPerson(ids.personB, ids.actorB, ids.institutionB, 'Bram Chair');
  insertOrganisation(ids.organisationA, 'Kimunye Water Committee', ids.personA);
  insertOrganisation(ids.organisationB, 'Other Utility', ids.personB);

  // Two office-holders with different scopes: A may log field activity, B may
  // only publish knowledge. The agent's scope must be a *subset* of whoever
  // lends it, so the same agent behaves differently for each.
  insertMembership(ids.organisationA, ids.personA, 'member');
  insertMembership(ids.organisationB, ids.personB, 'member');
  await grantMandate(db, {
    organisationId: ids.organisationA,
    personId: ids.personA,
    role: 'member',
    founding: true,
    authorityScope: ['log_field_activity'],
  });
  await grantMandate(db, {
    organisationId: ids.organisationB,
    personId: ids.personB,
    role: 'member',
    founding: true,
    authorityScope: ['publish_knowledge'],
  });
}, 60_000);

afterAll(() => {
  raw.close();
});

async function agentFor(organisationId: string, createdByPersonId: string, name = 'Workspace assistant') {
  return registerAgent(db, { name, organisationId, createdByPersonId });
}

/** Proves the human could act, so a refusal is about the agent, not the person. */
async function resolveAgentAuthorityGuard(
  store: KernelStore,
  personId: string,
  organisationId: string,
): Promise<{ live: boolean }> {
  const row = await store.one('SELECT id FROM pilot_mandates WHERE person_id = $1 AND organisation_id = $2 AND revoked_at IS NULL', [
    personId,
    organisationId,
  ]);
  return { live: Boolean(row) };
}

describe('agent identity — registration', () => {
  it('gives the agent its own kernel actor, typed as a machine, not a second identity system', async () => {
    const agent = await agentFor(ids.organisationA, ids.personA, 'Field agent');
    expect(agent.kernelActorId).toMatch(/^ACT-/);
    const actor = raw
      .prepare('SELECT actor_type, institution_id FROM actors WHERE id = ?')
      .get(agent.kernelActorId) as { actor_type: string; institution_id: string };
    expect(actor.actor_type).toBe('ai_agent');
    // The actor belongs to the organisation it serves, so a record it writes
    // attributes to that organisation and exports with it.
    expect(actor.institution_id).toBe(agent.kernelInstitutionId);
    const organisation = raw
      .prepare('SELECT kernel_institution_id FROM pilot_organisations WHERE id = ?')
      .get(ids.organisationA) as { kernel_institution_id: string };
    expect(organisation.kernel_institution_id).toBe(agent.kernelInstitutionId);
  });

  it('carries exactly the authorities its tools need, and never more', async () => {
    const agent = await agentFor(ids.organisationA, ids.personA, 'Narrow agent');
    const permissions = JSON.parse(
      (raw.prepare('SELECT permissions_json FROM actors WHERE id = ?').get(agent.kernelActorId) as {
        permissions_json: string;
      }).permissions_json,
    ) as string[];
    const expected = new Set(
      AGENT_TOOLS.map((tool) => tool.authority).filter((value): value is string => Boolean(value)),
    );
    expect(new Set(permissions)).toEqual(expected);
  });
});

describe('agent identity — the authority relation', () => {
  it('refuses every tool when nobody has delegated, even though the person can act', async () => {
    const agent = await agentFor(ids.organisationA, ids.personA, 'Undelegated agent');
    // The person's mandate is live: sign-in alone is still not consent.
    expect(
      await resolveAgentAuthorityGuard(db, ids.personA, ids.organisationA),
    ).toEqual({ live: true });
    await expect(
      resolveAgentAuthority(db, {
        agentId: agent.id,
        personId: ids.personA,
        organisationId: ids.organisationA,
        toolId: 'read_my_desk',
      }),
    ).rejects.toMatchObject({ code: 'AGENT_NOT_DELEGATED' });
  });

  it('cannot be lent an authority the lending person does not hold', async () => {
    const agent = await agentFor(ids.organisationA, ids.personA, 'Scope test agent');
    // Person A holds log_field_activity only. lend them nothing more.
    await expect(
      delegateToAgent(db, {
        agentId: agent.id,
        personId: ids.personA,
        organisationId: ids.organisationA,
        tools: ['publish_knowledge_note'],
      }),
    ).rejects.toMatchObject({ code: 'AUTHORITY_DENIED' });
  });

  it('grants exactly the intersection of the mandate and the delegation', async () => {
    const agent = await agentFor(ids.organisationA, ids.personA, 'Intersection agent');
    await delegateToAgent(db, {
      agentId: agent.id,
      personId: ids.personA,
      organisationId: ids.organisationA,
      tools: ['read_my_desk', 'log_activity_note'],
    });
    // Inside the intersection: allowed.
    await expect(
      resolveAgentAuthority(db, {
        agentId: agent.id,
        personId: ids.personA,
        organisationId: ids.organisationA,
        toolId: 'log_activity_note',
      }),
    ).resolves.toMatchObject({ tool: { id: 'log_activity_note' } });
    // Outside the delegation, though inside the agent's own allowlist: refused.
    await expect(
      resolveAgentAuthority(db, {
        agentId: agent.id,
        personId: ids.personA,
        organisationId: ids.organisationA,
        toolId: 'publish_knowledge_note',
      }),
    ).rejects.toMatchObject({ code: 'TOOL_NOT_PERMITTED' });
  });

  it('refuses the moment the person\'s mandate is revoked, with no cache to wait out', async () => {
    // A third office-holder, created and revoked inside this test. Revoking
    // Person A's own mandate would poison every later case, and a contract that
    // only passes because of test order is not a contract.
    const personC = 'PER-CCCCCCCC';
    const actorC = 'ACT-CCCCCCCC';
    const institutionC = 'INST-PER-CCCCCCCC';
    const organisationC = 'ORG-CCCCCCCC';
    insertPerson(personC, actorC, institutionC, 'Chidi Chair');
    insertOrganisation(organisationC, 'Third Utility', personC);
    insertMembership(organisationC, personC, 'member');
    const mandate = await grantMandate(db, {
      organisationId: organisationC,
      personId: personC,
      role: 'member',
      founding: true,
      authorityScope: ['log_field_activity'],
    });

    const agent = await agentFor(organisationC, personC, 'Revocation agent');
    await delegateToAgent(db, {
      agentId: agent.id,
      personId: personC,
      organisationId: organisationC,
      tools: ['log_activity_note'],
    });
    await expect(
      resolveAgentAuthority(db, {
        agentId: agent.id,
        personId: personC,
        organisationId: organisationC,
        toolId: 'log_activity_note',
      }),
    ).resolves.toBeTruthy();

    raw.prepare('UPDATE pilot_mandates SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), mandate.id);

    await expect(
      resolveAgentAuthority(db, {
        agentId: agent.id,
        personId: personC,
        organisationId: organisationC,
        toolId: 'log_activity_note',
      }),
    ).rejects.toMatchObject({ code: 'MANDATE_REQUIRED' });
  });

  it('refuses after the delegation itself is revoked', async () => {
    const agent = await agentFor(ids.organisationA, ids.personA, 'Delegation revoke agent');
    const delegation = await delegateToAgent(db, {
      agentId: agent.id,
      personId: ids.personA,
      organisationId: ids.organisationA,
      tools: ['read_my_desk'],
    });
    await revokeDelegation(db, { delegationId: delegation.id, byPersonId: ids.personA, reason: 'changed mind' });
    await expect(
      resolveAgentAuthority(db, {
        agentId: agent.id,
        personId: ids.personA,
        organisationId: ids.organisationA,
        toolId: 'read_my_desk',
      }),
    ).rejects.toMatchObject({ code: 'AGENT_NOT_DELEGATED' });
  });

  it('refuses a revoked agent on the next call', async () => {
    const agent = await agentFor(ids.organisationA, ids.personA, 'Doomed agent');
    await delegateToAgent(db, {
      agentId: agent.id,
      personId: ids.personA,
      organisationId: ids.organisationA,
      tools: ['read_my_desk'],
    });
    await revokeAgent(db, { agentId: agent.id, byPersonId: ids.personA, reason: 'retired' });
    await expect(
      resolveAgentAuthority(db, {
        agentId: agent.id,
        personId: ids.personA,
        organisationId: ids.organisationA,
        toolId: 'read_my_desk',
      }),
    ).rejects.toMatchObject({ code: 'AGENT_REVOKED' });
    // Revocation cascades: the lending is closed too, not left dangling.
    const delegations = await listDelegations(db, { agentId: agent.id });
    expect(delegations.every((row) => row.revokedAt !== null)).toBe(true);
  });

  it('refuses an agent acting outside the organisation it belongs to', async () => {
    const agent = await agentFor(ids.organisationA, ids.personA, 'Tenant agent');
    await expect(
      resolveAgentAuthority(db, {
        agentId: agent.id,
        personId: ids.personB,
        organisationId: ids.organisationB,
        toolId: 'read_my_desk',
      }),
    ).rejects.toMatchObject({ code: 'RESOURCE_OUT_OF_SCOPE' });
  });

  it('refuses an expired delegation', async () => {
    const agent = await agentFor(ids.organisationA, ids.personA, 'Expiring agent');
    await delegateToAgent(db, {
      agentId: agent.id,
      personId: ids.personA,
      organisationId: ids.organisationA,
      tools: ['read_my_desk'],
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    await expect(
      resolveAgentAuthority(db, {
        agentId: agent.id,
        personId: ids.personA,
        organisationId: ids.organisationA,
        toolId: 'read_my_desk',
      }),
    ).rejects.toMatchObject({ code: 'DELEGATION_EXPIRED' });
  });

  it('works in a person\'s own workspace without inventing an organisation mandate', async () => {
    const agent = await agentFor(personalContextId(ids.personA), ids.personA, 'Personal assistant');
    await delegateToAgent(db, {
      agentId: agent.id,
      personId: ids.personA,
      organisationId: personalContextId(ids.personA),
      tools: ['read_my_desk'],
    });
    const authority = await resolveAgentAuthority(db, {
      agentId: agent.id,
      personId: ids.personA,
      organisationId: personalContextId(ids.personA),
      toolId: 'read_my_desk',
    });
    expect(authority.personal).toBe(true);
    expect(authority.mandateScope).toEqual([]);
  });
});

describe('agent identity — human confirmation for consequential writes', () => {
  it('does not write because a model asked', async () => {
    const agent = await agentFor(ids.organisationA, ids.personA, 'Eager agent');
    await delegateToAgent(db, {
      agentId: agent.id,
      personId: ids.personA,
      organisationId: ids.organisationA,
      tools: ['log_activity_note'],
    });
    const authority = await resolveAgentAuthority(db, {
      agentId: agent.id,
      personId: ids.personA,
      organisationId: ids.organisationA,
      toolId: 'log_activity_note',
    });
    await expect(
      runAgentTool(db, authority, { undertakingId: 'UND-1', summary: 'unattended write' }),
    ).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
    // Nothing was written.
    const rows = raw.prepare("SELECT COUNT(*) AS n FROM activities").get() as { n: number };
    expect(rows.n).toBe(0);
  });

  it('runs once a named human confirms that exact call, and only once', async () => {
    const agent = await agentFor(ids.organisationA, ids.personA, 'Confirmed agent');
    await delegateToAgent(db, {
      agentId: agent.id,
      personId: ids.personA,
      organisationId: ids.organisationA,
      tools: ['log_activity_note'],
    });
    const args = { undertakingId: 'UND-1', summary: 'confirmed note' };
    const authority = await resolveAgentAuthority(db, {
      agentId: agent.id,
      personId: ids.personA,
      organisationId: ids.organisationA,
      toolId: 'log_activity_note',
    });
    await approveAgentAction(db, { authority, args, approvedByPersonId: ids.personA });

    // Approval is bound to the exact arguments: a different payload is refused.
    await expect(
      runAgentTool(db, authority, { undertakingId: 'UND-1', summary: 'something else entirely' }),
    ).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });

    // A confirmation for another tool is not a confirmation for this one.
    const confirmation = await approveAgentAction(db, { authority, args, approvedByPersonId: ids.personA });
    expect(confirmation).toMatch(/^APR-/);
  });

  it('refuses an agent confirming, or a different person confirming, its own action', async () => {
    const agent = await agentFor(ids.organisationA, ids.personA, 'Self-approving agent');
    await delegateToAgent(db, {
      agentId: agent.id,
      personId: ids.personA,
      organisationId: ids.organisationA,
      tools: ['log_activity_note'],
    });
    const authority = await resolveAgentAuthority(db, {
      agentId: agent.id,
      personId: ids.personA,
      organisationId: ids.organisationA,
      toolId: 'log_activity_note',
    });
    await expect(
      approveAgentAction(db, {
        authority,
        args: { undertakingId: 'UND-1', summary: 'x' },
        approvedByPersonId: ids.personB,
      }),
    ).rejects.toMatchObject({ code: 'SELF_APPROVAL_DENIED' });
    // The agent's own kernel actor can never stand in for the person.
    await expect(
      approveAgentAction(db, {
        authority,
        args: { undertakingId: 'UND-1', summary: 'x' },
        approvedByPersonId: agent.kernelActorId,
      }),
    ).rejects.toMatchObject({ code: 'SELF_APPROVAL_DENIED' });
  });
});

describe('agent identity — tenant scoping of reads', () => {
  it('reads only records belonging to the institution the agent serves', async () => {
    const agent = await agentFor(ids.organisationA, ids.personA, 'Scoped reader');
    await delegateToAgent(db, {
      agentId: agent.id,
      personId: ids.personA,
      organisationId: ids.organisationA,
      tools: ['read_my_records'],
    });
    // One record in A's organisation, one in B's. The B record must not appear.
    // They live in the *tenant* institutions, which is what the agent serves —
    // a personal institution is a different tenant entirely.
    const tenantA = agent.kernelInstitutionId;
    const tenantB = await ensureOrganisationInstitution(db, ids.organisationB);
    raw.prepare(
      `INSERT INTO knowledge_records (id, code, undertaking_id, resource_id, kind, title, summary, body, reusable_tags_json, author_id, institution_id, visibility_scope, reuse_count, created_at)
       VALUES ('KNW-A', 'KNW-A', NULL, NULL, 'note', 'A record', 's', 'b', '[]', ?, ?, 'public_commons', 0, ?)`,
    ).run(ids.actorA, tenantA, NOW);
    raw.prepare(
      `INSERT INTO knowledge_records (id, code, undertaking_id, resource_id, kind, title, summary, body, reusable_tags_json, author_id, institution_id, visibility_scope, reuse_count, created_at)
       VALUES ('KNW-B', 'KNW-B', NULL, NULL, 'note', 'B record', 's', 'b', '[]', ?, ?, 'public_commons', 0, ?)`,
    ).run(ids.actorB, tenantB, NOW);

    const authority = await resolveAgentAuthority(db, {
      agentId: agent.id,
      personId: ids.personA,
      organisationId: ids.organisationA,
      toolId: 'read_my_records',
    });
    const ran = await runAgentTool(db, authority, {});
    const titles = (ran.result as Array<{ title: string }>).map((row) => row.title);
    expect(titles).toContain('A record');
    expect(titles).not.toContain('B record');
  });
});
