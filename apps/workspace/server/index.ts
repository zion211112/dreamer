import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from './db.js';
import { seedIfEmpty } from './seed.js';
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

const app = express();
app.use(express.json({ limit: '5mb' }));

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

// Bootstrap scoped by active actor persona (server-enforced sovereignty)
app.get('/api/bootstrap', (req, res) => {
  try {
    const actorId = String(req.query.actorId || 'ACT-WANJIKU');
    res.json(getBootstrap(db, actorId));
  } catch (err) {
    handleError(res, err);
  }
});

// Undertaking Dossier
app.get('/api/undertakings/:id', (req, res) => {
  try {
    const actorId = String(req.query.actorId || 'ACT-WANJIKU');
    res.json(getUndertakingDossier(db, req.params.id, actorId));
  } catch (err) {
    handleError(res, err);
  }
});

// Network Operational Readiness Query
app.get('/api/network/readiness', (req, res) => {
  try {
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
    const { actorId, command, payload, idempotencyKey } = req.body ?? {};
    if (!actorId || !command) {
      throw new EngineError(400, 'MISSING_COMMAND', 'actorId and command are required.');
    }
    const result = executeCommand(db, { actorId, command, payload: payload ?? {}, idempotencyKey });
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
    const actorId = String(req.query.actorId || 'ACT-AMINA');
    res.json(exportClaimVcBundle(db, req.params.id, actorId));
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
    const { actorId, query } = req.body ?? {};
    res.json(runIntelligenceQuery(db, String(actorId || 'ACT-WANJIKU'), String(query || 'overview')));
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
  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`APT-LABS Productive Workspace Kernel listening on http://0.0.0.0:${PORT}`);
  });
}
