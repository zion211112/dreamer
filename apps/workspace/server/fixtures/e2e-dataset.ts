/**
 * E2E dataset — test scaffolding, never shipped.
 *
 * The workspace itself starts empty: seed.ts installs one real institution and
 * nothing else. The browser suite, however, asserts against a deterministic
 * world (an undertaking with commitments and an envelope, a provenance chain, a
 * queued outbox event, a claim with a dossier). Rather than have fifteen tests
 * hand-build that world through the UI on every run, this file recreates it in
 * the throwaway database the suite already uses.
 *
 * It is loaded only when APT_E2E=1, which only playwright.config.ts sets.
 */
import type Database from 'better-sqlite3';
import {
  buildClaimSigningPayload,
  generateInstitutionKeypair,
  sha256Hex,
  signPayloadEd25519,
} from '../crypto.js';
import type { WorkflowStageDef, WorkflowTransitionDef } from '../../shared/types.js';

export function seedE2eDataset(db: Database.Database): void {
  const existing = db.prepare('SELECT COUNT(*) as c FROM institutions').get() as { c: number };
  if (existing.c > 0) return;

  const insertAll = db.transaction(() => {
    // 1. Sovereign Institutions with real Ed25519 keypairs
    const instKeys: Record<string, ReturnType<typeof generateInstitutionKeypair>> = {
      'INST-KRY-EDU': generateInstitutionKeypair(),
      'INST-KGS-SCH': generateInstitutionKeypair(),
      'INST-RVSW-CON': generateInstitutionKeypair(),
      'INST-EAQA-VER': generateInstitutionKeypair(),
      'INST-KRY-FIN': generateInstitutionKeypair(),
      'INST-MWEA-COOP': generateInstitutionKeypair(),
    };

    const insertInst = db.prepare(`
      INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const institutions = [
      [
        'INST-KRY-EDU',
        'KRY-EDU',
        'Kirinyaga Dept. of Education & Works',
        'county_department',
        'Kirinyaga County, KE',
        'authority',
        'Mandating authority for county school infrastructure, preventive maintenance, and public works orchestration.',
      ],
      [
        'INST-KGS-SCH',
        'KGS-SCH',
        'Kerugoya Girls Boarding School',
        'school',
        'Kerugoya Central Ward, KE',
        'institution',
        'Public national boarding school (940 learners). Asset custodian for dormitories, water catchment, and dining hall.',
      ],
      [
        'INST-RVSW-CON',
        'RVSW-CON',
        'Rift Valley Structural Works Ltd',
        'contractor',
        'NCA-3 Civil & Structural, KE',
        'federated',
        'Independent civil & roofing engineering contractor operating under NCA-3 structural certification.',
      ],
      [
        'INST-EAQA-VER',
        'EAQA-VER',
        'East Africa Quality Assurance Bureau',
        'verifier',
        'ISO/IEC 17020 Accredited, KE',
        'verifier',
        'Independent technical inspection and engineering verification body with zero commercial equity in executing contractors.',
      ],
      [
        'INST-KRY-FIN',
        'KRY-FIN',
        'Kirinyaga County Treasury',
        'treasury',
        'PFM Act / IFMIS Authority, KE',
        'treasury',
        'Authoritative financial controller operating IFMIS ledger reconciliation and statutory settlement.',
      ],
      [
        'INST-MWEA-COOP',
        'MWEA-COOP',
        'Mwea Irrigation Growers Cooperative',
        'cooperative',
        'Mwea West Sub-County, KE',
        'federated',
        'Multi-farm agricultural cooperative coordinating shared drying pads, moisture assurance, and seasonal aggregation.',
      ],
    ] as const;

    for (const [id, code, name, kind, jurisdiction, accentRole, description] of institutions) {
      const kp = instKeys[id];
      insertInst.run(
        id,
        code,
        name,
        kind,
        jurisdiction,
        kp.fingerprint,
        kp.publicKeyPem,
        kp.privateKeyPem,
        accentRole,
        description
      );
    }

    // 2. Actors (7 interactive human personas + 1 governed AI agent)
    const insertActor = db.prepare(`
      INSERT INTO actors (id, name, role, institution_id, actor_type, monogram, capabilities_json, certifications_json, permissions_json, summary)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const actors = [
      [
        'ACT-WANJIKU',
        'Dr. Wanjiku Njoroge',
        'Director of Infrastructure & Works',
        'INST-KRY-EDU',
        'human',
        'WN',
        ['mandate_governance', 'capital_prioritisation', 'dispute_adjudication', 'workflow_governance'],
        ['EBK-PE-1104', 'County Accounting Delegate'],
        [
          'report_need',
          'qualify_need',
          'authorise_undertaking',
          'bind_commitment',
          'adjudicate_dispute',
          'migrate_workflow',
          'publish_knowledge',
          'studio_author',
          'studio_publish',
          'connect_dispatch',
          'resolve_encumbrance',
          'resolve_sync_conflict',
        ],
        'Mandate holder for Kirinyaga County school infrastructure undertakings, scope amendments, and dispute rulings.',
      ],
      [
        'ACT-KAMAU',
        'Eng. David Kamau',
        'Lead Facilities Coordinator',
        'INST-KRY-EDU',
        'human',
        'DK',
        ['structural_assessment', 'site_coordination', 'work_packaging', 'resource_scheduling'],
        ['EBK-GE-4419', 'OSH Site Supervisor'],
        [
          'report_need',
          'qualify_need',
          'bind_commitment',
          'create_work_package',
          'log_field_activity',
          'reserve_resource',
          'resolve_encumbrance',
          'resolve_sync_conflict',
          'publish_knowledge',
          'record_value',
          'studio_author',
        ],
        'Coordinates field crews, technical scoping, resource allocation, and execution readiness across 38 county schools.',
      ],
      [
        'ACT-MUTHONI',
        'Grace Muthoni',
        'School Principal & Custodian',
        'INST-KGS-SCH',
        'human',
        'GM',
        ['facility_custody', 'community_oversight', 'incident_reporting'],
        ['TSC-HEAD-2091'],
        [
          'report_need',
          'log_field_activity',
          'submit_contradictory_claim',
          'corroborate_delivery',
          'record_value',
        ],
        'Custodian of Kerugoya Girls facilities. Reports operational defects and submits independent custodial observations.',
      ],
      [
        'ACT-KIPROP',
        'Samuel Kiprop',
        'Site Director (External Contractor)',
        'INST-RVSW-CON',
        'human',
        'SK',
        ['structural_roofing', 'steel_truss_fabrication', 'solar_borehole_rigging', 'electrical_upgrade'],
        ['NCA-3-STRUCT-882', 'EPRA-C1-Solar'],
        [
          'submit_offer',
          'accept_commitment',
          'log_field_activity',
          'submit_completion_claim',
          'request_variation',
          'record_value',
        ],
        'External contractor executing bound work packages. Structurally barred from self-verifying deliverables or viewing County private memos.',
      ],
      [
        'ACT-AMINA',
        'Eng. Amina Odhiambo',
        'Principal Structural Verifier',
        'INST-EAQA-VER',
        'verifier',
        'AO',
        ['independent_structural_audit', 'non_destructive_testing', 'waterproofing_verification', 'vc_attestation'],
        ['EBK-CE-0872', 'ISO-17020-Lead'],
        [
          'inspect_claim',
          'challenge_claim',
          'verify_claim',
          'issue_attestation',
          'export_vc_bundle',
          'publish_knowledge',
        ],
        'Independent ISO/IEC 17020 verifier examining claims, testing physical workmanship, and issuing signed Ed25519 attestations.',
      ],
      [
        'ACT-MWANGI',
        'Peter Mwangi',
        'County Finance Controller',
        'INST-KRY-FIN',
        'human',
        'PM',
        ['ifmis_reconciliation', 'public_expenditure_audit', 'cost_variance_accounting'],
        ['ICPAK-CPA-19402'],
        [
          'link_erp_reference',
          'record_value',
          'reconcile_cost',
          'connect_dispatch',
        ],
        'Authoritative IFMIS treasury custodian linking operational value ledgers to statutory accounting records.',
      ],
      [
        'ACT-NADIA',
        'Nadia Osei',
        'Systems Governance Architect',
        'INST-KRY-EDU',
        'human',
        'NO',
        ['ontology_design', 'workflow_compilation', 'policy_governance', 'federation_architecture'],
        ['APT-Studio-Admin'],
        [
          'studio_author',
          'studio_publish',
          'connect_dispatch',
          'qualify_need',
          'publish_knowledge',
        ],
        'Designs, simulates, and publishes versioned domain workflows, separation-of-duties rules, and connector contracts in Studio.',
      ],
      [
        'ACT-AI-GRAPH',
        'APT-Graph Reasoner v2',
        'Governed Analytical Agent',
        'INST-KRY-EDU',
        'ai_agent',
        'AI',
        ['graph_traversal', 'anomaly_detection', 'duplicate_detection', 'methodology_synthesis'],
        ['Policy-Bounded-Tier-1-3'],
        ['ai_interpret', 'ai_recommend', 'ai_controlled_draft'],
        'Scoped operational intelligence agent. Strictly forbidden from Restricted actions (awards, funding, legal obligations, independent verification).',
      ],
    ] as const;

    for (const a of actors) {
      insertActor.run(
        a[0],
        a[1],
        a[2],
        a[3],
        a[4],
        a[5],
        JSON.stringify(a[6]),
        JSON.stringify(a[7]),
        JSON.stringify(a[8]),
        a[9]
      );
    }

    // 3. Resources (Facilities, Equipment, Materials, Funding Envelopes)
    const insertResource = db.prepare(`
      INSERT INTO resources (id, code, name, resource_type, owner_institution_id, custodian_institution_id, location, capability_tags_json, condition_state, unit, available_qty, metadata_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const resources = [
      [
        'RES-FAC-001',
        'FAC-KGS-DORM-B',
        'Kerugoya Girls — Dormitory Block B Roof & Catchment',
        'facility',
        'INST-KRY-EDU',
        'INST-KGS-SCH',
        'Kerugoya Central (-0.4989, 37.2803)',
        ['roofing', 'rainwater_catchment', 'boarding_facility'],
        'under_repair',
        'block',
        1,
        { capacityLearners: 310, roofAreaSqm: 640, lastMajorOverhaul: '2019-06' },
      ],
      [
        'RES-FAC-002',
        'FAC-BRS-BORE-04',
        'Baricho & Sagana School Cluster — Borehole & Tank Pad',
        'facility',
        'INST-KRY-EDU',
        'INST-KRY-EDU',
        'Baricho Ward (-0.5421, 37.1942)',
        ['water_infrastructure', 'solar_pumping', 'elevated_tank'],
        'under_repair',
        'site',
        1,
        { targetDepthM: 120, staticWaterLevelM: 42, dailyYieldM3: 38 },
      ],
      [
        'RES-FAC-003',
        'FAC-KTC-WORK-02',
        'Kutus Vocational Training Centre — Main Workshop Wing',
        'facility',
        'INST-KRY-EDU',
        'INST-KRY-EDU',
        'Kutus Town (-0.5734, 37.3268)',
        ['electrical_3phase', 'vocational_workshop', 'safety_compliance'],
        'degraded',
        'wing',
        1,
        { loadKva: 63, circuitBreakers: 18, traineesActive: 240 },
      ],
      [
        'RES-FAC-004',
        'FAC-WGR-SAN-01',
        'Wang\'uru Health & Primary — Bio-Digester Sanitation Block',
        'facility',
        'INST-KRY-EDU',
        'INST-KRY-EDU',
        'Wang\'uru, Mwea (-0.6844, 37.3580)',
        ['sanitation', 'bio_digester', 'black_cotton_soil'],
        'operational',
        'block',
        1,
        { stances: 14, soilClass: 'expansive_black_cotton', nextInspection: '2027-09-15' },
      ],
      [
        'RES-FAC-005',
        'FAC-KGM-WALL-03',
        'Kagumo Primary School — North Perimeter Retaining Wall',
        'facility',
        'INST-KRY-EDU',
        'INST-KRY-EDU',
        'Kagumo (-0.4671, 37.2314)',
        ['masonry_retaining', 'storm_drainage', 'structural_safety'],
        'degraded',
        'linear_m',
        48,
        { heightM: 2.8, crackWidthMm: 19, learnersNearby: 520 },
      ],
      [
        'RES-EQ-007',
        'EQ-CRANE-12T-07',
        'Kirinyaga Public Works — 12-Ton Hydraulic Crane Truck',
        'equipment',
        'INST-KRY-EDU',
        'INST-KRY-EDU',
        'Kerugoya County Yard',
        ['heavy_lift', 'elevated_tank', 'steel_truss_fabrication', 'electrical_3phase'],
        'operational',
        'unit',
        1,
        { registration: 'GKA 449R', maxReachM: 18, operatorIncluded: 'Yes' },
      ],
      [
        'RES-EQ-012',
        'EQ-RIG-DTH-12',
        'Rift Valley — DTH Pneumatic Borehole Drilling Rig',
        'equipment',
        'INST-RVSW-CON',
        'INST-RVSW-CON',
        'Baricho Staging Yard',
        ['borehole_drilling', 'rock_hammer', 'solar_borehole_rigging'],
        'operational',
        'unit',
        1,
        { maxDepthM: 250, compressorBar: 24 },
      ],
      [
        'RES-EQ-019',
        'EQ-NDT-GAUGE-03',
        'EAQA — Ultrasonic Weld & Zinc Coating Thickness Kit',
        'equipment',
        'INST-EAQA-VER',
        'INST-EAQA-VER',
        'Nyeri / Kerugoya Regional Lab',
        ['non_destructive_testing', 'independent_structural_audit', 'waterproofing_verification'],
        'operational',
        'kit',
        2,
        { calibrationCert: 'KEBS-2026-4410', validUntil: '2027-08-30' },
      ],
      [
        'RES-MAT-004',
        'MAT-GAUGE26-ALZ',
        'Pre-Painted Aluzinc Box Profile Sheets (26-Gauge, 4m)',
        'material',
        'INST-RVSW-CON',
        'INST-RVSW-CON',
        'Sagana Depot',
        ['roofing', 'rainwater_catchment'],
        'operational',
        'sheets',
        260,
        { coatingGsm: 150, kebsMark: 'SM#41299' },
      ],
      [
        'RES-FAC-009',
        'FAC-MWEA-PAD-02',
        'Mwea Growers — Section 4 Concrete Paddy Drying Pad',
        'facility',
        'INST-MWEA-COOP',
        'INST-MWEA-COOP',
        'Mwea West (-0.6920, 37.3490)',
        ['agricultural_drying', 'concrete_resurfacing', 'moisture_testing'],
        'degraded',
        'sqm',
        1800,
        { seasonalThroughputTonnes: 420, memberFarms: 164 },
      ],
    ] as const;

    for (const r of resources) {
      insertResource.run(
        r[0],
        r[1],
        r[2],
        r[3],
        r[4],
        r[5],
        r[6],
        JSON.stringify(r[7]),
        r[8],
        r[9],
        r[10],
        JSON.stringify(r[11])
      );
    }

    // 4. Versioned Workflow Definitions in Studio
    const insertWorkflow = db.prepare(`
      INSERT INTO workflow_definitions (id, code, name, domain_pack_id, version, status, stages_json, transitions_json, mandatory_evidence_json, created_by, published_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const stagesV21: WorkflowStageDef[] = [
      {
        id: 'observe_qualify',
        label: 'Observe & Qualify',
        phase: 1,
        requiredAuthority: 'qualify_need',
        minEvidenceArtifacts: 1,
        slaHours: 48,
        enforceSeparationOfDuties: false,
        escalationTarget: 'Lead Facilities Coordinator',
        reopenable: false,
      },
      {
        id: 'authorise_constitute',
        label: 'Authorise & Constitute',
        phase: 2,
        requiredAuthority: 'authorise_undertaking',
        minEvidenceArtifacts: 1,
        slaHours: 72,
        enforceSeparationOfDuties: true,
        escalationTarget: 'Director of Infrastructure',
        reopenable: false,
      },
      {
        id: 'assemble_capacity',
        label: 'Assemble Capacity',
        phase: 3,
        requiredAuthority: 'bind_commitment',
        minEvidenceArtifacts: 1,
        slaHours: 120,
        enforceSeparationOfDuties: true,
        escalationTarget: 'Director of Infrastructure',
        reopenable: true,
      },
      {
        id: 'execute_coordinate',
        label: 'Coordinate & Execute',
        phase: 4,
        requiredAuthority: 'log_field_activity',
        minEvidenceArtifacts: 2,
        slaHours: 360,
        enforceSeparationOfDuties: false,
        escalationTarget: 'Lead Facilities Coordinator',
        reopenable: true,
      },
      {
        id: 'capture_assure',
        label: 'Assurance & Verification',
        phase: 5,
        requiredAuthority: 'verify_claim',
        minEvidenceArtifacts: 3,
        slaHours: 96,
        enforceSeparationOfDuties: true,
        escalationTarget: 'Independent Quality Verifier',
        reopenable: true,
      },
      {
        id: 'realise_compound',
        label: 'Realise, Account & Compound',
        phase: 6,
        requiredAuthority: 'reconcile_cost',
        minEvidenceArtifacts: 2,
        slaHours: 168,
        enforceSeparationOfDuties: true,
        escalationTarget: 'County Finance Controller',
        reopenable: true,
      },
    ];

    const transitionsV21: WorkflowTransitionDef[] = [
      {
        id: 'tr-1',
        from: 'observe_qualify',
        to: 'authorise_constitute',
        command: 'authorise_and_constitute_undertaking',
        label: 'Authorise Mandate',
        guardExpression: 'rubric.complete && actor.has(authorise_undertaking)',
        requiredPermission: 'authorise_undertaking',
      },
      {
        id: 'tr-2',
        from: 'authorise_constitute',
        to: 'assemble_capacity',
        command: 'bind_commitment',
        label: 'Open Mobilisation',
        guardExpression: 'mandate.signed && budget_envelope > 0',
        requiredPermission: 'bind_commitment',
      },
      {
        id: 'tr-3',
        from: 'assemble_capacity',
        to: 'execute_coordinate',
        command: 'bind_commitment',
        label: 'Bind Commitments & Mobilise',
        guardExpression: 'commitments.bound >= 1 && encumbrances.collisions == 0',
        requiredPermission: 'bind_commitment',
      },
      {
        id: 'tr-4',
        from: 'execute_coordinate',
        to: 'capture_assure',
        command: 'submit_completion_claim',
        label: 'Submit Completion Claim',
        guardExpression: 'claim.artifacts >= stage.minEvidenceArtifacts && sha256.valid',
        requiredPermission: 'submit_completion_claim',
      },
      {
        id: 'tr-5',
        from: 'capture_assure',
        to: 'execute_coordinate',
        command: 'challenge_claim',
        label: 'Challenge & Dispatch Rework',
        guardExpression: 'reviewer != claim.submittedBy && challenge.items >= 1',
        requiredPermission: 'challenge_claim',
      },
      {
        id: 'tr-6',
        from: 'capture_assure',
        to: 'realise_compound',
        command: 'verify_claim',
        label: 'Independently Verify & Accept',
        guardExpression: 'reviewer != claim.submittedBy && unresolved_disputes == 0',
        requiredPermission: 'verify_claim',
      },
      {
        id: 'tr-7',
        from: 'realise_compound',
        to: 'execute_coordinate',
        command: 'adjudicate_dispute',
        label: 'Reopen for Latent Defect',
        guardExpression: 'decision.rationale.length >= 20 && actor.has(adjudicate_dispute)',
        requiredPermission: 'adjudicate_dispute',
      },
    ];

    // v2.0 (pinned on completed UND-2026-0411)
    const stagesV20 = stagesV21.map((s) =>
      s.id === 'capture_assure' ? { ...s, minEvidenceArtifacts: 2, slaHours: 120 } : s
    );
    insertWorkflow.run(
      'WF-FAC-2.0',
      'wf/fac-maint',
      'Institutional Facilities & Maintenance Lifecycle',
      'pack/facilities-maintenance',
      '2.0',
      'published',
      JSON.stringify(stagesV20),
      JSON.stringify(transitionsV21),
      JSON.stringify([
        'Pre-intervention baseline site photograph',
        'Signed material delivery note with KEBS batch reference',
        'Independent post-completion inspection checklist',
      ]),
      'ACT-NADIA',
      '2025-11-10T09:00:00Z',
      '2025-11-01T08:00:00Z'
    );

    // v2.1 (current published standard)
    insertWorkflow.run(
      'WF-FAC-2.1',
      'wf/fac-maint',
      'Institutional Facilities & Maintenance Lifecycle',
      'pack/facilities-maintenance',
      '2.1',
      'published',
      JSON.stringify(stagesV21),
      JSON.stringify(transitionsV21),
      // Each requirement carries its content kind in brackets — the convention a
      // pack export relies on to show the label names a requirement, not a record
      // a person could be identified from (`verifyPack(..., verifyExclusions)`).
      JSON.stringify([
        'Geo-tagged baseline structural photograph (photo)',
        'Delivered material carrying the KEBS/NCA batch reference (document)',
        'Custodian handover observation or independent test gauge sheet (gauge_sheet)',
        'Signed Ed25519 completion assertion with SHA-256 artifact manifest (field_assertion)',
      ]),
      'ACT-NADIA',
      '2026-04-02T10:15:00Z',
      '2026-03-20T14:00:00Z'
    );

    // Draft v2.2 ready for Studio simulation & live publish!
    const stagesV22Draft = stagesV21.map((s) =>
      s.id === 'capture_assure' ? { ...s, minEvidenceArtifacts: 4, slaHours: 72 } : s
    );
    insertWorkflow.run(
      'WF-FAC-2.2-DRAFT',
      'wf/fac-maint',
      'Institutional Facilities & Maintenance Lifecycle',
      'pack/facilities-maintenance',
      '2.2-draft',
      'draft',
      JSON.stringify(stagesV22Draft),
      JSON.stringify(transitionsV21),
      JSON.stringify([
        'Geo-tagged baseline structural photograph',
        'Material certification & KEBS/NCA batch receipt',
        'Independent ultrasonic / moisture test gauge certificate',
        'Custodian post-rain physical inspection endorsement',
        'Signed Ed25519 completion assertion',
      ]),
      'ACT-NADIA',
      null,
      '2026-11-18T11:30:00Z'
    );

    // Additional Domain Pack Blueprints in Studio
    insertWorkflow.run(
      'WF-AGRI-1.0',
      'wf/agri-coop-agg',
      'Cooperative Production, Grading & Lot Aggregation',
      'pack/agricultural-cooperative',
      '1.0',
      'published',
      JSON.stringify([
        {
          id: 'season_plan',
          label: 'Season Mandate & Plot Registry',
          phase: 1,
          requiredAuthority: 'authorise_undertaking',
          minEvidenceArtifacts: 1,
          slaHours: 120,
          enforceSeparationOfDuties: false,
          escalationTarget: 'Cooperative Board',
          reopenable: false,
        },
        {
          id: 'input_mobilise',
          label: 'Shared Equipment & Seed Commitments',
          phase: 2,
          requiredAuthority: 'bind_commitment',
          minEvidenceArtifacts: 1,
          slaHours: 96,
          enforceSeparationOfDuties: true,
          escalationTarget: 'Operations Secretary',
          reopenable: true,
        },
        {
          id: 'harvest_grade',
          label: 'Harvest, Drying & Moisture Assurance',
          phase: 3,
          requiredAuthority: 'verify_claim',
          minEvidenceArtifacts: 2,
          slaHours: 48,
          enforceSeparationOfDuties: true,
          escalationTarget: 'Independent Grader',
          reopenable: true,
        },
        {
          id: 'settle_compound',
          label: 'Proceeds Attribution & Yield Memory',
          phase: 4,
          requiredAuthority: 'reconcile_cost',
          minEvidenceArtifacts: 2,
          slaHours: 120,
          enforceSeparationOfDuties: true,
          escalationTarget: 'Cooperative Treasurer',
          reopenable: true,
        },
      ]),
      JSON.stringify(transitionsV21.slice(0, 4)),
      JSON.stringify([
        'Lot moisture reading certificate (<=13.5%)',
        'Weighbridge ticket with farmer attribution',
      ]),
      'ACT-NADIA',
      '2026-08-14T09:00:00Z',
      '2026-08-01T09:00:00Z'
    );

    insertWorkflow.run(
      'WF-WORKS-1.0',
      'wf/county-public-works',
      'County Capital Public Works & Staged Escrow Delivery',
      'pack/county-public-works',
      '1.0',
      'draft',
      JSON.stringify(stagesV21),
      JSON.stringify(transitionsV21),
      JSON.stringify([
        'Bill of Quantities (BoQ) signed by Quantity Surveyor',
        'Environmental & Social Impact Compliance Certificate',
        'Staged milestone inspection report',
      ]),
      'ACT-NADIA',
      null,
      '2026-10-22T16:00:00Z'
    );

    // 5. Intentions (including completed origins + open needs for Workflow A + duplicate test)
    const insertIntention = db.prepare(`
      INSERT INTO intentions (id, code, title, description, origin_institution_id, submitted_by, affected_resource_id, location, urgency_score, exposure_score, feasibility_score, rubric_rationale, duplicate_of, visibility_scope, observed_at, recorded_at, lifecycle_state, undertaking_id, domain_pack_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const intentions = [
      [
        'INT-2026-071',
        'INT-2026-071',
        'Kerugoya Girls Dormitory B Severe Truss Sag & Roof Leakage',
        'Heavy April rains exposed corroded timber purlins and torn ridge flashing over 310 student beds. Rainwater harvesting gutters detached along 34m east fascia.',
        'INST-KGS-SCH',
        'ACT-MUTHONI',
        'RES-FAC-001',
        'Kerugoya Central',
        94,
        92,
        88,
        'High student safety exposure (310 boarders), imminent short-rains window, standard steel-truss retrofit feasible within 6 weeks.',
        null,
        'undertaking_scoped',
        '2026-08-04T07:15:00Z',
        '2026-08-04T07:42:00Z',
        'active',
        'UND-2026-0418',
        'pack/facilities-maintenance',
      ],
      [
        'INT-2026-079',
        'INT-2026-079',
        'Baricho & Sagana Cluster Chronic Dry-Season Water Deficit',
        'Two primary schools sharing seasonal piped intake experience 4-day outages weekly, disrupting school feeding and sanitation.',
        'INST-KRY-EDU',
        'ACT-KAMAU',
        'RES-FAC-002',
        'Baricho Ward',
        89,
        90,
        82,
        'Hydrogeological survey confirms viable aquifer at 110m; solar pumping eliminates recurrent diesel operating cost.',
        null,
        'undertaking_scoped',
        '2026-09-02T10:00:00Z',
        '2026-09-02T10:12:00Z',
        'active',
        'UND-2026-0422',
        'pack/facilities-maintenance',
      ],
      [
        'INT-2026-084',
        'INT-2026-084',
        'Kutus VTC Workshop 3-Phase Distribution Hazard',
        'Frequent main breaker trips and exposed busbar terminations flagged during county occupational safety walkthrough.',
        'INST-KRY-EDU',
        'ACT-KAMAU',
        'RES-FAC-003',
        'Kutus Town',
        86,
        84,
        91,
        'Direct electrical shock hazard for 240 welding/carpentry trainees; discrete 3-week remediation window during term break.',
        null,
        'undertaking_scoped',
        '2026-10-08T09:30:00Z',
        '2026-10-08T09:45:00Z',
        'active',
        'UND-2026-0425',
        'pack/facilities-maintenance',
      ],
      [
        'INT-2026-044',
        'INT-2026-044',
        'Wang\'uru Sanitation Block Septic Collapse in Black Cotton Soil',
        'Expansive soil movement sheared original masonry septic chambers serving school and adjacent dispensary.',
        'INST-KRY-EDU',
        'ACT-KAMAU',
        'RES-FAC-004',
        'Wang\'uru, Mwea',
        95,
        96,
        84,
        'Public health emergency across school & clinic; bio-digester design mitigates expansive clay shear.',
        null,
        'public_commons',
        '2026-05-12T08:00:00Z',
        '2026-05-12T08:15:00Z',
        'archived',
        'UND-2026-0411',
        'pack/facilities-maintenance',
      ],
      [
        'INT-2026-091',
        'INT-2026-091',
        'Kagumo Primary — North Retaining Wall Structural Cracking (19mm)',
        'Progressive vertical fissure widened from 8mm to 19mm along 48m masonry retaining wall bordering lower classroom terrace after November storm runoff.',
        'INST-KRY-EDU',
        'ACT-KAMAU',
        'RES-FAC-005',
        'Kagumo',
        92,
        91,
        85,
        'Qualified by Facilities Coordinator: immediate slope failure risk affecting 520 learners. Ready for Director mandate authorisation & constitution.',
        null,
        'public_commons',
        '2026-11-21T06:50:00Z',
        '2026-11-21T07:20:00Z',
        'submitted',
        null,
        'pack/facilities-maintenance',
      ],
      [
        'INT-2026-092',
        'INT-2026-092',
        'Kerugoya Girls Dormitory B East Gutter Seepage After Storm',
        'Custodian follow-up observation reporting water ingress along Dormitory B fascia junction despite recent roofing claim.',
        'INST-KGS-SCH',
        'ACT-MUTHONI',
        'RES-FAC-001',
        'Kerugoya Central',
        81,
        85,
        94,
        'Flagged by APT-Graph Reasoner as probable duplicate / linked defect to active Undertaking UND-2026-0418; cross-linked to contested assurance docket.',
        'INT-2026-071',
        'undertaking_scoped',
        '2026-11-23T06:20:00Z',
        '2026-11-23T06:35:00Z',
        'submitted',
        null,
        'pack/facilities-maintenance',
      ],
      [
        'INT-2026-093',
        'INT-2026-093',
        'Mwea Growers Section 4 Paddy Drying Pad Resurfacing & Moisture Calibration',
        '1,800 sqm concrete drying apron shows aggregate spalling causing 4.2% post-harvest grain loss across 164 smallholder farms ahead of December harvest.',
        'INST-MWEA-COOP',
        'ACT-KAMAU',
        'RES-FAC-009',
        'Mwea West',
        78,
        83,
        89,
        'Cross-sector Agricultural Cooperative candidate demonstrating non-reductive multi-farm contribution accounting.',
        null,
        'public_commons',
        '2026-11-24T11:00:00Z',
        '2026-11-24T11:10:00Z',
        'draft',
        null,
        'pack/agricultural-cooperative',
      ],
    ] as const;

    for (const row of intentions) {
      insertIntention.run(...row);
    }

    // 6. Four Richly Populated Undertakings across every lifecycle stage
    const insertUndertaking = db.prepare(`
      INSERT INTO undertakings (id, code, title, purpose, domain_pack_id, workflow_id, workflow_version, current_stage, lead_institution_id, accountable_actor_id, origin_intention_id, budget_envelope_kes, external_erp_ref, lifecycle_state, obligation_state, execution_state, assurance_state, mandate_text, acceptance_criteria_json, participating_institutions_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertUndertaking.run(
      'UND-2026-0418',
      'UND-2026-0418',
      'Kerugoya Girls Boarding School — Dormitory B Roof Truss & Rainwater Catchment Restoration',
      'Replace corroded timber trusses with hot-dip galvanised steel trusses, install 26-gauge Aluzinc sheets, restore 68m heavy-duty rainwater gutters feeding 40,000L cisterns, and pass independent post-rain waterproofing verification.',
      'pack/facilities-maintenance',
      'WF-FAC-2.1',
      '2.1',
      'capture_assure',
      'INST-KRY-EDU',
      'ACT-WANJIKU',
      'INT-2026-071',
      4850000,
      'IFMIS-KRY-2026-88412',
      'active',
      'partial',
      'delivered',
      'contested',
      'By mandate KRY/EDU/INF/2026-0418 under the County Education Facilities Rehabilitation Vote, the Department authorises structural roof replacement and catchment restoration at Kerugoya Girls Dormitory Block B, bounded at KES 4,850,000 and subject to independent ISO/IEC 17020 verification prior to final treasury release.',
      JSON.stringify([
        { id: 'ac-1', label: 'Galvanised SHS steel trusses welded & zinc-coated >= 85 microns', standardRef: 'KS-EAS-134', satisfied: true },
        { id: 'ac-2', label: '26-gauge Aluzinc sheets fastened with EPDM storm washers at 450mm centers', standardRef: 'KEBS-SM-41299', satisfied: true },
        { id: 'ac-3', label: 'East & West ridge flashing & gutter aprons waterproof under >= 40mm/hr storm test', standardRef: 'EAQA-WP-09', satisfied: false },
        { id: 'ac-4', label: '40,000L catchment conveyance commissioned with first-flush diverters', standardRef: 'KRY-WTR-22', satisfied: true },
      ]),
      JSON.stringify(['INST-KRY-EDU', 'INST-KGS-SCH', 'INST-RVSW-CON', 'INST-EAQA-VER', 'INST-KRY-FIN']),
      '2026-08-10T09:00:00Z',
      '2026-11-24T14:22:00Z'
    );

    insertUndertaking.run(
      'UND-2026-0422',
      'UND-2026-0422',
      'Baricho & Sagana School Cluster — Borehole Solar Pumping & Elevated Storage Tank',
      'Drill and case 120m production borehole, erect 12m galvanised steel tower with 24,000L pressed-steel tank, and commission 5.4kWp hybrid solar pumping array serving two public primary schools.',
      'pack/facilities-maintenance',
      'WF-FAC-2.1',
      '2.1',
      'execute_coordinate',
      'INST-KRY-EDU',
      'ACT-WANJIKU',
      'INT-2026-079',
      6200000,
      'IFMIS-KRY-2026-90118',
      'active',
      'bound',
      'obstructed',
      'unverified',
      'By mandate KRY/EDU/WTR/2026-0422, the County Department authorises turnkey borehole drilling, solar pumping, and elevated water storage for the Baricho–Sagana Primary Cluster. Scope variations exceeding 8% require written Director amendment.',
      JSON.stringify([
        { id: 'ac-21', label: 'Cased borehole test-pumped at >= 3.5 m³/hr for 24 continuous hours', standardRef: 'WRA-BORE-14', satisfied: false },
        { id: 'ac-22', label: '12m structural tower bolted & plumb-verified after crane erection', standardRef: 'NCA-ST-04', satisfied: false },
        { id: 'ac-23', label: 'Solar MPPT array delivering >= 32 m³/day peak insolation output', standardRef: 'EPRA-SOL-08', satisfied: false },
      ]),
      JSON.stringify(['INST-KRY-EDU', 'INST-RVSW-CON', 'INST-EAQA-VER', 'INST-KRY-FIN']),
      '2026-09-14T11:00:00Z',
      '2026-11-25T16:40:00Z'
    );

    insertUndertaking.run(
      'UND-2026-0425',
      'UND-2026-0425',
      'Kutus Vocational Training Centre — 3-Phase Electrical Sub-Panel & Safety Remediation',
      'Replace obsolete main distribution board, install RCBO earth-leakage protection across 18 workshop circuits, upgrade earthing grid below 2 ohms, and certify compliance for 240 vocational trainees.',
      'pack/facilities-maintenance',
      'WF-FAC-2.1',
      '2.1',
      'assemble_capacity',
      'INST-KRY-EDU',
      'ACT-WANJIKU',
      'INT-2026-084',
      2150000,
      'IFMIS-KRY-2026-92405',
      'active',
      'proposed',
      'mobilising',
      'unverified',
      'By mandate KRY/EDU/VTC/2026-0425, the Department authorises immediate electrical safety remediation at Kutus VTC Main Workshop Wing prior to January 2027 term reopening.',
      JSON.stringify([
        { id: 'ac-31', label: 'EPRA Class C1/B compliant 3-phase main distribution board commissioned', standardRef: 'EPRA-LV-02', satisfied: false },
        { id: 'ac-32', label: 'Earth loop impedance tested <= 1.8 ohms across all workshop benches', standardRef: 'KS-IEC-60364', satisfied: false },
      ]),
      JSON.stringify(['INST-KRY-EDU', 'INST-RVSW-CON', 'INST-EAQA-VER']),
      '2026-10-16T08:30:00Z',
      '2026-11-24T09:10:00Z'
    );

    insertUndertaking.run(
      'UND-2026-0411',
      'UND-2026-0411',
      'Wang\'uru Health & School Sanitation Block — Bio-Digester Retrofit in Expansive Soil',
      'Decommission failed septic chambers, excavate reinforced raft foundation over expansive black cotton clay, install 18m³ baffled anaerobic bio-digester, and establish annual desludging protocol.',
      'pack/facilities-maintenance',
      'WF-FAC-2.0',
      '2.0',
      'realise_compound',
      'INST-KRY-EDU',
      'ACT-WANJIKU',
      'INT-2026-044',
      3400000,
      'IFMIS-KRY-2026-71044',
      'active',
      'fulfilled',
      'delivered',
      'independently_verified',
      'By mandate KRY/EDU/SAN/2026-0411 (constituted under workflow v2.0), the Department authorises emergency sanitation retrofit at Wang\'uru Primary & Dispensary using soil-stabilised bio-digester engineering.',
      JSON.stringify([
        { id: 'ac-41', label: 'Reinforced floating raft foundation poured over 450mm hardcore cushion', standardRef: 'KS-BS-8110', satisfied: true },
        { id: 'ac-42', label: 'Hydrostatic 48-hour watertightness test passed with zero drop', standardRef: 'EAQA-HYD-03', satisfied: true },
        { id: 'ac-43', label: 'Effluent BOD/TSS compliance verified by independent lab sample', standardRef: 'NEMA-EFF-06', satisfied: true },
      ]),
      JSON.stringify(['INST-KRY-EDU', 'INST-RVSW-CON', 'INST-EAQA-VER', 'INST-KRY-FIN']),
      '2026-05-18T10:00:00Z',
      '2026-09-28T15:30:00Z'
    );

    // 7. Signed Institutional Decisions
    const insertDecision = db.prepare(`
      INSERT INTO decisions (id, undertaking_id, decision_type, title, rationale, actor_id, institution_id, mandate_authority, visibility_scope, payload_json, payload_hash, signature_b64, adjudicated_at, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const seedDecisions = [
      {
        id: 'DEC-2026-101',
        undertakingId: 'UND-2026-0418',
        decisionType: 'authorise',
        title: 'Mandate Constitution & KES 4.85M Envelope Approval',
        rationale:
          'Approved on elevated learner safety grounds (310 boarders). Previous timber purlin patch in 2024 failed within 18 months; steel SHS truss conversion authorised to permanently break recurrent roof leakage cycle.',
        actorId: 'ACT-WANJIKU',
        institutionId: 'INST-KRY-EDU',
        mandateAuthority: 'County Education Capital Vote §14.2',
        visibilityScope: 'undertaking_scoped',
        payload: { budgetKes: 4850000, workflowVersion: '2.1', requireIndependentVerifier: true },
        adjudicatedAt: '2026-08-10T09:00:00Z',
      },
      {
        id: 'DEC-2026-102',
        undertakingId: 'UND-2026-0418',
        decisionType: 'amend_scope',
        title: 'Internal Treasury Reserve Price Note (Institutional Private)',
        rationale:
          'County internal negotiation ceiling fixed at KES 4,620,000 for roofing contract (retaining KES 230,000 contingency for fascia timber replacement). Must remain strictly confidential from bidding contractors.',
        actorId: 'ACT-WANJIKU',
        institutionId: 'INST-KRY-EDU',
        mandateAuthority: 'County Internal Procurement Risk Control',
        visibilityScope: 'institutional_private',
        payload: { internalCeilingKes: 4620000, contingencyKes: 230000 },
        adjudicatedAt: '2026-08-12T14:20:00Z',
      },
      {
        id: 'DEC-2026-109',
        undertakingId: 'UND-2026-0422',
        decisionType: 'authorise',
        title: 'Mandate Constitution — Baricho & Sagana Solar Borehole',
        rationale:
          'Authorised joint cluster infrastructure serving 1,180 learners across two primary schools. Co-signed with Treasury for IFMIS encumbrance.',
        actorId: 'ACT-WANJIKU',
        institutionId: 'INST-KRY-EDU',
        mandateAuthority: 'County Water & Schools Joint Vote §9.1',
        visibilityScope: 'undertaking_scoped',
        payload: { budgetKes: 6200000, workflowVersion: '2.1' },
        adjudicatedAt: '2026-09-14T11:00:00Z',
      },
      {
        id: 'DEC-2026-114',
        undertakingId: 'UND-2026-0425',
        decisionType: 'authorise',
        title: 'Emergency Electrical Safety Remediation Mandate',
        rationale:
          'OSH walkthrough flagged imminent arc-flash hazard. Fast-tracked mobilisation authorised under wf/fac-maint@2.1 with mandatory EPRA test sign-off.',
        actorId: 'ACT-WANJIKU',
        institutionId: 'INST-KRY-EDU',
        mandateAuthority: 'County Technical Training Safety Mandate',
        visibilityScope: 'undertaking_scoped',
        payload: { budgetKes: 2150000, workflowVersion: '2.1' },
        adjudicatedAt: '2026-10-16T08:30:00Z',
      },
      {
        id: 'DEC-2026-088',
        undertakingId: 'UND-2026-0411',
        decisionType: 'close_undertaking',
        title: 'Final Acceptance & Institutional Memory Publication',
        rationale:
          'EAQA independent verification certificate and NEMA effluent lab compliance received. IFMIS settlement reconciled at KES 3,285,000 (3.4% under envelope). Published soil-stabilised bio-digester method to County Commons.',
        actorId: 'ACT-WANJIKU',
        institutionId: 'INST-KRY-EDU',
        mandateAuthority: 'County Education Capital Vote §14.2',
        visibilityScope: 'public_commons',
        payload: { finalCostKes: 3285000, preventiveCycleMonths: 12 },
        adjudicatedAt: '2026-09-28T15:30:00Z',
      },
    ];

    for (const d of seedDecisions) {
      const signed = signPayloadEd25519(
        { id: d.id, title: d.title, rationale: d.rationale, payload: d.payload, adjudicatedAt: d.adjudicatedAt },
        instKeys[d.institutionId].privateKeyPem
      );
      insertDecision.run(
        d.id,
        d.undertakingId,
        d.decisionType,
        d.title,
        d.rationale,
        d.actorId,
        d.institutionId,
        d.mandateAuthority,
        d.visibilityScope,
        JSON.stringify(d.payload),
        signed.payloadHash,
        signed.signatureB64,
        d.adjudicatedAt,
        d.adjudicatedAt
      );
    }

    // 8. Commitments
    const insertCommitment = db.prepare(`
      INSERT INTO commitments (id, code, undertaking_id, title, promisor_institution_id, promisor_actor_id, promisee_institution_id, deliverable_summary, terms_json, amount_kes, due_date, obligation_state, visibility_scope, preconditions_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const commitments = [
      [
        'COM-0418-01',
        'COM-0418-01',
        'UND-2026-0418',
        'Steel Truss Fabrication, Aluzinc Roofing & Catchment Installation',
        'INST-RVSW-CON',
        'ACT-KIPROP',
        'INST-KRY-EDU',
        'Supply & erect 18 galvanised steel trusses, 640 sqm 26-gauge sheets, waterproof ridge flashing, and 68m catchment gutters.',
        ['10% retention held until independent EAQA verification', '12-month workmanship defect liability', 'KEBS batch certificates mandatory'],
        4520000,
        '2026-11-20',
        'partial',
        'undertaking_scoped',
        ['Mandate DEC-2026-101 signed', 'Dormitory Block B vacated during half-term'],
        '2026-08-22T10:00:00Z',
      ],
      [
        'COM-0418-02',
        'COM-0418-02',
        'UND-2026-0418',
        'Independent Structural & Waterproofing Assurance Inspection',
        'INST-EAQA-VER',
        'ACT-AMINA',
        'INST-KRY-EDU',
        'Perform ultrasonic zinc-thickness test, weld visual audit, and storm-simulation flashing test; issue signed Ed25519 attestation.',
        ['Zero financial conflict with contractor', '48-hour SLA from claim submission'],
        185000,
        '2026-11-29',
        'bound',
        'undertaking_scoped',
        ['Contractor completion claim submitted with SHA-256 manifest'],
        '2026-08-24T11:30:00Z',
      ],
      [
        'COM-0422-01',
        'COM-0422-01',
        'UND-2026-0422',
        '120m Borehole Drilling, Casing & 5.4kWp Solar Pumping Rig',
        'INST-RVSW-CON',
        'ACT-KIPROP',
        'INST-KRY-EDU',
        'Drill, gravel-pack, test-pump 120m borehole and erect 12m elevated pressed-steel water tank with hybrid solar controller.',
        ['WRA borehole completion log mandatory', 'Rock stratum variation capped at pre-agreed per-metre rate'],
        5680000,
        '2026-12-18',
        'bound',
        'undertaking_scoped',
        ['WRA drilling permit verified', 'County 12T crane allocated for tank tower lift'],
        '2026-09-25T09:15:00Z',
      ],
      [
        'COM-0425-01',
        'COM-0425-01',
        'UND-2026-0425',
        'Contractor Offer: 3-Phase Distribution Board & Workshop Earthing',
        'INST-RVSW-CON',
        'ACT-KIPROP',
        'INST-KRY-EDU',
        'Proposed turnkey panel replacement, 18 RCBO circuits, copper earthing rods, and EPRA compliance certificate.',
        ['Pending crane/staging slot confirmation', 'Pending Director/Coordinator binding approval'],
        1940000,
        '2026-12-28',
        'proposed',
        'undertaking_scoped',
        ['Mandate DEC-2026-114 active', 'De-conflict County Crane EQ-CRANE-12T-07'],
        '2026-11-19T14:00:00Z',
      ],
      [
        'COM-0411-01',
        'COM-0411-01',
        'UND-2026-0411',
        'Reinforced Bio-Digester Retrofit & Effluent Commissioning',
        'INST-RVSW-CON',
        'ACT-KIPROP',
        'INST-KRY-EDU',
        'Completed 18m³ baffled anaerobic bio-digester on floating reinforced raft with NEMA effluent sign-off.',
        ['Full retention released upon verified attestation'],
        3120000,
        '2026-09-15',
        'fulfilled',
        'public_commons',
        ['Hydrostatic 48h test cleared'],
        '2026-05-28T09:00:00Z',
      ],
    ] as const;

    for (const c of commitments) {
      insertCommitment.run(
        c[0],
        c[1],
        c[2],
        c[3],
        c[4],
        c[5],
        c[6],
        c[7],
        JSON.stringify(c[8]),
        c[9],
        c[10],
        c[11],
        c[12],
        JSON.stringify(c[13]),
        c[14]
      );
    }

    // 9. Resource Encumbrances (including a LIVE COLLISION on EQ-CRANE-12T-07!)
    const insertEnc = db.prepare(`
      INSERT INTO resource_encumbrances (id, resource_id, undertaking_id, commitment_id, reserved_by, qty, start_date, end_date, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertEnc.run(
      'ENC-001',
      'RES-MAT-004',
      'UND-2026-0418',
      'COM-0418-01',
      'ACT-KIPROP',
      180,
      '2026-10-01',
      '2026-11-22',
      'released',
      '180 Aluzinc sheets installed on Dormitory Block B roof.'
    );
    insertEnc.run(
      'ENC-002',
      'RES-EQ-019',
      'UND-2026-0418',
      'COM-0418-02',
      'ACT-AMINA',
      1,
      '2026-11-22',
      '2026-11-30',
      'active',
      'Ultrasonic thickness & moisture meter allocated for EAQA site inspection.'
    );
    insertEnc.run(
      'ENC-003',
      'RES-EQ-012',
      'UND-2026-0422',
      'COM-0422-01',
      'ACT-KIPROP',
      1,
      '2026-11-05',
      '2026-12-10',
      'active',
      'DTH pneumatic drilling rig mobilised at Baricho Primary site.'
    );
    // LIVE COLLISION: Same single 12T Crane Truck booked over overlapping window Dec 02–Dec 08!
    insertEnc.run(
      'ENC-004',
      'RES-EQ-007',
      'UND-2026-0422',
      'COM-0422-01',
      'ACT-KAMAU',
      1,
      '2026-12-01',
      '2026-12-08',
      'conflict',
      'COLLISION: Required for 12m elevated steel water tank lift at Baricho.'
    );
    insertEnc.run(
      'ENC-005',
      'RES-EQ-007',
      'UND-2026-0425',
      'COM-0425-01',
      'ACT-KAMAU',
      1,
      '2026-12-04',
      '2026-12-09',
      'conflict',
      'COLLISION: Requested to hoist 3-phase transformer & switchgear cabinet at Kutus VTC.'
    );

    // 10. Activities (including an ACTIVE OFFLINE SYNC CONFLICT & VARIATION REQUEST on UND-2026-0422!)
    const insertAct = db.prepare(`
      INSERT INTO activities (id, code, undertaking_id, commitment_id, work_package_title, activity_type, actor_id, institution_id, summary, location_coords, execution_state, observed_at, recorded_at, synced_at, device_id, sync_conflict_json, visibility_scope, attachments_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertAct.run(
      'ACTV-0418-01',
      'WP-0418-01',
      'UND-2026-0418',
      'COM-0418-01',
      'WP-1: Timber Strip-Out & Galvanised Steel Truss Erection',
      'work_package',
      'ACT-KIPROP',
      'INST-RVSW-CON',
      'Removed 18 decayed cypress trusses; bolted and welded 18 hot-dip galvanised SHS steel trusses across Dormitory Block B.',
      '-0.4989, 37.2803',
      'delivered',
      '2026-10-28T15:10:00Z',
      '2026-10-28T16:05:00Z',
      '2026-10-28T16:05:00Z',
      'FIELD-TAB-RV04',
      null,
      'undertaking_scoped',
      JSON.stringify([
        {
          id: 'att-1',
          filename: 'truss_span_check_bay4.jpg',
          kind: 'photo',
          caption: 'Completed galvanised SHS steel trusses anchored to ring beam',
          sha256: sha256Hex('truss_span_check_bay4:UND-2026-0418:2026-10-28'),
          capturedAt: '2026-10-28T15:02:00Z',
        },
      ])
    );

    insertAct.run(
      'ACTV-0418-02',
      'WP-0418-02',
      'UND-2026-0418',
      'COM-0418-01',
      'WP-2: Aluzinc Sheeting, Ridge Flashing & Rainwater Catchment',
      'handover',
      'ACT-KIPROP',
      'INST-RVSW-CON',
      'Installed 180 sheets of 26-gauge Aluzinc roofing, EPDM storm fasteners, and 68m heavy-duty rainwater gutters tied to 40,000L cisterns.',
      '-0.4989, 37.2803',
      'delivered',
      '2026-11-21T16:40:00Z',
      '2026-11-21T17:15:00Z',
      '2026-11-21T17:15:00Z',
      'FIELD-TAB-RV04',
      null,
      'undertaking_scoped',
      JSON.stringify([
        {
          id: 'att-2',
          filename: 'dorm_b_catchment_complete.jpg',
          kind: 'photo',
          caption: 'East elevation rainwater gutter & first-flush diverter tie-in',
          sha256: sha256Hex('dorm_b_catchment_complete:UND-2026-0418:2026-11-21'),
          capturedAt: '2026-11-21T16:35:00Z',
        },
      ])
    );

    insertAct.run(
      'ACTV-0418-03',
      'DEF-0418-01',
      'UND-2026-0418',
      'COM-0418-02',
      'Post-Storm Custodial Defect Report — Dormitory B East Flashing',
      'defect',
      'ACT-MUTHONI',
      'INST-KGS-SCH',
      'Heavy night rain (52mm) produced active water trickle along bays 11–14 of East dormitory ceiling directly beneath newly sealed ridge flashing.',
      '-0.4988, 37.2805',
      'obstructed',
      '2026-11-22T06:25:00Z',
      '2026-11-22T07:12:00Z',
      '2026-11-22T07:12:00Z',
      'MOBILE-KGS-01',
      null,
      'undertaking_scoped',
      JSON.stringify([
        {
          id: 'att-3',
          filename: 'ceiling_ingress_bay12_0625.jpg',
          kind: 'photo',
          caption: 'Active moisture streak on Dorm B east purlin bay 12 following 52mm rainfall',
          sha256: sha256Hex('ceiling_ingress_bay12:UND-2026-0418:2026-11-22'),
          capturedAt: '2026-11-22T06:22:00Z',
        },
      ])
    );

    // UND-2026-0422 Variation Request & Offline Sync Conflict!
    insertAct.run(
      'ACTV-0422-01',
      'VAR-0422-01',
      'UND-2026-0422',
      'COM-0422-01',
      'Variation Request: Basalt Rock Stratum Encountered at 68m Depth',
      'variation',
      'ACT-KIPROP',
      'INST-RVSW-CON',
      'Drilling hit dense unweathered basalt at 68m–84m requiring high-pressure DTH button bit replacement and 3 additional rig days (+KES 290,000, within 4.6% of envelope).',
      '-0.5421, 37.1942',
      'obstructed',
      '2026-11-24T13:15:00Z',
      '2026-11-24T18:44:00Z',
      '2026-11-24T18:44:00Z',
      'FIELD-TAB-RV02',
      JSON.stringify({
        conflictId: 'SYNC-CONF-0422',
        field: 'drilled_depth_m / casing_installed',
        serverValue: 'Depth 68m — Drilling paused pending Coordinator rock-bit sign-off (logged by Eng. Kamau at 14:20Z)',
        fieldValue: 'Depth 74m — Crew resumed slow percussion advance offline before reception returned (captured 13:15Z, synced 18:44Z)',
        serverRecordedAt: '2026-11-24T14:20:00Z',
        deviceObservedAt: '2026-11-24T13:15:00Z',
        deviceId: 'FIELD-TAB-RV02',
        resolved: false,
      }),
      'undertaking_scoped',
      JSON.stringify([
        {
          id: 'att-4',
          filename: 'basalt_core_cuttings_68m.jpg',
          kind: 'geo_log',
          caption: 'Dense basalt cuttings sample at 68m borehole log',
          sha256: sha256Hex('basalt_core_cuttings_68m:UND-2026-0422'),
          capturedAt: '2026-11-24T13:10:00Z',
        },
      ])
    );

    insertAct.run(
      'ACTV-0411-01',
      'WP-0411-01',
      'UND-2026-0411',
      'COM-0411-01',
      'Bio-Digester Hydrostatic Test & Handover Sign-Off',
      'handover',
      'ACT-AMINA',
      'INST-EAQA-VER',
      '48-hour hydrostatic water retention test completed with 0.0mm level drop; NEMA effluent lab sample within statutory discharge limits.',
      '-0.6844, 37.3580',
      'delivered',
      '2026-09-14T10:30:00Z',
      '2026-09-14T11:00:00Z',
      '2026-09-14T11:00:00Z',
      'EAQA-FIELD-09',
      null,
      'public_commons',
      JSON.stringify([
        {
          id: 'att-5',
          filename: 'hydrostatic_48h_gauge_log.pdf',
          kind: 'inspection_sheet',
          caption: 'Signed 48-hour hydrostatic watertightness test certificate',
          sha256: sha256Hex('hydrostatic_48h_gauge_log:UND-2026-0411'),
          capturedAt: '2026-09-14T10:20:00Z',
        },
      ])
    );

    // 11. Claims (including COEXISTING CONTRADICTORY CLAIMS on UND-2026-0418 + Verified Claim on UND-2026-0411!)
    const insertClaim = db.prepare(`
      INSERT INTO claims (id, code, undertaking_id, commitment_id, title, claim_type, assertion_text, submitted_by, institution_id, evidence_artifacts_json, payload_hash, issuer_signature_b64, lifecycle_state, assurance_state, review_disposition, reviewer_id, review_notes, challenged_items_json, adjudicated_at, observed_at, recorded_at, visibility_scope)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const clm1Artifacts = [
      {
        id: 'art-0418-1',
        label: 'KEBS Galvanised SHS Steel Batch & Zinc Coat Certificate',
        kind: 'test_certificate',
        summary: 'Hot-dip galvanising measured 92–104 microns across 18 trusses (exceeds 85 micron spec).',
        sha256: sha256Hex('art-0418-1:KEBS-SHS-92microns'),
        capturedAt: '2026-10-24T09:10:00Z',
        challenged: false,
      },
      {
        id: 'art-0418-2',
        label: '26-Gauge Aluzinc Sheet Delivery Note (180 Sheets, SM#41299)',
        kind: 'delivery_note',
        summary: 'Verified Sagana depot delivery signed by site clerk and school bursar.',
        sha256: sha256Hex('art-0418-2:ALZ-180-SM41299'),
        capturedAt: '2026-11-04T11:45:00Z',
        challenged: false,
      },
      {
        id: 'art-0418-3',
        label: 'East & West Ridge Flashing Seal & Gutter Commissioning Photo Pack',
        kind: 'photo',
        summary: 'Contractor asserts ridge flashing overlapped 150mm and sealed with polyurethane mastic.',
        sha256: sha256Hex('art-0418-3:ridge-flashing-pack'),
        capturedAt: '2026-11-21T16:40:00Z',
        challenged: true,
        challengeReason: 'Contradicted by post-storm seepage in bays 11–14 (CLM-0418-02); EAQA ultrasonic moisture scan detected unsealed lap joint along east ridge.',
      },
    ];
    const clm1Sig = signPayloadEd25519(
      buildClaimSigningPayload({
        code: 'CLM-0418-01',
        undertakingId: 'UND-2026-0418',
        title: 'Contractor Completion Claim — Dormitory B Roof & Catchment',
        assertionText:
          'Rift Valley Structural Works Ltd asserts full completion of steel truss erection, 640 sqm 26-gauge Aluzinc roofing, ridge waterproofing, and 68m catchment tie-in per COM-0418-01.',
        submittedBy: 'ACT-KIPROP',
        observedAt: '2026-11-21T16:45:00Z',
        evidenceArtifacts: clm1Artifacts,
      }),
      instKeys['INST-RVSW-CON'].privateKeyPem
    );

    insertClaim.run(
      'CLM-0418-01',
      'CLM-0418-01',
      'UND-2026-0418',
      'COM-0418-01',
      'Contractor Completion Claim — Dormitory B Roof & Catchment',
      'completion',
      'Rift Valley Structural Works Ltd asserts full completion of steel truss erection, 640 sqm 26-gauge Aluzinc roofing, ridge waterproofing, and 68m catchment tie-in per COM-0418-01.',
      'ACT-KIPROP',
      'INST-RVSW-CON',
      JSON.stringify(clm1Artifacts),
      clm1Sig.payloadHash,
      clm1Sig.signatureB64,
      'submitted',
      'contested',
      'challenged',
      'ACT-AMINA',
      'Items #1 (Steel Trusses) and #2 (Aluzinc Sheets) corroborated by ultrasonic gauge. Item #3 (East Ridge Flashing) CHALLENGED following physical storm inspection and coexisting custodial defect claim CLM-0418-02. Require flashing rework + re-test before final acceptance.',
      JSON.stringify(['art-0418-3']),
      '2026-11-23T15:10:00Z',
      '2026-11-21T16:45:00Z',
      '2026-11-21T17:18:00Z',
      'undertaking_scoped'
    );

    // COEXISTING CONTRADICTORY CLAIM from Kerugoya Girls Boarding School!
    const clm2Artifacts = [
      {
        id: 'art-0418-4',
        label: 'Custodial Post-Rain Ceiling Seepage Photos (Bays 11–14)',
        kind: 'community_account',
        summary: 'Time-stamped 06:22 EAT photographs showing active drips onto Dormitory B east corridor after 52mm rainfall.',
        sha256: sha256Hex('art-0418-4:seepage-bays-11-14'),
        capturedAt: '2026-11-22T06:22:00Z',
        challenged: false,
      },
      {
        id: 'art-0418-5',
        label: 'EAQA Corroborating Moisture Meter Reading (64% RH timber fascia)',
        kind: 'site_measurement',
        summary: 'Independent EAQA moisture scan taken 2026-11-23 confirms water entry path at east ridge lap joint.',
        sha256: sha256Hex('art-0418-5:eaqa-moisture-64rh'),
        capturedAt: '2026-11-23T11:30:00Z',
        challenged: false,
      },
    ];
    const clm2Sig = signPayloadEd25519(
      buildClaimSigningPayload({
        code: 'CLM-0418-02',
        undertakingId: 'UND-2026-0418',
        title: 'Contradictory Custodial Claim — Active Rain Ingress on East Wing',
        assertionText:
          'Kerugoya Girls Boarding School formally contests full waterproofing completion: 14 hours after contractor handover, overnight rainfall leaked through bays 11–14 above student beds.',
        submittedBy: 'ACT-MUTHONI',
        observedAt: '2026-11-22T06:25:00Z',
        evidenceArtifacts: clm2Artifacts,
      }),
      instKeys['INST-KGS-SCH'].privateKeyPem
    );

    insertClaim.run(
      'CLM-0418-02',
      'CLM-0418-02',
      'UND-2026-0418',
      'COM-0418-01',
      'Contradictory Custodial Claim — Active Rain Ingress on East Wing',
      'contradictory_account',
      'Kerugoya Girls Boarding School formally contests full waterproofing completion: 14 hours after contractor handover, overnight rainfall leaked through bays 11–14 above student beds.',
      'ACT-MUTHONI',
      'INST-KGS-SCH',
      JSON.stringify(clm2Artifacts),
      clm2Sig.payloadHash,
      clm2Sig.signatureB64,
      'submitted',
      'corroborated',
      'pending',
      'ACT-AMINA',
      'Corroborated physically by EAQA on 2026-11-23. Preserved alongside CLM-0418-01 until contractor executes remedial flashing seam weld or Director issues formal dispute ruling.',
      JSON.stringify([]),
      null,
      '2026-11-22T06:25:00Z',
      '2026-11-22T07:15:00Z',
      'undertaking_scoped'
    );

    // Verified Claim on UND-2026-0411 (ready for W3C VC 2.0 export & verification!)
    const clm3Artifacts = [
      {
        id: 'art-0411-1',
        label: '48-Hour Hydrostatic Watertightness Test Certificate',
        kind: 'test_certificate',
        summary: 'Zero millimeter drop over 48 hours under witnessed head pressure.',
        sha256: sha256Hex('art-0411-1:hydrostatic-zero-drop'),
        capturedAt: '2026-09-14T10:20:00Z',
        challenged: false,
      },
      {
        id: 'art-0411-2',
        label: 'NEMA Accredited Effluent BOD/TSS Compliance Report',
        kind: 'test_certificate',
        summary: 'BOD 22 mg/L (limit <=30), TSS 18 mg/L (limit <=30). Safe discharge.',
        sha256: sha256Hex('art-0411-2:nema-bod-22'),
        capturedAt: '2026-09-18T14:00:00Z',
        challenged: false,
      },
      {
        id: 'art-0411-3',
        label: 'Reinforced Floating Raft Steel & Concrete Cube Crush Test',
        kind: 'site_measurement',
        summary: '28-day concrete cube strength 29.4 MPa (Class 25 spec passed).',
        sha256: sha256Hex('art-0411-3:cube-29.4mpa'),
        capturedAt: '2026-08-29T12:15:00Z',
        challenged: false,
      },
    ];
    const clm3Sig = signPayloadEd25519(
      buildClaimSigningPayload({
        code: 'CLM-0411-01',
        undertakingId: 'UND-2026-0411',
        title: 'Final Bio-Digester Commissioning & Effluent Compliance Claim',
        assertionText:
          'Completed 18m³ reinforced baffled anaerobic bio-digester over black cotton soil raft foundation with zero hydrostatic leakage and NEMA effluent compliance.',
        submittedBy: 'ACT-KIPROP',
        observedAt: '2026-09-19T11:00:00Z',
        evidenceArtifacts: clm3Artifacts,
      }),
      instKeys['INST-EAQA-VER'].privateKeyPem
    );

    insertClaim.run(
      'CLM-0411-01',
      'CLM-0411-01',
      'UND-2026-0411',
      'COM-0411-01',
      'Final Bio-Digester Commissioning & Effluent Compliance Claim',
      'completion',
      'Completed 18m³ reinforced baffled anaerobic bio-digester over black cotton soil raft foundation with zero hydrostatic leakage and NEMA effluent compliance.',
      'ACT-KIPROP',
      'INST-EAQA-VER',
      JSON.stringify(clm3Artifacts),
      clm3Sig.payloadHash,
      clm3Sig.signatureB64,
      'active',
      'independently_verified',
      'accepted',
      'ACT-AMINA',
      'Independently inspected and physically verified on site by EAQA Bureau. All three acceptance criteria satisfied without defect. Signed Ed25519 attestation issued.',
      JSON.stringify([]),
      '2026-09-22T14:40:00Z',
      '2026-09-19T11:00:00Z',
      '2026-09-19T11:30:00Z',
      'public_commons'
    );

    // 12. Non-Reductive Value Ledger Entries (Inputs, Contributions, External ERP Costs, Outcomes, Distribution)
    const insertVal = db.prepare(`
      INSERT INTO value_entries (id, undertaking_id, dimension, title, actor_id, institution_id, quantity, unit, monetary_ref_kes, external_erp_ref, external_system, methodology, variance_note, assurance_standing, visibility_scope, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const values = [
      [
        'VAL-0418-1',
        'UND-2026-0418',
        'input',
        'Galvanised SHS Steel & 26-Gauge Aluzinc Roof Assembly',
        'ACT-KIPROP',
        'INST-RVSW-CON',
        640,
        'sqm_roof_area',
        null,
        null,
        null,
        'Measured from verified delivery notes (180 sheets) and truss fabrication BoQ.',
        'Within +1.2% of BoQ material allowance.',
        'corroborated',
        'undertaking_scoped',
        '2026-11-21T17:20:00Z',
      ],
      [
        'VAL-0418-2',
        'UND-2026-0418',
        'contribution',
        'School Community Site Clearance, Security & Temporary Boarding Shift',
        'ACT-MUTHONI',
        'INST-KGS-SCH',
        420,
        'person_hours',
        null,
        null,
        null,
        'Non-monetised institutional contribution logged by school administration (explicitly NOT converted to artificial cash value).',
        'Avoided 9 days of external site hoarding rental.',
        'corroborated',
        'undertaking_scoped',
        '2026-11-18T10:00:00Z',
      ],
      [
        'VAL-0418-3',
        'UND-2026-0418',
        'external_cost',
        'Interim Milestone Payment #1 (70% Truss & Sheeting) — Retention Held',
        'ACT-MWANGI',
        'INST-KRY-FIN',
        1,
        'ifmis_voucher',
        3164000,
        'IFMIS-VCH-2026-88412-01',
        'Kenya IFMIS Treasury Ledger',
        'Authoritative financial record remains in IFMIS; APT-LABS holds verified reconciliation pointer. Remaining KES 1,356,000 + 10% retention frozen pending CLM-0418-01 verification.',
        'On budget vs. KES 4,520,000 commitment; final release gated by assurance.',
        'independently_verified',
        'bilateral',
        '2026-11-12T15:30:00Z',
      ],
      [
        'VAL-0418-4',
        'UND-2026-0418',
        'outcome',
        'Restored Structural Roof Span & 40,000L Rainwater Harvest Capacity',
        'ACT-AMINA',
        'INST-EAQA-VER',
        40000,
        'litres_storage_capacity',
        null,
        null,
        null,
        'Provisional outcome pending closure of East Wing flashing defect (CLM-0418-02). Structural truss span verified.',
        'Waterproofing sub-outcome contested until flashing reworked.',
        'contested',
        'undertaking_scoped',
        '2026-11-23T15:25:00Z',
      ],
      [
        'VAL-0418-5',
        'UND-2026-0418',
        'distribution',
        'Boarding Learners Protected from Roof Collapse & Water Interruptions',
        'ACT-MUTHONI',
        'INST-KGS-SCH',
        310,
        'boarding_students',
        null,
        null,
        null,
        'Direct beneficiary headcount from TSC Dormitory Block B register; secondary water harvest benefit reaches 940 total learners.',
        null,
        'corroborated',
        'public_commons',
        '2026-11-23T16:00:00Z',
      ],
      // UND-2026-0411 fully realised value accounting
      [
        'VAL-0411-1',
        'UND-2026-0411',
        'external_cost',
        'Final Reconciled Settlement — Bio-Digester Retrofit',
        'ACT-MWANGI',
        'INST-KRY-FIN',
        1,
        'ifmis_voucher',
        3285000,
        'IFMIS-VCH-2026-71044-FINAL',
        'Kenya IFMIS Treasury Ledger',
        'Full reconciliation against IFMIS payment vouchers #01 and #02 after EAQA independent sign-off.',
        'Saved KES 115,000 (-3.4%) below authorised KES 3.40M envelope.',
        'independently_verified',
        'public_commons',
        '2026-09-27T11:00:00Z',
      ],
      [
        'VAL-0411-2',
        'UND-2026-0411',
        'outcome',
        'Zero-Leakage Sanitary Effluent Capacity Serving School & Dispensary',
        'ACT-AMINA',
        'INST-EAQA-VER',
        18,
        'cubic_meters_digester',
        null,
        null,
        null,
        'Verified via 48h hydrostatic test and NEMA lab sample (BOD 22 mg/L). Eliminated recurring biennial exhauster truck expenditure.',
        'Projected 15-year structural lifespan in expansive clay.',
        'independently_verified',
        'public_commons',
        '2026-09-28T14:00:00Z',
      ],
      [
        'VAL-0411-3',
        'UND-2026-0411',
        'distribution',
        'Daily Users Served (780 Pupils + 190 Dispensary Patients)',
        'ACT-KAMAU',
        'INST-KRY-EDU',
        970,
        'daily_beneficiaries',
        null,
        null,
        null,
        'Combined Ministry of Education enrollment & Wang\'uru dispensary outpatient register.',
        null,
        'independently_verified',
        'public_commons',
        '2026-09-28T15:00:00Z',
      ],
    ] as const;

    for (const v of values) {
      insertVal.run(...v);
    }

    // 13. Institutional Knowledge & Memory Records
    const insertKnowledge = db.prepare(`
      INSERT INTO knowledge_records (id, code, undertaking_id, resource_id, kind, title, summary, body, reusable_tags_json, author_id, institution_id, visibility_scope, reuse_count, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertKnowledge.run(
      'KNW-2024-019',
      'KNW-2024-019',
      'UND-2026-0418',
      'RES-FAC-001',
      'asset_history',
      'Kerugoya Girls Roof History: Why Standard Mastic Ridge Caps Fail in Highland Gusts',
      'Historical 2021 & 2024 maintenance records show cold-applied ridge mastic degrades within 18 months under Kerugoya diurnal temperature swings.',
      'Across three county highland boarding schools, unbolted ridge flashing sealed solely with polyurethane mastic opened along leeward laps during >45mm/hr storms. Recommended engineering standard: folded 24-gauge ridge apron with 220mm overlap, mechanical stitch-screwing at 250mm centers, and butyl compression tape.',
      JSON.stringify(['roofing', 'ridge_flashing', 'highland_rain', 'kerugoya']),
      'ACT-AMINA',
      'INST-EAQA-VER',
      'public_commons',
      4,
      '2026-08-06T09:00:00Z'
    );

    insertKnowledge.run(
      'KNW-2026-088',
      'KNW-2026-088',
      'UND-2026-0411',
      'RES-FAC-004',
      'method',
      'Validated Method: Floating Raft Bio-Digester Specification for Black Cotton Soil',
      'Reusable structural design & hydrostatic QA protocol proven at Wang\'uru to stop septic shear in expansive Mwea clay soils.',
      '1) Excavate 450mm below invert and lay compacted murram/hardcore cushion with geotextile separator. 2) Pour 200mm Class 25 reinforced floating raft (Y12 @ 150mm BRC). 3) Construct monolithic baffled chambers with Sika waterstop at cold joints. 4) Mandatory 48h hydrostatic test before backfill. Reduces 10-year lifecycle sanitation cost by 58% vs. masonry septic tanks.',
      JSON.stringify(['bio_digester', 'black_cotton_soil', 'sanitation', 'mwea', 'validated_method']),
      'ACT-AMINA',
      'INST-EAQA-VER',
      'public_commons',
      6,
      '2026-09-28T15:45:00Z'
    );

    insertKnowledge.run(
      'KNW-2026-089',
      'KNW-2026-089',
      'UND-2026-0411',
      'RES-FAC-004',
      'preventive_trigger',
      'Recurring Obligation: Annual Bio-Digester Baffle Inspection & Desludging Check',
      'Automatically scheduled 12-month preventive maintenance review triggered from UND-2026-0411 closure (due 2027-09-15).',
      'Inspect scum thickness in primary chamber, verify grease trap screen integrity, and capture effluent clarity photo. Prevents anaerobic blockage before costly excavation is needed.',
      JSON.stringify(['preventive_maintenance', 'sanitation', 'recurring_obligation']),
      'ACT-KAMAU',
      'INST-KRY-EDU',
      'public_commons',
      1,
      '2026-09-28T16:00:00Z'
    );

    insertKnowledge.run(
      'KNW-2026-094',
      'KNW-2026-094',
      'UND-2026-0422',
      'RES-FAC-002',
      'lesson',
      'Kirinyaga Mid-Zone Basalt Lens Advisory (65m–88m Borehole Stratum)',
      'Field drilling log reveals hard unweathered basalt lens across Baricho–Sagana corridor requiring pre-staged high-pressure button bits.',
      'Future borehole BoQs in Baricho, Kangai, and Sagana wards should include a priced provisional rock-drilling schedule between 60m and 90m depth to avoid mid-execution variation delays.',
      JSON.stringify(['borehole', 'geology', 'variation_prevention', 'baricho']),
      'ACT-KAMAU',
      'INST-KRY-EDU',
      'public_commons',
      2,
      '2026-11-25T08:30:00Z'
    );

    // 14. Studio Extensions (Ontology, Authority/SoD, Forms, Evidence Standards, Connectors, AI Policy)
    const insertExt = db.prepare(`
      INSERT INTO studio_extensions (id, kind, name, domain_pack_id, version, status, config_json, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const studioExts = [
      [
        'EXT-ONT-01',
        'ontology_field',
        'Facility Asset Seismic & Rain-Load Classification',
        'pack/facilities-maintenance',
        '2.1',
        'published',
        {
          targetEntity: 'Resource',
          fields: [
            { key: 'soilClass', type: 'enum', values: ['red_volcanic', 'expansive_black_cotton', 'alluvial'] },
            { key: 'designStormMmHr', type: 'number', unit: 'mm/hr', required: true },
            { key: 'custodianOccupancyCount', type: 'integer', required: true },
          ],
        },
        'ACT-NADIA',
        '2026-04-02T10:15:00Z',
      ],
      [
        'EXT-AUTH-01',
        'authority_rule',
        'Strict Four-Eyes Separation of Duties Policy',
        'pack/facilities-maintenance',
        '2.1',
        'published',
        {
          rules: [
            { id: 'SOD-01', rule: 'claim.submittedBy !== claim.reviewerId', enforcement: 'HARD_BLOCK', scope: 'All Completion Claims' },
            { id: 'SOD-02', rule: 'commitment.promisorInstitutionId !== verifier.institutionId', enforcement: 'HARD_BLOCK', scope: 'Independent Assurance' },
            { id: 'SOD-03', rule: 'decision.amountKes > 2000000 => actor.role == Director', enforcement: 'HARD_BLOCK', scope: 'Capital Authorisation' },
            { id: 'SOD-04', rule: 'ai_agent.tier !== restricted', enforcement: 'HARD_BLOCK', scope: 'All AI Actors' },
          ],
        },
        'ACT-NADIA',
        '2026-04-02T10:15:00Z',
      ],
      [
        'EXT-FORM-01',
        'form_schema',
        'Offline Field Inspection & Evidence Capture Surface',
        'pack/facilities-maintenance',
        '2.1',
        'published',
        {
          targetRole: 'Field Crew / Custodian',
          offlineCapable: true,
          autoHashAttachments: 'SHA-256',
          fields: ['workPackageTitle', 'activityType', 'summary', 'locationCoords', 'materialQty', 'photoArtifact'],
        },
        'ACT-NADIA',
        '2026-05-11T12:00:00Z',
      ],
      [
        'EXT-EVID-01',
        'evidence_standard',
        'ISO/IEC 17020 Structural Verification Standard',
        'pack/facilities-maintenance',
        '2.1',
        'published',
        {
          requiredArtifacts: 3,
          cryptographicDigest: 'SHA-256',
          attestationFormat: 'W3C Verifiable Credential 2.0 (Ed25519)',
          requirePhysicalCorroborationForHighRisk: true,
        },
        'ACT-AMINA',
        '2026-04-02T10:15:00Z',
      ],
      [
        'EXT-CONN-01',
        'connector',
        'Kenya IFMIS Treasury Authoritative Reference Bridge',
        'pack/facilities-maintenance',
        '1.4',
        'published',
        {
          direction: 'bidirectional_pointer',
          authoritativeOwner: 'Kenya IFMIS (External)',
          syncMode: 'Transactional Outbox + Idempotent Webhook',
          neverOverwriteExternalLedger: true,
          endpoint: 'https://ifmis-bridge.kirinyaga.go.ke/v2/reconciliation',
        },
        'ACT-MWANGI',
        '2026-07-09T09:00:00Z',
      ],
      [
        'EXT-AI-01',
        'ai_policy',
        'Four-Tier Operational Intelligence Governance Charter',
        'pack/facilities-maintenance',
        '2.0',
        'published',
        {
          agentId: 'ACT-AI-GRAPH',
          tiers: {
            interpret: { allowed: true, audit: 'logged', examples: 'Extract defect logs, detect duplicate intentions, summarise lineage' },
            recommend: { allowed: true, audit: 'logged', examples: 'Rank bottlenecks, flag under-evidenced claims, suggest reusable methods' },
            controlled_command: { allowed: true, audit: 'logged_with_human_review', examples: 'Draft preventive triggers or variation templates' },
            restricted: { allowed: false, enforcement: 'HARD_BLOCK', examples: 'Award contracts, authorise funds, independently verify claims, rule disputes' },
          },
          canPromoteToVerified: false,
        },
        'ACT-NADIA',
        '2026-09-01T10:00:00Z',
      ],
    ] as const;

    for (const e of studioExts) {
      insertExt.run(e[0], e[1], e[2], e[3], e[4], e[5], JSON.stringify(e[6]), e[7], e[8]);
    }

    // 15. Transactional Outbox Events (for Connect surface)
    const insertOutbox = db.prepare(`
      INSERT INTO outbox_events (id, event_type, aggregate_id, actor_id, institution_id, target_system, idempotency_key, payload_json, payload_hash, delivery_status, created_at, delivered_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const outboxSeeds = [
      [
        'OBX-001',
        'undertaking.mandate_authorised',
        'UND-2026-0418',
        'ACT-WANJIKU',
        'INST-KRY-EDU',
        'Kenya IFMIS Treasury Bridge',
        'idem-und-0418-auth-01',
        { undertakingCode: 'UND-2026-0418', budgetEnvelopeKes: 4850000, erpVote: 'IFMIS-KRY-2026-88412' },
        'delivered',
        '2026-08-10T09:00:04Z',
        '2026-08-10T09:00:06Z',
      ],
      [
        'OBX-002',
        'claim.challenged_rework_dispatched',
        'UND-2026-0418',
        'ACT-AMINA',
        'INST-EAQA-VER',
        'Rift Valley Partner Webhook',
        'idem-clm-0418-chal-01',
        { claimCode: 'CLM-0418-01', challengedArtifact: 'art-0418-3', counterClaim: 'CLM-0418-02' },
        'delivered',
        '2026-11-23T15:10:02Z',
        '2026-11-23T15:10:05Z',
      ],
      [
        'OBX-003',
        'value.ifmis_retention_hold_requested',
        'UND-2026-0418',
        'ACT-MWANGI',
        'INST-KRY-FIN',
        'Kenya IFMIS Treasury Bridge',
        'idem-ifmis-hold-0418',
        { voucherRef: 'IFMIS-VCH-2026-88412-01', holdAmountKes: 1356000, reason: 'Assurance contested' },
        'pending',
        '2026-11-24T08:12:00Z',
        null,
      ],
      [
        'OBX-004',
        'assurance.vc_attestation_issued',
        'UND-2026-0411',
        'ACT-AMINA',
        'INST-EAQA-VER',
        'County Public Commons Registry',
        'idem-vc-0411-01',
        { claimCode: 'CLM-0411-01', assuranceStanding: 'independently_verified', knowledgeCode: 'KNW-2026-088' },
        'delivered',
        '2026-09-22T14:40:10Z',
        '2026-09-22T14:40:12Z',
      ],
    ] as const;

    for (const o of outboxSeeds) {
      const pJson = JSON.stringify(o[7]);
      insertOutbox.run(o[0], o[1], o[2], o[3], o[4], o[5], o[6], pJson, sha256Hex(pJson), o[8], o[9], o[10]);
    }

    // 16. Hash-Chained Append-Only Provenance Log
    const insertProv = db.prepare(`
      INSERT INTO provenance_log (id, seq, entity_type, entity_id, command_name, actor_id, institution_id, actor_type, rationale, payload_hash, prev_log_hash, entry_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const provItems = [
      ['PRV-001', 'undertaking', 'UND-2026-0411', 'authorise_and_constitute_undertaking', 'ACT-WANJIKU', 'INST-KRY-EDU', 'human', 'Constituted Wang\'uru Bio-Digester Retrofit under wf/fac-maint@2.0', '2026-05-18T10:00:00Z'],
      ['PRV-002', 'undertaking', 'UND-2026-0418', 'authorise_and_constitute_undertaking', 'ACT-WANJIKU', 'INST-KRY-EDU', 'human', 'Constituted Kerugoya Girls Dormitory B Roof Restoration under wf/fac-maint@2.1', '2026-08-10T09:00:00Z'],
      ['PRV-003', 'claim', 'CLM-0411-01', 'verify_claim', 'ACT-AMINA', 'INST-EAQA-VER', 'verifier', 'Independent physical & hydrostatic verification passed; Ed25519 VC issued', '2026-09-22T14:40:00Z'],
      ['PRV-004', 'knowledge', 'KNW-2026-088', 'publish_knowledge_record', 'ACT-AMINA', 'INST-EAQA-VER', 'verifier', 'Published reusable Floating Raft Bio-Digester Method for Black Cotton Soil', '2026-09-28T15:45:00Z'],
      ['PRV-005', 'claim', 'CLM-0418-01', 'submit_completion_claim', 'ACT-KIPROP', 'INST-RVSW-CON', 'human', 'Submitted contractor completion claim with 3 SHA-256 hashed evidence artifacts', '2026-11-21T17:18:00Z'],
      ['PRV-006', 'claim', 'CLM-0418-02', 'submit_contradictory_claim', 'ACT-MUTHONI', 'INST-KGS-SCH', 'human', 'Custodian preserved contradictory post-rain leakage account alongside contractor claim', '2026-11-22T07:15:00Z'],
      ['PRV-007', 'claim', 'CLM-0418-01', 'challenge_claim', 'ACT-AMINA', 'INST-EAQA-VER', 'verifier', 'EAQA challenged East Ridge Flashing artifact (art-0418-3) and set undertaking assurance to contested', '2026-11-23T15:10:00Z'],
      ['PRV-008', 'activity', 'ACTV-0422-01', 'sync_field_batch', 'ACT-KIPROP', 'INST-RVSW-CON', 'human', 'Offline field variation synced with detected depth conflict vs. Coordinator record (queued for explicit resolution)', '2026-11-24T18:44:00Z'],
    ] as const;

    let prevHash = '0'.repeat(64);
    provItems.forEach((p, idx) => {
      const seq = idx + 1;
      // Same shape the kernel appends with, so a seeded row is indistinguishable
      // from an appended one when the chain is verified.
      const pHash = sha256Hex({ entityId: p[2], command: p[3], rationale: p[7], at: p[8] });
      const entryHash = sha256Hex({
        seq,
        prevLogHash: prevHash,
        payloadHash: pHash,
        actorId: p[4],
        commandName: p[3],
        createdAt: p[8],
      });
      insertProv.run(p[0], seq, p[1], p[2], p[3], p[4], p[5], p[6], p[7], pHash, prevHash, entryHash, p[8]);
      prevHash = entryHash;
    });
  });

  insertAll();
}
