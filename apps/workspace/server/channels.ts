/**
 * Channels and consent (B23 prerequisite 7).
 *
 * WhatsApp's Groups API needs an Official Business Account, API-created groups
 * and eight participants at most; it cannot carry a twenty-member group chat,
 * and browser automation of the consumer product must not be used. The only
 * viable channel is the conversational business number, one member at a time,
 * under Meta's opt-in rule: a business may not start a conversation until that
 * person has said, for that purpose, that it may.
 *
 * That rule is a data model here, not a habit. A message is queued only when a
 * consent row is active for (person, channel, purpose) at the moment of
 * enqueueing — never at delivery time, and never because a list said so.
 *
 * Two things this module refuses to do:
 *
 * 1. It never creates a person or a membership. An unverified phone number, or
 *    a WhatsApp display name someone typed, is an assertion by the unknown
 *    party, not evidence of an identity. `linkChannel` attaches an identifier
 *    to a person that already exists and is already a member; the caller holds
 *    the mandate that made the decision.
 * 2. It never derives a person from an identifier. Names and phone numbers are
 *    not unique, not stable, and not proof; identity comes from the session.
 *
 * No foreign keys, for the same reason as governance.ts: SQLite and
 * PostgreSQL give different, uninformative failures, so the references
 * (channel_identity/channel_consent/channel_outbox → pilot_persons,
 * channel_outbox → pilot_organisations, source_undertaking_id → undertakings)
 * are checked in the commands and the errors say what is wrong.
 */
import crypto from 'node:crypto';
import type { KernelStore } from './db/kernel/store.js';

export type Channel = 'whatsapp' | 'sms' | 'email';
export type ConsentPurpose =
  | 'meeting_notice'
  | 'task_reminder'
  | 'decision_notice'
  | 'contribution_notice'
  | 'report';
export type ChannelIdentityStatus = 'verified' | 'revoked';
export type OutboxStatus = 'queued' | 'sent' | 'failed' | 'cancelled';

export type ChannelErrorCode =
  | 'INVALID_INPUT'
  | 'UNSUPPORTED_CHANNEL'
  | 'PERSON_NOT_FOUND'
  | 'ORGANISATION_NOT_FOUND'
  | 'UNDERTAKING_NOT_FOUND'
  | 'CONSENT_REQUIRED';

export class ChannelError extends Error {
  constructor(
    readonly code: ChannelErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'ChannelError';
    this.statusCode = statusCode;
  }
}

export const CHANNELS: readonly Channel[] = ['whatsapp', 'sms', 'email'];
export const CONSENT_PURPOSES: readonly ConsentPurpose[] = [
  'meeting_notice',
  'task_reminder',
  'decision_notice',
  'contribution_notice',
  'report',
];

export interface ChannelIdentity {
  id: string;
  personId: string;
  channel: Channel;
  /** E.164 for phone channels (whatsapp/sms), the address for email. */
  verifiedIdentifier: string;
  verifiedAt: string;
  status: ChannelIdentityStatus;
}

export interface ChannelConsent {
  id: string;
  personId: string;
  channel: Channel;
  purpose: ConsentPurpose;
  grantedAt: string;
  withdrawnAt: string | null;
  /** What the person was told, and what they replied. The proof the opt-in exists. */
  evidenceText: string;
}

export interface OutboxMessage {
  id: string;
  organisationId: string;
  personId: string;
  channel: Channel;
  purpose: ConsentPurpose;
  body: string;
  status: OutboxStatus;
  sourceUndertakingId: string | null;
  createdAt: string;
  sentAt: string | null;
}

interface ChannelIdentityRow {
  id: string;
  person_id: string;
  channel: Channel;
  verified_identifier: string;
  verified_at: string;
  status: ChannelIdentityStatus;
}

interface ChannelConsentRow {
  id: string;
  person_id: string;
  channel: Channel;
  purpose: ConsentPurpose;
  granted_at: string;
  withdrawn_at: string | null;
  evidence_text: string;
}

