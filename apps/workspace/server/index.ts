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
import { AuthorityError, resolveContext, listContexts, grantMandate, revokeMandate } from './mandates.js';
import {
  createOrganisation,
  listOrganisationsFor,
  listMembers,
  createInvitation as createPilotInvitation,
  acceptInvitation as acceptPilotInvitation,
} from './organisations.js';
import {
  GovernanceError,
  initGovernanceSchema as defineGovernanceTables,
  type ResolutionDecision,
  createMeeting,
  getMeeting,
  listMeetings,
  recordAttendance,
  computeQuorum,
  recordResolution,
  listResolutions,
} from './governance.js';
import {
  ChannelError,
  initChannelSchema as defineChannelTables,
  linkChannel,
  recordConsent,
  withdrawConsent,
  type Channel,
  type ConsentPurpose,
} from './channels.js';
import {
  acceptInvitation,
  createInvitation,
  listMemberships,
  revokeMembership,
} from './memberships.js';
import { getToday } from './today.js';
import { getWorkspaceMetrics } from './metrics.js';
import { initSbtSchema, mintSbt, getSbTsForActor, getSbTsForPerson, revokeSbt } from './sbt.js';
import { WalletError, awardPilotTokens, getWallet, verifyMiningSource } from './wallet.js';
import { AgentError, agentConfigFromEnv, runAgentTurn } from './agent.js';
import { orgExportRouter } from './orgExport.js';
import { credentialRouter, initCredentialSchema } from './credentials.js';
import {
  AgentRefusal,
  agentIdentityRouter,
  getAgent,
  initAgentSchema,
  personalContextId,
  registerAgent,
} from './agentIdentity.js';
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
  listSubscriptions,
  revokeApiKey,
  revokeSubscription,
  seedConnectors,
} from './connect.js';
import { ExchangeError, handleExchangeCommand } from './exchange.js';
import { ADAPTERS, catalogEntries, type AdapterMethod, type OwnerKind, type ToolClass } from './adapters.js';
import {
  ConnectionError,
  createConnection,
  initConnectionsSchema,
  listAudit,
  listConnections,
  listMappings,
  listSyncRuns,
  pauseConnection,
  replaceCredential,
  revokeConnection,
  setAgentAccess,
  type LifecycleStatus,
} from './connections.js';
import {
  GatewayError,
  callTool,
  decideApproval,
  discoverTools,
  initGatewaySchema,
  listApprovals,
  listToolCalls,
  type ActorKind,
  type GatewayActor,
} from './gateway.js';
import { KTDA_CONTRACT } from './ktda.js';
import { packsRouter } from './packs.js';
import {
  EngineError,
  executeCommand,
  exportClaimVcBundle,
  getBootstrap,
  getLedgerScope,
  getProvenancePage,
  getUndertakingDossier,
  getWorkflowRuntimeMetrics,
  listWorkflowRuntime,
  verifyProvenanceChain,
  queryNetworkReadiness,
  runIntelligenceQuery,
  simulateWorkflow,
  validateWorkflowDefinition,
  verifyBundleAgainstRegistry,
} from './engine.js';
import type { WorkflowRuntimeRow } from '../shared/types.js';

const db = getDb();
const BOOTED_AT = Date.now();
initSbtSchema(db);
// B23 institutional tables. Both are idempotent and additive: an existing
// database gains them on the next boot without touching a row it already holds.
await defineGovernanceTables(db);
await defineChannelTables(db);
// B24 Connect surfaces. The registry seeds from the integration catalogue; the
// seed is idempotent, so a boot never duplicates or resets an observed health.
await initConnectSchema(db);
await seedConnectors(db);
await initConnectionsSchema(db);
await initGatewaySchema(db);
// One agent identity, mounted before any surface that could reach an agent.
// The schema is additive, so existing databases gain the tables on boot.
initAgentSchema(db, getRawSqliteDb());
initCredentialSchema(db);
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
  // Partner keys (aptk_…) are verified by the exchange route itself, against
  // the hashed key table. They are not Supabase tokens and must not be treated
  // as one, or a partner would be told the bearer door is closed.
  if (req.path.startsWith('/api/exchange/')) return next();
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
  // A partner key is a bearer credential, not an ambient one: no browser
  // attaches it on its own, so there is no CSRF surface to defend. The route
  // still refuses anything without a valid, unrevoked key.
  if (req.path.startsWith('/api/exchange/')) return next();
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

