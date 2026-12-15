/**
 * The agent gateway: what a caller may discover, and what may run.
 *
 * Three rules are structural:
 *
 *   Discovery is filtered before it is shown. An agent sees only the tools its
 *   own authority allows: live connections it may use, scopes it holds, and a
 *   class ceiling the connection owner set. A tool the agent cannot run is
 *   either absent or listed with the refusal that explains it.
 *   The model never authorises. Every call re-checks the connection, the
 *   owner, the scopes and the class here, in this process.
 *   Consequential actions wait for a human. A write that changes something
 *   outside, or opens a record in My Work, needs an approval row first.
 *
 * Every call lands in connect_tool_calls, allowed or refused. A refusal is a
 * record, not a shrug.
 */
import crypto from 'node:crypto';
import type { KernelStore } from './db/kernel/store.js';
import {
  ConnectionError,
  classAtMost,
  getConnection,
  listConnections,
  requireLiveConnection,
  type Connection,
} from './connections.js';
import { catalogEntries, type CatalogEntry, type CatalogTool, type ToolClass } from './adapters.js';
import { ktdaExecutors } from './ktda.js';

/* ---------- errors ---------- */

export class GatewayError extends Error {
  constructor(
    readonly code: string,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'GatewayError';
    this.statusCode = statusCode;
  }
}

/* ---------- the caller ---------- */

export interface ActorOrganisation {
  organisationId: string;
  role: string;
  mandateId: string;
}

export interface GatewayActor {
  personId: string;
  /** The kernel actor, needed for any write. Null for a session without one. */
  actorId: string | null;
  isOperator: boolean;
  organisations: ActorOrganisation[];
}

/* ---------- schema ---------- */

