import type { Database } from 'better-sqlite3';

export function seedWorkspace(db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS institutions (
      id TEXT PRIMARY KEY, code TEXT, name TEXT, kind TEXT, jurisdiction TEXT,
      publicKeyFingerprint TEXT, publicKeyPem TEXT, accentRole TEXT, description TEXT
    );
    CREATE TABLE IF NOT EXISTS actors (
      id TEXT PRIMARY KEY, name TEXT, role TEXT, institutionId TEXT,
      institutionName TEXT, actorType TEXT, monogram TEXT,
      capabilities TEXT, certifications TEXT, permissions TEXT, summary TEXT
    );
    CREATE TABLE IF NOT EXISTS undertakings (
      id TEXT PRIMARY KEY, code TEXT, title TEXT, purpose TEXT, domainPackId TEXT,
      workflowId TEXT, workflowVersion TEXT, currentStage TEXT, leadInstitutionId TEXT,
      accountableActorId TEXT, originIntentionId TEXT, budgetEnvelopeKes INTEGER,
      externalErpRef TEXT, lifecycleState TEXT, obligationState TEXT, executionState TEXT,
      assuranceState TEXT, mandateText TEXT, acceptanceCriteria TEXT,
      participatingInstitutionIds TEXT, createdAt TEXT, updatedAt TEXT, budgetRedacted INTEGER
    );
    CREATE TABLE IF NOT EXISTS intentions (
      id TEXT PRIMARY KEY, code TEXT, title TEXT, description TEXT, originInstitutionId TEXT,
      submittedBy TEXT, affectedResourceId TEXT, location TEXT, urgencyScore INTEGER,
      exposureScore INTEGER, feasibilityScore INTEGER, rubricRationale TEXT,
      duplicateOf TEXT, visibilityScope TEXT, observedAt TEXT, recordedAt TEXT,
      lifecycleState TEXT, undertakingId TEXT, domainPackId TEXT
    );
    CREATE TABLE IF NOT EXISTS claims (
      id TEXT PRIMARY KEY, code TEXT, undertakingId TEXT, commitmentId TEXT, title TEXT,
      claimType TEXT, assertionText TEXT, submittedBy TEXT, institutionId TEXT,
      evidenceArtifacts TEXT, payloadHash TEXT, issuerSignatureB64 TEXT,
      lifecycleState TEXT, assuranceState TEXT, reviewDisposition TEXT,
      reviewerId TEXT, reviewNotes TEXT, challengedItems TEXT, adjudicatedAt TEXT,
      observedAt TEXT, recordedAt TEXT, visibilityScope TEXT
    );
    CREATE TABLE IF NOT EXISTS resources (
      id TEXT PRIMARY KEY, code TEXT, name TEXT, resourceType TEXT,
      ownerInstitutionId TEXT, custodianInstitutionId TEXT, location TEXT,
      capabilityTags TEXT, conditionState TEXT, unit TEXT,
      availableQty INTEGER, metadata TEXT
    );
    CREATE TABLE IF NOT EXISTS activities (
      id TEXT PRIMARY KEY, code TEXT, undertakingId TEXT, commitmentId TEXT,
      workPackageTitle TEXT, activityType TEXT, actorId TEXT, institutionId TEXT,
      summary TEXT, locationCoords TEXT, executionState TEXT, observedAt TEXT,
      recordedAt TEXT, syncedAt TEXT, deviceId TEXT, syncConflict TEXT,
      visibilityScope TEXT, attachments TEXT
    );
    CREATE TABLE IF NOT EXISTS commitments (
      id TEXT PRIMARY KEY, code TEXT, undertakingId TEXT, title TEXT,
      promisorInstitutionId TEXT, promisorActorId TEXT, promiseeInstitutionId TEXT,
      deliverableSummary TEXT, terms TEXT, amountKes INTEGER, dueDate TEXT,
      obligationState TEXT, visibilityScope TEXT, preconditions TEXT, createdAt TEXT
    );
    CREATE TABLE IF NOT EXISTS knowledge (
      id TEXT PRIMARY KEY, code TEXT, undertakingId TEXT, resourceId TEXT, kind TEXT,
      title TEXT, summary TEXT, body TEXT, reusableTags TEXT, authorId TEXT,
      institutionId TEXT, visibilityScope TEXT, reuseCount INTEGER, createdAt TEXT
    );
    CREATE TABLE IF NOT EXISTS workflows (
      id TEXT PRIMARY KEY, code TEXT, name TEXT, domainPackId TEXT, version TEXT,
      status TEXT, stages TEXT, transitions TEXT, mandatoryEvidenceChecklist TEXT,
      createdBy TEXT, publishedAt TEXT, createdAt TEXT
    );
    CREATE TABLE IF NOT EXISTS outbox (
      id TEXT PRIMARY KEY, eventType TEXT, aggregateId TEXT, actorId TEXT,
      institutionId TEXT, targetSystem TEXT, idempotencyKey TEXT, payload TEXT,
      payloadHash TEXT, deliveryStatus TEXT, createdAt TEXT, deliveredAt TEXT
    );
    CREATE TABLE IF NOT EXISTS provenance (
      id TEXT PRIMARY KEY, seq INTEGER, entityType TEXT, entityId TEXT,
      commandName TEXT, actorId TEXT, institutionId TEXT, actorType TEXT,
      rationale TEXT, payloadHash TEXT, prevLogHash TEXT, entryHash TEXT, createdAt TEXT
    );
    CREATE TABLE IF NOT EXISTS decisions (
      id TEXT PRIMARY KEY, undertakingId TEXT, decisionType TEXT, title TEXT,
      rationale TEXT, actorId TEXT, institutionId TEXT, mandateAuthority TEXT,
      visibilityScope TEXT, payload TEXT, payloadHash TEXT, signatureB64 TEXT,
      adjudicatedAt TEXT, recordedAt TEXT
    );
    CREATE TABLE IF NOT EXISTS value_entries (
      id TEXT PRIMARY KEY, undertakingId TEXT, dimension TEXT, title TEXT,
      actorId TEXT, institutionId TEXT, quantity REAL, unit TEXT,
      monetaryRefKes INTEGER, externalErpRef TEXT, externalSystem TEXT,
      methodology TEXT, varianceNote TEXT, assuranceStanding TEXT,
      visibilityScope TEXT, recordedAt TEXT
    );
  `);

  const institutionCount = db.prepare('SELECT COUNT(*) as c FROM institutions').get() as any;
  if (institutionCount.c > 0) return;

  // 1 Institution
  db.prepare('INSERT INTO institutions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'INST-APTLABS', 'APTLABS', 'APT-LABS Builders Studio', 'studio_collective',
    'Nairobi & Kirinyaga, Kenya', 'ed25519:90ae080ba86d0bce', '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAN8c+LhSOjmlbOx1xLVCnc7KKn5pnmekLWjjTbsS9G34=\n-----END PUBLIC KEY-----\n', 'authority', 'Core software, operating-system, and productive asset engineering collective building BenbenOS and APT-LABS.'
  );

  // 1 Actor
  db.prepare('INSERT INTO actors VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'ACT-KEMOLY', 'Kemoly', 'Systems Builder & Founder', 'INST-APTLABS', 'APT-LABS Builders Studio',
    'human', 'KM', '["systems_architecture","benbenos_kernel","product_design","asset_minting"]',
    '["APT-LABS Core Architect","BenbenOS Maintainer"]',
    '["authorise_undertaking","bind_commitment","resolve_encumbrance","resolve_sync_conflict","submit_claim","verify_claim","link_erp","publish_knowledge","studio_edit","studio_publish","connect_dispatch","create_intention"]',
    'Builds BenbenOS and the APT-LABS platform, ships verified commits, mints productive asset units, and collaborates across engineering & open work.'
  );

  // Sample undertakings
  db.prepare('INSERT INTO undertakings VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'UND-2026-0418', 'UND-2026-0418', 'Kerugoya Girls Boarding School — Dormitory B Roof Truss & Rainwater Catchment Restoration',
    'Replace corroded timber trusses with hot-dip galvanised steel trusses, install 26-gauge Aluzinc sheets, restore 68m heavy-duty rainwater gutters feeding 40,000L cisterns, and pass independent post-rain waterproofing verification.',
    'pack/facilities-maintenance', 'WF-FAC-2.1', '2.1', 'capture_assure', 'INST-APTLABS', 'ACT-KEMOLY', 'INT-2026-071',
    4850000, 'IFMIS-KRY-2026-88412', 'active', 'partial', 'delivered', 'contested',
    'By mandate KRY/EDU/INF/2026-0418 under the County Education Facilities Rehabilitation Vote, the Department authorises structural roof replacement and catchment restoration at Kerugoya Girls Dormitory Block B, bounded at KES 4,850,000 and subject to independent ISO/IEC 17020 verification prior to final treasury release.',
    '[{"id":"ac-1","label":"Galvanised SHS steel trusses welded & zinc-coated >= 85 microns","standardRef":"KS-EAS-134","satisfied":true},{"id":"ac-2","label":"26-gauge Aluzinc sheets fastened with EPDM storm washers at 450mm centers","standardRef":"KEBS-SM-41299","satisfied":true},{"id":"ac-3","label":"East & West ridge flashing & gutter aprons waterproof under >= 40mm/hr storm test","standardRef":"EAQA-WP-09","satisfied":false},{"id":"ac-4","label":"40,000L catchment conveyance commissioned with first-flush diverters","standardRef":"KRY-WTR-22","satisfied":true}]',
    '["INST-APTLABS"]', '2026-08-10T09:00:00Z', '2026-11-24T14:22:00Z', 0
  );

  db.prepare('INSERT INTO undertakings VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'UND-2026-0422', 'UND-2026-0422', 'Baricho & Sagana School Cluster — Borehole Solar Pumping & Elevated Storage Tank',
    'Drill and case 120m production borehole, erect 12m galvanised steel tower with 24,000L pressed-steel tank, and commission 5.4kWp hybrid solar pumping array serving two public primary schools.',
    'pack/facilities-maintenance', 'WF-FAC-2.1', '2.1', 'execute_coordinate', 'INST-APTLABS', 'ACT-KEMOLY', 'INT-2026-079',
    6200000, 'IFMIS-KRY-2026-90118', 'active', 'bound', 'in_progress', 'unverified',
    'By mandate KRY/EDU/WTR/2026-0422, the County Department authorises turnkey borehole drilling, solar pumping, and elevated water storage for the Baricho–Sagana Primary Cluster. Scope variations exceeding 8% require written Director amendment.',
    '[{"id":"ac-21","label":"Cased borehole test-pumped at >= 3.5 m³/hr for 24 continuous hours","standardRef":"WRA-BORE-14","satisfied":false},{"id":"ac-22","label":"12m structural tower bolted & plumb-verified after crane erection","standardRef":"NCA-ST-04","satisfied":false},{"id":"ac-23","label":"Solar MPPT array delivering >= 32 m³/day peak insolation output","standardRef":"EPRA-SOL-08","satisfied":false}]',
    '["INST-APTLABS"]', '2026-09-14T11:00:00Z', '2026-11-29T02:53:48Z', 0
  );

  // Intentions
  db.prepare('INSERT INTO intentions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'INT-2026-071', 'INT-2026-071', 'Kerugoya Girls Dormitory B Roof & Catchment Defect',
    'Corroded timber trusses and failed rainwater catchment at Dormitory B causing water ingress and structural risk.',
    'INST-APTLABS', 'ACT-KEMOLY', 'RES-FAC-001', 'Kerugoya Central', 85, 90, 95,
    'Critical infrastructure defect requiring immediate structural intervention and independent verification.',
    null, 'undertaking_scoped', '2026-08-01T09:00:00Z', '2026-08-01T09:10:00Z', 'submitted', 'UND-2026-0418', 'pack/facilities-maintenance'
  );

  db.prepare('INSERT INTO intentions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'INT-2026-079', 'INT-2026-079', 'Baricho-Sagana Primary Cluster Water Security',
    'Two public primary schools lack reliable water supply; borehole and solar pumping required.',
    'INST-APTLABS', 'ACT-KEMOLY', 'RES-FAC-002', 'Baricho-Sagana', 78, 88, 92,
    'Water security for 800+ learners across two schools; solar pumping eliminates diesel dependency.',
    null, 'public_commons', '2026-09-01T11:00:00Z', '2026-09-01T11:10:00Z', 'submitted', 'UND-2026-0422', 'pack/facilities-maintenance'
  );

  // Claims
  db.prepare('INSERT INTO claims VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'CLM-2026-0418-01', 'CLM-2026-0418-01', 'UND-2026-0418', null, 'Structural Truss Replacement Complete',
    'completion', 'All galvanised SHS steel trusses welded, zinc-coated >= 85 microns, and 26-gauge Aluzinc sheets installed with EPDM storm washers.',
    'ACT-KEMOLY', 'INST-APTLABS', '[]', 'sha256:abc123', 'sig:abc123',
    'active', 'corroborated', 'pending', null, null, '[]', null, '2026-11-24T10:00:00Z', '2026-11-24T10:05:00Z', 'undertaking_scoped'
  );

  // Activities
  db.prepare('INSERT INTO activities (id, code, undertakingId, commitmentId, workPackageTitle, activityType, actorId, institutionId, summary, locationCoords, executionState, observedAt, recordedAt, syncedAt, deviceId, syncConflict, visibilityScope, attachments) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'ACTV-2026-0418-01', 'ACTV-2026-0418-01', 'UND-2026-0418', null, 'Truss Installation Phase 1',
    'work_package', 'ACT-KEMOLY', 'INST-APTLABS', 'Installed 12 primary steel trusses with zinc coating', '-0.514,37.281', 'delivered',
    '2026-11-20T08:00:00Z', '2026-11-20T08:05:00Z', '2026-11-20T08:05:00Z', null, null, 'undertaking_scoped', '[]'
  );

  // Commitments
  db.prepare('INSERT INTO commitments VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'CMT-2026-0418-01', 'CMT-2026-0418-01', 'UND-2026-0418', 'Steel Truss Fabrication & Installation',
    'INST-APTLABS', 'ACT-KEMOLY', 'INST-APTLABS', 'Fabricate and install 12 galvanised SHS steel trusses per KS-EAS-134',
    '["KS-EAS-134 compliance","85 micron zinc coating","EPDM storm washers at 450mm"]', 2100000, '2026-12-15', 'bound', 'undertaking_scoped', '[]', '2026-11-01T00:00:00Z'
  );

  // Resources
  db.prepare('INSERT INTO resources VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'RES-EQ-001', 'EQ-001', 'Mobile Crane 50T', 'equipment', 'INST-APTLABS', 'INST-APTLABS', 'Nairobi Depot',
    '["heavy_lift","rigging"]', 'operational', 'unit', 2, '{"manufacturer":"Tadano","model":"GR-500XL"}'
  );
  db.prepare('INSERT INTO resources VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'RES-EQ-002', 'EQ-002', 'Excavator 20T', 'equipment', 'INST-APTLABS', 'INST-APTLABS', 'Nairobi Depot',
    '["excavation","trenching"]', 'operational', 'unit', 3, '{"manufacturer":"Komatsu","model":"PC200"}'
  );
  db.prepare('INSERT INTO resources VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'RES-EQ-003', 'EQ-003', 'Concrete Pump Truck', 'equipment', 'INST-APTLABS', 'INST-APTLABS', 'Nairobi Depot',
    '["concrete_placement","high_rise"]', 'operational', 'unit', 1, '{"manufacturer":"Schwing","model":"SPB-40"}'
  );
  db.prepare('INSERT INTO resources VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'RES-EQ-004', 'EQ-004', 'Water Tanker 10,000L', 'equipment', 'INST-APTLABS', 'INST-APTLABS', 'Kirinyaga',
    '["water_delivery","dust_suppression"]', 'operational', 'unit', 2, '{"manufacturer":"Isuzu","model":"FVR"}'
  );
  db.prepare('INSERT INTO resources VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'RES-EQ-005', 'EQ-005', 'Survey Drone RTK', 'equipment', 'INST-APTLABS', 'INST-APTLABS', 'Nairobi Office',
    '["survey","mapping","inspection"]', 'operational', 'unit', 2, '{"manufacturer":"DJI","model":"M300 RTK"}'
  );
  db.prepare('INSERT INTO resources VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'RES-EQ-006', 'EQ-006', 'Portable Generator 200kVA', 'equipment', 'INST-APTLABS', 'INST-APTLABS', 'Nairobi Depot',
    '["power_backup","site_power"]', 'operational', 'unit', 3, '{"manufacturer":"Cummins","model":"C200D5"}'
  );
  db.prepare('INSERT INTO resources VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'RES-EQ-007', 'EQ-007', 'Steel Fabrication Bay', 'facility', 'INST-APTLABS', 'INST-APTLABS', 'Nairobi Industrial Area',
    '["steel_fabrication","welding","cutting"]', 'operational', 'bay', 4, '{"cranes":2,"welding_stations":8}'
  );
  db.prepare('INSERT INTO resources VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'RES-EQ-008', 'EQ-008', 'Concrete Batch Plant Mobile', 'equipment', 'INST-APTLABS', 'INST-APTLABS', 'Kirinyaga',
    '["concrete_batching","quality_control"]', 'operational', 'unit', 1, '{"capacity_m3hr":60,"manufacturer":"Liebherr"}'
  );

  // Workflows
  db.prepare('INSERT INTO workflows VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    'WF-FAC-2.1', 'WF-FAC-2.1', 'Facilities Maintenance Workflow v2.1', 'pack/facilities-maintenance', '2.1', 'published',
    '[{"id":"scope_intent","label":"Scope & Intent","phase":1,"requiredAuthority":"mandate_holder","minEvidenceArtifacts":1,"slaHours":72,"enforceSeparationOfDuties":true,"escalationTarget":"director","reopenable":true},{"id":"assemble_capacity","label":"Assemble Capacity","phase":2,"requiredAuthority":"lead_institution","minEvidenceArtifacts":2,"slaHours":120,"enforceSeparationOfDuties":true,"escalationTarget":"director","reopenable":true},{"id":"execute_coordinate","label":"Execute & Coordinate","phase":3,"requiredAuthority":"contractor_lead","minEvidenceArtifacts":3,"slaHours":240,"enforceSeparationOfDuties":true,"escalationTarget":"verifier","reopenable":true},{"id":"capture_assure","label":"Capture & Assure","phase":4,"requiredAuthority":"independent_verifier","minEvidenceArtifacts":4,"slaHours":168,"enforceSeparationOfDuties":true,"escalationTarget":"treasury","reopenable":true},{"id":"realise_compound","label":"Realise & Compound","phase":5,"requiredAuthority":"treasury","minEvidenceArtifacts":2,"slaHours":72,"enforceSeparationOfDuties":true,"escalationTarget":"governance","reopenable":false}]',
    '[{"id":"t1","from":"scope_intent","to":"assemble_capacity","command":"authorise_undertaking","label":"Authorise Undertaking","guardExpression":"mandate_signed","requiredPermission":"authorise_undertaking"},{"id":"t2","from":"assemble_capacity","to":"execute_coordinate","command":"bind_commitment","label":"Bind Commitments","guardExpression":"commitments_bound","requiredPermission":"bind_commitment"},{"id":"t3","from":"execute_coordinate","to":"capture_assure","command":"submit_completion_claim","label":"Submit Completion Claim","guardExpression":"work_delivered","requiredPermission":"submit_claim"},{"id":"t4","from":"capture_assure","to":"realise_compound","command":"verify_claim","label":"Verify & Release","guardExpression":"independently_verified","requiredPermission":"verify_claim"}]',
    '["KS-EAS-134","KEBS-SM-41299","EAQA-WP-09","KRY-WTR-22"]', 'ACT-KEMOLY', '2026-01-15T00:00:00Z', '2026-01-15T00:00:00Z'
  );

  console.log('[seed] Workspace database seeded with 1 actor, 1 institution, 2 undertakings');
}
import { getDb } from './db.js';
const db = getDb();
seedWorkspace(db);
console.log('[seed] Workspace database seeded with 1 actor, 1 institution, 2 undertakings');
