import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getDb, getRawSqliteDb } from './db.js';
import { seedIfEmpty } from './seed.js';
import { seedHumanFlowIfEmpty } from './humanFlow.js';
import { INTEGRATION_CATALOG, fetchKenyaSdg } from './integrations.js';
import { ensureE2eAccounts } from './fixtures/e2e-accounts.js';
import { seedE2eDataset } from './fixtures/e2e-dataset.js';
import {
  createAuthRouter,
  readCookie,
  resolveSession,
  SESSION_COOKIE,
  tokensMatch,
  type WorkspaceIdentity,
} from './auth.js';
import {
  IdentityError,
  bearerToken,
  createSupabaseIdentityGate,
  type SupabaseIdentityGate,
} from './identity.js';
import { provisionPerson } from './provision.js';
import {
  acceptInvitation,
  createInvitation,
  listMemberships,
  revokeMembership,
} from './memberships.js';
import { getToday } from './today.js';
import { getWorkspaceMetrics } from './metrics.js';
import { initSbtSchema, mintSbt, getSbTsForActor, getSbTsForPerson, revokeSbt } from './sbt.js';
import {
  EngineError,
  executeCommand,
  exportClaimVcBundle,
  getBootstrap,
  getProvenancePage,
  getUndertakingDossier,
  verifyProvenanceChain,
  queryNetworkReadiness,
  runIntelligenceQuery,
  simulateWorkflow,
  validateWorkflowDefinition,
  verifyBundleAgainstRegistry,
} from './engine.js';

const db = getDb();
const BOOTED_AT = Date.now();
initSbtSchema(db);
// The browser suite needs a deterministic world to assert against; the shipped
// workspace starts empty. APT_E2E is set only by playwright.config.ts, and the
// suite already runs on a throwaway database.
if (process.env.APT_E2E === '1') {
  const fixtures = getRawSqliteDb();
  if (!fixtures) {
    throw new Error('APT_E2E=1 needs the SQLite kernel store; the fixtures do not run on PostgreSQL.');
  }
  ensureE2eAccounts(fixtures);
  seedE2eDataset(fixtures);
} else {
  await seedIfEmpty(db);
}
await seedHumanFlowIfEmpty(db);

const app = express();
app.use(express.json({ limit: '1mb' }));

// Baseline hardening headers. The API sets no cookies itself beyond the
// session layer's own flags; these headers bound what a mounted page or a
// confused response can do. nosniff stops MIME confusion, DENY keeps the
// kernel out of frames (clickjacking), and the referrer policy stops
// session-bearing URLs leaking cross-origin.
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// One line per request, machine-greppable. Quiet by design: method, path,
// status, milliseconds. APT_SILENT=1 turns it off for tests.
app.use((req, res, next) => {
  if (process.env.APT_SILENT === '1') return next();
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    console.log(`[api] ${req.method} ${req.path} ${res.statusCode} ${ms.toFixed(1)}ms`);
  });
  next();
});

// Behind the Vercel edge the client address arrives in a forwarded header.
app.set('trust proxy', process.env.VERCEL ? 1 : false);

// Supabase identity (B22). A bearer token is verified here, once, and resolved
// to a person, actor and active membership in the same transaction that serves
// the request. When a bearer is presented it is the credential under test: a
// failure answers 401/403 rather than falling back to a cookie, because a
// silent fallback would hide a broken integration behind a working one.
const supabaseGate = createSupabaseIdentityGate(process.env);

/**
 * The gate, or a 401. Every identity route starts here, so the pool the
 * identity tables are written on is the one the gate verifies tokens with.
 */
function requireGate(): SupabaseIdentityGate {
  if (!supabaseGate) {
    throw new IdentityError('UNAUTHENTICATED', 401, 'This deployment accepts no bearer tokens.');
  }
  return supabaseGate;
}

