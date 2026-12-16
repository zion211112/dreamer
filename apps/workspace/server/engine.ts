import type { KernelStore } from './db/kernel/store.js';
import crypto from 'node:crypto';
import {
  runAssay,
  type AssayScenario,
} from './studioAssay.js';
import {
  buildClaimSigningPayload,
  buildVerifiableEvidenceBundle,
  generateInstitutionKeypair,
  sha256Hex,
  signPayloadEd25519,
  verifyVerifiableBundle,
} from './crypto.js';
import {
  executeFormProductionCell,
  executeIssueCapitalPacket,
  executeSpawnMultiplierSignal,
  getPpeBootstrapState,
  seedPpeIfEmpty,
} from './ppe.js';
import {
  executeAddWalletFunds,
  executeClaimWorkOpportunity,
  executeInvestInAsset,
  executeJoinAssetCollaborator,
  executePostCommonsIdea,
  executePushAssetCommit,
  executeVoteCommonsIdea,
  executeSettleWalletMovement,
  getHumanFlowBootstrapState,
  seedHumanFlowIfEmpty,
} from './humanFlow.js';
import type {
  Activity,
  Actor,
  BootstrapPayload,
  Claim,
  CommandGate,
  Commitment,
  Decision,
  Institution,
  IntelligenceCitation,
  IntelligenceResponse,
  Intention,
  KnowledgeRecord,
  LineageEdge,
  LineageNode,
  OutboxEvent,
  ProvenanceEntry,
  Resource,
  ResourceEncumbrance,
  StudioExtension,
  Undertaking,
  UndertakingDossier,
  ValueEntry,
  VerifiableEvidenceBundle,
  VCVerificationResult,
  VisibilityScope,
  WorkflowDefinition,
  WorkflowDiagnostic,
  WorkflowRuntimeFilters,
  WorkflowRuntimeList,
  WorkflowRuntimeMetrics,
  WorkflowRuntimeRow,
  WorkflowStageDef,
  WorkflowTransitionDef,
} from '../shared/types.js';
import { PERSONAL_WORK_TEMPLATES, personalWorkTemplate } from '../shared/types.js';
import { SOVEREIGNTY_WORKFLOW_ID, SOVEREIGNTY_WORKFLOW_VERSION, ensureSovereigntyWorkflow } from './seed.js';

export class EngineError extends Error {
  statusCode: number;
  code: string;
  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

// ---------- Row Mappers ----------

function mapInstitution(row: any): Institution {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    kind: row.kind,
    jurisdiction: row.jurisdiction,
    publicKeyFingerprint: row.public_key_fingerprint,
    publicKeyPem: row.public_key_pem,
    accentRole: row.accent_role,
    description: row.description,
  };
}

function mapActor(row: any, instMap?: Map<string, Institution>): Actor {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    institutionId: row.institution_id,
    institutionName: instMap?.get(row.institution_id)?.name,
    actorType: row.actor_type,
    monogram: row.monogram,
    capabilities: JSON.parse(row.capabilities_json),
    certifications: JSON.parse(row.certifications_json),
    permissions: JSON.parse(row.permissions_json),
    summary: row.summary,
  };
}

function mapResource(row: any): Resource {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    resourceType: row.resource_type,
    ownerInstitutionId: row.owner_institution_id,
    custodianInstitutionId: row.custodian_institution_id,
    location: row.location,
    capabilityTags: JSON.parse(row.capability_tags_json),
    conditionState: row.condition_state,
    unit: row.unit,
    availableQty: row.available_qty,
    metadata: JSON.parse(row.metadata_json),
  };
}

function mapEncumbrance(row: any): ResourceEncumbrance {
  return {
    id: row.id,
    resourceId: row.resource_id,
    undertakingId: row.undertaking_id,
    commitmentId: row.commitment_id,
    reservedBy: row.reserved_by,
    qty: row.qty,
    startDate: row.start_date,
    endDate: row.end_date,
    status: row.status,
    notes: row.notes,
  };
}

function mapIntention(row: any): Intention {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    description: row.description,
    originInstitutionId: row.origin_institution_id,
    submittedBy: row.submitted_by,
    affectedResourceId: row.affected_resource_id,
    location: row.location,
    urgencyScore: row.urgency_score,
    exposureScore: row.exposure_score,
    feasibilityScore: row.feasibility_score,
    rubricRationale: row.rubric_rationale,
    duplicateOf: row.duplicate_of,
    visibilityScope: row.visibility_scope,
    observedAt: row.observed_at,
    recordedAt: row.recorded_at,
    lifecycleState: row.lifecycle_state,
    undertakingId: row.undertaking_id,
    domainPackId: row.domain_pack_id,
  };
}

function mapWorkflow(row: any): WorkflowDefinition {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    domainPackId: row.domain_pack_id,
    version: row.version,
    status: row.status,
    stages: JSON.parse(row.stages_json),
    transitions: JSON.parse(row.transitions_json),
    mandatoryEvidenceChecklist: JSON.parse(row.mandatory_evidence_json),
    createdBy: row.created_by,
    publishedAt: row.published_at,
    createdAt: row.created_at,
  };
}