interface OutboxRow {
  id: string;
  organisation_id: string;
  person_id: string;
  channel: Channel;
  purpose: ConsentPurpose;
  body: string;
  status: OutboxStatus;
  source_undertaking_id: string | null;
  created_at: string;
  sent_at: string | null;
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase()}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function mapIdentity(row: ChannelIdentityRow): ChannelIdentity {
  return {
    id: row.id,
    personId: row.person_id,
    channel: row.channel,
    verifiedIdentifier: row.verified_identifier,
    verifiedAt: row.verified_at,
    status: row.status,
  };
}

function mapConsent(row: ChannelConsentRow): ChannelConsent {
  return {
    id: row.id,
    personId: row.person_id,
    channel: row.channel,
    purpose: row.purpose,
    grantedAt: row.granted_at,
    withdrawnAt: row.withdrawn_at,
    evidenceText: row.evidence_text,
  };
}

function mapMessage(row: OutboxRow): OutboxMessage {
  return {
    id: row.id,
    organisationId: row.organisation_id,
    personId: row.person_id,
    channel: row.channel,
    purpose: row.purpose,
    body: row.body,
    status: row.status,
    sourceUndertakingId: row.source_undertaking_id,
    createdAt: row.created_at,
    sentAt: row.sent_at,
  };
}

function requireText(value: unknown, field: string, max = 4000): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) {
    throw new ChannelError('INVALID_INPUT', 400, `${field} is required.`);
  }
  if (text.length > max) {
    throw new ChannelError('INVALID_INPUT', 400, `${field} is longer than ${max} characters.`);
  }
  return text;
}

function requireChannel(value: unknown): Channel {
  if (typeof value !== 'string' || !CHANNELS.includes(value as Channel)) {
    throw new ChannelError('UNSUPPORTED_CHANNEL', 400, `channel must be one of ${CHANNELS.join(', ')}.`);
  }
  return value as Channel;
}

function requirePurpose(value: unknown): ConsentPurpose {
  if (typeof value !== 'string' || !CONSENT_PURPOSES.includes(value as ConsentPurpose)) {
    throw new ChannelError('INVALID_INPUT', 400, `purpose must be one of ${CONSENT_PURPOSES.join(', ')}.`);
  }
  return value as ConsentPurpose;
}

async function requirePerson(db: KernelStore, personId: string): Promise<void> {
  const row = await db.one('SELECT id FROM pilot_persons WHERE id = $1', [personId]);
  if (!row) {
    throw new ChannelError('PERSON_NOT_FOUND', 404, 'That person does not exist.');
  }
}

/**
 * The channel schema. Idempotent and additive, so an existing database file
 * gains the three tables at the next boot and keeps what it held.
 *
 * `channel_identity` allows one row per (person, channel): a person has one
 * number they answer on. `channel_consent` allows many rows per (person,
 * channel, purpose) because consent is granted, withdrawn and granted again,
 * and the history is the evidence — the active row is the one with no
 * withdrawal.
 */
export async function initChannelSchema(db: KernelStore): Promise<void> {
  await db.exec(`
    -- The identifier is what the channel provider verified; the person id is
    -- what the session decided. Neither substitutes for the other.
    CREATE TABLE IF NOT EXISTS channel_identity (
      id TEXT PRIMARY KEY,
      person_id TEXT NOT NULL,
      channel TEXT NOT NULL,
      verified_identifier TEXT NOT NULL,
      verified_at TEXT NOT NULL,
      status TEXT NOT NULL,
      UNIQUE (person_id, channel)
    );

    CREATE TABLE IF NOT EXISTS channel_consent (
      id TEXT PRIMARY KEY,
      person_id TEXT NOT NULL,
      channel TEXT NOT NULL,
      purpose TEXT NOT NULL,
      granted_at TEXT NOT NULL,
      withdrawn_at TEXT,
      evidence_text TEXT NOT NULL
    );
    -- The consent lookup runs on every enqueue; it must be an index, not a scan.
    CREATE INDEX IF NOT EXISTS channel_consent_active_idx
      ON channel_consent(person_id, channel, purpose, withdrawn_at);

    CREATE TABLE IF NOT EXISTS channel_outbox (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL,
      person_id TEXT NOT NULL,
      channel TEXT NOT NULL,
      purpose TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL,
      source_undertaking_id TEXT,
      created_at TEXT NOT NULL,
      sent_at TEXT
    );
    CREATE INDEX IF NOT EXISTS channel_outbox_status_idx ON channel_outbox(status, created_at);
    CREATE INDEX IF NOT EXISTS channel_outbox_person_idx ON channel_outbox(person_id, created_at);
  `);
}