function unauthenticated(res: express.Response): void {
  res.status(401).json({ error: 'Sign in to continue.', code: 'UNAUTHENTICATED' });
}

/**
 * Run one identity route. An IdentityError answers as itself. Anything else is
 * a 500 with a fixed message, because a raw database error names a table.
 */
function identityRoute(
  failure: { code: string; message: string },
  handler: (req: express.Request, res: express.Response) => Promise<void>,
) {
  return async (req: express.Request, res: express.Response) => {
    try {
      await handler(req, res);
    } catch (err) {
      if (err instanceof IdentityError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      console.error(`[apt-labs] ${failure.code}`, err);
      res.status(500).json({ error: failure.message, code: failure.code });
    }
  };
}

// Routes that carry a bearer token but no resolved identity yet. Both are the
// case where the account is proven and the person does not exist, so the
// resolver would refuse before the route could act.
const BEARER_ONLY = new Set(['/api/identity/provision', '/api/identity/invitations/accept']);

app.use(async (req, res, next) => {
  const token = bearerToken(req.headers.authorization);
  if (!token) return next();
  if (BEARER_ONLY.has(req.path)) return next();
  if (!supabaseGate) {
    res.status(401).json({
      error: 'This deployment accepts no bearer tokens. Sign in at the door.',
      code: 'UNAUTHENTICATED',
    });
    return;
  }
  try {
    const resolved = await supabaseGate.resolve(token);
    res.locals.identity = {
      personId: resolved.personId,
      displayName: resolved.displayName,
      email: resolved.email,
      actorId: resolved.actorId,
      isOperator: resolved.isOperator,
      // Bearer requests carry no ambient credential, so there is nothing for a
      // CSRF token to defend. The value stays empty rather than fake.
      csrfToken: '',
    } satisfies WorkspaceIdentity;
    res.locals.memberships = resolved.memberships;
    res.setHeader('Cache-Control', 'no-store');
    next();
  } catch (err) {
    if (err instanceof IdentityError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    console.error('[apt-labs] identity resolution failed', err);
    res.status(503).json({ error: 'Identity could not be resolved.', code: 'IDENTITY_UNAVAILABLE' });
  }
});

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// A request that establishes a session cannot present one, so these three are
// public by design. Everything else that changes state must carry the caller's
// per-session CSRF token as well as the session cookie.
const PUBLIC_WRITES = new Set(['/api/auth/login', '/api/auth/register', '/api/auth/logout']);

app.use(async (req, res, next) => {
  if (!MUTATING_METHODS.has(req.method)) return next();
  if (PUBLIC_WRITES.has(req.path)) return next();
  if (BEARER_ONLY.has(req.path)) return next();
  // A verified bearer token is not an ambient credential: no browser attaches
  // it, so cross-site forgery has nothing to ride on.
  if (res.locals.identity) return next();
  const identity = await resolveIdentity(req);
  if (!identity) {
    res.status(401).json({ error: 'Sign in to continue.', code: 'UNAUTHENTICATED' });
    return;
  }
  const presented = req.header('x-csrf-token') ?? '';
  if (!tokensMatch(presented, identity.csrfToken)) {
    res.status(403).json({ error: 'Missing or invalid CSRF token.', code: 'CSRF_FAILED' });
    return;
  }
  next();
});

/**
 * Which door the browser must use. `supabase` means the client signs in at
 * Supabase and presents a bearer token on every call; `session` means the
 * SQLite cookie door in auth.ts. The bearer door is offered only when the
 * kernel itself runs on PostgreSQL, because a bearer resolves to an actor that
 * the SQLite kernel does not know. *
 * The Supabase project address and publishable key are public by design, so
 * they travel with the answer instead of being duplicated into a build-time
 * variable.
 */
app.get('/api/auth/config', (_req, res) => {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const anonKey = process.env.SUPABASE_ANON_KEY?.trim();
  const bearerDoor = Boolean(supabaseGate) && getDb().dialect === 'postgres' && Boolean(url && anonKey);
  res.setHeader('Cache-Control', 'no-store');
  if (!bearerDoor) {
    res.json({ identity: 'session' });
    return;
  }
  res.json({ identity: 'supabase', supabaseUrl: url, supabaseAnonKey: anonKey });
});

// Session and account endpoints (login, logout, session, password).
app.use('/api/auth', await createAuthRouter(db));

// Membership administration. The caller's own institution comes from the
// resolved identity, never from the request: a body cannot move a person
// between institutions. Express 5 has no `req.locals`; the bearer middleware
// writes to `res.locals`, so that is the one place these read from.
interface IdentityLocals {
  identity?: WorkspaceIdentity;
  memberships?: { organizationId: string }[];
}

const identityLocals = (res: express.Response): IdentityLocals => res.locals as IdentityLocals;

/** The caller's own institution, or null when the account holds none. */
const callerOrganization = (res: express.Response): string | null =>
  identityLocals(res).memberships?.[0]?.organizationId ?? null;

/** True, or false after answering 403. */
function requireOperator(res: express.Response): boolean {
  if (!identityLocals(res).identity?.isOperator) {
    res.status(403).json({ error: 'Only an operator may manage membership.', code: 'OPERATOR_REQUIRED' });
    return false;
  }
  return true;
}

/**
 * The bearer session probe. The middleware above has already resolved the
 * token into `res.locals.identity`, so this only reports it. A valid token
 * whose person is not provisioned yet answers 403 PERSON_NOT_PROVISIONED,
 * which is the signal for the client to provision first.
 */
app.get(
  '/api/identity/session',
  identityRoute(
    { code: 'IDENTITY_READ_FAILED', message: 'The session could not be read.' },
    async (_req, res) => {
      const identity = identityLocals(res).identity;
      if (!identity) return unauthenticated(res);
      res.json({
        ok: true,
        personId: identity.personId,
        displayName: identity.displayName,
        email: identity.email,
        actorId: identity.actorId,
        isOperator: Boolean(identity.isOperator),
      });
    },
  ),
);

app.get(
  '/api/identity/memberships',
  identityRoute(
    { code: 'MEMBERSHIP_READ_FAILED', message: 'Memberships could not be read.' },
    async (_req, res) => {
      if (!requireOperator(res)) return;
      const organizationId = callerOrganization(res);
      if (!organizationId) {
        res.status(403).json({ error: 'This account holds no membership.', code: 'MEMBERSHIP_REQUIRED' });
        return;
      }
      res.json({
        ok: true,
        organizationId,
        memberships: await listMemberships(requireGate().pool, organizationId),
      });
    },
  ),
);

app.post(
  '/api/identity/invitations',
  identityRoute(
    { code: 'INVITE_FAILED', message: 'The invitation could not be created.' },
    async (req, res) => {
      if (!requireOperator(res)) return;
      const organizationId = callerOrganization(res);
      const personId = identityLocals(res).identity?.personId;
      if (!organizationId || !personId) {
        res.status(403).json({ error: 'This account holds no membership.', code: 'MEMBERSHIP_REQUIRED' });
        return;
      }
      const { email, role } = (req.body ?? {}) as { email?: string; role?: string };
      const invitation = await createInvitation(requireGate().pool, {
        organizationId,
        email: String(email ?? ''),
        role: String(role ?? 'member'),
        createdByPersonId: personId,
      });
      res.json({ ok: true, invitation });
    },
  ),
);

app.post(
  '/api/identity/invitations/accept',
  identityRoute(
    { code: 'INVITE_ACCEPT_FAILED', message: 'The invitation could not be accepted.' },
    async (req, res) => {
      const gate = requireGate();
      const token = bearerToken(req.headers.authorization);
      if (!token) return unauthenticated(res);
      const claims = await gate.verify(token);
      const body = (req.body ?? {}) as { invitationToken?: string; displayName?: string };
      const provisioned = await acceptInvitation(
        gate.pool,
        claims,
        String(body.invitationToken ?? ''),
        String(body.displayName ?? ''),
      );
      // Resolve again now that the rows exist, so the caller gets the identity
      // the server will use for every later request.
      const resolved = await gate.resolve(token);
      res.json({ ok: true, ...provisioned, actorId: resolved.actorId, personId: resolved.personId });
    },
  ),
);

app.delete(
  '/api/identity/memberships/:id',
  identityRoute(
    { code: 'REVOKE_FAILED', message: 'The membership could not be revoked.' },
    async (req, res) => {
      if (!requireOperator(res)) return;
      await revokeMembership(requireGate().pool, String(req.params.id));
      res.json({ ok: true });
    },
  ),
);

// Provisioning: a verified Supabase account becomes a person, a membership and
// a kernel actor. Idempotent, and it never creates an institution.
app.post(
  '/api/identity/provision',
  identityRoute(
    { code: 'PROVISION_FAILED', message: 'The account could not be provisioned.' },
    async (req, res) => {
      const gate = requireGate();
      const token = bearerToken(req.headers.authorization);
      if (!token) return unauthenticated(res);
      const claims = await gate.verify(token);
      const displayName = String((req.body as { displayName?: string } | undefined)?.displayName ?? '');
      const provisioned = await provisionPerson(gate.pool, claims, displayName);
      // Resolve again now that the rows exist, so the caller gets the identity
      // the server will use for every later request.
      const resolved = await gate.resolve(token);
      res.json({
        ok: true,
        ...provisioned,
        personId: resolved.personId,
        displayName: resolved.displayName,
        email: resolved.email,
        actorId: resolved.actorId,
        isOperator: resolved.isOperator,
        memberships: resolved.memberships,
      });
    },
  ),
);

async function resolveIdentity(req: express.Request): Promise<WorkspaceIdentity | null> {
  const attached = req.res?.locals.identity as WorkspaceIdentity | undefined;
  if (attached) return attached;
  const session = await resolveSession(
    db,
    readCookie(req, SESSION_COOKIE),
    String(req.headers['user-agent'] ?? '')
  );
  if (!session?.person.kernelActorId) return null;
  return {
    personId: await session.person.id,
    displayName: await session.person.displayName,
    email: await session.person.email,
    actorId: await session.person.kernelActorId,
    isOperator: await session.isOperator,
    csrfToken: await session.csrfToken,
  };
}

/** Returns null and writes 401 when the request carries no valid session. */
async function requireIdentity(req: express.Request, res: express.Response): Promise<WorkspaceIdentity | null> {
  const identity = await resolveIdentity(req);
  if (!identity) {
    res.status(401).json({ error: 'Sign in to continue.', code: 'UNAUTHENTICATED' });
    return null;
  }
  res.setHeader('Cache-Control', 'no-store');
  return identity;
}

function handleError(res: express.Response, err: unknown) {
  if (err instanceof EngineError) {
    return res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
    });
  }
  console.error('[APT-LABS ENGINE ERROR]', err);
  return res.status(500).json({
    error: err instanceof Error ? err.message : 'Internal engine error',
    code: 'INTERNAL_ERROR',
  });
}

