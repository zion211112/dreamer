import assert from 'node:assert/strict';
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
  verifyBundleAgainstRegistry,
} from './engine.js';

function runSuite() {
  const db = getDb(':memory:');
  seedIfEmpty(db);

  // 1. Sovereignty Redaction Verification
  const directorBoot = getBootstrap(db, 'ACT-WANJIKU');
  const contractorBoot = getBootstrap(db, 'ACT-KIPROP');
  assert.equal(directorBoot.undertakings.length, 4, 'Director should see all 4 county undertakings');
  assert.ok(contractorBoot.sovereigntyStats.redactedPrivateCount > 0, 'Contractor must have private records redacted');

  const directorDossier = getUndertakingDossier(db, 'UND-2026-0418', 'ACT-WANJIKU');
  const contractorDossier = getUndertakingDossier(db, 'UND-2026-0418', 'ACT-KIPROP');
  assert.ok(directorDossier.decisions.some((d) => d.visibilityScope === 'institutional_private'), 'Director sees County private reserve price note');
  assert.ok(!contractorDossier.decisions.some((d) => d.visibilityScope === 'institutional_private'), 'Contractor MUST NOT see County private reserve price note');
  assert.equal(contractorDossier.undertaking.budgetEnvelopeKes, null, 'Contractor MUST NOT see internal budget envelope');
  assert.equal(contractorDossier.undertaking.budgetRedacted, true);

  // 2. Hard Separation of Duties Verification (Submitter barred from self-verifying)
  let sodCaught = false;
  try {
    executeCommand(db, {
      actorId: 'ACT-KIPROP',
      command: 'verify_claim',
      payload: { claimId: 'CLM-0418-01' },
    });
  } catch (err) {
    assert.ok(err instanceof EngineError);
    assert.equal(err.statusCode, 403);
    sodCaught = true;
  }
  assert.ok(sodCaught, 'Contractor attempting to self-verify MUST be hard-blocked with 403');

  // 3. Workflow B Guard: Cannot bind COM-0425-01 while EQ-CRANE-12T-07 collision exists
  let collisionBlocked = false;
  try {
    executeCommand(db, {
      actorId: 'ACT-KAMAU',
      command: 'bind_commitment',
      payload: { commitmentId: 'COM-0425-01' },
    });
  } catch (err) {
    assert.ok(err instanceof EngineError);
    assert.equal(err.code, 'WORKFLOW_GUARD_BLOCKED');
    collisionBlocked = true;
  }
  assert.ok(collisionBlocked, 'Workflow guard must block binding while equipment collision exists');

  // Resolve collision then bind cleanly!
  executeCommand(db, {
    actorId: 'ACT-KAMAU',
    command: 'resolve_encumbrance_collision',
    payload: { encumbranceId: 'ENC-005', newStartDate: '2026-12-10', newEndDate: '2026-12-15' },
  });
  const boundRes = executeCommand(db, {
    actorId: 'ACT-KAMAU',
    command: 'bind_commitment',
    payload: { commitmentId: 'COM-0425-01' },
  });
  assert.equal(boundRes.status, 'bound');

  // 4. Studio Live Compiler: Publish Draft v2.2 (requires 4 artifacts) -> Constitute New Undertaking -> Verify new Undertaking enforces v2.2!
  const simResult = simulateWorkflow(db, 'WF-FAC-2.2-DRAFT', 'ACT-AMINA', 3, false);
  const assureStep = simResult.steps.find((s) => s.stageId === 'capture_assure');
  assert.equal(assureStep?.passed, false, 'Draft v2.2 simulation must fail with only 3 artifacts (requires 4)');

  const pub = executeCommand(db, {
    actorId: 'ACT-NADIA',
    command: 'studio_publish_workflow',
    payload: { workflowId: 'WF-FAC-2.2-DRAFT' },
  });
  assert.equal(pub.version, '2.2');

  // Workflow A: Authorise INT-2026-091 -> must pin to newly published v2.2!
  const newUnd = executeCommand(db, {
    actorId: 'ACT-WANJIKU',
    command: 'authorise_and_constitute_undertaking',
    payload: { intentionId: 'INT-2026-091', budgetEnvelopeKes: 3800000 },
  });
  assert.equal(newUnd.workflowVersion, '2.2', 'Newly constituted Undertaking must compile against live Studio v2.2!');

  // Existing UND-2026-0411 stays pinned to v2.0!
  const legacy = getUndertakingDossier(db, 'UND-2026-0411', 'ACT-WANJIKU');
  assert.equal(legacy.undertaking.workflowVersion, '2.0', 'Existing undertakings stay pinned to constituting workflow version');

  // Enforce v2.2 4-artifact guard live on new Undertaking!
  let evidenceGuardBlocked = false;
  try {
    executeCommand(db, {
      actorId: 'ACT-KIPROP',
      command: 'submit_completion_claim',
      payload: {
        undertakingId: newUnd.undertakingId,
        title: 'Premature 2-artifact claim',
        artifacts: [
          { label: 'Photo 1', summary: 'Partial photo' },
          { label: 'Photo 2', summary: 'Partial photo' },
        ],
      },
    });
  } catch (err) {
    assert.ok(err instanceof EngineError);
    assert.equal(err.code, 'WORKFLOW_EVIDENCE_GUARD_FAILED');
    evidenceGuardBlocked = true;
  }
  assert.ok(evidenceGuardBlocked, 'Studio v2.2 published guard must reject <4 evidence artifacts live in Operate!');

  // 5. Workflow C: Offline Field Sync & Explicit Conflict Resolution
  const syncRes = executeCommand(db, {
    actorId: 'ACT-KIPROP',
    command: 'sync_field_batch',
    payload: {
      items: [
        {
          undertakingId: 'UND-2026-0422',
          workPackageTitle: 'Solar Array Trenching',
          summary: 'Excavated 35m conduit trench offline',
          observedAt: '2026-11-25T07:10:00Z',
          simulateConflict: true,
        },
      ],
    },
  }) as any;
  assert.equal(syncRes.syncedCount, 1);
  assert.equal(syncRes.results[0].conflictDetected, true);

  executeCommand(db, {
    actorId: 'ACT-KAMAU',
    command: 'resolve_sync_conflict',
    payload: { activityId: syncRes.results[0].activityId, choice: 'adopt_field' },
  });

  // 6. Workflow D + W3C Verifiable Credential 2.0 Tamper Detection
  const verifiedRes = executeCommand(db, {
    actorId: 'ACT-AMINA',
    command: 'verify_claim',
    payload: { claimId: 'CLM-0418-01', reviewNotes: 'Flashing reworked & re-tested under storm spray. Passed.' },
  });
  assert.equal(verifiedRes.assuranceState, 'independently_verified');

  const vcBundle = exportClaimVcBundle(db, 'CLM-0418-01', 'ACT-AMINA');
  const validCheck = verifyBundleAgainstRegistry(db, vcBundle);
  assert.equal(validCheck.cryptographicIntegrity, true);
  assert.equal(validCheck.issuerAuthenticity, true);
  assert.equal(validCheck.factualVerificationStanding, 'independently_verified');

  // Tamper 1 character -> MUST fail cryptographic integrity!
  const tampered = structuredClone(vcBundle);
  tampered.credentialSubject.title += ' (TAMPERED)';
  const tamperedCheck = verifyBundleAgainstRegistry(db, tampered);
  assert.equal(tamperedCheck.cryptographicIntegrity, false, 'Tampered W3C VC bundle MUST fail Ed25519 + SHA-256 verification!');

  // 7. Grounded Operational Intelligence + AI Provenance Audit
  const intel = runIntelligenceQuery(db, 'ACT-WANJIKU', 'overview');
  assert.ok(intel.findings.length >= 2);
  assert.equal(intel.aiActorId, 'ACT-AI-GRAPH');
  assert.ok(intel.provenanceEntryHash.length === 64);

  // 8. Network Operational Readiness Query
  const readiness = queryNetworkReadiness(db, { capability: 'roofing' });
  assert.ok(readiness.resources.length >= 1);

  // 9. Phase 5: Productive Possibility Engine -> Production Cell Foundry -> Proof-to-Capital Rail -> Industrial Multiplication
  const bootPpe = getBootstrap(db, 'ACT-WANJIKU');
  assert.ok(bootPpe.ppe.signals.length >= 4, 'Must seed Kenyan economic signals');
  assert.ok(bootPpe.ppe.cells.length >= 1, 'Must seed flagship Mt. Kenya Solar Cold-Chain Production Cell');
  assert.ok(bootPpe.ppe.ledgers.length >= 8, 'Must seed all 3 authoritative ledgers (Compute, Production & Rights, Monetary Settlement)');
  assert.ok(bootPpe.ppe.capitalPackets.length >= 1, 'Must seed Proof-to-Capital underwriting packet');
  assert.ok(bootPpe.ppe.metrics.domesticValueAddedAvgPct >= 60, 'Domestic Value Added must be computed live');

  // Form a brand-new Production Cell from SIG-2026-02 (Mwea Biomass Paddy Parboiling & Optical Grader)
  const formedCell = executeCommand(db, {
    actorId: 'ACT-WANJIKU',
    command: 'form_production_cell',
    payload: {
      signalId: 'SIG-2026-02',
      cellName: 'Mwea Rice-Husk Parboiling & Grader Production Cell',
      confirmedPoUnits: 6,
    },
  }) as { cellId: string; code: string; jobsCreated: number; confirmedPoValueKes: number };
  assert.ok(formedCell.cellId.startsWith('CELL-'), 'Formed Production Cell must return persistent ID');
  assert.ok(formedCell.jobsCreated >= 10, 'Jobs Engine must auto-generate productive roles from Production Cell');

  // Issue Ed25519-signed Proof-to-Capital financing packet for the new cell
  const capitalPkt = executeCommand(db, {
    actorId: 'ACT-WANJIKU',
    command: 'issue_capital_packet',
    payload: {
      cellId: formedCell.cellId,
      facilityType: 'po_financing',
      financierName: 'Equity Bank Agribusiness & SACCO Industrial Desk',
    },
  }) as { packetId: string; code: string; packetHash: string };
  assert.ok(capitalPkt.packetId.startsWith('CAP-'), 'Capital packet must persist');
  assert.ok(capitalPkt.packetHash.length === 64, 'Proof-to-Capital packet must carry SHA-256 + Ed25519 signature');

  // Trigger Industrial Multiplication: flagship cell spawns Tier-2 upstream supplier signal
  const spawnedSignal = executeCommand(db, {
    actorId: 'ACT-WANJIKU',
    command: 'spawn_multiplier_signal',
    payload: { cellId: 'CELL-2026-01' },
  }) as { signalId: string; code: string; title: string };
  assert.ok(spawnedSignal.signalId.startsWith('SIG-'), 'Industrial Multiplication must create new upstream economic signal');

  const postPpe = getBootstrap(db, 'ACT-WANJIKU');
  assert.equal(postPpe.ppe.cells.length, bootPpe.ppe.cells.length + 1, 'Cell count must increment in SQLite');
  assert.equal(postPpe.ppe.capitalPackets.length, bootPpe.ppe.capitalPackets.length + 1, 'Capital packet count must increment');
  assert.equal(postPpe.ppe.signals.length, bootPpe.ppe.signals.length + 1, 'Multiplier signal must persist in SQLite');
  assert.ok(postPpe.ppe.ledgers.length >= bootPpe.ppe.ledgers.length + 2, 'Authoritative Ledgers must append production & settlement entries');

  // 10. Phase 6: Effortless Human Flows (Kemoly builds BenbenOS/APT-LABS & mints; Christine adds funds, backs Kemoly, posts in Sociology Commons & claims work)
  const kemolyBoot = getBootstrap(db, 'ACT-KEMOLY');
  assert.equal(kemolyBoot.currentActor.name, 'Kemoly');
  assert.ok(kemolyBoot.human.assets.some((a) => a.id === 'ASSET-BENBENOS'), 'BenbenOS asset must exist');
  assert.ok(kemolyBoot.human.assets.some((a) => a.id === 'ASSET-APTLABS'), 'APT-LABS asset must exist');

  const commitRes = executeCommand(db, {
    actorId: 'ACT-KEMOLY',
    command: 'push_asset_commit',
    payload: {
      assetId: 'ASSET-BENBENOS',
      commitMessage: 'feat(shell): sacred-ratio window tiling engine',
      mintUnits: 75,
    },
  }) as { newVersion: string; mintedDelta: number };
  assert.equal(commitRes.mintedDelta, 75, 'Commit must mint requested build units');

  const christineBootBefore = getBootstrap(db, 'ACT-CHRISTINE');
  const topupRes = executeCommand(db, {
    actorId: 'ACT-CHRISTINE',
    command: 'add_wallet_funds',
    payload: { amountKes: 150000, rail: 'M-Pesa Instant Rail' },
  }) as { newBalanceKes: number };
  assert.equal(topupRes.newBalanceKes, christineBootBefore.human.wallet.cashKes + 150000);

  const investRes = executeCommand(db, {
    actorId: 'ACT-CHRISTINE',
    command: 'invest_in_asset',
    payload: { assetId: 'ASSET-BENBENOS', amountKes: 100000 },
  }) as { unitsAllocated: number; remainingCashKes: number };
  assert.ok(investRes.unitsAllocated > 0, 'Backing BenbenOS must allocate asset units');
  assert.equal(investRes.remainingCashKes, topupRes.newBalanceKes - 100000);

  const socioIdea = executeCommand(db, {
    actorId: 'ACT-CHRISTINE',
    command: 'post_commons_idea',
    payload: {
      community: 'Sociology',
      title: 'How Mutual-Aid Networks Accelerate Local Software Adoption',
      body: 'Field synthesis from Kirinyaga youth builders and cooperative stewards.',
      seekingCollaborators: true,
    },
  }) as { ideaId: string };
  assert.ok(socioIdea.ideaId.startsWith('IDEA-'));

  const claimedWork = executeCommand(db, {
    actorId: 'ACT-CHRISTINE',
    command: 'claim_work_opportunity',
    payload: { workId: 'WRK-02' },
  }) as { workId: string; rewardKes: number };
  assert.equal(claimedWork.workId, 'WRK-02');

  const postHuman = getBootstrap(db, 'ACT-CHRISTINE');
  assert.ok(postHuman.human.autopilotLog.length >= 6, 'Background autopilot agents must log every quiet verification step');

  console.log('✓ ALL APT-LABS KERNEL, SOVEREIGNTY, STUDIO, WORKFLOW A–E, CRYPTO VC, INTELLIGENCE, PPE & HUMAN FLOW TESTS PASSED!');
}

runSuite();