// Attach the cookie session to `res.locals` for every authenticated request,
// so mounted routers (such as Operating Packs) see one identity shape whether
// the caller came through the cookie door or a Supabase bearer token. A missing
// or expired session is left unattached; the route answers 401 itself.
app.use(async (req, res, next) => {
  if (res.locals.identity) return next();
  // The auth router owns its own session read: attaching the cookie identity
  // first would make `/api/auth/session` answer with the bearer shape.
  if (req.path.startsWith('/api/auth/')) return next();
  try {
    const identity = await resolveIdentity(req);
    if (identity) res.locals.identity = identity;
  } catch {
    /* unauthenticated reads are refused by the route */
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
app.use('/api', agentIdentityRouter(db));
// The organisation's own records, leaving with it: scoped, signed, verifiable.
// Only a live mandate in that organisation may download the export; the
// verifier stays public because it checks a bundle the caller already holds.
app.get('/api/organisations/:organisationId/export', async (req, res, next) => {
  const identity = (res.locals as { identity?: WorkspaceIdentity }).identity;
  if (!identity) return unauthenticated(res);
  try {
    const context = await resolveContext(db, identity.personId, String(req.params.organisationId));
    if (!context || context.kind !== 'organisation') {
      res.status(403).json({
        error: 'You hold no active mandate in that organisation.',
        code: 'MANDATE_REQUIRED',
      });
      return;
    }
    next();
  } catch (err) {
    handleError(res, err);
  }
});
app.use('/api', orgExportRouter(db));
// Contribution credentials: W3C VC 2.0 over the existing Ed25519 foundation.
// A person's credential list is theirs (or an operator's); verification stays
// public and stateless.
app.get('/api/people/:personId/credentials', async (req, res, next) => {
  const identity = (res.locals as { identity?: WorkspaceIdentity }).identity;
  if (!identity) return unauthenticated(res);
  if (!identity.isOperator && identity.personId !== String(req.params.personId)) {
    res.status(403).json({ error: 'You may read only your own credentials.', code: 'FORBIDDEN' });
    return;
  }
  next();
});
app.use('/api', credentialRouter(db));
// Operating Packs: versioned, portable domain configurations under a mandate.
app.use('/api', packsRouter(db));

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

// ---------------------------------------------------------------------------
// Institutional context (B23)
// ---------------------------------------------------------------------------
// A signed-in person is not the same thing as the organisation they act for.
// Authority here is an active mandate, resolved on the server; the client may
// choose WHICH of its own contexts to act in and can never choose what that
// context is allowed to do. Everything below refuses when the person holds no
// live mandate for the organisation in question.

/**
 * Commands whose effect is a balance not backed by a human signature.
 * Personal logins may read their own wallet but may not move value; a mandate
 * scoped for value entries is the smallest authority that may.
 */
const MANDATE_REQUIRED_COMMANDS = new Set([
  'add_wallet_funds',
  'settle_wallet_movement',
  'invest_in_asset',
  'issue_capital_packet',
]);

function handleAuthorityError(res: express.Response, err: unknown) {
  if (err instanceof AuthorityError) {
    return res.status(err.statusCode).json({ error: err.message, code: err.code });
  }
  if (err instanceof GovernanceError) {
    return res.status(err.statusCode).json({ error: err.message, code: err.code });
  }
  if (err instanceof ChannelError) {
    return res.status(err.statusCode).json({ error: err.message, code: err.code });
  }
  return handleError(res, err);
}

/** The mandate a command may act under, or a 403 with the reason. */
async function requireOrganisationContext(
  req: express.Request,
  res: express.Response,
  organisationId: string,
) {
  const identity = await requireIdentity(req, res);
  if (!identity) return null;
  const context = await resolveContext(db, identity.personId, organisationId);
  if (!context || context.kind !== 'organisation') {
    res.status(403).json({
      error: 'You hold no active mandate in that organisation.',
      code: 'MANDATE_REQUIRED',
    });
    return null;
  }
  return { identity, context };
}

/** Every place this person may act, for the switcher. */
app.get('/api/contexts', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json({ personal: true, contexts: await listContexts(db, identity.personId) });
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.post('/api/contexts/switch', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const raw = req.body?.organisationId;
    const organisationId = raw === null || raw === undefined || raw === '' ? null : String(raw);
    if (!organisationId) {
      res.json({ context: { kind: 'personal' } });
      return;
    }
    const context = await resolveContext(db, identity.personId, organisationId);
    if (!context) {
      res.status(403).json({
        error: 'You hold no active mandate in that organisation.',
        code: 'MANDATE_REQUIRED',
      });
      return;
    }
    res.json({ context });
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.get('/api/organisations', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json(await listOrganisationsFor(db, identity.personId));
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.post('/api/organisations', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const created = await createOrganisation(db, {
      name: String(req.body?.name ?? ''),
      kind: String(req.body?.kind ?? ''),
      createdByPersonId: identity.personId,
    });
    res.json(created);
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.get('/api/organisations/:organisationId/people', async (req, res) => {
  try {
    const granted = await requireOrganisationContext(req, res, String(req.params.organisationId));
    if (!granted) return;
    res.json(await listMembers(db, granted.context.organisationId));
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.post('/api/organisations/:organisationId/invitations', async (req, res) => {
  try {
    const granted = await requireOrganisationContext(req, res, String(req.params.organisationId));
    if (!granted) return;
    // Inviting is itself an authority, held by the office and not by the login.
    if (!granted.context.mandate.authorityScope.includes('invite_member')) {
      res.status(403).json({
        error: 'Your mandate does not include inviting members.',
        code: 'MANDATE_REJECTED',
      });
      return;
    }
    res.json(
      await createPilotInvitation(db, {
        organisationId: granted.context.organisationId,
        email: String(req.body?.email ?? ''),
        role: String(req.body?.role ?? 'member'),
        createdByPersonId: granted.identity.personId,
        expiresInDays: Number(req.body?.expiresInDays ?? 14),
      }),
    );
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.post('/api/invitations/accept', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json(
      await acceptPilotInvitation(db, {
        token: String(req.body?.token ?? ''),
        personId: identity.personId,
      }),
    );
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.post('/api/organisations/:organisationId/mandates', async (req, res) => {
  try {
    const granted = await requireOrganisationContext(req, res, String(req.params.organisationId));
    if (!granted) return;
    const days = req.body?.expiresInDays;
    const expiresAt =
      days === null || days === undefined || days === '' 
        ? null
        : new Date(Date.now() + Number(days) * 86_400_000).toISOString();
    res.json(
      await grantMandate(db, {
        organisationId: granted.context.organisationId,
        personId: String(req.body?.personId ?? ''),
        role: String(req.body?.role ?? ''),
        grantedByMandateId: granted.context.mandate.id,
        authorityScope: Array.isArray(req.body?.authorityScope) ? req.body.authorityScope.map(String) : undefined,
        expiresAt,
      }),
    );
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.delete('/api/mandates/:mandateId', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const mandate = await db.one<{ organisationId: string }>(
      'SELECT organisation_id AS organisationId FROM pilot_mandates WHERE id = $1',
      [String(req.params.mandateId)],
    );
    if (!mandate) {
      res.status(404).json({ error: 'That mandate does not exist.', code: 'MANDATE_REJECTED' });
      return;
    }
    const granted = await requireOrganisationContext(req, res, mandate.organisationId);
    if (!granted) return;
    await revokeMandate(db, {
      mandateId: String(req.params.mandateId),
      revokedByMandateId: granted.context.mandate.id,
    });
    res.json({ ok: true });
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.get('/api/organisations/:organisationId/meetings', async (req, res) => {
  try {
    const granted = await requireOrganisationContext(req, res, String(req.params.organisationId));
    if (!granted) return;
    const organisationId = granted.context.organisationId;
    const meetings = await listMeetings(db, organisationId);
    const withDetail = await Promise.all(
      meetings.map(async (meeting) => {
        const quorum = await computeQuorum(db, meeting.id);
        const resolutions = await listResolutions(db, meeting.id);
        return {
          id: meeting.id,
          title: meeting.title,
          scheduledAt: meeting.scheduledAt,
          status: meeting.status,
          quorumRequired: quorum.required,
          presentCount: quorum.present,
          resolutions: resolutions.map((resolution) => ({
            id: resolution.id,
            title: resolution.title,
            decision: resolution.decision,
            votesFor: resolution.votesFor,
            votesAgainst: resolution.votesAgainst,
            decidedAt: resolution.decidedAt,
          })),
        };
      }),
    );
    res.json(withDetail);
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.post('/api/organisations/:organisationId/meetings', async (req, res) => {
  try {
    const granted = await requireOrganisationContext(req, res, String(req.params.organisationId));
    if (!granted) return;
    const meeting = await createMeeting(db, {
      organisationId: granted.context.organisationId,
      title: String(req.body?.title ?? ''),
      scheduledAt: String(req.body?.scheduledAt ?? ''),
      location: String(req.body?.location ?? ''),
      quorumRequired: Number(req.body?.quorumRequired ?? 3),
      recordedByPersonId: granted.identity.personId,
    });
    res.json({ meetingId: meeting.id });
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.post('/api/meetings/:meetingId/attendance', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const meeting = await getMeeting(db, String(req.params.meetingId));
    if (!meeting) {
      res.status(404).json({ error: 'That meeting does not exist.', code: 'MEETING_REJECTED' });
      return;
    }
    const granted = await requireOrganisationContext(req, res, meeting.organisationId);
    if (!granted) return;
    const state = String(req.body?.state ?? 'present');
    if (state !== 'present' && state !== 'absent' && state !== 'apology') {
      res.status(400).json({ error: 'Attendance must be present, absent or apology.', code: 'MEETING_REJECTED' });
      return;
    }
    await recordAttendance(db, {
      meetingId: meeting.id,
      personId: String(req.body?.personId ?? ''),
      state,
    });
    res.json({ ok: true });
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.post('/api/meetings/:meetingId/resolutions', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const meeting = await getMeeting(db, String(req.params.meetingId));
    if (!meeting) {
      res.status(404).json({ error: 'That meeting does not exist.', code: 'MEETING_REJECTED' });
      return;
    }
    const granted = await requireOrganisationContext(req, res, meeting.organisationId);
    if (!granted) return;
    // Recording a resolution is the secretary's or chairperson's act. A poll in
    // a chat app is not a resolution and reaches none of these routes.
    const scope = granted.context.mandate.authorityScope;
    if (!scope.includes('record_resolution') && !scope.includes('record_decision')) {
      res.status(403).json({
        error: 'Your mandate does not include recording resolutions.',
        code: 'MANDATE_REJECTED',
      });
      return;
    }
    const resolution = await recordResolution(db, {
      meetingId: meeting.id,
      title: String(req.body?.title ?? ''),
      proposal: String(req.body?.proposal ?? ''),
      decision: (String(req.body?.decision ?? 'carried') as ResolutionDecision),
      discussion: String(req.body?.discussion ?? ''),
      votesFor: Number(req.body?.votesFor ?? 0),
      votesAgainst: Number(req.body?.votesAgainst ?? 0),
      votesAbstain: Number(req.body?.votesAbstain ?? 0),
      decidedByPersonId: granted.identity.personId,
    });
    res.json({ resolutionId: resolution.id });
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.get('/api/channels', async (_req, res) => {
  try {
    const identities = await db.all<{ id: string; channel: string; verifiedIdentifier: string; personId: string; status: string }>(
      'SELECT id, channel, verified_identifier AS verifiedIdentifier, person_id AS personId, status FROM channel_identity',
      [],
    );
    const consent = await db.all<{ personId: string; channel: string; purpose: string; grantedAt: string; withdrawnAt: string | null }>(
      'SELECT person_id AS personId, channel, purpose, granted_at AS grantedAt, withdrawn_at AS withdrawnAt ' +
        'FROM channel_consent ORDER BY granted_at DESC',
      [],
    );
    const outbox = await db.all<{ id: string; personId: string; channel: string; purpose: string; body: string; status: string; createdAt: string }>(
      'SELECT id, person_id AS personId, channel, purpose, body, status, created_at AS createdAt ' +
        'FROM channel_outbox ORDER BY created_at DESC LIMIT 100',
      [],
    );
    res.json({ identities, consent, outbox });
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.post('/api/channels/link', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    await linkChannel(db, {
      personId: String(req.body?.personId ?? ''),
      channel: (String(req.body?.channel ?? 'whatsapp') as Channel),
      verifiedIdentifier: String(req.body?.verifiedIdentifier ?? ''),
    });
    res.json({ ok: true });
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.post('/api/channels/consent', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    await recordConsent(db, {
      personId: String(req.body?.personId ?? ''),
      channel: (String(req.body?.channel ?? 'whatsapp') as Channel),
      purpose: (String(req.body?.purpose ?? '') as ConsentPurpose),
      evidenceText: String(req.body?.evidenceText ?? ''),
    });
    res.json({ ok: true });
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

app.post('/api/channels/consent/withdraw', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    await withdrawConsent(
      db,
      String(req.body?.personId ?? ''),
      String(req.body?.channel ?? 'whatsapp') as Channel,
      String(req.body?.purpose ?? '') as ConsentPurpose,
    );
    res.json({ ok: true });
  } catch (err) {
    handleAuthorityError(res, err);
  }
});

// ---------------------------------------------------------------------------
// Connect — the exchange layer (B24)
// ---------------------------------------------------------------------------
// Foundation 1 (Integration Fabric): every boundary crossing is a row with a
// direction and a tested health. Foundation 2 (Event Network): signed
// deliveries with a visible attempt log. Foundation 3 (APT API): hashed partner
// keys that borrow a person's mandate and still run through executeCommand.

function handleConnectError(res: express.Response, err: unknown) {
  if (err instanceof ConnectError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof ExchangeError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  handleAuthorityError(res, err);
}

app.get('/api/connect/connectors', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const connectors = await listConnectors(db);
    res.json({
      connectors,
      summary: {
        total: connectors.length,
        wired: connectors.filter((row) => row.status === 'connected').length,
        unreachable: connectors.filter((row) => row.health === 'unreachable').length,
      },
    });
  } catch (err) {
    handleConnectError(res, err);
  }
});

app.post('/api/connect/connectors/:id/check', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json({ connector: await checkConnector(db, String(req.params.id)) });
  } catch (err) {
    handleConnectError(res, err);
  }
});

app.get('/api/connect/keys', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const organisationId = req.query.organisationId ? String(req.query.organisationId) : undefined;
    res.json({ keys: await listApiKeys(db, organisationId) });
  } catch (err) {
    handleConnectError(res, err);
  }
});

app.post('/api/connect/keys', async (req, res) => {
  try {
    const organisationId = String(req.body?.organisationId ?? '');
    const granted = await requireOrganisationContext(req, res, organisationId);
    if (!granted) return;
    const created = await createApiKey(db, {
      organisationId,
      connectorId: String(req.body?.connectorId ?? ''),
      personId: granted.identity.personId,
      label: String(req.body?.label ?? ''),
    });
    // The raw key appears in this answer once and is never readable again.
    res.json({ key: created.key, record: created.record });
  } catch (err) {
    handleConnectError(res, err);
  }
});

app.post('/api/connect/keys/:id/revoke', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json({ record: await revokeApiKey(db, String(req.params.id)) });
  } catch (err) {
    handleConnectError(res, err);
  }
});

app.get('/api/connect/subscriptions', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json({ subscriptions: await listSubscriptions(db) });
  } catch (err) {
    handleConnectError(res, err);
  }
});

app.post('/api/connect/subscriptions', async (req, res) => {
  try {
    const organisationId = String(req.body?.organisationId ?? '');
    const granted = await requireOrganisationContext(req, res, organisationId);
    if (!granted) return;
    const created = await createSubscription(db, {
      organisationId,
      connectorId: String(req.body?.connectorId ?? ''),
      eventType: String(req.body?.eventType ?? '*'),
      endpointUrl: String(req.body?.endpointUrl ?? ''),
    });
    // The signing secret appears once. The receiver stores it; we keep it to sign.
    res.json({ secret: created.secret, subscription: created.subscription });
  } catch (err) {
    handleConnectError(res, err);
  }
});

app.post('/api/connect/subscriptions/:id/revoke', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json({ subscription: await revokeSubscription(db, String(req.params.id)) });
  } catch (err) {
    handleConnectError(res, err);
  }
});

app.get('/api/connect/events', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json({
      events: await listEvents(
        db,
        Number(req.query.limit ?? 40),
        await getLedgerScope(db, identity.actorId)
      ),
    });
  } catch (err) {
    handleConnectError(res, err);
  }
});

app.post('/api/connect/dispatch', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    // Operator-triggered on purpose: a timer without a lease would double-send
    // on a second instance, and the prototype runs one.
    res.json({ results: await dispatchOutbox(db, {}) });
  } catch (err) {
    handleConnectError(res, err);
  }
});

app.post('/api/connect/events/:id/replay', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json({ results: await dispatchOutbox(db, { outboxId: String(req.params.id) }) });
  } catch (err) {
    handleConnectError(res, err);
  }
});

// ---------------------------------------------------------------------------
// The gateway: catalog, connections, data, tools, approvals, execution registry
// ---------------------------------------------------------------------------
// One canonical connection entity, one vault for credentials, and one place
// where authority is decided. The browser and any model see references and
// fingerprints, never credential material.

function handleGatewayError(res: express.Response, err: unknown) {
  if (err instanceof ConnectionError || err instanceof GatewayError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  handleConnectError(res, err);
}

/** The caller as the gateway sees it: mandates resolved on the server. */
async function gatewayActor(identity: WorkspaceIdentity): Promise<GatewayActor> {
  const contexts = await listContexts(db, identity.personId);
  return {
    personId: identity.personId,
    actorId: identity.actorId,
    isOperator: identity.isOperator,
    organisations: contexts.map((context) => ({
      organisationId: context.organisationId,
      role: context.role,
      mandateId: context.mandateId,
    })),
  };
}

app.get('/api/connect/catalog', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const entries = catalogEntries();
    res.json({
      entries,
      adapters: ADAPTERS,
      summary: {
        total: entries.length,
        wired: entries.filter((entry) => entry.status === 'wired').length,
        documented: entries.filter((entry) => entry.evidence === 'documented').length,
        requested: entries.filter((entry) => entry.evidence === 'requested').length,
        adaptersWired: ADAPTERS.filter((adapter) => adapter.wired).length,
      },
    });
  } catch (err) {
    handleGatewayError(res, err);
  }
});

app.get('/api/connect/ktda', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json({ contract: KTDA_CONTRACT });
  } catch (err) {
    handleGatewayError(res, err);
  }
});

app.get('/api/connect/connections', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const kind = req.query.kind ? String(req.query.kind) : undefined;
    const status = req.query.status ? String(req.query.status) : undefined;
    const connections = await listConnections(db, {
      kind: kind as OwnerKind | undefined,
      status: status as LifecycleStatus | undefined,
    });
    res.json({ connections, audit: await listAudit(db, undefined, 40) });
  } catch (err) {
    handleGatewayError(res, err);
  }
});

app.post('/api/connect/connections', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const kind = String(req.body?.kind ?? 'personal') as OwnerKind;
    const ownerId = String(req.body?.ownerId ?? '').trim() || identity.personId;

    // An institutional connection needs a live mandate in the owning body, and
    // a machine one needs an operator. Neither is a client claim.
    let approvedBy: string | null = null;
    if (kind === 'institutional') {
      const granted = await requireOrganisationContext(req, res, ownerId);
      if (!granted) return;
      approvedBy = granted.identity.personId;
    } else if (kind === 'machine') {
      if (!identity.isOperator) {
        res.status(403).json({ error: 'A machine connection needs an operator.', code: 'OWNER_KIND_DENIED' });
        return;
      }
      approvedBy = identity.personId;
    } else if (ownerId !== identity.personId) {
      res.status(400).json({ error: 'A personal connection belongs to you.', code: 'OWNER_KIND_DENIED' });
      return;
    }

    const entry = catalogEntries().find((item) => item.id === String(req.body?.catalogId ?? '')) ?? null;
    const created = await createConnection(db, {
      catalogId: String(req.body?.catalogId ?? ''),
      method: String(req.body?.method ?? 'rest') as AdapterMethod,
      kind,
      ownerId,
      ownerLabel: String(req.body?.ownerLabel ?? ''),
      externalRef: String(req.body?.externalRef ?? ''),
      authMethod: String(req.body?.authMethod ?? ''),
      scopes: Array.isArray(req.body?.scopes) ? req.body.scopes.map(String) : [],
      maxClass: (String(req.body?.maxClass ?? 'read') as ToolClass),
      syncMode: (String(req.body?.syncMode ?? 'manual') as 'manual' | 'on-write' | 'scheduled'),
      syncIntervalMin: req.body?.syncIntervalMin === undefined ? null : Number(req.body.syncIntervalMin),
      credential: req.body?.credential ? String(req.body.credential) : undefined,
      agentDiscoverable: Boolean(req.body?.agentDiscoverable),
      agentActors: Array.isArray(req.body?.agentActors) ? req.body.agentActors.map(String) : [],
      createdByPersonId: identity.personId,
      approvedByPersonId: approvedBy,
    }, entry);
    res.json(created);
  } catch (err) {
    handleGatewayError(res, err);
  }
});

app.post('/api/connect/connections/:id/revoke', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json({
      connection: await revokeConnection(db, String(req.params.id), identity.personId, String(req.body?.reason ?? '')),
    });
  } catch (err) {
    handleGatewayError(res, err);
  }
});

app.post('/api/connect/connections/:id/pause', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json({ connection: await pauseConnection(db, String(req.params.id), identity.personId) });
  } catch (err) {
    handleGatewayError(res, err);
  }
});

app.post('/api/connect/connections/:id/agent', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json({
      connection: await setAgentAccess(db, String(req.params.id), identity.personId, {
        discoverable: Boolean(req.body?.discoverable),
        actors: Array.isArray(req.body?.actors) ? req.body.actors.map(String) : [],
      }),
    });
  } catch (err) {
    handleGatewayError(res, err);
  }
});

