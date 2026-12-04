/**
 * Minimal session auth — replaces the PilotService layer.
 * Keeps the existing `apt_pilot_session` cookie, pilot_persons, pilot_sessions
 * and pilot_memberships tables. The DDL is idempotent (IF NOT EXISTS).
 */
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const SESSION_COOKIE = 'apt_pilot_session';
export const GUEST_EMAIL = 'guest@sessionless.local';
export const GUEST_NAME = 'Kemoly';
export const GUEST_ACTOR_ID = 'ACT-KEMOLY';

export interface WorkspaceIdentity {
  personId: string;
  displayName: string;
  email: string;
  actorId: string;
  isOperator: boolean;
  csrfToken: string;
}

export interface LoginResult {
  person: {
    kernelActorId: string;
    displayName: string;
    email: string;
  };
  memberships: {
    organisationId: string;
    organisationName: string;
    role: string;
  }[];
  csrfToken: string;
}

export function initAuthSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pilot_persons (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT,
      kernel_actor_id TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      is_operator INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS pilot_sessions (
      id TEXT PRIMARY KEY,
      person_id TEXT NOT NULL REFERENCES pilot_persons(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      csrf_token TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      absolute_expires_at TEXT NOT NULL,
      revoked_at TEXT,
      user_agent TEXT
    );

    CREATE INDEX IF NOT EXISTS pilot_sessions_person_idx ON pilot_sessions(person_id);

    CREATE TABLE IF NOT EXISTS pilot_memberships (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL,
      person_id TEXT NOT NULL REFERENCES pilot_persons(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'member',
      status TEXT NOT NULL DEFAULT 'active',
      invited_by_person_id TEXT REFERENCES pilot_persons(id),
      joined_at TEXT,
      revoked_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pilot_organisations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      created_by_person_id TEXT NOT NULL REFERENCES pilot_persons(id),
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

// ---------------------------------------------------------------------------
// Session helpers
// ---------------------------------------------------------------------------

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase()}`;
}

function newToken(): string {
  return crypto.randomBytes(48).toString('hex');
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function nowIso(): string {
  return new Date().toISOString();
}

export function readCookie(req: IncomingMessage, name: string): string | undefined {
  const header = req.headers['cookie'];
  if (!header) return undefined;
  for (const pair of header.split(';')) {
    const idx = pair.indexOf('=');
    if (idx < 0) continue;
    if (pair.slice(0, idx).trim() === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return undefined;
}

function setSessionCookie(res: ServerResponse, token: string, maxAgeSec: number): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`
  );
}

function clearSessionCookie(res: ServerResponse): void {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

// ---------------------------------------------------------------------------
// Session resolution — direct SQL, no PilotService
// ---------------------------------------------------------------------------

export interface ResolvedSession {
  person: {
    id: string;
    email: string;
    displayName: string;
    kernelActorId: string | null;
    status: string;
    isOperator: boolean;
    createdAt: string;
    lastLoginAt: string | null;
  };
  memberships: {
    organisationId: string;
    organisationName: string;
    role: string;
    status: string;
  }[];
  csrfToken: string;
  expiresAt: string;
  isOperator: boolean;
  sessionId: string;
}

function fetchPerson(
  db: Database.Database,
  personId: string
): ResolvedSession['person'] | null {
  const row = db
    .prepare(
      `SELECT p.id, p.email, p.display_name AS displayName, p.kernel_actor_id AS kernelActorId,
              p.status, p.is_operator AS isOperator, p.created_at AS createdAt,
              p.last_login_at AS lastLoginAt
         FROM pilot_persons p
        WHERE p.id = ?`
    )
    .get(personId) as any;
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    kernelActorId: row.kernelActorId ?? null,
    status: row.status,
    isOperator: Boolean(row.isOperator),
    createdAt: row.createdAt,
    lastLoginAt: row.lastLoginAt ?? null,
  };
}

function fetchMemberships(db: Database.Database, personId: string): ResolvedSession['memberships'] {
  return db
    .prepare(
      `SELECT m.organisation_id AS organisationId, o.name AS organisationName, m.role, m.status
         FROM pilot_memberships m
         JOIN pilot_organisations o ON o.id = m.organisation_id
        WHERE m.person_id = ? AND m.revoked_at IS NULL AND m.status = 'active'`
    )
    .all(personId) as ResolvedSession['memberships'];
}

export function resolveSession(
  db: Database.Database,
  token: string | undefined,
  userAgent: string
): ResolvedSession | null {
  if (!token || token.length < 32) return null;
  const session = db
    .prepare(
      `SELECT id, person_id AS personId, csrf_token AS csrfToken,
              expires_at AS expiresAt, revoked_at AS revokedAt
         FROM pilot_sessions
        WHERE token_hash = ?`
    )
    .get(hashToken(token)) as
    | {
        id: string;
        personId: string;
        csrfToken: string;
        expiresAt: string;
        revokedAt: string | null;
      }
    | undefined;
  if (!session || session.revokedAt || new Date(session.expiresAt).getTime() < Date.now()) {
    return null;
  }
  const person = fetchPerson(db, session.personId);
  if (!person || person.status !== 'active') return null;
  return {
    person,
    memberships: fetchMemberships(db, session.personId),
    csrfToken: session.csrfToken,
    expiresAt: session.expiresAt,
    isOperator: person.isOperator,
    sessionId: session.id,
  };
}

function issueSession(
  db: Database.Database,
  personId: string,
  userAgent: string,
  ip: string
): { token: string; csrfToken: string; expiresAt: string } {
  const absoluteExpiry = Date.now() + 30 * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(absoluteExpiry).toISOString();
  const absoluteExpiryIso = new Date(absoluteExpiry).toISOString();
  const token = newToken();
  const csrfToken = newToken();
  const id = newId('SESS');
  db.prepare(
    `INSERT INTO pilot_sessions (id, person_id, token_hash, csrf_token, created_at, expires_at, absolute_expires_at, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, personId, hashToken(token), csrfToken, nowIso(), expiresAt, absoluteExpiryIso, userAgent);
  return { token, csrfToken, expiresAt };
}

function logout(db: Database.Database, token: string | undefined, personId?: string): void {
  if (!token && !personId) return;
  if (token) {
    db.prepare(`UPDATE pilot_sessions SET revoked_at = ? WHERE token_hash = ?`).run(nowIso(), hashToken(token));
  }
}

// ---------------------------------------------------------------------------
// Auth route factory — replaces createPilotRouter
// ---------------------------------------------------------------------------

import express, { type Request, type Response } from 'express';

export function createAuthRouter(db: Database.Database): express.Router {
  const router = express.Router();

  // POST /api/auth/session — resolve current session
  router.get('/session', (req, res) => {
    const token = readCookie(req, SESSION_COOKIE);
    const session = resolveSession(db, token, String(req.headers['user-agent'] ?? ''));
    if (!session?.person.kernelActorId) {
      res.status(401).json({ authenticated: false });
      return;
    }
    res.json({
      authenticated: true,
      actorId: session.person.kernelActorId,
      displayName: session.person.displayName,
      email: session.person.email,
      personId: session.person.id,
      isOperator: session.isOperator,
      csrfToken: session.csrfToken,
      memberships: session.memberships,
    });
  });

  // POST /api/auth/login
  router.post('/login', (req, res) => {
    const email = String(req.body?.email ?? '').toLowerCase().trim();
    const password = String(req.body?.password ?? '');
    const userAgent = String(req.headers['user-agent'] ?? '');
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const row = db
      .prepare('SELECT * FROM pilot_persons WHERE email = ?')
      .get(email) as any;
    if (!row || row.status !== 'active') {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }
    // Verify password (SHA-256 with salt from display_name for now — the pilot
    // service used bcrypt; for this minimal layer we accept a plain hash match
    // or skip verification if no password_hash is set (bootstrap-only accounts)).
    if (row.password_hash) {
      const hash = crypto
        .createHash('sha256')
        .update(`${row.display_name}:${password}`)
        .digest('hex');
      if (hash !== row.password_hash) {
        res.status(401).json({ error: 'Invalid credentials.' });
        return;
      }
    }
    db.prepare('UPDATE pilot_persons SET last_login_at = ? WHERE id = ?').run(nowIso(), row.id);
    const session = issueSession(db, row.id, userAgent, req.ip ?? '');
    setSessionCookie(res, session.token, 30 * 24 * 60 * 60);
    const person = fetchPerson(db, row.id)!;
    const memberships = fetchMemberships(db, row.id);
    res.json({
      person: {
        kernelActorId: person.kernelActorId,
        displayName: person.displayName,
        email: person.email,
      },
      memberships,
      csrfToken: session.csrfToken,
    });
  });

  // POST /api/auth/guest — sessionless guest tied to ACT-KEMOLY
  router.post('/guest', (req, res) => {
    const userAgent = String(req.headers['user-agent'] ?? '');
    // Idempotent upsert of the sessionless guest.
    let row = db.prepare('SELECT * FROM pilot_persons WHERE email = ?').get(GUEST_EMAIL) as any;
    if (!row) {
      const id = newId('ACT');
      db.prepare(
        `INSERT INTO pilot_persons
           (id, email, display_name, password_hash, kernel_actor_id, status, is_operator, created_at, updated_at)
         VALUES (?, ?, ?, '', ?, 'active', 1, ?, ?)`
      ).run(id, GUEST_EMAIL, GUEST_NAME, GUEST_ACTOR_ID, nowIso(), nowIso());
      row = db.prepare('SELECT * FROM pilot_persons WHERE id = ?').get(id) as any;
    } else {
      // Ensure the sessionless guest is always operator-grade.
      db.prepare('UPDATE pilot_persons SET is_operator = 1 WHERE id = ?').run(row.id);
    }
    const session = issueSession(db, row.id, userAgent, req.ip ?? '');
    setSessionCookie(res, session.token, 30 * 24 * 60 * 60);
    const person = fetchPerson(db, row.id)!;
    res.json({
      person: {
        kernelActorId: person.kernelActorId,
        displayName: person.displayName,
        email: person.email,
      },
      memberships: [],
      csrfToken: session.csrfToken,
    });
  });

  // POST /api/auth/logout
  router.post('/logout', (req, res) => {
    const token = readCookie(req, SESSION_COOKIE);
    logout(db, token);
    clearSessionCookie(res);
    res.status(204).end();
  });

  // POST /api/auth/password — change password
  router.post('/password', (req, res) => {
    const token = readCookie(req, SESSION_COOKIE);
    const session = resolveSession(db, token, String(req.headers['user-agent'] ?? ''));
    if (!session?.person.kernelActorId) {
      res.status(401).json({ error: 'Sign in to continue.' });
      return;
    }
    const currentPassword = String(req.body?.currentPassword ?? '');
    const nextPassword = String(req.body?.nextPassword ?? '');
    if (nextPassword.length < 10) {
      res.status(400).json({ error: 'New password must be at least 10 characters.' });
      return;
    }
    const row = db.prepare('SELECT * FROM pilot_persons WHERE id = ?').get(session.person.id) as any;
    if (!row) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    if (row.password_hash) {
      const hash = crypto
        .createHash('sha256')
        .update(`${row.display_name}:${currentPassword}`)
        .digest('hex');
      if (hash !== row.password_hash) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
    }
    const newHash = crypto
      .createHash('sha256')
      .update(`${row.display_name}:${nextPassword}`)
      .digest('hex');
    db.prepare('UPDATE pilot_persons SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      newHash,
      nowIso(),
      row.id
    );
    res.json({ ok: true });
  });

  return router;
}