export interface LinkChannelInput {
  /** Must already be a person. A phone number never creates one. */
  personId: string;
  channel: Channel;
  verifiedIdentifier: string;
  /** When the channel provider verified control of the identifier. */
  verifiedAt?: string;
}

function normaliseIdentifier(channel: Channel, raw: string): string {
  if (channel === 'email') {
    const email = raw.toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      throw new ChannelError('INVALID_INPUT', 400, 'Enter a valid email address.');
    }
    return email;
  }
  // E.164: Meta's own identifier format, and the only one that is stable
  // across how the number happens to be typed today.
  const digits = raw.replace(/[\s().-]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(digits)) {
    throw new ChannelError('INVALID_INPUT', 400, 'A phone identifier must be in E.164 form, e.g. +254700000000.');
  }
  return digits;
}

/**
 * Attach a verified channel identifier to an existing person.
 *
 * The person must exist. Re-linking the same (person, channel) updates the
 * identifier in place rather than adding a second one, so a changed number
 * leaves one row and not a stale twin that keeps receiving notices. An
 * identifier another person already holds is refused: two identities on one
 * number is exactly the confusion the opt-in rule exists to prevent.
 */
export async function linkChannel(db: KernelStore, input: LinkChannelInput): Promise<ChannelIdentity> {
  const personId = requireText(input.personId, 'personId', 200);
  const channel = requireChannel(input.channel);
  const verifiedIdentifier = normaliseIdentifier(channel, input.verifiedIdentifier ?? '');
  const verifiedAt = input.verifiedAt ?? nowIso();
  if (Number.isNaN(new Date(verifiedAt).getTime())) {
    throw new ChannelError('INVALID_INPUT', 400, 'verifiedAt must be an ISO-8601 date and time.');
  }
  await requirePerson(db, personId);

  const held = await db.one<{ person_id: string }>(
    'SELECT person_id FROM channel_identity WHERE channel = $1 AND verified_identifier = $2 AND person_id <> $3',
    [channel, verifiedIdentifier, personId],
  );
  if (held) {
    throw new ChannelError(
      'INVALID_INPUT',
      409,
      'That identifier is already verified for another person. One number, one person.',
    );
  }

  const identity: ChannelIdentity = {
    id: newId('CHN'),
    personId,
    channel,
    verifiedIdentifier,
    verifiedAt,
    status: 'verified',
  };
  await db.run(
    `INSERT INTO channel_identity (id, person_id, channel, verified_identifier, verified_at, status)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (person_id, channel) DO UPDATE SET
         verified_identifier = excluded.verified_identifier,
         verified_at = excluded.verified_at,
         status = excluded.status`,
    [identity.id, identity.personId, identity.channel, identity.verifiedIdentifier, identity.verifiedAt, identity.status],
  );
  // ON CONFLICT keeps the original row id; hand back what is actually stored.
  const stored = await getChannelIdentity(db, personId, channel);
  return stored ?? identity;
}

export async function getChannelIdentity(
  db: KernelStore,
  personId: string,
  channel: Channel,
): Promise<ChannelIdentity | null> {
  const row = await db.one<ChannelIdentityRow>(
    'SELECT * FROM channel_identity WHERE person_id = $1 AND channel = $2',
    [personId, channel],
  );
  return row ? mapIdentity(row) : null;
}

export interface RecordConsentInput {
  personId: string;
  channel: Channel;
  purpose: ConsentPurpose;
  /** What the person was told and what they said. Without it there is no opt-in. */
  evidenceText: string;
  grantedAt?: string;
}