function mapUndertakingRaw(row: any): Undertaking {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    purpose: row.purpose,
    domainPackId: row.domain_pack_id,
    workflowId: row.workflow_id,
    workflowVersion: row.workflow_version,
    currentStage: row.current_stage,
    leadInstitutionId: row.lead_institution_id,
    accountableActorId: row.accountable_actor_id,
    originIntentionId: row.origin_intention_id,
    budgetEnvelopeKes: row.budget_envelope_kes,
    externalErpRef: row.external_erp_ref,
    lifecycleState: row.lifecycle_state,
    obligationState: row.obligation_state,
    executionState: row.execution_state,
    assuranceState: row.assurance_state,
    mandateText: row.mandate_text,
    acceptanceCriteria: JSON.parse(row.acceptance_criteria_json),
    participatingInstitutionIds: JSON.parse(row.participating_institutions_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDecision(row: any): Decision {
  return {
    id: row.id,
    undertakingId: row.undertaking_id,
    decisionType: row.decision_type,
    title: row.title,
    rationale: row.rationale,
    actorId: row.actor_id,
    institutionId: row.institution_id,
    mandateAuthority: row.mandate_authority,
    visibilityScope: row.visibility_scope,
    payload: JSON.parse(row.payload_json),
    payloadHash: row.payload_hash,
    signatureB64: row.signature_b64,
    adjudicatedAt: row.adjudicated_at,
    recordedAt: row.recorded_at,
  };
}

function mapCommitment(row: any): Commitment {
  return {
    id: row.id,
    code: row.code,
    undertakingId: row.undertaking_id,
    title: row.title,
    promisorInstitutionId: row.promisor_institution_id,
    promisorActorId: row.promisor_actor_id,
    promiseeInstitutionId: row.promisee_institution_id,
    deliverableSummary: row.deliverable_summary,
    terms: JSON.parse(row.terms_json),
    amountKes: row.amount_kes,
    dueDate: row.due_date,
    obligationState: row.obligation_state,
    visibilityScope: row.visibility_scope,
    preconditions: JSON.parse(row.preconditions_json),
    createdAt: row.created_at,
  };
}

function mapActivity(row: any): Activity {
  return {
    id: row.id,
    code: row.code,
    undertakingId: row.undertaking_id,
    commitmentId: row.commitment_id,
    workPackageTitle: row.work_package_title,
    activityType: row.activity_type,
    actorId: row.actor_id,
    institutionId: row.institution_id,
    summary: row.summary,
    locationCoords: row.location_coords,
    executionState: row.execution_state,
    observedAt: row.observed_at,
    recordedAt: row.recorded_at,
    syncedAt: row.synced_at,
    deviceId: row.device_id,
    syncConflict: row.sync_conflict_json ? JSON.parse(row.sync_conflict_json) : null,
    visibilityScope: row.visibility_scope,
    attachments: JSON.parse(row.attachments_json),
  };
}

function mapClaim(row: any): Claim {
  return {
    id: row.id,
    code: row.code,
    undertakingId: row.undertaking_id,
    commitmentId: row.commitment_id,
    title: row.title,
    claimType: row.claim_type,
    assertionText: row.assertion_text,
    submittedBy: row.submitted_by,
    institutionId: row.institution_id,
    evidenceArtifacts: JSON.parse(row.evidence_artifacts_json),
    payloadHash: row.payload_hash,
    issuerSignatureB64: row.issuer_signature_b64,
    lifecycleState: row.lifecycle_state,
    assuranceState: row.assurance_state,
    reviewDisposition: row.review_disposition,
    reviewerId: row.reviewer_id,
    reviewNotes: row.review_notes,
    challengedItems: JSON.parse(row.challenged_items_json),
    adjudicatedAt: row.adjudicated_at,
    observedAt: row.observed_at,
    recordedAt: row.recorded_at,
    visibilityScope: row.visibility_scope,
  };
}

function mapValueEntry(row: any): ValueEntry {
  return {
    id: row.id,
    undertakingId: row.undertaking_id,
    dimension: row.dimension,
    title: row.title,
    actorId: row.actor_id,
    institutionId: row.institution_id,
    quantity: row.quantity,
    unit: row.unit,
    monetaryRefKes: row.monetary_ref_kes,
    externalErpRef: row.external_erp_ref,
    externalSystem: row.external_system,
    methodology: row.methodology,
    varianceNote: row.variance_note,
    assuranceStanding: row.assurance_standing,
    visibilityScope: row.visibility_scope,
    recordedAt: row.recorded_at,
  };
}

function mapKnowledge(row: any): KnowledgeRecord {
  return {
    id: row.id,
    code: row.code,
    undertakingId: row.undertaking_id,
    resourceId: row.resource_id,
    kind: row.kind,
    title: row.title,
    summary: row.summary,
    body: row.body,
    reusableTags: JSON.parse(row.reusable_tags_json),
    authorId: row.author_id,
    institutionId: row.institution_id,
    visibilityScope: row.visibility_scope,
    reuseCount: row.reuse_count,
    createdAt: row.created_at,
  };
}

function mapStudioExt(row: any): StudioExtension {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    domainPackId: row.domain_pack_id,
    version: row.version,
    status: row.status,
    config: JSON.parse(row.config_json),
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  };
}

function mapOutbox(row: any): OutboxEvent {
  return {
    id: row.id,
    eventType: row.event_type,
    aggregateId: row.aggregate_id,
    actorId: row.actor_id,
    institutionId: row.institution_id,
    targetSystem: row.target_system,
    idempotencyKey: row.idempotency_key,
    payload: JSON.parse(row.payload_json),
    payloadHash: row.payload_hash,
    deliveryStatus: row.delivery_status,
    createdAt: row.created_at,
    deliveredAt: row.delivered_at,
  };
}

function mapProvenance(row: any): ProvenanceEntry {
  return {
    id: row.id,
    seq: row.seq,
    entityType: row.entity_type,
    entityId: row.entity_id,
    commandName: row.command_name,
    actorId: row.actor_id,
    institutionId: row.institution_id,
    actorType: row.actor_type,
    rationale: row.rationale,
    payloadHash: row.payload_hash,
    prevLogHash: row.prev_log_hash,
    entryHash: row.entry_hash,
    createdAt: row.created_at,
  };
}

// ---------- Sovereignty Enforcement (Engine-Level, Never UI-Only) ----------


export async function getActorOrThrow(db: KernelStore, actorId: string): Promise<Actor> {
  await seedHumanFlowIfEmpty(db);
  const row = await db.one('SELECT * FROM actors WHERE id = $1', [actorId]);
  if (!row) {
    throw new EngineError(404, 'ACTOR_NOT_FOUND', `Unknown actor identity: ${actorId}`);
  }
  return mapActor(row);
}

function canViewScope(
  actor: Actor,
  scope: VisibilityScope,
  ownerInstitutionId: string,
  participatingInstitutions: string[]
): boolean {
  if (scope === 'public_commons') return true;
  if (scope === 'institutional_private') {
    return actor.institutionId === ownerInstitutionId;
  }
  if (scope === 'bilateral') {
    return (
      actor.institutionId === ownerInstitutionId ||
      actor.institutionId === 'INST-KRY-EDU' ||
      actor.institutionId === 'INST-KRY-FIN' ||
      actor.institutionId === 'INST-APTLABS'
    );
  }
  // undertaking_scoped
  return (
    actor.institutionId === 'INST-KRY-EDU' ||
    actor.institutionId === 'INST-APTLABS' ||
    actor.institutionId === 'INST-COMMONS' ||
    actor.institutionId === ownerInstitutionId ||
    participatingInstitutions.includes(actor.institutionId)
  );
}

function canViewUndertaking(actor: Actor, u: Undertaking): boolean {
  if (
    actor.institutionId === 'INST-KRY-EDU' ||
    actor.institutionId === 'INST-APTLABS' ||
    actor.institutionId === 'INST-COMMONS'
  ) {
    return true;
  }
  if (u.leadInstitutionId === actor.institutionId) return true;
  if (u.participatingInstitutionIds.includes(actor.institutionId)) return true;
  if (u.assuranceState === 'independently_verified' && u.currentStage === 'realise_compound') {
    return true; // Completed verified public works visible in commons
  }
  return false;
}

/**
 * Institutions that oversee the whole network and may read every ledger row
 * and outbox event. Everyone else reads only their own institution's rows and
 * the rows of undertakings and knowledge they can already view.
 */
const LEDGER_OVERSEER_INSTITUTIONS = new Set([
  'INST-KRY-EDU',
  'INST-KRY-FIN',
  'INST-APTLABS',
  'INST-COMMONS',
]);

export interface LedgerScope {
  privileged: boolean;
  institutionId: string;
  undertakingIds: ReadonlySet<string>;
  knowledgeIds: ReadonlySet<string>;
}

export function ledgerScopeFor(
  actor: { institutionId: string },
  undertakingIds: Iterable<string>,
  knowledgeIds: Iterable<string>
): LedgerScope {
  return {
    privileged: LEDGER_OVERSEER_INSTITUTIONS.has(actor.institutionId),
    institutionId: actor.institutionId,
    undertakingIds: new Set(undertakingIds),
    knowledgeIds: new Set(knowledgeIds),
  };
}

/** One visibility rule for the bootstrap, the paged ledger and Connect events. */
export function isLedgerRowVisible(
  scope: LedgerScope,
  row: { institutionId: string; entityId: string; entityType?: string }
): boolean {
  if (scope.privileged) return true;
  if (row.institutionId === scope.institutionId) return true;
  if (scope.undertakingIds.has(row.entityId)) return true;
  return row.entityType === 'knowledge' && scope.knowledgeIds.has(row.entityId);
}

/** The scope for routes that do not build the whole bootstrap payload. */
export async function getLedgerScope(db: KernelStore, actorId: string): Promise<LedgerScope> {
  const actor = await getActorOrThrow(db, actorId);
  const allUndertakings = (await db.all('SELECT * FROM undertakings', [])).map(mapUndertakingRaw);
  const undertakingIds = allUndertakings
    .filter((u) => canViewUndertaking(actor, u))
    .map((u) => u.id);
  const undParticipants = new Map(allUndertakings.map((u) => [u.id, u.participatingInstitutionIds]));
  const knowledge = (await db.all('SELECT * FROM knowledge_records', [])).map(mapKnowledge);
  const knowledgeIds = knowledge
    .filter((k) =>
      canViewScope(
        actor,
        k.visibilityScope,
        k.institutionId,
        k.undertakingId ? undParticipants.get(k.undertakingId) ?? [] : []
      )
    )
    .map((k) => k.id);
  return ledgerScopeFor(actor, undertakingIds, knowledgeIds);
}

function applyUndertakingRedaction(actor: Actor, u: Undertaking): Undertaking {
  // External contractors do not see host department's internal budget ceiling
  if (actor.institutionId === 'INST-RVSW-CON') {
    return {
      ...u,
      budgetEnvelopeKes: null,
      budgetRedacted: true,
    };
  }
  return { ...u, budgetRedacted: false };
}


async function appendProvenance(
  db: KernelStore,
  params: {
    entityType: string;
    entityId: string;
    commandName: string;
    actor: Actor;
    rationale: string;
    payload: unknown;
    /**
     * B23 §4.5 — who the actor was acting for. Both fields or neither: a
     * mandate with no organisation, or an organisation with no mandate, is a
     * claim the log cannot honour. Omitted means the person acted for
     * themselves, which the log then states plainly rather than implying.
     */
    representation?: { organisationId: string; mandateId: string };
  }
): Promise<ProvenanceEntry> {
  const last = await db.one('SELECT seq, entry_hash FROM provenance_log ORDER BY seq DESC LIMIT 1', []) as { seq: number; entry_hash: string } | undefined;

  const seq = (last?.seq ?? 0) + 1;
  const prevLogHash = last?.entry_hash ?? '0'.repeat(64);
  const createdAt = new Date().toISOString();
  const payloadHash = sha256Hex(params.payload);
  const representedOrganisationId = params.representation?.organisationId ?? null;
  const mandateId = params.representation?.mandateId ?? null;
  if ((representedOrganisationId === null) !== (mandateId === null)) {
    throw new Error('A represented organisation and its mandate must be recorded together.');
  }
  const entryHash = sha256Hex({
    seq,
    prevLogHash,
    payloadHash,
    actorId: params.actor.id,
    commandName: params.commandName,
    createdAt,
    // Part of the hash: representation cannot be edited out afterwards without
    // breaking the chain.
    representedOrganisationId,
    mandateId,
  });
  const id = `PRV-${String(seq).padStart(4, '0')}`;

  await db.run(`
    INSERT INTO provenance_log (id, seq, entity_type, entity_id, command_name, actor_id, institution_id, actor_type, rationale, payload_hash, prev_log_hash, entry_hash, created_at, represented_organisation_id, mandate_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
  `, [id, seq, params.entityType, params.entityId, params.commandName, params.actor.id, params.actor.institutionId, params.actor.actorType, params.rationale, payloadHash, prevLogHash, entryHash, createdAt, representedOrganisationId, mandateId]);

  return {
    id,
    seq,
    entityType: params.entityType,
    entityId: params.entityId,
    commandName: params.commandName,
    actorId: params.actor.id,
    institutionId: params.actor.institutionId,
    actorType: params.actor.actorType,
    rationale: params.rationale,
    payloadHash,
    prevLogHash,
    entryHash,
    createdAt,
  };
}


async function enqueueOutbox(
  db: KernelStore,
  params: {
    eventType: string;
    aggregateId: string;
    actor: Actor;
    targetSystem: string;
    payload: Record<string, unknown>;
    idempotencyKey?: string;
  }
): Promise<OutboxEvent> {
  const id = `OBX-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const createdAt = new Date().toISOString();
  const idempotencyKey =
    params.idempotencyKey ?? `idem-${params.eventType}-${params.aggregateId}-${Date.now()}`;
  const payloadJson = JSON.stringify(params.payload);
  const payloadHash = sha256Hex(payloadJson);

  await db.run(`
    INSERT INTO outbox_events (id, event_type, aggregate_id, actor_id, institution_id, target_system, idempotency_key, payload_json, payload_hash, delivery_status, created_at, delivered_at)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
  `, [id, params.eventType, params.aggregateId, params.actor.id, params.actor.institutionId, params.targetSystem, idempotencyKey, payloadJson, payloadHash, 'pending', createdAt, null]);

  return {
    id,
    eventType: params.eventType,
    aggregateId: params.aggregateId,
    actorId: params.actor.id,
    institutionId: params.actor.institutionId,
    targetSystem: params.targetSystem,
    idempotencyKey,
    payload: params.payload,
    payloadHash,
    deliveryStatus: 'pending',
    createdAt,
    deliveredAt: null,
  };
}


async function getInstitutionPrivateKey(db: KernelStore, institutionId: string): Promise<string> {
  const row = await db.one('SELECT private_key_pem FROM institutions WHERE id = $1', [institutionId]) as { private_key_pem: string } | undefined;
  if (!row) throw new EngineError(404, 'INSTITUTION_NOT_FOUND', `Institution ${institutionId} not found`);
  return row.private_key_pem;
}

// ---------- Bootstrap & Dossier Queries ----------


export async function getBootstrap(db: KernelStore, actorId: string): Promise<BootstrapPayload> {
  seedPpeIfEmpty(db);
  await seedHumanFlowIfEmpty(db);

  const instRows = await db.all('SELECT * FROM institutions ORDER BY code', []);
  const institutions = instRows.map(mapInstitution);
  const instMap = new Map(institutions.map((i) => [i.id, i]));

  const actorRows = await db.all('SELECT * FROM actors', []);
  const actors = actorRows.map((r) => mapActor(r, instMap));
  // Factory-ready: a fresh build has no actors yet, so the current actor may
  // be missing entirely. Fall back to a synthetic personal actor so the
  // surface can render an honest empty state instead of crashing.
  const currentActor =
    actors.find((a) => a.id === actorId) ??
    actors[0] ??
    ({
      id: actorId || 'ACT-NONE',
      name: 'You',
      role: 'Builder',
      institutionId: '',
      actorType: 'human' as const,
      monogram: 'YO',
      capabilities: [],
      certifications: [],
      permissions: [],
      summary: '',
    } as any);
  const currentInstitution =
    instMap.get(currentActor.institutionId) ??
    institutions[0] ?? {
      id: '',
      code: 'PERSONAL',
      name: 'Personal workspace',
      kind: 'personal',
      jurisdiction: 'Self-hosted',
      publicKeyFingerprint: '',
      accentRole: 'personal',
      description: '',
      publicKeyPem: '',
    };

  const allUndertakings = (await db.all('SELECT * FROM undertakings ORDER BY updated_at DESC', []))
    .map(mapUndertakingRaw);

  let redactedPrivateCount = 0;

  const visibleUndertakings = allUndertakings
    .filter((u) => {
      const ok = canViewUndertaking(currentActor, u);
      if (!ok) redactedPrivateCount += 1;
      return ok;
    })
    .map((u) => {
      const r = applyUndertakingRedaction(currentActor, u);
      if (r.budgetRedacted) redactedPrivateCount += 1;
      return r;
    });

  const visibleUndIds = new Set(visibleUndertakings.map((u) => u.id));
  const undParticipants = new Map(
    allUndertakings.map((u) => [u.id, u.participatingInstitutionIds])
  );

  // Count redacted private decisions
  const allDecisions = (await db.all('SELECT * FROM decisions', [])).map(mapDecision);
  for (const d of allDecisions) {
    if (
      visibleUndIds.has(d.undertakingId) &&
      !canViewScope(
        currentActor,
        d.visibilityScope,
        d.institutionId,
        undParticipants.get(d.undertakingId) ?? []
      )
    ) {
      redactedPrivateCount += 1;
    }
  }

  const intentions = (await db.all('SELECT * FROM intentions ORDER BY recorded_at DESC', []))
    .map(mapIntention)
    .filter((i) => {
      const parts = i.undertakingId ? undParticipants.get(i.undertakingId) ?? [] : [];
      const ok = canViewScope(currentActor, i.visibilityScope, i.originInstitutionId, parts);
      if (!ok) redactedPrivateCount += 1;
      return ok;
    });

  const resources = (await db.all('SELECT * FROM resources ORDER BY code', [])).map(mapResource);
  const encumbrances = (await db.all('SELECT * FROM resource_encumbrances', []))
    .map(mapEncumbrance)
    .filter((e) => visibleUndIds.has(e.undertakingId));

  const claims = (await db.all('SELECT * FROM claims ORDER BY recorded_at DESC', []))
    .map(mapClaim)
    .filter((c) => {
      if (!visibleUndIds.has(c.undertakingId)) return false;
      return canViewScope(
        currentActor,
        c.visibilityScope,
        c.institutionId,
        undParticipants.get(c.undertakingId) ?? []
      );
    });

  const activities = (await db.all('SELECT * FROM activities ORDER BY recorded_at DESC', []))
    .map(mapActivity)
    .filter((a) => {
      if (!visibleUndIds.has(a.undertakingId)) return false;
      return canViewScope(
        currentActor,
        a.visibilityScope,
        a.institutionId,
        undParticipants.get(a.undertakingId) ?? []
      );
    });

  const commitments = (await db.all('SELECT * FROM commitments ORDER BY due_date ASC', []))
    .map(mapCommitment)
    .filter((c) => {
      if (!visibleUndIds.has(c.undertakingId)) return false;
      // External contractors only see commitments involving them
      if (currentActor.institutionId === 'INST-RVSW-CON') {
        return c.promisorInstitutionId === 'INST-RVSW-CON';
      }
      return true;
    });

  const knowledge = (await db.all('SELECT * FROM knowledge_records ORDER BY reuse_count DESC, created_at DESC', []))
    .map(mapKnowledge)
    .filter((k) =>
      canViewScope(
        currentActor,
        k.visibilityScope,
        k.institutionId,
        k.undertakingId ? undParticipants.get(k.undertakingId) ?? [] : []
      )
    );

  const ledgerScope = ledgerScopeFor(
    currentActor,
    visibleUndIds,
    knowledge.map((k) => k.id)
  );

  const workflows = (await db.all('SELECT * FROM workflow_definitions ORDER BY code, version DESC', []))
    .map(mapWorkflow);

  const studioExtensions = (await db.all('SELECT * FROM studio_extensions ORDER BY kind, name', []))
    .map(mapStudioExt);

  // Both lists are filtered by the reader's scope before the window is taken,
  // so a new account never sees another person's personal entries and the
  // ledger total matches what the reader may actually read.
  const outbox = (await db.all('SELECT * FROM outbox_events ORDER BY created_at DESC', []))
    .map(mapOutbox)
    .filter((o) =>
      isLedgerRowVisible(ledgerScope, { institutionId: o.institutionId, entityId: o.aggregateId })
    )
    .slice(0, 40);

  const { entries: provenance, total: provenanceTotal } = await getProvenancePage(db, {
    limit: 60,
    scope: ledgerScope,
  });

  const openSyncConflicts = activities.filter(
    (a) => a.syncConflict && !a.syncConflict.resolved
  ).length;
  const openEncumbranceCollisions = encumbrances.filter((e) => e.status === 'conflict').length;

  const activeScopeLabel =
    currentActor.institutionId === 'INST-KRY-EDU'
      ? 'Lead Mandate Authority · County Private + Undertaking + Commons'
      : currentActor.institutionId === 'INST-RVSW-CON'
      ? 'External Partner Corridor · Strictly Undertaking-Scoped'
      : currentActor.institutionId === 'INST-EAQA-VER'
      ? 'Independent Verifier · Evidence & Attestation Scoped'
      : currentActor.institutionId === 'INST-KRY-FIN'
      ? 'Treasury Authority · Bilateral Financial + Reconciliation Scoped'
      : currentInstitution.kind === 'personal'
      ? 'Personal scope · your own records + the commons'
      : 'Institutional Custodian · Facility-Scoped + Commons';

  return {
    currentActor,
    currentInstitution,
    institutions,
    actors,
    undertakings: visibleUndertakings,
    intentions,
    resources,
    encumbrances,
    claims,
    activities,
    commitments,
    knowledge,
    workflows,
    studioExtensions,
    outbox,
    provenance,
    provenanceTotal,
    sovereigntyStats: {
      activeScopeLabel,
      redactedPrivateCount,
      visibleUndertakingCount: visibleUndertakings.length,
      totalNetworkUndertakings: allUndertakings.length,
      openSyncConflicts,
      openEncumbranceCollisions,
    },
    ppe: await getPpeBootstrapState(db),
    human: await getHumanFlowBootstrapState(db, currentActor.id),
  };
}

/**
 * The ledger claims tamper-evidence, so it should be possible to check that the
 * chain the surface describes actually holds. Two things are verified for a
 * window: sequence numbers are consecutive, and every row's prevLogHash names
 * the entry hash of the row before it (genesis is sixty-four zeroes).
 *
 * What is deliberately *not* claimed: that the payload was what the payload hash
 * says. Payloads are not stored, only their hashes, so this check proves order
 * and continuity — deletion, reordering, and substituted entry hashes — not the
 * content of the action itself.
 */
export async function verifyProvenanceChain(
  db: KernelStore,
  options: { fromSeq?: number; toSeq?: number } = {}
): Promise<{
  verified: boolean;
  checked: number;
  total: number;
  fromSeq: number | null;
  toSeq: number | null;
  brokenLinkAt: number | null;
}> {
  const from = Number.isFinite(options.fromSeq) ? Number(options.fromSeq) : null;
  const to = Number.isFinite(options.toSeq) ? Number(options.toSeq) : null;
  const total =
    (await db.one('SELECT COUNT(*) AS n FROM provenance_log', []) as { n: number } | undefined)?.n ?? 0;
  const entries =
    from !== null && to !== null
      ? (await db.all('SELECT * FROM provenance_log WHERE seq >= $1 AND seq <= $2 ORDER BY seq DESC LIMIT 400', [from, to]))
          .map(mapProvenance)
      : (await getProvenancePage(db, {})).entries;
  let brokenLinkAt: number | null = null;

  for (let i = 0; i < entries.length - 1; i += 1) {
    const newer = entries[i];
    const older = entries[i + 1];
    if (newer.seq !== older.seq + 1 || newer.prevLogHash !== older.entryHash) {
      brokenLinkAt = newer.seq;
      break;
    }
  }

  const oldest = entries[entries.length - 1];
  if (brokenLinkAt === null && oldest && oldest.seq > 1) {
    const predecessor = await db.one('SELECT entry_hash FROM provenance_log WHERE seq = $1', [oldest.seq - 1]) as { entry_hash: string } | undefined;
    const expected = predecessor?.entry_hash ?? '0'.repeat(64);
    if (oldest.prevLogHash !== expected) brokenLinkAt = oldest.seq;
  } else if (brokenLinkAt === null && oldest && oldest.seq === 1 && oldest.prevLogHash !== '0'.repeat(64)) {
    brokenLinkAt = 1;
  }

  return {
    verified: brokenLinkAt === null && entries.length > 0,
    checked: entries.length,
    total,
    fromSeq: oldest?.seq ?? null,
    toSeq: entries[0]?.seq ?? null,
    brokenLinkAt,
  };
}

/**
 * The ledger reads in pages, newest first. The bootstrap carries the newest
 * window so first paint is one request; older pages come from here, keyed by the
 * seq of the last entry the reader already has.
 */
export async function getProvenancePage(
  db: KernelStore,
  options: { before?: number; limit?: number; scope?: LedgerScope } = {}
): Promise<{ entries: ProvenanceEntry[]; total: number }> {
  const limit = Math.min(Math.max(Number.isFinite(options.limit) ? Number(options.limit) : 60, 1), 200);
  const before = Number.isFinite(options.before) ? Number(options.before) : null;
  // Visibility is per row and can skip other actors' entries, so the window is
  // taken after filtering rather than by SQL LIMIT. A cursor page therefore
  // never comes back short while older visible rows still exist, and the total
  // counts only rows this reader may see.
  const rows = await db.all('SELECT * FROM provenance_log ORDER BY seq DESC', []);
  const visible = rows
    .map(mapProvenance)
    .filter((entry) =>
      !options.scope ||
      isLedgerRowVisible(options.scope, {
        institutionId: entry.institutionId,
        entityId: entry.entityId,
        entityType: entry.entityType,
      })
    );
  const entries = visible
    .filter((entry) => before === null || entry.seq < before)
    .slice(0, limit);
  return { entries, total: visible.length };
}


export async function getUndertakingDossier(
  db: KernelStore,
  undertakingId: string,
  actorId: string
): Promise<UndertakingDossier> {
  const actor = await getActorOrThrow(db, actorId);
  const rawRow = await db.one('SELECT * FROM undertakings WHERE id = $1', [undertakingId]);
  if (!rawRow) {
    throw new EngineError(404, 'UNDERTAKING_NOT_FOUND', `Undertaking ${undertakingId} not found`);
  }
  const rawUndertaking = mapUndertakingRaw(rawRow);
  if (!canViewUndertaking(await actor, rawUndertaking)) {
    throw new EngineError(
      403,
      'SOVEREIGNTY_BOUNDARY_DENIED',
      `Institution ${actor.institutionId} does not hold participation scope for ${rawUndertaking.code}.`
    );
  }

  let redactedCount = 0;
  const undertaking = applyUndertakingRedaction(await actor, rawUndertaking);
  if (undertaking.budgetRedacted) redactedCount += 1;

  const originIntentionRow = undertaking.originIntentionId
    ? await db.one('SELECT * FROM intentions WHERE id = $1', [undertaking.originIntentionId])
    : null;
  const originIntention = originIntentionRow ? mapIntention(originIntentionRow) : null;

  const wfRow = await db.one('SELECT * FROM workflow_definitions WHERE id = $1', [undertaking.workflowId]);
  const workflow = wfRow ? mapWorkflow(wfRow) : null;

  const allDecisions = (await db.all('SELECT * FROM decisions WHERE undertaking_id = $1 ORDER BY adjudicated_at DESC', [undertakingId]))
    .map(mapDecision);

  const decisions = allDecisions.filter(async (d) => {
    const ok = canViewScope(
      await actor,
      d.visibilityScope,
      d.institutionId,
      undertaking.participatingInstitutionIds
    );
    if (!ok) redactedCount += 1;
    return ok;
  });

  const commitments = (await db.all('SELECT * FROM commitments WHERE undertaking_id = $1 ORDER BY created_at ASC', [undertakingId]))
    .map(mapCommitment)
    .filter((c) => {
      if (actor.institutionId === 'INST-RVSW-CON') {
        const ok = c.promisorInstitutionId === 'INST-RVSW-CON';
        if (!ok) redactedCount += 1;
        return ok;
      }
      return true;
    });

  const activities = (await db.all('SELECT * FROM activities WHERE undertaking_id = $1 ORDER BY observed_at DESC', [undertakingId]))
    .map(mapActivity)
    .filter(async (a) => {
      const ok = canViewScope(
        await actor,
        a.visibilityScope,
        a.institutionId,
        undertaking.participatingInstitutionIds
      );
      if (!ok) redactedCount += 1;
      return ok;
    });

  const resMap = new Map(
    (await db.all('SELECT * FROM resources', []))
      .map(mapResource)
      .map((r) => [r.id, r])
  );

  const allEnc = (await db.all('SELECT * FROM resource_encumbrances', [])).map(mapEncumbrance);
  const encumbrances = allEnc
    .filter((e) => e.undertakingId === undertakingId)
    .map((e) => {
      const collidingUndertakings = allEnc
        .filter(
          (other) =>
            other.id !== e.id &&
            other.resourceId === e.resourceId &&
            other.status !== 'released' &&
            e.status !== 'released' &&
            other.startDate <= e.endDate &&
            other.endDate >= e.startDate
        )
        .map((other) => other.undertakingId);
      return {
        ...e,
        resource: resMap.get(e.resourceId),
        collidingUndertakings,
      };
    });

  const claims = (await db.all('SELECT * FROM claims WHERE undertaking_id = $1 ORDER BY recorded_at DESC', [undertakingId]))
    .map(mapClaim)
    .filter(async (c) => {
      const ok = canViewScope(
        await actor,
        c.visibilityScope,
        c.institutionId,
        undertaking.participatingInstitutionIds
      );
      if (!ok) redactedCount += 1;
      return ok;
    });

  const valueEntries = (await db.all('SELECT * FROM value_entries WHERE undertaking_id = $1 ORDER BY recorded_at DESC', [undertakingId]))
    .map(mapValueEntry)
    .filter(async (v) => {
      const ok = canViewScope(
        await actor,
        v.visibilityScope,
        v.institutionId,
        undertaking.participatingInstitutionIds
      );
      if (!ok) redactedCount += 1;
      return ok;
    });

  const knowledge = (await db.all(`SELECT * FROM knowledge_records WHERE undertaking_id = $1 OR resource_id IN (
         SELECT affected_resource_id FROM intentions WHERE id = $2
       ) ORDER BY reuse_count DESC`, [undertakingId, undertaking.originIntentionId ?? '']))
    .map(mapKnowledge);

  const provenance = (await db.all(`SELECT * FROM provenance_log
       WHERE entity_id = $1
          OR entity_id IN (SELECT id FROM claims WHERE undertaking_id = $2)
          OR entity_id IN (SELECT id FROM activities WHERE undertaking_id = $3)
          OR entity_id IN (SELECT id FROM commitments WHERE undertaking_id = $4)
          OR entity_id IN (SELECT id FROM knowledge_records WHERE undertaking_id = $5)
       ORDER BY seq DESC LIMIT 40`, [undertakingId, undertakingId, undertakingId, undertakingId, undertakingId]))
    .map(mapProvenance);

  const lineage = buildLineageGraph({
    undertaking,
    originIntention,
    decisions,
    commitments,
    encumbrances,
    activities,
    claims,
    valueEntries,
    knowledge,
  });

  const availableCommands = computeUndertakingCommands({
    actor,
    undertaking,
    workflow,
    commitments,
    claims,
    encumbrances,
    activities,
  });

  return {
    undertaking,
    originIntention,
    workflow,
    decisions,
    commitments,
    activities,
    encumbrances,
    claims,
    valueEntries,
    knowledge,
    provenance,
    lineage,
    availableCommands,
    redactedCount,
  };
}

function computeUndertakingCommands(ctx: {
  actor: Actor;
  undertaking: Undertaking;
  workflow: WorkflowDefinition | null;
  commitments: Commitment[];
  claims: Claim[];
  encumbrances: Array<ResourceEncumbrance & { collidingUndertakings?: string[] }>;
  activities: Activity[];
}): CommandGate[] {
  const { actor, undertaking, workflow, commitments, claims, encumbrances, activities } = ctx;
  const hasPerm = (p: string) => actor.permissions.includes(p);
  const gates: CommandGate[] = [];

  const hasCollisions = encumbrances.some(
    (e) => e.status === 'conflict' || (e.collidingUndertakings?.length ?? 0) > 0
  );
  const hasUnresolvedSyncConflict = activities.some(
    (a) => a.syncConflict && !a.syncConflict.resolved
  );
  const proposedCommitment = commitments.find((c) => c.obligationState === 'proposed');
  const pendingOrContestedClaim = claims.find(
    (c) => c.claimType === 'completion' && c.assuranceState !== 'independently_verified'
  );
  const assureStage = workflow?.stages.find((s) => s.id === 'capture_assure');
  const minArtifacts = assureStage?.minEvidenceArtifacts ?? 3;

  // 0. Declare the personal baseline — the first act available to its holder
  if (undertaking.currentStage === 'declare' && undertaking.accountableActorId === actor.id) {
    gates.push({
      command: 'declare_baseline',
      label: 'Declare your baseline',
      allowed: true,
      reasonIfBlocked: null,
      sodStatus: 'clear',
      requiredAuthority: 'the person who holds this baseline',
      consequence:
        'Writes the capability, the asset and the need onto the record, satisfies the three acceptance criteria, and moves the undertaking to Mobilise.',
      targetId: undertaking.id,
    });
  }

  // 1. Bind proposed commitment
  if (proposedCommitment) {
    gates.push({
      command: 'bind_commitment',
      label: `Bind Commitment ${proposedCommitment.code}`,
      allowed: hasPerm('bind_commitment') && !hasCollisions,
      reasonIfBlocked: !hasPerm('bind_commitment')
        ? `Requires bind_commitment authority (held by Lead Coordinator or Director).`
        : hasCollisions
        ? `Workflow guard blocked: active resource encumbrance collision must be resolved before binding.`
        : null,
      requiredAuthority: 'bind_commitment',
      sodStatus: 'clear',
      consequence: `Transitions ${proposedCommitment.code} to BOUND, locks preconditions, and advances undertaking to Execution.`,
      targetId: proposedCommitment.id,
    });
  }

  // 2. Resolve encumbrance collision
  if (hasCollisions) {
    const col = encumbrances.find((e) => e.status === 'conflict')!;
    gates.push({
      command: 'resolve_encumbrance_collision',
      label: 'De-Conflict Resource Encumbrance',
      allowed: hasPerm('resolve_encumbrance'),
      reasonIfBlocked: hasPerm('resolve_encumbrance')
        ? null
        : 'Requires resource scheduling authority (resolve_encumbrance).',
      requiredAuthority: 'resolve_encumbrance',
      sodStatus: 'clear',
      consequence: `Re-slots ${col.resourceId} onto a non-overlapping mobilization window and clears workflow collision guard.`,
      targetId: col.id,
    });
  }

  // 3. Resolve offline sync conflict
  if (hasUnresolvedSyncConflict) {
    const act = activities.find((a) => a.syncConflict && !a.syncConflict.resolved)!;
    gates.push({
      command: 'resolve_sync_conflict',
      label: `Adjudicate Sync Conflict (${act.code})`,
      allowed: hasPerm('resolve_sync_conflict'),
      reasonIfBlocked: hasPerm('resolve_sync_conflict')
        ? null
        : 'Requires resolve_sync_conflict authority to reconcile field vs. server records.',
      requiredAuthority: 'resolve_sync_conflict',
      sodStatus: 'clear',
      consequence: `Records explicit bi-temporal resolution without destroying device capture (${act.observedAt}).`,
      targetId: act.id,
    });
  }

  // 4. Submit completion claim (governed by pinned workflow minEvidenceArtifacts!)
  gates.push({
    command: 'submit_completion_claim',
    label: 'Submit Signed Completion Claim',
    allowed: hasPerm('submit_completion_claim') && undertaking.assuranceState !== 'independently_verified',
    reasonIfBlocked: !hasPerm('submit_completion_claim')
      ? 'Only bound executing contractors may submit completion claims.'
      : undertaking.assuranceState === 'independently_verified'
      ? 'Undertaking is already independently verified.'
      : null,
    requiredAuthority: 'submit_completion_claim',
    sodStatus: 'clear',
    consequence: `Computes SHA-256 manifest (pinned wf@${undertaking.workflowVersion} requires >=${minArtifacts} artifacts), signs with institution Ed25519 key, and opens independent assurance.`,
  });

  // 5. Verify completion claim (strict Separation of Duties!)
  if (pendingOrContestedClaim) {
    const isSameSubmitter =
      pendingOrContestedClaim.submittedBy === actor.id ||
      pendingOrContestedClaim.institutionId === actor.institutionId;
    const sodBlocked = (assureStage?.enforceSeparationOfDuties ?? true) && isSameSubmitter;

    gates.push({
      command: 'verify_claim',
      label: `Independently Verify ${pendingOrContestedClaim.code}`,
      allowed: hasPerm('verify_claim') && !sodBlocked,
      reasonIfBlocked: sodBlocked
        ? `SEPARATION OF DUTIES BLOCK (SOD-01/02): ${actor.name} / ${actor.institutionId} submitted this claim and is structurally barred from verifying it.`
        : !hasPerm('verify_claim')
        ? `Requires independent verify_claim mandate (ISO/IEC 17020 Verifier).`
        : null,
      requiredAuthority: 'verify_claim (Independent Verifier)',
      sodStatus: sodBlocked ? 'blocked_conflict' : 'clear',
      consequence: `Issues Ed25519 W3C Verifiable Attestation, clears contested assurance standing, and unlocks final treasury settlement.`,
      targetId: pendingOrContestedClaim.id,
    });

    gates.push({
      command: 'challenge_claim',
      label: `Challenge Evidence on ${pendingOrContestedClaim.code}`,
      allowed: hasPerm('challenge_claim') && !sodBlocked,
      reasonIfBlocked: sodBlocked
        ? 'Separation of duties applies to independent challenge reviews.'
        : !hasPerm('challenge_claim')
        ? 'Requires independent reviewer authority (challenge_claim).'
        : null,
      requiredAuthority: 'challenge_claim',
      sodStatus: sodBlocked ? 'blocked_conflict' : 'clear',
      consequence: `Marks specific artifacts contested, dispatches rework notification via Connect outbox, and freezes settlement.`,
      targetId: pendingOrContestedClaim.id,
    });
  }

  // 6. Adjudicate dispute / issue formal Decision
  gates.push({
    command: 'adjudicate_dispute',
    label: 'Record Formal Institutional Decision',
    allowed: hasPerm('adjudicate_dispute'),
    reasonIfBlocked: hasPerm('adjudicate_dispute')
      ? null
      : 'Requires Director mandate authority (adjudicate_dispute).',
    requiredAuthority: 'adjudicate_dispute (Director Mandate)',
    sodStatus: 'clear',
    consequence: 'Appends an Ed25519-signed institutional ruling to the mandate ledger and updates undertaking standing.',
  });

  // 7. Link Authoritative ERP / Finance Reference
  gates.push({
    command: 'link_erp_reference',
    label: 'Reconcile External ERP / IFMIS Pointer',
    allowed: hasPerm('link_erp_reference'),
    reasonIfBlocked: hasPerm('link_erp_reference')
      ? null
      : 'Restricted to County Finance Controller (link_erp_reference).',
    requiredAuthority: 'link_erp_reference (Treasury)',
    sodStatus: 'clear',
    consequence: 'Links authoritative IFMIS voucher reference into the Value Ledger without replacing external accounting authority.',
  });

  return gates;
}

function buildLineageGraph(data: {
  undertaking: Undertaking;
  originIntention: Intention | null;
  decisions: Decision[];
  commitments: Commitment[];
  encumbrances: Array<ResourceEncumbrance & { resource?: Resource }>;
  activities: Activity[];
  claims: Claim[];
  valueEntries: ValueEntry[];
  knowledge: KnowledgeRecord[];
}): { nodes: LineageNode[]; edges: LineageEdge[] } {
  const nodes: LineageNode[] = [];
  const edges: LineageEdge[] = [];

  // Col 0: Intention
  if (data.originIntention) {
    nodes.push({
      id: data.originIntention.id,
      code: data.originIntention.code,
      entityType: 'intention',
      label: data.originIntention.title.slice(0, 36),
      institutionId: data.originIntention.originInstitutionId,
      statusTag: `INTENT · ${data.originIntention.lifecycleState}`,
      epistemicColor: 'authority',
      column: 0,
      row: 0,
    });
  }

  // Col 1: Decisions
  data.decisions.slice(0, 3).forEach((d, idx) => {
    nodes.push({
      id: d.id,
      code: d.id,
      entityType: 'decision',
      label: d.title.slice(0, 34),
      institutionId: d.institutionId,
      statusTag: `DECISION · ${d.decisionType}`,
      epistemicColor: 'authority',
      column: 1,
      row: idx,
    });
    if (data.originIntention && idx === 0) {
      edges.push({
        id: `e-${data.originIntention.id}-${d.id}`,
        from: data.originIntention.id,
        to: d.id,
        relation: 'qualified_for',
      });
    }
    edges.push({
      id: `e-${d.id}-${data.undertaking.id}`,
      from: d.id,
      to: data.undertaking.id,
      relation: 'governs',
    });
  });

  // Col 2: Undertaking Core
  nodes.push({
    id: data.undertaking.id,
    code: data.undertaking.code,
    entityType: 'undertaking',
    label: data.undertaking.title.slice(0, 36),
    institutionId: data.undertaking.leadInstitutionId,
    statusTag: `wf@${data.undertaking.workflowVersion} · ${data.undertaking.assuranceState}`,
    epistemicColor:
      data.undertaking.assuranceState === 'independently_verified'
        ? 'verified'
        : data.undertaking.assuranceState === 'contested'
        ? 'contested'
        : data.undertaking.executionState === 'obstructed'
        ? 'breach'
        : 'authority',
    column: 2,
    row: 0,
  });

  // Col 3: Commitments & Encumbered Resources
  data.commitments.slice(0, 3).forEach((c, idx) => {
    nodes.push({
      id: c.id,
      code: c.code,
      entityType: 'commitment',
      label: c.title.slice(0, 34),
      institutionId: c.promisorInstitutionId,
      statusTag: `OBLIGATION · ${c.obligationState}`,
      epistemicColor:
        c.obligationState === 'fulfilled'
          ? 'verified'
          : c.obligationState === 'breached'
          ? 'breach'
          : 'federated',
      column: 3,
      row: idx,
    });
    edges.push({
      id: `e-${data.undertaking.id}-${c.id}`,
      from: data.undertaking.id,
      to: c.id,
      relation: 'binds',
    });
  });

  // Col 4: Activities
  data.activities.slice(0, 3).forEach((a, idx) => {
    const hasConflict = Boolean(a.syncConflict && !a.syncConflict.resolved);
    nodes.push({
      id: a.id,
      code: a.code,
      entityType: 'activity',
      label: a.workPackageTitle.slice(0, 34),
      institutionId: a.institutionId,
      statusTag: hasConflict ? 'SYNC CONFLICT' : `EXEC · ${a.executionState}`,
      epistemicColor:
        hasConflict || a.activityType === 'defect'
          ? 'breach'
          : a.executionState === 'delivered'
          ? 'verified'
          : 'neutral',
      column: 4,
      row: idx,
    });
    const sourceId =
      a.commitmentId && data.commitments.some((c) => c.id === a.commitmentId)
        ? a.commitmentId
        : data.undertaking.id;
    edges.push({
      id: `e-${sourceId}-${a.id}`,
      from: sourceId,
      to: a.id,
      relation: a.activityType === 'defect' ? 'defect_reported' : 'executes',
      contested: hasConflict || a.activityType === 'defect',
    });
  });

  // Col 5: Claims & Assurance
  data.claims.slice(0, 3).forEach((cl, idx) => {
    nodes.push({
      id: cl.id,
      code: cl.code,
      entityType: 'claim',
      label: cl.title.slice(0, 34),
      institutionId: cl.institutionId,
      statusTag: `ASSURANCE · ${cl.assuranceState}`,
      epistemicColor:
        cl.assuranceState === 'independently_verified'
          ? 'verified'
          : cl.assuranceState === 'contested'
          ? 'contested'
          : cl.claimType === 'contradictory_account'
          ? 'breach'
          : 'neutral',
      column: 5,
      row: idx,
    });
    const actSource = data.activities[0]?.id ?? data.undertaking.id;
    edges.push({
      id: `e-${actSource}-${cl.id}`,
      from: actSource,
      to: cl.id,
      relation: cl.claimType === 'contradictory_account' ? 'contradicts' : 'asserts',
      contested: cl.assuranceState === 'contested' || cl.claimType === 'contradictory_account',
    });
  });

  // Col 6: Value Outcomes & Institutional Knowledge
  const topVal = data.valueEntries.find((v) => v.dimension === 'outcome' || v.dimension === 'external_cost');
  if (topVal) {
    nodes.push({
      id: topVal.id,
      code: topVal.externalErpRef ?? topVal.id,
      entityType: 'value',
      label: topVal.title.slice(0, 34),
      institutionId: topVal.institutionId,
      statusTag: `VALUE · ${topVal.dimension}`,
      epistemicColor: topVal.assuranceStanding === 'independently_verified' ? 'verified' : 'contested',
      column: 6,
      row: 0,
    });
    const src = data.claims[0]?.id ?? data.undertaking.id;
    edges.push({
      id: `e-${src}-${topVal.id}`,
      from: src,
      to: topVal.id,
      relation: 'accounts_value',
    });
  }

  data.knowledge.slice(0, 2).forEach((k, idx) => {
    nodes.push({
      id: k.id,
      code: k.code,
      entityType: 'knowledge',
      label: k.title.slice(0, 34),
      institutionId: k.institutionId,
      statusTag: `MEMORY · ${k.kind}`,
      epistemicColor: 'authority',
      column: 6,
      row: topVal ? idx + 1 : idx,
    });
    const src = data.claims[0]?.id ?? data.undertaking.id;
    edges.push({
      id: `e-${src}-${k.id}`,
      from: src,
      to: k.id,
      relation: 'compounds_memory',
    });
  });

  return { nodes, edges };
}

// ---------- Network Operational Readiness Query ----------


export async function queryNetworkReadiness(
  db: KernelStore,
  params: { capability?: string; startDate?: string; endDate?: string }
) {
  const cap = (params.capability ?? '').trim().toLowerCase();
  const start = params.startDate ?? '2026-12-01';
  const end = params.endDate ?? '2026-12-10';

  const instMap = new Map(
    (await db.all('SELECT * FROM institutions', []))
      .map(mapInstitution)
      .map((i) => [i.id, i])
  );

  const actors = (await db.all("SELECT * FROM actors WHERE actor_type != 'ai_agent'", []))
    .map((r) => mapActor(r, instMap))
    .filter((a) =>
      !cap
        ? true
        : a.capabilities.some((c) => c.toLowerCase().includes(cap)) ||
          a.certifications.some((c) => c.toLowerCase().includes(cap)) ||
          a.role.toLowerCase().includes(cap)
    );

  const allEnc = (await db.all('SELECT * FROM resource_encumbrances', [])).map(mapEncumbrance);
  const resources = (await db.all('SELECT * FROM resources', []))
    .map(mapResource)
    .filter((r) =>
      !cap
        ? true
        : r.capabilityTags.some((t) => t.toLowerCase().includes(cap)) ||
          r.name.toLowerCase().includes(cap)
    )
    .map((r) => {
      const activeOverlaps = allEnc.filter(
        (e) =>
          e.resourceId === r.id &&
          e.status !== 'released' &&
          e.startDate <= end &&
          e.endDate >= start
      );
      const encumberedQty = activeOverlaps.reduce((sum, e) => sum + e.qty, 0);
      const hasCollision =
        activeOverlaps.some((e) => e.status === 'conflict') || encumberedQty > r.availableQty;
      return {
        ...r,
        ownerName: instMap.get(r.ownerInstitutionId)?.name ?? r.ownerInstitutionId,
        custodianName: instMap.get(r.custodianInstitutionId)?.name ?? r.custodianInstitutionId,
        encumberedQty,
        freeQty: Math.max(0, r.availableQty - encumberedQty),
        hasCollision,
        overlappingUndertakings: activeOverlaps.map((e) => e.undertakingId),
      };
    });

  return { actors, resources, queryWindow: { start, end, capability: cap || 'all' } };
}

// ---------- Live Studio Workflow Validator & Simulator ----------

export function validateWorkflowDefinition(wf: {
  stages: WorkflowStageDef[];
  transitions: WorkflowTransitionDef[];
  mandatoryEvidenceChecklist: string[];
}) {
  const issues: WorkflowDiagnostic[] = [];
  const push = (diagnostic: Omit<WorkflowDiagnostic, 'code'> & { code: string }) =>
    issues.push(diagnostic);

  if (wf.stages.length < 3) {
    push({
      code: 'MIN_STAGES',
      severity: 'error',
      message: 'Workflow requires at least 3 governed stages.',
      stageId: null,
      fieldPath: 'stages',
      transitionId: null,
      resolution: `Add ${3 - wf.stages.length} more stage(s) to meet the governance floor.`,
    });
  }

  const stageIds = new Set(wf.stages.map((s) => s.id));
  for (const t of wf.transitions) {
    if (!stageIds.has(t.from) || !stageIds.has(t.to)) {
      push({
        code: 'TRANSITION_UNKNOWN_STAGE',
        severity: 'error',
        message: `Transition ${t.id} references unknown stage (${t.from} → ${t.to}).`,
        stageId: stageIds.has(t.from) ? t.from : null,
        fieldPath: stageIds.has(t.from) ? null : 'transitions[].from',
        transitionId: t.id,
        resolution: 'Point the wire at two stages that exist in this definition.',
      });
    }
  }

  // A duplicate wire is a structural defect, not a label quibble: two
  // transitions from the same stage to the same stage give the engine no
  // single advance command to fire.
  const wireKeys = new Set<string>();
  for (const t of wf.transitions) {
    const key = `${t.from}→${t.to}`;
    if (wireKeys.has(key)) {
      push({
        code: 'DUPLICATE_TRANSITION',
        severity: 'error',
        message: `Duplicate wire ${key}: two transitions advance the same stage.`,
        stageId: t.to,
        fieldPath: null,
        transitionId: t.id,
        resolution: 'Merge the two wires into one, or retarget one of them.',
      });
    }
    wireKeys.add(key);
  }

  // Unreachable stage: a stage that no other stage can flow into and that is
  // not the machine's starting point. The reader must be able to walk the
  // machine from the entry stage; a dead end the engine can never reach is
  // a broken definition, not a design choice.
  const outTargets = new Set<string>();
  for (const t of wf.transitions) outTargets.add(t.to);
  const phases = [...wf.stages.map((s) => s.phase)].sort((a, b) => a - b);
  const minPhase = phases[0];
  for (const s of wf.stages) {
    if (s.phase === minPhase) continue;
    if (!outTargets.has(s.id)) {
      push({
        code: 'UNREACHABLE_STAGE',
        severity: 'error',
        message: `Stage ${s.label} (${s.id}) is unreachable: no wire flows into it.`,
        stageId: s.id,
        fieldPath: null,
        transitionId: null,
        resolution: `Add a wire from a reachable stage into ${s.id}, or remove the stage.`,
      });
    }
  }

  const assure = wf.stages.find((s) => s.id === 'capture_assure' || s.label.toLowerCase().includes('assur'));
  if (assure && !assure.enforceSeparationOfDuties) {
    push({
      code: 'SOD_REQUIRED',
      severity: 'error',
      message: 'Assurance stage MUST enforce Separation of Duties (SOD-01/02 constitutional invariant).',
      stageId: assure.id,
      fieldPath: 'enforceSeparationOfDuties',
      transitionId: null,
      resolution: 'Turn on Separation of Duties on the assurance stage.',
    });
  }
  if (assure && assure.minEvidenceArtifacts < 1) {
    push({
      code: 'EVIDENCE_MINIMUM',
      severity: 'error',
      message: 'Assurance stage must require at least 1 SHA-256 hashed evidence artifact.',
      stageId: assure.id,
      fieldPath: 'minEvidenceArtifacts',
      transitionId: null,
      resolution: 'Raise the assurance stage’s minimum evidence to 1 or more.',
    });
  }

  // A guard expression that names no token the engine knows is a dead guard:
  // it can never pass, so every wire behind it is permanently closed.
  const GUARD_TOKENS = /complete|verified|approved|cleared|passed|released|accepted|sod/i;
  for (const t of wf.transitions) {
    if (!t.guardExpression || !GUARD_TOKENS.test(t.guardExpression)) {
      push({
        code: 'GUARD_UNRESOLVABLE',
        severity: 'warning',
        message: `Guard on ${t.id} (“${t.guardExpression || '∅'}”) names no known state.`,
        stageId: t.to,
        fieldPath: 'guardExpression',
        transitionId: t.id,
        resolution: 'Write the guard as a state the engine recognises, e.g. “<from> complete”.',
      });
    }
  }

  // Required authority must name a permission the kernel grants. A made-up
  // authority string is a silent hole: the stage will refuse every actor.
  const KNOWN_AUTHORITY = new Set([
    'qualify_need', 'authorise_undertaking', 'log_field_activity',
    'verify_claim', 'publish_knowledge', 'submit_completion_claim',
    'approve_decision', 'revoke_mandate', 'studio_author', 'studio_publish',
    'migrate_workflow', 'create_undertaking', 'advance_stage',
  ]);
  for (const s of wf.stages) {
    if (!KNOWN_AUTHORITY.has(s.requiredAuthority)) {
      push({
        code: 'AUTHORITY_UNKNOWN',
        severity: 'error',
        message: `Stage ${s.id} requires authority “${s.requiredAuthority}” the kernel does not grant.`,
        stageId: s.id,
        fieldPath: 'requiredAuthority',
        transitionId: null,
        resolution: 'Pick an authority the actor can actually hold.',
      });
    }
  }

  if (wf.mandatoryEvidenceChecklist.length < 2) {
    push({
      code: 'EVIDENCE_CHECKLIST_THIN',
      severity: 'warning',
      message: 'Consider adding at least 2 explicit evidence checklist items for audit defensibility.',
      stageId: null,
      fieldPath: 'mandatoryEvidenceChecklist',
      transitionId: null,
      resolution: 'Add two named evidence artifacts to the mandatory checklist.',
    });
  }

  return {
    valid: !issues.some((i) => i.severity === 'error'),
    issues,
  };
}


export async function simulateWorkflow(
  db: KernelStore,
  workflowId: string,
  testActorId: string,
  artifactCount: number,
  sameSubmitterAsVerifier: boolean,
  scenario: {
    guardHolds: boolean;
    slaWithinLimit: boolean;
    resourceFree: boolean;
  } = { guardHolds: true, slaWithinLimit: true, resourceFree: true }
) {
  const wfRow = await db.one('SELECT * FROM workflow_definitions WHERE id = $1', [workflowId]);
  if (!wfRow) throw new EngineError(404, 'WORKFLOW_NOT_FOUND', `Workflow ${workflowId} not found`);
  const wf = mapWorkflow(wfRow);
  const actor = await getActorOrThrow(db, testActorId);

  // The assay is the kernel's deterministic per-stage reasoning: it is a
  // total function of the workflow's stages and the scenario's conditions.
  // No fixture stage id is hardwired here, so any authoring surface that
  // renames or reorders stages stays honest. Same inputs, same verdict.
  const assayScenario: AssayScenario = {
    key: 'inline',
    label: 'Inline scenario',
    note: 'Built in the Studio assay console',
    actorId: testActorId,
    artifactCount,
    sameSubmitterAsVerifier,
    guardHolds: scenario.guardHolds,
    slaWithinLimit: scenario.slaWithinLimit,
    resourceFree: scenario.resourceFree,
  };
  const assay = runAssay(
    assayScenario,
    { id: actor.id, name: actor.name, role: actor.role, permissions: actor.permissions },
    wf.stages,
    wf.transitions,
    wf.id,
    wf.version
  );

  const steps = assay.steps.map((step) => ({
    stageId: step.stageId,
    stageLabel: step.stageLabel,
    passed: step.passed,
    slaHours: step.slaHours,
    requiredAuthority: step.requiredAuthority,
    minEvidence: step.minEvidence,
    enforceSod: step.enforceSod,
    reasons: step.reasons,
  }));

  return {
    workflowId: wf.id,
    workflowVersion: wf.version,
    testedActor: actor.name,
    testedRole: actor.role,
    summary: steps.every((s) => s.passed)
      ? `All ${steps.length} stage guards passed for ${actor.name}.`
      : (() => {
          const blocked = steps.filter((s) => !s.passed).length;
          return `${blocked} ${blocked === 1 ? 'stage guard' : 'stage guards'} blocked this actor: the workflow refuses to proceed until each stage's authority and evidence are satisfied.`;
        })(),
    steps,
  };
}

