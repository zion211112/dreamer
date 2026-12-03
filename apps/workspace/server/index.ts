import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from './db.js';
import { seedIfEmpty } from './seed.js';
import { createPilotRouter } from './pilot/routes.js';
import { PilotService } from './pilot/service.js';
import { readCookie, SESSION_COOKIE } from './pilot/security.js';
import {
  EngineError,
  executeCommand,
  exportClaimVcBundle,
  getBootstrap,
  getUndertakingDossier,
  queryNetworkReadiness,
  runIntelligenceQuery,
  simulateWorkflow,
  validateWorkflowDefinition,
  verifyBundleAgainstRegistry,
} from './engine.js';

const db = getDb();
seedIfEmpty(db);

/**
 * One workspace, one identity. The kernel's rich demo records remain the data
 * surface; authority comes from an authenticated session, never from the query
 * string or request body. Accounts are pilot_persons rows linked to a kernel
 * actor through `kernel_actor_id`.
 */
const pilotAuth = new PilotService(db);

const app = express();
app.use(express.json({ limit: '5mb' }));
// Behind the Vercel edge the client address arrives in a forwarded header.
app.set('trust proxy', process.env.VERCEL ? 1 : false);

// Session and account endpoints (login, logout, session, password). The pilot
// domain endpoints remain available for the operational record; the workspace
// UI uses the existing kernel modules.
app.use('/api/pilot', createPilotRouter(db));

interface WorkspaceIdentity {
  personId: string;
  displayName: string;
  email: string;
  actorId: string;
  isOperator: boolean;
  csrfToken: string;
}

function resolveIdentity(req: express.Request): WorkspaceIdentity | null {
  const session = pilotAuth.resolveSession(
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
    // Read-only demo lens: an authenticated person may view another actor's
    // scoped perspective. Writes always use the session identity below.
    const requested = req.query.actorId ? String(req.query.actorId) : '';
    res.json(getBootstrap(db, requested || identity.actorId));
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
    res.json(getUndertakingDossier(db, req.params.id, requested || identity.actorId));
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

// Vercel imports this module as a request handler. Only the local and
// self-hosted runs bind a port.
if (!process.env.VERCEL) {
  const configuredPort = Number(process.env.PORT);
  const PORT = Number.isInteger(configuredPort) && configuredPort > 0 ? configuredPort : 3000;
  const HOST = process.env.HOST || '127.0.0.1';
  app.listen(PORT, HOST, () => {
    console.log(`APT-LABS Productive Workspace Kernel listening on http://${HOST}:${PORT}`);
  });
}
