/**
 * Connections — one canonical entity for every outside system this workspace
 * may reach, plus the vault that holds its credential.
 *
 * Four rules shape the table:
 *
 *   Identity class  A personal connection, an institutional one and a machine
 *                   one are three different things. Connecting your own account
 *                   does not reach your employer's data, and a machine identity
 *                   is never a person.
 *   Credential      The material lives in connect_vault and is read by the
 *                   server only. A connection row carries a reference and a
 *                   fingerprint, so a list can prove rotation without showing
 *                   a secret.
 *   Scope           A connection holds a scope list and a ceiling on the class
 *                   of action. A tool needs both before it is discoverable.
 *   Authority       The originating system stays the authority for its own
 *                   records. We store the mapping and the retrieval time; we do
 *                   not overwrite the source.
 *
 * PROTOTYPE: the vault material is stored in the kernel database in clear, with
 * a fingerprint beside it. TARGET (B24 §3.2): a key manager outside this
 * process, with the reference kept here.
 */
import crypto from 'node:crypto';
import type { KernelStore } from './db/kernel/store.js';
import { adapterFor, isMethodWired, type AdapterMethod, type OwnerKind, type ToolClass } from './adapters.js';

/* ---------- errors ---------- */

export type ConnectionErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'METHOD_NOT_WIRED'
  | 'OWNER_KIND_DENIED'
  | 'CREDENTIAL_MISSING'
  | 'REVOKED'
  | 'SCOPE_DENIED';

export class ConnectionError extends Error {
  constructor(
    readonly code: ConnectionErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'ConnectionError';
    this.statusCode = statusCode;
  }
}

/* ---------- shape ---------- */

export type LifecycleStatus = 'requested' | 'provisioned' | 'active' | 'paused' | 'revoked';
export type SyncMode = 'manual' | 'on-write' | 'scheduled';

export interface Connection {
  id: string;
  catalogId: string;
  provider: string;
  method: AdapterMethod;
  kind: OwnerKind;
  ownerId: string;
  ownerLabel: string;
  externalRef: string;
  authMethod: string;
  /** Vault reference. Never the material. */
  credentialRef: string | null;
  credentialFingerprint: string | null;
  scopes: string[];
  /** The highest class of action this connection may ever perform. */
  maxClass: ToolClass;
  mappingVersion: number;
  syncMode: SyncMode;
  syncCursor: string | null;
  syncIntervalMin: number | null;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  agentDiscoverable: boolean;
  agentActors: string[];
  status: LifecycleStatus;
  createdByPersonId: string;
  approvedByPersonId: string | null;
  createdAt: string;
  updatedAt: string;
  revokedAt: string | null;
  /** Machine state, not prose: how stale the last read is, in minutes. */
  freshnessMinutes: number | null;
}

export interface CreateConnectionInput {
  catalogId: string;
  method: AdapterMethod;
  kind: OwnerKind;
  ownerId: string;
  ownerLabel?: string;
  externalRef: string;
  authMethod: string;
  scopes: string[];
  maxClass?: ToolClass;
  syncMode?: SyncMode;
  syncIntervalMin?: number | null;
  credential?: string;
  agentDiscoverable?: boolean;
  agentActors?: string[];
  createdByPersonId: string;
  approvedByPersonId?: string | null;
}

/* ---------- ids ---------- */