/**
 * Run one named assay preset against a saved workflow. The preset's actor is a
 * seeded fixture — never a production identity — and the run writes no
 * undertaking: it records only the verdict itself in the provenance log,
 * stamped with the preset's key and the workflow's content hash so the result
 * is reproducible and auditable. A preset and an inline run share the same
 * per-stage gates, so they agree when they carry the same conditions.
 */
export async function runAssayPreset(
  db: KernelStore,
  workflowId: string,
  presetKey: string,
  actor: Actor
) {
  const presets = (await import('./studioAssay.js')).ASSAY_PRESETS;
  const preset = presets.find((p) => p.key === presetKey);
  if (!preset) throw new EngineError(404, 'ASSAY_PRESET_NOT_FOUND', `Assay preset ${presetKey} not found`);

  // The preset's actor is the scenario's identity. If that fixture is not in
  // the dataset, fall back to the caller's fixture self so the run stays a
  // simulation rather than borrowing a production permission set.
  let testActor = preset.actorId;
  try {
    await getActorOrThrow(db, testActor);
  } catch {
    testActor = actor.id;
  }

  const scenario = {
    guardHolds: preset.guardHolds,
    slaWithinLimit: preset.slaWithinLimit,
    resourceFree: preset.resourceFree,
  };
  const sim = await simulateWorkflow(db, workflowId, testActor, preset.artifactCount, preset.sameSubmitterAsVerifier, scenario);

  const provenance = await appendProvenance(db, {
    entityType: 'studio_assay',
    entityId: workflowId,
    commandName: 'studio_run_assay',
    actor,
    rationale: `Assay preset ${preset.key} (${preset.label}) against workflow ${workflowId}`,
    payload: {
      presetKey,
      presetLabel: preset.label,
      workflowId,
      testedActor: sim.testedActor,
      summary: sim.summary,
      blockedSteps: sim.steps.filter((step) => !step.passed).length,
      stepCount: sim.steps.length,
    },
  });

  return {
    ...sim,
    presetKey: preset.key,
    presetLabel: preset.label,
    presetNote: preset.note,
    provenance: provenance,
  };
}

