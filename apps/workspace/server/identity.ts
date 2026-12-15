/**
 * Supabase identity (B22).
 *
 * Two jobs, and the order matters:
 *
 * 1. `verifySupabaseJwt` proves the token was issued by our auth server and is
 *    still valid. It proves nothing about authority — a token says "this
 *    account", not "this institution".
 * 2. `resolveSupabaseIdentity` turns the verified subject into a person, an
 *    actor and the active memberships that person holds, in ONE transaction,
 *    on the connection that serves the protected read. B22 clause 3 requires
 *    this: RLS is a second boundary, and the kernel's own role bypasses it, so
 *    the server must do the resolution itself rather than trust a claim.
 *
 * No client-supplied person, role, membership or tenant value is accepted
 * anywhere in this module.
 */
import crypto from 'node:crypto';
import { Pool } from 'pg';
import { kernelPool } from './db/kernel/connect.js';

export type IdentityErrorCode =
  | 'UNAUTHENTICATED'
  | 'INVALID_TOKEN'
  | 'TOKEN_EXPIRED'
  | 'UNSUPPORTED_ALG'
  | 'MISSING_KEY'
  | 'PERSON_NOT_PROVISIONED'
  | 'MEMBERSHIP_REQUIRED'
  | 'ACTOR_NOT_PROVISIONED'
  | 'INSTITUTION_NOT_FOUND'
  | 'INVITATION_REJECTED'
  | 'MEMBERSHIP_REJECTED'
  | 'PROVISION_FAILED';

export class IdentityError extends Error {
  constructor(
    readonly code: IdentityErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'IdentityError';
  }
}

export interface SupabaseClaims {
  /** `auth.users.id`. Always a uuid. */
  sub: string;
  email?: string;
  role?: string;
  exp?: number;
  iat?: number;
  nbf?: number;
  aud?: string | string[];
  iss?: string;
  /**
   * Supabase's server-controlled metadata. Only a holder of the service role
   * key can write it, which is why the operator flag is read from here and not
   * from a table the person could ever reach.
   */
  app_metadata?: { apt_operator?: boolean; [key: string]: unknown };
  [key: string]: unknown;
}

interface JwtHeader {
  alg?: string;
  typ?: string;
  kid?: string;
}

interface DecodedToken {
  header: JwtHeader;
  claims: SupabaseClaims;
  signingInput: string;
  signature: Buffer;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function decodeJson<T>(part: string, label: string): T {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as T;
  } catch {
    throw new IdentityError('INVALID_TOKEN', 401, `The token's ${label} is not valid JSON.`);
  }
}

export function decodeJwt(token: string): DecodedToken {
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
    throw new IdentityError('INVALID_TOKEN', 401, 'The bearer token is not a JWT.');
  }
  const [encodedHeader, encodedClaims, encodedSignature] = parts;
  return {
    header: decodeJson<JwtHeader>(encodedHeader, 'header'),
    claims: decodeJson<SupabaseClaims>(encodedClaims, 'payload'),
    signingInput: `${encodedHeader}.${encodedClaims}`,
    signature: Buffer.from(encodedSignature, 'base64url'),
  };
}

export interface JwtVerifierOptions {
  /** HS256 shared secret. Supabase's local GoTrue uses one. */
  secret?: string;
  /** JWKS endpoint for RS256/ES256 keys. `{SUPABASE_URL}/auth/v1/.well-known/jwks.json`. */
  jwksUrl?: string;
  issuer?: string;
  audience?: string;
  now?: () => number;
}

interface Jwk {
  kid?: string;
  kty?: string;
  alg?: string;
  use?: string;
  [key: string]: unknown;
}

const jwksCache = new Map<string, { keys: Jwk[]; fetchedAt: number }>();
const JWKS_TTL_MS = 10 * 60 * 1000;

/**
 * Keys already fetched for this process, kept past their freshness window.
 *
 * A rotation is rare and a provider blip is not: without this, the first
 * request after the ten-minute window during a Supabase outage answered 503
 * to every signed-in user, forever, because the cache was never refilled. The
 * fallback is only reached when the fetch itself fails, so a rotated key set
 * still takes effect as soon as the provider answers.
 */