app.post('/api/connect/connections/:id/credential', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const rotated = await replaceCredential(db, String(req.params.id), identity.personId, String(req.body?.material ?? ''));
    // The fingerprint proves the swap. The material never comes back.
    res.json({ connection: rotated.connection, fingerprint: rotated.fingerprint });
  } catch (err) {
    handleGatewayError(res, err);
  }
});

app.get('/api/connect/data', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const connectionId = req.query.connectionId ? String(req.query.connectionId) : undefined;
    res.json({
      runs: await listSyncRuns(db, connectionId, 40),
      mappings: await listMappings(db, { connectionId }, 100),
      connections: await listConnections(db),
    });
  } catch (err) {
    handleGatewayError(res, err);
  }
});

app.get('/api/connect/tools', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json(await discoverTools(db, await gatewayActor(identity)));
  } catch (err) {
    handleGatewayError(res, err);
  }
});

app.post('/api/connect/tools/call', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const result = await callTool(db, {
      toolId: String(req.body?.toolId ?? ''),
      args: (req.body?.args ?? {}) as Record<string, unknown>,
      actor: await gatewayActor(identity),
      idempotencyKey: req.body?.idempotencyKey ? String(req.body.idempotencyKey) : undefined,
      approvalId: req.body?.approvalId ? String(req.body.approvalId) : undefined,
      actorKind: (String(req.body?.actorKind ?? 'person') as ActorKind),
    });
    res.json(result);
  } catch (err) {
    handleGatewayError(res, err);
  }
});

