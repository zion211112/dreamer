export type LifecycleState =
  | 'draft'
  | 'submitted'
  | 'active'
  | 'withdrawn'
  | 'superseded'
  | 'archived';

export type ObligationState =
  | 'proposed'
  | 'bound'
  | 'partial'
  | 'fulfilled'
  | 'breached'
  | 'discharged';

export type ExecutionState =
  | 'unscheduled'
  | 'mobilising'
  | 'in_progress'
  | 'obstructed'
  | 'delivered'
  | 'reopened';

export type AssuranceState =
  | 'unverified'
  | 'corroborated'
  | 'independently_verified'
  | 'contested'
  | 'rejected'
  | 'revoked'
  | 'expired';

export type VisibilityScope =
  | 'institutional_private'
  | 'bilateral'
  | 'undertaking_scoped'
  | 'public_commons';

export type AITier = 'interpret' | 'recommend' | 'controlled_command' | 'restricted';

export interface Institution {
  id: string;
  code: string;
  name: string;
  kind: 'county_department' | 'school' | 'contractor' | 'verifier' | 'treasury' | 'cooperative' | 'builder_collective' | 'personal' | 'studio' | 'civic_commons';
  jurisdiction: string;
  publicKeyFingerprint: string;
  publicKeyPem: string;
  accentRole: 'authority' | 'institution' | 'federated' | 'verifier' | 'treasury' | 'personal';
  description: string;
}

export interface Actor {
  id: string;
  name: string;
  role: string;
  institutionId: string;
  institutionName?: string;
  actorType: 'human' | 'institution' | 'crew' | 'verifier' | 'ai_agent';
  monogram: string;
  capabilities: string[];
  certifications: string[];
  permissions: string[];
  summary: string;
}

export interface Resource {
  id: string;
  code: string;
  name: string;
  resourceType: 'facility' | 'equipment' | 'material' | 'funding' | 'crew_slot';
  ownerInstitutionId: string;
  custodianInstitutionId: string;
  location: string;
  capabilityTags: string[];
  conditionState: 'operational' | 'degraded' | 'under_repair' | 'restricted';
  unit: string;
  availableQty: number;
  metadata: Record<string, string | number>;
}

export interface ResourceEncumbrance {
  id: string;
  resourceId: string;
  undertakingId: string;
  commitmentId: string | null;
  reservedBy: string;
  qty: number;
  startDate: string;
  endDate: string;
  status: 'active' | 'conflict' | 'released';
  notes: string;
}

export interface Intention {
  id: string;
  code: string;
  title: string;
  description: string;
  originInstitutionId: string;
  submittedBy: string;
  affectedResourceId: string | null;
  location: string;
  urgencyScore: number;
  exposureScore: number;
  feasibilityScore: number;
  rubricRationale: string;
  duplicateOf: string | null;
  visibilityScope: VisibilityScope;
  observedAt: string;
  recordedAt: string;
  lifecycleState: LifecycleState;
  undertakingId: string | null;
  domainPackId: string;
}

export interface AcceptanceCriterion {
  id: string;
  label: string;
  standardRef: string;
  satisfied: boolean;
  /** The person's own words, once they have answered this criterion. */
  statement?: string | null;
}

