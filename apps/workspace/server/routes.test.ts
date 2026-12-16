import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import Database from 'better-sqlite3';
import { createSqliteStore } from './db/kernel/store.js';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * Route-level contract tests for the identity boundary. These drive the real
 * Express app over HTTP against a throwaway SQLite file, because the failures
 * worth catching here are exactly the ones a helper-level test cannot see:
 * which door a request is allowed through, and what scope it reads at.
 */

/**
 * The suite boots a real Express app against a fresh SQLite file and its first
 * request pays the whole cold-start cost (module transform, schema, seeding).
 * On a cold cache that lands just over Vitest's 5s default, so the budget here
 * is generous on purpose rather than loosening anything the runner owns.
 */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let server: Server;
let base: string;
let dataDir: string;

const PASSWORD = 'correct-horse-battery-staple';

function sessionCookie(response: Response): string {
  const cookie = response.headers
    .getSetCookie()
    .find((entry) => entry.startsWith('apt_pilot_session='));
  if (!cookie) throw new Error('no session cookie in response');
  return cookie.split(';')[0];
}

type SignedIn = { cookie: string; csrf: string; actorId: string };

async function register(name: string, email: string): Promise<SignedIn> {
  const response = await fetch(base + '/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, email, password: PASSWORD }),
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { csrfToken: string; person: { kernelActorId: string } };
  return { cookie: sessionCookie(response), csrf: body.csrfToken, actorId: body.person.kernelActorId };
}

async function signIn(email: string, password: string): Promise<SignedIn> {
  const response = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { csrfToken: string };
  return { cookie: sessionCookie(response), csrf: body.csrfToken, actorId: '' };
}

// Two accounts: the first registered is the platform operator (it reviews
// agents and mints SBTS); the second is a plain builder.
let operator: SignedIn;
let builder: SignedIn;

// This hook boots the whole Express app: a cold schema, the seed, and the
// first esbuild transform of the module graph. That is a real boot, not a
// hang, and on a cold cache here it has taken over 30s — the default
// hookTimeout — so the budget is declared rather than inherited.
const BOOT_TIMEOUT_MS = 120_000;

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'aptlabs-routes-'));
  process.env.APT_DB_PATH = path.join(dataDir, 'routes.db');
  const module = await import('./index.js');
  const app = module.default;
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = 'http://127.0.0.1:' + String((server.address() as AddressInfo).port);
  operator = await register('Operator One', 'operator@example.com');
  builder = await register('Builder Two', 'builder@example.com');
}, BOOT_TIMEOUT_MS);

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  // The kernel keeps its SQLite handle open for the life of the process, and
  // Windows refuses to unlink an open database. Temp cleanup is best effort.
  try {
    rmSync(dataDir, { recursive: true, force: true });
  } catch {
    /* left for the OS temp sweeper */
  }
});

describe('unauthenticated access', () => {
  it('refuses workspace reads without a session', async () => {
    for (const route of ['/api/bootstrap', '/api/today', '/api/undertakings/UND-2026-0418', '/api/provenance']) {
      const response = await fetch(base + route);
      expect(response.status, route).toBe(401);
    }
  });

  it('answers the session probe with 200 and authenticated: false', async () => {
    const response = await fetch(base + '/api/auth/session');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ authenticated: false });
  });

  it('refuses governed writes without a session', async () => {
    const response = await fetch(base + '/api/commands/execute', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ command: 'submit_intention', payload: {} }),
    });
    expect(response.status).toBe(401);
  });
});

