/**
 * One agent identity, modelled the way the rest of the workspace models actors.
 *
 * The workspace used to hold two answers to "who is the agent": the Connect
 * gateway scoped agents as kernel actors with their own class ceilings and
 * approvals, while the workspace assistant simply ran *as the signed-in
 * person*, inheriting all of that person's authority. A person who could
 * approve spending could therefore have an assistant that spent. This module
 * removes the second answer.
 *
 * An agent is a kernel actor (`actors.actor_type = 'ai_agent'`) with its own
 * institution row, so the same identity is what Connect's `agent_actors_json`
 * names, what `provenance_log.actor_type` records, and what an export names.
 * It holds no authority of its own beyond the narrow permission list its tools
 * map to. Everything it does is lent to it by a person, for one organisation,
 * under a delegation that can be revoked and that expires.
 *
 * The effective authority of any single call is the intersection of:
 *
 *   the person's live mandate scope (what the human may actually do)
 *   ∩ the agent's own permission list (what this agent can ever do)
 *   ∩ the delegation's tool list (what this human lent this agent)
 *   ∩ the organisation's tenant boundary (which records exist to touch)
 *   ∩ the tool's declared consequence (whether a human must confirm first)
 *
 * Any of those being empty is a refusal, never a fallback. There is no path
 * where an agent's authority is derived from its human's session.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { KernelStore } from './db/kernel/store.js';
import type { Router } from 'express';
import { Router as makeRouter } from 'express';
import { executeCommand, getActorOrThrow } from './engine.js';
import { resolveContext } from './mandates.js';

/* ------------------------------------------------------------------ tools -- */

export type AgentToolId =
  | 'go_to_workspace_area'
  | 'read_my_desk'
  | 'read_my_records'
  | 'log_activity_note'
  | 'publish_knowledge_note';

export interface AgentToolSpec {
  id: AgentToolId;
  label: string;
  /**
   * The kernel authority the tool exercises. Null means the tool touches no
   * records at all (navigation) and needs no grant.
   */
  authority: string | null;
  /** The kernel command the tool runs, when it writes. */
  command: string | null;
  /**
   * A consequential tool changes a record that other people rely on. It never
   * runs on the model's say-so: a named human confirms that exact call first.
   */
  consequential: boolean;
}

export const AGENT_TOOLS: readonly AgentToolSpec[] = [
  {
    id: 'go_to_workspace_area',
    label: 'Move the person to another workspace area',
    authority: null,
    command: null,
    consequential: false,
  },
  {
    id: 'read_my_desk',
    label: 'Read the undertakings on the desk',
    // Reading within the organisation the agent already serves needs no extra
    // kernel authority: the tenant boundary is the institution the agent's
    // actor belongs to, and no mandate role carries a "read" scope. Requiring
    // one would have made every read unusable, which is its own kind of lie.
    authority: null,
    command: null,
    consequential: false,
  },
  {
    id: 'read_my_records',
    label: 'Read records this desk may read',
    authority: null,
    command: null,
    consequential: false,
  },
  {
    id: 'log_activity_note',
    label: 'Log a field activity note',
    authority: 'log_field_activity',
    command: 'log_field_activity',
    consequential: true,
  },
  {
    id: 'publish_knowledge_note',
    label: 'Publish a knowledge record',
    authority: 'publish_knowledge',
    command: 'publish_knowledge_record',
    consequential: true,
  },
];

export function agentTool(id: string): AgentToolSpec | null {
  return AGENT_TOOLS.find((tool) => tool.id === id) ?? null;
}

/* -------------------------------------------------------------- refusals -- */

export type AgentRefusalCode =
  | 'AGENT_UNKNOWN'
  | 'AGENT_REVOKED'
  | 'AGENT_NOT_DELEGATED'
  | 'DELEGATION_REVOKED'
  | 'DELEGATION_EXPIRED'
  | 'TOOL_UNKNOWN'
  | 'TOOL_NOT_PERMITTED'
  | 'MANDATE_REQUIRED'
  | 'AUTHORITY_DENIED'
  | 'RESOURCE_OUT_OF_SCOPE'
  | 'APPROVAL_REQUIRED'
  | 'APPROVAL_STALE'
  | 'SELF_APPROVAL_DENIED';

export class AgentRefusal extends Error {
  constructor(
    readonly code: AgentRefusalCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'AgentRefusal';
  }
}

/* ----------------------------------------------------------------- schema -- */

/**
 * Column names of a table, or [] when it does not exist yet.
 *
 * Schema init is synchronous, so this cannot await the store's async port. It
 * takes whatever raw handle the caller already has: the prototype's SQLite
 * connection, or undefined on PostgreSQL, where this schema is applied by the
 * migration and no in-place repair happens at boot.
 *
 * `handle` is typed by the caller's own connection rather than described
 * structurally here: a guess at the shape compiles even when it is wrong, and
 * a wrong guess fails silently at exactly the moment a repair is needed.
 */
function columnsOf(handle: unknown, table: string): string[] {
  if (!handle) return [];
  try {
    const connection = handle as { prepare(sql: string): { all(): Array<{ name: string }> } };
    return connection.prepare(`SELECT name FROM pragma_table_info('${table}')`).all().map((row) => row.name);
  } catch {
    return [];
  }
}