// Health check — deep. A liveness ping is useless if the kernel behind it is
// a wedged file: the check opens the store it will serve, proves WAL is on,
// and counts the provenance chain it exists to protect.
app.get('/api/health', async (_req, res) => {
  let dbState: Record<string, unknown> = { attached: false };
  try {
    const entries = (await db.one('SELECT COUNT(*) AS n FROM provenance_log', [])) as { n: number };
    // SQLite reports its own durability mode and self-check; PostgreSQL is
    // reached over the network, so the read that answered is the check.
    const wal =
      db.dialect === 'sqlite'
        ? String(((await db.one('PRAGMA journal_mode')) as { journal_mode: string }).journal_mode)
        : 'postgres';
    const integrity =
      db.dialect === 'sqlite'
        ? String(((await db.one('PRAGMA quick_check')) as { quick_check: string }).quick_check)
        : 'ok';
    dbState = {
      attached: true,
      engine: db.dialect,
      journalMode: wal,
      integrity,
      provenanceEntries: entries.n,
    };
  } catch (err) {
    // The kernel reporting its own failure is still a 200 with attached:false —
    // orchestrators should alert on the body, not guess from a 500. The reason
    // travels with the report: a health check that only says "no" costs more
    // to debug than the outage itself.
    dbState = {
      attached: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
  res.json({
    status: 'ok',
    service: 'apt-labs-workspace',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round((Date.now() - BOOTED_AT) / 1000),
    db: dbState,
  });
});

// Kernel metrics — real SQL aggregates over the whole kernel (operator-grade
// lens; scoped per-actor reads live in bootstrap/today).
app.get('/api/integrations/catalog', async (req, res) => {
  const identity = await requireIdentity(req, res);
  if (!identity) return;
  res.json({ sources: INTEGRATION_CATALOG });
});

// The one connector that is actually wired: UN SDG observations for Kenya.
// A source that cannot answer reports that state; it never fabricates rows.
app.get('/api/integrations/sdg/kenya', async (req, res) => {
  const identity = await requireIdentity(req, res);
  if (!identity) return;
  try {
    res.json(await fetchKenyaSdg());
  } catch (err) {
    handleError(res, err);
  }
});

app.get('/api/metrics', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json(await getWorkspaceMetrics(db));
  } catch (err) {
    handleError(res, err);
  }
});

