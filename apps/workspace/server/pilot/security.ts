import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';

export const SESSION_COOKIE = 'apt_pilot_session';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

/** scrypt with a per-password salt. Format is self-describing for future tuning. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('base64url');
  const derived = scryptSync(password, salt, KEY_LEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString('base64url')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, nText, rText, pText, salt, hashText] = parts;
  const n = Number(nText);
  const r = Number(rText);
  const p = Number(pText);
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  const expected = Buffer.from(hashText, 'base64url');
  let actual: Buffer;
  try {
    actual = scryptSync(password, salt, expected.length, { N: n, r, p });
  } catch {
    return false;
  }
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function newId(prefix: string): string {
  return `${prefix}_${randomUUID()}`;
}

export function sessionCookie(token: string, secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function clearSessionCookie(secure: boolean): string {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function setSessionCookie(res: Response, token: string, secure: boolean): void {
  res.setHeader('Set-Cookie', sessionCookie(token, secure));
}

/** Origin check for state-changing requests. Complements SameSite and the CSRF token. */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  const host = req.headers.host;
  if (!host) return false;
  const source = origin || referer;
  if (!source) {
    // Non-browser clients (curl, tests) send no Origin. SameSite=Lax plus the
    // CSRF token still apply; reject only cross-site browser requests.
    return true;
  }
  try {
    return new URL(source).host === host;
  } catch {
    return false;
  }
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * Fixed-window limiter kept in SQLite so limits survive a restart. Windows are
 * coarse on purpose: the goal is slowing credential stuffing, not precision.
 */
export function rateLimit(
  db: { prepare: (sql: string) => any },
  key: string,
  limit: number,
  windowMs: number,
  now = new Date()
): RateLimitResult {
  const row = db.prepare('SELECT count, window_started_at FROM pilot_login_attempts WHERE key = ?').get(key) as
    | { count: number; window_started_at: string }
    | undefined;
  const nowMs = now.getTime();
  if (!row) {
    db.prepare('INSERT INTO pilot_login_attempts (key, count, window_started_at) VALUES (?, 1, ?)').run(
      key,
      now.toISOString()
    );
    return { allowed: true, retryAfterSeconds: 0 };
  }
  const startedMs = Date.parse(row.window_started_at);
  if (!Number.isFinite(startedMs) || nowMs - startedMs >= windowMs) {
    db.prepare('UPDATE pilot_login_attempts SET count = 1, window_started_at = ? WHERE key = ?').run(
      now.toISOString(),
      key
    );
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (row.count >= limit) {
    return { allowed: false, retryAfterSeconds: Math.ceil((startedMs + windowMs - nowMs) / 1000) };
  }
  db.prepare('UPDATE pilot_login_attempts SET count = count + 1 WHERE key = ?').run(key);
  return { allowed: true, retryAfterSeconds: 0 };
}

export function resetRateLimit(db: { prepare: (sql: string) => any }, key: string): void {
  db.prepare('DELETE FROM pilot_login_attempts WHERE key = ?').run(key);
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}
