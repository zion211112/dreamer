import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { bearerToken, decodeJwt, verifySupabaseJwt } from './identity.js';

/**
 * Unit contract for token verification. No database and no network: these are
 * the checks that must hold before any authority is even considered.
 */

const SECRET = 'test-only-secret-at-least-32-characters-long';
const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function sign(
  claims: Record<string, unknown>,
  options: { secret?: string; header?: Record<string, unknown> } = {},
): string {
  const header = options.header ?? { alg: 'HS256', typ: 'JWT' };
  const input = `${encode(header)}.${encode(claims)}`;
  const signature = crypto
    .createHmac('sha256', options.secret ?? SECRET)
    .update(input)
    .digest('base64url');
  return `${input}.${signature}`;
}

const subject = '8f14e45f-ceea-4f6f-9c1a-2f5c1b6a7d90';
const claims = {
  sub: subject,
  email: 'nadia@example.test',
  role: 'authenticated',
  aud: 'authenticated',
  iss: 'http://127.0.0.1:9999',
  exp: Math.floor(NOW / 1000) + 3600,
};

const verify = (token: string) => verifySupabaseJwt(token, { secret: SECRET, now: () => NOW });

describe('verifySupabaseJwt', () => {
  it('accepts a well-formed token and returns its claims', async () => {
    await expect(verify(sign(claims))).resolves.toMatchObject({
      sub: subject,
      email: 'nadia@example.test',
    });
  });

  it('rejects a token signed with another secret', async () => {
    const token = sign(claims, { secret: 'a-different-secret-entirely-32-chars' });
    await expect(verify(token)).rejects.toMatchObject({ code: 'INVALID_TOKEN', statusCode: 401 });
  });

  it('rejects a token whose payload was changed after signing', async () => {
    const [header, , signature] = sign(claims).split('.');
    const tampered = `${header}.${encode({ ...claims, sub: '11111111-1111-4111-8111-111111111111' })}.${signature}`;
    await expect(verify(tampered)).rejects.toMatchObject({ code: 'INVALID_TOKEN' });
  });

  it('rejects an expired token by name, so the client can ask for a refresh', async () => {
    const token = sign({ ...claims, exp: Math.floor(NOW / 1000) - 1 });
    await expect(verify(token)).rejects.toMatchObject({ code: 'TOKEN_EXPIRED', statusCode: 401 });
  });

  it('rejects a token that states no expiry', async () => {
    const { exp: _exp, ...noExpiry } = claims;
    await expect(verify(sign(noExpiry))).rejects.toMatchObject({ code: 'INVALID_TOKEN' });
  });

  it('rejects an unsigned token', async () => {
    // No signature part at all: malformed before any algorithm can be trusted.
    await expect(verify(`${encode({ alg: 'none' })}.${encode(claims)}.`)).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
    });
    // A signature part that is present but empty, with alg: none.
    const algNone = `${encode({ alg: 'none' })}.${encode(claims)}.${Buffer.from('x').toString('base64url')}`;
    await expect(verify(algNone)).rejects.toMatchObject({ code: 'UNSUPPORTED_ALG' });
  });

  it('rejects a subject that is not a uuid', async () => {
    await expect(verify(sign({ ...claims, sub: 'user-1' }))).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
    });
  });

  it('checks issuer and audience when they are configured', async () => {
    const token = sign(claims);
    await expect(
      verifySupabaseJwt(token, { secret: SECRET, now: () => NOW, issuer: 'http://other' }),
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN' });
    await expect(
      verifySupabaseJwt(token, { secret: SECRET, now: () => NOW, audience: 'anon' }),
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN' });
    await expect(
      verifySupabaseJwt(token, {
        secret: SECRET,
        now: () => NOW,
        issuer: claims.iss,
        audience: claims.aud,
      }),
    ).resolves.toMatchObject({ sub: subject });
  });

  it('refuses to verify a token when no key is configured', async () => {
    await expect(
      verifySupabaseJwt(sign(claims), { now: () => NOW }),
    ).rejects.toMatchObject({ code: 'MISSING_KEY' });
  });

  it('keeps verifying against the key set it already holds when the provider fails', async () => {
    // A rotatable asymmetric key set still has to survive a provider outage:
    // before the stale fallback, the first request after the ten-minute window
    // during an outage answered 503 to everybody. The same key set is fetched
    // once, then the provider fails outright.
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-kid-1', alg: 'RS256', use: 'sig' };
    const header = { alg: 'RS256', typ: 'JWT', kid: 'test-kid-1' };
    const input = `${encode(header)}.${encode(claims)}`;
    const token = `${input}.${crypto.sign('sha256', Buffer.from(input), privateKey).toString('base64url')}`;

    const jwksUrl = 'http://127.0.0.1:1/.well-known/jwks.json';
    const realFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      if (calls === 1) return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
      throw new TypeError('network down');
    }) as typeof fetch;
    try {
      await expect(verifySupabaseJwt(token, { jwksUrl, now: () => NOW })).resolves.toMatchObject({
        sub: subject,
      });
      // Far past the freshness window, so the cache has to be refetched.
      await expect(
        verifySupabaseJwt(token, { jwksUrl, now: () => NOW + 11 * 60 * 1000 }),
      ).resolves.toMatchObject({ sub: subject });
      expect(calls).toBe(2);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('reads header and payload without trusting either', () => {
    const decoded = decodeJwt(sign(claims));
    expect(decoded.header.alg).toBe('HS256');
    expect(decoded.claims.sub).toBe(subject);
    expect(() => decodeJwt('not-a-jwt')).toThrow(/not a JWT/);
  });
});

describe('bearerToken', () => {
  it('reads a bearer token in any case, and nothing else', () => {
    expect(bearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi');
    expect(bearerToken('bearer  abc')).toBe('abc');
    expect(bearerToken('Basic abc')).toBeNull();
    expect(bearerToken('Bearer ')).toBeNull();
    expect(bearerToken(undefined)).toBeNull();
  });
});