app.get('/api/connect/approvals', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const status = req.query.status ? String(req.query.status) : undefined;
    res.json({ approvals: await listApprovals(db, status as never, 40) });
  } catch (err) {
    handleGatewayError(res, err);
  }
});

app.post('/api/connect/approvals/:id/decide', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json({
      approval: await decideApproval(
        db,
        String(req.params.id),
        await gatewayActor(identity),
        String(req.body?.decision ?? '') === 'approved' ? 'approved' : 'refused',
        String(req.body?.reason ?? ''),
      ),
    });
  } catch (err) {
    handleGatewayError(res, err);
  }
});

app.get('/api/connect/calls', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json({ calls: await listToolCalls(db, Number(req.query.limit ?? 40)) });
  } catch (err) {
    handleGatewayError(res, err);
  }
});

// The APT API. The credential is an aptk_ key, verified against its hash; the
// authority is the minting person's live mandate, and the write runs through
// the same command runtime as the workspace. No key is ever an actor by itself.
app.post('/api/exchange/v1/:command', async (req, res) => {
  try {
    const rawKey = bearerToken(req.headers.authorization) ?? '';
    if (!rawKey) {
      res.status(401).json({ error: 'Send a key as Authorization: Bearer <key>.', code: 'KEY_INVALID' });
      return;
    }
    const result = await handleExchangeCommand(db, {
      rawKey,
      command: String(req.params.command),
      payload: (req.body?.payload ?? {}) as Record<string, unknown>,
      idempotencyKey: req.header('idempotency-key') ?? req.body?.idempotencyKey,
    });
    res.json(result);
  } catch (err) {
    handleConnectError(res, err);
  }
});