export function initAgentSchema(db: KernelStore, rawHandle?: unknown): void {
  db.exec(`
    -- The agent as an identity: a name, an operator, and the organisation whose
    -- records it may ever be lent access to. Revocation is a field, not a delete,
    -- so the record of what an agent was survives it being switched off.
    CREATE TABLE IF NOT EXISTS pilot_agents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'workspace_assistant',
      publisher TEXT NOT NULL,
      organisation_id TEXT NOT NULL,
      kernel_actor_id TEXT NOT NULL,
      kernel_institution_id TEXT NOT NULL,
      tool_allowlist_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_by_person_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_by_person_id TEXT
    );

    CREATE UNIQUE INDEX IF NOT EXISTS pilot_agent_name_uq
      ON pilot_agents(organisation_id, name) WHERE revoked_at IS NULL;

    -- One lending of authority: this agent, for this person, in this organisation,
    -- for these tools, until this moment. A delegation never widens what the
    -- person holds; it narrows it.
    CREATE TABLE IF NOT EXISTS pilot_agent_delegations (
      id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL REFERENCES pilot_agents(id) ON DELETE CASCADE,
      organisation_id TEXT NOT NULL,
      person_id TEXT NOT NULL,
      mandate_id TEXT,
      tool_allowlist_json TEXT NOT NULL,
      expires_at TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_by_person_id TEXT,
      revoked_reason TEXT
    );

    CREATE UNIQUE INDEX IF NOT EXISTS pilot_agent_delegation_live_uq
      ON pilot_agent_delegations(agent_id, person_id, organisation_id)
      WHERE revoked_at IS NULL;

    -- The human's confirmation of one specific consequential call. Bound to the
    -- exact tool and arguments by hash, so a confirmation cannot be replayed
    -- against a different action.
    CREATE TABLE IF NOT EXISTS pilot_agent_approvals (
      id TEXT PRIMARY KEY,
      delegation_id TEXT NOT NULL REFERENCES pilot_agent_delegations(id) ON DELETE CASCADE,
      tool_id TEXT NOT NULL,
      arguments_hash TEXT NOT NULL,
      approved_by_person_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      consumed_at TEXT
    );
  `);

  // Additive: an export names the organisation by institution, and the bridge
  // did not exist. SQLite has no ADD COLUMN IF NOT EXISTS, so the failure of a
  // second application is the idempotent path.
  // The store's `exec` is async: a duplicate-column error arrives as a rejected
  // promise, not a thrown one, so it is handled with `.catch` and not a
  // try/catch — an unhandled rejection here killed the process on every boot
  // against a database that already had the column.
  void db
    .exec('ALTER TABLE pilot_organisations ADD COLUMN kernel_institution_id TEXT')
    .catch(() => {
      /* column already present */
    });
  void db
    .exec('ALTER TABLE knowledge_records ADD COLUMN generated_by_json TEXT')
    .catch(() => {
      /* column already present */
    });
  // An imported organisation has no `pilot_persons` row to point at, and the
  // person who created it lives in the exporting deployment, not here. The
  // export keeps their identity; this column keeps it legible on import.
  // SQLite cannot drop a NOT NULL or its foreign key in place, so the table is
  // rebuilt once, keeping every existing row. Done only when it is still
  // constrained, so a normal boot does nothing here.
  const organisationColumns = columnsOf(rawHandle, 'pilot_organisations');
  if (organisationColumns.length > 0 && !organisationColumns.includes('imported_origin_json')) {
    // The rebuild has to carry every column the table already had, including
    // the bridge added above in this same function, or it would undo it.
    //
    // The order matters and is the one SQLite documents for altering a table:
    // with foreign keys off, create the replacement, copy, drop, rename. A
    // plain RENAME first would rewrite every other table's REFERENCES to point
    // at the legacy name, and those references would then dangle.
    const hasBridge = organisationColumns.includes('kernel_institution_id');
    db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN;
      CREATE TABLE pilot_organisations_new (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        created_by_person_id TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        kernel_institution_id TEXT,
        imported_origin_json TEXT
      );
      INSERT INTO pilot_organisations_new (id, name, kind, created_by_person_id, status, created_at, updated_at, kernel_institution_id)
        SELECT id, name, kind, created_by_person_id, status, created_at, updated_at,
          ${hasBridge ? 'kernel_institution_id' : 'NULL'}
        FROM pilot_organisations;
      DROP TABLE pilot_organisations;
      ALTER TABLE pilot_organisations_new RENAME TO pilot_organisations;
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }
}

/* ------------------------------------------------------------------ types -- */

export interface AgentRecord {
  id: string;
  name: string;
  kind: string;
  publisher: string;
  organisationId: string;
  kernelActorId: string;
  kernelInstitutionId: string;
  tools: AgentToolId[];
  status: string;
  createdByPersonId: string;
  createdAt: string;
  revokedAt: string | null;
}

export interface DelegationRecord {
  id: string;
  agentId: string;
  organisationId: string;
  personId: string;
  mandateId: string | null;
  tools: AgentToolId[];
  expiresAt: string | null;
  status: string;
  createdAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
}

interface AgentRow {
  id: string;
  name: string;
  kind: string;
  publisher: string;
  organisation_id: string;
  kernel_actor_id: string;
  kernel_institution_id: string;
  tool_allowlist_json: string;
  status: string;
  created_by_person_id: string;
  created_at: string;
  revoked_at: string | null;
}

interface DelegationRow {
  id: string;
  agent_id: string;
  organisation_id: string;
  person_id: string;
  mandate_id: string | null;
  tool_allowlist_json: string;
  expires_at: string | null;
  status: string;
  created_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
}

