import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from './db.js';
import { seedIfEmpty } from './seed.js';
import { seedHumanFlowIfEmpty } from './humanFlow.js';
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
import { getToday } from './today.js';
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
initSbtSchema(db);
// The browser suite needs a deterministic world to assert against; the shipped
// workspace starts empty. APT_E2E is set only by playwright.config.ts, and the
// suite already runs on a throwaway database.
if (process.env.APT_E2E === '1') {
  ensureE2eAccounts(db);
  seedE2eDataset(db);
} else {
  seedIfEmpty(db);
}
seedHumanFlowIfEmpty(db);

const app = express();
app.use(express.json({ limit: '1mb' }));
// Behind the Vercel edge the client address arrives in a forwarded header.
app.set('trust proxy', process.env.VERCEL ? 1 : false);

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// A request that establishes a session cannot present one, so these three are
// public by design. Everything else that changes state must carry the caller's
// per-session CSRF token as well as the session cookie.
const PUBLIC_WRITES = new Set(['/api/auth/login', '/api/auth/register', '/api/auth/logout']);

app.use((req, res, next) => {
  if (!MUTATING_METHODS.has(req.method)) return next();
  if (PUBLIC_WRITES.has(req.path)) return next();
  const identity = resolveIdentity(req);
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

// Session and account endpoints (login, logout, session, password).
app.use('/api/auth', createAuthRouter(db));

function resolveIdentity(req: express.Request): WorkspaceIdentity | null {
  const session = resolveSession(
    db,
    readCookie(req, SESSION_COOKIE),
    String(req.headers['user-agent'] ?? '')
  );
  if (!session?.person.kernelActorId) return null;
  return {
    personId: session.person.id,
    displayName: session.person.displayName,
    email: session.person.email,
    actorId: session.person.kernelActorId,
    isOperator: session.isOperator,
    csrfToken: session.csrfToken,
  };
}

/** Returns null and writes 401 when the request carries no valid session. */
function requireIdentity(req: express.Request, res: express.Response): WorkspaceIdentity | null {
  const identity = resolveIdentity(req);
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

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'apt-labs-workspace', timestamp: new Date().toISOString() });
});

// Session probe used by the entry gate.
app.get('/api/auth/session', (req, res) => {
  const identity = requireIdentity(req, res);
  if (!identity) return;
  res.json(identity);
});

// Bootstrap scoped by the signed-in identity. A platform operator may request
// another actor explicitly ("view as"); everyone else is pinned to their own.
app.get('/api/bootstrap', (req, res) => {
  try {
    const identity = requireIdentity(req, res);
    if (!identity) return;
    // Read-only view-as lens: only a platform operator may read another actor's
    // scoped perspective. Everyone else is pinned to their own actor.
    const requested = req.query.actorId ? String(req.query.actorId) : '';
    const viewAs = requested && identity.isOperator ? requested : identity.actorId;
    res.json(getBootstrap(db, viewAs));
  } catch (err) {
    handleError(res, err);
  }
});

// The ledger's older pages. Same window as bootstrap, keyed by the seq the
// reader already holds, so a long ledger is reachable without a fat first read.
app.get('/api/provenance', (req, res) => {
  try {
    const identity = requireIdentity(req, res);
    if (!identity) return;
    const rawBefore = req.query.before ? Number(req.query.before) : NaN;
    const rawLimit = req.query.limit ? Number(req.query.limit) : NaN;
    res.json(
      getProvenancePage(db, {
        before: Number.isFinite(rawBefore) ? rawBefore : undefined,
        limit: Number.isFinite(rawLimit) ? rawLimit : undefined,
      })
    );
  } catch (err) {
    handleError(res, err);
  }
});

// Recompute the chain over the same window the reader is looking at.
app.get('/api/provenance/verify', (req, res) => {
  try {
    const identity = requireIdentity(req, res);
    if (!identity) return;
    const rawFrom = req.query.from ? Number(req.query.from) : NaN;
    const rawTo = req.query.to ? Number(req.query.to) : NaN;
    res.json(
      verifyProvenanceChain(db, {
        fromSeq: Number.isFinite(rawFrom) ? rawFrom : undefined,
        toSeq: Number.isFinite(rawTo) ? rawTo : undefined,
      })
    );
  } catch (err) {
    handleError(res, err);
  }
});

// Today — what needs this actor next, derived at their visibility scope.
app.get('/api/today', (req, res) => {
  try {
    const identity = requireIdentity(req, res);
    if (!identity) return;
    res.json(getToday(db, identity.actorId));
  } catch (err) {
    handleError(res, err);
  }
});