export async function initGatewaySchema(db: KernelStore): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS connect_tool_calls (
      id TEXT PRIMARY KEY,
      tool_id TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      tool_class TEXT NOT NULL,
      actor_person_id TEXT,
      actor_kind TEXT NOT NULL,
      status TEXT NOT NULL,
      code TEXT,
      message TEXT,
      approval_id TEXT,
      idempotency_key TEXT,
      payload_hash TEXT,
      result_ref TEXT,
      duration_ms INTEGER,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS connect_tool_calls_tool_idx ON connect_tool_calls(tool_id, created_at);
    CREATE INDEX IF NOT EXISTS connect_tool_calls_conn_idx ON connect_tool_calls(connection_id, created_at);
    CREATE INDEX IF NOT EXISTS connect_tool_calls_idem_idx ON connect_tool_calls(idempotency_key);

    CREATE TABLE IF NOT EXISTS connect_approvals (
      id TEXT PRIMARY KEY,
      tool_id TEXT NOT NULL,
      connection_id TEXT NOT NULL,
      requested_by_person_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      status TEXT NOT NULL,
      decided_by_person_id TEXT,
      decision_reason TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      decided_at TEXT
    );
    CREATE INDEX IF NOT EXISTS connect_approvals_status_idx ON connect_approvals(status, created_at);
  `);
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

/* ---------- visibility ---------- */

/**
 * May this person see and use this connection at all? A personal connection is
 * the owner's alone. An institutional one belongs to everyone the mandate
 * covers. A machine one needs an operator, or the institution that owns it.
 */
export function mayUse(connection: Connection, actor: GatewayActor): { allowed: boolean; reason: string | null } {
  if (connection.kind === 'personal') {
    return connection.ownerId === actor.personId
      ? { allowed: true, reason: null }
      : { allowed: false, reason: 'a personal connection belongs to its owner' };
  }
  if (connection.kind === 'institutional') {
    const held = actor.organisations.some((org) => org.organisationId === connection.ownerId);
    return held
      ? { allowed: true, reason: null }
      : { allowed: false, reason: 'you hold no mandate in the owning organisation' };
  }
  if (actor.isOperator || actor.organisations.some((org) => org.organisationId === connection.ownerId)) {
    return { allowed: true, reason: null };
  }
  return { allowed: false, reason: 'a machine connection needs an operator or the owning institution' };
}

/** Who an agent call may be attributed to, for the execution registry. */
export type ActorKind = 'person' | 'agent' | 'key';

export interface ToolDescriptor extends CatalogTool {
  connectionId: string;
  provider: string;
  /** Scopes the connection actually holds, for the panel to show. */
  heldScopes: string[];
  maxClass: ToolClass;
  available: boolean;
  refusal: string | null;
  freshnessMinutes: number | null;
}

function describe(connection: Connection, entry: CatalogEntry): ToolDescriptor[] {
  return entry.tools.map((tool) => {
    const missingScopes = tool.scopes.filter((scope) => !connection.scopes.includes(scope));
    // A credential is needed only when the auth method names one. A signed drop
    // folder needs no secret, and asking for one would be theatre.
    const needsCredential = /vault|credential|token|key|oauth|certificate/i.test(connection.authMethod);
    let refusal: string | null = null;
    if (missingScopes.length) refusal = `scope not held: ${missingScopes.join(', ')}`;
    else if (!classAtMost(tool.class, connection.maxClass)) refusal = `above the ${connection.maxClass} ceiling`;
    else if (!tool.wired) refusal = 'not wired in this build';
    else if (needsCredential && !connection.credentialRef) refusal = 'no credential in the vault';
    return {
      ...tool,
      connectionId: connection.id,
      provider: connection.provider,
      heldScopes: connection.scopes,
      maxClass: connection.maxClass,
      available: refusal === null,
      refusal,
      freshnessMinutes: connection.freshnessMinutes,
    };
  });
}

/**
 * What this actor may discover. Connections that are not live, not
 * agent-visible, or not usable are reported as refusals with a reason, so the
 * panel can show why a tool is missing instead of leaving a silent gap.
 */
export async function discoverTools(
  db: KernelStore,
  actor: GatewayActor,
): Promise<{ tools: ToolDescriptor[]; refused: Array<{ connectionId: string; provider: string; reason: string }>; connections: number }> {
  const entries = new Map(catalogEntries().map((entry) => [entry.id, entry]));
  const all = await listConnections(db);
  const tools: ToolDescriptor[] = [];
  const refused: Array<{ connectionId: string; provider: string; reason: string }> = [];

  for (const connection of all) {
    const entry = entries.get(connection.catalogId) ?? null;
    if (!entry) {
      refused.push({ connectionId: connection.id, provider: connection.provider, reason: 'not in the catalog' });
      continue;
    }
    if (connection.status !== 'active') {
      refused.push({ connectionId: connection.id, provider: connection.provider, reason: `connection is ${connection.status}` });
      continue;
    }
    if (!connection.agentDiscoverable) {
      refused.push({ connectionId: connection.id, provider: connection.provider, reason: 'agent access is off' });
      continue;
    }
    const named = connection.agentActors;
    if (named.length && !named.includes('person:' + actor.personId) && !named.includes('operator') &&
        !named.some((id) => id.startsWith('org:') && actor.organisations.some((org) => 'org:' + org.organisationId === id))) {
      refused.push({ connectionId: connection.id, provider: connection.provider, reason: 'not on the agent list' });
      continue;
    }
    const gate = mayUse(connection, actor);
    if (!gate.allowed) {
      refused.push({ connectionId: connection.id, provider: connection.provider, reason: gate.reason as string });
      continue;
    }
    tools.push(...describe(connection, entry));
  }
  return { tools, refused, connections: all.length };
}

export async function findConnectionForTool(db: KernelStore, toolId: string): Promise<{ connection: Connection; entry: CatalogEntry; tool: CatalogTool } | null> {
  const entries = new Map(catalogEntries().map((entry) => [entry.id, entry]));
  const all = await listConnections(db);
  for (const connection of all) {
    const entry = entries.get(connection.catalogId);
    const tool = entry?.tools.find((item) => item.id === toolId);
    if (entry && tool) return { connection, entry, tool };
  }
  return null;
}

/* ---------- approvals ---------- */

export interface Approval {
  id: string;
  toolId: string;
  connectionId: string;
  requestedByPersonId: string;
  payloadHash: string;
  status: 'pending' | 'approved' | 'refused' | 'expired';
  decidedByPersonId: string | null;
  decisionReason: string | null;
  expiresAt: string;
  createdAt: string;
  decidedAt: string | null;
}

interface ApprovalRow {
  id: string;
  tool_id: string;
  connection_id: string;
  requested_by_person_id: string;
  payload_json: string;
  payload_hash: string;
  status: string;
  decided_by_person_id: string | null;
  decision_reason: string | null;
  expires_at: string;
  created_at: string;
  decided_at: string | null;
}

function mapApproval(row: ApprovalRow): Approval {
  return {
    id: row.id,
    toolId: row.tool_id,
    connectionId: row.connection_id,
    requestedByPersonId: row.requested_by_person_id,
    payloadHash: row.payload_hash,
    status: row.status as Approval['status'],
    decidedByPersonId: row.decided_by_person_id,
    decisionReason: row.decision_reason,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
  };
}

export const APPROVAL_TTL_MS = 30 * 60_000;

export async function requestApproval(
  db: KernelStore,
  input: { toolId: string; connectionId: string; requestedByPersonId: string; payload: Record<string, unknown> },
): Promise<Approval> {
  const id = newId('APR');
  const payloadHash = sha256Hex(JSON.stringify(input.payload));
  const expiresAt = new Date(Date.now() + APPROVAL_TTL_MS).toISOString();
  // One pending approval per tool and payload: a second request points at the first.
  const open = await db.one<ApprovalRow>(
    `SELECT * FROM connect_approvals WHERE tool_id = $1 AND payload_hash = $2 AND status = 'pending'`,
    [input.toolId, payloadHash],
  );
  if (open) return mapApproval(open);
  await db.run(
    `INSERT INTO connect_approvals
       (id, tool_id, connection_id, requested_by_person_id, payload_json, payload_hash, status,
        decided_by_person_id, decision_reason, expires_at, created_at, decided_at)
     VALUES ($1,$2,$3,$4,$5,$6,'pending',NULL,NULL,$7,$8,NULL)`,
    [id, input.toolId, input.connectionId, input.requestedByPersonId, JSON.stringify(input.payload), payloadHash, expiresAt, nowIso()],
  );
  return mapApproval((await db.one<ApprovalRow>('SELECT * FROM connect_approvals WHERE id = $1', [id])) as ApprovalRow);
}

/**
 * Decide an approval. Only the connection owner, a mandate holder in the
 * owning organisation, or an operator may decide, and never the person who
 * asked: a request you approve yourself is not a check.
 */
export async function decideApproval(
  db: KernelStore,
  approvalId: string,
  actor: GatewayActor,
  decision: 'approved' | 'refused',
  reason = '',
): Promise<Approval> {
  const row = await db.one<ApprovalRow>('SELECT * FROM connect_approvals WHERE id = $1', [approvalId]);
  if (!row) throw new GatewayError('NOT_FOUND', 404, 'That approval does not exist.');
  if (row.status !== 'pending') throw new GatewayError('ALREADY_DECIDED', 409, 'That approval was already decided.');
  if (row.requested_by_person_id === actor.personId) {
    throw new GatewayError('SELF_APPROVAL_DENIED', 403, 'You cannot approve your own consequential action.');
  }
  const connection = await getConnection(db, row.connection_id);
  if (!connection) throw new GatewayError('NOT_FOUND', 404, 'The connection behind that approval is gone.');
  const gate = mayUse(connection, actor);
  if (!gate.allowed) throw new GatewayError('AUTHORITY_DENIED', 403, gate.reason as string);

  await db.run(
    'UPDATE connect_approvals SET status = $1, decided_by_person_id = $2, decision_reason = $3, decided_at = $4 WHERE id = $5',
    [decision, actor.personId, reason, nowIso(), approvalId],
  );
  return mapApproval((await db.one<ApprovalRow>('SELECT * FROM connect_approvals WHERE id = $1', [approvalId])) as ApprovalRow);
}

export async function listApprovals(db: KernelStore, status?: Approval['status'], limit = 40): Promise<Approval[]> {
  const capped = Math.min(Math.max(Number(limit) || 40, 1), 200);
  const rows = status
    ? await db.all<ApprovalRow>('SELECT * FROM connect_approvals WHERE status = $1 ORDER BY created_at DESC LIMIT $2', [status, capped])
    : await db.all<ApprovalRow>('SELECT * FROM connect_approvals ORDER BY created_at DESC LIMIT $1', [capped]);
  return rows.map(mapApproval);
}

/* ---------- execution ---------- */

export interface ExecutorContext {
  db: KernelStore;
  connection: Connection;
  actor: GatewayActor;
  args: Record<string, unknown>;
  approvalId: string | null;
}

export interface ExecutorOutcome {
  result: unknown;
  /** What the run produced that another view can point at, e.g. an intention id. */
  resultRef?: string | null;
}

export type ToolExecutor = (context: ExecutorContext) => Promise<ExecutorOutcome>;

export interface ToolCallResult {
  status: 'executed' | 'awaiting_approval' | 'refused';
  callId: string;
  toolId: string;
  toolClass: ToolClass;
  code: string | null;
  message: string | null;
  approvalId: string | null;
  result: unknown;
  durationMs: number;
}

interface ToolCallRow {
  id: string;
  tool_id: string;
  connection_id: string;
  tool_class: string;
  actor_person_id: string | null;
  actor_kind: string;
  status: string;
  code: string | null;
  message: string | null;
  approval_id: string | null;
  idempotency_key: string | null;
  payload_hash: string;
  result_ref: string | null;
  duration_ms: number | null;
  created_at: string;
}

async function recordCall(
  db: KernelStore,
  row: Omit<ToolCallRow, 'created_at'>,
): Promise<void> {
  await db.run(
    `INSERT INTO connect_tool_calls
       (id, tool_id, connection_id, tool_class, actor_person_id, actor_kind, status, code, message,
        approval_id, idempotency_key, payload_hash, result_ref, duration_ms, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [
      row.id, row.tool_id, row.connection_id, row.tool_class, row.actor_person_id, row.actor_kind,
      row.status, row.code, row.message, row.approval_id, row.idempotency_key, row.payload_hash,
      row.result_ref, row.duration_ms, nowIso(),
    ],
  );
}