function nowIso(): string {
  return new Date().toISOString();
}

/** The context an agent acts in. Personal means the person's own workspace. */
export function personalContextId(personId: string): string {
  return `personal:${personId}`;
}

function parseTools(raw: string): AgentToolId[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map(String).filter((id): id is AgentToolId => agentTool(id) !== null);
  } catch {
    return [];
  }
}

function mapAgent(row: AgentRow): AgentRecord {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    publisher: row.publisher,
    organisationId: row.organisation_id,
    kernelActorId: row.kernel_actor_id,
    kernelInstitutionId: row.kernel_institution_id,
    tools: parseTools(row.tool_allowlist_json),
    status: row.status,
    createdByPersonId: row.created_by_person_id,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
  };
}

function mapDelegation(row: DelegationRow): DelegationRecord {
  return {
    id: row.id,
    agentId: row.agent_id,
    organisationId: row.organisation_id,
    personId: row.person_id,
    mandateId: row.mandate_id,
    tools: parseTools(row.tool_allowlist_json),
    expiresAt: row.expires_at,
    status: row.status,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
    revokedReason: row.revoked_reason,
  };
}

/* ----------------------------------------------------------- registration -- */

export interface RegisterAgentInput {
  name: string;
  organisationId: string;
  createdByPersonId: string;
  kind?: string;
  publisher?: string;
  tools?: AgentToolId[];
}

/**
 * The kernel institution that stands for an organisation. The pilot's
 * organisation rows and the kernel's institution rows grew up separately; this
 * is the one bridge between them, created on demand and recorded on the
 * organisation so exports and attributions resolve to the same id afterwards.
 */
export async function ensureOrganisationInstitution(
  db: KernelStore,
  organisationId: string,
): Promise<string> {
  const row = await db.one<{ kernel_institution_id: string | null; name: string }>(
    'SELECT kernel_institution_id, name FROM pilot_organisations WHERE id = $1',
    [organisationId],
  );
  if (!row) {
    throw new AgentRefusal(
      'RESOURCE_OUT_OF_SCOPE',
      404,
      'That organisation does not exist, so there is no institution to attribute records to.',
    );
  }
  if (row.kernel_institution_id) return row.kernel_institution_id;

  const suffix = organisationId.replace(/[^A-Za-z0-9]/g, '').slice(-8).toUpperCase() || randomUUID().slice(0, 8).toUpperCase();
  const institutionId = `INST-ORG-${suffix}`;
  const existing = await db.one<{ id: string }>('SELECT id FROM institutions WHERE id = $1', [institutionId]);
  if (!existing) {
    await db.run(
      `INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
       VALUES ($1, $2, $3, 'organisation', 'Self-hosted', $4, $5, $6, 'institution', $7)`,
      [
        institutionId,
        `ORG-${suffix}`,
        row.name,
        'unverified',
        '',
        '',
        `Kernel institution for the organisation "${row.name}".`,
      ],
    );
  }
  await db.run('UPDATE pilot_organisations SET kernel_institution_id = $1 WHERE id = $2', [
    institutionId,
    organisationId,
  ]);
  return institutionId;
}

/**
 * The institution whose records an agent's actor belongs to. An organisation
 * context resolves to that organisation's kernel institution; a personal
 * context resolves to the person's own workspace institution, so an agent
 * acting in someone's private workspace writes into that workspace and nowhere
 * else.
 */
async function governingInstitution(
  db: KernelStore,
  organisationId: string,
  personId: string,
): Promise<string> {
  const personal = organisationId === personalContextId(personId);
  if (!personal) return ensureOrganisationInstitution(db, organisationId);
  const person = await db.one<{ kernel_actor_id: string | null }>(
    'SELECT kernel_actor_id FROM pilot_persons WHERE id = $1',
    [personId],
  );
  if (!person?.kernel_actor_id) {
    throw new AgentRefusal('MANDATE_REQUIRED', 403, 'That person has no kernel actor to lend authority from.');
  }
  const actor = await db.one<{ institution_id: string }>('SELECT institution_id FROM actors WHERE id = $1', [
    person.kernel_actor_id,
  ]);
  if (!actor) throw new AgentRefusal('MANDATE_REQUIRED', 403, 'That person has no kernel actor to lend authority from.');
  return actor.institution_id;
}

/**
 * Register an agent. It gets its own kernel actor, so nothing it does is
 * attributed to a person, and its permission list is exactly the authorities
 * its tools need — never more. The actor lives in the institution the agent
 * serves, so a record it writes belongs to that tenant and exports with it.
 */