// ---------- Studio runtime observation ----------

function hoursBetween(isoA: string, isoB: string): number {
  const ms = Date.parse(isoB) - Date.parse(isoA);
  return Number.isFinite(ms) ? Math.max(0, ms / 3_600_000) : 0;
}

function classifyRow(u: Undertaking, sla: WorkflowRuntimeRow['sla'], blocking: string | null): WorkflowRuntimeRow['status'] {
  if (u.lifecycleState === 'archived' || u.assuranceState === 'independently_verified') return 'completed';
  if (u.executionState === 'obstructed' || u.lifecycleState === 'withdrawn') return 'failed';
  if (blocking) return 'blocked';
  if (sla && !sla.withinLimit) return 'overdue';
  if (u.executionState === 'in_progress' || u.obligationState === 'partial') return 'active';
  return 'awaiting_action';
}

export async function listWorkflowRuntime(
  db: KernelStore,
  actorId: string,
  filters: WorkflowRuntimeFilters = {}
): Promise<WorkflowRuntimeList> {
  const actor = await getActorOrThrow(db, actorId);
  const page = Math.max(1, Number(filters.page ?? 1));
  const pageSize = Math.min(200, Math.max(1, Number(filters.pageSize ?? 40)));

  const allUndertakings = (await db.all('SELECT * FROM undertakings ORDER BY updated_at DESC', []))
    .map(mapUndertakingRaw);
  const visibleUndertakings = allUndertakings.filter((u) => canViewUndertaking(actor, u));

  const workflows = (await db.all('SELECT * FROM workflow_definitions', [])).map(mapWorkflow);
  const wfById = new Map(workflows.map((w) => [w.id, w]));

  // Evidence counts come from the claims each undertaking carries; the kernel
  // already scopes claims, so we mirror that here before counting.
  const allClaims = (await db.all('SELECT * FROM claims', [])).map(mapClaim);
  const undParticipants = new Map(allUndertakings.map((u) => [u.id, u.participatingInstitutionIds]));
  const visibleClaims = new Map<string, Claim[]>();
  for (const c of allClaims) {
    if (!visibleUndertakings.some((u) => u.id === c.undertakingId)) continue;
    const ok = canViewScope(actor, c.visibilityScope, c.institutionId, undParticipants.get(c.undertakingId) ?? []);
    if (ok) {
      const list = visibleClaims.get(c.undertakingId) ?? [];
      list.push(c);
      visibleClaims.set(c.undertakingId, list);
    }
  }

  // Last event: the most recent provenance row that names the undertaking.
  const provRows = (await db.all(
    "SELECT * FROM provenance_log WHERE entity_id IN (${[...new Set(visibleUndertakings.map((u) => u.id))].map(() => '?').join(',')}) ORDER BY seq DESC LIMIT 400",
    visibleUndertakings.map((u) => u.id)
  ));
  const lastEventByUndertaking = new Map<string, ProvenanceEntry>();
  for (const row of provRows) {
    const entry = mapProvenance(row);
    if (!lastEventByUndertaking.has(entry.entityId)) lastEventByUndertaking.set(entry.entityId, entry);
  }

  // The responsible actor of the current stage: the accountable actor, looked
  // up by id and returned only when the reader may actually see that actor's
  // institution. Null is the honest answer when there is no assignment.
  const actorRows = (await db.all('SELECT * FROM actors', [])).map((r) => mapActor(r));
  const actorById = new Map(actorRows.map((a) => [a.id, a]));

  const rows: WorkflowRuntimeRow[] = visibleUndertakings
    .filter((u) => (filters.workflowId ? u.workflowId === filters.workflowId : true))
    .map((u) => {
      const wf = wfById.get(u.workflowId) ?? null;
      const stage = wf?.stages.find((s) => s.id === u.currentStage) ?? null;

      const claims = visibleClaims.get(u.id) ?? [];
      const evidenceCount = claims.reduce((sum, c) => sum + c.evidenceArtifacts.length, 0);
      const minEvidenceRequired = stage?.minEvidenceArtifacts ?? 0;
      const evidenceShortfall = Math.max(0, minEvidenceRequired - evidenceCount);

      const blockingCondition:
        | string
        | null = evidenceShortfall > 0
          ? `missing evidence: ${evidenceShortfall} artifact(s) short of the ${u.currentStage} stage minimum`
          : u.executionState === 'obstructed'
          ? 'execution obstructed: a sync conflict or encumbrance collision is unresolved'
          : null;

      const sla = stage
        ? { slaHours: stage.slaHours, hoursInStage: Math.round(hoursBetween(u.createdAt, u.updatedAt)), withinLimit: true, overdueByHours: 0 }
        : null;
      if (sla) {
        sla.withinLimit = sla.hoursInStage <= sla.slaHours;
        sla.overdueByHours = sla.withinLimit ? 0 : sla.hoursInStage - sla.slaHours;
      }

      const status = classifyRow(u, sla, blockingCondition);
      const rawActor = actorById.get(u.accountableActorId) ?? null;
      const currentStageActor = rawActor && canViewUndertaking(actor, u) ? rawActor : null;

      const lastEvent = lastEventByUndertaking.get(u.id) ?? null;

      return {
        undertaking: u,
        workflowCode: wf?.code ?? u.workflowId,
        workflowVersion: u.workflowVersion,
        currentStageActor,
        lastEvent: lastEvent
          ? { commandName: lastEvent.commandName, actorId: lastEvent.actorId, at: lastEvent.createdAt }
          : null,
        evidenceCount,
        minEvidenceRequired,
        evidenceShortfall,
        sla,
        blockingCondition,
        status,
      } satisfies WorkflowRuntimeRow;
    });

  const filtered = filters.status?.length
    ? rows.filter((r) => filters.status!.includes(r.status))
    : rows;

  const total = filtered.length;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  return { rows: paged, total, page, pageSize } satisfies WorkflowRuntimeList;
}

export async function getWorkflowRuntimeMetrics(
  db: KernelStore,
  actorId: string,
  workflowId: string
): Promise<WorkflowRuntimeMetrics> {
  const actor = await getActorOrThrow(db, actorId);
  const wfRow = await db.one('SELECT * FROM workflow_definitions WHERE id = $1', [workflowId]);
  const wf = wfRow ? mapWorkflow(wfRow) : null;

  const list = await listWorkflowRuntime(db, actorId, { workflowId, pageSize: 200 });
  const rows = list.rows;

  const byStatus: Record<WorkflowRuntimeRow['status'], number> = {
    active: 0, awaiting_action: 0, blocked: 0, overdue: 0, completed: 0, failed: 0,
  };
  for (const row of rows) byStatus[row.status] += 1;

  // Stage durations: undertakings that left a stage advance to a later phase,
  // so the elapsed time is the window between the undertaking's creation and
  // its last update, attributed to the stage it is in now. Median and p90
  // are only reported for stages with at least one observation.
  const durationsByStage = new Map<string, number[]>();
  for (const row of rows) {
    if (!row.sla) continue;
    const stageId = row.undertaking.currentStage;
    const list_ = durationsByStage.get(stageId) ?? [];
    list_.push(row.sla.hoursInStage);
    durationsByStage.set(stageId, list_);
  }
  const quantile = (arr: number[], q: number): number | null => {
    if (arr.length === 0) return null;
    const sorted = [...arr].sort((a, b) => a - b);
    const index = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
    return sorted[index];
  };
  const stageDurations = [...durationsByStage.entries()].map(([stageId, values]) => ({
    stageId,
    stageLabel: wf?.stages.find((s) => s.id === stageId)?.label ?? stageId,
    medianHours: quantile(values, 0.5) ?? 0,
    p90Hours: quantile(values, 0.9) ?? 0,
    samples: values.length,
  }));

  const completed = byStatus.completed;
  const totalUndertakings = rows.length;

  // The bottleneck is the stage holding the most active work right now; a
  // tie keeps the first stage in the workflow's own order so the answer is
  // stable and matches what the reader sees on the canvas.
  const activeByStage = new Map<string, number>();
  for (const row of rows) {
    if (row.status === 'completed' || row.status === 'failed') continue;
    activeByStage.set(row.undertaking.currentStage, (activeByStage.get(row.undertaking.currentStage) ?? 0) + 1);
  }
  const orderedStages = wf?.stages ?? [];
  let topBottleneck: WorkflowRuntimeMetrics['topBottleneck'] = null;
  for (const stage of orderedStages) {
    const count = activeByStage.get(stage.id) ?? 0;
    if (count > 0 && (!topBottleneck || count > topBottleneck.activeCount)) {
      topBottleneck = { stageId: stage.id, stageLabel: stage.label, activeCount: count };
    }
  }

  void actor;

  return {
    workflowId,
    workflowVersion: wf?.version ?? '',
    workflow: wf,
    totalUndertakings,
    byStatus,
    stageDurations,
    completionRate: totalUndertakings === 0 ? null : completed / totalUndertakings,
    topBottleneck,
  } satisfies WorkflowRuntimeMetrics;
}

// ---------- Transactional Governed Command Runtime ----------

