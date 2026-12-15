/**
 * The inbound APT API (B24 Foundation 3).
 *
 * One endpoint, POST /api/exchange/v1/:command, and one credential path:
 *
 *   bearer key → connect_api_keys row → connector row → organisation →
 *   the person who minted the key → the person's active mandate in that
 *   organisation → executeCommand under that mandate.
 *
 * The external caller never names an actor and never names a permission. The
 * key names a connector; the mandate the minting person actually holds is the
 * authority. A key with no live mandate is refused, even though the key itself
 * is valid — possession is not authority.
 *
 * Every call still runs the kernel command path, so the provenance entry, the
 * idempotency check and the refusal behaviour are the workspace's own. There is
 * no second write path to keep honest.
 */
import type { KernelStore } from './db/kernel/store.js';
import { ConnectError, verifyApiKey, type VerifiedKey } from './connect.js';
import { resolveContext } from './mandates.js';
import { executeCommand } from './engine.js';

export class ExchangeError extends Error {
  constructor(
    readonly code: string,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'ExchangeError';
  }
}

/** Commands whose effect is a balance. Same rule as the browser route. */
const VALUE_COMMANDS = new Set([
  'add_wallet_funds',
  'settle_wallet_movement',
  'invest_in_asset',
  'issue_capital_packet',
]);

/**
 * A small, in-process token bucket. The prototype runs one instance; the
 * contract stays the same when a shared limiter lands. The limit is per key,
 * so one noisy partner cannot spend another's quota.
 */
const WINDOW_MS = 60_000;
const PER_KEY_PER_MINUTE = 60;
const buckets = new Map<string, { windowStart: number; count: number }>();

function rateLimited(keyId: string): boolean {
  const now = Date.now();
  const bucket = buckets.get(keyId);
  if (!bucket || now - bucket.windowStart >= WINDOW_MS) {
    buckets.set(keyId, { windowStart: now, count: 1 });
    return false;
  }
  bucket.count += 1;
  return bucket.count > PER_KEY_PER_MINUTE;
}

export interface ExchangeInput {
  rawKey: string;
  command: string;
  payload?: Record<string, unknown>;
  idempotencyKey?: string;
}

export interface ExchangeResult {
  ok: true;
  command: string;
  result: Record<string, unknown>;
  key: { id: string; prefix: string; organisationId: string; connectorId: string };
}

/**
 * Run one inbound command. Refusals are typed, so a partner can tell a bad key
 * from a missing mandate from a rate limit without reading a log.
 */
export async function handleExchangeCommand(
  db: KernelStore,
  input: ExchangeInput,
): Promise<ExchangeResult> {
  const command = String(input.command ?? '').trim();
  if (!command) throw new ExchangeError('MISSING_COMMAND', 400, 'A command name is required.');

  let key: VerifiedKey;
  try {
    key = await verifyApiKey(db, input.rawKey);
  } catch (err) {
    if (err instanceof ConnectError) throw new ExchangeError(err.code, err.statusCode, err.message);
    throw err;
  }

  if (rateLimited(key.id)) {
    throw new ExchangeError('RATE_LIMITED', 429, 'This key may send 60 calls a minute.');
  }

  // The key does not carry authority. The minting person's live mandate does.
  const person = await db.one<{ kernel_actor_id: string | null }>(
    'SELECT kernel_actor_id FROM pilot_persons WHERE id = $1',
    [key.createdByPersonId],
  );
  if (!person?.kernel_actor_id) {
    throw new ExchangeError(
      'MANDATE_REQUIRED',
      403,
      'The key was minted by a person with no kernel actor; it holds no authority to lend.',
    );
  }
  const context = await resolveContext(db, key.createdByPersonId, key.organisationId);
  if (!context || context.kind !== 'organisation') {
    throw new ExchangeError(
      'MANDATE_REQUIRED',
      403,
      'The person who minted this key holds no live mandate in that organisation.',
    );
  }

  if (VALUE_COMMANDS.has(command) && !context.mandate.authorityScope.includes('record_value_entry')) {
    throw new ExchangeError(
      'AUTHORITY_DENIED',
      403,
      'That office holds no authority to record value entries.',
    );
  }

  const result = await executeCommand(db, {
    actorId: person.kernel_actor_id,
    command,
    payload: input.payload ?? {},
    idempotencyKey: input.idempotencyKey,
    representation: {
      organisationId: key.organisationId,
      mandateId: context.mandate.id,
    },
  });

  return {
    ok: true,
    command,
    result,
    key: {
      id: key.id,
      prefix: key.prefix,
      organisationId: key.organisationId,
      connectorId: key.connectorId,
    },
  };
}

/** Test seam: a fresh limiter, so one spec cannot exhaust another's quota. */
export function resetExchangeRateLimiter(): void {
  buckets.clear();
}