export async function registerAgent(db: KernelStore, input: RegisterAgentInput): Promise<AgentRecord> {
  const name = String(input.name ?? '').trim();
  const organisationId = String(input.organisationId ?? '').trim();
  if (!name) throw new AgentRefusal('AGENT_UNKNOWN', 400, 'An agent needs a name.');
  if (!organisationId) throw new AgentRefusal('AGENT_UNKNOWN', 400, 'An agent needs an organisation.');

  const tools = (input.tools && input.tools.length > 0 ? input.tools : AGENT_TOOLS.map((tool) => tool.id))
    .filter((id) => agentTool(id) !== null);

  const existing = await db.one<AgentRow>(
    'SELECT * FROM pilot_agents WHERE organisation_id = $1 AND name = $2 AND revoked_at IS NULL',
    [organisationId, name],
  );
  if (existing) return mapAgent(existing);

  const id = `AGT-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
  const suffix = id.replace('AGT-', '').slice(0, 8);
  const institutionId = await governingInstitution(db, organisationId, input.createdByPersonId);
  const actorId = `ACT-${suffix}`;
  const monogram = name
    .split(/\s+/)
    .map((word) => word[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
  // The authorities the tools actually need. An agent that cannot do something
  // has no permission for it, even before the person's mandate is consulted.
  const permissions = Array.from(
    new Set(tools.map((id) => agentTool(id)?.authority).filter((value): value is string => Boolean(value))),
  );

  // The actor lives in the institution the agent serves. A record the agent
  // writes therefore belongs to that tenant, and exports with it.
  await db.run(
    `INSERT INTO actors (id, name, role, institution_id, actor_type, monogram, capabilities_json, certifications_json, permissions_json, summary)
     VALUES ($1, $2, 'Agent', $3, 'ai_agent', $4, $5, $6, $7, $8)`,
    [
      actorId,
      name,
      institutionId,
      monogram || 'AI',
      JSON.stringify(tools),
      JSON.stringify([]),
      JSON.stringify(permissions),
      `Agent operated by ${input.publisher ?? 'the workspace'}. Acts only under a delegation from a person.`,
    ],
  );

  const now = nowIso();
  await db.run(
    `INSERT INTO pilot_agents (id, name, kind, publisher, organisation_id, kernel_actor_id, kernel_institution_id,
       tool_allowlist_json, status, created_by_person_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active', $9, $10, $11)`,
    [
      id,
      name,
      input.kind ?? 'workspace_assistant',
      input.publisher ?? 'APT-LABS workspace',
      organisationId,
      actorId,
      institutionId,
      JSON.stringify(tools),
      input.createdByPersonId,
      now,
      now,
    ],
  );

  return (await getAgent(db, id)) as AgentRecord;
}

export async function getAgent(db: KernelStore, agentId: string): Promise<AgentRecord | null> {
  const row = await db.one<AgentRow>('SELECT * FROM pilot_agents WHERE id = $1', [agentId]);
  return row ? mapAgent(row) : null;
}

export async function listAgents(db: KernelStore, organisationId: string): Promise<AgentRecord[]> {
  const rows = await db.all<AgentRow>(
    'SELECT * FROM pilot_agents WHERE organisation_id = $1 ORDER BY created_at DESC',
    [organisationId],
  );
  return rows.map(mapAgent);
}

/* ------------------------------------------------------------ delegations -- */

export interface DelegateInput {
  agentId: string;
  personId: string;
  organisationId: string;
  tools?: AgentToolId[];
  expiresAt?: string | null;
  /** The mandate the person lends authority under. Null for a personal context. */
  mandateId?: string | null;
}

/**
 * Lend an agent a person's authority for one organisation.
 *
 * The delegation may only narrow: a tool the agent does not hold, or an
 * authority the person's mandate does not carry, is refused at the point of
 * lending rather than discovered at the point of use.
 */
