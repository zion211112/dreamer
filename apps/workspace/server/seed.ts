import type Database from 'better-sqlite3';
import { generateInstitutionKeypair } from './crypto.js';
import type { WorkflowStageDef, WorkflowTransitionDef } from '../shared/types.js';

export const BENBENOS_INSTITUTION_ID = 'INST-BENBENOS';
export const SOVEREIGNTY_WORKFLOW_ID = 'WF-SOV-BASELINE';
export const SOVEREIGNTY_WORKFLOW_VERSION = '1.0';

/**
 * The sovereignty baseline is the one undertaking every person starts with.
 * It is theirs alone — their own institution leads it — and the collective is
 * a participating institution, not an owner. The stages are the engine's real
 * stage ids so the ordinary commands (bind, log, claim, verify) move it.
 */
export const STAGES: WorkflowStageDef[] = [
  {
    id: 'declare',
    label: 'Declare',
    phase: 1,
    requiredAuthority: 'author_undertaking',
    minEvidenceArtifacts: 1,
    slaHours: 168,
    enforceSeparationOfDuties: false,
    escalationTarget: 'BenbenOS',
    reopenable: true,
  },
  {
    id: 'mobilise',
    label: 'Mobilise',
    phase: 2,
    requiredAuthority: 'bind_commitment',
    minEvidenceArtifacts: 1,
    slaHours: 336,
    enforceSeparationOfDuties: false,
    escalationTarget: 'BenbenOS',
    reopenable: true,
  },
  {
    id: 'execute_coordinate',
    label: 'Execute',
    phase: 3,
    requiredAuthority: 'log_field_activity',
    minEvidenceArtifacts: 1,
    slaHours: 720,
    enforceSeparationOfDuties: false,
    escalationTarget: 'BenbenOS',
    reopenable: true,
  },
  {
    id: 'capture_assure',
    label: 'Assure',
    phase: 4,
    requiredAuthority: 'submit_completion_claim',
    minEvidenceArtifacts: 2,
    slaHours: 168,
    enforceSeparationOfDuties: true,
    escalationTarget: 'BenbenOS',
    reopenable: true,
  },
  {
    id: 'realise_compound',
    label: 'Realise',
    phase: 5,
    requiredAuthority: 'verify_claim',
    minEvidenceArtifacts: 1,
    slaHours: 720,
    enforceSeparationOfDuties: true,
    escalationTarget: 'BenbenOS',
    reopenable: false,
  },
];

export const TRANSITIONS: WorkflowTransitionDef[] = [
  { id: 't-declare-mobilise', from: 'declare', to: 'mobilise', command: 'bind_commitment', label: 'Bind a promise', guardExpression: 'capability named', requiredPermission: 'bind_commitment' },
  { id: 't-mobilise-execute', from: 'mobilise', to: 'execute_coordinate', command: 'log_field_activity', label: 'Start the work', guardExpression: 'commitment bound', requiredPermission: 'log_field_activity' },
  { id: 't-execute-assure', from: 'execute_coordinate', to: 'capture_assure', command: 'submit_completion_claim', label: 'Claim completion', guardExpression: 'evidence attached', requiredPermission: 'submit_completion_claim' },
  { id: 't-assure-realise', from: 'capture_assure', to: 'realise_compound', command: 'verify_claim', label: 'Have it verified', guardExpression: 'independent verifier', requiredPermission: 'verify_claim' },
];

const BUILDERS = [
  {
    id: 'ACT-KEMOLY',
    name: 'Kemoly Murage',
    role: 'Systems Engineer',
    monogram: 'KM',
    capabilities: ['operating systems', 'neural networks', 'from-scratch engineering'],
    certifications: [],
    permissions: ['publish_knowledge', 'studio_author', 'verify_claim', 'log_field_activity'],
    summary:
      'Building BenbenOS 1.0 — the shell and the homemade neural network inside it, written without frameworks and without a cloud. Publishes what compiles and what breaks.',
  },
  {
    id: 'ACT-CHRISTINE',
    name: 'Christine Wathimu',
    role: 'Political Scientist & Sociologist',
    monogram: 'CW',
    capabilities: ['political science', 'sociology', 'cultural identity research'],
    certifications: [],
    permissions: ['publish_knowledge'],
    summary:
      'Researching where cultural identity roots intersect with the modern world — how people keep a self while the systems around them standardise. Looking for collaborators who can bring lived cases, not just theory.',
  },
  {
    id: 'ACT-PETERSON',
    name: 'Peterson Njogu',
    role: 'Farmer',
    monogram: 'PN',
    capabilities: ['macadamia growing', 'smallholder farming', 'harvest grading'],
    certifications: [],
    permissions: ['publish_knowledge', 'log_field_activity'],
    summary:
      'Farms four acres. Has macadamia to sell and wants agribusiness expertise: what four acres can actually earn beyond the raw nut price.',
  },
];

/**
 * Seed the kernel with exactly one real institution: BenbenOS — the collective
 * that builds the BenbenOS operating system and the APT-LABS platform.
 */