async function fetchJwks(url: string, now: number): Promise<Jwk[]> {
  const cached = jwksCache.get(url);
  if (cached && now - cached.fetchedAt < JWKS_TTL_MS) return cached.keys;
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    // Network-level failure (DNS, reset, timeout). A key set we already hold
    // is still the provider's own, so verification against it stays honest.
    if (cached && cached.keys.length > 0) return cached.keys;
    throw new IdentityError('MISSING_KEY', 503, 'The identity provider key set is unreachable.');
  }
  if (!response.ok) {
    if (cached && cached.keys.length > 0) return cached.keys;
    throw new IdentityError('MISSING_KEY', 503, 'The identity provider key set is unreachable.');
  }
  const body = (await response.json()) as { keys?: Jwk[] };
  const keys = Array.isArray(body.keys) ? body.keys : [];
  jwksCache.set(url, { keys, fetchedAt: now });
  return keys;
}

function verifySignature(
  decoded: DecodedToken,
  options: JwtVerifierOptions,
  jwks: Jwk[] | null,
): boolean {
  const alg = decoded.header.alg;
  const signingInput = Buffer.from(decoded.signingInput);

  if (alg === 'HS256') {
    if (!options.secret) {
      throw new IdentityError('MISSING_KEY', 503, 'SUPABASE_JWT_SECRET is not set.');
    }
    const expected = crypto.createHmac('sha256', options.secret).update(signingInput).digest();
    return (
      expected.length === decoded.signature.length &&
      crypto.timingSafeEqual(expected, decoded.signature)
    );
  }

  if (alg === 'RS256' || alg === 'ES256') {
    if (!jwks || jwks.length === 0) {
      throw new IdentityError('MISSING_KEY', 503, 'No signing keys are available for this token.');
    }
    const jwk = decoded.header.kid
      ? jwks.find((key) => key.kid === decoded.header.kid)
      : jwks[0];
    if (!jwk) return false;
    // A JWK carries `kty`/`alg`; a token may not talk us into a weaker
    // algorithm than the key it names.
    if (jwk.alg && jwk.alg !== alg) return false;
    const key = crypto.createPublicKey({
      key: jwk as unknown as crypto.webcrypto.JsonWebKey,
      format: 'jwk',
    });
    return crypto.verify(
      alg === 'RS256' ? 'RSA-SHA256' : 'SHA256',
      signingInput,
      alg === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : { key },
      decoded.signature,
    );
  }

  throw new IdentityError(
    'UNSUPPORTED_ALG',
    401,
    `The token uses an unsupported algorithm (${alg ?? 'none'}).`,
  );
}

/**
 * Verify a Supabase access token and return its claims.
 *
 * Expiry is required, not optional. A token without `exp` is refused rather
 * than treated as eternal — the failure a missing claim causes is silent and
 * permanent, which is the worst pair.
 */
export async function verifySupabaseJwt(
  token: string,
  options: JwtVerifierOptions,
): Promise<SupabaseClaims> {
  const decoded = decodeJwt(token);
  const now = options.now ? options.now() : Date.now();
  const claims = decoded.claims;

  if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp)) {
    throw new IdentityError('INVALID_TOKEN', 401, 'The token states no expiry.');
  }
  if (claims.exp * 1000 <= now) {
    throw new IdentityError('TOKEN_EXPIRED', 401, 'The session expired. Sign in again.');
  }
  if (typeof claims.nbf === 'number' && claims.nbf * 1000 > now) {
    throw new IdentityError('INVALID_TOKEN', 401, 'The token is not valid yet.');
  }
  if (options.issuer && claims.iss !== options.issuer) {
    throw new IdentityError('INVALID_TOKEN', 401, 'The token was issued by another issuer.');
  }
  if (options.audience) {
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audience.includes(options.audience)) {
      throw new IdentityError('INVALID_TOKEN', 401, 'The token is addressed to another audience.');
    }
  }
  if (typeof claims.sub !== 'string' || !UUID.test(claims.sub)) {
    throw new IdentityError('INVALID_TOKEN', 401, 'The token names no valid subject.');
  }

  const needsKeys = decoded.header.alg === 'RS256' || decoded.header.alg === 'ES256';
  const jwks = needsKeys && options.jwksUrl ? await fetchJwks(options.jwksUrl, now) : null;
  if (!verifySignature(decoded, options, jwks)) {
    throw new IdentityError('INVALID_TOKEN', 401, 'The token signature is not valid.');
  }
  return claims;
}

export interface SupabaseMembership {
  organizationId: string;
  organizationName: string;
  role: string;
  /** The actor identity this person holds in that institution, if one exists. */
  actorId: string | null;
}