export async function delegateToAgent(db: KernelStore, input: DelegateInput): Promise<DelegationRecord> {
  const agent = await getAgent(db, input.agentId);
  if (!agent) throw new AgentRefusal('AGENT_UNKNOWN', 404, 'That agent does not exist.');
  if (agent.status !== 'active' || agent.revokedAt) {
    throw new AgentRefusal('AGENT_REVOKED', 403, 'That agent has been revoked and cannot be given authority.');
  }
  if (agent.organisationId !== input.organisationId) {
    throw new AgentRefusal(
      'RESOURCE_OUT_OF_SCOPE',
      403,
      'That agent belongs to another organisation and cannot be lent authority in this one.',
    );
  }

  const personal = input.organisationId === personalContextId(input.personId);
  const mandate = personal ? null : await resolveContext(db, input.personId, input.organisationId);
  if (!personal && (!mandate || mandate.kind !== 'organisation')) {
    throw new AgentRefusal(
      'MANDATE_REQUIRED',
      403,
      'The person holds no live mandate in that organisation, so there is no authority to lend.',
    );
  }
  const liveMandateId = mandate && mandate.kind === 'organisation' ? mandate.mandate.id : null;
  const grantedScope = mandate && mandate.kind === 'organisation' ? mandate.mandate.authorityScope : [];

  const requested = (input.tools && input.tools.length > 0 ? input.tools : agent.tools).filter(
    (id) => agentTool(id) !== null,
  );
  const tools: AgentToolId[] = [];
  for (const toolId of requested) {
    const tool = agentTool(toolId);
    if (!tool) continue;
    if (!agent.tools.includes(toolId)) {
      throw new AgentRefusal(
        'TOOL_NOT_PERMITTED',
        403,
        `The agent "${agent.name}" does not hold the tool "${toolId}", so it cannot be delegated.`,
      );
    }
    if (tool.authority && !personal && !grantedScope.includes(tool.authority)) {
      throw new AgentRefusal(
        'AUTHORITY_DENIED',
        403,
        `The person's mandate does not carry "${tool.authority}", which the tool "${toolId}" needs. A delegation cannot lend what the person does not hold.`,
      );
    }
    tools.push(toolId);
  }
  if (tools.length === 0) {
    throw new AgentRefusal('TOOL_NOT_PERMITTED', 400, 'A delegation must name at least one tool.');
  }

  const existing = await db.one<DelegationRow>(
    `SELECT * FROM pilot_agent_delegations
     WHERE agent_id = $1 AND person_id = $2 AND organisation_id = $3 AND revoked_at IS NULL`,
    [input.agentId, input.personId, input.organisationId],
  );
  const now = nowIso();
  if (existing) {
    await db.run(
      `UPDATE pilot_agent_delegations SET tool_allowlist_json = $1, expires_at = $2, mandate_id = $3, updated_at = $4
       WHERE id = $5`,
      [JSON.stringify(tools), input.expiresAt ?? null, liveMandateId, now, existing.id],
    );
    return mapDelegation(
      (await db.one<DelegationRow>('SELECT * FROM pilot_agent_delegations WHERE id = $1', [existing.id])) as DelegationRow,
    );
  }

  const id = `DLG-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
  await db.run(
    `INSERT INTO pilot_agent_delegations (id, agent_id, organisation_id, person_id, mandate_id, tool_allowlist_json,
       expires_at, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9)`,
    [
      id,
      input.agentId,
      input.organisationId,
      input.personId,
      liveMandateId,
      JSON.stringify(tools),
      input.expiresAt ?? null,
      now,
      now,
    ],
  );
  return mapDelegation(
    (await db.one<DelegationRow>('SELECT * FROM pilot_agent_delegations WHERE id = $1', [id])) as DelegationRow,
  );
}

export async function listDelegations(
  db: KernelStore,
  filter: { agentId?: string; personId?: string; organisationId?: string },
): Promise<DelegationRecord[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.agentId) {
    params.push(filter.agentId);
    where.push(`agent_id = $${params.length}`);
  }
  if (filter.personId) {
    params.push(filter.personId);
    where.push(`person_id = $${params.length}`);
  }
  if (filter.organisationId) {
    params.push(filter.organisationId);
    where.push(`organisation_id = $${params.length}`);
  }
  const rows = await db.all<DelegationRow>(
    `SELECT * FROM pilot_agent_delegations ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC`,
    params,
  );
  return rows.map(mapDelegation);
}

/** Revoking a delegation takes effect on the next call, with no cache to wait out. */
export async function revokeDelegation(
  db: KernelStore,
  input: { delegationId: string; byPersonId: string; reason?: string },
): Promise<DelegationRecord> {
  const row = await db.one<DelegationRow>('SELECT * FROM pilot_agent_delegations WHERE id = $1', [
    input.delegationId,
  ]);
  if (!row) throw new AgentRefusal('AGENT_NOT_DELEGATED', 404, 'That delegation does not exist.');
  if (row.revoked_at) return mapDelegation(row);
  await db.run(
    `UPDATE pilot_agent_delegations SET revoked_at = $1, revoked_by_person_id = $2, revoked_reason = $3,
       status = 'revoked', updated_at = $4 WHERE id = $5`,
    [nowIso(), input.byPersonId, input.reason ?? 'Revoked by the person who lent it.', nowIso(), input.delegationId],
  );
  return mapDelegation(
    (await db.one<DelegationRow>('SELECT * FROM pilot_agent_delegations WHERE id = $1', [input.delegationId])) as DelegationRow,
  );
}

/** Revoking the agent itself ends every lending of its authority at once. */
export async function revokeAgent(
  db: KernelStore,
  input: { agentId: string; byPersonId: string; reason?: string },
): Promise<AgentRecord> {
  const agent = await getAgent(db, input.agentId);
  if (!agent) throw new AgentRefusal('AGENT_UNKNOWN', 404, 'That agent does not exist.');
  const now = nowIso();
  await db.run(
    `UPDATE pilot_agents SET status = 'revoked', revoked_at = $1, revoked_by_person_id = $2, updated_at = $3
     WHERE id = $4`,
    [now, input.byPersonId, now, input.agentId],
  );
  await db.run(
    `UPDATE pilot_agent_delegations SET revoked_at = $1, revoked_by_person_id = $2,
       revoked_reason = $3, status = 'revoked', updated_at = $4
     WHERE agent_id = $5 AND revoked_at IS NULL`,
    [now, input.byPersonId, input.reason ?? 'The agent was revoked.', now, input.agentId],
  );
  return (await getAgent(db, input.agentId)) as AgentRecord;
}

/* --------------------------------------------------------------- authority -- */

export interface AgentAuthority {
  agent: AgentRecord;
  delegation: DelegationRecord;
  /** The mandate as it stands at the moment of the call, not as it stood when lent. */
  mandateScope: string[];
  personal: boolean;
  organisationId: string;
  personId: string;
  tool: AgentToolSpec;
}

export interface ResolveInput {
  agentId: string;
  personId: string;
  organisationId: string;
  toolId: string;
}

/**
 * The single gate. Every agent call — read or write — passes through here, in
 * this order, and a failure at any step is a typed refusal. Nothing below
 * consults the person's session: the delegation is the only thing that speaks
 * for the person, and a revoked mandate closes it immediately.
 */
export async function resolveAgentAuthority(
  db: KernelStore,
  input: ResolveInput,
): Promise<AgentAuthority> {
  const tool = agentTool(input.toolId);
  if (!tool) throw new AgentRefusal('TOOL_UNKNOWN', 400, `There is no agent tool called "${input.toolId}".`);

  const agent = await getAgent(db, input.agentId);
  if (!agent) throw new AgentRefusal('AGENT_UNKNOWN', 404, 'That agent does not exist.');
  if (agent.status !== 'active' || agent.revokedAt) {
    throw new AgentRefusal('AGENT_REVOKED', 403, `The agent "${agent.name}" has been revoked.`);
  }
  if (agent.organisationId !== input.organisationId) {
    throw new AgentRefusal(
      'RESOURCE_OUT_OF_SCOPE',
      403,
      `The agent "${agent.name}" belongs to another organisation than the one being acted in.`,
    );
  }
  if (!agent.tools.includes(tool.id)) {
    throw new AgentRefusal(
      'TOOL_NOT_PERMITTED',
      403,
      `The agent "${agent.name}" does not hold the tool "${tool.id}".`,
    );
  }

  const delegationRow = await db.one<DelegationRow>(
    `SELECT * FROM pilot_agent_delegations
     WHERE agent_id = $1 AND person_id = $2 AND organisation_id = $3 AND revoked_at IS NULL`,
    [input.agentId, input.personId, input.organisationId],
  );
  if (!delegationRow) {
    throw new AgentRefusal(
      'AGENT_NOT_DELEGATED',
      403,
      `No one has delegated the agent "${agent.name}" to act for this person in this organisation.`,
    );
  }
  const delegation = mapDelegation(delegationRow);
  if (delegation.expiresAt && Date.parse(delegation.expiresAt) <= Date.now()) {
    throw new AgentRefusal('DELEGATION_EXPIRED', 403, 'The delegation under which this agent acts has expired.');
  }
  if (!delegation.tools.includes(tool.id)) {
    throw new AgentRefusal(
      'TOOL_NOT_PERMITTED',
      403,
      `The delegation does not lend the tool "${tool.id}" to this agent.`,
    );
  }

  const personal = input.organisationId === personalContextId(input.personId);
  let mandateScope: string[] = [];
  if (personal) {
    // In a person's own workspace the tenant boundary is that person. The
    // kernel actor still has to exist: authority is exercised, never assumed.
    const person = await db.one<{ kernel_actor_id: string | null }>(
      'SELECT kernel_actor_id FROM pilot_persons WHERE id = $1',
      [input.personId],
    );
    if (!person?.kernel_actor_id) {
      throw new AgentRefusal('MANDATE_REQUIRED', 403, 'That person has no kernel actor to lend authority from.');
    }
  } else {
    const context = await resolveContext(db, input.personId, input.organisationId);
    if (!context || context.kind !== 'organisation') {
      throw new AgentRefusal(
        'MANDATE_REQUIRED',
        403,
        'The person holds no live mandate in that organisation; the delegation lends nothing.',
      );
    }
    mandateScope = context.mandate.authorityScope;
    if (tool.authority && !mandateScope.includes(tool.authority)) {
      throw new AgentRefusal(
        'AUTHORITY_DENIED',
        403,
        `The person's mandate does not carry "${tool.authority}". The agent cannot exercise authority the person does not hold.`,
      );
    }
  }

  return {
    agent,
    delegation,
    mandateScope,
    personal,
    organisationId: input.organisationId,
    personId: input.personId,
    tool,
  };
}