// The session probe lives in the auth router (GET /api/auth/session). An
// identical route used to be registered here as well; Express always took the
// router's, so this one never ran and only looked like the source of truth.

// Bootstrap scoped by the signed-in identity. A platform operator may request
// another actor explicitly ("view as"); everyone else is pinned to their own.
app.get('/api/bootstrap', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    // Read-only view-as lens: only a platform operator may read another actor's
    // scoped perspective. Everyone else is pinned to their own actor.
    const requested = req.query.actorId ? String(req.query.actorId) : '';
    const viewAs = requested && identity.isOperator ? requested : identity.actorId;
    res.json(await getBootstrap(db, viewAs));
  } catch (err) {
    handleError(res, err);
  }
});

// The ledger's older pages. Same window as bootstrap, keyed by the seq the
// reader already holds, so a long ledger is reachable without a fat first read.
app.get('/api/provenance', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const rawBefore = req.query.before ? Number(req.query.before) : NaN;
    const rawLimit = req.query.limit ? Number(req.query.limit) : NaN;
    res.json(
      await getProvenancePage(db, {
        before: Number.isFinite(rawBefore) ? rawBefore : undefined,
        limit: Number.isFinite(rawLimit) ? rawLimit : undefined,
      })
    );
  } catch (err) {
    handleError(res, err);
  }
});