describe('sign-in', () => {
  it('rejects a wrong password', async () => {
    const wrong = await register('Wrong Password', 'wrong@example.com');
    expect(wrong.actorId).toBeTruthy();
    const response = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'wrong@example.com', password: 'not-the-password' }),
    });
    expect(response.status).toBe(401);
  });

  it('accepts a fresh sign-in and issues an HttpOnly cookie', async () => {
    const response = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'builder@example.com', password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    const cookie = response.headers.getSetCookie().find((entry) => entry.startsWith('apt_pilot_session='));
    expect(cookie).toBeTruthy();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('does not mark the session cookie Secure on plain HTTP', async () => {
    const response = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'builder@example.com', password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    const cookie = response.headers.getSetCookie().find((entry) => entry.startsWith('apt_pilot_session='))!;
    expect(cookie).not.toMatch(/Secure/i);
  });

  it('marks the session cookie Secure behind an https edge', async () => {
    const response = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-proto': 'https' },
      body: JSON.stringify({ email: 'builder@example.com', password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    const cookie = response.headers.getSetCookie().find((entry) => entry.startsWith('apt_pilot_session='))!;
    expect(cookie).toMatch(/Secure/i);
  });
});

describe('CSRF', () => {
  it('refuses a governed write that omits the per-session token', async () => {
    const response = await fetch(base + '/api/commands/execute', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: builder.cookie },
      body: JSON.stringify({ command: 'claim_work_opportunity', payload: { workId: 'WRK-05' } }),
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe('CSRF_FAILED');
  });

  it('refuses a token minted for another session', async () => {
    const first = await signIn('builder@example.com', PASSWORD);
    const second = await signIn('builder@example.com', PASSWORD);
    const response = await fetch(base + '/api/commands/execute', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: second.cookie,
        'x-csrf-token': first.csrf,
      },
      body: JSON.stringify({ command: 'claim_work_opportunity', payload: { workId: 'WRK-05' } }),
    });
    expect(response.status).toBe(403);
  });

  it('lets a correctly signed write reach the kernel', async () => {
    const response = await fetch(base + '/api/commands/execute', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: builder.cookie, 'x-csrf-token': builder.csrf },
      body: JSON.stringify({ command: 'no_such_command', payload: {} }),
    });
    // Past the identity boundary the kernel answers the unknown command; a 401 or
    // 403 here would mean the CSRF gate swallowed the request instead.
    expect([400, 404, 422]).toContain(response.status);
  });
});

describe('read scope', () => {
  it('pins bootstrap to the session actor by default', async () => {
    const response = await fetch(base + '/api/bootstrap', { headers: { cookie: builder.cookie } });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { currentActor: { id: string } };
    expect(payload.currentActor.id).toBe(builder.actorId);
  });

  it('pins a view-as lens for a non-operator', async () => {
    const lens = await fetch(base + `/api/bootstrap?actorId=${encodeURIComponent(operator.actorId)}`, {
      headers: { cookie: builder.cookie },
    });
    expect(lens.status).toBe(200);
    const lensPayload = (await lens.json()) as { currentActor: { id: string } };
    // A non-operator may not read another actor's scope: the request is pinned
    // to their own actor, which is the same shape the session actor sees.
    expect(lensPayload.currentActor.id).toBe(builder.actorId);
  });

  it('lets a platform operator view another actor explicitly', async () => {
    const response = await fetch(base + `/api/bootstrap?actorId=${encodeURIComponent(builder.actorId)}`, {
      headers: { cookie: operator.cookie },
    });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { currentActor: { id: string } };
    expect(payload.currentActor.id).toBe(builder.actorId);
  });

  it('answers bootstrap read-only: repeated reads create no records or ledger entries', async () => {
    // A GET must never seed, heal or otherwise write. Snapshot the ledger and
    // the undertaking set, call bootstrap five times, and prove nothing moved.
    // A previous defect seeded the kernel during the first bootstrap request.
    const beforeProvenance = (await (
      await fetch(base + '/api/provenance?limit=200', { headers: { cookie: builder.cookie } })
    ).json()) as { count: number; entries: Array<{ seq: number }> };
    const beforeBootstrap = (await (
      await fetch(base + '/api/bootstrap', { headers: { cookie: builder.cookie } })
    ).json()) as { undertakings: Array<{ id: string }> };

    for (let i = 0; i < 5; i += 1) {
      const res = await fetch(base + '/api/bootstrap', { headers: { cookie: builder.cookie } });
      expect(res.status).toBe(200);
    }

    const afterProvenance = (await (
      await fetch(base + '/api/provenance?limit=200', { headers: { cookie: builder.cookie } })
    ).json()) as { count: number; entries: Array<{ seq: number }> };
    const afterBootstrap = (await (
      await fetch(base + '/api/bootstrap', { headers: { cookie: builder.cookie } })
    ).json()) as { undertakings: Array<{ id: string }> };

    expect(afterProvenance.count).toBe(beforeProvenance.count);
    expect(afterBootstrap.undertakings.map((u) => u.id)).toEqual(
      beforeBootstrap.undertakings.map((u) => u.id)
    );
  });

  it('serves Today at the session scope', async () => {
    const response = await fetch(base + '/api/today', { headers: { cookie: builder.cookie } });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      actorId: string;
      items: unknown[];
      counts: { critical: number; attention: number; info: number };
    };
    expect(payload.actorId).toBe(builder.actorId);
    expect(Array.isArray(payload.items)).toBe(true);
    expect(payload.counts.critical + payload.counts.attention + payload.counts.info).toBe(payload.items.length);
  });
});