/* --------------------------------------------------------------- approvals -- */

const APPROVAL_TTL_MS = 5 * 60 * 1000;

function argumentsHash(toolId: string, args: Record<string, unknown>): string {
  return createHash('sha256')
    .update(JSON.stringify({ toolId, args }))
    .digest('hex');
}

/**
 * A consequential tool does not run because the model asked. A human confirms
 * one exact call — same tool, same arguments — and that confirmation is spent
 * by the run so it cannot be used twice.
 */
export async function approveAgentAction(
  db: KernelStore,
  input: {
    authority: AgentAuthority;
    args: Record<string, unknown>;
    approvedByPersonId: string;
    now?: number;
  },
): Promise<string> {
  const { authority } = input;
  if (!authority.tool.consequential) {
    throw new AgentRefusal('APPROVAL_REQUIRED', 400, 'That tool does not need an approval.');
  }
  if (input.approvedByPersonId !== authority.personId) {
    throw new AgentRefusal(
      'SELF_APPROVAL_DENIED',
      403,
      'Only the person who lent the authority may confirm the action, and the agent may never confirm its own.',
    );
  }
  const now = input.now ?? Date.now();
  const id = `APR-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
  await db.run(
    `INSERT INTO pilot_agent_approvals (id, delegation_id, tool_id, arguments_hash, approved_by_person_id, created_at, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      id,
      authority.delegation.id,
      authority.tool.id,
      argumentsHash(authority.tool.id, input.args),
      input.approvedByPersonId,
      new Date(now).toISOString(),
      new Date(now + APPROVAL_TTL_MS).toISOString(),
    ],
  );
  return id;
}

