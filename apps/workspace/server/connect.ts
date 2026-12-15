/**
 * Connect — the exchange layer (B24 Foundations 1 and 2).
 *
 * Three records live here, and each exists to make an outside claim checkable:
 *
 *   connect_connectors      One row per boundary crossing. Direction says which
 *                           way data or money travels; health says whether this
 *                           process has a tested path. A publisher being online
 *                           is not evidence — only an attempt is.
 *   connect_api_keys        Hashed keys for the inbound API (Foundation 3). The
 *                           raw key is shown once and never stored; a leaked
 *                           database cannot impersonate a partner.
 *   connect_subscriptions   Where signed events are delivered, and the shared
 *                           secret that proves they came from us.
 *   connect_attempts        Every delivery attempt, kept forever. A failed send
 *                           is visible, never silent.
 *
 * PROTOTYPE: the subscription secret is stored so the dispatcher can sign with
 * it. It is disclosed once at creation, never returned by a list, and a real
 * deployment must move it to a key manager (TARGET, B24 §3.2).
 *
 * No module here writes a kernel domain row. An exchanged command still runs
 * through executeCommand (server/exchange.ts), so every inbound write keeps its
 * provenance entry and its mandate.
 */
import crypto from 'node:crypto';
import type { KernelStore } from './db/kernel/store.js';
import {
  INTEGRATION_CATALOG,
  fetchKenyaSdg,
  type IntegrationDirection,
  type IntegrationHealth,
  type IntegrationGroup,
  type IntegrationSource,
  type IntegrationStatus,
} from './integrations.js';

/* ---------- errors ---------- */

export type ConnectErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'KEY_INVALID'
  | 'KEY_REVOKED'
  | 'CONNECTOR_NOT_FOUND'
  | 'SUBSCRIPTION_NOT_FOUND'
  | 'RATE_LIMITED';

export class ConnectError extends Error {
  constructor(
    readonly code: ConnectErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'ConnectError';
    this.statusCode = statusCode;
  }
}

/* ---------- schema ---------- */

