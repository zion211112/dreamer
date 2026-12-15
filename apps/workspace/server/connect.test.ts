import Database from 'better-sqlite3';
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSqliteStore, type KernelStore } from './db/kernel/store.js';
import {
  ConnectError,
  checkConnector,
  createApiKey,
  createSubscription,
  dispatchOutbox,
  initConnectSchema,
  listApiKeys,
  listConnectors,
  listEvents,
  revokeApiKey,
  seedConnectors,
  signDelivery,
  verifyApiKey,
  verifyDeliverySignature,
} from './connect.js';
import { ExchangeError, handleExchangeCommand, resetExchangeRateLimiter } from './exchange.js';
import { INTEGRATION_CATALOG } from './integrations.js';

/**
 * Contract for the exchange layer. The refusals matter more than the happy
 * paths: a key that cannot be forged, an event that cannot be replayed without
 * a signature, and a delivery that fails loudly instead of disappearing.
 */

async function freshStore(): Promise<KernelStore> {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  const db = createSqliteStore(raw);
  await initConnectSchema(db);
  await db.exec(`
    CREATE TABLE outbox_events (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      aggregate_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      institution_id TEXT NOT NULL,
      target_system TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      payload_json TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      delivery_status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      delivered_at TEXT
    );
  `);
  return db;
}

async function insertEvent(db: KernelStore, id: string, type: string): Promise<void> {
  await db.run(
    `INSERT INTO outbox_events
       (id, event_type, aggregate_id, actor_id, institution_id, target_system, idempotency_key,
        payload_json, payload_hash, delivery_status, created_at, delivered_at)
     VALUES ($1, $2, 'UND-TEST-1', 'ACT-TEST', 'INST-TEST', 'connect', $3, '{"n":1}', 'hash', 'pending', $4, NULL)`,
    [id, type, 'idem-' + id, new Date().toISOString()],
  );
}

describe('connect: the registry is seeded once and keeps its shape', () => {
  it('seeds every catalogue source and is idempotent', async () => {
    const db = await freshStore();
    await seedConnectors(db);
    await seedConnectors(db);
    const rows = await listConnectors(db);
    expect(rows).toHaveLength(INTEGRATION_CATALOG.length);
    const sdg = rows.find((row) => row.sourceId === 'un-sdg');
    expect(sdg?.direction).toBe('in');
    expect(sdg?.health).toBe('ok');
    expect(sdg?.status).toBe('connected');
    const daraja = rows.find((row) => row.sourceId === 'daraja');
    expect(daraja?.direction).toBe('duplex');
    expect(daraja?.group).toBe('payments');
  });

  it('refuses to check a connector that does not exist', async () => {
    const db = await freshStore();
    await expect(checkConnector(db, 'CON-NOPE')).rejects.toBeInstanceOf(ConnectError);
  });
});

describe('connect: API keys are hashed, verifiable and revocable', () => {
  it('mints a key, verifies it, and never stores the raw value', async () => {
    const db = await freshStore();
    await seedConnectors(db);
    const connectors = await listConnectors(db);
    const connector = connectors[0];
    const created = await createApiKey(db, {
      organisationId: 'ORG-TEST',
      connectorId: connector.id,
      personId: 'PERSON-TEST',
      label: 'test key',
    });
    expect(created.key).toMatch(/^aptk_[0-9a-f]{8}_/);
    expect(created.record.prefix).toHaveLength(8);

    const verified = await verifyApiKey(db, created.key);
    expect(verified.id).toBe(created.record.id);
    expect(verified.connector.id).toBe(connector.id);

    // The stored row holds a hash, never the key itself.
    const stored = await db.one<{ hash: string }>('SELECT hash FROM connect_api_keys WHERE id = $1', [created.record.id]);
    expect(stored?.hash).not.toBe(created.key);
    expect(stored?.hash).toHaveLength(64);

    const listed = await listApiKeys(db, 'ORG-TEST');
    expect(listed).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain(created.key);
  });

  it('refuses an unknown key and a revoked key with different codes', async () => {
    const db = await freshStore();
    await seedConnectors(db);
    const connector = (await listConnectors(db))[0];
    const created = await createApiKey(db, {
      organisationId: 'ORG-TEST',
      connectorId: connector.id,
      personId: 'PERSON-TEST',
    });
    await revokeApiKey(db, created.record.id);

    await expect(verifyApiKey(db, 'aptk_deadbeef_nope')).rejects.toMatchObject({ code: 'KEY_INVALID' });
    await expect(verifyApiKey(db, created.key)).rejects.toMatchObject({ code: 'KEY_REVOKED' });
  });

  it('refuses a key that is not in the APT-LABS format', async () => {
    const db = await freshStore();
    await expect(verifyApiKey(db, 'sk-live-whatever')).rejects.toMatchObject({ code: 'KEY_INVALID' });
  });
});