/**
 * Record an opt-in. The evidence is mandatory: Meta requires it to be
 * demonstrable, and a consent row nobody can trace is a presumption, not a
 * permission. Granting an already-active consent returns the active row, so a
 * member replying 'yes' twice does not fork the register.
 */
export async function recordConsent(
  db: KernelStore,
  input: RecordConsentInput,
): Promise<ChannelConsent> {
  const personId = requireText(input.personId, 'personId', 200);
  const channel = requireChannel(input.channel);
  const purpose = requirePurpose(input.purpose);
  const evidenceText = requireText(input.evidenceText, 'evidenceText', 2000);
  const grantedAt = input.grantedAt ?? nowIso();
  if (Number.isNaN(new Date(grantedAt).getTime())) {
    throw new ChannelError('INVALID_INPUT', 400, 'grantedAt must be an ISO-8601 date and time.');
  }
  await requirePerson(db, personId);

  const active = await db.one<ChannelConsentRow>(
    `SELECT * FROM channel_consent
        WHERE person_id = $1 AND channel = $2 AND purpose = $3 AND withdrawn_at IS NULL
        ORDER BY granted_at DESC LIMIT 1`,
    [personId, channel, purpose],
  );
  if (active) return mapConsent(active);

  const consent: ChannelConsent = {
    id: newId('CSN'),
    personId,
    channel,
    purpose,
    grantedAt,
    withdrawnAt: null,
    evidenceText,
  };
  await db.run(
    `INSERT INTO channel_consent (id, person_id, channel, purpose, granted_at, withdrawn_at, evidence_text)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [consent.id, consent.personId, consent.channel, consent.purpose, consent.grantedAt, null, consent.evidenceText],
  );
  return consent;
}

/**
 * Withdraw consent for one purpose. The row is closed, never deleted: the
 * register must show that consent existed and that it was taken back, because
 * the queue is read against the same history. Withdrawing with no active
 * consent is a no-op rather than an error — a person saying 'stop' twice has
 * still said stop.
 */
export async function withdrawConsent(
  db: KernelStore,
  personId: string,
  channel: Channel,
  purpose: ConsentPurpose,
  withdrawnAt: string = nowIso(),
): Promise<void> {
  requireText(personId, 'personId', 200);
  requireChannel(channel);
  requirePurpose(purpose);
  await db.run(
    `UPDATE channel_consent SET withdrawn_at = $1
      WHERE person_id = $2 AND channel = $3 AND purpose = $4 AND withdrawn_at IS NULL`,
    [withdrawnAt, personId, channel, purpose],
  );
}

/**
 * Whether a business may start a conversation with this person for this
 * purpose, today. It is read at enqueue time, so a withdrawal stops the next
 * message and does not need a sweep to catch up with a stale queue.
 */
export async function hasConsent(
  db: KernelStore,
  personId: string,
  channel: Channel,
  purpose: ConsentPurpose,
): Promise<boolean> {
  const row = await db.one(
    `SELECT 1 AS active FROM channel_consent
        WHERE person_id = $1 AND channel = $2 AND purpose = $3 AND withdrawn_at IS NULL
        LIMIT 1`,
    [personId, channel, purpose],
  );
  return Boolean(row);
}

export async function listConsents(db: KernelStore, personId: string): Promise<ChannelConsent[]> {
  const rows = await db.all<ChannelConsentRow>(
    'SELECT * FROM channel_consent WHERE person_id = $1 ORDER BY granted_at DESC',
    [personId],
  );
  return rows.map(mapConsent);
}

export interface EnqueueMessageInput {
  organisationId: string;
  personId: string;
  channel: Channel;
  purpose: ConsentPurpose;
  body: string;
  sourceUndertakingId?: string | null;
}

/**
 * Queue one business-initiated message, and only if the person has consented
 * to this channel for this purpose right now. There is no override parameter
 * and no 'already agreed verbally' path: the check is the only way in, which
 * is what makes the Meta opt-in rule a property of the system rather than of
 * whoever writes the next caller.
 */
export async function enqueueMessage(db: KernelStore, input: EnqueueMessageInput): Promise<OutboxMessage> {
  const organisationId = requireText(input.organisationId, 'organisationId', 200);
  const personId = requireText(input.personId, 'personId', 200);
  const channel = requireChannel(input.channel);
  const purpose = requirePurpose(input.purpose);
  const body = requireText(input.body, 'body', 4096);
  const sourceUndertakingId = input.sourceUndertakingId ? requireText(input.sourceUndertakingId, 'sourceUndertakingId', 200) : null;

  const organisation = await db.one('SELECT id FROM pilot_organisations WHERE id = $1', [organisationId]);
  if (!organisation) {
    throw new ChannelError('ORGANISATION_NOT_FOUND', 404, 'That organisation does not exist.');
  }
  await requirePerson(db, personId);
  if (sourceUndertakingId) {
    const undertaking = await db.one('SELECT id FROM undertakings WHERE id = $1', [sourceUndertakingId]);
    if (!undertaking) {
      throw new ChannelError('UNDERTAKING_NOT_FOUND', 404, 'That undertaking does not exist.');
    }
  }
  if (!(await hasConsent(db, personId, channel, purpose))) {
    throw new ChannelError(
      'CONSENT_REQUIRED',
      409,
      `No active ${channel} consent for ${purpose}. A business-initiated message may not be queued without it.`,
    );
  }

  const message: OutboxMessage = {
    id: newId('OUT'),
    organisationId,
    personId,
    channel,
    purpose,
    body,
    status: 'queued',
    sourceUndertakingId,
    createdAt: nowIso(),
    sentAt: null,
  };
  await db.run(
    `INSERT INTO channel_outbox (id, organisation_id, person_id, channel, purpose, body, status,
         source_undertaking_id, created_at, sent_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      message.id,
      message.organisationId,
      message.personId,
      message.channel,
      message.purpose,
      message.body,
      message.status,
      message.sourceUndertakingId,
      message.createdAt,
      null,
    ],
  );
  return message;
}