export async function initConnectSchema(db: KernelStore): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS connect_connectors (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      publisher TEXT NOT NULL,
      url TEXT NOT NULL,
      direction TEXT NOT NULL,
      access TEXT NOT NULL,
      group_name TEXT NOT NULL,
      status TEXT NOT NULL,
      health TEXT NOT NULL,
      note TEXT NOT NULL,
      licence TEXT NOT NULL,
      checked_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS connect_api_keys (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL,
      connector_id TEXT NOT NULL,
      created_by_person_id TEXT NOT NULL,
      label TEXT NOT NULL,
      prefix TEXT NOT NULL,
      hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      revoked_at TEXT,
      last_used_at TEXT
    );
    CREATE INDEX IF NOT EXISTS connect_api_keys_org_idx ON connect_api_keys(organisation_id, created_at);
    CREATE INDEX IF NOT EXISTS connect_api_keys_hash_idx ON connect_api_keys(hash);

    CREATE TABLE IF NOT EXISTS connect_subscriptions (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL,
      connector_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      endpoint_url TEXT NOT NULL,
      secret TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS connect_subscriptions_active_idx ON connect_subscriptions(active, event_type);

    CREATE TABLE IF NOT EXISTS connect_attempts (
      id TEXT PRIMARY KEY,
      subscription_id TEXT NOT NULL,
      outbox_id TEXT NOT NULL,
      attempt_no INTEGER NOT NULL,
      status TEXT NOT NULL,
      response_code INTEGER,
      error TEXT,
      attempted_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS connect_attempts_outbox_idx ON connect_attempts(outbox_id, attempted_at);
    CREATE INDEX IF NOT EXISTS connect_attempts_sub_idx ON connect_attempts(subscription_id, attempted_at);
  `);
}

/* ---------- ids and hashes ---------- */

function nowIso(): string {
  return new Date().toISOString();
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

/* ---------- connectors ---------- */

export interface ConnectorRecord {
  id: string;
  sourceId: string;
  name: string;
  publisher: string;
  url: string;
  direction: IntegrationDirection;
  access: IntegrationSource['access'];
  group: IntegrationGroup;
  status: IntegrationStatus;
  health: IntegrationHealth;
  note: string;
  licence: string;
  checkedAt: string | null;
  createdAt: string;
}

interface ConnectorRow {
  id: string;
  source_id: string;
  name: string;
  publisher: string;
  url: string;
  direction: string;
  access: string;
  group_name: string;
  status: string;
  health: string;
  note: string;
  licence: string;
  checked_at: string | null;
  created_at: string;
}

function mapConnector(row: ConnectorRow): ConnectorRecord {
  return {
    id: row.id,
    sourceId: row.source_id,
    name: row.name,
    publisher: row.publisher,
    url: row.url,
    direction: row.direction as IntegrationDirection,
    access: row.access as IntegrationSource['access'],
    group: row.group_name as IntegrationGroup,
    status: row.status as IntegrationStatus,
    health: row.health as IntegrationHealth,
    note: row.note,
    licence: row.licence,
    checkedAt: row.checked_at,
    createdAt: row.created_at,
  };
}

/**
 * Fill the registry from the catalogue. Idempotent by `source_id`, so a boot
 * after an upgrade adds new sources without duplicating or overwriting a
 * health result an operator already observed.
 */
export async function seedConnectors(db: KernelStore): Promise<void> {
  const createdAt = nowIso();
  for (const source of INTEGRATION_CATALOG) {
    await db.run(
      `INSERT INTO connect_connectors
         (id, source_id, name, publisher, url, direction, access, group_name, status, health, note, licence, checked_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NULL, $13)
       ON CONFLICT (source_id) DO NOTHING`,
      [
        'CON-' + source.id.toUpperCase().replace(/[^A-Z0-9]/g, ''),
        source.id,
        source.name,
        source.publisher,
        source.url,
        source.direction,
        source.access,
        source.group,
        source.status,
        source.health,
        source.note,
        source.licence,
        createdAt,
      ],
    );
  }
}

export async function listConnectors(db: KernelStore): Promise<ConnectorRecord[]> {
  const rows = await db.all<ConnectorRow>(
    `SELECT * FROM connect_connectors
      ORDER BY CASE group_name
        WHEN 'government' THEN 0
        WHEN 'school' THEN 1
        WHEN 'external' THEN 2
        ELSE 3 END,
      name ASC`,
    [],
  );
  return rows.map(mapConnector);
}

export async function getConnector(db: KernelStore, id: string): Promise<ConnectorRecord | null> {
  const row = await db.one<ConnectorRow>('SELECT * FROM connect_connectors WHERE id = $1', [id]);
  return row ? mapConnector(row) : null;
}

/**
 * Probe one connector and record what happened. The one wired source is read
 * for real; everything else is marked `unknown` rather than green, because a
 * probe that did not run is not a pass.
 */
export async function checkConnector(db: KernelStore, id: string): Promise<ConnectorRecord> {
  const connector = await getConnector(db, id);
  if (!connector) {
    throw new ConnectError('CONNECTOR_NOT_FOUND', 404, 'That connector does not exist.');
  }
  // Health answers one question: did this host's path answer? Status answers a
  // different one: is a path wired at all. The probe changes the first only.
  let health: IntegrationHealth = 'unknown';
  if (connector.sourceId === 'un-sdg') {
    const result = await fetchKenyaSdg();
    health = result.status === 'connected' ? 'ok' : 'unreachable';
  }
  const checkedAt = nowIso();
  await db.run('UPDATE connect_connectors SET health = $1, checked_at = $2 WHERE id = $3', [health, checkedAt, id]);
  const updated = await getConnector(db, id);
  if (!updated) throw new ConnectError('CONNECTOR_NOT_FOUND', 404, 'That connector does not exist.');
  return updated;
}

export function connectorExists(db: KernelStore, id: string): Promise<ConnectorRecord | null> {
  return getConnector(db, id);
}

/* ---------- API keys (APT API, B24 §3.3) ---------- */

export interface ApiKeyRecord {
  id: string;
  organisationId: string;
  connectorId: string;
  createdByPersonId: string;
  label: string;
  prefix: string;
  createdAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
}

interface ApiKeyRow {
  id: string;
  organisation_id: string;
  connector_id: string;
  created_by_person_id: string;
  label: string;
  prefix: string;
  hash: string;
  created_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
}

function mapApiKey(row: ApiKeyRow): ApiKeyRecord {
  return {
    id: row.id,
    organisationId: row.organisation_id,
    connectorId: row.connector_id,
    createdByPersonId: row.created_by_person_id,
    label: row.label,
    prefix: row.prefix,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
    lastUsedAt: row.last_used_at,
  };
}

export interface CreatedApiKey {
  /** Shown once. It is never stored — only its hash is. */
  key: string;
  record: ApiKeyRecord;
}

/**
 * Mint a key for one organisation. The raw value leaves this function exactly
 * once; every later read returns the prefix only, so the console can show
 * "which key" without ever being able to show "what key".
 */
export async function createApiKey(
  db: KernelStore,
  input: {
    organisationId: string;
    connectorId: string;
    personId: string;
    label?: string;
  },
): Promise<CreatedApiKey> {
  const organisationId = input.organisationId.trim();
  if (!organisationId) throw new ConnectError('INVALID_INPUT', 400, 'organisationId is required.');
  const connector = await getConnector(db, input.connectorId);
  if (!connector) throw new ConnectError('CONNECTOR_NOT_FOUND', 404, 'That connector does not exist.');

  const prefix = crypto.randomBytes(4).toString('hex');
  const secret = crypto.randomBytes(24).toString('base64url');
  const key = `aptk_${prefix}_${secret}`;
  const row: ApiKeyRow = {
    id: newId('KEY'),
    organisation_id: organisationId,
    connector_id: connector.id,
    created_by_person_id: input.personId,
    label: (input.label ?? '').trim() || 'Unnamed key',
    prefix,
    hash: sha256Hex(key),
    created_at: nowIso(),
    revoked_at: null,
    last_used_at: null,
  };
  await db.run(
    `INSERT INTO connect_api_keys
       (id, organisation_id, connector_id, created_by_person_id, label, prefix, hash, created_at, revoked_at, last_used_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, NULL)`,
    [row.id, row.organisation_id, row.connector_id, row.created_by_person_id, row.label, row.prefix, row.hash, row.created_at],
  );
  return { key, record: mapApiKey(row) };
}

export async function listApiKeys(db: KernelStore, organisationId?: string): Promise<ApiKeyRecord[]> {
  const rows = organisationId
    ? await db.all<ApiKeyRow>(
        'SELECT * FROM connect_api_keys WHERE organisation_id = $1 ORDER BY created_at DESC',
        [organisationId],
      )
    : await db.all<ApiKeyRow>('SELECT * FROM connect_api_keys ORDER BY created_at DESC', []);
  return rows.map(mapApiKey);
}

export async function revokeApiKey(db: KernelStore, id: string): Promise<ApiKeyRecord> {
  const existing = await db.one<ApiKeyRow>('SELECT * FROM connect_api_keys WHERE id = $1', [id]);
  if (!existing) throw new ConnectError('NOT_FOUND', 404, 'That key does not exist.');
  if (!existing.revoked_at) {
    await db.run('UPDATE connect_api_keys SET revoked_at = $1 WHERE id = $2', [nowIso(), id]);
    existing.revoked_at = nowIso();
  }
  return mapApiKey(existing);
}

export interface VerifiedKey extends ApiKeyRecord {
  connector: ConnectorRecord;
}

/**
 * Resolve a presented key. The comparison is a hash lookup, so an attacker
 * cannot use timing to learn a prefix, and a revoked key is refused with its
 * own code rather than looking like a typo.
 */
export async function verifyApiKey(db: KernelStore, rawKey: string): Promise<VerifiedKey> {
  if (!rawKey.startsWith('aptk_')) {
    throw new ConnectError('KEY_INVALID', 401, 'The key is not in the APT-LABS format.');
  }
  const row = await db.one<ApiKeyRow>('SELECT * FROM connect_api_keys WHERE hash = $1', [sha256Hex(rawKey)]);
  if (!row) throw new ConnectError('KEY_INVALID', 401, 'The key is not recognised.');
  if (row.revoked_at) throw new ConnectError('KEY_REVOKED', 401, 'That key was revoked.');
  const connector = await getConnector(db, row.connector_id);
  if (!connector) throw new ConnectError('CONNECTOR_NOT_FOUND', 404, 'The key points at a missing connector.');
  await db.run('UPDATE connect_api_keys SET last_used_at = $1 WHERE id = $2', [nowIso(), row.id]);
  return { ...mapApiKey(row), connector };
}

/* ---------- subscriptions ---------- */

export interface SubscriptionRecord {
  id: string;
  organisationId: string;
  connectorId: string;
  eventType: string;
  endpointUrl: string;
  active: boolean;
  createdAt: string;
  revokedAt: string | null;
}

interface SubscriptionRow {
  id: string;
  organisation_id: string;
  connector_id: string;
  event_type: string;
  endpoint_url: string;
  secret: string;
  active: number;
  created_at: string;
  revoked_at: string | null;
}

function mapSubscription(row: SubscriptionRow): SubscriptionRecord {
  return {
    id: row.id,
    organisationId: row.organisation_id,
    connectorId: row.connector_id,
    eventType: row.event_type,
    endpointUrl: row.endpoint_url,
    active: Number(row.active) === 1,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
  };
}

export interface CreatedSubscription {
  /** The signing secret. Shown once; the receiver needs it to verify us. */
  secret: string;
  subscription: SubscriptionRecord;
}

const EVENT_NAME = /^[a-z][a-z0-9_.-]{2,80}$/;

export async function createSubscription(
  db: KernelStore,
  input: {
    organisationId: string;
    connectorId: string;
    eventType: string;
    endpointUrl: string;
  },
): Promise<CreatedSubscription> {
  const organisationId = input.organisationId.trim();
  if (!organisationId) throw new ConnectError('INVALID_INPUT', 400, 'organisationId is required.');
  const eventType = input.eventType.trim() || '*';
  if (eventType !== '*' && !EVENT_NAME.test(eventType)) {
    throw new ConnectError('INVALID_INPUT', 400, 'An event type is a dotted lower-case name, or *.');
  }
  const endpointUrl = input.endpointUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(endpointUrl);
  } catch {
    throw new ConnectError('INVALID_INPUT', 400, 'The endpoint must be an absolute URL.');
  }
  // A partner endpoint is reached over TLS. Plain http is allowed only on the
  // loopback, so a local tester can prove the dispatcher without exposing a
  // secret in clear text to a network.
  const loopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && loopback)) {
    throw new ConnectError('INVALID_INPUT', 400, 'The endpoint must be https, or http on localhost.');
  }
  const connector = await getConnector(db, input.connectorId);
  if (!connector) throw new ConnectError('CONNECTOR_NOT_FOUND', 404, 'That connector does not exist.');

  const secret = `whsec_${crypto.randomBytes(24).toString('base64url')}`;
  const row: SubscriptionRow = {
    id: newId('SUB'),
    organisation_id: organisationId,
    connector_id: connector.id,
    event_type: eventType,
    endpoint_url: parsed.toString(),
    secret,
    active: 1,
    created_at: nowIso(),
    revoked_at: null,
  };
  await db.run(
    `INSERT INTO connect_subscriptions
       (id, organisation_id, connector_id, event_type, endpoint_url, secret, active, created_at, revoked_at)
     VALUES ($1, $2, $3, $4, $5, $6, 1, $7, NULL)`,
    [row.id, row.organisation_id, row.connector_id, row.event_type, row.endpoint_url, row.secret, row.created_at],
  );
  return { secret, subscription: mapSubscription(row) };
}

export async function listSubscriptions(db: KernelStore): Promise<SubscriptionRecord[]> {
  const rows = await db.all<SubscriptionRow>('SELECT * FROM connect_subscriptions ORDER BY created_at DESC', []);
  return rows.map(mapSubscription);
}

export async function revokeSubscription(db: KernelStore, id: string): Promise<SubscriptionRecord> {
  const existing = await db.one<SubscriptionRow>('SELECT * FROM connect_subscriptions WHERE id = $1', [id]);
  if (!existing) throw new ConnectError('SUBSCRIPTION_NOT_FOUND', 404, 'That subscription does not exist.');
  if (Number(existing.active) === 1) {
    await db.run('UPDATE connect_subscriptions SET active = 0, revoked_at = $1 WHERE id = $2', [nowIso(), id]);
    existing.active = 0;
    existing.revoked_at = nowIso();
  }
  return mapSubscription(existing);
}

/* ---------- signing ---------- */

/**
 * The receiver must be able to recompute this without trusting our word:
 * HMAC-SHA256 over "<unix time>.<raw body>", sent as X-APT-Signature.
 */
export function signDelivery(secret: string, timestamp: number, body: string): string {
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

export function verifyDeliverySignature(
  secret: string,
  header: string,
  body: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
): boolean {
  const match = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header.trim());
  if (!match) return false;
  const timestamp = Number(match[1]);
  if (!Number.isFinite(timestamp) || Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  const expected = signDelivery(secret, timestamp, body);
  const given = Buffer.from(match[2], 'hex');
  const wanted = Buffer.from(expected, 'hex');
  return given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
}

/* ---------- the dispatcher ---------- */

export interface DispatchResult {
  outboxId: string;
  subscriptionId: string;
  status: 'delivered' | 'failed' | 'dead';
  responseCode: number | null;
  error: string | null;
}

export interface DeliveryAttempt {
  id: string;
  subscriptionId: string;
  outboxId: string;
  attemptNo: number;
  status: string;
  responseCode: number | null;
  error: string | null;
  attemptedAt: string;
}

const MAX_ATTEMPTS = 8;

interface OutboxRow {
  id: string;
  event_type: string;
  aggregate_id: string;
  actor_id: string;
  institution_id: string;
  payload_json: string;
  payload_hash: string;
  delivery_status: string;
  created_at: string;
}

async function attemptCount(db: KernelStore, outboxId: string, subscriptionId: string): Promise<number> {
  const row = await db.one<{ n: number }>(
    'SELECT COUNT(*) AS n FROM connect_attempts WHERE outbox_id = $1 AND subscription_id = $2',
    [outboxId, subscriptionId],
  );
  return Number(row?.n ?? 0);
}

/**
 * Deliver pending outbox events to every active subscription that asked for
 * the event type. One attempt row per delivery, always — a send that threw is
 * recorded with its reason instead of vanishing into a log.
 *
 * The prototype is operator-triggered (POST /api/connect/dispatch). That is a
 * deliberate limit, not a claim of autonomy: a timer loop without a lease would
 * double-send on a second instance, and the console must not imply otherwise.
 */
export async function dispatchOutbox(
  db: KernelStore,
  options: { outboxId?: string; limit?: number } = {},
): Promise<DispatchResult[]> {
  const limit = Math.min(Math.max(Number(options.limit ?? 50) || 50, 1), 200);
  const events = options.outboxId
    ? await db.all<OutboxRow>('SELECT * FROM outbox_events WHERE id = $1', [options.outboxId])
    : await db.all<OutboxRow>(
        `SELECT * FROM outbox_events
          WHERE delivery_status != 'delivered'
          ORDER BY created_at ASC LIMIT $1`,
        [limit],
      );

  const subscriptions = await db.all<SubscriptionRow>(
    'SELECT * FROM connect_subscriptions WHERE active = 1 ORDER BY created_at ASC',
    [],
  );
  const results: DispatchResult[] = [];
  if (subscriptions.length === 0) return results;

  for (const event of events) {
    const matching = subscriptions.filter(
      (subscription) => subscription.event_type === '*' || subscription.event_type === event.event_type,
    );
    for (const subscription of matching) {
      const prior = await attemptCount(db, event.id, subscription.id);
      if (prior >= MAX_ATTEMPTS) {
        results.push({
          outboxId: event.id,
          subscriptionId: subscription.id,
          status: 'dead',
          responseCode: null,
          error: 'No delivery after ' + MAX_ATTEMPTS + ' attempts.',
        });
        continue;
      }

      const timestamp = Math.floor(Date.now() / 1000);
      const body = JSON.stringify({
        id: event.id,
        type: event.event_type,
        aggregateId: event.aggregate_id,
        actorId: event.actor_id,
        institutionId: event.institution_id,
        payloadHash: event.payload_hash,
        payload: safeJson(event.payload_json),
        createdAt: event.created_at,
      });
      const signature = signDelivery(subscription.secret, timestamp, body);

      let status: DispatchResult['status'] = 'failed';
      let responseCode: number | null = null;
      let error: string | null = null;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch(subscription.endpoint_url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'user-agent': 'APT-LABS-EventNetwork/1',
            'x-apt-event': event.event_type,
            'x-apt-signature': `t=${timestamp},v1=${signature}`,
          },
          body,
          signal: controller.signal,
        });
        responseCode = response.status;
        if (response.ok) status = 'delivered';
        else error = 'The endpoint answered HTTP ' + response.status + '.';
      } catch (err) {
        const aborted = err instanceof Error && err.name === 'AbortError';
        error = aborted
          ? 'No answer within 8 seconds.'
          : err instanceof Error
            ? err.message
            : 'The delivery failed.';
      } finally {
        clearTimeout(timer);
      }

      const attemptNo = prior + 1;
      if (attemptNo >= MAX_ATTEMPTS && status !== 'delivered') status = 'dead';
      await db.run(
        `INSERT INTO connect_attempts
           (id, subscription_id, outbox_id, attempt_no, status, response_code, error, attempted_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [newId('ATT'), subscription.id, event.id, attemptNo, status, responseCode, error, nowIso()],
      );
      if (status === 'delivered') {
        await db.run(
          "UPDATE outbox_events SET delivery_status = 'delivered', delivered_at = $1 WHERE id = $2",
          [nowIso(), event.id],
        );
      }
      results.push({ outboxId: event.id, subscriptionId: subscription.id, status, responseCode, error });
    }
  }
  return results;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/* ---------- the event log ---------- */

export interface EventRecord {
  id: string;
  eventType: string;
  aggregateId: string;
  deliveryStatus: string;
  createdAt: string;
  payloadHash: string;
  attempts: DeliveryAttempt[];
}

export interface EventVisibilityScope {
  privileged: boolean;
  institutionId: string;
  undertakingIds: ReadonlySet<string>;
}

export async function listEvents(
  db: KernelStore,
  limit = 50,
  scope?: EventVisibilityScope,
): Promise<EventRecord[]> {
  const capped = Math.min(Math.max(Number(limit) || 50, 1), 200);
  // Filter by the caller's scope before applying the limit, so hidden events
  // can never crowd out the caller's own older ones.
  const rows = await db.all<OutboxRow>('SELECT * FROM outbox_events ORDER BY created_at DESC', []);
  const events = rows
    .filter(
      (row) =>
        !scope ||
        scope.privileged ||
        row.institution_id === scope.institutionId ||
        scope.undertakingIds.has(row.aggregate_id),
    )
    .slice(0, capped);
  const results: EventRecord[] = [];
  for (const event of events) {
    const rows = await db.all<{
      id: string;
      subscription_id: string;
      outbox_id: string;
      attempt_no: number;
      status: string;
      response_code: number | null;
      error: string | null;
      attempted_at: string;
    }>('SELECT * FROM connect_attempts WHERE outbox_id = $1 ORDER BY attempted_at DESC', [event.id]);
    results.push({
      id: event.id,
      eventType: event.event_type,
      aggregateId: event.aggregate_id,
      deliveryStatus: event.delivery_status,
      createdAt: event.created_at,
      payloadHash: event.payload_hash,
      attempts: rows.map((row) => ({
        id: row.id,
        subscriptionId: row.subscription_id,
        outboxId: row.outbox_id,
        attemptNo: Number(row.attempt_no),
        status: row.status,
        responseCode: row.response_code === null ? null : Number(row.response_code),
        error: row.error,
        attemptedAt: row.attempted_at,
      })),
    });
  }
  return results;
}