function nowIso(): string {
  return new Date().toISOString();
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

/** A short, safe proof that two credentials differ, without showing either. */
export function fingerprintOf(material: string): string {
  return sha256Hex(material).slice(0, 12);
}

/* ---------- schema ---------- */

export async function initConnectionsSchema(db: KernelStore): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS connect_vault (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      label TEXT NOT NULL,
      material TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      created_at TEXT NOT NULL,
      rotated_at TEXT,
      revoked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS connect_connections (
      id TEXT PRIMARY KEY,
      catalog_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      method TEXT NOT NULL,
      kind TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      owner_label TEXT NOT NULL,
      external_ref TEXT NOT NULL,
      auth_method TEXT NOT NULL,
      credential_ref TEXT,
      credential_fingerprint TEXT,
      scopes_json TEXT NOT NULL,
      max_class TEXT NOT NULL,
      mapping_version INTEGER NOT NULL DEFAULT 1,
      sync_mode TEXT NOT NULL,
      sync_cursor TEXT,
      sync_interval_min INTEGER,
      last_sync_at TEXT,
      last_sync_status TEXT,
      agent_discoverable INTEGER NOT NULL DEFAULT 0,
      agent_actors_json TEXT NOT NULL,
      status TEXT NOT NULL,
      created_by_person_id TEXT NOT NULL,
      approved_by_person_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS connect_connections_owner_idx ON connect_connections(owner_id, status);
    CREATE INDEX IF NOT EXISTS connect_connections_catalog_idx ON connect_connections(catalog_id, status);

    CREATE TABLE IF NOT EXISTS connect_sync_runs (
      id TEXT PRIMARY KEY,
      connection_id TEXT NOT NULL,
      tool_id TEXT,
      status TEXT NOT NULL,
      rows_read INTEGER NOT NULL DEFAULT 0,
      rows_new INTEGER NOT NULL DEFAULT 0,
      rows_duplicate INTEGER NOT NULL DEFAULT 0,
      rows_conflict INTEGER NOT NULL DEFAULT 0,
      cursor_before TEXT,
      cursor_after TEXT,
      schema_version INTEGER NOT NULL DEFAULT 1,
      transform_version TEXT NOT NULL DEFAULT '1',
      note TEXT,
      started_at TEXT NOT NULL,
      finished_at TEXT
    );
    CREATE INDEX IF NOT EXISTS connect_sync_runs_conn_idx ON connect_sync_runs(connection_id, started_at);

    CREATE TABLE IF NOT EXISTS connect_mappings (
      id TEXT PRIMARY KEY,
      connection_id TEXT NOT NULL,
      external_ref TEXT NOT NULL,
      external_ts TEXT,
      internal_entity TEXT NOT NULL,
      internal_ref TEXT NOT NULL,
      retrieved_at TEXT NOT NULL,
      mapped_at TEXT NOT NULL,
      transform_version TEXT NOT NULL DEFAULT '1'
    );
    CREATE UNIQUE INDEX IF NOT EXISTS connect_mappings_key_idx
      ON connect_mappings(connection_id, external_ref, internal_entity);
    CREATE INDEX IF NOT EXISTS connect_mappings_conn_idx ON connect_mappings(connection_id, mapped_at);

    CREATE TABLE IF NOT EXISTS connect_audit (
      id TEXT PRIMARY KEY,
      connection_id TEXT NOT NULL,
      action TEXT NOT NULL,
      actor_person_id TEXT,
      detail TEXT NOT NULL,
      at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS connect_audit_conn_idx ON connect_audit(connection_id, at);
  `);
}

/* ---------- vault ---------- */

export interface VaultCredential {
  vaultRef: string;
  fingerprint: string;
  kind: string;
  label: string;
  createdAt: string;
}

interface VaultRow {
  id: string;
  kind: string;
  label: string;
  material: string;
  fingerprint: string;
  created_at: string;
  rotated_at: string | null;
  revoked_at: string | null;
}

function mapVault(row: VaultRow): VaultCredential {
  return {
    vaultRef: row.id,
    fingerprint: row.fingerprint,
    kind: row.kind,
    label: row.label,
    createdAt: row.created_at,
  };
}

/**
 * Put a credential away and hand back a reference. The material never returns
 * from this module except through readCredential, which only the server calls.
 */
export async function storeCredential(
  db: KernelStore,
  input: { kind: string; label: string; material: string },
): Promise<VaultCredential> {
  const material = String(input.material ?? '');
  if (!material.trim()) {
    throw new ConnectionError('INVALID_INPUT', 400, 'A credential cannot be empty.');
  }
  const row: VaultRow = {
    id: newId('VLT'),
    kind: input.kind,
    label: input.label,
    material,
    fingerprint: fingerprintOf(material),
    created_at: nowIso(),
    rotated_at: null,
    revoked_at: null,
  };
  await db.run(
    `INSERT INTO connect_vault (id, kind, label, material, fingerprint, created_at, rotated_at, revoked_at)
     VALUES ($1, $2, $3, $4, $5, $6, NULL, NULL)`,
    [row.id, row.kind, row.label, row.material, row.fingerprint, row.created_at],
  );
  return mapVault(row);
}

/** Server-side only. No route returns this. */
export async function readCredential(db: KernelStore, vaultRef: string): Promise<string> {
  const row = await db.one<VaultRow>('SELECT * FROM connect_vault WHERE id = $1', [vaultRef]);
  if (!row) throw new ConnectionError('NOT_FOUND', 404, 'That credential reference does not exist.');
  if (row.revoked_at) throw new ConnectionError('REVOKED', 410, 'That credential was revoked.');
  return row.material;
}

export async function rotateCredential(
  db: KernelStore,
  vaultRef: string,
  material: string,
): Promise<VaultCredential> {
  const existing = await db.one<VaultRow>('SELECT * FROM connect_vault WHERE id = $1', [vaultRef]);
  if (!existing) throw new ConnectionError('NOT_FOUND', 404, 'That credential reference does not exist.');
  if (!String(material ?? '').trim()) {
    throw new ConnectionError('INVALID_INPUT', 400, 'A credential cannot be empty.');
  }
  const fingerprint = fingerprintOf(material);
  await db.run(
    'UPDATE connect_vault SET material = $1, fingerprint = $2, rotated_at = $3 WHERE id = $4',
    [material, fingerprint, nowIso(), vaultRef],
  );
  const row = await db.one<VaultRow>('SELECT * FROM connect_vault WHERE id = $1', [vaultRef]);
  return mapVault(row as VaultRow);
}

export async function revokeCredential(db: KernelStore, vaultRef: string): Promise<void> {
  await db.run('UPDATE connect_vault SET revoked_at = $1 WHERE id = $2 AND revoked_at IS NULL', [
    nowIso(),
    vaultRef,
  ]);
}

/* ---------- the connection ---------- */

interface ConnectionRow {
  id: string;
  catalog_id: string;
  provider: string;
  method: string;
  kind: string;
  owner_id: string;
  owner_label: string;
  external_ref: string;
  auth_method: string;
  credential_ref: string | null;
  credential_fingerprint: string | null;
  scopes_json: string;
  max_class: string;
  mapping_version: number;
  sync_mode: string;
  sync_cursor: string | null;
  sync_interval_min: number | null;
  last_sync_at: string | null;
  last_sync_status: string | null;
  agent_discoverable: number;
  agent_actors_json: string;
  status: string;
  created_by_person_id: string;
  approved_by_person_id: string | null;
  created_at: string;
  updated_at: string;
  revoked_at: string | null;
}

function parseList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  try {
    const parsed = JSON.parse(String(value ?? '[]'));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function minutesSince(iso: string | null): number | null {
  if (!iso) return null;
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return null;
  return Math.max(0, Math.round((Date.now() - then) / 60_000));
}

function mapConnection(row: ConnectionRow): Connection {
  return {
    id: row.id,
    catalogId: row.catalog_id,
    provider: row.provider,
    method: row.method as AdapterMethod,
    kind: row.kind as OwnerKind,
    ownerId: row.owner_id,
    ownerLabel: row.owner_label,
    externalRef: row.external_ref,
    authMethod: row.auth_method,
    credentialRef: row.credential_ref,
    credentialFingerprint: row.credential_fingerprint,
    scopes: parseList(row.scopes_json),
    maxClass: row.max_class as ToolClass,
    mappingVersion: Number(row.mapping_version),
    syncMode: row.sync_mode as SyncMode,
    syncCursor: row.sync_cursor,
    syncIntervalMin: row.sync_interval_min === null ? null : Number(row.sync_interval_min),
    lastSyncAt: row.last_sync_at,
    lastSyncStatus: row.last_sync_status,
    agentDiscoverable: Number(row.agent_discoverable) === 1,
    agentActors: parseList(row.agent_actors_json),
    status: row.status as LifecycleStatus,
    createdByPersonId: row.created_by_person_id,
    approvedByPersonId: row.approved_by_person_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    revokedAt: row.revoked_at,
    freshnessMinutes: minutesSince(row.last_sync_at),
  };
}

export async function getConnection(db: KernelStore, id: string): Promise<Connection | null> {
  const row = await db.one<ConnectionRow>('SELECT * FROM connect_connections WHERE id = $1', [id]);
  return row ? mapConnection(row) : null;
}

export async function listConnections(
  db: KernelStore,
  filter: { kind?: OwnerKind; status?: LifecycleStatus; catalogId?: string; ownerId?: string } = {},
): Promise<Connection[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.kind) {
    params.push(filter.kind);
    where.push(`kind = $${params.length}`);
  }
  if (filter.status) {
    params.push(filter.status);
    where.push(`status = $${params.length}`);
  }
  if (filter.catalogId) {
    params.push(filter.catalogId);
    where.push(`catalog_id = $${params.length}`);
  }
  if (filter.ownerId) {
    params.push(filter.ownerId);
    where.push(`owner_id = $${params.length}`);
  }
  const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const rows = await db.all<ConnectionRow>(
    `SELECT * FROM connect_connections${clause} ORDER BY created_at DESC`,
    params,
  );
  return rows.map(mapConnection);
}

/** The class ceiling, ordered. A connection may never exceed it. */
const CLASS_ORDER: ToolClass[] = ['read', 'draft', 'write', 'consequential'];

export function classAtMost(class_: ToolClass, ceiling: ToolClass): boolean {
  return CLASS_ORDER.indexOf(class_) <= CLASS_ORDER.indexOf(ceiling);
}

export interface CreateConnectionResult {
  connection: Connection;
  /** Set when the arrangement is not agreed yet: the row exists, it is not live. */
  requested: boolean;
  reason: string | null;
}

/**
 * Open a connection. Three identity classes, three different checks:
 *
 *   personal       the owner is the creator, and the creator's own account is
 *                  the external reference. Nothing about an employer is reached.
 *   institutional  a named person approved it while holding a mandate, which the
 *                  route proves before calling this.
 *   machine        an operator approved it. A service identity owns nothing a
 *                  person did not approve.
 */
export async function createConnection(
  db: KernelStore,
  input: CreateConnectionInput,
  entry: { id: string; provider: string; methods: AdapterMethod[]; ownerKinds: OwnerKind[] } | null,
): Promise<CreateConnectionResult> {
  const catalogId = String(input.catalogId ?? '').trim();
  const method = input.method;
  const kind = input.kind;
  const externalRef = String(input.externalRef ?? '').trim();
  const scopes = (input.scopes ?? []).map((scope) => String(scope).trim()).filter(Boolean);
  const maxClass = input.maxClass ?? 'read';

  if (!entry) throw new ConnectionError('NOT_FOUND', 404, 'That provider is not in the catalog.');
  if (!externalRef) throw new ConnectionError('INVALID_INPUT', 400, 'Name the external account or system.');
  if (scopes.length === 0) throw new ConnectionError('INVALID_INPUT', 400, 'A connection needs at least one scope.');
  if (!entry.methods.includes(method)) {
    throw new ConnectionError('METHOD_NOT_WIRED', 400, `${entry.provider} is not offered over ${method}.`);
  }
  if (!entry.ownerKinds.includes(kind)) {
    throw new ConnectionError('OWNER_KIND_DENIED', 400, `${entry.provider} cannot be owned as a ${kind} connection.`);
  }
  if (kind === 'personal' && input.ownerId !== input.createdByPersonId) {
    throw new ConnectionError('OWNER_KIND_DENIED', 400, 'A personal connection belongs to the person who opens it.');
  }
  if (kind !== 'personal' && !String(input.approvedByPersonId ?? '').trim()) {
    throw new ConnectionError(
      'OWNER_KIND_DENIED',
      403,
      kind === 'machine' ? 'A machine connection needs an operator approval.' : 'An institutional connection needs an approver.',
    );
  }

  const wired = isMethodWired(method);
  const adapter = adapterFor(method);
  const credential = String(input.credential ?? '').trim();
  let credentialRef: string | null = null;
  let fingerprint: string | null = null;
  if (credential) {
    const stored = await storeCredential(db, { kind: method, label: entry.provider, material: credential });
    credentialRef = stored.vaultRef;
    fingerprint = stored.fingerprint;
  }

  const now = nowIso();
  const id = newId('CONN');
  const row: ConnectionRow = {
    id,
    catalog_id: entry.id,
    provider: entry.provider,
    method,
    kind,
    owner_id: String(input.ownerId ?? '').trim() || input.createdByPersonId,
    owner_label: String(input.ownerLabel ?? '').trim() || input.createdByPersonId,
    external_ref: externalRef,
    auth_method: String(input.authMethod ?? '').trim() || (adapter?.auth[0] ?? 'none'),
    credential_ref: credentialRef,
    credential_fingerprint: fingerprint,
    scopes_json: JSON.stringify(scopes),
    max_class: maxClass,
    mapping_version: 1,
    sync_mode: input.syncMode ?? 'manual',
    sync_cursor: null,
    sync_interval_min: input.syncIntervalMin ?? null,
    last_sync_at: null,
    last_sync_status: null,
    agent_discoverable: input.agentDiscoverable ? 1 : 0,
    agent_actors_json: JSON.stringify(input.agentActors ?? []),
    status: wired ? 'active' : 'requested',
    created_by_person_id: input.createdByPersonId,
    approved_by_person_id: input.approvedByPersonId ?? null,
    created_at: now,
    updated_at: now,
    revoked_at: null,
  };
  await db.run(
    `INSERT INTO connect_connections
       (id, catalog_id, provider, method, kind, owner_id, owner_label, external_ref, auth_method,
        credential_ref, credential_fingerprint, scopes_json, max_class, mapping_version, sync_mode,
        sync_cursor, sync_interval_min, last_sync_at, last_sync_status, agent_discoverable,
        agent_actors_json, status, created_by_person_id, approved_by_person_id, created_at, updated_at, revoked_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,NULL)`,
    [
      row.id, row.catalog_id, row.provider, row.method, row.kind, row.owner_id, row.owner_label,
      row.external_ref, row.auth_method, row.credential_ref, row.credential_fingerprint, row.scopes_json,
      row.max_class, row.mapping_version, row.sync_mode, row.sync_cursor, row.sync_interval_min,
      row.last_sync_at, row.last_sync_status, row.agent_discoverable, row.agent_actors_json, row.status,
      row.created_by_person_id, row.approved_by_person_id, row.created_at, row.updated_at,
    ],
  );
  await audit(db, id, 'created', input.createdByPersonId, `${kind} · ${method} · ${scopes.length} scopes`);

  return {
    connection: mapConnection(row),
    requested: !wired,
    reason: wired ? null : `${method} is not wired in this build: the connection is recorded, not live.`,
  };
}

/* ---------- lifecycle ---------- */

export async function audit(
  db: KernelStore,
  connectionId: string,
  action: string,
  actorPersonId: string | null,
  detail: string,
): Promise<void> {
  await db.run(
    'INSERT INTO connect_audit (id, connection_id, action, actor_person_id, detail, at) VALUES ($1,$2,$3,$4,$5,$6)',
    [newId('AUD'), connectionId, action, actorPersonId, detail, nowIso()],
  );
}

export interface AuditEntry {
  id: string;
  connectionId: string;
  action: string;
  actorPersonId: string | null;
  detail: string;
  at: string;
}

export async function listAudit(db: KernelStore, connectionId?: string, limit = 60): Promise<AuditEntry[]> {
  const capped = Math.min(Math.max(Number(limit) || 60, 1), 200);
  const rows = connectionId
    ? await db.all<AuditEntry & Record<string, unknown>>(
        `SELECT id, connection_id, action, actor_person_id, detail, at FROM connect_audit
          WHERE connection_id = $1 ORDER BY at DESC LIMIT $2`,
        [connectionId, capped],
      )
    : await db.all<Record<string, unknown>>(
        'SELECT id, connection_id, action, actor_person_id, detail, at FROM connect_audit ORDER BY at DESC LIMIT $1',
        [capped],
      );
  return rows.map((row) => ({
    id: String(row.id),
    connectionId: String(row.connection_id),
    action: String(row.action),
    actorPersonId: row.actor_person_id === null ? null : String(row.actor_person_id),
    detail: String(row.detail),
    at: String(row.at),
  }));
}

/**
 * Revoke now. The status, the credential and every later tool call are checked
 * against the row, so a revoked connection stops working on the next call and
 * not on the next cache refresh.
 */
export async function revokeConnection(
  db: KernelStore,
  id: string,
  byPersonId: string,
  reason = '',
): Promise<Connection> {
  const existing = await db.one<ConnectionRow>('SELECT * FROM connect_connections WHERE id = $1', [id]);
  if (!existing) throw new ConnectionError('NOT_FOUND', 404, 'That connection does not exist.');
  const now = nowIso();
  await db.run(
    'UPDATE connect_connections SET status = $1, revoked_at = $2, updated_at = $3 WHERE id = $4',
    ['revoked', now, now, id],
  );
  if (existing.credential_ref) await revokeCredential(db, existing.credential_ref);
  await audit(db, id, 'revoked', byPersonId, reason || 'no reason given');
  return mapConnection(await db.one<ConnectionRow>('SELECT * FROM connect_connections WHERE id = $1', [id]) as ConnectionRow);
}

export async function pauseConnection(db: KernelStore, id: string, byPersonId: string): Promise<Connection> {
  const existing = await db.one<ConnectionRow>('SELECT * FROM connect_connections WHERE id = $1', [id]);
  if (!existing) throw new ConnectionError('NOT_FOUND', 404, 'That connection does not exist.');
  const next = existing.status === 'paused' ? 'active' : 'paused';
  await db.run('UPDATE connect_connections SET status = $1, updated_at = $2 WHERE id = $3', [next, nowIso(), id]);
  await audit(db, id, next === 'paused' ? 'paused' : 'resumed', byPersonId, '');
  return mapConnection(await db.one<ConnectionRow>('SELECT * FROM connect_connections WHERE id = $1', [id]) as ConnectionRow);
}

/** Turn an agent-visible connection on or off, and set who may see its tools. */
export async function setAgentAccess(
  db: KernelStore,
  id: string,
  byPersonId: string,
  input: { discoverable: boolean; actors: string[] },
): Promise<Connection> {
  const existing = await db.one<ConnectionRow>('SELECT * FROM connect_connections WHERE id = $1', [id]);
  if (!existing) throw new ConnectionError('NOT_FOUND', 404, 'That connection does not exist.');
  await db.run(
    'UPDATE connect_connections SET agent_discoverable = $1, agent_actors_json = $2, updated_at = $3 WHERE id = $4',
    [input.discoverable ? 1 : 0, JSON.stringify(input.actors), nowIso(), id],
  );
  await audit(db, id, input.discoverable ? 'agent-on' : 'agent-off', byPersonId, input.actors.join(', '));
  return mapConnection(await db.one<ConnectionRow>('SELECT * FROM connect_connections WHERE id = $1', [id]) as ConnectionRow);
}

/** Swap the credential behind a connection. The fingerprint proves the change. */
export async function replaceCredential(
  db: KernelStore,
  id: string,
  byPersonId: string,
  material: string,
): Promise<{ connection: Connection; fingerprint: string }> {
  const existing = await db.one<ConnectionRow>('SELECT * FROM connect_connections WHERE id = $1', [id]);
  if (!existing) throw new ConnectionError('NOT_FOUND', 404, 'That connection does not exist.');
  const stored = await storeCredential(db, { kind: existing.method, label: existing.provider, material });
  if (existing.credential_ref) await revokeCredential(db, existing.credential_ref);
  await db.run(
    'UPDATE connect_connections SET credential_ref = $1, credential_fingerprint = $2, updated_at = $3 WHERE id = $4',
    [stored.vaultRef, stored.fingerprint, nowIso(), id],
  );
  await audit(db, id, 'credential-rotated', byPersonId, stored.fingerprint);
  return {
    connection: mapConnection(await db.one<ConnectionRow>('SELECT * FROM connect_connections WHERE id = $1', [id]) as ConnectionRow),
    fingerprint: stored.fingerprint,
  };
}

/* ---------- sync, lineage, freshness ---------- */

export interface SyncRun {
  id: string;
  connectionId: string;
  toolId: string | null;
  status: string;
  rowsRead: number;
  rowsNew: number;
  rowsDuplicate: number;
  rowsConflict: number;
  cursorBefore: string | null;
  cursorAfter: string | null;
  schemaVersion: number;
  transformVersion: string;
  note: string | null;
  startedAt: string;
  finishedAt: string | null;
}

interface SyncRunRow {
  id: string;
  connection_id: string;
  tool_id: string | null;
  status: string;
  rows_read: number;
  rows_new: number;
  rows_duplicate: number;
  rows_conflict: number;
  cursor_before: string | null;
  cursor_after: string | null;
  schema_version: number;
  transform_version: string;
  note: string | null;
  started_at: string;
  finished_at: string | null;
}

function mapSyncRun(row: SyncRunRow): SyncRun {
  return {
    id: row.id,
    connectionId: row.connection_id,
    toolId: row.tool_id,
    status: row.status,
    rowsRead: Number(row.rows_read),
    rowsNew: Number(row.rows_new),
    rowsDuplicate: Number(row.rows_duplicate),
    rowsConflict: Number(row.rows_conflict),
    cursorBefore: row.cursor_before,
    cursorAfter: row.cursor_after,
    schemaVersion: Number(row.schema_version),
    transformVersion: String(row.transform_version),
    note: row.note,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  };
}

export async function startSyncRun(
  db: KernelStore,
  input: { connectionId: string; toolId?: string | null; cursorBefore?: string | null; note?: string | null },
): Promise<SyncRun> {
  const id = newId('SYN');
  const startedAt = nowIso();
  await db.run(
    `INSERT INTO connect_sync_runs
       (id, connection_id, tool_id, status, rows_read, rows_new, rows_duplicate, rows_conflict,
        cursor_before, cursor_after, schema_version, transform_version, note, started_at, finished_at)
     VALUES ($1,$2,$3,'running',0,0,0,0,$4,NULL,1,'1',$5,$6,NULL)`,
    [
      id,
      input.connectionId,
      input.toolId ?? null,
      input.cursorBefore ?? null,
      input.note ?? null,
      startedAt,
    ],
  );
  return mapSyncRun(
    (await db.one<SyncRunRow>('SELECT * FROM connect_sync_runs WHERE id = $1', [id])) as SyncRunRow,
  );
}

/** Close a run, move the cursor, and stamp the connection with the result. */
export async function finishSyncRun(
  db: KernelStore,
  id: string,
  result: {
    status: string;
    rowsRead: number;
    rowsNew: number;
    rowsDuplicate: number;
    rowsConflict: number;
    cursorAfter?: string | null;
    note?: string | null;
  },
): Promise<void> {
  const finishedAt = nowIso();
  const run = await db.one<SyncRunRow>('SELECT * FROM connect_sync_runs WHERE id = $1', [id]);
  if (!run) return;
  await db.run(
    `UPDATE connect_sync_runs
        SET status = $1, rows_read = $2, rows_new = $3, rows_duplicate = $4, rows_conflict = $5,
            cursor_after = $6, note = $7, finished_at = $8
      WHERE id = $9`,
    [
      result.status,
      result.rowsRead,
      result.rowsNew,
      result.rowsDuplicate,
      result.rowsConflict,
      result.cursorAfter ?? run.cursor_after,
      result.note ?? run.note,
      finishedAt,
      id,
    ],
  );
  await db.run(
    'UPDATE connect_connections SET last_sync_at = $1, last_sync_status = $2, sync_cursor = $3, updated_at = $4 WHERE id = $5',
    [finishedAt, result.status, result.cursorAfter ?? run.cursor_after, run.connection_id, run.connection_id],
  );
}

export async function listSyncRuns(db: KernelStore, connectionId?: string, limit = 40): Promise<SyncRun[]> {
  const capped = Math.min(Math.max(Number(limit) || 40, 1), 200);
  const rows = connectionId
    ? await db.all<SyncRunRow>(
        'SELECT * FROM connect_sync_runs WHERE connection_id = $1 ORDER BY started_at DESC LIMIT $2',
        [connectionId, capped],
      )
    : await db.all<SyncRunRow>('SELECT * FROM connect_sync_runs ORDER BY started_at DESC LIMIT $1', [capped]);
  return rows.map(mapSyncRun);
}

export interface MappingEntry {
  id: string;
  connectionId: string;
  externalRef: string;
  externalTs: string | null;
  internalEntity: string;
  internalRef: string;
  retrievedAt: string;
  mappedAt: string;
  transformVersion: string;
}

/**
 * Record that an external reference now points at an internal one. The unique
 * index on (connection, external_ref, internal_entity) is the duplicate guard:
 * a second read of the same row updates the mapping instead of adding one.
 */
export async function recordMapping(
  db: KernelStore,
  input: {
    connectionId: string;
    externalRef: string;
    externalTs?: string | null;
    internalEntity: string;
    internalRef: string;
    retrievedAt: string;
  },
): Promise<'new' | 'duplicate'> {
  const existing = await db.one<{ id: string }>(
    'SELECT id FROM connect_mappings WHERE connection_id = $1 AND external_ref = $2 AND internal_entity = $3',
    [input.connectionId, input.externalRef, input.internalEntity],
  );
  if (existing) {
    await db.run(
      'UPDATE connect_mappings SET external_ts = $1, internal_ref = $2, retrieved_at = $3, mapped_at = $4 WHERE id = $5',
      [input.externalTs ?? null, input.internalRef, input.retrievedAt, nowIso(), existing.id],
    );
    return 'duplicate';
  }
  await db.run(
    `INSERT INTO connect_mappings
       (id, connection_id, external_ref, external_ts, internal_entity, internal_ref, retrieved_at, mapped_at, transform_version)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'1')`,
    [
      newId('MAP'),
      input.connectionId,
      input.externalRef,
      input.externalTs ?? null,
      input.internalEntity,
      input.internalRef,
      input.retrievedAt,
      nowIso(),
    ],
  );
  return 'new';
}

export async function listMappings(
  db: KernelStore,
  filter: { connectionId?: string; internalEntity?: string } = {},
  limit = 100,
): Promise<MappingEntry[]> {
  const capped = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.connectionId) {
    params.push(filter.connectionId);
    where.push(`connection_id = $${params.length}`);
  }
  if (filter.internalEntity) {
    params.push(filter.internalEntity);
    where.push(`internal_entity = $${params.length}`);
  }
  const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
  params.push(capped);
  const rows = await db.all<Record<string, unknown>>(
    `SELECT * FROM connect_mappings${clause} ORDER BY mapped_at DESC LIMIT $${params.length}`,
    params,
  );
  return rows.map((row) => ({
    id: String(row.id),
    connectionId: String(row.connection_id),
    externalRef: String(row.external_ref),
    externalTs: row.external_ts === null ? null : String(row.external_ts),
    internalEntity: String(row.internal_entity),
    internalRef: String(row.internal_ref),
    retrievedAt: String(row.retrieved_at),
    mappedAt: String(row.mapped_at),
    transformVersion: String(row.transform_version),
  }));
}

/**
 * The one gate every tool call passes. A revoked, paused or requested
 * connection is refused here, so no caller can forget the check.
 */
export async function requireLiveConnection(
  db: KernelStore,
  id: string,
): Promise<Connection> {
  const connection = await getConnection(db, id);
  if (!connection) throw new ConnectionError('NOT_FOUND', 404, 'That connection does not exist.');
  if (connection.status === 'revoked') {
    throw new ConnectionError('REVOKED', 410, `That connection was revoked at ${connection.revokedAt}.`);
  }
  if (connection.status !== 'active') {
    throw new ConnectionError('REVOKED', 409, `That connection is ${connection.status}, not live.`);
  }
  return connection;
}