// Recompute the chain over the same window the reader is looking at.
app.get('/api/provenance/verify', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const rawFrom = req.query.from ? Number(req.query.from) : NaN;
    const rawTo = req.query.to ? Number(req.query.to) : NaN;
    res.json(
      await verifyProvenanceChain(db, {
        fromSeq: Number.isFinite(rawFrom) ? rawFrom : undefined,
        toSeq: Number.isFinite(rawTo) ? rawTo : undefined,
      })
    );
  } catch (err) {
    handleError(res, err);
  }
});

// Today — what needs this actor next, derived at their visibility scope.
app.get('/api/today', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json(await getToday(db, identity.actorId));
  } catch (err) {
    handleError(res, err);
  }
});

// Undertaking Dossier
app.get('/api/undertakings/:id', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const requested = req.query.actorId ? String(req.query.actorId) : '';
    const viewAs = requested && identity.isOperator ? requested : identity.actorId;
    res.json(await getUndertakingDossier(db, req.params.id, viewAs));
  } catch (err) {
    handleError(res, err);
  }
});

// Network Operational Readiness Query
app.get('/api/network/readiness', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const capability = req.query.capability ? String(req.query.capability) : undefined;
    const startDate = req.query.startDate ? String(req.query.startDate) : undefined;
    const endDate = req.query.endDate ? String(req.query.endDate) : undefined;
    res.json(await queryNetworkReadiness(db, { capability, startDate, endDate }));
  } catch (err) {
    handleError(res, err);
  }
});

