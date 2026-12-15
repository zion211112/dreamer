/**
 * Minimal session auth — replaces the PilotService layer.
 * Keeps the existing `apt_pilot_session` cookie, pilot_persons, pilot_sessions
 * and pilot_memberships tables. The DDL is idempotent (IF NOT EXISTS).
 */
import type { KernelStore } from './db/kernel/store.js';
import crypto from 'node:crypto';
import { generateInstitutionKeypair } from './crypto.js';
import { ensurePersonalBaseline } from './seed.js';
import type { IncomingMessage, ServerResponse } from 'node:http';

export const SESSION_COOKIE = 'apt_pilot_session';


/**
 * The identity a protected request acts as. It comes from a resolved session
 * (SQLite prototype) or from a verified Supabase token — in both cases from
 * the server, never from a client-supplied id.
 */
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

export function initAuthSchema(db: KernelStore): void {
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

    CREATE TABLE IF NOT EXISTS pilot_login_attempts (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL,
      window_started_at TEXT NOT NULL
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

    -- B23: the authority a person exercises *for* an organisation. Membership
    -- says who belongs; a mandate says what they may decide, until when, and on
    -- whose grant. Succession revokes rather than deletes, so the record of who
    -- held an office survives the person leaving it.
    CREATE TABLE IF NOT EXISTS pilot_mandates (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES pilot_organisations(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES pilot_persons(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      authority_scope_json TEXT NOT NULL,
      granted_by_mandate_id TEXT,
      granted_at TEXT NOT NULL,
      expires_at TEXT,
      revoked_at TEXT,
      revoked_by_mandate_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- One live mandate per person per organisation. A second chairperson must
    -- arrive by succession through the previous holder, not by overlap.
    CREATE UNIQUE INDEX IF NOT EXISTS pilot_mandate_active_uq
      ON pilot_mandates(organisation_id, person_id) WHERE revoked_at IS NULL;

    -- One live membership per person per organisation (the schema already said
    -- this in PostgreSQL; the SQLite door could accept duplicates).
    CREATE UNIQUE INDEX IF NOT EXISTS pilot_membership_active_uq
      ON pilot_memberships(organisation_id, person_id) WHERE revoked_at IS NULL AND status = 'active';

    CREATE TABLE IF NOT EXISTS pilot_invitations (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES pilot_organisations(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      role TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      accepted_at TEXT,
      revoked_at TEXT,
      created_by_person_id TEXT NOT NULL REFERENCES pilot_persons(id),
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS pilot_invitations_org_email_idx
      ON pilot_invitations(organisation_id, email);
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

// ---------------------------------------------------------------------------
// Passwords — scrypt with a per-password salt and self-describing parameters.
// A stored hash is always required: an empty hash rejects the login, it never
// bypasses it.
// ---------------------------------------------------------------------------

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('base64url');
  const derived = crypto.scryptSync(password, salt, KEY_LEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString('base64url')}`;
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expected = Buffer.from(parts[5], 'base64url');
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p) || expected.length === 0) {
    return false;
  }
  let actual: Buffer;
  try {
    actual = crypto.scryptSync(password, salt, expected.length, { N: n, r, p });
  } catch {
    return false;
  }
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

/** Constant-time comparison for opaque tokens (CSRF, session material). */
export function tokensMatch(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function isSecureRequest(req: IncomingMessage): boolean {
  const forwarded = String(req.headers['x-forwarded-proto'] ?? '');
  if (forwarded.split(',')[0].trim().toLowerCase() === 'https') return true;
  return Boolean((req.socket as { encrypted?: boolean } | undefined)?.encrypted);
}

// ---------------------------------------------------------------------------
// Login throttling — SQLite-backed, so the window survives a dev-server reload
// and a second process cannot keep guessing inside a fresh in-memory counter.
// ---------------------------------------------------------------------------

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 8;

export async function loginThrottle(
  db: KernelStore,
  key: string
): Promise<{ blocked: boolean; retryAfterSec: number }> {
  const row = await db.one('SELECT count, window_started_at AS startedAt FROM pilot_login_attempts WHERE key = $1', [key]) as { count: number; startedAt: string } | undefined;
  if (!row) return { blocked: false, retryAfterSec: 0 };
  const elapsed = Date.now() - new Date(row.startedAt).getTime();
  if (elapsed > LOGIN_WINDOW_MS) {
    await db.run('DELETE FROM pilot_login_attempts WHERE key = $1', [key]);
    return { blocked: false, retryAfterSec: 0 };
  }
  if (row.count >= LOGIN_MAX_ATTEMPTS) {
    return { blocked: true, retryAfterSec: Math.ceil((LOGIN_WINDOW_MS - elapsed) / 1000) };
  }
  return { blocked: false, retryAfterSec: 0 };
}


export async function noteLoginFailure(db: KernelStore, key: string): Promise<void> {
  await db.run(`INSERT INTO pilot_login_attempts (key, count, window_started_at) VALUES ($1, 1, $2)
     ON CONFLICT(key) DO UPDATE SET count = count + 1`, [key, nowIso()]);
}


export async function clearLoginFailures(db: KernelStore, key: string): Promise<void> {
  await db.run('DELETE FROM pilot_login_attempts WHERE key = $1', [key]);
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

function setSessionCookie(
  res: ServerResponse,
  token: string,
  maxAgeSec: number,
  secure: boolean
): void {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res: ServerResponse, secure: boolean): void {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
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


async function fetchPerson(
  db: KernelStore,
  personId: string
): Promise<ResolvedSession['person'] | null> {
  const row = await db.one(`SELECT p.id, p.email, p.display_name AS displayName, p.kernel_actor_id AS kernelActorId,
              p.status, p.is_operator AS isOperator, p.created_at AS createdAt,
              p.last_login_at AS lastLoginAt
         FROM pilot_persons p
        WHERE p.id = $1`, [personId]) as any;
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


async function fetchMemberships(db: KernelStore, personId: string): Promise<ResolvedSession['memberships']> {
  return await db.all(`SELECT m.organisation_id AS organisationId, o.name AS organisationName, m.role, m.status
         FROM pilot_memberships m
         JOIN pilot_organisations o ON o.id = m.organisation_id
        WHERE m.person_id = $1 AND m.revoked_at IS NULL AND m.status = 'active'`, [personId]) as ResolvedSession['memberships'];
}


export async function resolveSession(
  db: KernelStore,
  token: string | undefined,
  userAgent: string
): Promise<ResolvedSession | null> {
  if (!token || token.length < 32) return null;
  const session = await db.one(`SELECT id, person_id AS personId, csrf_token AS csrfToken,
              expires_at AS expiresAt, revoked_at AS revokedAt
         FROM pilot_sessions
        WHERE token_hash = $1`, [hashToken(token)]) as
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
  const person = await fetchPerson(db, session.personId);
  if (!person || await person.status !== 'active') return null;
  return {
    person,
    memberships: await fetchMemberships(db, session.personId),
    csrfToken: session.csrfToken,
    expiresAt: session.expiresAt,
    isOperator: await person.isOperator,
    sessionId: session.id,
  };
}

async function issueSession(
  db: KernelStore,
  personId: string,
  userAgent: string,
  ip: string
): Promise<{ token: string; csrfToken: string; expiresAt: string }> {
  const absoluteExpiry = Date.now() + 30 * 24 * 60 * 60 * 1000;
  const expiresAt = new Date(absoluteExpiry).toISOString();
  const absoluteExpiryIso = new Date(absoluteExpiry).toISOString();
  const token = newToken();
  const csrfToken = newToken();
  const id = newId('SESS');
  await db.run(`INSERT INTO pilot_sessions (id, person_id, token_hash, csrf_token, created_at, expires_at, absolute_expires_at, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [id, personId, hashToken(token), csrfToken, nowIso(), expiresAt, absoluteExpiryIso, userAgent]);
  return { token, csrfToken, expiresAt };
}


async function logout(db: KernelStore, token: string | undefined, personId?: string): Promise<void> {
  if (!token && !personId) return;
  if (token) {
    await db.run(`UPDATE pilot_sessions SET revoked_at = $1 WHERE token_hash = $2`, [nowIso(), hashToken(token)]);
  }
}

// ---------------------------------------------------------------------------
// Auth route factory — replaces createPilotRouter
// ---------------------------------------------------------------------------

import express, { type Request, type Response } from 'express';


export async function createAuthRouter(db: KernelStore): Promise<express.Router> {
  const router = express.Router();

  // GET /api/auth/session — resolve the current identity. A verified Supabase
  // bearer token is already resolved by the time this runs, so it answers from
  // that instead of looking for a cookie the caller never had.
  router.get('/session', async (req, res) => {
    const bearer = res.locals.identity as WorkspaceIdentity | undefined;
    if (bearer) {
      res.json({
        authenticated: true,
        actorId: bearer.actorId,
        displayName: bearer.displayName,
        email: bearer.email,
        personId: bearer.personId,
        isOperator: bearer.isOperator,
        csrfToken: null,
        memberships: res.locals.memberships ?? [],
      });
      return;
    }
    const token = readCookie(req, SESSION_COOKIE);
    const session = await resolveSession(db, token, String(req.headers['user-agent'] ?? ''));
    // A signed-out visitor is a normal answer, not an HTTP error: the landing
    // page probes this route on load, and a 401 would log as a console error.
    if (!session?.person.kernelActorId) {
      res.json({ authenticated: false });
      return;
    }
    res.json({
      authenticated: true,
      actorId: await session.person.kernelActorId,
      displayName: await session.person.displayName,
      email: await session.person.email,
      personId: await session.person.id,
      isOperator: await session.isOperator,
      csrfToken: await session.csrfToken,
      memberships: await session.memberships,
    });
  });

  // POST /api/auth/login
  router.post('/login', async (req, res) => {
    const email = String(req.body?.email ?? '').toLowerCase().trim();
    const password = String(req.body?.password ?? '');
    const userAgent = String(req.headers['user-agent'] ?? '');
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const throttleKey = `login:${email}:${req.ip ?? 'unknown'}`;
    const throttle = await loginThrottle(db, throttleKey);
    if (throttle.blocked) {
      res.setHeader('Retry-After', String(throttle.retryAfterSec));
      res.status(429).json({
        error: 'Too many sign-in attempts. Try again shortly.',
        code: 'THROTTLED',
      });
      return;
    }
    const row = await db.one('SELECT * FROM pilot_persons WHERE email = $1', [email]) as any;
    // Verification always runs, and an unknown address takes the same path as a
    // wrong password: there is no branch where a missing hash means "let them in".
    if (!row || row.status !== 'active' || !verifyPassword(password, row.password_hash)) {
      await noteLoginFailure(db, throttleKey);
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }
    await clearLoginFailures(db, throttleKey);
    await db.run('UPDATE pilot_persons SET last_login_at = $1 WHERE id = $2', [nowIso(), row.id]);
    const session = await issueSession(db, row.id, userAgent, req.ip ?? '');
    setSessionCookie(res, session.token, 30 * 24 * 60 * 60, isSecureRequest(req));
    const person = await fetchPerson(db, row.id);
    if (!person) return res.status(401).json({ error: 'PERSON_NOT_FOUND' });
    const memberships = await fetchMemberships(db, row.id);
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

  // POST /api/auth/register — create a real account. No demo account exists;
  // this is the only way into the workspace. Creates a personal institution
  // and a kernel actor so the person is a real member of the network.
  router.post('/register', async (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    const email = String(req.body?.email ?? '').toLowerCase().trim();
    const password = String(req.body?.password ?? '');
    const userAgent = String(req.headers['user-agent'] ?? '');
    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Your name is required.' });
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (password.length < 10) {
      res.status(400).json({ error: 'Password must be at least 10 characters.' });
      return;
    }
    const existing = await db.one('SELECT id FROM pilot_persons WHERE email = $1', [email]) as any;
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists. Sign in instead.', code: 'EMAIL_TAKEN' });
      return;
    }
    const throttleKey = `register:${email}:${req.ip ?? 'unknown'}`;
    const throttle = await loginThrottle(db, throttleKey);
    if (throttle.blocked) {
      res.status(429).json({ error: 'Too many attempts. Try again shortly.', code: 'THROTTLED' });
      return;
    }

    // Personal institution + actor: a person is not an institution, but the
    // kernel requires a member institution, so each person gets a personal one.
    const personId = newId('PER');
    const personEmail = email;
    const now = nowIso();
    // The first account to join is the platform operator — the human who
    // reviews agents and mints SBTS. Everyone after them is a builder.
    const existingCount = await db.one('SELECT COUNT(*) AS c FROM pilot_persons', []) as { c: number };
    const isOperator = existingCount.c === 0 ? 1 : 0;
    const kp = generateInstitutionKeypair();
    const instId = `INST-PER-${personId.replace('PER-', '').slice(0, 8)}`;
    const actorId = `ACT-${personId.replace('PER-', '').slice(0, 8)}`;
    const code = `PER-${personId.replace('PER-', '').slice(0, 6)}`;
    const monogram = name.split(/\s+/).map((w) => w[0]).join('').toUpperCase().slice(0, 2);

    await db.run(`INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [instId, code, `Personal workspace — ${name}`, 'personal', 'Self-hosted', kp.fingerprint, kp.publicKeyPem, kp.privateKeyPem, 'personal', `Personal workspace for ${name}.`]);
    // A builder arrives with the authorities their own baseline needs: the
    // right to publish what they learn, and to record the work they do. Every
    // other authority is granted by another party, per action.
    await db.run(`INSERT INTO actors (id, name, role, institution_id, actor_type, monogram, capabilities_json, certifications_json, permissions_json, summary)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [actorId, name, 'Builder', instId, 'human', monogram, JSON.stringify([]), JSON.stringify([]), JSON.stringify(['publish_knowledge', 'log_field_activity']), `Personal workspace for ${name}.`]);
    // The one undertaking every person starts with, held by them and anchored
    // by the collective.
    await ensurePersonalBaseline(db, actorId, name, instId);
    await db.run(`INSERT INTO pilot_persons (id, email, display_name, password_hash, kernel_actor_id, status, is_operator, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'active', $6, $7, $8)`, [personId, personEmail, name, hashPassword(password), actorId, isOperator, now, now]);

    await clearLoginFailures(db, throttleKey);
    await db.run('UPDATE pilot_persons SET last_login_at = $1 WHERE id = $2', [nowIso(), personId]);
    const session = await issueSession(db, personId, userAgent, req.ip ?? '');
    setSessionCookie(res, session.token, 30 * 24 * 60 * 60, isSecureRequest(req));
    const person = await fetchPerson(db, personId);
    if (!person) return res.status(401).json({ error: 'PERSON_NOT_FOUND' });
    res.json({
      person: {
        kernelActorId: person.kernelActorId,
        displayName: person.displayName,
        email: person.email,
      },
      memberships: await fetchMemberships(db, personId),
      csrfToken: session.csrfToken,
    });
  });

  // POST /api/auth/logout
  router.post('/logout', async (req, res) => {
    const token = readCookie(req, SESSION_COOKIE);
    await logout(db, token);
    clearSessionCookie(res, isSecureRequest(req));
    res.status(204).end();
  });

  // POST /api/auth/password — change password
  router.post('/password', async (req, res) => {
    const token = readCookie(req, SESSION_COOKIE);
    const session = await resolveSession(db, token, String(req.headers['user-agent'] ?? ''));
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
    const row = await db.one('SELECT * FROM pilot_persons WHERE id = $1', [await session.person.id]) as any;
    if (!row) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    if (!verifyPassword(currentPassword, row.password_hash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    const newHash = hashPassword(nextPassword);
    await db.run('UPDATE pilot_persons SET password_hash = $1, updated_at = $2 WHERE id = $3', [newHash, nowIso(), row.id]);
    res.json({ ok: true });
  });

  return router;
}
