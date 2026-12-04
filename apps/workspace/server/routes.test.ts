import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import Database from 'better-sqlite3';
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

const DEMO_PASSWORD = 'PilotDemo!2026';
const DEMO_EMAIL = 'nadia@demo.aptlabs.local';

function sessionCookie(response: Response): string {
  const cookie = response.headers
    .getSetCookie()
    .find((entry) => entry.startsWith('apt_pilot_session='));
  if (!cookie) throw new Error('no session cookie in response');
  return cookie.split(';')[0];
}

async function signIn(email: string, password: string): Promise<{ cookie: string; csrf: string }> {
  const response = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { csrfToken: string };
  return { cookie: sessionCookie(response), csrf: body.csrfToken };
}

beforeAll(async () => {
  dataDir = mkdtempSync(path.join(tmpdir(), 'aptlabs-routes-'));
  process.env.APT_DB_PATH = path.join(dataDir, 'routes.db');
  const module = await import('./index.js');
  const app = module.default;
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = 'http://127.0.0.1:' + String((server.address() as AddressInfo).port);
});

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
    for (const route of [
      '/api/bootstrap',
      '/api/today',
      '/api/undertakings/UND-2026-0418',
      '/api/provenance',
    ]) {
      const response = await fetch(base + route);
      expect(response.status, route).toBe(401);
    }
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
    const response = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: DEMO_EMAIL, password: 'not-the-password' }),
    });
    expect(response.status).toBe(401);
  });

  it('accepts the published demo password and issues an HttpOnly cookie', async () => {
    const response = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: DEMO_EMAIL, password: DEMO_PASSWORD }),
    });
    expect(response.status).toBe(200);
    const cookie = response.headers
      .getSetCookie()
      .find((entry) => entry.startsWith('apt_pilot_session='));
    expect(cookie).toBeTruthy();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('does not mark the session cookie Secure on plain HTTP', async () => {
    const response = await fetch(base + '/api/auth/demo', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });
    expect(response.status).toBe(200);
    const cookie = response.headers
      .getSetCookie()
      .find((entry) => entry.startsWith('apt_pilot_session='))!;
    expect(cookie).not.toMatch(/Secure/i);
  });

  it('marks the session cookie Secure behind an https edge', async () => {
    const response = await fetch(base + '/api/auth/demo', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-proto': 'https' },
      body: '{}',
    });
    expect(response.status).toBe(200);
    const cookie = response.headers
      .getSetCookie()
      .find((entry) => entry.startsWith('apt_pilot_session='))!;
    expect(cookie).toMatch(/Secure/i);
  });
});

describe('CSRF', () => {
  it('refuses a governed write that omits the per-session token', async () => {
    const { cookie } = await signIn(DEMO_EMAIL, DEMO_PASSWORD);
    const response = await fetch(base + '/api/commands/execute', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ command: 'submit_intention', payload: {} }),
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe('CSRF_FAILED');
  });

  it('refuses a token minted for another session', async () => {
    const first = await signIn(DEMO_EMAIL, DEMO_PASSWORD);
    const second = await signIn(DEMO_EMAIL, DEMO_PASSWORD);
    const response = await fetch(base + '/api/commands/execute', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: second.cookie,
        'x-csrf-token': first.csrf,
      },
      body: JSON.stringify({ command: 'submit_intention', payload: {} }),
    });
    expect(response.status).toBe(403);
  });

  it('lets a correctly signed write reach the kernel', async () => {
    const { cookie, csrf } = await signIn(DEMO_EMAIL, DEMO_PASSWORD);
    const response = await fetch(base + '/api/commands/execute', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': csrf },
      body: JSON.stringify({ command: 'no_such_command', payload: {} }),
    });
    // Past the identity boundary the kernel answers the unknown command; a 401 or
    // 403 here would mean the CSRF gate swallowed the request instead.
    expect([400, 404, 422]).toContain(response.status);
  });
});