// Unified Transactional Governed Command Runtime
app.post('/api/commands/execute', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const { command, payload, idempotencyKey } = req.body ?? {};
    if (!command) {
      throw new EngineError(400, 'MISSING_COMMAND', 'command is required.');
    }
    const result = await executeCommand(db, {
      actorId: identity.actorId,
      command,
      payload: payload ?? {},
      idempotencyKey,
    });
    res.json({ ok: true, command, result });
  } catch (err) {
    handleError(res, err);
  }
});

// Studio Workflow Validation & Simulation
app.post('/api/studio/validate', async (req, res) => {
  try {
    const { stages, transitions, mandatoryEvidenceChecklist } = req.body ?? {};
    res.json(
      validateWorkflowDefinition({
        stages: stages ?? [],
        transitions: transitions ?? [],
        mandatoryEvidenceChecklist: mandatoryEvidenceChecklist ?? [],
      })
    );
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/studio/simulate', async (req, res) => {
  try {
    const { workflowId, testActorId, artifactCount, sameSubmitterAsVerifier } = req.body ?? {};
    res.json(
      await simulateWorkflow(
        db,
        String(workflowId),
        String(testActorId || 'ACT-AMINA'),
        Number(artifactCount ?? 3),
        Boolean(sameSubmitterAsVerifier)
      )
    );
  } catch (err) {
    handleError(res, err);
  }
});

// W3C Verifiable Credential 2.0 Export & Independent Cryptographic Verification
app.get('/api/claims/:id/vc-bundle', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json(await exportClaimVcBundle(db, req.params.id, identity.actorId));
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/vc/verify', async (req, res) => {
  try {
    const { bundle } = req.body ?? {};
    if (!bundle || !bundle.credentialSubject || !bundle.proof) {
      throw new EngineError(400, 'INVALID_VC_BUNDLE', 'Provide a valid W3C VC 2.0 JSON-LD bundle.');
    }
    res.json(await verifyBundleAgainstRegistry(db, bundle));
  } catch (err) {
    handleError(res, err);
  }
});

// Grounded Operational Graph Intelligence
app.post('/api/intelligence/query', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const { query } = req.body ?? {};
    res.json(await runIntelligenceQuery(db, identity.actorId, String(query || 'overview')));
  } catch (err) {
    handleError(res, err);
  }
});

// ---------------------------------------------------------------------------
// Public feed — the unlocked page. No session required: open work and visions
// are free for anyone. Nothing else is readable without a session.
// ---------------------------------------------------------------------------
app.get('/api/public/feed', async (_req, res) => {
  try {
    const opportunities = await db.all("SELECT * FROM work_opportunities WHERE status = 'open' ORDER BY created_at DESC LIMIT 12", []) as any[];
    const ideas = await db.all('SELECT * FROM commons_ideas ORDER BY created_at DESC LIMIT 12', []) as any[];
    res.json({
      work: opportunities.map((o) => ({
        id: o.id,
        code: o.code,
        title: o.title,
        community: o.community,
        assetName: o.asset_name,
        rewardKes: o.reward_kes,
        commitmentType: o.commitment_type,
        description: o.description,
        status: o.status,
        createdAt: o.created_at,
      })),
      visions: ideas.map((i) => ({
        id: i.id,
        title: i.title,
        body: i.body,
        community: i.community,
        votes: i.votes,
        seekingCollaborators: Boolean(i.seeking_collaborators),
        createdAt: i.created_at,
      })),
    });
  } catch (err) {
    handleError(res, err);
  }
});