describe('ledger provenance', () => {
  // A governed write writes a real entry the chain can be verified over.
  beforeAll(async () => {
    const response = await fetch(base + '/api/commands/execute', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: builder.cookie, 'x-csrf-token': builder.csrf },
      body: JSON.stringify({ command: 'claim_work_opportunity', payload: { workId: 'WRK-05' } }),
    });
    expect(response.status).toBe(200);
  });

  it('verifies the chain links it serves', async () => {
    const response = await fetch(base + '/api/provenance/verify', { headers: { cookie: builder.cookie } });
    expect(response.status).toBe(200);
    const result = (await response.json()) as {
      verified: boolean;
      checked: number;
      fromSeq: number | null;
      toSeq: number | null;
      brokenLinkAt: number | null;
    };
    expect(result.brokenLinkAt).toBeNull();
    expect(result.verified).toBe(true);
    expect(result.checked).toBeGreaterThan(0);
    expect(result.checked).toBeLessThanOrEqual(60);
    expect((result.toSeq ?? 0) - (result.fromSeq ?? 0) + 1).toBe(result.checked);
  });

  it('names the seq where a link stops matching its predecessor', async () => {
    const file = process.env.APT_DB_PATH as string;
    const db = createSqliteStore(new Database(file));
    const newest = await db.one('SELECT seq, prev_log_hash FROM provenance_log ORDER BY seq DESC LIMIT 1', []) as { seq: number; prev_log_hash: string };
    await db.run('UPDATE provenance_log SET prev_log_hash = $1 WHERE seq = $2', ['f'.repeat(64), newest.seq]);
    await db.close();

    try {
      const response = await fetch(base + '/api/provenance/verify', { headers: { cookie: builder.cookie } });
      const result = (await response.json()) as {
        verified: boolean;
        checked: number;
        brokenLinkAt: number | null;
      };
      expect(result.verified).toBe(false);
      expect(result.brokenLinkAt).toBe(newest.seq);
      expect(result.checked).toBeGreaterThanOrEqual(1);
    } finally {
      const restore = new Database(file);
      restore
        .prepare('UPDATE provenance_log SET prev_log_hash = ? WHERE seq = ?')
        .run(newest.prev_log_hash, newest.seq);
      restore.close();
    }
  });

  it('pages the ledger by seq and reports the whole total', async () => {
    const response = await fetch(base + '/api/provenance?limit=5', { headers: { cookie: builder.cookie } });
    expect(response.status).toBe(200);
    const first = (await response.json()) as {
      entries: Array<{ seq: number }>;
      total: number;
    };
    expect(first.entries).toHaveLength(Math.min(5, first.total));
    expect(first.total).toBeGreaterThan(0);
    const oldest = first.entries[first.entries.length - 1].seq;
    const nextResponse = await fetch(base + `/api/provenance?limit=5&before=${oldest}`, {
      headers: { cookie: builder.cookie },
    });
    const next = (await nextResponse.json()) as { entries: Array<{ seq: number }> };
    expect(next.entries.length).toBeLessThanOrEqual(5);
    expect(next.entries.every((entry) => entry.seq < oldest)).toBe(true);
    const seen = new Set(first.entries.map((entry) => entry.seq));
    expect(next.entries.some((entry) => seen.has(entry.seq))).toBe(false);
  });
});