export interface ListOutboxFilter {
  organisationId?: string;
  status?: OutboxStatus;
  personId?: string;
  limit?: number;
}

export async function listOutbox(
  db: KernelStore,
  filter: ListOutboxFilter = {},
): Promise<OutboxMessage[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.organisationId) {
    params.push(filter.organisationId);
    where.push(`organisation_id = $${params.length}`);
  }
  if (filter.personId) {
    params.push(filter.personId);
    where.push(`person_id = $${params.length}`);
  }
  if (filter.status) {
    params.push(filter.status);
    where.push(`status = $${params.length}`);
  }
  const limit = Number.isInteger(filter.limit) && (filter.limit as number) > 0 ? Math.min(filter.limit as number, 500) : 100;
  params.push(limit);
  const rows = await db.all<OutboxRow>(
    `SELECT * FROM channel_outbox ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY created_at DESC LIMIT $${params.length}`,
    params,
  );
  return rows.map(mapMessage);
}

export async function getOutboxMessage(db: KernelStore, messageId: string): Promise<OutboxMessage | null> {
  const row = await db.one<OutboxRow>('SELECT * FROM channel_outbox WHERE id = $1', [messageId]);
  return row ? mapMessage(row) : null;
}

/**
 * The queued → sent transition, written by the delivery worker only after the
 * provider accepted the message. The status guard makes it idempotent: a
 * second report of the same send changes nothing and returns what is stored.
 */
export async function markSent(
  db: KernelStore,
  messageId: string,
  sentAt: string = nowIso(),
): Promise<OutboxMessage | null> {
  await db.run(
    `UPDATE channel_outbox SET status = 'sent', sent_at = $1 WHERE id = $2 AND status = 'queued'`,
    [sentAt, messageId],
  );
  return getOutboxMessage(db, messageId);
}

/**
 * The failed transition. A failure keeps the row so the same notice is not
 * silently re-sent on the next run to a person whose consent may since have
 * been withdrawn.
 */
export async function markFailed(db: KernelStore, messageId: string): Promise<OutboxMessage | null> {
  await db.run(
    `UPDATE channel_outbox SET status = 'failed' WHERE id = $1 AND status = 'queued'`,
    [messageId],
  );
  return getOutboxMessage(db, messageId);
}