// ---------------------------------------------------------------------------
// Wallet and pilot tokens
// ---------------------------------------------------------------------------
// What a person holds, in their own name. The pilot ledger is NOT money and
// every answer below says so: it records that work was counted and nothing
// else. There is no withdrawal, transfer, purchase or conversion route here —
// none exists in this server, and the shape of the answer keeps it that way.
//
// AUTHORITY: the client names a piece of work; it never asserts that the work
// happened. verifyMiningSource re-reads the record it names and refuses when
// this person does not own it (409 UNVERIFIED_SOURCE) or when mining is not
// open for that kind of work yet (422 MINING_NOT_OPEN). Awarding on the
// client's word is the one failure this block exists to prevent.

function handleWalletError(res: express.Response, err: unknown) {
  if (err instanceof WalletError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  handleError(res, err);
}

app.get('/api/wallet', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    res.json(await getWallet(db, identity.actorId));
  } catch (err) {
    handleWalletError(res, err);
  }
});

app.post('/api/wallet/mine', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const verified = await verifyMiningSource(db, {
      actorId: identity.actorId,
      sourceKind: String(req.body?.sourceKind ?? ''),
      sourceId: String(req.body?.sourceId ?? ''),
    });
    // The reason is a note on the entry; the amount and the source come from
    // the rule table and the verified record, never from the body.
    const award = await awardPilotTokens(db, {
      actorId: identity.actorId,
      sourceKind: verified.sourceKind,
      sourceId: verified.sourceId,
      reason: String(req.body?.reason ?? '') || verified.title,
    });
    res.json({
      created: award.created,
      award: award.entry,
      wallet: await getWallet(db, identity.actorId),
    });
  } catch (err) {
    handleWalletError(res, err);
  }
});