describe('connect: delivery signatures', () => {
  const secret = 'whsec_test_secret';
  const body = JSON.stringify({ hello: 'world' });
  const now = 1_800_000_000;

  it('accepts its own signature and refuses a changed body or a stale time', () => {
    const header = `t=${now},v1=${signDelivery(secret, now, body)}`;
    expect(verifyDeliverySignature(secret, header, body, now)).toBe(true);
    expect(verifyDeliverySignature(secret, header, body + ' ', now)).toBe(false);
    expect(verifyDeliverySignature(secret, header, body, now + 301)).toBe(false);
    expect(verifyDeliverySignature(secret, 'nonsense', body, now)).toBe(false);
  });

  it('refuses a signature made with another secret', () => {
    const header = `t=${now},v1=${signDelivery('whsec_other', now, body)}`;
    expect(verifyDeliverySignature(secret, header, body, now)).toBe(false);
  });
});

describe('connect: the dispatcher records every attempt', () => {
  let server: http.Server;
  let base = '';
  let behaviour: 'ok' | 'fail' = 'ok';

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      // Drain the body, then answer according to the switch.
      req.on('data', () => undefined);
      req.on('end', () => {
        res.statusCode = behaviour === 'ok' ? 204 : 500;
        res.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (address && typeof address === 'object') base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('delivers a matching event and marks the outbox delivered', async () => {
    const db = await freshStore();
    await seedConnectors(db);
    const connector = (await listConnectors(db))[0];
    await createSubscription(db, {
      organisationId: 'ORG-TEST',
      connectorId: connector.id,
      eventType: '*',
      endpointUrl: base + '/events',
    });
    await insertEvent(db, 'OUT-TEST-1', 'claim.submitted');

    behaviour = 'ok';
    const results = await dispatchOutbox(db, {});
    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('delivered');
    expect(results[0].responseCode).toBe(204);

    const row = await db.one<{ delivery_status: string }>('SELECT delivery_status FROM outbox_events WHERE id = $1', ['OUT-TEST-1']);
    expect(row?.delivery_status).toBe('delivered');
  });

  it('records a failed attempt and leaves the event pending', async () => {
    const db = await freshStore();
    await seedConnectors(db);
    const connector = (await listConnectors(db))[0];
    await createSubscription(db, {
      organisationId: 'ORG-TEST',
      connectorId: connector.id,
      eventType: 'claim.submitted',
      endpointUrl: base + '/events',
    });
    await insertEvent(db, 'OUT-TEST-2', 'claim.submitted');

    behaviour = 'fail';
    const results = await dispatchOutbox(db, {});
    expect(results[0].status).toBe('failed');
    expect(results[0].responseCode).toBe(500);
    expect(results[0].error).toContain('HTTP 500');

    const events = await listEvents(db, 10);
    const event = events.find((row) => row.id === 'OUT-TEST-2');
    expect(event?.attempts).toHaveLength(1);
    expect(event?.attempts[0].status).toBe('failed');
    const pending = await db.one<{ delivery_status: string }>('SELECT delivery_status FROM outbox_events WHERE id = $1', ['OUT-TEST-2']);
    expect(pending?.delivery_status).toBe('pending');
  });

  it('does nothing when no subscription asks for the event type', async () => {
    const db = await freshStore();
    await seedConnectors(db);
    const connector = (await listConnectors(db))[0];
    await createSubscription(db, {
      organisationId: 'ORG-TEST',
      connectorId: connector.id,
      eventType: 'payment.settled',
      endpointUrl: base + '/events',
    });
    await insertEvent(db, 'OUT-TEST-3', 'claim.submitted');
    expect(await dispatchOutbox(db, {})).toEqual([]);
  });
});

describe('connect: subscription rules', () => {
  it('refuses plain http off the loopback and a malformed event name', async () => {
    const db = await freshStore();
    await seedConnectors(db);
    const connector = (await listConnectors(db))[0];
    await expect(
      createSubscription(db, {
        organisationId: 'ORG-TEST',
        connectorId: connector.id,
        eventType: '*',
        endpointUrl: 'http://example.com/events',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      createSubscription(db, {
        organisationId: 'ORG-TEST',
        connectorId: connector.id,
        eventType: 'NOT A NAME',
        endpointUrl: 'https://example.com/events',
      }),
    ).rejects.toBeInstanceOf(ConnectError);
  });
});

describe('exchange: the key path refuses before any write', () => {
  it('refuses an unknown key with a typed code', async () => {
    const db = await freshStore();
    resetExchangeRateLimiter();
    await expect(
      handleExchangeCommand(db, { rawKey: 'aptk_ffffffff_missing', command: 'register_need' }),
    ).rejects.toBeInstanceOf(ExchangeError);
    await expect(
      handleExchangeCommand(db, { rawKey: 'aptk_ffffffff_missing', command: 'register_need' }),
    ).rejects.toMatchObject({ code: 'KEY_INVALID' });
  });
});