async function consumeApproval(
  db: KernelStore,
  authority: AgentAuthority,
  args: Record<string, unknown>,
): Promise<void> {
  const expected = argumentsHash(authority.tool.id, args);
  const row = await db.one<{ id: string; expires_at: string; consumed_at: string | null }>(
    `SELECT id, expires_at, consumed_at FROM pilot_agent_approvals
     WHERE delegation_id = $1 AND tool_id = $2 AND arguments_hash = $3 AND consumed_at IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [authority.delegation.id, authority.tool.id, expected],
  );
  if (!row) {
    throw new AgentRefusal(
      'APPROVAL_REQUIRED',
      403,
      `"${authority.tool.label}" changes a record other people rely on. A person has to confirm this exact action before it runs.`,
    );
  }
  if (Date.parse(row.expires_at) <= Date.now()) {
    throw new AgentRefusal('APPROVAL_STALE', 403, 'That confirmation has expired. Ask the person again.');
  }
  await db.run('UPDATE pilot_agent_approvals SET consumed_at = $1 WHERE id = $2', [nowIso(), row.id]);
}

/* ---------------------------------------------------------------- actions -- */

export interface AgentActionResult {
  tool: string;
  consequence: 'read' | 'write';
  result: unknown;
  provenanceSeq: number | null;
}

/**
 * Run one tool inside the authority the gate resolved. Reads are scoped to the
 * person and their organisation; writes go through the kernel command path, so
 * the provenance entry, the idempotency check and the refusal behaviour are the
 * workspace's own and not a second, weaker copy of them.
 */
export async function runAgentTool(
  db: KernelStore,
  authority: AgentAuthority,
  args: Record<string, unknown>,
): Promise<AgentActionResult> {
  const tenant = await tenantInstitution(db, authority);
  switch (authority.tool.id) {
    case 'go_to_workspace_area': {
      return { tool: authority.tool.id, consequence: 'read', result: { movedTo: String(args.area ?? '') }, provenanceSeq: null };
    }
    case 'read_my_desk': {
      // Scoped to the tenant, which is the organisation the agent serves (or
      // the person's own workspace). The previous version read the person's
      // whole desk across every tenant.
      const rows = await db.all<{ id: string; title: string; current_stage: string }>(
        `SELECT id, title, current_stage FROM undertakings
         WHERE lead_institution_id = $1
         ORDER BY updated_at DESC LIMIT 20`,
        [tenant],
      );
      return {
        tool: authority.tool.id,
        consequence: 'read',
        result: rows.map((row) => ({ id: row.id, title: row.title, stage: row.current_stage })),
        provenanceSeq: null,
      };
    }
    case 'read_my_records': {
      // Scoped by the same tenant. The earlier version returned every knowledge
      // record in the database, a cross-tenant disclosure the moment a second
      // organisation exists.
      const rows = await db.all<{ id: string; title: string; created_at: string }>(
        `SELECT id, title, created_at FROM knowledge_records
         WHERE institution_id = $1
         ORDER BY created_at DESC LIMIT 20`,
        [tenant],
      );
      return {
        tool: authority.tool.id,
        consequence: 'read',
        result: rows.map((row) => ({ id: row.id, title: row.title, createdAt: row.created_at })),
        provenanceSeq: null,
      };
    }
    case 'log_activity_note': {
      await consumeApproval(db, authority, args);
      const result = await executeKernel(db, authority, {
        undertakingId: String(args.undertakingId ?? ''),
        summary: String(args.summary ?? ''),
        activityType: String(args.activityType ?? 'note'),
      });
      return { tool: authority.tool.id, consequence: 'write', result, provenanceSeq: numberOf(result.provenanceSeq) };
    }
    case 'publish_knowledge_note': {
      await consumeApproval(db, authority, args);
      const result = await executeKernel(db, authority, {
        title: String(args.title ?? ''),
        summary: String(args.summary ?? ''),
        body: String(args.body ?? args.summary ?? ''),
        kind: String(args.kind ?? 'note'),
        reusableTags: Array.isArray(args.reusableTags) ? args.reusableTags : [],
        // The authorship is the agent's, and it says so on the record.
        generatedBy: authorship(authority, args),
      });
      return { tool: authority.tool.id, consequence: 'write', result, provenanceSeq: numberOf(result.provenanceSeq) };
    }
    default:
      throw new AgentRefusal('TOOL_UNKNOWN', 400, `There is no agent tool called "${authority.tool.id}".`);
  }
}

/**
 * The tenant whose records this call may touch.
 *
 * The agent's *actor* belongs to the organisation's institution, because a
 * record it writes must attribute to that tenant. Reads are the same question
 * asked the other way: person A acting in organisation A may read A's desk,
 * never keyed on the agent's own institution id, which exists for attribution
 * rather than for scoping. A personal context resolves to the person's own
 * workspace institution.
 */
async function tenantInstitution(db: KernelStore, authority: AgentAuthority): Promise<string> {
  if (!authority.personal) return ensureOrganisationInstitution(db, authority.organisationId);
  const person = await db.one<{ kernel_actor_id: string | null }>(
    'SELECT kernel_actor_id FROM pilot_persons WHERE id = $1',
    [authority.personId],
  );
  if (!person?.kernel_actor_id) {
    throw new AgentRefusal('MANDATE_REQUIRED', 403, 'That person has no kernel actor to lend authority from.');
  }
  const actor = await db.one<{ institution_id: string }>('SELECT institution_id FROM actors WHERE id = $1', [
    person.kernel_actor_id,
  ]);
  if (!actor) throw new AgentRefusal('MANDATE_REQUIRED', 403, 'That person has no kernel actor to lend authority from.');
  return actor.institution_id;
}

function numberOf(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

/** The typed authorship stamped on a record the agent wrote. */
export function authorship(authority: AgentAuthority, args: Record<string, unknown>): Record<string, unknown> {
  return {
    agentId: authority.agent.id,
    agentName: authority.agent.name,
    delegationId: authority.delegation.id,
    initiatedByPersonId: authority.personId,
    organisationId: authority.organisationId,
    tool: authority.tool.id,
    model: typeof args.model === 'string' ? args.model : null,
  };
}

/**
 * Writes go through `executeCommand` with the *agent's* actor id and the
 * organisation it is acting for. The kernel therefore records `actor_type =
 * 'ai_agent'` on the provenance entry, and the represented organisation and its
 * mandate alongside it: the entry says the agent acted, and for whom.
 */
async function executeKernel(
  db: KernelStore,
  authority: AgentAuthority,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  await getActorOrThrow(db, authority.agent.kernelActorId);
  const organisationId = authority.personal ? null : authority.organisationId;
  const mandateId = organisationId ? authority.delegation.mandateId : null;
  const result = await executeCommand(db, {
    actorId: authority.agent.kernelActorId,
    command: authority.tool.command as string,
    payload,
    representation:
      organisationId && mandateId ? { organisationId, mandateId } : undefined,
  });
  // Read the entry the kernel just wrote, so the caller can name the exact
  // provenance row rather than assert that one exists.
  const written = await db.one<{ seq: number }>(
    `SELECT seq FROM provenance_log WHERE actor_id = $1 AND command_name = $2 ORDER BY seq DESC LIMIT 1`,
    [authority.agent.kernelActorId, authority.tool.command],
  );
  return { ...result, provenanceSeq: written?.seq ?? null };
}

/* ----------------------------------------------------------------- routes -- */

/**
 * Mounted by `index.ts`. Paths carry the whole route so the module owns its own
 * surface; the mount point is `/api`.
 */
export function agentIdentityRouter(db: KernelStore): Router {
  const router = makeRouter();

  const fail = (res: import('express').Response, err: unknown): void => {
    if (err instanceof AgentRefusal) {
      res.status(err.statusCode).json({ error: err.code, message: err.message });
      return;
    }
    const message = err instanceof Error ? err.message : 'The agent request failed.';
    res.status(500).json({ error: 'AGENT_FAILED', message });
  };

  // Who an agent is, what it holds, and who has lent it anything. This is the
  // inspector's read: one call, no second identity system to reconcile.
  router.get('/agents/:agentId', async (req, res) => {
    try {
      const agent = await getAgent(db, String(req.params.agentId));
      if (!agent) throw new AgentRefusal('AGENT_UNKNOWN', 404, 'That agent does not exist.');
      res.json({
        agent,
        delegations: await listDelegations(db, { agentId: agent.id }),
        tools: AGENT_TOOLS,
      });
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/organisations/:organisationId/agents', async (req, res) => {
    try {
      res.json({ agents: await listAgents(db, String(req.params.organisationId)) });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/organisations/:organisationId/agents', async (req, res) => {
    try {
      const created = await registerAgent(db, {
        name: String(req.body?.name ?? ''),
        organisationId: String(req.params.organisationId),
        createdByPersonId: String(req.body?.createdByPersonId ?? ''),
        kind: req.body?.kind ? String(req.body.kind) : undefined,
        publisher: req.body?.publisher ? String(req.body.publisher) : undefined,
        tools: Array.isArray(req.body?.tools) ? req.body.tools.map(String) : undefined,
      });
      res.status(201).json({ agent: created });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/agents/:agentId/delegations', async (req, res) => {
    try {
      const delegation = await delegateToAgent(db, {
        agentId: String(req.params.agentId),
        personId: String(req.body?.personId ?? ''),
        organisationId: String(req.body?.organisationId ?? ''),
        tools: Array.isArray(req.body?.tools) ? req.body.tools.map(String) : undefined,
        expiresAt: req.body?.expiresAt ? String(req.body.expiresAt) : null,
      });
      res.status(201).json({ delegation });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/agent-delegations/:delegationId/revoke', async (req, res) => {
    try {
      const delegation = await revokeDelegation(db, {
        delegationId: String(req.params.delegationId),
        byPersonId: String(req.body?.personId ?? ''),
        reason: req.body?.reason ? String(req.body.reason) : undefined,
      });
      res.json({ delegation });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/agents/:agentId/revoke', async (req, res) => {
    try {
      const agent = await revokeAgent(db, {
        agentId: String(req.params.agentId),
        byPersonId: String(req.body?.personId ?? ''),
        reason: req.body?.reason ? String(req.body.reason) : undefined,
      });
      res.json({ agent });
    } catch (err) {
      fail(res, err);
    }
  });

  // A human confirms one exact consequential call. Kept separate from the run so
  // the confirmation is a recorded human act, not a flag on a model request.
  router.post('/agent-delegations/:delegationId/approve', async (req, res) => {
    try {
      const authority = await resolveAgentAuthority(db, {
        agentId: String(req.body?.agentId ?? ''),
        personId: String(req.body?.personId ?? ''),
        organisationId: String(req.body?.organisationId ?? ''),
        toolId: String(req.body?.toolId ?? ''),
      });
      if (authority.delegation.id !== String(req.params.delegationId)) {
        throw new AgentRefusal('AGENT_NOT_DELEGATED', 403, 'That delegation is not the one in force.');
      }
      const approvalId = await approveAgentAction(db, {
        authority,
        args: (req.body?.args ?? {}) as Record<string, unknown>,
        approvedByPersonId: String(req.body?.personId ?? ''),
      });
      res.status(201).json({ approvalId });
    } catch (err) {
      fail(res, err);
    }
  });

  return router;
}