export interface ResolvedIdentity {
  personId: string;
  authUserId: string;
  displayName: string;
  email: string;
  /** The kernel actor used for every read and write on this request. */
  actorId: string;
  isOperator: boolean;
  memberships: SupabaseMembership[];
}

/**
 * Resolve the verified subject to a person, an actor and active memberships.
 *
 * One transaction, one connection: the claims are set as transaction-local
 * configuration so any RLS-enabled query in the same transaction sees the same
 * caller, and the resolution cannot race a revocation happening between the
 * person read and the membership read.
 */
export async function resolveSupabaseIdentity(
  pool: Pick<Pool, 'connect'>,
  claims: SupabaseClaims,
): Promise<ResolvedIdentity> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(
      `select set_config('request.jwt.claims', $1, true),
              set_config('request.jwt.claim.sub', $2, true)`,
      [JSON.stringify(claims), claims.sub],
    );

    const person = await client.query<{ id: string; display_name: string }>(
      'select id, display_name from apt_persons where auth_user_id = $1',
      [claims.sub],
    );
    if (person.rowCount === 0) {
      throw new IdentityError(
        'PERSON_NOT_PROVISIONED',
        403,
        'This account is not linked to a person in the network. Ask an administrator to provision it.',
      );
    }
    const personRow = person.rows[0];

    const memberships = await client.query<{
      organization_id: string;
      organization_name: string;
      role: string;
      actor_id: string | null;
    }>(
      `select m.organization_id, o.name as organization_name, m.role, am.actor_id
         from organization_memberships m
         join organizations o on o.id = m.organization_id
         left join actor_memberships am
           on am.membership_id = m.id and am.revoked_at is null
        where m.person_id = $1 and m.revoked_at is null
        order by o.name`,
      [personRow.id],
    );
    await client.query('commit');

    if (memberships.rowCount === 0) {
      throw new IdentityError(
        'MEMBERSHIP_REQUIRED',
        403,
        'This person holds no active membership. Access follows membership, not an account.',
      );
    }

    const rows = memberships.rows.map((row) => ({
      organizationId: row.organization_id,
      organizationName: row.organization_name,
      role: row.role,
      actorId: row.actor_id,
    }));
    const actor = rows.find((row) => row.actorId)?.actorId;
    if (!actor) {
      throw new IdentityError(
        'ACTOR_NOT_PROVISIONED',
        403,
        'This membership has no actor identity, so it cannot act in the kernel.',
      );
    }

    return {
      personId: personRow.id,
      authUserId: claims.sub,
      displayName: personRow.display_name,
      email: claims.email ?? '',
      actorId: actor,
      // Server-controlled metadata only. A client cannot set app_metadata.
      isOperator: claims.app_metadata?.apt_operator === true,
      memberships: rows,
    };
  } catch (err) {
    await client.query('rollback').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export function bearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const [scheme, ...rest] = header.trim().split(/\s+/);
  if (scheme?.toLowerCase() !== 'bearer') return null;
  const token = rest.join('');
  return token.length > 0 ? token : null;
}

export interface SupabaseIdentityGate {
  resolve(token: string): Promise<ResolvedIdentity>;
  /** Prove the token without requiring a person. Provisioning needs this. */
  verify(token: string): Promise<SupabaseClaims>;
  /**
   * The connection this gate resolved the token with. Provisioning and
   * membership write the same database, so they share this pool rather than
   * opening a second one to the same host.
   */
  readonly pool: Pool;
}

/**
 * Build the gate from the environment. Returns null when no Supabase identity
 * is configured, which keeps the SQLite prototype path working (AGENTS.md).
 */
export function createSupabaseIdentityGate(
  env: NodeJS.ProcessEnv = process.env,
): SupabaseIdentityGate | null {
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const secret = env.SUPABASE_JWT_SECRET?.trim();
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!url && !secret) return null;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required when Supabase identity is configured.');
  }
  const jwksUrl = `${url ?? ''}/auth/v1/.well-known/jwks.json`;
  const pool = kernelPool(databaseUrl);

  const verify = async (token: string): Promise<SupabaseClaims> =>
    verifySupabaseJwt(token, {
      ...(secret ? { secret } : {}),
      ...(url ? { jwksUrl } : {}),
    });

  return {
    pool,
    async resolve(token: string) {
      return await resolveSupabaseIdentity(pool, await verify(token));
    },
    verify,
  };
}