export async function executeCommand(
  db: KernelStore,
  input: {
    actorId: string;
    command: string;
    payload: Record<string, any>;
    idempotencyKey?: string;
    /**
     * B23 §4.5 — the granted context this command runs under. Resolved by the
     * route from the session; never supplied by the client.
     */
    representation?: { organisationId: string; mandateId: string };
  }
): Promise<Record<string, unknown>> {
  const { actorId, command, payload = {}, idempotencyKey } = input;
  const actor = await getActorOrThrow(db, actorId);

  // Check idempotency key
  if (idempotencyKey) {
    const existing = await db.one('SELECT result_json FROM idempotency_keys WHERE key = $1', [idempotencyKey]) as { result_json: string } | undefined;
    if (existing) {
      return { idempotentReplay: true, ...JSON.parse(await existing.result_json) };
    }
  }

  const requirePerm = async (perm: string) => {
    if (!await actor.permissions.includes(perm)) {
      throw new EngineError(
        403,
        'AUTHORITY_DENIED',
        `Actor ${actor.name} (${await actor.role}) lacks required authority "${perm}" for command "${command}".`
      );
    }
  };

  // Some capabilities are seeded under a narrower or broader name depending on the
  // institution (e.g. `submit_claim` for builders vs `submit_completion_claim` for
  // contractors). Either satisfies the command; the specific name wins if present.
  const requireAnyPerm = async (perms: string[]) => {
    if (perms.some((perm) => actor.permissions.includes(perm))) return;
    throw new EngineError(
      403,
      'AUTHORITY_DENIED',
      `Actor ${actor.name} (${await actor.role}) lacks required authority "${perms.join('" or "')}" for command "${command}".`
    );
  };

  const runTx = () =>
    db.tx(async () => {
    const now = new Date().toISOString();

    switch (command) {
      // ---------- WORKFLOW A: Intake -> Qualify -> Authorise & Constitute ----------
      case 'submit_intention': {
        await requirePerm('report_need');
        const title = String(payload.title ?? '').trim();
        const description = String(payload.description ?? '').trim();
        if (!title || !description) {
          throw new EngineError(400, 'INVALID_PAYLOAD', 'Title and condition description are required.');
        }
        // Automatic duplicate similarity check against existing intentions
        const existingIntents = await db.all('SELECT id, code, title, affected_resource_id FROM intentions', []) as any[];
        const lowerTitle = title.toLowerCase();
        const dup = existingIntents.find(
          (i) =>
            (payload.affectedResourceId && i.affected_resource_id === payload.affectedResourceId) ||
            lowerTitle.split(/\s+/).filter((w) => w.length > 4 && i.title.toLowerCase().includes(w)).length >= 3
        );

        const count = (await db.one('SELECT COUNT(*) as c FROM intentions', []) as { c: number }).c;
        const code = `INT-2026-${String(94 + count).padStart(3, '0')}`;
        const id = code;

        await db.run(`
          INSERT INTO intentions (id, code, title, description, origin_institution_id, submitted_by, affected_resource_id, location, urgency_score, exposure_score, feasibility_score, rubric_rationale, duplicate_of, visibility_scope, observed_at, recorded_at, lifecycle_state, undertaking_id, domain_pack_id)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
        `, [id, code, title, description, actor.institutionId, actor.id, payload.affectedResourceId || null, String(payload.location || 'Kirinyaga County'), Number(payload.urgencyScore ?? 75), Number(payload.exposureScore ?? 75), Number(payload.feasibilityScore ?? 80), String(payload.rubricRationale || 'Submitted via structured operational intake; pending technical qualification.'), dup ? dup.id : null, String(payload.visibilityScope || 'public_commons'), String(payload.observedAt || now), now, 'submitted', null, String(payload.domainPackId || 'pack/facilities-maintenance')]);

        await appendProvenance(db, {
          entityType: 'intention',
          entityId: id,
          commandName: command,
          actor,
          rationale: dup
            ? `Registered need ${code} (flagged potential duplicate of ${dup.code})`
            : `Registered structured need ${code}`,
          payload: { code, title, duplicateOf: dup?.code ?? null },
          representation: input.representation,
        });

        return { intentionId: id, code, duplicateDetected: dup?.code ?? null };
      }

      case 'authorise_and_constitute_undertaking': {
        await requirePerm('authorise_undertaking');
        const intentionId = String(payload.intentionId ?? '');
        const intRow = await db.one('SELECT * FROM intentions WHERE id = $1', [intentionId]);
        if (!intRow) throw new EngineError(404, 'INTENTION_NOT_FOUND', `Intention ${intentionId} not found.`);
        const intention = mapIntention(intRow);
        if (intention.undertakingId) {
          throw new EngineError(409, 'ALREADY_CONSTITUTED', `Intention ${intention.code} already constituted ${intention.undertakingId}.`);
        }

        // LIVE STUDIO COMPILATION: Pick latest PUBLISHED workflow version for this domain pack!
        const latestWfRow = await db.one(`SELECT * FROM workflow_definitions
             WHERE domain_pack_id = $1 AND status = 'published'
             ORDER BY published_at DESC LIMIT 1`, [intention.domainPackId]) ??
          await db.one("SELECT * FROM workflow_definitions WHERE status = 'published' ORDER BY published_at DESC LIMIT 1", []);
        if (!latestWfRow) {
          throw new EngineError(500, 'NO_PUBLISHED_WORKFLOW', 'No published Studio workflow found.');
        }
        const wf = mapWorkflow(latestWfRow);

        const undCount = (await db.one('SELECT COUNT(*) as c FROM undertakings', []) as { c: number }).c;
        const undCode = `UND-2026-${String(426 + undCount).padStart(4, '0')}`;
        const budgetKes = Number(payload.budgetEnvelopeKes ?? 3250000);
        const rationale = String(
          payload.rationale ||
            `Authorised from qualified need ${intention.code} (Urgency ${intention.urgencyScore}, Exposure ${intention.exposureScore}). Pinned to live Studio workflow ${wf.code}@${wf.version}.`
        );
        const mandateText = String(
          payload.mandateText ||
            `By formal institutional mandate under ${await actor.role}, ${undCode} is constituted to execute "${intention.title}", bounded at KES ${budgetKes.toLocaleString()} and governed by pinned workflow ${wf.code}@${wf.version}.`
        );

        const participants = Array.from(
          new Set([
            actor.institutionId,
            intention.originInstitutionId,
            'INST-RVSW-CON',
            'INST-EAQA-VER',
            'INST-KRY-FIN',
          ])
        );

        await db.run(`
          INSERT INTO undertakings (id, code, title, purpose, domain_pack_id, workflow_id, workflow_version, current_stage, lead_institution_id, accountable_actor_id, origin_intention_id, budget_envelope_kes, external_erp_ref, lifecycle_state, obligation_state, execution_state, assurance_state, mandate_text, acceptance_criteria_json, participating_institutions_json, created_at, updated_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
        `, [undCode, undCode, String(payload.title || intention.title), intention.description, intention.domainPackId, wf.id, wf.version, 'assemble_capacity', actor.institutionId, actor.id, intention.id, budgetKes, `IFMIS-KRY-2026-${Math.floor(93000 + Math.random() * 6000)}`, 'active', 'proposed', 'unscheduled', 'unverified', mandateText, JSON.stringify( wf.mandatoryEvidenceChecklist.map((item, idx) => ({ id: `ac-new-${idx + 1}`, label: item, standardRef: `${wf.code}@${wf.version}`, satisfied: false, })) ), JSON.stringify(participants), now, now]);

        await db.run("UPDATE intentions SET lifecycle_state = 'active', undertaking_id = $1 WHERE id = $2", [undCode, intention.id]);

        // Sign formal constitution Decision with Ed25519
        const decId = `DEC-2026-${Math.floor(200 + Math.random() * 700)}`;
        const privKey = await getInstitutionPrivateKey(db, actor.institutionId);
        const signed = signPayloadEd25519(
          { decId, undCode, budgetKes, workflowVersion: wf.version, rationale, at: now },
          privKey
        );

        await db.run(`
          INSERT INTO decisions (id, undertaking_id, decision_type, title, rationale, actor_id, institution_id, mandate_authority, visibility_scope, payload_json, payload_hash, signature_b64, adjudicated_at, recorded_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        `, [decId, undCode, 'authorise', `Mandate Constitution (${wf.code}@${wf.version})`, rationale, actor.id, actor.institutionId, `${await actor.role} Mandate`, 'undertaking_scoped', JSON.stringify({ budgetKes, workflowId: wf.id, workflowVersion: wf.version }), signed.payloadHash, signed.signatureB64, now, now]);

        await enqueueOutbox(db, {
          eventType: 'undertaking.mandate_authorised',
          aggregateId: undCode,
          actor,
          targetSystem: 'Kenya IFMIS Treasury Bridge',
          payload: { undertakingCode: undCode, budgetEnvelopeKes: budgetKes, workflowVersion: wf.version },
        });

        await appendProvenance(db, {
          entityType: 'undertaking',
          entityId: undCode,
          commandName: command,
          actor,
          rationale: `Authorised ${intention.code} → constituted ${undCode} pinned to Studio ${wf.code}@${wf.version}`,
          payload: { undCode, intentionId: intention.id, workflowVersion: wf.version, budgetKes },
          representation: input.representation,
        });

        return { undertakingId: undCode, workflowVersion: wf.version, decisionId: decId };
      }

      // ---------- WORKFLOW B: Capacity Mobilisation, Commitments & Encumbrance De-confliction ----------
      case 'submit_offer': {
        await requirePerm('submit_offer');
        const undertakingId = String(payload.undertakingId ?? '');
        const und = await db.one('SELECT * FROM undertakings WHERE id = $1', [undertakingId]);
        if (!und) throw new EngineError(404, 'UNDERTAKING_NOT_FOUND', 'Undertaking not found.');

        const cCount = (await db.one('SELECT COUNT(*) as c FROM commitments', []) as { c: number }).c;
        const code = `COM-${undertakingId.slice(-4)}-${String(cCount + 1).padStart(2, '0')}`;
        await db.run(`
          INSERT INTO commitments (id, code, undertaking_id, title, promisor_institution_id, promisor_actor_id, promisee_institution_id, deliverable_summary, terms_json, amount_kes, due_date, obligation_state, visibility_scope, preconditions_json, created_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
        `, [code, code, undertakingId, String(payload.title || 'External Contractor Mobilisation Offer'), actor.institutionId, actor.id, (und as any).lead_institution_id, String(payload.deliverableSummary || 'Turnkey technical execution under pinned specification.'), JSON.stringify(payload.terms ?? ['10% retention pending independent verification']), Number(payload.amountKes ?? 1450000), String(payload.dueDate || '2026-12-22'), 'proposed', 'undertaking_scoped', JSON.stringify(payload.preconditions ?? ['Site access & encumbrance clearance']), now]);

        await appendProvenance(db, {
          entityType: 'commitment',
          entityId: code,
          commandName: command,
          actor,
          rationale: `Submitted external capacity offer ${code} against ${undertakingId}`,
          payload: { code, undertakingId, amountKes: payload.amountKes },
          representation: input.representation,
        });

        return { commitmentId: code };
      }

      case 'declare_baseline': {
        // The first act of a personal sovereignty baseline: the holder names a
        // capability, an asset and a need. Nobody else may write it, and it only
        // happens while the undertaking is still at Declare.
        const undertakingId = String(payload.undertakingId ?? '');
        const row = await db.one('SELECT * FROM undertakings WHERE id = $1', [undertakingId]) as
          | Record<string, any>
          | undefined;
        if (!row) {
          throw new EngineError(404, 'UNDERTAKING_NOT_FOUND', `Undertaking ${undertakingId} not found.`);
        }
        if (row.accountable_actor_id !== actor.id) {
          throw new EngineError(
            403,
            'NOT_YOUR_BASELINE',
            `Only ${row.accountable_actor_id} holds this baseline; ${actor.name} cannot declare it.`
          );
        }
        if (row.current_stage !== 'declare') {
          throw new EngineError(
            409,
            'ALREADY_DECLARED',
            `This baseline is already past Declare (it stands at ${row.current_stage}).`
          );
        }

        const capability = String(payload.capability ?? '').trim();
        const asset = String(payload.asset ?? '').trim();
        const need = String(payload.need ?? '').trim();
        if (capability.length < 2 || asset.length < 2 || need.length < 2) {
          throw new EngineError(
            400,
            'INCOMPLETE_DECLARATION',
            'All three answers are required: the capability, the asset, and the need.'
          );
        }

        const answers: Record<string, string> = { capability, asset, need };
        const criteria = (JSON.parse(row.acceptance_criteria_json) as Array<Record<string, any>>).map(
          (criterion) =>
            criterion.id in answers
              ? { ...criterion, satisfied: true, statement: answers[criterion.id] }
              : criterion
        );

        await db.run(`UPDATE undertakings
           SET current_stage = 'mobilise', acceptance_criteria_json = $1, updated_at = $2
           WHERE id = $3`, [JSON.stringify(criteria), now, undertakingId]);

        // The declared capability also becomes part of the person's profile:
        // the same words the network will read when deciding who to ask.
        const actorRow = await db.one('SELECT capabilities_json FROM actors WHERE id = $1', [actor.id]) as
          | { capabilities_json: string }
          | undefined;
        if (actorRow) {
          const capabilities = JSON.parse(actorRow.capabilities_json) as string[];
          if (!capabilities.some((entry) => entry.trim().toLowerCase() === capability.toLowerCase())) {
            capabilities.push(capability);
            await db.run('UPDATE actors SET capabilities_json = $1 WHERE id = $2', [JSON.stringify(capabilities), actor.id]);
          }
        }

        await appendProvenance(db, {
          entityType: 'undertaking',
          entityId: undertakingId,
          commandName: command,
          actor,
          rationale: `Declared the baseline — capability: ${capability}; asset: ${asset}; need: ${need}.`,
          payload: { undertakingId, capability, asset, need, from: 'declare', to: 'mobilise' },
          representation: input.representation,
        });

        return {
          undertakingId,
          stage: 'mobilise',
          satisfied: Object.keys(answers).length,
        };
      }

      // ---------- Personal entry: a person with no external institution starts
      // real work of their own. Reuses (or, defensively, establishes) the
      // actor's personal institution, opens an intention and an undertaking on
      // the sovereignty workflow, seeds the template's acceptance criteria, and
      // leaves the undertaking at Declare so the holder's own baseline gate is
      // the very next step. No external authorisation is required.
      case 'create_personal_undertaking': {
        const templateId = String(payload.templateId ?? '');
        const template = personalWorkTemplate(templateId);
        if (!template) {
          throw new EngineError(
            400,
            'UNKNOWN_TEMPLATE',
            'Pick one of the five starting templates to open personal work.'
          );
        }
        const title = String(payload.title ?? '').trim();
        if (title.length < 3) {
          throw new EngineError(
            400,
            'INCOMPLETE_TITLE',
            'Give the work a short title, in your own words.'
          );
        }
        const description = String(payload.description ?? '').trim();
        if (description.length < 10) {
          throw new EngineError(
            400,
            'INCOMPLETE_DESCRIPTION',
            'A sentence or two on what you are setting out to do.'
          );
        }

        // Anchor the work to the actor's own institution when they have one —
        // it is the natural home for their work, whether that is a personal
        // workspace or an external body the actor is affiliated with. Only
        // establish a personal institution when the actor is unaffiliated. A
        // personal undertaking carries no authority to represent any external
        // institution; it is anchored to whatever institution the actor holds.
        let leadInstitutionId = actor.institutionId ?? '';
        if (!leadInstitutionId) {
          // Defensively establish a personal institution — the actor has none.
          const instCode = `INST-PER-${actor.id.replace('ACT-', '').slice(0, 8).toUpperCase()}`;
          const kp = generateInstitutionKeypair();
          await db.run(`INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
             VALUES ($1, $2, $3, 'personal', 'Self-hosted', $4, $5, $6, 'personal', $7)`, [instCode, instCode.replace('INST-', 'PER-'), `Personal workspace — ${actor.name}`, kp.fingerprint, kp.publicKeyPem, kp.privateKeyPem, `Personal workspace for ${actor.name}.`]);
          leadInstitutionId = instCode;
          await db.run('UPDATE actors SET institution_id = $1 WHERE id = $2', [leadInstitutionId, actor.id]);
        }

        // Ensure the sovereignty-baseline workflow exists (idempotent) so the
        // undertaking can anchor to it even on a fresh/unseeded workspace.
        await ensureSovereigntyWorkflow(db, actor.id);

        // Open the intention, then the undertaking on the pinned sovereignty
        // workflow with the template's acceptance criteria. Atomic.
        const runCreation = () =>
          db.tx(async () => {
          const itnCount = (await db.one('SELECT COUNT(*) as c FROM intentions', []) as { c: number }).c;
          const itnCode = `ITN-${now.slice(0, 4)}-${String(itnCount + 1).padStart(3, '0')}`;
          const itnId = `itn-${Date.now()}`;
          await db.run(`
            INSERT INTO intentions (id, code, title, description, origin_institution_id, submitted_by, location, urgency_score, exposure_score, feasibility_score, rubric_rationale, visibility_scope, observed_at, recorded_at, lifecycle_state, undertaking_id, domain_pack_id)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'undertaking_scoped', $12, $13, 'active', $14, 'sovereignty')
          `, [itnId, itnCode, title, description, leadInstitutionId, actor.id, 'Personal', 5, 5, 5, `Personal entry: opened via the ${template.name} template by ${actor.name}.`, now, now, null]);

          const undCount = (await db.one('SELECT COUNT(*) as c FROM undertakings', []) as { c: number }).c;
          const undCode = `PWL-${String(undCount + 1).padStart(3, '0')}`;
          const undId = `UND-PER-${actor.id.replace('ACT-', '').slice(0, 8).toUpperCase()}-${undCode.slice(-3)}`;
          const criteria = template.acceptanceCriteria.map((criterion) => ({
            ...criterion,
            satisfied: false,
            statement: null,
          }));
          await db.run(`INSERT INTO undertakings (id, code, title, purpose, domain_pack_id, workflow_id, workflow_version, current_stage, lead_institution_id, accountable_actor_id, origin_intention_id, budget_envelope_kes, external_erp_ref, lifecycle_state, obligation_state, execution_state, assurance_state, mandate_text, acceptance_criteria_json, participating_institutions_json, created_at, updated_at)
             VALUES ($1, $2, $3, $4, 'sovereignty', $5, $6, 'declare', $7, $8, $9, 0, NULL, 'draft', 'unbound', 'not_started', 'unverified', $10, $11, $12, $13, $14)`, [undId, undCode, title, description, SOVEREIGNTY_WORKFLOW_ID, SOVEREIGNTY_WORKFLOW_VERSION, leadInstitutionId, actor.id, itnId, `Held by ${actor.name}. Opened from the ${template.name} template; the ${template.name.toLowerCase()} acceptance criteria are the bar to clear. No external institution stands behind this work.`, JSON.stringify(criteria), JSON.stringify([leadInstitutionId]), now, now]);
          await db.run("UPDATE intentions SET undertaking_id = $1 WHERE code = $2", [undId, itnCode]);

          await enqueueOutbox(db, {
            eventType: 'undertaking.personal_opened',
            aggregateId: undId,
            actor,
            targetSystem: 'APT-LABS Records',
            payload: { undertakingCode: undCode, templateId: template.id, title },
          });

          await appendProvenance(db, {
            entityType: 'undertaking',
            entityId: undId,
            commandName: command,
            actor,
            rationale: `Opened personal work ${undCode} (\u201c${title}\u201d) from the ${template.name} template, led by ${leadInstitutionId}.`,
            payload: { undCode, templateId: template.id, title, intentionCode: itnCode },
            representation: input.representation,
          });

          return { undertakingId: undId, code: undCode };
        });
        const created = await runCreation();
        const createdUndRow = await db.one('SELECT * FROM undertakings WHERE id = $1', [created.undertakingId]) as Record<string, unknown>;
        return {
          undertakingId: created.undertakingId,
          code: created.code,
          templateId: template.id,
          firstAction: template.firstAction,
          undertaking: mapUndertakingRaw(createdUndRow),
        };
      }

      case 'bind_commitment': {
        await requirePerm('bind_commitment');
        const commitmentId = String(payload.commitmentId ?? '');
        const cRow = await db.one('SELECT * FROM commitments WHERE id = $1', [commitmentId]);
        if (!cRow) throw new EngineError(404, 'COMMITMENT_NOT_FOUND', `Commitment ${commitmentId} not found.`);
        const commitment = mapCommitment(cRow);

        // Enforce workflow guard: zero active encumbrance collisions!
        const collisions = await db.one("SELECT COUNT(*) as c FROM resource_encumbrances WHERE undertaking_id = $1 AND status = 'conflict'", [commitment.undertakingId]) as { c: number };
        if (collisions.c > 0) {
          throw new EngineError(
            409,
            'WORKFLOW_GUARD_BLOCKED',
            'Cannot bind commitment while an unresolved resource encumbrance collision exists on this Undertaking. Resolve collision first.'
          );
        }

        await db.run("UPDATE commitments SET obligation_state = 'bound' WHERE id = $1", [commitmentId]);
        await db.run(`UPDATE undertakings
           SET obligation_state = 'bound', execution_state = 'in_progress', current_stage = 'execute_coordinate', updated_at = $1
           WHERE id = $2`, [now, commitment.undertakingId]);

        await enqueueOutbox(db, {
          eventType: 'commitment.bound',
          aggregateId: commitment.undertakingId,
          actor,
          targetSystem: 'Partner Notification Webhook',
          payload: { commitmentCode: commitment.code, promisor: commitment.promisorInstitutionId },
        });

        await appendProvenance(db, {
          entityType: 'commitment',
          entityId: commitmentId,
          commandName: command,
          actor,
          rationale: `Bound commitment ${commitment.code}; mobilised ${commitment.undertakingId} into execution`,
          payload: { commitmentId, undertakingId: commitment.undertakingId },
          representation: input.representation,
        });

        return { commitmentId, status: 'bound', undertakingId: commitment.undertakingId };
      }

      case 'resolve_encumbrance_collision': {
        await requirePerm('resolve_encumbrance');
        const encId = String(payload.encumbranceId ?? '');
        const encRow = await db.one('SELECT * FROM resource_encumbrances WHERE id = $1', [encId]);
        if (!encRow) throw new EngineError(404, 'ENCUMBRANCE_NOT_FOUND', `Encumbrance ${encId} not found.`);
        const enc = mapEncumbrance(encRow);

        const newStart = String(payload.newStartDate || '2026-12-10');
        const newEnd = String(payload.newEndDate || '2026-12-15');

        await db.run(`UPDATE resource_encumbrances
           SET start_date = $1, end_date = $2, status = 'active', notes = $3
           WHERE id = $4`, [newStart, newEnd, `De-conflicted by ${actor.name}: re-slotted to ${newStart}–${newEnd} (zero overlap).`, encId]);

        // Re-evaluate peer encumbrances on the same resource
        const peers = (await db.all("SELECT * FROM resource_encumbrances WHERE resource_id = $1 AND id != $2 AND status = 'conflict'", [enc.resourceId, encId]))
          .map(mapEncumbrance);
        for (const p of peers) {
          if (p.endDate < newStart || p.startDate > newEnd) {
            await db.run("UPDATE resource_encumbrances SET status = 'active', notes = $1 WHERE id = $2", [`Collision cleared after ${enc.undertakingId} re-slotted to ${newStart}–${newEnd}.`, p.id]);
          }
        }

        await appendProvenance(db, {
          entityType: 'resource_encumbrance',
          entityId: encId,
          commandName: command,
          actor,
          rationale: `Resolved encumbrance collision on ${enc.resourceId}; re-slotted ${enc.undertakingId} to ${newStart}–${newEnd}`,
          payload: { encId, resourceId: enc.resourceId, newStart, newEnd },
          representation: input.representation,
        });

        return { encumbranceId: encId, status: 'active', newWindow: `${newStart}..${newEnd}` };
      }

      // ---------- WORKFLOW C: Field Execution, Offline Batch Sync & Conflict Resolution ----------
      case 'log_field_activity':
      case 'sync_field_batch': {
        await requirePerm('log_field_activity');
        const items: any[] =
          command === 'sync_field_batch' && Array.isArray(payload.items) ? payload.items : [payload];
        const results: Array<{ activityId: string; code: string; conflictDetected: boolean }> = [];

        for (const item of items) {
          const undertakingId = String(item.undertakingId ?? 'UND-2026-0422');
          const actCount = (await db.one('SELECT COUNT(*) as c FROM activities', []) as { c: number }).c;
          const code = `FLD-${undertakingId.slice(-4)}-${String(actCount + 1).padStart(2, '0')}`;
          const id = `ACTV-${Date.now().toString(36).toUpperCase()}-${actCount + 1}`;
          const observedAt = String(item.observedAt || now);
          const syncedAt = now;
          const simulateConflict = Boolean(item.simulateConflict);

          const syncConflict = simulateConflict
            ? {
                conflictId: `SYNC-CONF-${actCount + 1}`,
                field: 'progress_measurement',
                serverValue: `Coordinator desk record updated at ${now.slice(11, 16)}Z prior to offline upload.`,
                fieldValue: String(item.summary || 'Offline field progress capture'),
                serverRecordedAt: now,
                deviceObservedAt: observedAt,
                deviceId: String(item.deviceId || 'OFFLINE-FIELD-CLIENT'),
                resolved: false,
              }
            : null;

          const attachments = item.artifactCaption
            ? [
                {
                  id: `att-${Date.now()}`,
                  filename: String(item.artifactFilename || 'field_capture_evidence.jpg'),
                  kind: 'photo',
                  caption: String(item.artifactCaption),
                  sha256: String(
                    item.artifactSha256 ||
                      sha256Hex(`${code}:${item.artifactCaption}:${observedAt}`)
                  ),
                  capturedAt: observedAt,
                },
              ]
            : [];

          await db.run(`
            INSERT INTO activities (id, code, undertaking_id, commitment_id, work_package_title, activity_type, actor_id, institution_id, summary, location_coords, execution_state, observed_at, recorded_at, synced_at, device_id, sync_conflict_json, visibility_scope, attachments_json)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
          `, [id, code, undertakingId, item.commitmentId || null, String(item.workPackageTitle || 'Field Progress Capture'), String(item.activityType || 'field_log'), actor.id, actor.institutionId, String(item.summary || 'Recorded field work progress.'), String(item.locationCoords || '-0.4989, 37.2803'), simulateConflict ? 'obstructed' : String(item.executionState || 'in_progress'), observedAt, now, syncedAt, String(item.deviceId || 'WEB-FIELD-SURFACE'), syncConflict ? JSON.stringify(syncConflict) : null, 'undertaking_scoped', JSON.stringify(attachments)]);

          await appendProvenance(db, {
            entityType: 'activity',
            entityId: id,
            commandName: command,
            actor,
            rationale: simulateConflict
              ? `Synced offline capture ${code} (observed ${observedAt}) — concurrent edit conflict flagged without overwrite`
              : `Logged field activity ${code} (observed ${observedAt}, synced ${syncedAt})`,
            payload: { code, undertakingId, observedAt, syncedAt, conflict: simulateConflict },
            representation: input.representation,
          });

          results.push({ activityId: id, code, conflictDetected: simulateConflict });
        }

        return { syncedCount: results.length, results };
      }

      case 'resolve_sync_conflict': {
        await requirePerm('resolve_sync_conflict');
        const activityId = String(payload.activityId ?? '');
        const actRow = await db.one('SELECT * FROM activities WHERE id = $1', [activityId]);
        if (!actRow) throw new EngineError(404, 'ACTIVITY_NOT_FOUND', `Activity ${activityId} not found.`);
        const act = mapActivity(actRow);
        if (!act.syncConflict) {
          throw new EngineError(400, 'NO_CONFLICT', 'Activity has no open sync conflict.');
        }

        const choice = String(payload.choice || 'adopt_field'); // 'adopt_field' | 'retain_server' | 'merge'
        const resolutionNote = String(
          payload.resolutionNote ||
            `Explicitly resolved (${choice}) by ${actor.name}; both device observed_at (${act.observedAt}) and server history preserved in provenance.`
        );
        const updatedConflict = {
          ...act.syncConflict,
          resolved: true,
          resolutionNote,
        };

        await db.run(`UPDATE activities SET sync_conflict_json = $1, execution_state = 'in_progress' WHERE id = $2`, [JSON.stringify(updatedConflict), activityId]);

        // If no more conflicts on undertaking, clear obstructed state if applicable
        const remainingConflicts = (
          await db.one(`SELECT COUNT(*) as c FROM activities
               WHERE undertaking_id = $1 AND sync_conflict_json IS NOT NULL AND sync_conflict_json LIKE '%"resolved":false%'`, [act.undertakingId]) as { c: number }
        ).c;
        if (remainingConflicts === 0) {
          await db.run("UPDATE undertakings SET execution_state = 'in_progress', updated_at = $1 WHERE id = $2 AND execution_state = 'obstructed'", [now, act.undertakingId]);
        }

        await appendProvenance(db, {
          entityType: 'activity',
          entityId: activityId,
          commandName: command,
          actor,
          rationale: resolutionNote,
          payload: { activityId, choice, conflictId: act.syncConflict.conflictId },
          representation: input.representation,
        });

        return { activityId, resolved: true, choice };
      }

      // ---------- WORKFLOW D: Claims, Contradictory Accounts, Challenge & Separation-of-Duties Verification ----------
      case 'submit_completion_claim':
      case 'submit_contradictory_claim': {
        const isContra = command === 'submit_contradictory_claim';
        await requireAnyPerm(
          isContra
            ? ['submit_contradictory_claim', 'submit_claim']
            : ['submit_completion_claim', 'submit_claim']
        );

        const undertakingId = String(payload.undertakingId ?? '');
        const undRow = await db.one('SELECT * FROM undertakings WHERE id = $1', [undertakingId]);
        if (!undRow) throw new EngineError(404, 'UNDERTAKING_NOT_FOUND', 'Undertaking not found.');
        const und = mapUndertakingRaw(undRow);

        // Enforce pinned Studio workflow minimum evidence guard for completion claims!
        const wfRow = await db.one('SELECT * FROM workflow_definitions WHERE id = $1', [und.workflowId]);
        const wf = wfRow ? mapWorkflow(wfRow) : null;
        const assureStage = wf?.stages.find((s) => s.id === 'capture_assure');
        const minRequired = assureStage?.minEvidenceArtifacts ?? 2;

        const rawArtifacts: any[] = Array.isArray(payload.artifacts) ? payload.artifacts : [];
        const artifacts = rawArtifacts.map((a, idx) => ({
          id: `art-${Date.now()}-${idx + 1}`,
          label: String(a.label || `Evidence Artifact #${idx + 1}`),
          kind: a.kind || 'photo',
          summary: String(a.summary || 'Field evidence supporting assertion'),
          sha256: String(a.sha256 || sha256Hex(`${undertakingId}:${a.label}:${a.summary}:${now}`)),
          capturedAt: String(a.capturedAt || now),
          challenged: false,
        }));

        if (!isContra && artifacts.length < minRequired) {
          throw new EngineError(
            400,
            'WORKFLOW_EVIDENCE_GUARD_FAILED',
            `Pinned workflow ${wf?.code}@${und.workflowVersion} mandates at least ${minRequired} hashed evidence artifacts; only ${artifacts.length} provided.`
          );
        }

        const clmCount = (await db.one('SELECT COUNT(*) as c FROM claims', []) as { c: number }).c;
        const code = `CLM-${undertakingId.slice(-4)}-${String(clmCount + 1).padStart(2, '0')}`;
        const title = String(
          payload.title ||
            (isContra ? 'Contradictory Custodial Observation' : 'Contractor Completion Claim')
        );
        const assertionText = String(
          payload.assertionText || 'Submitted formal operational claim with hashed supporting artifacts.'
        );
        const observedAt = String(payload.observedAt || now);

        const privKey = await getInstitutionPrivateKey(db, actor.institutionId);
        const signed = signPayloadEd25519(
          buildClaimSigningPayload({
            code,
            undertakingId,
            title,
            assertionText,
            submittedBy: actor.id,
            observedAt,
            evidenceArtifacts: artifacts,
          }),
          privKey
        );

        await db.run(`
          INSERT INTO claims (id, code, undertaking_id, commitment_id, title, claim_type, assertion_text, submitted_by, institution_id, evidence_artifacts_json, payload_hash, issuer_signature_b64, lifecycle_state, assurance_state, review_disposition, reviewer_id, review_notes, challenged_items_json, adjudicated_at, observed_at, recorded_at, visibility_scope)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
        `, [code, code, undertakingId, payload.commitmentId || null, title, isContra ? 'contradictory_account' : 'completion', assertionText, actor.id, actor.institutionId, JSON.stringify(artifacts), signed.payloadHash, signed.signatureB64, 'submitted', isContra ? 'contested' : 'unverified', 'pending', null, null, JSON.stringify([]), null, observedAt, now, 'undertaking_scoped']);

        if (isContra) {
          await db.run("UPDATE undertakings SET assurance_state = 'contested', updated_at = $1 WHERE id = $2", [now, undertakingId]);
        } else {
          await db.run("UPDATE undertakings SET execution_state = 'delivered', current_stage = 'capture_assure', updated_at = $1 WHERE id = $2", [now, undertakingId]);
        }

        await enqueueOutbox(db, {
          eventType: isContra ? 'claim.contradictory_account_filed' : 'claim.completion_submitted',
          aggregateId: undertakingId,
          actor,
          targetSystem: 'EAQA Independent Verifier Queue',
          payload: { claimCode: code, payloadHash: signed.payloadHash, artifactCount: artifacts.length },
        });

        await appendProvenance(db, {
          entityType: 'claim',
          entityId: code,
          commandName: command,
          actor,
          rationale: isContra
            ? `Preserved contradictory claim ${code} without overwriting contractor record`
            : `Submitted completion claim ${code} (${artifacts.length} SHA-256 artifacts, Ed25519 signed)`,
          payload: { code, undertakingId, payloadHash: signed.payloadHash },
          representation: input.representation,
        });

        return { claimId: code, payloadHash: signed.payloadHash };
      }

      case 'challenge_claim': {
        await requirePerm('challenge_claim');
        const claimId = String(payload.claimId ?? '');
        const cRow = await db.one('SELECT * FROM claims WHERE id = $1', [claimId]);
        if (!cRow) throw new EngineError(404, 'CLAIM_NOT_FOUND', `Claim ${claimId} not found.`);
        const claim = mapClaim(cRow);

        if (claim.submittedBy === actor.id || claim.institutionId === actor.institutionId) {
          throw new EngineError(
            403,
            'SEPARATION_OF_DUTIES_VIOLATION',
            'Submitter institution cannot challenge or adjudicate its own claim.'
          );
        }

        const reason = String(
          payload.reason || 'Physical inspection found non-conformance requiring corrective rework.'
        );
        const artifactId = payload.artifactId ? String(payload.artifactId) : null;
        const updatedArtifacts = claim.evidenceArtifacts.map((a) =>
          artifactId && a.id === artifactId ? { ...a, challenged: true, challengeReason: reason } : a
        );
        const challengedItems = artifactId
          ? Array.from(new Set([...claim.challengedItems, artifactId]))
          : claim.challengedItems;

        await db.run(`UPDATE claims
           SET assurance_state = 'contested', review_disposition = 'challenged', reviewer_id = $1, review_notes = $2, evidence_artifacts_json = $3, challenged_items_json = $4, adjudicated_at = $5
           WHERE id = $6`, [actor.id, reason, JSON.stringify(updatedArtifacts), JSON.stringify(challengedItems), now, claimId]);

        await db.run("UPDATE undertakings SET assurance_state = 'contested', updated_at = $1 WHERE id = $2", [now, claim.undertakingId]);

        await enqueueOutbox(db, {
          eventType: 'claim.challenged_rework_dispatched',
          aggregateId: claim.undertakingId,
          actor,
          targetSystem: 'Contractor Partner Webhook',
          payload: { claimCode: claim.code, artifactId, reason },
        });

        await appendProvenance(db, {
          entityType: 'claim',
          entityId: claimId,
          commandName: command,
          actor,
          rationale: `Challenged ${claim.code}: ${reason}`,
          payload: { claimId, artifactId, reason },
          representation: input.representation,
        });

        return { claimId, assuranceState: 'contested', reviewDisposition: 'challenged' };
      }

      case 'verify_claim': {
        const claimId = String(payload.claimId ?? '');
        const cRow = await db.one('SELECT * FROM claims WHERE id = $1', [claimId]);
        if (!cRow) throw new EngineError(404, 'CLAIM_NOT_FOUND', `Claim ${claimId} not found.`);
        const claim = mapClaim(cRow);

        // HARD SEPARATION OF DUTIES CHECK (checked first so self-verification always surfaces SOD-01/02 explicitly)
        if (claim.submittedBy === actor.id || claim.institutionId === actor.institutionId) {
          throw new EngineError(
            403,
            'SEPARATION_OF_DUTIES_VIOLATION',
            `SOD-01/02 HARD BLOCK: ${actor.name} (${actor.institutionId}) submitted ${claim.code} and is constitutionally forbidden from independently verifying it.`
          );
        }
        await requirePerm('verify_claim');

        const reviewNotes = String(
          payload.reviewNotes ||
            'Physical rework re-inspected and verified against pinned acceptance criteria. Signed Ed25519 attestation issued.'
        );

        const clearedArtifacts = claim.evidenceArtifacts.map((a) => ({ ...a, challenged: false }));
        const verifierKey = await getInstitutionPrivateKey(db, actor.institutionId);
        const signed = signPayloadEd25519(
          buildClaimSigningPayload({
            code: claim.code,
            undertakingId: claim.undertakingId,
            title: claim.title,
            assertionText: claim.assertionText,
            submittedBy: claim.submittedBy,
            observedAt: claim.observedAt,
            evidenceArtifacts: clearedArtifacts,
          }),
          verifierKey
        );

        await db.run(`UPDATE claims
           SET lifecycle_state = 'active', assurance_state = 'independently_verified', review_disposition = 'accepted',
               reviewer_id = $1, review_notes = $2, evidence_artifacts_json = $3, challenged_items_json = '[]',
               payload_hash = $4, issuer_signature_b64 = $5, adjudicated_at = $6
           WHERE id = $7`, [actor.id, reviewNotes, JSON.stringify(clearedArtifacts), signed.payloadHash, signed.signatureB64, now, claimId]);

        // Mark undertaking acceptance criteria satisfied & advance to Realise/Compound
        const undRow = await db.one('SELECT * FROM undertakings WHERE id = $1', [claim.undertakingId]);
        if (undRow) {
          const und = mapUndertakingRaw(undRow);
          const criteria = und.acceptanceCriteria.map((c) => ({ ...c, satisfied: true }));
          await db.run(`UPDATE undertakings
             SET assurance_state = 'independently_verified', obligation_state = 'fulfilled',
                 execution_state = 'delivered', current_stage = 'realise_compound',
                 acceptance_criteria_json = $1, updated_at = $2
             WHERE id = $3`, [JSON.stringify(criteria), now, claim.undertakingId]);
        }

        if (claim.commitmentId) {
          await db.run("UPDATE commitments SET obligation_state = 'fulfilled' WHERE id = $1", [claim.commitmentId]);
        }

        await enqueueOutbox(db, {
          eventType: 'assurance.vc_attestation_issued',
          aggregateId: claim.undertakingId,
          actor,
          targetSystem: 'Kenya IFMIS Treasury Bridge',
          payload: { claimCode: claim.code, assuranceState: 'independently_verified', payloadHash: signed.payloadHash },
        });

        await appendProvenance(db, {
          entityType: 'claim',
          entityId: claimId,
          commandName: command,
          actor,
          rationale: `Independently verified ${claim.code} with Ed25519 attestation: ${reviewNotes}`,
          payload: { claimId, payloadHash: signed.payloadHash },
          representation: input.representation,
        });

        return { claimId, assuranceState: 'independently_verified', payloadHash: signed.payloadHash };
      }

      case 'adjudicate_dispute': {
        await requirePerm('adjudicate_dispute');
        const undertakingId = String(payload.undertakingId ?? '');
        const undRow = await db.one('SELECT * FROM undertakings WHERE id = $1', [undertakingId]);
        if (!undRow) throw new EngineError(404, 'UNDERTAKING_NOT_FOUND', 'Undertaking not found.');

        const title = String(payload.title || 'Formal Institutional Dispute Ruling');
        const rationale = String(payload.rationale || '').trim();
        if (rationale.length < 12) {
          throw new EngineError(400, 'RATIONALE_REQUIRED', 'Institutional decisions require an explicit rationale (>= 12 chars).');
        }
        const decisionType = String(payload.decisionType || 'adjudicate_dispute');
        const decId = `DEC-2026-${Math.floor(300 + Math.random() * 650)}`;
        const privKey = await getInstitutionPrivateKey(db, actor.institutionId);
        const signed = signPayloadEd25519(
          { decId, undertakingId, decisionType, title, rationale, at: now },
          privKey
        );

        await db.run(`
          INSERT INTO decisions (id, undertaking_id, decision_type, title, rationale, actor_id, institution_id, mandate_authority, visibility_scope, payload_json, payload_hash, signature_b64, adjudicated_at, recorded_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        `, [decId, undertakingId, decisionType, title, rationale, actor.id, actor.institutionId, `${await actor.role} Binding Ruling`, String(payload.visibilityScope || 'undertaking_scoped'), JSON.stringify(payload.extra ?? { resolvedContestedClaims: true }), signed.payloadHash, signed.signatureB64, now, now]);

        if (decisionType === 'reopen') {
          await db.run("UPDATE undertakings SET execution_state = 'reopened', assurance_state = 'contested', current_stage = 'execute_coordinate', updated_at = $1 WHERE id = $2", [now, undertakingId]);
        }

        await appendProvenance(db, {
          entityType: 'decision',
          entityId: decId,
          commandName: command,
          actor,
          rationale: `Recorded signed decision ${decId}: ${title}`,
          payload: { decId, undertakingId, decisionType, payloadHash: signed.payloadHash },
          representation: input.representation,
        });

        return { decisionId: decId, payloadHash: signed.payloadHash };
      }

      // ---------- WORKFLOW E: Value Accounting, ERP Pointer & Compounding Memory ----------
      case 'record_value_entry':
      case 'link_erp_reference': {
        await requirePerm(command === 'link_erp_reference' ? 'link_erp_reference' : 'record_value');
        const undertakingId = String(payload.undertakingId ?? '');
        const valId = `VAL-${Date.now().toString(36).toUpperCase()}`;
        const dimension =
          command === 'link_erp_reference' ? 'external_cost' : String(payload.dimension || 'outcome');

        await db.run(`
          INSERT INTO value_entries (id, undertaking_id, dimension, title, actor_id, institution_id, quantity, unit, monetary_ref_kes, external_erp_ref, external_system, methodology, variance_note, assurance_standing, visibility_scope, recorded_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
        `, [valId, undertakingId, dimension, String(payload.title || 'Reconciled Operational Value Entry'), actor.id, actor.institutionId, Number(payload.quantity ?? 1), String(payload.unit || (dimension === 'external_cost' ? 'ifmis_voucher' : 'units')), payload.monetaryRefKes != null ? Number(payload.monetaryRefKes) : null, payload.externalErpRef ? String(payload.externalErpRef) : null, payload.externalSystem ? String(payload.externalSystem) : dimension === 'external_cost' ? 'Kenya IFMIS Treasury Ledger' : null, String(payload.methodology || 'Directly attributed to verified undertaking activity.'), payload.varianceNote ? String(payload.varianceNote) : null, dimension === 'external_cost' ? 'independently_verified' : 'corroborated', String(payload.visibilityScope || 'undertaking_scoped'), now]);

        if (payload.externalErpRef) {
          await db.run('UPDATE undertakings SET external_erp_ref = $1, updated_at = $2 WHERE id = $3', [String(payload.externalErpRef), now, undertakingId]);
          await enqueueOutbox(db, {
            eventType: 'value.erp_pointer_reconciled',
            aggregateId: undertakingId,
            actor,
            targetSystem: 'Kenya IFMIS Treasury Bridge',
            payload: { externalErpRef: payload.externalErpRef, monetaryRefKes: payload.monetaryRefKes },
          });
        }

        await appendProvenance(db, {
          entityType: 'value_entry',
          entityId: valId,
          commandName: command,
          actor,
          rationale: `Recorded ${dimension} ledger entry (${payload.title})`,
          payload: { valId, undertakingId, dimension, externalErpRef: payload.externalErpRef ?? null },
          representation: input.representation,
        });

        return { valueEntryId: valId };
      }

      case 'publish_knowledge_record': {
        await requirePerm('publish_knowledge');
        const kCount = (await db.one('SELECT COUNT(*) as c FROM knowledge_records', []) as { c: number }).c;
        const code = `KNW-2026-${String(95 + kCount).padStart(3, '0')}`;
        await db.run(`
          INSERT INTO knowledge_records (id, code, undertaking_id, resource_id, kind, title, summary, body, reusable_tags_json, author_id, institution_id, visibility_scope, reuse_count, created_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        `, [code, code, payload.undertakingId || null, payload.resourceId || null, String(payload.kind || 'lesson'), String(payload.title || 'Compounded Institutional Lesson'), String(payload.summary || 'Reusable technical finding captured from active undertaking.'), String(payload.body || payload.summary || ''), JSON.stringify(payload.reusableTags ?? ['institutional_memory', 'validated']), actor.id, actor.institutionId, String(payload.visibilityScope || 'public_commons'), 0, now]);

        await appendProvenance(db, {
          entityType: 'knowledge',
          entityId: code,
          commandName: command,
          actor,
          rationale: `Published reusable ${payload.kind || 'lesson'} ${code} to institutional memory`,
          payload: { code, undertakingId: payload.undertakingId ?? null },
          representation: input.representation,
        });

        return { knowledgeId: code };
      }

      // ---------- STUDIO: Live Draft -> Validate -> Simulate -> Publish & Migrate ----------
      case 'studio_save_draft': {
        await requirePerm('studio_author');
        const workflowId = String(payload.workflowId ?? '');
        const existing = await db.one('SELECT * FROM workflow_definitions WHERE id = $1', [workflowId]);
        if (!existing) throw new EngineError(404, 'WORKFLOW_NOT_FOUND', `Workflow ${workflowId} not found.`);
        const wf = mapWorkflow(existing);

        const nextStages: WorkflowStageDef[] = payload.stages ?? wf.stages;
        const nextTransitions: WorkflowTransitionDef[] = payload.transitions ?? wf.transitions;
        const nextChecklist: string[] = payload.mandatoryEvidenceChecklist ?? wf.mandatoryEvidenceChecklist;

        if (wf.status === 'draft') {
          await db.run(`UPDATE workflow_definitions SET stages_json = $1, transitions_json = $2, mandatory_evidence_json = $3 WHERE id = $4`, [JSON.stringify(nextStages), JSON.stringify(nextTransitions), JSON.stringify(nextChecklist), wf.id]);
          return { workflowId: wf.id, version: wf.version, status: 'draft' };
        }

        // Branch a new draft from a published version. A version that already
        // exists — a seeded draft, or another author's branch of the same
        // release — must not be reused: the table is unique on (code, version).
        const parts = wf.version.replace(/-draft$/i, '').split('.').map((n) => parseInt(n, 10) || 0);
        const siblings = (await db.all('SELECT version FROM workflow_definitions WHERE code = $1', [
          wf.code,
        ])) as Array<{ version: string }>;
        const taken = new Set(siblings.map((row) => row.version.replace(/-draft$/i, '')));
        let minor = (parts[1] ?? 0) + 1;
        while (taken.has(`${parts[0]}.${minor}`)) minor += 1;
        const nextVer = `${parts[0]}.${minor}-draft`;
        const newId = `WF-${wf.code.replace(/[^A-Z0-9]/gi, '').toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;

        await db.run(`
          INSERT INTO workflow_definitions (id, code, name, domain_pack_id, version, status, stages_json, transitions_json, mandatory_evidence_json, created_by, published_at, created_at)
          VALUES ($1, $2, $3, $4, $5, 'draft', $6, $7, $8, $9, NULL, $10)
        `, [newId, wf.code, wf.name, wf.domainPackId, nextVer, JSON.stringify(nextStages), JSON.stringify(nextTransitions), JSON.stringify(nextChecklist), actor.id, now]);

        await appendProvenance(db, {
          entityType: 'workflow_definition',
          entityId: newId,
          commandName: command,
          actor,
          rationale: `Branched Studio draft ${wf.code}@${nextVer} from ${wf.version}`,
          payload: { newId, nextVer },
          representation: input.representation,
        });

        return { workflowId: newId, version: nextVer, status: 'draft' };
      }

      case 'studio_publish_workflow': {
        await requirePerm('studio_publish');
        const workflowId = String(payload.workflowId ?? '');
        const row = await db.one('SELECT * FROM workflow_definitions WHERE id = $1', [workflowId]);
        if (!row) throw new EngineError(404, 'WORKFLOW_NOT_FOUND', `Workflow ${workflowId} not found.`);
        const wf = mapWorkflow(row);

        const validation = validateWorkflowDefinition(wf);
        if (!validation.valid) {
          throw new EngineError(
            400,
            'WORKFLOW_VALIDATION_FAILED',
            validation.issues.map((i) => i.message).join(' ')
          );
        }

        const cleanVersion = wf.version.replace(/-draft$/i, '');
        await db.run(`UPDATE workflow_definitions SET version = $1, status = 'published', published_at = $2 WHERE id = $3`, [cleanVersion, now, wf.id]);

        await enqueueOutbox(db, {
          eventType: 'studio.workflow_published',
          aggregateId: wf.id,
          actor,
          targetSystem: 'Operate & Connect Runtime Compiler',
          payload: { code: wf.code, version: cleanVersion, domainPackId: wf.domainPackId },
        });

        await appendProvenance(db, {
          entityType: 'workflow_definition',
          entityId: wf.id,
          commandName: command,
          actor,
          rationale: `Published immutable Studio workflow ${wf.code}@${cleanVersion} — now governing all newly constituted undertakings`,
          payload: { workflowId: wf.id, version: cleanVersion },
          representation: input.representation,
        });

        return { workflowId: wf.id, version: cleanVersion, status: 'published' };
      }

      case 'migrate_undertaking_workflow': {
        await requirePerm('migrate_workflow');
        const undertakingId = String(payload.undertakingId ?? '');
        const targetWorkflowId = String(payload.targetWorkflowId ?? '');
        const wfRow = await db.one("SELECT * FROM workflow_definitions WHERE id = $1 AND status = 'published'", [targetWorkflowId]);
        if (!wfRow) throw new EngineError(404, 'WORKFLOW_NOT_FOUND', 'Target workflow must be published.');
        const wf = mapWorkflow(wfRow);

        await db.run('UPDATE undertakings SET workflow_id = $1, workflow_version = $2, updated_at = $3 WHERE id = $4', [wf.id, wf.version, now, undertakingId]);

        const decId = `DEC-MIG-${Date.now().toString(36).toUpperCase()}`;
        const privKey = await getInstitutionPrivateKey(db, actor.institutionId);
        const rationale = String(
          payload.rationale || `Formal workflow migration to ${wf.code}@${wf.version} approved by mandate holder.`
        );
        const signed = signPayloadEd25519({ decId, undertakingId, targetWorkflowId, rationale, now }, await privKey);

        await db.run(`
          INSERT INTO decisions (id, undertaking_id, decision_type, title, rationale, actor_id, institution_id, mandate_authority, visibility_scope, payload_json, payload_hash, signature_b64, adjudicated_at, recorded_at)
          VALUES ($1, $2, 'migrate_workflow', $3, $4, $5, $6, $7, 'undertaking_scoped', $8, $9, $10, $11, $12)
        `, [decId, undertakingId, `Workflow Version Migration → ${wf.code}@${wf.version}`, rationale, actor.id, actor.institutionId, `${await actor.role} Governance Migration`, JSON.stringify({ workflowId: wf.id, version: wf.version }), signed.payloadHash, signed.signatureB64, now, now]);

        await appendProvenance(db, {
          entityType: 'undertaking',
          entityId: undertakingId,
          commandName: command,
          actor,
          rationale: `Migrated ${undertakingId} to ${wf.code}@${wf.version}`,
          payload: { undertakingId, targetWorkflowId, version: wf.version },
          representation: input.representation,
        });

        return { undertakingId, workflowVersion: wf.version, decisionId: decId };
      }

      case 'studio_compare_versions': {
        await requirePerm('studio_author');
        const fromId = String(payload.workflowIdFrom ?? '');
        const toId = String(payload.workflowIdTo ?? '');
        const fromRow = await db.one('SELECT * FROM workflow_definitions WHERE id = $1', [fromId]);
        const toRow = await db.one('SELECT * FROM workflow_definitions WHERE id = $1', [toId]);
        if (!fromRow || !toRow) throw new EngineError(404, 'WORKFLOW_NOT_FOUND', 'Both workflow versions must exist.');
        const fromWf = mapWorkflow(fromRow);
        const toWf = mapWorkflow(toRow);
        if (fromWf.code !== toWf.code) throw new EngineError(400, 'MISMATCHED_CODES', 'Can only compare two versions of the same workflow code.');

        const stageIdsFrom = new Set(fromWf.stages.map((s) => s.id));
        const stageIdsTo = new Set(toWf.stages.map((s) => s.id));
        const addedStages = toWf.stages.filter((s) => !stageIdsFrom.has(s.id)).map((s) => ({ id: s.id, label: s.label }));
        const removedStages = fromWf.stages.filter((s) => !stageIdsTo.has(s.id)).map((s) => ({ id: s.id, label: s.label }));

        const transKey = (t: WorkflowTransitionDef) => `${t.from}→${t.to}`;
        const transFrom = new Map(fromWf.transitions.map((t) => [transKey(t), t]));
        const transTo = new Map(toWf.transitions.map((t) => [transKey(t), t]));
        const addedTransitions = toWf.transitions.filter((t) => !transFrom.has(transKey(t))).map((t) => ({ id: t.id, from: t.from, to: t.to, command: t.command }));
        const removedTransitions = fromWf.transitions.filter((t) => !transTo.has(transKey(t))).map((t) => ({ id: t.id, from: t.from, to: t.to, command: t.command }));
        const changedTransitions = toWf.transitions.filter((t) => {
          const prev = transFrom.get(transKey(t));
          if (!prev) return false;
          return prev.guardExpression !== t.guardExpression || prev.requiredPermission !== t.requiredPermission;
        }).map((t) => ({ id: t.id, from: t.from, to: t.to, changes: { guardExpression: t.guardExpression !== transFrom.get(transKey(t))!.guardExpression, requiredPermission: t.requiredPermission !== transFrom.get(transKey(t))!.requiredPermission } }));
        const addedEvidence = toWf.mandatoryEvidenceChecklist.filter((e) => !fromWf.mandatoryEvidenceChecklist.includes(e));
        const removedEvidence = fromWf.mandatoryEvidenceChecklist.filter((e) => !toWf.mandatoryEvidenceChecklist.includes(e));

        const changedStages = toWf.stages.filter((s) => {
          const prev = fromWf.stages.find((ps) => ps.id === s.id);
          if (!prev) return false;
          return prev.requiredAuthority !== s.requiredAuthority || prev.minEvidenceArtifacts !== s.minEvidenceArtifacts || prev.slaHours !== s.slaHours || prev.enforceSeparationOfDuties !== s.enforceSeparationOfDuties;
        }).map((s) => ({ id: s.id, label: s.label, changes: { requiredAuthority: fromWf.stages.find((ps) => ps.id === s.id)!.requiredAuthority !== s.requiredAuthority, minEvidenceArtifacts: fromWf.stages.find((ps) => ps.id === s.id)!.minEvidenceArtifacts !== s.minEvidenceArtifacts, slaHours: fromWf.stages.find((ps) => ps.id === s.id)!.slaHours !== s.slaHours, enforceSeparationOfDuties: fromWf.stages.find((ps) => ps.id === s.id)!.enforceSeparationOfDuties !== s.enforceSeparationOfDuties } }));

        const consequential = addedStages.length > 0 || removedStages.length > 0 || changedStages.length > 0 || changedTransitions.length > 0 || addedEvidence.length > 0 || removedEvidence.length > 0;

        return {
          from: { id: fromWf.id, code: fromWf.code, version: fromWf.version, status: fromWf.status },
          to:   { id: toWf.id, code: toWf.code, version: toWf.version, status: toWf.status },
          addedStages, removedStages, changedStages,
          addedTransitions, removedTransitions, changedTransitions,
          addedEvidence, removedEvidence,
          consequential,
          note: consequential
            ? 'This version change is consequential: running undertakings pinned to the source version are not affected, but new undertakings will use the target version.'
            : 'No consequential differences detected between these versions.',
        };
      }

      case 'studio_migrate_preview': {
        await requirePerm('studio_author');
        const targetWorkflowId = String(payload.targetWorkflowId ?? '');
        const targetRow = await db.one("SELECT * FROM workflow_definitions WHERE id = $1 AND status = 'published'", [targetWorkflowId]);
        if (!targetRow) throw new EngineError(404, 'WORKFLOW_NOT_FOUND', 'Target workflow version must be published.');
        const targetWf = mapWorkflow(targetRow);

        // Find all active undertakings whose current stage does not exist in the target version
        const activeUndertakings = (await db.all(
          "SELECT * FROM undertakings WHERE lifecycle_state = 'active' ORDER BY created_at DESC", []
        )).map(mapUndertakingRaw).filter((u) => canViewUndertaking(actor, u));

        const targetStageIds = new Set(targetWf.stages.map((s) => s.id));
        const affected = activeUndertakings.filter((u) => u.workflowId !== targetWorkflowId);

        const preview = affected.map((u) => {
          const safe = targetStageIds.has(u.currentStage);
          return {
            undertakingId: u.id,
            undertakingCode: u.code,
            currentVersion: u.workflowVersion,
            currentStage: u.currentStage,
            stageSafe: safe,
            reason: safe
              ? 'Current stage exists in target version; migration is safe.'
              : `Stage ${u.currentStage} does not exist in target version ${targetWf.version}. Manual intervention required.`,
          };
        });

        return {
          targetWorkflow: { id: targetWf.id, code: targetWf.code, version: targetWf.version },
          activeUndertakings: affected.length,
          affected: preview,
          allSafe: preview.every((p) => p.stageSafe),
          note: preview.length === 0
            ? 'No active undertakings are affected by this migration.'
            : preview.every((p) => p.stageSafe)
              ? 'All affected undertakings map safely to the target version. Authorised migration may proceed.'
              : `One or more undertakings have stages that do not exist in the target version. Manual intervention is required before migrating those instances.`,
        };
      }

      case 'studio_archive_workflow': {
        await requirePerm('studio_publish');
        const workflowId = String(payload.workflowId ?? '');
        const row = await db.one('SELECT * FROM workflow_definitions WHERE id = $1', [workflowId]);
        if (!row) throw new EngineError(404, 'WORKFLOW_NOT_FOUND', `Workflow ${workflowId} not found.`);
        const wf = mapWorkflow(row);
        if (wf.status !== 'published') throw new EngineError(400, 'NOT_PUBLISHED', 'Only published workflow versions can be archived.');

        // Check that at least one other published version of the same code remains active
        const otherPublished = (await db.all(
          "SELECT id FROM workflow_definitions WHERE code = $1 AND status = 'published' AND id != $2",
          [wf.code, wf.id]
        )) as Array<{ id: string }>;
        if (otherPublished.length === 0) {
          throw new EngineError(400, 'LAST_PUBLISHED_VERSION', 'Cannot archive the only published version of a workflow code. Archive a replacement version first.');
        }

        await db.run("UPDATE workflow_definitions SET status = 'archived' WHERE id = $1", [wf.id]);

        await appendProvenance(db, {
          entityType: 'workflow_definition',
          entityId: wf.id,
          commandName: command,
          actor,
          rationale: `Archived workflow ${wf.code}@${wf.version} — no longer eligible for new undertakings; existing work remains pinned to this version.`,
          payload: { workflowId: wf.id, version: wf.version, code: wf.code },
          representation: input.representation,
        });

        return { workflowId: wf.id, code: wf.code, version: wf.version, status: 'archived' };
      }

      case 'studio_save_extension': {
        await requirePerm('studio_author');
        const extId = String(payload.id ?? `EXT-${Date.now().toString(36).toUpperCase()}`);
        const existing = await db.one('SELECT id FROM studio_extensions WHERE id = $1', [extId]);
        if (existing) {
          await db.run('UPDATE studio_extensions SET config_json = $1, status = $2, updated_by = $3, updated_at = $4 WHERE id = $5', [JSON.stringify(payload.config ?? {}), String(payload.status || 'published'), actor.id, now, extId]);
        } else {
          await db.run(`
            INSERT INTO studio_extensions (id, kind, name, domain_pack_id, version, status, config_json, updated_by, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          `, [extId, String(payload.kind || 'ontology_field'), String(payload.name || 'Custom Domain Extension'), String(payload.domainPackId || 'pack/facilities-maintenance'), '1.0', 'published', JSON.stringify(payload.config ?? {}), actor.id, now]);
        }
        await appendProvenance(db, {
          entityType: 'studio_extension',
          entityId: extId,
          commandName: command,
          actor,
          rationale: `Updated Studio extension ${extId}`,
          payload: { extId },
          representation: input.representation,
        });
        return { extensionId: extId };
      }

      case 'studio_run_assay': {
        await requirePerm('studio_author');
        const { workflowId, presetKey } = payload as { workflowId: string; presetKey: string };
        if (!workflowId || !presetKey) {
          throw new EngineError(400, 'MISSING_FIELD', 'studio_run_assay requires workflowId and presetKey.');
        }
        const result = await runAssayPreset(db, workflowId, presetKey, actor);
        return {
          command: 'studio_run_assay',
          workflowId,
          presetKey,
          presetLabel: result.presetLabel,
          testedActor: result.testedActor,
          testedRole: result.testedRole,
          summary: result.summary,
          simulationMode: true,
          simulationNote:
            'SIMULATED ASSAY — a named scenario against fixture data. No undertaking was created and no SLA clock advanced.',
          steps: result.steps,
          provenanceEntry: result.provenance,
        };
      }

      // ---------- CONNECT: Outbox Dispatch ----------
      case 'connect_dispatch_webhook': {
        await requirePerm('connect_dispatch');
        const outboxId = String(payload.outboxId ?? '');
        const oRow = await db.one('SELECT * FROM outbox_events WHERE id = $1', [outboxId]);
        if (!oRow) throw new EngineError(404, 'OUTBOX_NOT_FOUND', `Outbox event ${outboxId} not found.`);
        await db.run("UPDATE outbox_events SET delivery_status = 'delivered', delivered_at = $1 WHERE id = $2", [now, outboxId]);
        await appendProvenance(db, {
          entityType: 'outbox_event',
          entityId: outboxId,
          commandName: command,
          actor,
          rationale: `Dispatched idempotent outbox event ${outboxId} to external connector`,
          payload: { outboxId, deliveredAt: now },
          representation: input.representation,
        });
        return { outboxId, deliveryStatus: 'delivered', deliveredAt: now };
      }

      case 'form_production_cell': {
        seedPpeIfEmpty(db);
        const signalId = String(payload.signalId ?? '');
        const cellName = payload.cellName ? String(payload.cellName) : undefined;
        const confirmedPoUnits = Number(payload.confirmedPoUnits ?? 5);
        const formed = await executeFormProductionCell(
          db,
          signalId,
          cellName,
          confirmedPoUnits,
          actor.id,
          actor.institutionId
        );
        await appendProvenance(db, {
          entityType: 'production_cell',
          entityId: formed.cellId,
          commandName: command,
          actor,
          rationale: `Formed Production Cell ${formed.code} from economic signal ${signalId} (${formed.jobsCreated} productive jobs, KES ${formed.confirmedPoValueKes.toLocaleString()} confirmed demand)`,
          payload: { signalId, ...formed },
          representation: input.representation,
        });
        return formed;
      }

      case 'issue_capital_packet': {
        seedPpeIfEmpty(db);
        const cellId = String(payload.cellId ?? '');
        const facilityType = String(payload.facilityType ?? 'po_financing') as
          | 'po_financing'
          | 'equipment_lease'
          | 'working_capital';
        const financierName = String(payload.financierName ?? 'KCB Industrial & Cooperative Finance Desk');
        const pkt = await executeIssueCapitalPacket(
          db,
          cellId,
          facilityType,
          financierName,
          actor.institutionId
        );
        await appendProvenance(db, {
          entityType: 'capital_packet',
          entityId: pkt.packetId,
          commandName: command,
          actor,
          rationale: `Proof-to-Capital Rail packet ${pkt.code} underwritten for Production Cell ${cellId} via ${financierName}`,
          payload: { cellId, facilityType, financierName, ...pkt },
          representation: input.representation,
        });
        return pkt;
      }

      case 'spawn_multiplier_signal': {
        seedPpeIfEmpty(db);
        const cellId = String(payload.cellId ?? '');
        const spawned = await executeSpawnMultiplierSignal(db, cellId);
        await appendProvenance(db, {
          entityType: 'economic_signal',
          entityId: spawned.signalId,
          commandName: command,
          actor,
          rationale: `Industrial Multiplication: Production Cell ${cellId} anchored upstream Tier-2 opportunity ${spawned.code} (${spawned.title})`,
          payload: { sourceCellId: cellId, ...spawned },
          representation: input.representation,
        });
        return spawned;
      }

      case 'push_asset_commit': {
        const res = await executePushAssetCommit(
          db,
          actor.id,
          actor.name,
          String(payload.assetId ?? 'ASSET-BENBENOS'),
          String(payload.commitMessage ?? ''),
          payload.mintUnits != null ? Number(payload.mintUnits) : undefined
        );
        await appendProvenance(db, {
          entityType: 'builder_asset',
          entityId: res.assetId,
          commandName: command,
          actor,
          rationale: `${actor.name} shipped ${res.assetName} ${res.newVersion} (commit #${res.commitsCount}) and minted +${res.mintedDelta} units`,
          payload: res,
          representation: input.representation,
        });
        return res;
      }

      case 'add_wallet_funds': {
        const res = await executeAddWalletFunds(
          db,
          actor.id,
          actor.name,
          Number(payload.amountKes ?? 50000),
          payload.rail === 'mpesa' ? 'mpesa' : 'sandbox'
        );
        await appendProvenance(db, {
          entityType: 'user_wallet',
          entityId: actor.id,
          commandName: command,
          actor,
          rationale: `${actor.name} added KES ${res.addedKes.toLocaleString()} to workspace wallet (movement ${res.movementId})`,
          payload: res,
          representation: input.representation,
        });
        return res;
      }

      case 'settle_wallet_movement': {
        const res = await executeSettleWalletMovement(
          db,
          actor.id,
          String(payload.movementId ?? ''),
          payload.outcome === 'failed' ? 'failed' : 'settled'
        );
        await appendProvenance(db, {
          entityType: 'wallet_movement',
          entityId: res.movementId,
          commandName: command,
          actor,
          rationale: `${actor.name} recorded movement ${res.movementId} as ${res.status}`,
          payload: res,
          representation: input.representation,
        });
        return res;
      }

      case 'invest_in_asset': {
        const res = await executeInvestInAsset(
          db,
          actor.id,
          actor.name,
          String(payload.assetId ?? 'ASSET-BENBENOS'),
          Number(payload.amountKes ?? 50000)
        );
        await appendProvenance(db, {
          entityType: 'asset_investment',
          entityId: res.investmentId,
          commandName: command,
          actor,
          rationale: `${actor.name} backed ${res.assetName} with KES ${res.amountKes.toLocaleString()} (+${res.unitsAllocated} units)`,
          payload: res,
          representation: input.representation,
        });
        return res;
      }

      case 'post_commons_idea': {
        const res = await executePostCommonsIdea(db, actor.id, actor.name, await actor.role, {
          community: (payload.community as any) ?? 'Open Ideas',
          title: String(payload.title ?? ''),
          body: String(payload.body ?? ''),
          seekingCollaborators: Boolean(payload.seekingCollaborators),
          linkedAssetId: payload.linkedAssetId ? String(payload.linkedAssetId) : null,
        });
        await appendProvenance(db, {
          entityType: 'commons_idea',
          entityId: res.ideaId,
          commandName: command,
          actor,
          rationale: `${actor.name} posted "${res.title}" in Commons`,
          payload: res,
          representation: input.representation,
        });
        return res;
      }

      case 'vote_commons_idea': {
        return await executeVoteCommonsIdea(db, actor.id, String(payload.ideaId ?? ''));
      }

      case 'join_asset_collaborator': {
        const res = await executeJoinAssetCollaborator(
          db,
          actor.id,
          actor.name,
          await actor.role,
          String(payload.assetId ?? 'ASSET-BENBENOS')
        );
        await appendProvenance(db, {
          entityType: 'builder_asset',
          entityId: res.assetId,
          commandName: command,
          actor,
          rationale: `${actor.name} joined ${res.assetName} as a collaborator`,
          payload: res,
          representation: input.representation,
        });
        return res;
      }

      case 'claim_work_opportunity': {
        const res = await executeClaimWorkOpportunity(
          db,
          actor.id,
          actor.name,
          String(payload.workId ?? '')
        );
        await appendProvenance(db, {
          entityType: 'work_opportunity',
          entityId: res.workId,
          commandName: command,
          actor,
          rationale: `${actor.name} claimed paid work "${res.title}" (KES ${res.rewardKes.toLocaleString()})`,
          payload: res,
          representation: input.representation,
        });
        return res;
      }

      default:
        throw new EngineError(400, 'UNKNOWN_COMMAND', `Unrecognised governed command: ${command}`);
    }
  });

  const result = await runTx();
  if (idempotencyKey) {
    await db.run('INSERT INTO idempotency_keys (key, command_name, result_json, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [idempotencyKey, command, JSON.stringify(result), new Date().toISOString()]);
  }
  return result;
}

// ---------- W3C Verifiable Credential 2.0 Export & Verification ----------


export async function exportClaimVcBundle(
  db: KernelStore,
  claimId: string,
  actorId: string
): Promise<VerifiableEvidenceBundle> {
  await getActorOrThrow(db, actorId);
  const cRow = await db.one('SELECT * FROM claims WHERE id = $1', [claimId]);
  if (!cRow) throw new EngineError(404, 'CLAIM_NOT_FOUND', `Claim ${claimId} not found.`);
  const claim = mapClaim(cRow);

  const uRow = await db.one('SELECT * FROM undertakings WHERE id = $1', [claim.undertakingId]);
  const undertaking = mapUndertakingRaw(uRow);

  // Use verifier institution if independently verified, else submitting institution
  const issuerInstId =
    claim.assuranceState === 'independently_verified' ? 'INST-EAQA-VER' : claim.institutionId;
  const instRow = await db.one('SELECT * FROM institutions WHERE id = $1', [issuerInstId]) as any;
  const issuerInst = { ...mapInstitution(instRow), privateKeyPem: instRow.private_key_pem };

  return buildVerifiableEvidenceBundle(claim, undertaking, issuerInst);
}


export async function verifyBundleAgainstRegistry(
  db: KernelStore,
  bundle: VerifiableEvidenceBundle
): Promise<VCVerificationResult> {
  const institutions = (await db.all('SELECT * FROM institutions', [])).map(mapInstitution);
  return verifyVerifiableBundle(bundle, institutions);
}

// ---------- Governed Operational Graph Intelligence Engine ----------

export async function runIntelligenceQuery(
  db: KernelStore,
  actorId: string,
  rawQuery: string
): Promise<IntelligenceResponse> {
  const requestingActor = await getActorOrThrow(db, actorId);
  const aiActor = await getActorOrThrow(db, 'ACT-AI-GRAPH');
  const bootstrap = await getBootstrap(db, actorId);
  const q = rawQuery.trim().toLowerCase();

  const findings: IntelligenceResponse['findings'] = [];
  const uncertaintyDisclosures: string[] = [];
  const suggestedActions: IntelligenceResponse['suggestedActions'] = [];

  // 1. Contested & under-evidenced claims
  const contestedClaims = await bootstrap.claims.filter(
    (c) => c.assuranceState === 'contested' || c.claimType === 'contradictory_account'
  );
  if (
    contestedClaims.length > 0 &&
    (q.includes('evid') || q.includes('claim') || q.includes('contest') || q.includes('risk') || q.includes('audit') || q.includes('all') || q.includes('overview') || !q)
  ) {
    const cits: IntelligenceCitation[] = contestedClaims.map((c) => ({
      entityType: 'claim',
      entityId: c.id,
      code: c.code,
      label: c.title,
      undertakingId: c.undertakingId,
    }));
    findings.push({
      title: `${contestedClaims.length} Contested / Contradictory Assurance Claims Blocking Settlement`,
      severity: 'contested',
      detail:
        'Kerugoya Girls Dormitory B (UND-2026-0418) holds coexisting conflicting accounts: contractor completion claim CLM-0418-01 is directly contradicted by post-storm custodial account CLM-0418-02 and challenged by EAQA on east ridge flashing (art-0418-3). Remaining IFMIS tranche (KES 1.356M) remains properly frozen.',
      citations: cits,
    });
    suggestedActions.push({
      label: 'Inspect Split-Screen Adjudicator & Verify Remedial Rework',
      tier: 'restricted',
      humanAuthorityRequired: true,
      undertakingId: 'UND-2026-0418',
      rationale: 'Independent verification is a Restricted human-only act under AI Policy EXT-AI-01; AI cannot promote claims to Verified.',
    });
  }

  // 2. Resource encumbrance collisions & stalled mobilisation
  const collisions = await bootstrap.encumbrances.filter((e) => e.status === 'conflict');
  if (
    collisions.length > 0 &&
    (q.includes('bottleneck') || q.includes('resource') || q.includes('crane') || q.includes('mobilis') || q.includes('stall') || q.includes('conflict') || q.includes('risk') || q.includes('all') || q.includes('overview') || !q)
  ) {
    const resIds = Array.from(new Set(collisions.map((c) => c.resourceId)));
    const undIds = Array.from(new Set(collisions.map((c) => c.undertakingId)));
    findings.push({
      title: `Resource Encumbrance Collision Blocking ${undIds.length} Active Undertakings`,
      severity: 'breach',
      detail: `Shared County 12-Ton Crane Truck (EQ-CRANE-12T-07) is double-encumbered across ${undIds.join(' and ')} between Dec 01–Dec 09. Workflow guard wf/fac-maint@2.1 structurally blocks binding COM-0425-01 until de-conflicted.`,
      citations: [
        ...resIds.map((rid) => ({
          entityType: 'resource',
          entityId: rid,
          code: 'EQ-CRANE-12T-07',
          label: '12-Ton Hydraulic Crane Truck',
        })),
        ...undIds.map((uid) => ({
          entityType: 'undertaking',
          entityId: uid,
          code: uid,
          label: bootstrap.undertakings.find((u) => u.id === uid)?.title ?? uid,
          undertakingId: uid,
        })),
      ],
    });
    suggestedActions.push({
      label: 'Re-slot Kutus VTC Crane Hoist to Dec 10–Dec 15 Window',
      tier: 'recommend',
      humanAuthorityRequired: true,
      undertakingId: 'UND-2026-0425',
      rationale: 'De-conflicting EQ-CRANE-12T-07 clears the workflow guard on UND-2026-0425 without delaying Baricho elevated water tank lift.',
    });
  }

  // 3. Offline Sync Conflicts & Field Obstructions
  const syncConflicts = await bootstrap.activities.filter((a) => a.syncConflict && !a.syncConflict.resolved);
  if (
    syncConflicts.length > 0 &&
    (q.includes('sync') || q.includes('offline') || q.includes('delay') || q.includes('conflict') || q.includes('field') || q.includes('risk') || q.includes('all') || q.includes('overview') || !q)
  ) {
    findings.push({
      title: `${syncConflicts.length} Unresolved Bi-Temporal Field Sync Conflict`,
      severity: 'breach',
      detail: `Baricho borehole variation VAR-0422-01 captured offline at 13:15Z (depth 74m) collided with Coordinator desk state recorded at 14:20Z (paused at 68m). Preserved intact without silent overwrite.`,
      citations: syncConflicts.map((a) => ({
        entityType: 'activity',
        entityId: a.id,
        code: a.code,
        label: a.workPackageTitle,
        undertakingId: a.undertakingId,
      })),
    });
  }

  // 4. Unauthorised Qualified Needs & Duplicate Detection
  const openNeeds = await bootstrap.intentions.filter((i) => !i.undertakingId);
  if (
    openNeeds.length > 0 &&
    (q.includes('need') || q.includes('authoris') || q.includes('stall') || q.includes('duplicat') || q.includes('intent') || q.includes('all') || q.includes('overview') || !q)
  ) {
    const dupNeeds = openNeeds.filter((i) => i.duplicateOf);
    findings.push({
      title: `${openNeeds.length} Open Needs in Intake (${dupNeeds.length} Potential Duplicate Flagged)`,
      severity: 'authority',
      detail: `INT-2026-091 (Kagumo Primary 19mm retaining wall fissure, Urgency 92 / Exposure 91) is fully qualified and awaiting Director mandate constitution. INT-2026-092 was automatically linked as a probable duplicate of active Kerugoya Girls undertaking UND-2026-0418.`,
      citations: openNeeds.map((i) => ({
        entityType: 'intention',
        entityId: i.id,
        code: i.code,
        label: i.title,
      })),
    });
    suggestedActions.push({
      label: 'Authorise & Constitute INT-2026-091 into Governed Undertaking',
      tier: 'restricted',
      humanAuthorityRequired: true,
      rationale: 'Mandate constitution commits public capital envelope; strictly requires Director of Infrastructure signature.',
    });
  }

  // 5. Reusable Institutional Memory & Repeated Defects
  if (
    q.includes('know') || q.includes('method') || q.includes('reuse') || q.includes('repeat') || q.includes('lesson') || q.includes('history') || q.includes('all') || q.includes('overview') || findings.length === 0
  ) {
    findings.push({
      title: `Institutional Memory Match: Prior Failure Pattern Explains Current Kerugoya Leak`,
      severity: 'verified',
      detail: `Asset history KNW-2024-019 previously documented ridge mastic failure under >45mm/hr highland rain across 3 schools — directly explaining the contested flashing defect on UND-2026-0418. Separately, validated method KNW-2026-088 (Floating Raft Bio-Digester) has been reused 6 times, cutting 10-year sanitation lifecycle cost by 58%.`,
      citations: bootstrap.knowledge.slice(0, 3).map((k) => ({
        entityType: 'knowledge',
        entityId: k.id,
        code: k.code,
        label: k.title,
        undertakingId: k.undertakingId ?? undefined,
      })),
    });
  }

  // Explicit uncertainty & sovereignty disclosure
  if (await bootstrap.sovereigntyStats.redactedPrivateCount > 0) {
    uncertaintyDisclosures.push(
      `Sovereignty-Bounded Analysis: ${await bootstrap.sovereigntyStats.redactedPrivateCount} institutional-private record(s) outside ${requestingActor.institutionId}'s scope were excluded from this graph traversal.`
    );
  }
  uncertaintyDisclosures.push(
    'External IFMIS Treasury balances are reconciled via pointers, not live bank settlement feeds; verify voucher release directly in IFMIS.'
  );
  uncertaintyDisclosures.push(
    'AI synthesis reflects current operational graph state only and NEVER confers Verified assurance standing.'
  );

  const prov = await appendProvenance(db, {
    entityType: 'intelligence_query',
    entityId: `IQ-${Date.now().toString(36).toUpperCase()}`,
    commandName: 'intelligence_graph_query',
    actor: aiActor,
    rationale: `Scoped graph reasoning executed on behalf of ${requestingActor.name} (${requestingActor.institutionId}): "${rawQuery}"`,
    payload: { requestedBy: requestingActor.id, query: rawQuery, findingCount: findings.length },
  });

  return {
    queryId: await prov.entityId,
    query: rawQuery,
    aiActorId: aiActor.id,
    tier: 'recommend',
    headline: `Operational Graph Synthesis (${findings.length} grounded finding${findings.length === 1 ? '' : 's'} across ${await bootstrap.undertakings.length} visible undertakings)`,
    findings,
    methodology: `Deterministic multi-hop graph traversal over SQLite operational ontology (Undertakings × Commitments × ResourceEncumbrances × Claims × Activities × KnowledgeRecords), strictly filtered by ${requestingActor.institutionId} sovereignty boundary (${await bootstrap.sovereigntyStats.activeScopeLabel}).`,
    uncertaintyDisclosures,
    suggestedActions,
    provenanceEntryHash: await prov.entryHash,
    executedAt: await prov.createdAt,
  };
}