// ---------------------------------------------------------------------------
// Agent deck. The key is read once per request from the server environment and
// never leaves the process; the browser only learns whether it is configured.
// ---------------------------------------------------------------------------
app.get('/api/agent/config', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const config = agentConfigFromEnv(process.env);
    res.json({
      configured: Boolean(config),
      model: config?.model ?? null,
      // The host only, never the key and never a signed URL.
      host: config ? new URL(config.baseUrl).host : null,
    });
  } catch (err) {
    handleError(res, err);
  }
});

/**
 * The workspace assistant, as an agent with an identity of its own.
 *
 * This route used to hand `server/agent.ts` the signed-in person's actor id, so
 * every tool ran with that person's full authority. It no longer does. The
 * assistant is an agent actor, it runs only inside an explicit delegation the
 * person made, and each call names the delegation it acts under. Signing in is
 * not consent: with no delegation there is no assistant.
 */
app.post('/api/agent/ask', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const config = agentConfigFromEnv(process.env);
    if (!config) {
      throw new AgentError('AGENT_NOT_CONFIGURED', 503, 'No model provider is configured for this deployment.');
    }

    const organisationId = String(req.body?.organisationId ?? personalContextId(identity.personId));
    const agent =
      (req.body?.agentId ? await getAgent(db, String(req.body.agentId)) : null) ??
      (await registerAgent(db, {
        name: 'Workspace assistant',
        organisationId,
        createdByPersonId: identity.personId,
        kind: 'workspace_assistant',
      }));
    if (agent.status !== 'active') {
      throw new AgentError('AGENT_REVOKED', 403, 'This assistant has been revoked.');
    }

    const message = String(req.body?.message ?? '');
    const history = Array.isArray(req.body?.history)
      ? (req.body.history as Array<{ role: string; text: string }>)
          .filter((turn) => turn && (turn.role === 'user' || turn.role === 'assistant'))
          .map((turn) => ({ role: turn.role as 'user' | 'assistant', text: String(turn.text ?? '').slice(0, 2000) }))
      : [];
    const reply = await runAgentTurn(
      db,
      config,
      { agentId: agent.id, personId: identity.personId, organisationId },
      history,
      message,
    );
    res.json({ ...reply, agentId: agent.id, organisationId });
  } catch (err) {
    if (err instanceof AgentError) {
      res.status(err.statusCode).json({ code: err.code, error: err.message });
      return;
    }
    if (err instanceof AgentRefusal) {
      res.status(err.statusCode).json({ code: err.code, error: err.message });
      return;
    }
    handleError(res, err);
  }
});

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
        scope: await getLedgerScope(db, identity.actorId),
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
    // A command carries the context it was granted. The context is resolved
    // here from the session, never taken from the body, and it is the mandate
    // — not the login — that the provenance entry will name.
    const requestedOrganisationId = String(payload?.organisationId ?? req.body?.organisationId ?? '');
    const grantedContext = requestedOrganisationId
      ? await resolveContext(db, identity.personId, requestedOrganisationId)
      : null;
    if (requestedOrganisationId && !grantedContext) {
      throw new EngineError(403, 'MANDATE_REQUIRED', 'You hold no live mandate for that organisation.');
    }
    // Money is the one thing a personal login may not do on its own. These
    // commands moved a balance on a probe with no permission and no mandate,
    // which makes a wallet balance an unbacked number (B23 §5).
    if (MANDATE_REQUIRED_COMMANDS.has(String(command))) {
      const context = grantedContext;
      if (!context || context.kind !== 'organisation') {
        throw new EngineError(
          403,
          'MANDATE_REQUIRED',
          'Money moves under an organisation mandate, not under a personal login. Act for an organisation first.',
        );
      }
      if (!context.mandate.authorityScope.includes('record_value_entry')) {
        throw new EngineError(
          403,
          'AUTHORITY_DENIED',
          'That office holds no authority to record value entries.',
        );
      }
    }
    const result = await executeCommand(db, {
      actorId: identity.actorId,
      command,
      payload: payload ?? {},
      idempotencyKey,
      // B23 §4.5: the log states who was represented, or that nobody was.
      representation:
        grantedContext && grantedContext.kind === 'organisation'
          ? {
              organisationId: grantedContext.organisationId,
              mandateId: grantedContext.mandate.id,
            }
          : undefined,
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
    const { workflowId, testActorId, artifactCount, sameSubmitterAsVerifier, scenario } = req.body ?? {};
    // The scenario carries the assay's conditions: does the guard hold, is the
    // SLA clock inside its limit, is the required resource free. Every
    // dimension is explicit so the run is a total function of its inputs.
    const guardHolds = Boolean((scenario?.guardHolds ?? true));
    const slaWithinLimit = Boolean((scenario?.slaWithinLimit ?? true));
    const resourceFree = Boolean((scenario?.resourceFree ?? true));
    res.json(
      await simulateWorkflow(
        db,
        String(workflowId),
        String(testActorId || 'ACT-AMINA'),
        Number(artifactCount ?? 3),
        Boolean(sameSubmitterAsVerifier),
        { guardHolds, slaWithinLimit, resourceFree }
      )
    );
  } catch (err) {
    handleError(res, err);
  }
});