// Undertaking Dossier
app.get('/api/undertakings/:id', (req, res) => {
  try {
    const identity = requireIdentity(req, res);
    if (!identity) return;
    const requested = req.query.actorId ? String(req.query.actorId) : '';
    const viewAs = requested && identity.isOperator ? requested : identity.actorId;
    res.json(getUndertakingDossier(db, req.params.id, viewAs));
  } catch (err) {
    handleError(res, err);
  }
});

// Network Operational Readiness Query
app.get('/api/network/readiness', (req, res) => {
  try {
    const identity = requireIdentity(req, res);
    if (!identity) return;
    const capability = req.query.capability ? String(req.query.capability) : undefined;
    const startDate = req.query.startDate ? String(req.query.startDate) : undefined;
    const endDate = req.query.endDate ? String(req.query.endDate) : undefined;
    res.json(queryNetworkReadiness(db, { capability, startDate, endDate }));
  } catch (err) {
    handleError(res, err);
  }
});

// Unified Transactional Governed Command Runtime
app.post('/api/commands/execute', (req, res) => {
  try {
    const identity = requireIdentity(req, res);
    if (!identity) return;
    const { command, payload, idempotencyKey } = req.body ?? {};
    if (!command) {
      throw new EngineError(400, 'MISSING_COMMAND', 'command is required.');
    }
    const result = executeCommand(db, {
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
app.post('/api/studio/validate', (req, res) => {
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

app.post('/api/studio/simulate', (req, res) => {
  try {
    const { workflowId, testActorId, artifactCount, sameSubmitterAsVerifier } = req.body ?? {};
    res.json(
      simulateWorkflow(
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
app.get('/api/claims/:id/vc-bundle', (req, res) => {
  try {
    const identity = requireIdentity(req, res);
    if (!identity) return;
    res.json(exportClaimVcBundle(db, req.params.id, identity.actorId));
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/vc/verify', (req, res) => {
  try {
    const { bundle } = req.body ?? {};
    if (!bundle || !bundle.credentialSubject || !bundle.proof) {
      throw new EngineError(400, 'INVALID_VC_BUNDLE', 'Provide a valid W3C VC 2.0 JSON-LD bundle.');
    }
    res.json(verifyBundleAgainstRegistry(db, bundle));
  } catch (err) {
    handleError(res, err);
  }
});

// Grounded Operational Graph Intelligence
app.post('/api/intelligence/query', (req, res) => {
  try {
    const identity = requireIdentity(req, res);
    if (!identity) return;
    const { query } = req.body ?? {};
    res.json(runIntelligenceQuery(db, identity.actorId, String(query || 'overview')));
  } catch (err) {
    handleError(res, err);
  }
});

// ---------------------------------------------------------------------------
// Public feed — the unlocked page. No session required: open work and visions
// are free for anyone. Nothing else is readable without a session.
// ---------------------------------------------------------------------------
app.get('/api/public/feed', (_req, res) => {
  try {
    const opportunities = db
      .prepare("SELECT * FROM work_opportunities WHERE status = 'open' ORDER BY created_at DESC LIMIT 12")
      .all() as any[];
    const ideas = db
      .prepare('SELECT * FROM commons_ideas ORDER BY created_at DESC LIMIT 12')
      .all() as any[];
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
app.get('/api/sbts', (req, res) => {
  try {
    const identity = requireIdentity(req, res);
    if (!identity) return;
    const tokens = getSbTsForActor(db, identity.actorId);
    res.json({ tokens, count: tokens.length });
  } catch (err) {
    handleError(res, err);
  }
});

// Mint an SBTS. Only an operator (human admin) may mint one: agents propose,
// humans decide. The issuer is the operator's session, recorded honestly.
app.post('/api/sbts/mint', (req, res) => {
  try {
    const identity = requireIdentity(req, res);
    if (!identity) return;
    if (!identity.isOperator) {
      throw new EngineError(403, 'AUTHORITY_DENIED', 'Only an operator may mint SBTS. Agents propose; humans decide.');
    }
    const { actorId, kind, title, evidenceHash } = req.body ?? {};
    if (!actorId || !kind || !title) {
      throw new EngineError(400, 'MISSING_FIELDS', 'actorId, kind and title are required.');
    }
    const token = mintSbt(db, {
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
app.delete('/api/sbts/:id', (req, res) => {
  try {
    const identity = requireIdentity(req, res);
    if (!identity) return;
    if (!identity.isOperator) {
      throw new EngineError(403, 'AUTHORITY_DENIED', 'Only an operator may revoke SBTS.');
    }
    const token = revokeSbt(db, req.params.id);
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
  app.listen(PORT, HOST, () => {
    console.log(`APT-LABS Productive Workspace Kernel listening on http://${HOST}:${PORT}`);
  });
}