export function seedIfEmpty(db: Database.Database): void {
  const existing = db.prepare('SELECT COUNT(*) as c FROM institutions').get() as { c: number };
  if (existing.c > 0) return;

  const kp = generateInstitutionKeypair();
  db.prepare(
    `INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    BENBENOS_INSTITUTION_ID,
    'BENBENOS',
    'BenbenOS',
    'builder_collective',
    'Self-hosted',
    kp.fingerprint,
    kp.publicKeyPem,
    kp.privateKeyPem,
    'authority',
    'Core software, operating-system, and productive-asset engineering collective building BenbenOS and APT-LABS.'
  );
}

/**
 * The collective's founding builders and the sovereignty-baseline workflow.
 * Idempotent: every person who signs in sees the same three people, never a
 * growing pile of demo records.
 */
export function seedCollective(db: Database.Database): void {
  seedIfEmpty(db);
  const now = new Date().toISOString();

  const insertActor = db.prepare(
    `INSERT OR IGNORE INTO actors (id, name, role, institution_id, actor_type, monogram, capabilities_json, certifications_json, permissions_json, summary)
     VALUES (?, ?, ?, ?, 'human', ?, ?, ?, ?, ?)`
  );
  for (const person of BUILDERS) {
    insertActor.run(
      person.id,
      person.name,
      person.role,
      BENBENOS_INSTITUTION_ID,
      person.monogram,
      JSON.stringify(person.capabilities),
      JSON.stringify(person.certifications),
      JSON.stringify(person.permissions),
      person.summary
    );
  }

  const workflow = db
    .prepare('SELECT COUNT(*) as c FROM workflow_definitions WHERE id = ?')
    .get(SOVEREIGNTY_WORKFLOW_ID) as { c: number };
  if (workflow.c === 0) {
    db.prepare(
      `INSERT INTO workflow_definitions (id, code, name, domain_pack_id, version, status, stages_json, transitions_json, mandatory_evidence_json, created_by, published_at, created_at)
       VALUES (?, 'SOV-BASELINE', 'Sovereignty Baseline', 'sovereignty', ?, 'published', ?, ?, ?, 'ACT-KEMOLY', ?, ?)`
    ).run(
      SOVEREIGNTY_WORKFLOW_ID,
      SOVEREIGNTY_WORKFLOW_VERSION,
      JSON.stringify(STAGES),
      JSON.stringify(TRANSITIONS),
      JSON.stringify([
        'The capability in your own words',
        'The asset or place it is practised',
        'One thing you need from the network',
      ]),
      now,
      now
    );
  }
}

/**
 * Seed the sovereignty-baseline workflow if it is not yet present. A person
 * opening personal work needs this workflow to exist; the app boot path does
 * this via seedCollective, but a fresh workspace (or a test) may not have run
 * it yet, so callers that create personal undertakings can ensure it directly.
 */
export function ensureSovereigntyWorkflow(
  db: Database.Database,
  createdByActorId: string
): void {
  const now = new Date().toISOString();
  const workflow = db
    .prepare('SELECT COUNT(*) as c FROM workflow_definitions WHERE id = ?')
    .get(SOVEREIGNTY_WORKFLOW_ID) as { c: number };
  if (workflow.c !== 0) return;
  db.prepare(
    `INSERT INTO workflow_definitions (id, code, name, domain_pack_id, version, status, stages_json, transitions_json, mandatory_evidence_json, created_by, published_at, created_at)
     VALUES (?, 'SOV-BASELINE', 'Sovereignty Baseline', 'sovereignty', ?, 'published', ?, ?, ?, ?, ?, ?)`
  ).run(
    SOVEREIGNTY_WORKFLOW_ID,
    SOVEREIGNTY_WORKFLOW_VERSION,
    JSON.stringify(STAGES),
    JSON.stringify(TRANSITIONS),
    JSON.stringify([
      'The capability in your own words',
      'The asset or place it is practised',
      'One thing you need from the network',
    ]),
    createdByActorId,
    now,
    now
  );
}

/**
 * Every person starts with one undertaking of their own: their sovereignty
 * baseline. Held by them, anchored by the collective, and empty of promises
 * until they make one.
 */
export function ensurePersonalBaseline(
  db: Database.Database,
  actorId: string,
  actorName: string,
  institutionId: string
): string {
  seedCollective(db);
  const existing = db
    .prepare('SELECT id FROM undertakings WHERE accountable_actor_id = ? AND workflow_id = ?')
    .get(actorId, SOVEREIGNTY_WORKFLOW_ID) as { id: string } | undefined;
  if (existing) return existing.id;

  const now = new Date().toISOString();
  const suffix = actorId.replace('ACT-', '').slice(0, 8).toUpperCase();
  const id = `UND-SOV-${suffix}`;
  db.prepare(
    `INSERT OR IGNORE INTO undertakings (id, code, title, purpose, domain_pack_id, workflow_id, workflow_version, current_stage, lead_institution_id, accountable_actor_id, origin_intention_id, budget_envelope_kes, external_erp_ref, lifecycle_state, obligation_state, execution_state, assurance_state, mandate_text, acceptance_criteria_json, participating_institutions_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'sovereignty', ?, ?, 'declare', ?, ?, NULL, 0, NULL, 'authorised', 'unbound', 'not_started', 'unverified', ?, ?, ?, ?, ?)`
  ).run(
    id,
    `SOV-${suffix}`,
    'Your sovereignty baseline',
    `Name the capability you can be paid for, the asset it is practised on, and what you need from the network. ${actorName} holds this; BenbenOS anchors it. Nothing here binds you to the collective — it makes you legible to it.`,
    SOVEREIGNTY_WORKFLOW_ID,
    SOVEREIGNTY_WORKFLOW_VERSION,
    institutionId,
    actorId,
    'Held by the person. Anchored by BenbenOS so the record outlives any single platform.',
    JSON.stringify([
      { id: 'capability', label: 'One capability named in your own words', satisfied: false, standardRef: null },
      { id: 'asset', label: 'One asset you control named, with where it is', satisfied: false, standardRef: null },
      { id: 'need', label: 'One thing you need from the network stated plainly', satisfied: false, standardRef: null },
    ]),
    JSON.stringify([institutionId, BENBENOS_INSTITUTION_ID]),
    now,
    now
  );
  return id;
}