describe('operating packs routes', () => {
  let organisationId: string;
  let mandateId: string;

  beforeAll(async () => {
    const created = await fetch(base + '/api/organisations', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: builder.cookie, 'x-csrf-token': builder.csrf },
      body: JSON.stringify({ name: 'Pack Route Org', kind: 'community_group' }),
    });
    expect(created.status).toBe(200);
    const body = (await created.json()) as { organisationId: string; mandateId: string };
    organisationId = body.organisationId;
    mandateId = body.mandateId;
  });

  it('refuses a pack read without a session', async () => {
    const response = await fetch(base + `/api/organisations/${organisationId}/operating-packs`);
    expect(response.status).toBe(401);
  });

  it('refuses a pack read without a live mandate', async () => {
    const response = await fetch(base + `/api/organisations/${organisationId}/operating-packs`, {
      headers: { cookie: builder.cookie },
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe('MANDATE_REQUIRED');
  });

  it('lists installed packs under a live mandate', async () => {
    const response = await fetch(base + `/api/organisations/${organisationId}/operating-packs`, {
      headers: { cookie: builder.cookie, 'x-packs-mandate': mandateId },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { installed: unknown[] };
    expect(Array.isArray(body.installed)).toBe(true);
  });
});

describe('portable record reads', () => {
  it('refuses an organisation export without a session', async () => {
    const response = await fetch(base + '/api/organisations/ORG-NOT-MINE/export');
    expect(response.status).toBe(401);
  });

  it('refuses an organisation export without a live mandate in that organisation', async () => {
    const response = await fetch(base + '/api/organisations/ORG-NOT-MINE/export', {
      headers: { cookie: builder.cookie },
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe('MANDATE_REQUIRED');
  });

  it('refuses a credential list for another person', async () => {
    const response = await fetch(base + '/api/people/PER-NOT-MINE/credentials', {
      headers: { cookie: builder.cookie },
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe('FORBIDDEN');
  });
});

describe('ledger and event visibility', () => {
  let viewer: SignedIn;
  let ownUndertakingId = '';

  beforeAll(async () => {
    viewer = await register('Viewer Three', 'viewer@example.com');

    // A plain personal write: one undertaking, one ledger entry, one outbox event.
    const created = await fetch(base + '/api/commands/execute', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: viewer.cookie,
        'x-csrf-token': viewer.csrf,
      },
      body: JSON.stringify({
        command: 'create_personal_undertaking',
        payload: {
          templateId: 'build_or_repair',
          title: 'Viewer private repair',
          description: 'Personal work used to check ledger and event scope.',
        },
      }),
    });
    expect(created.status).toBe(200);
    const body = (await created.json()) as { result: { undertaking: { id: string } } };
    ownUndertakingId = body.result.undertaking.id;
  });

  it('shows a new reader their own ledger entry and no other person’s', async () => {
    const viewerResponse = await fetch(base + '/api/provenance?limit=200', {
      headers: { cookie: viewer.cookie },
    });
    expect(viewerResponse.status).toBe(200);
    const viewerLedger = (await viewerResponse.json()) as {
      entries: Array<{ actorId: string; institutionId: string; entityId: string }>;
      total: number;
    };
    expect(viewerLedger.entries.some((entry) => entry.entityId === ownUndertakingId)).toBe(true);
    expect(viewerLedger.total).toBe(viewerLedger.entries.length);

    const builderResponse = await fetch(base + '/api/provenance?limit=200', {
      headers: { cookie: builder.cookie },
    });
    const builderLedger = (await builderResponse.json()) as {
      entries: Array<{ actorId: string; entityId: string }>;
    };
    // Builder's own entries stay visible to the builder...
    expect(builderLedger.entries.some((entry) => entry.actorId === builder.actorId)).toBe(true);
    // ...and the viewer's personal entry never enters the builder's ledger.
    expect(builderLedger.entries.some((entry) => entry.entityId === ownUndertakingId)).toBe(false);
  });

  it('keeps bootstrap outbox, bootstrap ledger and Connect events in agreement', async () => {
    const viewerEventsResponse = await fetch(base + '/api/connect/events', {
      headers: { cookie: viewer.cookie },
    });
    expect(viewerEventsResponse.status).toBe(200);
    const viewerEvents = (await viewerEventsResponse.json()) as {
      events: Array<{ id: string; aggregateId: string }>;
    };
    expect(viewerEvents.events.some((event) => event.aggregateId === ownUndertakingId)).toBe(true);

    const viewerBootstrapResponse = await fetch(base + '/api/bootstrap', {
      headers: { cookie: viewer.cookie },
    });
    const viewerBootstrap = (await viewerBootstrapResponse.json()) as {
      outbox: Array<{ id: string }>;
      provenance: Array<{ entityId: string }>;
    };
    // Records' outbox count and Connect's event list are the same scoped set.
    expect(viewerBootstrap.outbox.map((row) => row.id)).toEqual(
      viewerEvents.events.map((row) => row.id)
    );
    expect(viewerBootstrap.provenance.some((entry) => entry.entityId === ownUndertakingId)).toBe(
      true
    );

    const builderEventsResponse = await fetch(base + '/api/connect/events', {
      headers: { cookie: builder.cookie },
    });
    const builderEvents = (await builderEventsResponse.json()) as {
      events: Array<{ aggregateId: string }>;
    };
    expect(builderEvents.events.some((event) => event.aggregateId === ownUndertakingId)).toBe(false);

    const builderBootstrap = (await (
      await fetch(base + '/api/bootstrap', { headers: { cookie: builder.cookie } })
    ).json()) as {
      outbox: Array<{ aggregateId: string }>;
      provenance: Array<{ entityId: string }>;
    };
    expect(builderBootstrap.outbox.some((event) => event.aggregateId === ownUndertakingId)).toBe(
      false
    );
    expect(builderBootstrap.provenance.some((entry) => entry.entityId === ownUndertakingId)).toBe(
      false
    );
  });
});