export interface ToolCallInput {
  toolId: string;
  args?: Record<string, unknown>;
  actor: GatewayActor;
  idempotencyKey?: string;
  approvalId?: string;
  /** 'agent' when a model proposed the call, 'person' when a human pressed it. */
  actorKind?: ActorKind;
}

/**
 * One call, checked end to end. The order matters: the connection must be live,
 * the caller must be allowed, the scopes and the class must hold, and a
 * consequential tool must carry an approved human decision. Nothing after that
 * point is a matter of trust in the caller.
 */
export async function callTool(db: KernelStore, input: ToolCallInput): Promise<ToolCallResult> {
  const started = Date.now();
  const toolId = String(input.toolId ?? '').trim();
  const args = input.args ?? {};
  const actorKind: ActorKind = input.actorKind ?? 'person';
  const payloadHash = sha256Hex(JSON.stringify(args));

  const found = await findConnectionForTool(db, toolId);
  if (!found) {
    throw new GatewayError('TOOL_NOT_FOUND', 404, 'No connection offers that tool.');
  }
  const { connection, entry, tool } = found;

  // A repeat of an executed call with the same key returns the first answer.
  if (input.idempotencyKey) {
    const prior = await db.one<ToolCallRow>(
      `SELECT * FROM connect_tool_calls WHERE idempotency_key = $1 AND tool_id = $2 AND status = 'executed'`,
      [input.idempotencyKey, toolId],
    );
    if (prior) {
      return {
        status: 'executed',
        callId: prior.id,
        toolId,
        toolClass: prior.tool_class as ToolClass,
        code: null,
        message: 'Replayed from the idempotency key.',
        approvalId: prior.approval_id,
        result: { resultRef: prior.result_ref, replayed: true },
        durationMs: 0,
      };
    }
  }

  const refuse = async (code: string, message: string, status: ToolCallResult['status'] = 'refused') => {
    await recordCall(db, {
      id: newId('CALL'),
      tool_id: toolId,
      connection_id: connection.id,
      tool_class: tool.class,
      actor_person_id: input.actor.personId,
      actor_kind: actorKind,
      status,
      code,
      message,
      approval_id: input.approvalId ?? null,
      idempotency_key: input.idempotencyKey ?? null,
      payload_hash: payloadHash,
      result_ref: null,
      duration_ms: Date.now() - started,
    });
    return {
      status,
      callId: 'recorded',
      toolId,
      toolClass: tool.class,
      code,
      message,
      approvalId: input.approvalId ?? null,
      result: null,
      durationMs: Date.now() - started,
    } satisfies ToolCallResult;
  };

  try {
    await requireLiveConnection(db, connection.id);
  } catch (err) {
    const code = err instanceof ConnectionError ? err.code : 'NOT_LIVE';
    return refuse(code, err instanceof Error ? err.message : 'The connection is not live.');
  }

  const gate = mayUse(connection, input.actor);
  if (!gate.allowed) return refuse('AUTHORITY_DENIED', gate.reason as string);

  const [described] = describe(connection, entry).filter((item) => item.id === toolId);
  if (described && !described.available) return refuse('SCOPE_DENIED', described.refusal as string);

  if (tool.class === 'consequential' || tool.confirmation === 'human') {
    const approvalId = input.approvalId ?? null;
    const approved = approvalId
      ? await db.one<ApprovalRow>('SELECT * FROM connect_approvals WHERE id = $1', [approvalId])
      : await db.one<ApprovalRow>(
          `SELECT * FROM connect_approvals
            WHERE tool_id = $1 AND requested_by_person_id = $2 AND payload_hash = $3 AND status = 'approved'
              AND expires_at > $4
            ORDER BY created_at DESC LIMIT 1`,
          [toolId, input.actor.personId, payloadHash, nowIso()],
        );
    if (!approved || approved.requested_by_person_id !== input.actor.personId) {
      const approval = await requestApproval(db, {
        toolId,
        connectionId: connection.id,
        requestedByPersonId: input.actor.personId,
        payload: args,
      });
      return refuse(
        'APPROVAL_REQUIRED',
        `A human must approve ${toolId} before it runs. Approval ${approval.id} is waiting.`,
        'awaiting_approval',
      );
    }
    if (approved.status !== 'approved') return refuse('APPROVAL_REFUSED', 'The approval was refused.');
    if (approved.decided_by_person_id === input.actor.personId) {
      return refuse('SELF_APPROVAL_DENIED', 'A human other than the requester must decide this approval.');
    }
    if (Date.parse(approved.expires_at) < Date.now()) {
      await db.run(`UPDATE connect_approvals SET status = 'expired' WHERE id = $1`, [approved.id]);
      return refuse('APPROVAL_EXPIRED', 'The approval expired. Ask again.');
    }
  }

  const executor = ktdaExecutors()[toolId];
  if (!executor) {
    return refuse('METHOD_NOT_WIRED', `${entry.provider} over ${connection.method} has no executor in this build.`);
  }

  try {
    const outcome = await executor({
      db,
      connection,
      actor: input.actor,
      args,
      approvalId: input.approvalId ?? null,
    });
    await recordCall(db, {
      id: newId('CALL'),
      tool_id: toolId,
      connection_id: connection.id,
      tool_class: tool.class,
      actor_person_id: input.actor.personId,
      actor_kind: actorKind,
      status: 'executed',
      code: null,
      message: null,
      approval_id: input.approvalId ?? null,
      idempotency_key: input.idempotencyKey ?? null,
      payload_hash: payloadHash,
      result_ref: outcome.resultRef ?? null,
      duration_ms: Date.now() - started,
    });
    return {
      status: 'executed',
      callId: 'recorded',
      toolId,
      toolClass: tool.class,
      code: null,
      message: null,
      approvalId: input.approvalId ?? null,
      result: outcome.result,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    // A typed refusal from the executor keeps its own code, so a caller can
    // tell a missing authority from a broken tool.
    const code =
      err instanceof ConnectionError || err instanceof GatewayError
        ? err.code
        : typeof (err as { code?: unknown })?.code === 'string'
          ? String((err as { code: string }).code)
          : 'TOOL_FAILED';
    return refuse(code, err instanceof Error ? err.message : 'The tool failed.');
  }
}

export interface ToolCallEntry {
  id: string;
  toolId: string;
  connectionId: string;
  toolClass: string;
  actorPersonId: string | null;
  actorKind: string;
  status: string;
  code: string | null;
  message: string | null;
  approvalId: string | null;
  resultRef: string | null;
  durationMs: number | null;
  createdAt: string;
}

/** The execution registry: every call, allowed or refused, newest first. */
export async function listToolCalls(db: KernelStore, limit = 40): Promise<ToolCallEntry[]> {
  const capped = Math.min(Math.max(Number(limit) || 40, 1), 200);
  const rows = await db.all<ToolCallRow>(
    'SELECT * FROM connect_tool_calls ORDER BY created_at DESC LIMIT $1',
    [capped],
  );
  return rows.map((row) => ({
    id: row.id,
    toolId: row.tool_id,
    connectionId: row.connection_id,
    toolClass: row.tool_class,
    actorPersonId: row.actor_person_id,
    actorKind: row.actor_kind,
    status: row.status,
    code: row.code,
    message: row.message,
    approvalId: row.approval_id,
    resultRef: row.result_ref,
    durationMs: row.duration_ms === null ? null : Number(row.duration_ms),
    createdAt: row.created_at,
  }));
}