describe('read scope', () => {
  it('pins bootstrap to the session actor by default', async () => {
    const { cookie } = await signIn(DEMO_EMAIL, DEMO_PASSWORD);
    const response = await fetch(base + '/api/bootstrap', { headers: { cookie } });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { currentActor: { id: string } };
    expect(payload.currentActor.id).toBe('ACT-NADIA');
  });

  it('applies redaction to a requested view-as lens instead of widening it', async () => {
    const { cookie } = await signIn(DEMO_EMAIL, DEMO_PASSWORD);
    const ownResponse = await fetch(base + '/api/bootstrap', { headers: { cookie } });
    const own = (await ownResponse.json()) as { undertakings: unknown[] };
    const lensResponse = await fetch(base + '/api/bootstrap?actorId=ACT-KIPROP', {
      headers: { cookie },
    });
    const lens = (await lensResponse.json()) as {
      currentActor: { id: string };
      undertakings: unknown[];
    };
    expect(lens.currentActor.id).toBe('ACT-KIPROP');
    expect(lens.undertakings.length).toBeLessThanOrEqual(own.undertakings.length);
  });

  it('serves Today at the session scope', async () => {
    const { cookie } = await signIn(DEMO_EMAIL, DEMO_PASSWORD);
    const response = await fetch(base + '/api/today', { headers: { cookie } });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      actorId: string;
      items: unknown[];
      counts: { critical: number; attention: number; info: number };
    };
    expect(payload.actorId).toBe('ACT-NADIA');
    expect(Array.isArray(payload.items)).toBe(true);
    expect(payload.counts.critical + payload.counts.attention + payload.counts.info).toBe(
      payload.items.length
    );
  });

  it('verifies the chain links it serves', async () => {
    const { cookie } = await signIn(DEMO_EMAIL, DEMO_PASSWORD);
    const response = await fetch(base + '/api/provenance/verify', { headers: { cookie } });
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
    // The window is contiguous, so its endpoints span exactly what it checked.
    expect((result.toSeq ?? 0) - (result.fromSeq ?? 0) + 1).toBe(result.checked);
  });

  it('names the seq where a link stops matching its predecessor', async () => {
    const { cookie } = await signIn(DEMO_EMAIL, DEMO_PASSWORD);
    const file = process.env.APT_DB_PATH as string;
    const db = new Database(file);
    const newest = db
      .prepare('SELECT seq, prev_log_hash FROM provenance_log ORDER BY seq DESC LIMIT 1')
      .get() as { seq: number; prev_log_hash: string };
    db.prepare('UPDATE provenance_log SET prev_log_hash = ? WHERE seq = ?').run(
      'f'.repeat(64),
      newest.seq
    );
    db.close();

    try {
      const response = await fetch(base + '/api/provenance/verify', { headers: { cookie } });
      const result = (await response.json()) as {
        verified: boolean;
        checked: number;
        brokenLinkAt: number | null;
      };
      expect(result.verified).toBe(false);
      expect(result.brokenLinkAt).toBe(newest.seq);
      expect(result.checked).toBeGreaterThan(1);
    } finally {
      const restore = new Database(file);
      restore
        .prepare('UPDATE provenance_log SET prev_log_hash = ? WHERE seq = ?')
        .run(newest.prev_log_hash, newest.seq);
      restore.close();
    }
  });

  it('pages the ledger by seq and reports the whole total', async () => {
    const { cookie } = await signIn(DEMO_EMAIL, DEMO_PASSWORD);
    const firstResponse = await fetch(base + '/api/provenance?limit=5', { headers: { cookie } });
    expect(firstResponse.status).toBe(200);
    const first = (await firstResponse.json()) as {
      entries: Array<{ seq: number }>;
      total: number;
    };
    expect(first.entries).toHaveLength(5);
    expect(first.total).toBeGreaterThan(5);

    const oldest = first.entries[first.entries.length - 1].seq;
    const nextResponse = await fetch(base + `/api/provenance?limit=5&before=${oldest}`, {
      headers: { cookie },
    });
    const next = (await nextResponse.json()) as { entries: Array<{ seq: number }> };
    expect(next.entries.length).toBeGreaterThan(0);
    expect(next.entries.length).toBeLessThanOrEqual(5);
    expect(next.entries.every((entry) => entry.seq < oldest)).toBe(true);
    // Pages tile the ledger: nothing appears twice.
    const seen = new Set(first.entries.map((entry) => entry.seq));
    expect(next.entries.some((entry) => seen.has(entry.seq))).toBe(false);
  });
});
