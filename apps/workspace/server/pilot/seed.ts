import type Database from 'better-sqlite3';
import { hashPassword, newId } from './security.js';
import { PilotService } from './service.js';

const nowIso = (): string => new Date().toISOString();

/**
 * DEMO DATA — synthetic. The organisations and people below are fictitious and
 * have not agreed to participate. Every code and email carries the DEMO marker.
 * This seed refuses to run in production unless PILOT_ALLOW_DEMO_SEED=1.
 */
export const DEMO_PASSWORD = 'PilotDemo!2026';

/**
 * Remove pilot records for a demo reset. This never touches the prototype
 * kernel tables. It is deliberately explicit: no request path calls it.
 */
export function resetPilotData(db: Database.Database): void {
  const tx = db.transaction(() => {
    db.exec(`
      DROP TRIGGER IF EXISTS pilot_events_no_delete;
      DELETE FROM pilot_evidence;
      DELETE FROM pilot_work_dependencies;
      DELETE FROM pilot_work_items;
      DELETE FROM pilot_commitments;
      DELETE FROM pilot_participants;
      DELETE FROM pilot_invitations;
      DELETE FROM pilot_asset_allocations;
      DELETE FROM pilot_assets;
      DELETE FROM pilot_knowledge;
      DELETE FROM pilot_activity_events;
      DELETE FROM pilot_sessions;
      DELETE FROM pilot_memberships;
      DELETE FROM pilot_undertakings;
      DELETE FROM pilot_organisations;
      DELETE FROM pilot_persons;
      DELETE FROM pilot_login_attempts;
    `);
  });
  tx();
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS pilot_events_no_update
      BEFORE UPDATE ON pilot_activity_events
      BEGIN SELECT RAISE(ABORT, 'pilot_activity_events is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS pilot_events_no_delete
      BEFORE DELETE ON pilot_activity_events
      BEGIN SELECT RAISE(ABORT, 'pilot_activity_events is append-only'); END;
  `);
}

export interface DemoAccount {
  email: string;
  displayName: string;
  role: string;
  organisation: string;
}

export interface DemoSeedResult {
  skipped: boolean;
  accounts: DemoAccount[];
  undertakings: Array<{ code: string; title: string; lifecycle: string }>;
}

interface PersonSpec {
  key: string;
  email: string;
  name: string;
  orgKey: string;
  role: 'org_admin' | 'undertaking_lead' | 'contributor' | 'reviewer' | 'observer';
  operator?: boolean;
}

/**
 * Workspace sign-ins. These are the kernel's own demo cast, each linked to the
 * actor it already appears as in the workspace records, so a signed-in person
 * never sees a different name in the top bar.
 */
const WORKSPACE_PEOPLE: Array<{
  email: string;
  name: string;
  role: string;
  kernelActorId: string;
  operator?: boolean;
}> = [
  { email: 'wanjiku@demo.aptlabs.local', name: 'Dr. Wanjiku Njoroge', role: 'Institutional lead', kernelActorId: 'ACT-WANJIKU' },
  { email: 'amina@demo.aptlabs.local', name: 'Eng. Amina Odhiambo', role: 'Independent verifier', kernelActorId: 'ACT-AMINA' },
  { email: 'kiprop@demo.aptlabs.local', name: 'Samuel Kiprop', role: 'Contractor', kernelActorId: 'ACT-KIPROP' },
  { email: 'kamau@demo.aptlabs.local', name: 'Eng. David Kamau', role: 'Facilities coordinator', kernelActorId: 'ACT-KAMAU' },
  { email: 'muthoni@demo.aptlabs.local', name: 'Grace Muthoni', role: 'School custodian', kernelActorId: 'ACT-MUTHONI' },
  { email: 'mwangi@demo.aptlabs.local', name: 'Peter Mwangi', role: 'Finance controller', kernelActorId: 'ACT-MWANGI' },
  { email: 'nadia@demo.aptlabs.local', name: 'Nadia Osei', role: 'Platform operator', kernelActorId: 'ACT-NADIA', operator: true },
];

const ORGS = [
  { key: 'buyer', code: 'ORG-DEMO-0001', name: 'Kirinyaga County Nutrition Agency (DEMO)', kind: 'public_body', jurisdiction: 'Kirinyaga County, Kenya' },
  { key: 'coop', code: 'ORG-DEMO-0002', name: 'Mwea Growers Cooperative (DEMO)', kind: 'cooperative', jurisdiction: 'Mwea, Kirinyaga County' },
  { key: 'aggregator', code: 'ORG-DEMO-0003', name: 'Sagana Aggregation Ltd (DEMO)', kind: 'enterprise', jurisdiction: 'Sagana, Kirinyaga County' },
  { key: 'transport', code: 'ORG-DEMO-0004', name: 'Mwea Transport SACCO (DEMO)', kind: 'cooperative', jurisdiction: 'Mwea, Kirinyaga County' },
  { key: 'storage', code: 'ORG-DEMO-0005', name: 'Kutus Cold Storage (DEMO)', kind: 'enterprise', jurisdiction: 'Kutus, Kirinyaga County' },
  { key: 'rig', code: 'ORG-DEMO-0006', name: 'Kutus Fabrication Rig (DEMO)', kind: 'enterprise', jurisdiction: 'Kutus, Kirinyaga County' },
  { key: 'gradlab', code: 'ORG-DEMO-0007', name: 'Kirinyaga Graduate Research Lab (DEMO)', kind: 'university', jurisdiction: 'Kirinyaga County, Kenya' },
  { key: 'youthcrew', code: 'ORG-DEMO-0008', name: 'Mwea Youth Crew (DEMO)', kind: 'cooperative', jurisdiction: 'Mwea, Kirinyaga County' },
];

const PEOPLE: PersonSpec[] = [
  { key: 'operator', email: 'operator@demo.aptlabs.local', name: 'Amina Hassan', orgKey: 'buyer', role: 'observer', operator: true },
  { key: 'buyerAdmin', email: 'faith.njeri@demo.aptlabs.local', name: 'Dr. Faith Njeri', orgKey: 'buyer', role: 'org_admin' },
  { key: 'buyerReviewer', email: 'samuel.otieno@demo.aptlabs.local', name: 'Samuel Otieno', orgKey: 'buyer', role: 'reviewer' },
  { key: 'coopAdmin', email: 'grace.wanjiru@demo.aptlabs.local', name: 'Grace Wanjiru', orgKey: 'coop', role: 'org_admin' },
  { key: 'coopMember', email: 'peter.mwangi@demo.aptlabs.local', name: 'Peter Mwangi', orgKey: 'coop', role: 'contributor' },
  { key: 'aggregatorAdmin', email: 'joseph.kariuki@demo.aptlabs.local', name: 'Joseph Kariuki', orgKey: 'aggregator', role: 'org_admin' },
  { key: 'transportAdmin', email: 'alice.wambui@demo.aptlabs.local', name: 'Alice Wambui', orgKey: 'transport', role: 'org_admin' },
  { key: 'storageAdmin', email: 'daniel.mutua@demo.aptlabs.local', name: 'Daniel Mutua', orgKey: 'storage', role: 'org_admin' },
  { key: 'rigAdmin', email: 'rig@demo.aptlabs.local', name: 'Rig Operator (DEMO)', orgKey: 'rig', role: 'org_admin' },
  { key: 'graduate', email: 'graduate@demo.aptlabs.local', name: 'Graduate Researcher (DEMO)', orgKey: 'gradlab', role: 'contributor' },
  { key: 'dropout', email: 'dropout@demo.aptlabs.local', name: 'Dropout Job Seeker (DEMO)', orgKey: 'youthcrew', role: 'contributor' },
];

function insertPerson(db: Database.Database, spec: PersonSpec, passwordHash: string): string {
  const id = newId('per');
  const now = nowIso();
  db.prepare(
    `INSERT INTO pilot_persons (id, email, display_name, password_hash, status, is_operator, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'active', ?, ?, ?)`
  ).run(id, spec.email, spec.name, passwordHash, spec.operator ? 1 : 0, now, now);
  return id;
}

function insertWorkspacePerson(
  db: Database.Database,
  spec: (typeof WORKSPACE_PEOPLE)[number],
  passwordHash: string
): string {
  const now = nowIso();
  const id = newId('per');
  db.prepare(
    `INSERT INTO pilot_persons
       (id, email, display_name, password_hash, kernel_actor_id, status, is_operator, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`
  ).run(id, spec.email, spec.name, passwordHash, spec.kernelActorId, spec.operator ? 1 : 0, now, now);
  return id;
}

export function seedPilotDemo(db: Database.Database): DemoSeedResult {
  const existing = db.prepare('SELECT COUNT(*) AS c FROM pilot_persons').get() as { c: number };
  if (existing.c > 0) {
    const undertakings = db
      .prepare('SELECT code, title, lifecycle FROM pilot_undertakings ORDER BY created_at')
      .all() as Array<{ code: string; title: string; lifecycle: string }>;
    return { skipped: true, accounts: [], undertakings };
  }
  if ((process.env.NODE_ENV || 'development') === 'production' && process.env.PILOT_ALLOW_DEMO_SEED !== '1') {
    throw new Error('Refusing to seed DEMO accounts in production. Set PILOT_ALLOW_DEMO_SEED=1 only for a demo environment.');
  }

  const service = new PilotService(db);
  const passwordHash = hashPassword(DEMO_PASSWORD);
  const now = nowIso();
  const orgIdByKey = new Map<string, string>();
  const personIdByKey = new Map<string, string>();

  const tx = db.transaction(() => {
    for (const person of PEOPLE) {
      personIdByKey.set(person.key, insertPerson(db, person, passwordHash));
    }
    const workspacePersonIdByKey = new Map<string, string>();
    for (const person of WORKSPACE_PEOPLE) {
      workspacePersonIdByKey.set(person.email, insertWorkspacePerson(db, person, passwordHash));
    }
    const operatorId = personIdByKey.get('operator')!;
    for (const org of ORGS) {
      const id = newId('org');
      orgIdByKey.set(org.key, id);
      db.prepare(
        `INSERT INTO pilot_organisations (id, code, name, kind, jurisdiction, status, created_by_person_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`
      ).run(id, org.code, org.name, org.kind, org.jurisdiction, operatorId, now, now);
    }
    for (const person of PEOPLE) {
      db.prepare(
        `INSERT INTO pilot_memberships (id, organisation_id, person_id, role, status, created_at)
         VALUES (?, ?, ?, ?, 'active', ?)`
      ).run(newId('mem'), orgIdByKey.get(person.orgKey)!, personIdByKey.get(person.key)!, person.role, now);
    }
    // Link the workspace demo cast to organisations so session-bound accounts
    // see the live demo data instead of an empty shell. wanjiku (institutional
    // lead) anchors the buyer org; others take roles matching their function.
    const workspaceRoleByOrg: Array<{ email: string; orgKey: string; role: string }> = [
      { email: 'wanjiku@demo.aptlabs.local', orgKey: 'buyer', role: 'org_admin' },
      { email: 'amina@demo.aptlabs.local', orgKey: 'buyer', role: 'reviewer' },
      { email: 'kiprop@demo.aptlabs.local', orgKey: 'coop', role: 'contributor' },
      { email: 'kamau@demo.aptlabs.local', orgKey: 'storage', role: 'contributor' },
      { email: 'muthoni@demo.aptlabs.local', orgKey: 'buyer', role: 'observer' },
      { email: 'mwangi@demo.aptlabs.local', orgKey: 'buyer', role: 'contributor' },
      { email: 'nadia@demo.aptlabs.local', orgKey: 'buyer', role: 'observer' },
    ];
    for (const link of workspaceRoleByOrg) {
      const personId = workspacePersonIdByKey.get(link.email);
      const orgId = orgIdByKey.get(link.orgKey);
      if (!personId || !orgId) continue;
      db.prepare(
        `INSERT INTO pilot_memberships (id, organisation_id, person_id, role, status, created_at)
         VALUES (?, ?, ?, ?, 'active', ?)`
      ).run(newId('mem'), orgId, personId, link.role, now);
    }
  });
  tx();

  const buyer = orgIdByKey.get('buyer')!;
  const coop = orgIdByKey.get('coop')!;
  const aggregator = orgIdByKey.get('aggregator')!;
  const transport = orgIdByKey.get('transport')!;
  const storage = orgIdByKey.get('storage')!;
  const buyerAdmin = personIdByKey.get('buyerAdmin')!;
  const reviewer = personIdByKey.get('buyerReviewer')!;
  const coopAdmin = personIdByKey.get('coopAdmin')!;
  const coopMember = personIdByKey.get('coopMember')!;
  const aggregatorAdmin = personIdByKey.get('aggregatorAdmin')!;
  const transportAdmin = personIdByKey.get('transportAdmin')!;
  const storageAdmin = personIdByKey.get('storageAdmin')!;

  // -------------------------------------------------------------------------
  // LIVE DEMO UNDERTAKING — in flight, with a shortfall and pending review.
  // -------------------------------------------------------------------------
  const live = service.createUndertaking(buyerAdmin, {
    leadOrganisationId: buyer,
    title: 'Institutional green gram delivery — Term 1 school nutrition (DEMO)',
    description:
      'Aggregate, grade, store, transport and deliver 8,000 kg of Grade A green grams to 42 public primary schools in Kirinyaga County within the Term 1 delivery window. Synthetic demonstration records.',
    domain: 'agriculture',
    expectedOutcome:
      '8,000 kg of Grade A green grams received and accepted at the county stores, with settlement recorded and no unresolved quality exception.',
    acceptanceConditions:
      'Moisture at or below 13.0%. Foreign matter at or below 1.0%. Delivery within the window 2026-12-03 to 2026-12-12. Buyer receipt signed per consignment.',
    location: 'Kirinyaga County, Kenya',
    plannedStart: '2026-11-20',
    plannedEnd: '2026-12-20',
    budgetAmount: 986000,
    budgetCurrency: 'KES',
  });
  const liveId = live.id;

  service.addParticipant(buyerAdmin, liveId, { organisationId: coop, role: 'contributor' });
  service.addParticipant(buyerAdmin, liveId, { organisationId: aggregator, role: 'contributor' });
  service.addParticipant(buyerAdmin, liveId, { organisationId: transport, role: 'contributor' });
  service.addParticipant(buyerAdmin, liveId, { organisationId: storage, role: 'contributor' });
  service.addParticipant(buyerAdmin, liveId, {
    organisationId: buyer,
    role: 'reviewer',
    personId: reviewer,
  });

  const supply = service.createCommitment(coopAdmin, liveId, {
    title: 'Supply 8,000 kg of graded green grams',
    description: 'Mwea Growers Cooperative delivers cleaned, graded green grams to the Sagana aggregation point.',
    deliverable: '8,000 kg Grade A green grams, moisture ≤13.0%, foreign matter ≤1.0%',
    quantity: 8000,
    unit: 'kg',
    dueDate: '2026-12-04',
    committingOrganisationId: coop,
    receivingOrganisationId: aggregator,
    reviewerPersonId: reviewer,
    acceptanceCriteria: 'Weight ticket and grading certificate issued by an accredited grader.',
    evidenceRequired: 'Grading certificate, weighbridge ticket',
  });
  const aggregation = service.createCommitment(aggregatorAdmin, liveId, {
    title: 'Aggregate and reconcile intake quantities',
    description: 'Sagana Aggregation receives, weighs and reconciles the cooperative delivery against the commitment.',
    deliverable: 'Intake reconciliation sheet per lot',
    dueDate: '2026-12-05',
    committingOrganisationId: aggregator,
    receivingOrganisationId: buyer,
    reviewerPersonId: reviewer,
    acceptanceCriteria: 'Signed intake sheet reconciled to the weighbridge ticket.',
    evidenceRequired: 'Intake reconciliation sheet',
  });
  const storageCommitment = service.createCommitment(storageAdmin, liveId, {
    title: 'Reserve 40 m³ of cold storage for the delivery window',
    description: 'Kutus Cold Storage reserves capacity at 8–10 °C for the full aggregation and dispatch window.',
    deliverable: '40 m³ reserved, temperature log available on request',
    quantity: 40,
    unit: 'm³',
    dueDate: '2026-12-03',
    committingOrganisationId: storage,
    receivingOrganisationId: aggregator,
    reviewerPersonId: reviewer,
    acceptanceCriteria: 'Written reservation and temperature log.',
    evidenceRequired: 'Reservation confirmation',
  });
  const transportCommitment = service.createCommitment(transportAdmin, liveId, {
    title: 'Deliver two 8-tonne consignments to county stores',
    description: 'Mwea Transport SACCO provides two covered 8-tonne vehicles and delivers to the county stores.',
    deliverable: 'Two consignments delivered with signed delivery notes',
    quantity: 2,
    unit: 'consignments',
    dueDate: '2026-12-12',
    committingOrganisationId: transport,
    receivingOrganisationId: buyer,
    reviewerPersonId: reviewer,
    acceptanceCriteria: 'Signed delivery note per consignment and dispatch photographs.',
    evidenceRequired: 'Delivery note, dispatch photograph',
  });
  const shortfall = service.createCommitment(coopAdmin, liveId, {
    title: 'Replace 400 kg sub-standard lot',
    description:
      'A 400 kg lot graded at 13.8% moisture. The cooperative replaces it before the final consignment; the rejected lot is retained in records.',
    deliverable: '400 kg replacement lot meeting Grade A specification',
    quantity: 400,
    unit: 'kg',
    dueDate: '2026-12-09',
    committingOrganisationId: coop,
    receivingOrganisationId: aggregator,
    reviewerPersonId: reviewer,
    acceptanceCriteria: 'Replacement grading certificate at or below 13.0% moisture.',
    evidenceRequired: 'Replacement grading certificate',
  });

  for (const commitment of [supply, aggregation, storageCommitment, transportCommitment, shortfall]) {
    service.transitionCommitment(buyerAdmin, commitment.id, { to: 'accepted' });
  }
  service.transitionCommitment(coopAdmin, supply.id, { to: 'in_progress' });
  service.transitionCommitment(aggregatorAdmin, aggregation.id, { to: 'in_progress' });
  service.transitionCommitment(storageAdmin, storageCommitment.id, { to: 'in_progress' });
  service.transitionCommitment(coopAdmin, shortfall.id, { to: 'in_progress' });

  const intakeWork = service.createWorkItem(aggregatorAdmin, liveId, {
    title: 'Reconcile cooperative intake at Sagana',
    description: 'Weigh each lot, reconcile against the cooperative commitment, and submit the intake sheet.',
    commitmentId: aggregation.id,
    ownerPersonId: aggregatorAdmin,
    assigneePersonId: aggregatorAdmin,
    priority: 'high',
    dueDate: '2026-12-05',
    acceptanceCriteria: 'Intake sheet reconciled to weighbridge ticket and signed by the aggregator.',
  });
  const gradingWork = service.createWorkItem(coopAdmin, liveId, {
    title: 'Issue grading certificate for lot MW-2291',
    description: 'Accredited grader tests moisture and foreign matter for lot MW-2291.',
    commitmentId: supply.id,
    ownerPersonId: coopAdmin,
    assigneePersonId: coopMember,
    priority: 'high',
    dueDate: '2026-12-04',
    acceptanceCriteria: 'Certificate states moisture and foreign matter against the specification.',
  });
  const storageWork = service.createWorkItem(storageAdmin, liveId, {
    title: 'Confirm cold room reservation and temperature log',
    commitmentId: storageCommitment.id,
    ownerPersonId: storageAdmin,
    assigneePersonId: storageAdmin,
    priority: 'medium',
    dueDate: '2026-12-03',
    acceptanceCriteria: 'Reservation reference and a 24-hour temperature log.',
  });
  const replacementWork = service.createWorkItem(coopAdmin, liveId, {
    title: 'Deliver 400 kg replacement lot',
    description: 'Replace the rejected 400 kg lot and submit the new grading certificate.',
    commitmentId: shortfall.id,
    ownerPersonId: coopAdmin,
    assigneePersonId: coopMember,
    priority: 'critical',
    dueDate: '2026-12-09',
    acceptanceCriteria: 'Replacement certificate at or below 13.0% moisture.',
  });
  const dispatchWork = service.createWorkItem(transportAdmin, liveId, {
    title: 'Dispatch consignment 1 to county stores',
    commitmentId: transportCommitment.id,
    ownerPersonId: transportAdmin,
    assigneePersonId: transportAdmin,
    priority: 'high',
    dueDate: '2026-12-10',
    acceptanceCriteria: 'Signed delivery note and dispatch photographs.',
    dependsOn: [gradingWork.id, storageWork.id],
  });
  const receiptWork = service.createWorkItem(buyerAdmin, liveId, {
    title: 'Inspect and record buyer acceptance',
    commitmentId: transportCommitment.id,
    ownerPersonId: buyerAdmin,
    assigneePersonId: buyerAdmin,
    priority: 'high',
    dueDate: '2026-12-12',
    acceptanceCriteria: 'Acceptance note per consignment with quantity and quality observations.',
    dependsOn: [dispatchWork.id],
  });
  const settlementWork = service.createWorkItem(buyerAdmin, liveId, {
    title: 'Record settlement of KES 784,000',
    commitmentId: supply.id,
    ownerPersonId: buyerAdmin,
    assigneePersonId: buyerAdmin,
    priority: 'medium',
    dueDate: '2026-12-18',
    acceptanceCriteria: 'Settlement reference matched to the accepted consignments.',
    dependsOn: [receiptWork.id],
  });
  const reviewWork = service.createWorkItem(buyerAdmin, liveId, {
    title: 'Final operational review and lessons record',
    ownerPersonId: buyerAdmin,
    assigneePersonId: buyerAdmin,
    priority: 'low',
    dueDate: '2026-12-20',
    acceptanceCriteria: 'Lessons captured as a reusable knowledge record.',
    dependsOn: [settlementWork.id],
  });

  service.transitionWorkItem(buyerAdmin, intakeWork.id, { to: 'in_progress' });
  service.transitionWorkItem(coopMember, gradingWork.id, { to: 'in_progress' });
  service.transitionWorkItem(storageAdmin, storageWork.id, { to: 'in_progress' });
  service.transitionWorkItem(coopMember, replacementWork.id, { to: 'in_progress' });
  service.transitionWorkItem(transportAdmin, dispatchWork.id, { to: 'in_progress' });

  // Evidence: intake verified, storage verified, grading rejected then resubmitted.
  service.submitEvidence(aggregatorAdmin, liveId, {
    workItemId: intakeWork.id,
    commitmentId: aggregation.id,
    kind: 'document',
    description: 'Intake reconciliation sheet SG-AGG-118, 7,600 kg received across two lots.',
    content: 'Lot MW-2291: 4,000 kg. Lot MW-2292: 3,600 kg. Weighbridge tickets WB-5511 and WB-5512 attached.',
  });
  const intakeEvidence = db
    .prepare('SELECT id FROM pilot_evidence WHERE undertaking_id = ? ORDER BY submitted_at DESC LIMIT 1')
    .get(liveId) as { id: string };
  service.reviewEvidence(reviewer, intakeEvidence.id, {
    decision: 'verified',
    notes: 'Weighbridge tickets reconciled to the intake sheet. Quantities agree.',
  });
  service.transitionWorkItem(buyerAdmin, intakeWork.id, { to: 'submitted' });
  service.transitionWorkItem(buyerAdmin, intakeWork.id, { to: 'accepted' });

  service.submitEvidence(storageAdmin, liveId, {
    workItemId: storageWork.id,
    commitmentId: storageCommitment.id,
    kind: 'document',
    description: 'Cold room CR-2 reserved, bay 4, 40 m³ at 9 °C.',
    content: 'Reservation KCS-2026-1187. Temperature log for 2026-11-28 to 2026-12-01 attached.',
  });
  const storageEvidence = db
    .prepare('SELECT id FROM pilot_evidence WHERE undertaking_id = ? ORDER BY submitted_at DESC LIMIT 1')
    .get(liveId) as { id: string };
  service.reviewEvidence(reviewer, storageEvidence.id, {
    decision: 'verified',
    notes: 'Reservation confirmed with the store supervisor; temperature log within range.',
  });
  service.transitionWorkItem(buyerAdmin, storageWork.id, { to: 'submitted' });
  service.transitionWorkItem(buyerAdmin, storageWork.id, { to: 'accepted' });

  service.submitEvidence(coopMember, liveId, {
    workItemId: gradingWork.id,
    commitmentId: supply.id,
    kind: 'test_result',
    description: 'Grading certificate MW-2291: moisture 13.8%, foreign matter 0.7%.',
    content: 'Accredited grader ref KEPHIS-G-2291. Moisture reading averaged over three samples.',
  });
  const firstGrading = db
    .prepare('SELECT id FROM pilot_evidence WHERE undertaking_id = ? ORDER BY submitted_at DESC LIMIT 1')
    .get(liveId) as { id: string };
  service.reviewEvidence(reviewer, firstGrading.id, {
    decision: 'rejected',
    notes: 'Moisture 13.8% exceeds the 13.0% acceptance condition. Lot MW-2291 cannot be accepted; replace or re-dry and resubmit.',
  });
  service.submitEvidence(coopMember, liveId, {
    workItemId: gradingWork.id,
    commitmentId: supply.id,
    kind: 'test_result',
    description: 'Grading certificate MW-2291-R: moisture 12.6%, foreign matter 0.6%.',
    content: 'Re-dried lot re-tested on 2026-12-01. Grader ref KEPHIS-G-2314.',
  });
  service.transitionWorkItem(coopMember, gradingWork.id, { to: 'submitted' });

  // DRAFT → FORMING → READY → ACTIVE using the real guard logic.
  service.transitionUndertaking(buyerAdmin, liveId, { to: 'forming' });
  service.transitionUndertaking(buyerAdmin, liveId, { to: 'ready' });
  service.transitionUndertaking(buyerAdmin, liveId, { to: 'active' });

  // Dispatch is blocked after activation: a live undertaking can carry blocked
  // work without pretending it is ready.
  service.transitionWorkItem(transportAdmin, dispatchWork.id, {
    to: 'blocked',
    reason: 'Dispatch waits on the replacement grading certificate and the storage confirmation.',
  });

  // Assets and the operational record.
  service.createAsset(storageAdmin, storage, {
    name: 'Cold room CR-2 (bay 4)',
    assetType: 'cold_storage',
    location: 'Kutus, Kirinyaga County',
    availability: 'reserved',
    condition: 'operational',
    permittedUse: 'Perishable and dry produce storage between 8 and 12 °C.',
  });
  service.createAsset(transportAdmin, transport, {
    name: '8-tonne covered truck KDJ 441X',
    assetType: 'vehicle',
    location: 'Mwea depot',
    availability: 'assigned',
    condition: 'operational',
    permittedUse: 'Institutional consignments within Kirinyaga and adjacent counties.',
  });
  service.createAsset(coopAdmin, coop, {
    name: 'Moisture meter PM-450',
    assetType: 'measurement_instrument',
    location: 'Mwea grading shed',
    availability: 'available',
    condition: 'operational',
    permittedUse: 'Grain moisture measurement; calibration due 2027-02-01.',
  });

  // -------------------------------------------------------------------------
  // COMPLETED UNDERTAKING — proves closure, outcome metrics and memory.
  // -------------------------------------------------------------------------
  const completed = service.createUndertaking(buyerAdmin, {
    leadOrganisationId: buyer,
    title: 'Kutus store cold room commissioning (DEMO)',
    description:
      'Commission the 40 m³ cold room at Kutus store, including temperature validation and operator handover. Synthetic demonstration record.',
    domain: 'infrastructure',
    expectedOutcome: 'Cold room holds 8–12 °C for 72 hours and two store operators are signed off.',
    acceptanceConditions: '72-hour temperature log within range. Handover checklist signed. Operators assessed.',
    location: 'Kutus, Kirinyaga County',
    plannedStart: '2026-10-05',
    plannedEnd: '2026-11-14',
    budgetAmount: 412000,
    budgetCurrency: 'KES',
  });
  service.addParticipant(buyerAdmin, completed.id, { organisationId: storage, role: 'contributor' });
  service.addParticipant(buyerAdmin, completed.id, { organisationId: buyer, role: 'reviewer', personId: reviewer });

  const commission = service.createCommitment(storageAdmin, completed.id, {
    title: 'Commission cold room and validate temperature',
    deliverable: '72-hour temperature validation and handover checklist',
    dueDate: '2026-11-10',
    committingOrganisationId: storage,
    receivingOrganisationId: buyer,
    reviewerPersonId: reviewer,
    acceptanceCriteria: 'Temperature within 8–12 °C for 72 consecutive hours.',
    evidenceRequired: 'Temperature log and signed handover checklist',
  });
  service.transitionCommitment(buyerAdmin, commission.id, { to: 'accepted' });
  service.transitionCommitment(storageAdmin, commission.id, { to: 'in_progress' });

  const validate = service.createWorkItem(storageAdmin, completed.id, {
    title: 'Run 72-hour temperature validation',
    commitmentId: commission.id,
    ownerPersonId: storageAdmin,
    assigneePersonId: storageAdmin,
    dueDate: '2026-11-08',
    acceptanceCriteria: 'Continuous log within 8–12 °C.',
  });
  const handover = service.createWorkItem(storageAdmin, completed.id, {
    title: 'Hand over to store operators',
    commitmentId: commission.id,
    ownerPersonId: storageAdmin,
    assigneePersonId: storageAdmin,
    dueDate: '2026-11-12',
    acceptanceCriteria: 'Two operators assessed and checklist signed.',
    dependsOn: [validate.id],
  });
  service.transitionWorkItem(storageAdmin, validate.id, { to: 'in_progress' });
  service.submitEvidence(storageAdmin, completed.id, {
    workItemId: validate.id,
    commitmentId: commission.id,
    kind: 'measurement',
    description: '72-hour temperature log, 4–7 November 2026.',
    content: 'Mean 9.4 °C. Minimum 8.6 °C. Maximum 11.2 °C. No excursions above 12 °C.',
  });
  const validationEvidence = db
    .prepare('SELECT id FROM pilot_evidence WHERE undertaking_id = ? ORDER BY submitted_at DESC LIMIT 1')
    .get(completed.id) as { id: string };
  service.reviewEvidence(reviewer, validationEvidence.id, {
    decision: 'verified',
    notes: 'Log continuous with no excursions. Validation accepted.',
  });
  service.transitionWorkItem(buyerAdmin, validate.id, { to: 'submitted' });
  service.transitionWorkItem(buyerAdmin, validate.id, { to: 'accepted' });
  service.transitionWorkItem(storageAdmin, handover.id, { to: 'in_progress' });
  service.transitionWorkItem(storageAdmin, handover.id, { to: 'submitted' });
  service.transitionWorkItem(buyerAdmin, handover.id, { to: 'accepted' });
  service.transitionCommitment(storageAdmin, commission.id, { to: 'fulfilled' });

  service.transitionUndertaking(buyerAdmin, completed.id, { to: 'forming' });
  service.transitionUndertaking(buyerAdmin, completed.id, { to: 'ready' });
  service.transitionUndertaking(buyerAdmin, completed.id, { to: 'active' });
  service.transitionUndertaking(buyerAdmin, completed.id, {
    to: 'completed',
    outcomeSummary:
      'Cold room commissioned. Temperature validated at a mean of 9.4 °C over 72 hours; two store operators handed over and assessed. Total elapsed 40 days from activation.',
  });
  service.createKnowledge(buyerAdmin, {
    organisationId: buyer,
    undertakingId: completed.id,
    title: 'Cold room commissioning checklist for county stores',
    summary: 'Reusable sequence for validating a cold room before accepting produce deliveries.',
    body: '1. Run a 72-hour continuous log before accepting stock. 2. Record mean, minimum and maximum. 3. Reject any excursion above the agreed ceiling. 4. Assess two operators against the handover checklist. 5. Retain the log and checklist as verified evidence.',
    kind: 'method',
    tags: ['cold-storage', 'commissioning', 'county-stores'],
  });

  // The DEMO scenarios are synthetic histories, not operations performed today.
  // Backdate their activation/completion timestamps to the scenario dates so
  // cycle-time metrics describe the scenario rather than the seeding run.
  db.prepare('UPDATE pilot_undertakings SET activated_at = ? WHERE id = ?').run('2026-11-20T08:00:00.000Z', liveId);
  db.prepare('UPDATE pilot_undertakings SET activated_at = ?, completed_at = ? WHERE id = ?').run(
    '2026-10-05T08:00:00.000Z',
    '2026-11-14T16:30:00.000Z',
    completed.id
  );

  const accounts = PEOPLE.map((person) => {
    const org = ORGS.find((o) => o.key === person.orgKey)!;
    return {
      email: person.email,
      displayName: person.name,
      role: person.role,
      organisation: org.name,
    };
  });

  const undertakings = db
    .prepare('SELECT code, title, lifecycle FROM pilot_undertakings ORDER BY created_at')
    .all() as Array<{ code: string; title: string; lifecycle: string }>;

  return { skipped: false, accounts, undertakings };
}