// Studio runtime observation — the live execution of a published workflow.
// Scoped to the reader's visibility: rows they may not see are not in the
// result, not redacted in place. Pagination and status filters are server-
// side, so the browser never loads the whole operational set.
app.get('/api/studio/runtime', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const requested = req.query.actorId ? String(req.query.actorId) : '';
    const viewAs = requested && identity.isOperator ? requested : identity.actorId;
    const workflowId = req.query.workflowId ? String(req.query.workflowId) : undefined;
    const status = req.query.status
      ? (String(req.query.status).split(',').filter(Boolean) as WorkflowRuntimeRow['status'][])
      : undefined;
    const page = req.query.page ? Number(req.query.page) : undefined;
    const pageSize = req.query.pageSize ? Number(req.query.pageSize) : undefined;
    res.json(
      await listWorkflowRuntime(db, viewAs, {
        workflowId,
        status,
        page,
        pageSize,
      })
    );
  } catch (err) {
    handleError(res, err);
  }
});

// Operational metrics for one published workflow version. Only real
// aggregates over the kernel's own records; a stage with no observations is
// reported with samples: 0, never filled in.
app.get('/api/studio/runtime/metrics', async (req, res) => {
  try {
    const identity = await requireIdentity(req, res);
    if (!identity) return;
    const requested = req.query.actorId ? String(req.query.actorId) : '';
    const viewAs = requested && identity.isOperator ? requested : identity.actorId;
    const workflowId = req.query.workflowId ? String(req.query.workflowId) : '';
    if (!workflowId) {
      res.status(400).json({ code: 'WORKFLOW_REQUIRED', message: 'workflowId is required.' });
      return;
    }
    res.json(await getWorkflowRuntimeMetrics(db, viewAs, workflowId));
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
