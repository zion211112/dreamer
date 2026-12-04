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
  kind: 'county_department' | 'school' | 'contractor' | 'verifier' | 'treasury' | 'cooperative';
  jurisdiction: string;
  publicKeyFingerprint: string;
  publicKeyPem: string;
  accentRole: 'authority' | 'institution' | 'federated' | 'verifier' | 'treasury';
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

export type CommunityTab = 'opportunities' | 'people' | 'knowledge';

export interface CommunityOpportunity {
  id: string;
  code: string;
  title: string;
  domain: string;
  lifecycle: string;
  leadOrganisation: string;
  plannedStart: string | null;
  plannedEnd: string | null;
  expectedOutcome: string;
}

export interface CommunityPerson {
  personId: string;
  name: string;
  email: string;
  role: string;
  organisation: string;
  organisationCode: string;
}

export interface CommunityKnowledgeItem {
  id: string;
  code: string;
  kind: string;
  title: string;
  summary: string;
  tags: string[];
  status: string;
  organisation: string;
  createdAt: string;
}

/** A knowledge/lesson record in a pilot organisation. */
export interface PilotKnowledgeRecord {
  id: string;
  code: string;
  undertakingId: string | null;
  organisationId: string;
  organisation: string;
  kind: string;
  title: string;
  summary: string;
  body: string;
  tags: string[];
  createdByPersonId: string;
  status: string;
  createdAt: string;
}

export interface CommunityResponse {
  evidenceLabel: 'PROTOTYPE';
  tab: CommunityTab;
  items: Array<CommunityOpportunity | CommunityPerson | CommunityKnowledgeItem>;
}

export type CommunityGraphKind = 'organisation' | 'person' | 'undertaking' | 'knowledge';

export interface CommunityGraphNode {
  id: string;
  kind: CommunityGraphKind;
  label: string;
  sublabel: string;
}

export interface CommunityGraphEdge {
  id: string;
  source: string;
  target: string;
  kind: 'member' | 'leads' | 'holds';
}

/**
 * A bounded slice of the actor's community graph. `totals` are true counts for the
 * whole authorised scope; `nodes` is capped server-side so a browser never has to
 * receive or lay out an unbounded network.
 */
export interface CommunityGraphResponse {
  evidenceLabel: 'PROTOTYPE';
  nodes: CommunityGraphNode[];
  edges: CommunityGraphEdge[];
  totals: {
    organisations: number;
    people: number;
    undertakings: number;
    knowledge: number;
    returned: number;
    truncated: boolean;
  };
  caps: { perOrganisation: number; maxNodes: number };
}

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

export interface UserWallet {
  actorId: string;
  cashKes: number;
  mintedUnits: number;
  investedKes: number;
  updatedAt: string;
}

export interface BuilderAsset {
  id: string;
  code: string;
  name: string;
  tagline: string;
  category: 'software' | 'platform' | 'industrial' | 'research';
  ownerActorId: string;
  ownerName: string;
  version: string;
  progressPct: number;
  commitsCount: number;
  mintedUnits: number;
  unitPriceKes: number;
  fundingGoalKes: number;
  fundingRaisedKes: number;
  openRoles: string[];
  collaborators: Array<{ actorId: string; name: string; role: string }>;
  latestCommitMsg: string;
  latestCommitHash: string;
  linkedCellId: string | null;
  status: 'building' | 'funding' | 'live';
  updatedAt: string;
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
  community: 'Builders' | 'Sociology' | 'Industrial' | 'Open Ideas';
  title: string;
  body: string;
  seekingCollaborators: boolean;
  votes: number;
  linkedAssetId: string | null;
  createdAt: string;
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
  autopilotLog: AgentAutopilotRun[];
}