export interface Undertaking {
  id: string;
  code: string;
  title: string;
  purpose: string;
  domainPackId: string;
  workflowId: string;
  workflowVersion: string;
  currentStage: string;
  leadInstitutionId: string;
  accountableActorId: string;
  originIntentionId: string | null;
  budgetEnvelopeKes: number | null; // Redacted for unauthorised external actors
  budgetRedacted?: boolean;
  externalErpRef: string | null;
  lifecycleState: LifecycleState;
  obligationState: ObligationState;
  executionState: ExecutionState;
  assuranceState: AssuranceState;
  mandateText: string;
  acceptanceCriteria: AcceptanceCriterion[];
  participatingInstitutionIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Decision {
  id: string;
  undertakingId: string;
  decisionType:
    | 'authorise'
    | 'delegate'
    | 'amend_scope'
    | 'adjudicate_dispute'
    | 'migrate_workflow'
    | 'close_undertaking'
    | 'reopen';
  title: string;
  rationale: string;
  actorId: string;
  institutionId: string;
  mandateAuthority: string;
  visibilityScope: VisibilityScope;
  payload: Record<string, unknown>;
  payloadHash: string;
  signatureB64: string;
  adjudicatedAt: string;
  recordedAt: string;
}

export interface Commitment {
  id: string;
  code: string;
  undertakingId: string;
  title: string;
  promisorInstitutionId: string;
  promisorActorId: string;
  promiseeInstitutionId: string;
  deliverableSummary: string;
  terms: string[];
  amountKes: number | null;
  dueDate: string;
  obligationState: ObligationState;
  visibilityScope: VisibilityScope;
  preconditions: string[];
  createdAt: string;
}

export interface ActivityAttachment {
  id: string;
  filename: string;
  kind: 'photo' | 'receipt' | 'inspection_sheet' | 'geo_log' | 'drawing';
  caption: string;
  sha256: string;
  capturedAt: string;
}

export interface SyncConflict {
  conflictId: string;
  field: string;
  serverValue: string;
  fieldValue: string;
  serverRecordedAt: string;
  deviceObservedAt: string;
  deviceId: string;
  resolved: boolean;
  resolutionNote?: string;
}

export interface Activity {
  id: string;
  code: string;
  undertakingId: string;
  commitmentId: string | null;
  workPackageTitle: string;
  activityType:
    | 'work_package'
    | 'field_log'
    | 'inspection'
    | 'incident'
    | 'defect'
    | 'variation'
    | 'handover';
  actorId: string;
  institutionId: string;
  summary: string;
  locationCoords: string;
  executionState: ExecutionState;
  observedAt: string;
  recordedAt: string;
  syncedAt: string | null;
  deviceId: string | null;
  syncConflict: SyncConflict | null;
  visibilityScope: VisibilityScope;
  attachments: ActivityAttachment[];
}

export interface ClaimArtifact {
  id: string;
  label: string;
  kind: 'photo' | 'test_certificate' | 'delivery_note' | 'site_measurement' | 'community_account';
  summary: string;
  sha256: string;
  capturedAt: string;
  challenged?: boolean;
  challengeReason?: string;
}

export interface Claim {
  id: string;
  code: string;
  undertakingId: string;
  commitmentId: string | null;
  title: string;
  claimType: 'completion' | 'milestone' | 'quality' | 'cost' | 'safety' | 'contradictory_account';
  assertionText: string;
  submittedBy: string;
  institutionId: string;
  evidenceArtifacts: ClaimArtifact[];
  payloadHash: string;
  issuerSignatureB64: string;
  lifecycleState: LifecycleState;
  assuranceState: AssuranceState;
  reviewDisposition: 'pending' | 'accepted' | 'rejected' | 'challenged';
  reviewerId: string | null;
  reviewNotes: string | null;
  challengedItems: string[];
  adjudicatedAt: string | null;
  observedAt: string;
  recordedAt: string;
  visibilityScope: VisibilityScope;
}

export interface ValueEntry {
  id: string;
  undertakingId: string;
  dimension: 'input' | 'contribution' | 'external_cost' | 'outcome' | 'distribution';
  title: string;
  actorId: string;
  institutionId: string;
  quantity: number;
  unit: string;
  monetaryRefKes: number | null;
  externalErpRef: string | null;
  externalSystem: string | null;
  methodology: string;
  varianceNote: string | null;
  assuranceStanding: AssuranceState;
  visibilityScope: VisibilityScope;
  recordedAt: string;
}

export interface KnowledgeRecord {
  id: string;
  code: string;
  undertakingId: string | null;
  resourceId: string | null;
  kind: 'method' | 'standard' | 'asset_history' | 'lesson' | 'preventive_trigger';
  title: string;
  summary: string;
  body: string;
  reusableTags: string[];
  authorId: string;
  institutionId: string;
  visibilityScope: VisibilityScope;
  reuseCount: number;
  createdAt: string;
  /** Present only on an optimistic local preview before the kernel answers. */
  pending?: boolean;
}

/**
 * A machine-readable diagnostic the kernel attaches to a structured issue.
 * `code` is stable and the frontend branches on it; `message` is the only
 * human copy. The frontend must never parse `message` to locate the issue.
 */
export interface WorkflowDiagnostic {
  code: string;
  severity: 'error' | 'warning';
  message: string;
  stageId: string | null;
  fieldPath: string | null;
  transitionId: string | null;
  resolution: string;
}

export interface WorkflowStageDef {
  id: string;
  label: string;
  phase: number;
  requiredAuthority: string;
  minEvidenceArtifacts: number;
  slaHours: number;
  enforceSeparationOfDuties: boolean;
  escalationTarget: string;
  reopenable: boolean;
}

export interface WorkflowTransitionDef {
  id: string;
  from: string;
  to: string;
  command: string;
  label: string;
  guardExpression: string;
  requiredPermission: string;
}

export interface WorkflowDefinition {
  id: string;
  code: string;
  name: string;
  domainPackId: string;
  version: string;
  status: 'draft' | 'published' | 'archived';
  stages: WorkflowStageDef[];
  transitions: WorkflowTransitionDef[];
  mandatoryEvidenceChecklist: string[];
  createdBy: string;
  publishedAt: string | null;
  createdAt: string;
}

/**
 * One row in the Studio runtime observation list. Every field is derived from
 * kernel state; a value that cannot be determined from the records is null,
 * never a default. The row is scoped to the reader's visibility: rows the
 * reader may not see are not in the result, not redacted in place.
 */
export interface WorkflowRuntimeRow {
  undertaking: Undertaking;
  workflowCode: string;
  workflowVersion: string;
  /** The responsible actor in the current stage, or null when unassigned. */
  currentStageActor: Actor | null;
  /** The latest kernel event that moved this undertaking, or null when none. */
  lastEvent: {
    commandName: string;
    actorId: string;
    at: string;
  } | null;
  /** Evidence artifacts attached to claims, and the minimum the workflow requires. */
  evidenceCount: number;
  minEvidenceRequired: number;
  evidenceShortfall: number;
  /** SLA state of the current stage, when the workflow defines it. */
  sla: {
    slaHours: number;
    hoursInStage: number;
    withinLimit: boolean;
    overdueByHours: number;
  } | null;
  /** A guard or collision that is currently blocking a transition, or null. */
  blockingCondition: string | null;
  status: 'active' | 'awaiting_action' | 'blocked' | 'overdue' | 'completed' | 'failed';
}

export interface WorkflowRuntimeFilters {
  workflowId?: string;
  /** Filter by status; multiple values are OR-ed. */
  status?: Array<WorkflowRuntimeRow['status']>;
  page?: number;
  pageSize?: number;
}

export interface WorkflowRuntimeList {
  rows: WorkflowRuntimeRow[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Operational metrics over a published workflow version. Every value is a
 * real aggregate over the kernel's own records for that workflow; a metric
 * with zero observations is reported as such, not filled in.
 */
export interface WorkflowRuntimeMetrics {
  workflowId: string;
  workflowVersion: string;
  /** The workflow definition the numbers were computed against. */
  workflow: WorkflowDefinition | null;
  totalUndertakings: number;
  byStatus: Record<WorkflowRuntimeRow['status'], number>;
  /** Median time spent in each stage, over undertakings that left it. */
  stageDurations: Array<{
    stageId: string;
    stageLabel: string;
    medianHours: number;
    p90Hours: number;
    samples: number;
  }>;
  completionRate: number | null;
  /** The stage holding the most active undertakings now. */
  topBottleneck: { stageId: string; stageLabel: string; activeCount: number } | null;
}

export interface StudioExtension {
  id: string;
  kind:
    | 'ontology_field'
    | 'authority_rule'
    | 'form_schema'
    | 'evidence_standard'
    | 'connector'
    | 'ai_policy';
  name: string;
  domainPackId: string;
  version: string;
  status: 'draft' | 'published';
  config: Record<string, unknown>;
  updatedBy: string;
  updatedAt: string;
}

export interface OutboxEvent {
  id: string;
  eventType: string;
  aggregateId: string;
  actorId: string;
  institutionId: string;
  targetSystem: string;
  idempotencyKey: string;
  payload: Record<string, unknown>;
  payloadHash: string;
  deliveryStatus: 'pending' | 'delivered' | 'retried' | 'dead_letter';
  createdAt: string;
  deliveredAt: string | null;
}

export interface ProvenanceEntry {
  id: string;
  seq: number;
  entityType: string;
  entityId: string;
  commandName: string;
  actorId: string;
  institutionId: string;
  actorType: string;
  rationale: string;
  payloadHash: string;
  prevLogHash: string;
  entryHash: string;
  createdAt: string;
}

export interface CommandGate {
  command: string;
  label: string;
  allowed: boolean;
  reasonIfBlocked: string | null;
  requiredAuthority: string;
  sodStatus: 'clear' | 'blocked_conflict' | 'not_applicable';
  consequence: string;
  targetId?: string;
}

export interface LineageNode {
  id: string;
  code: string;
  entityType:
    | 'intention'
    | 'decision'
    | 'undertaking'
    | 'commitment'
    | 'activity'
    | 'claim'
    | 'value'
    | 'knowledge'
    | 'resource';
  label: string;
  institutionId: string;
  statusTag: string;
  epistemicColor: 'authority' | 'verified' | 'contested' | 'breach' | 'federated' | 'neutral';
  column: number;
  row: number;
}

export interface LineageEdge {
  id: string;
  from: string;
  to: string;
  relation: string;
  contested?: boolean;
}

export interface UndertakingDossier {
  undertaking: Undertaking;
  originIntention: Intention | null;
  workflow: WorkflowDefinition | null;
  decisions: Decision[];
  commitments: Commitment[];
  activities: Activity[];
  encumbrances: Array<ResourceEncumbrance & { resource?: Resource; collidingUndertakings?: string[] }>;
  claims: Claim[];
  valueEntries: ValueEntry[];
  knowledge: KnowledgeRecord[];
  provenance: ProvenanceEntry[];
  lineage: { nodes: LineageNode[]; edges: LineageEdge[] };
  availableCommands: CommandGate[];
  redactedCount: number;
}

/** What a chain check covered and whether the links held. */
export interface ChainVerification {
  verified: boolean;
  checked: number;
  total: number;
  fromSeq: number | null;
  toSeq: number | null;
  brokenLinkAt: number | null;
}

export interface BootstrapPayload {
  currentActor: Actor;
  currentInstitution: Institution;
  institutions: Institution[];
  actors: Actor[];
  undertakings: Undertaking[];
  intentions: Intention[];
  resources: Resource[];
  encumbrances: ResourceEncumbrance[];
  claims: Claim[];
  activities: Activity[];
  commitments: Commitment[];
  knowledge: KnowledgeRecord[];
  workflows: WorkflowDefinition[];
  studioExtensions: StudioExtension[];
  outbox: OutboxEvent[];
  provenance: ProvenanceEntry[];
  /** Count of the whole ledger, not just the newest window the payload carries. */
  provenanceTotal: number;
  sovereigntyStats: {
    activeScopeLabel: string;
    redactedPrivateCount: number;
    visibleUndertakingCount: number;
    totalNetworkUndertakings: number;
    openSyncConflicts: number;
    openEncumbranceCollisions: number;
  };
  ppe: PPEBootstrapState;
  human: HumanFlowBootstrapState;
}

/**
 * The five ways a person without an external institution can start real work.
 * They are shared, reusable definitions: each one seeds the acceptance
 * criteria of a personal undertaking and points at its first action. They are
 * not separate products or kernel entities — the kernel already knows how to
 * run any undertaking; these only say how to open one on your own.
 */
export type PersonalWorkTemplateId =
  | 'investigate'
  | 'build_or_repair'
  | 'improve_locally'
  | 'practise_a_skill'
  | 'test_an_idea';

export interface PersonalWorkTemplate {
  id: PersonalWorkTemplateId;
  name: string;
  /** What the person is setting out to do. Shown when choosing a template. */
  openingPrompt: string;
  /** 3–4 acceptance criteria, initialised unsatisfied on the new undertaking. */
  acceptanceCriteria: Array<{ id: string; label: string; standardRef: string | null }>;
  /** The one concrete next step, surfaced at the Declare stage. */
  firstAction: string;
  /** The shape of a handover for this kind of work. */
  handoverFormat: string;
}

export const PERSONAL_WORK_TEMPLATES: readonly PersonalWorkTemplate[] = [
  {
    id: 'investigate',
    name: 'Investigate',
    openingPrompt: 'A question worth answering properly, with what you can observe or gather as proof.',
    acceptanceCriteria: [
      { id: 'question', label: 'The question, stated so someone else could answer it', standardRef: null },
      { id: 'method', label: 'How you will find out — sources, observation or steps', standardRef: null },
      { id: 'finding', label: 'A finding you can point to, not a feeling', standardRef: null },
      { id: 'gap', label: 'What remains open, and who might close it', standardRef: null },
    ],
    firstAction: 'Write the question down plainly, and list the first place you will look for evidence.',
    handoverFormat:
      'The question · what you found, each with its source · what is still open · who to ask next.',
  },
  {
    id: 'build_or_repair',
    name: 'Build or repair',
    openingPrompt: 'A thing that should work — a tool, a machine, a system — made to work.',
    acceptanceCriteria: [
      { id: 'defect', label: 'What is broken or missing, in the thing\u2019s own terms', standardRef: null },
      { id: 'change', label: 'The change you made, and the before/after state', standardRef: null },
      { id: 'proof', label: 'A check showing it now works (a test, a measurement, a run)', standardRef: null },
      { id: 'care', label: 'How to keep it working, and what not to touch', standardRef: null },
    ],
    firstAction: 'Record the exact current behaviour you are fixing, with a way to re-check it later.',
    handoverFormat:
      'What was broken · what you changed · the check that proves it works · how to keep it running.',
  },
  {
    id: 'improve_locally',
    name: 'Improve locally',
    openingPrompt: 'Something in your own community or institution made better for the people who use it.',
    acceptanceCriteria: [
      { id: 'problem', label: 'The friction, in whose daily life, and how often', standardRef: null },
      { id: 'change', label: 'The improvement you made, and who now benefits', standardRef: null },
      { id: 'check', label: 'Evidence it held — a before/after, or a person who confirmed it', standardRef: null },
      { id: 'sustain', label: 'What keeps it improved, and who is responsible', standardRef: null },
    ],
    firstAction: 'Name the one person the change helps most, and how you will know it landed.',
    handoverFormat:
      'The friction · the change · the proof it held · who keeps it up and what to watch for.',
  },
  {
    id: 'practise_a_skill',
    name: 'Practise a skill',
    openingPrompt: 'A capability you are learning, practised on a real piece of work rather than in the abstract.',
    acceptanceCriteria: [
      { id: 'skill', label: 'The skill, and the level you are working toward', standardRef: null },
      { id: 'work', label: 'The actual work it was practised on, and the result', standardRef: null },
      { id: 'growth', label: 'What got better compared with before', standardRef: null },
      { id: 'next', label: 'The next piece of work that will stretch it further', standardRef: null },
    ],
    firstAction: 'Pick one small piece of real work to do today that will use the skill.',
    handoverFormat:
      'The skill · the work it was practised on · what got better · the next piece to try.',
  },
  {
    id: 'test_an_idea',
    name: 'Test an idea',
    openingPrompt: 'A hypothesis you want to check against the world before committing to it.',
    acceptanceCriteria: [
      { id: 'hypothesis', label: 'The idea, as a prediction you could be wrong about', standardRef: null },
      { id: 'test', label: 'The cheapest test that would confirm or kill it', standardRef: null },
      { id: 'result', label: 'What the test showed, with the numbers or responses', standardRef: null },
      { id: 'call', label: 'The call you\u2019d make from that result', standardRef: null },
    ],
    firstAction: 'Write the prediction as "if I do X, then I\u2019ll see Y" and pick the smallest test for it.',
    handoverFormat:
      'The prediction · the test you ran · what it showed · the call, and who should act on it.',
  },
];

export function personalWorkTemplate(id: string): PersonalWorkTemplate | undefined {
  return PERSONAL_WORK_TEMPLATES.find((template) => template.id === id);
}

export interface VerifiableEvidenceBundle {
  '@context': string[];
  id: string;
  type: string[];
  issuer: {
    id: string;
    name: string;
    jurisdiction: string;
    publicKeyPem: string;
    publicKeyFingerprint: string;
  };
  validFrom: string;
  credentialSubject: {
    claimId: string;
    claimCode: string;
    undertakingCode: string;
    title: string;
    assertionText: string;
    submittedBy: string;
    observedAt: string;
    recordedAt: string;
    adjudicatedAt: string | null;
    assuranceStanding: AssuranceState;
    reviewDisposition: string;
    reviewerId: string | null;
    reviewNotes: string | null;
    artifacts: ClaimArtifact[];
    payloadSha256: string;
  };
  proof: {
    type: 'Ed25519Signature2020';
    created: string;
    verificationMethod: string;
    proofPurpose: 'assertionMethod';
    signatureB64: string;
  };
}

export interface VCVerificationResult {
  cryptographicIntegrity: boolean;
  issuerAuthenticity: boolean;
  factualVerificationStanding: AssuranceState;
  computedPayloadHash: string;
  declaredPayloadHash: string;
  issuerMatchedInstitution: string | null;
  summary: string;
  warnings: string[];
}

export interface IntelligenceCitation {
  entityType: string;
  entityId: string;
  code: string;
  label: string;
  undertakingId?: string;
}

export interface IntelligenceResponse {
  queryId: string;
  query: string;
  aiActorId: string;
  tier: AITier;
  headline: string;
  findings: Array<{
    title: string;
    severity: 'authority' | 'contested' | 'breach' | 'verified' | 'neutral';
    detail: string;
    citations: IntelligenceCitation[];
  }>;
  methodology: string;
  uncertaintyDisclosures: string[];
  suggestedActions: Array<{
    label: string;
    tier: AITier;
    humanAuthorityRequired: boolean;
    undertakingId?: string;
    rationale: string;
  }>;
  provenanceEntryHash: string;
  executedAt: string;
}

/* ==========================================================================
   COMMUNITY — session-scoped discovery feed (PROTOTYPE)
   ========================================================================== */

/* ==========================================================================
   PRODUCTIVE POWER INFRASTRUCTURE — PPE, PRODUCTION CELLS, JOBS & 3 LEDGERS
   Underlying economic engines powering the 5 Operate modules, Studio & Connect
   ========================================================================== */

export interface CellSubsystem {
  id: string;
  name: string;
  category: 'engineering' | 'fabrication' | 'electronics' | 'energy' | 'standards' | 'import_bridge' | 'capital' | 'demand';
  sourcingMode: 'local_ready' | 'local_develop' | 'import_phase_1';
  providerInstitution: string;
  unitCostKes: number;
  localValueCapturePct: number;
  capabilityNotes: string;
}

export interface CellJobRole {
  id: string;
  functionArea: 'Engineering' | 'Fabrication' | 'Electronics' | 'Production' | 'Quality' | 'Commerce' | 'Field Services' | 'Research';
  title: string;
  headcount: number;
  apprenticeshipSlots: number;
  monthlyWageKes: number;
  availability: 'available_local' | 'training_required' | 'specialist_partner';
  studioTrainingModule?: string;
}

export interface EconomicSignal {
  id: string;
  code: string;
  title: string;
  signalType: 'import_dependency' | 'unmet_demand' | 'machine_downtime' | 'post_harvest_loss' | 'derived_multiplier';
  region: string;
  sector: string;
  annualSpendKes: number;
  importedUnitPriceKes: number;
  targetCellUnitPriceKes: number;
  domesticValueCapturePct: number;
  localCapabilityMatchPct: number;
  buyerConsortium: string[];
  problemEvidence: string;
  subsystems: CellSubsystem[];
  jobsBlueprint: CellJobRole[];
  derivedFromCellId: string | null;
  formedCellId: string | null;
  status: 'signal_detected' | 'feasibility_verified' | 'cell_formed';
  createdAt: string;
}

export interface ProductionCell {
  id: string;
  code: string;
  name: string;
  signalId: string;
  undertakingId: string | null;
  sector: string;
  region: string;
  epochStage: 'forming' | 'pilot_production' | 'commercial_proof' | 'multiplying';
  productSpec: string;
  demandAnchor: string;
  confirmedPoValueKes: number;
  unitPriceKes: number;
  importedAlternativeKes: number;
  domesticValueAddedPct: number;
  jobsCreated: number;
  apprenticeshipsCreated: number;
  ipLicenseTerms: string;
  ownershipStructure: string;
  standardsCertification: string;
  distributionChannel: string;
  capitalRequirementKes: number;
  capitalCommittedKes: number;
  subsystems: CellSubsystem[];
  jobsBlueprint: CellJobRole[];
  multiplierSpawnedSignalId: string | null;
  createdAt: string;
}

export interface IndustrialLedgerEntry {
  id: string;
  ledgerType: 'compute' | 'production_rights' | 'monetary_settlement';
  code: string;
  cellId: string | null;
  undertakingId: string | null;
  title: string;
  counterparty: string;
  metricValue: string;
  amountKes: number | null;
  rightsHolder: string | null;
  royaltyPct: number | null;
  evidenceHash: string;
  standing: AssuranceState;
  recordedAt: string;
}

export interface CapitalUnderwritingPacket {
  id: string;
  code: string;
  cellId: string;
  cellName: string;
  facilityType: 'po_financing' | 'equipment_lease' | 'working_capital';
  financierName: string;
  requestedAmountKes: number;
  confirmedPoKes: number;
  domesticValueAddedPct: number;
  evidenceChecklist: Array<{ label: string; verified: boolean; refCode: string }>;
  packetHash: string;
  signatureB64: string;
  status: 'assembled' | 'submitted_to_lender' | 'underwritten';
  createdAt: string;
}

export interface ProductivePowerMetrics {
  activeProductionCells: number;
  domesticValueAddedAvgPct: number;
  importSubstitutionAnnualKes: number;
  netNewProductiveJobs: number;
  activeApprenticeships: number;
  proofToCapitalEligibleKes: number;
  capabilityAccumulationScore: number;
  multiplierChainsActive: number;
}

export interface PPEBootstrapState {
  signals: EconomicSignal[];
  cells: ProductionCell[];
  ledgers: IndustrialLedgerEntry[];
  capitalPackets: CapitalUnderwritingPacket[];
  metrics: ProductivePowerMetrics;
}

/* ==========================================================================
   HUMAN-CENTRIC CREATOR, INVESTOR & COMMUNITY FLOWS (KEMOLY & CHRISTINE)
   Effortless 1-click surface backed by quiet autonomous background agents
   ========================================================================== */

/* A movement is one line of the money ledger. Nothing here is a balance: a
   balance is the sum of the movements, and every line says who caused it. */
export type WalletMovementKind =
  | 'deposit'
  | 'investment'
  | 'withdrawal'
  | 'payout'
  | 'refund'
  | 'contribution';

/** sandbox credits at once. mpesa waits for the payment provider's confirmation. */
export type PaymentRail = 'sandbox' | 'mpesa';

export type MovementStatus = 'pending' | 'settled' | 'failed' | 'reversed';

export interface WalletMovement {
  id: string;
  actorId: string;
  kind: WalletMovementKind;
  /** Money into (+) or out of (-) this wallet, in KES. */
  amountKes: number;
  rail: PaymentRail;
  status: MovementStatus;
  referenceType: 'wallet' | 'asset' | 'work' | 'project' | null;
  referenceId: string | null;
  note: string;
  /** The payment provider's transaction code once it confirms; null before. */
  providerRef: string | null;
  createdAt: string;
  settledAt: string | null;
}

export interface UserWallet {
  actorId: string;
  /** Settled money the person can spend or withdraw. */
  cashKes: number;
  /** Money sent to a payment rail and not yet confirmed. */
  pendingKes: number;
  mintedUnits: number;
  investedKes: number;
  updatedAt: string;
}

export type AssetCategory = 'software' | 'platform' | 'industrial' | 'research' | 'service' | 'event' | 'community';

export interface AssetCollaborator {
  actorId: string;
  name: string;
  role: string;
  joinedAt: string;
}

export interface BuilderAsset {
  id: string;
  code: string;
  name: string;
  tagline: string;
  category: AssetCategory;
  ownerActorId: string | null;
  ownerName: string;
  version: string;
  progressPct: number;
  commitsCount: number;
  mintedUnits: number;
  unitPriceKes: number;
  fundingGoalKes: number;
  fundingRaisedKes: number;
  /** Roles the owner is recruiting for. */
  openRoles: string[];
  collaborators: AssetCollaborator[];
  latestCommitMsg: string;
  latestCommitHash: string;
  linkedCellId: string | null;
  status: 'building' | 'funding' | 'live';
  updatedAt: string;
}

/** A progress entry written against an asset. */
export interface AssetUpdate {
  id: string;
  assetId: string;
  actorId: string;
  authorName: string;
  message: string;
  /** How far the work stood after this update, 0-100. */
  progressAfter: number;
  version: string;
  hash: string;
  createdAt: string;
}

export type TeamRequestStatus = 'pending' | 'approved' | 'declined';

/** Someone asking to join an asset's team. */
export interface TeamRequest {
  id: string;
  assetId: string;
  actorId: string;
  actorName: string;
  role: string;
  note: string;
  status: TeamRequestStatus;
  decidedBy: string | null;
  createdAt: string;
}

export interface AssetInvestment {
  id: string;
  assetId: string;
  assetName: string;
  investorActorId: string;
  investorName: string;
  amountKes: number;
  unitsAllocated: number;
  txHash: string;
  createdAt: string;
}

export interface CommonsIdea {
  id: string;
  authorActorId: string;
  authorName: string;
  authorRole: string;
  community: IdeaCommunity;
  title: string;
  body: string;
  seekingCollaborators: boolean;
  votes: number;
  /** True when the signed-in person has already backed this idea. */
  votedByYou: boolean;
  linkedAssetId: string | null;
  createdAt: string;
}

export type IdeaCommunity = 'Builders' | 'Sociology' | 'Industrial' | 'Open Ideas';

/** A group of people pooling work, money or both around one purpose. */
export type CollectiveKind = 'chama' | 'crew' | 'research' | 'cooperative' | 'club' | 'studio';

export interface Collective {
  id: string;
  code: string;
  name: string;
  purpose: string;
  kind: CollectiveKind;
  memberCount: number;
  fundKes: number;
  monthlyKes: number | null;
  region: string;
  openToJoin: boolean;
  createdByActorId: string;
  createdByName: string;
  createdAt: string;
}

export interface CollectiveMember {
  collectiveId: string;
  actorId: string;
  actorName: string;
  role: 'chair' | 'treasurer' | 'member';
  joinedAt: string;
}

/** Where an approved agent proposal lands. */
export type ProposalTarget = 'community' | 'work' | 'knowledge';

export interface AgentProposal {
  id: string;
  agentName: string;
  /** Which agent wrote it, so the surface can name its craft. */
  agentKind: string;
  title: string;
  body: string;
  target: ProposalTarget;
  /** The record the approval would write. */
  draft: Record<string, unknown>;
  status: 'awaiting_approval' | 'approved' | 'rejected';
  requestedForActorId: string;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
  outcomeNote: string | null;
}

export interface WorkOpportunity {
  id: string;
  code: string;
  title: string;
  community: 'Builders' | 'Sociology' | 'Industrial';
  assetId: string | null;
  assetName: string | null;
  rewardKes: number;
  commitmentType: string;
  description: string;
  postedByActorId: string;
  claimedByActorId: string | null;
  claimedByName: string | null;
  status: 'open' | 'claimed' | 'completed';
  createdAt: string;
  /** Present only on an optimistic local preview before the kernel answers. */
  pending?: boolean;
}

export interface AgentAutopilotRun {
  id: string;
  agentName: string;
  triggerAction: string;
  summary: string;
  artifactHash: string;
  savedMinutes: number;
  createdAt: string;
}

export interface HumanFlowBootstrapState {
  wallet: UserWallet;
  allWallets: UserWallet[];
  assets: BuilderAsset[];
  investments: AssetInvestment[];
  ideas: CommonsIdea[];
  opportunities: WorkOpportunity[];
  movements: WalletMovement[];
  assetUpdates: AssetUpdate[];
  teamRequests: TeamRequest[];
  proposals: AgentProposal[];
  collectives: Collective[];
  collectiveMembers: CollectiveMember[];
  autopilotLog: AgentAutopilotRun[];
}

/* ------------------------------------------------------------------------- */
/* Today — the attention feed. Derived server-side from kernel state at the   */
/* session actor's visibility scope, so the client never decides what a       */
/* person is allowed to see.                                                  */
/* ------------------------------------------------------------------------- */

export type TodaySeverity = 'critical' | 'attention' | 'info';

export type TodayKind =
  | 'claim_contested'
  | 'claim_pending_review'
  | 'commitment_overdue'
  | 'commitment_due'
  | 'encumbrance_conflict'
  | 'sync_conflict'
  | 'outbox_pending'
  | 'scope_notice'
  | 'payment_pending'
  | 'team_request'
  | 'proposal';

/** Where a Today row sends the reader, so the client never guesses a route. */
export type TodayTarget =
  | { surface: 'work'; undertakingId: string | null; stratum: 'claims' | 'commitments' | 'authority' | null }
  | { surface: 'records'; lens: 'ledger' | 'claims' | 'outbox' | 'money' | null }
  | { surface: 'wallet' | 'assets' | 'community' };

export interface TodayItem {
  id: string;
  kind: TodayKind;
  severity: TodaySeverity;
  title: string;
  detail: string;
  meta: string;
  undertakingId: string | null;
  undertakingCode: string | null;
  entityId: string | null;
  actionLabel: string;
  /** The server decides where the row leads; the client only follows. */
  target: TodayTarget;
}

export interface TodayPayload {
  generatedAt: string;
  actorId: string;
  actorName: string;
  institutionName: string;
  counts: { critical: number; attention: number; info: number };
  items: TodayItem[];
  scope: {
    visibleUndertakings: number;
    totalUndertakings: number;
    redactedPrivate: number;
  };
}