// ---------------------------------------------------------------------------
// SBTS — soulbound tokens. Non-transferable, person-bound, issuer-vouched.
// ---------------------------------------------------------------------------
app.get('/api/sbts', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const tokens = await getSbTsForActor(db, identity.actorId);
    res.json({ tokens, count: await tokens.length });
  } catch (err) {
    handleError(res, err);
  }
});

// Mint an SBTS. Only an operator (human admin) may mint one: agents propose,
// humans decide. The issuer is the operator's session, recorded honestly.
app.post('/api/sbts/mint', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    if (!identity.isOperator) {
      throw new EngineError(403, 'AUTHORITY_DENIED', 'Only an operator may mint SBTS. Agents propose; humans decide.');
    }
    const { actorId, kind, title, evidenceHash } = req.body ?? {};
    if (!actorId || !kind || !title) {
      throw new EngineError(400, 'MISSING_FIELDS', 'actorId, kind and title are required.');
    }
    const token = await mintSbt(db, {
      actorId: String(actorId),
      personId: identity.personId,
      kind: String(kind) as any,
      title: String(title),
      evidenceHash: String(evidenceHash ?? ''),
      issuer: 'human_admin',
      issuerName: identity.displayName,
    });
    res.json({ ok: true, token });
  } catch (err) {
    handleError(res, err);
  }
});

// Revoke an SBTS (operator only). Revocation is how a soulbound token is removed — never transfer.
app.delete('/api/sbts/:id', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    if (!identity.isOperator) {
      throw new EngineError(403, 'AUTHORITY_DENIED', 'Only an operator may revoke SBTS.');
    }
    const token = await revokeSbt(db, req.params.id);
    res.json({ ok: true, token });
  } catch (err) {
    handleError(res, err);
  }
});

// Serve production Vite build when dist/ exists
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

export default app;

// Vercel imports this module as a request handler, and the route tests import
// the app to drive it through fetch. Only a real local or self-hosted run binds
// a port.
if (!process.env.VERCEL && !process.env.VITEST) {
  const configuredPort = Number(process.env.PORT);
  const PORT = Number.isInteger(configuredPort) && configuredPort > 0 ? configuredPort : 3000;
  const HOST = process.env.HOST || '127.0.0.1';
  const server = app.listen(PORT, HOST, () => {
    console.log(`APT-LABS Productive Workspace Kernel listening on http://${HOST}:${PORT}`);
  });

  // A port already in use is an environment failure, not a code one. Name the
  // port and stop, rather than letting a proxy silently point at whoever holds
  // it — that is how a suite ends up failing at sign-in against the wrong
  // database.
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[apt-labs] port ${PORT} is already in use — not starting.`);
      console.error('[apt-labs] free it, or set PORT (and APT_API_PORT for the Vite proxy).');
      process.exit(1);
    }
    throw err;
  });

  // Graceful shutdown: stop accepting, drain in-flight responses, then close
  // the store. WAL means the database file is always consistent even on a
  // hard kill — this path exists so a rolling restart never drops a response
  // mid-write and never leaves a checkpoint undone.
  const shutdown = (signal: string) => {
    console.log(`[apt-labs] ${signal} received — draining`);
    server.close(() => {
      void (async () => {
        try {
          // WAL means the database file is already consistent on a hard kill;
          // the checkpoint only saves the next start some work. PostgreSQL has
          // no equivalent, so there is nothing to do but close the pool.
          if (db.dialect === 'sqlite') await db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
          await db.close();
        } catch (err) {
          console.error('[apt-labs] shutdown close failed', err);
        }
        process.exit(0);
      })();
    });
    // Orchestrators do not wait forever.
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
