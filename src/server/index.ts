import express from 'express';
import { getDb } from './db.js';
import { seedWorkspace } from './seed-workspace.js';
import {
  getBootstrap,
  getUndertakingDossier,
  executeCommand,
  queryNetworkReadiness,
  validateWorkflowDefinition,
  simulateWorkflow,
  exportClaimVcBundle,
  verifyBundleAgainstRegistry,
  runIntelligenceQuery,
} from './engine.js';

const db = getDb();
seedWorkspace(db);

const app = express();
app.use(express.json({ limit: '5mb' }));

function handleError(res: express.Response, err: unknown) {
  if (err instanceof Error && 'code' in err && 'status' in err) {
    return res.status((err as any).status ?? 500).json({ error: err.message, code: (err as any).code });
  }
  console.error('[APT-LABS ENGINE ERROR]', err);
  return res.status(500).json({ error: err instanceof Error ? err.message : 'Internal engine error', code: 'INTERNAL_ERROR' });
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'apt-labs-workspace', timestamp: new Date().toISOString() });
});

app.get('/api/bootstrap', (req, res) => {
  try {
    const actorId = String(req.query.actorId || 'ACT-KEMOLY');
    res.json(getBootstrap(db, actorId));
  } catch (err) { handleError(res, err); }
});

app.get('/api/undertakings/:id', (req, res) => {
  try {
    const actorId = String(req.query.actorId || 'ACT-KEMOLY');
    res.json(getUndertakingDossier(db, req.params.id, actorId));
  } catch (err) { handleError(res, err); }
});

app.get('/api/network/readiness', (req, res) => {
  try {
    const capability = req.query.capability ? String(req.query.capability) : undefined;
    const startDate = req.query.startDate ? String(req.query.startDate) : undefined;
    const endDate = req.query.endDate ? String(req.query.endDate) : undefined;
    res.json(queryNetworkReadiness(db, { capability, startDate, endDate }));
  } catch (err) { handleError(res, err); }
});

app.post('/api/commands/execute', (req, res) => {
  try {
    const { actorId, command, payload, idempotencyKey } = req.body ?? {};
    if (!actorId || !command) throw new Error('actorId and command are required');
    const result = executeCommand(db, { actorId, command, payload: payload ?? {}, idempotencyKey });
    res.json({ ok: true, command, result });
  } catch (err) { handleError(res, err); }
});

app.post('/api/studio/validate', (req, res) => {
  try {
    const { stages, transitions, mandatoryEvidenceChecklist } = req.body ?? {};
    res.json(validateWorkflowDefinition({ stages: stages ?? [], transitions: transitions ?? [], mandatoryEvidenceChecklist: mandatoryEvidenceChecklist ?? [] }));
  } catch (err) { handleError(res, err); }
});

app.post('/api/studio/simulate', (req, res) => {
  try {
    const { workflowId, testActorId, artifactCount, sameSubmitterAsVerifier } = req.body ?? {};
    res.json(simulateWorkflow(db, String(workflowId), String(testActorId || 'ACT-KEMOLY'), Number(artifactCount ?? 3), Boolean(sameSubmitterAsVerifier)));
  } catch (err) { handleError(res, err); }
});

app.get('/api/claims/:id/vc-bundle', (req, res) => {
  try {
    const actorId = String(req.query.actorId || 'ACT-KEMOLY');
    res.json(exportClaimVcBundle(db, req.params.id, actorId));
  } catch (err) { handleError(res, err); }
});

app.post('/api/vc/verify', (req, res) => {
  try {
    const { bundle } = req.body ?? {};
    if (!bundle || !bundle.credentialSubject || !bundle.proof) throw new Error('Provide a valid W3C VC 2.0 JSON-LD bundle');
    res.json(verifyBundleAgainstRegistry(db, bundle));
  } catch (err) { handleError(res, err); }
});

app.post('/api/intelligence/query', (req, res) => {
  try {
    const { actorId, query } = req.body ?? {};
    res.json(runIntelligenceQuery(db, String(actorId || 'ACT-KEMOLY'), String(query || 'overview')));
  } catch (err) { handleError(res, err); }
});

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, '0.0.0.0', () => {
  console.log(`APT-LABS Productive Workspace Kernel listening on http://0.0.0.0:${PORT}`);
});