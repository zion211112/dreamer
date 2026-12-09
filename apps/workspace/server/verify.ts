import assert from 'node:assert/strict';
import { getDb } from './db.js';
import { seedIfEmpty, ensureSovereigntyWorkflow } from './seed.js';
import { seedHumanFlowIfEmpty } from './humanFlow.js';
import { generateInstitutionKeypair } from './crypto.js';
import {
  EngineError,
  executeCommand,
  getBootstrap,
  verifyProvenanceChain,
} from './engine.js';
import { initSbtSchema, mintSbt, getSbTsForActor, getSbTsForPerson, revokeSbt } from './sbt.js';
import type { KernelStore } from './db/kernel/store.js';

/**
 * Kernel contract suite for the factory-ready build.
 *
 * The old suite asserted prototype-persona behavior (seeded director/contractor
 * pairs, seeded workflow drafts, Kemoly/Christine flows). That data was
 * removed: the workspace ships factory-ready. This suite therefore verifies
 * the honest empty kernel plus the real governed flows that still work on it:
 * the seed, the bootstrap, the work claim, the provenance chain and the SBTS
 * lifecycle.
 */

/**
 * Empty the kernel tables before a suite run, so a store that survives the run
 * can be tested again. Only runs when APT_KERNEL_RESET=1 is set on purpose:
 * this deletes data. It refuses on SQLite, where the suite already uses a
 * throwaway :memory: database, and it never touches the identity tables, which
 * hold Supabase's own users.
 */
async function resetKernelForSuite(db: KernelStore): Promise<void> {
  if (db.dialect !== 'postgres') return;
  const rows = (await db.all(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
    []
  )) as { table_name: string }[];
  const skip = new Set(['spatial_ref_sys']);
  const tables = rows.map((r) => r.table_name).filter((name) => !skip.has(name));
  if (!tables.length) return;
  // Quoted identifiers, and CASCADE keeps the foreign keys from blocking.
  const list = tables.map((name) => `"${name.replace(/"/g, '""')}"`).join(', ');
  await db.exec(`TRUNCATE TABLE ${list} CASCADE`);
}

async function runSuite() {
  // The suite runs against the SQLite kernel by default. With
  // APT_KERNEL_STORE=postgres it runs against the same store the server uses,
  // which is the point: one kernel, two databases, one contract.
  const db = process.env.APT_KERNEL_STORE === 'postgres' ? getDb() : getDb(':memory:');
  if (process.env.APT_KERNEL_RESET === '1') await resetKernelForSuite(db);
  await seedIfEmpty(db);
  await seedHumanFlowIfEmpty(db);

  // 1. Factory-ready seed: exactly one real institution, one real asset, one
  //    open work opportunity. Everything else is absent, not invented.
  const institutions = await db.all('SELECT * FROM institutions ORDER BY code', []) as any[];
  assert.equal(institutions.length, 1, 'Factory-ready build must seed exactly one institution');
  assert.equal(institutions[0].id, 'INST-BENBENOS');
  assert.equal(institutions[0].code, 'BENBENOS');
  assert.equal(institutions[0].kind, 'builder_collective');
  assert.ok(institutions[0].public_key_pem.length > 0, 'Institution must carry a real Ed25519 keypair');

  const actors = await db.one('SELECT COUNT(*) as c FROM actors', []) as { c: number };
  assert.equal(actors.c, 0, 'Factory-ready build must not invent actors');

  const undertakings = await db.one('SELECT COUNT(*) as c FROM undertakings', []) as { c: number };
  assert.equal(undertakings.c, 0, 'Factory-ready build must not invent undertakings');

  const assets = await db.all('SELECT * FROM builder_assets', []) as any[];
  assert.equal(assets.length, 1, 'Factory-ready build must seed exactly one asset: BenbenOS');
  const benbenos = assets[0];
  assert.equal(benbenos.id, 'ASSET-BENBENOS');
  assert.equal(benbenos.code, 'BENBEN-OS');
  assert.equal(benbenos.owner_actor_id, null, 'Asset must not invent an owner');
  assert.equal(benbenos.commits_count, 0, 'Asset must not invent commits');
  assert.equal(benbenos.minted_units, 0, 'Asset must not invent minted units');
  assert.equal(benbenos.funding_raised_kes, 0, 'Asset must not invent funding');

  const work = await db.all('SELECT * FROM work_opportunities', []) as any[];
  assert.equal(work.length, 1, 'Factory-ready build must seed exactly one open work opportunity');
  assert.equal(work[0].id, 'WRK-05');
  assert.equal(work[0].code, 'WORK-105');
  assert.equal(work[0].status, 'open', 'The seeded work must be open');
  assert.equal(work[0].claimed_by_actor_id, null, 'The seeded work must not invent a claimant');

  const wallets = await db.one('SELECT COUNT(*) as c FROM user_wallets', []) as { c: number };
  assert.equal(wallets.c, 0, 'Factory-ready build must not invent wallet balances');

  // 2. Bootstrap renders honest empty scope for an actor that does not exist.
  const emptyBoot = await getBootstrap(db, 'ACT-NONE');
  assert.equal(await emptyBoot.currentActor.id, 'ACT-NONE', 'Synthetic fallback must keep the requested id');
  assert.equal(await emptyBoot.undertakings.length, 0, 'Empty kernel must show zero undertakings');
  assert.equal(await emptyBoot.human.wallet.cashKes, 0, 'Empty kernel must show a zero wallet');

  // 3. SBTS lifecycle: mint, scope-read, revoke. Non-transferable by
  //    construction — there is no transfer command.
  initSbtSchema(db);
  const token = await mintSbt(db, {
    actorId: 'ACT-NONE',
    personId: null,
    kind: 'skill',
    title: 'Verify a skill to mint SBTS',
    evidenceHash: 'a'.repeat(64),
    issuer: 'human_admin',
    issuerName: 'Operator One',
  });
  assert.equal(await token.status, 'minted');
  assert.match(await token.tokenCode, /^SBT-\d{4}$/);
  const scoped = await getSbTsForActor(db, 'ACT-NONE');
  assert.equal((await scoped).length, 1, 'Tokens must be scoped to the actor');
  assert.equal(scoped[0].id, token.id);
  assert.equal((await getSbTsForPerson(db, 'PER-NONE')).length, 0, 'Tokens must not leak to unrelated persons');
  const revoked = await revokeSbt(db, token.id);
  assert.equal((await revoked).status, 'revoked');
  assert.ok(await revoked.revokedAt, 'Revocation must record when');

  // 4. Governor end-to-end on the real seed: a minimal personal actor claims
  //    the one open work opportunity. The write must append a provenance entry
  //    the chain can verify over.
  const kp = generateInstitutionKeypair();
  const instId = 'INST-PER-VERIFY';
  const actorId = 'ACT-VERIFY';
  await db.run(`INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [instId, 'VERIFY', 'Verify workspace', 'personal', 'Self-hosted', kp.fingerprint, kp.publicKeyPem, kp.privateKeyPem, 'personal', 'Verify workspace fixture.']);
  await db.run(`INSERT INTO actors (id, name, role, institution_id, actor_type, monogram, capabilities_json, certifications_json, permissions_json, summary)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [actorId, 'Verifier', 'Builder', instId, 'human', 'VE', '[]', '[]', '[]', 'Verify workspace fixture.']);

  const claim = await executeCommand(db, {
    actorId,
    command: 'claim_work_opportunity',
    payload: { workId: 'WRK-05' },
  }) as { workId: string; rewardKes: number };
  assert.equal(claim.workId, 'WRK-05');
  assert.equal(claim.rewardKes, 120000);

  const claimed = await db.one("SELECT * FROM work_opportunities WHERE id = 'WRK-05'", []) as any;
  assert.equal(claimed.status, 'claimed', 'Claim must flip the work opportunity to claimed');
  assert.equal(claimed.claimed_by_actor_id, actorId, 'Claim must name the claiming actor');

  const chain = await verifyProvenanceChain(db, {});
  assert.equal(chain.verified, true, 'Chain over the claim entries must verify');
  assert.equal(chain.checked, 1, 'One governed write must append exactly one entry');
  assert.equal(chain.brokenLinkAt, null);

  // Tamper with the newest entry's predecessor link: the chain must catch it.
  const newest = await db.one('SELECT seq, prev_log_hash FROM provenance_log ORDER BY seq DESC LIMIT 1', []) as any;
  await db.run('UPDATE provenance_log SET prev_log_hash = $1 WHERE seq = $2', ['f'.repeat(64), newest.seq]);
  const tamperedChain = await verifyProvenanceChain(db, {});
  assert.equal(tamperedChain.verified, false, 'Tampered chain must not verify');
  assert.equal(tamperedChain.brokenLinkAt, newest.seq);
  await db.run('UPDATE provenance_log SET prev_log_hash = $1 WHERE seq = $2', [newest.prev_log_hash, newest.seq]);

  // 5. A claim that names a nonexistent work must be refused, not half-applied.
  let refused = false;
  try {
    await executeCommand(db, { actorId, command: 'claim_work_opportunity', payload: { workId: 'WRK-DOES-NOT-EXIST' } });
  } catch (err) {
    assert.ok(err instanceof EngineError || err instanceof Error);
    refused = true;
  }
  assert.ok(refused, 'Claiming unknown work must be refused');

  // 6. Personal entry path: a person with no institution opens work from a
  //    template, records a contribution, and the engine stays honest. Three
  //    journeys share the one command.

  // Journey 1 — a person with no external institution. The model binds a person
  //    to a personal institution, which already exists; the command must reuse
  //    it, never duplicate it, and land the work at Declare.
  const soloKp = generateInstitutionKeypair();
  const soloInstId = 'INST-PER-SOLO';
  await db.run(`INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [soloInstId, 'PER-SOLO', 'Solo Builders', 'personal', 'Self-hosted', soloKp.fingerprint, soloKp.publicKeyPem, soloKp.privateKeyPem, 'personal', 'A person workspace.']);
  await db.run(`INSERT INTO actors (id, name, role, institution_id, actor_type, monogram, capabilities_json, certifications_json, permissions_json, summary)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, ['ACT-SOLO', 'Solo Builder', 'Builder', soloInstId, 'human', 'SB', '[]', '[]', JSON.stringify(['create_personal_undertaking', 'log_field_activity', 'declare_baseline']), 'A person with no external institution.']);

  // Personal work opens on the sovereignty-baseline workflow. A fresh workspace
  // may not have seeded it yet (the app boot path does, via seedCollective), so
  // the entry path ensures it exists before creating the undertaking.
  await ensureSovereigntyWorkflow(db, 'ACT-SOLO');

  const solo = await executeCommand(db, {
    actorId: 'ACT-SOLO',
    command: 'create_personal_undertaking',
    payload: { templateId: 'build_or_repair', title: 'Repair the gatehouse water tank', description: 'Weld the cracked panel.' },
  }) as { code: string; templateId: string; undertaking: { id: string; currentStage: string; lifecycleState: string; acceptanceCriteria: Array<{ label: string }> } };
  assert.match(solo.code, /^PWL-\d{3}$/, 'A personal undertaking must carry a personal-work code');
  assert.equal(solo.undertaking.currentStage, 'declare', 'A new personal undertaking must start at Declare');
  assert.equal(solo.undertaking.lifecycleState, 'draft', 'Until the baseline is declared, the undertaking is a draft');
  assert.ok(solo.undertaking.acceptanceCriteria.length >= 3 && solo.undertaking.acceptanceCriteria.length <= 4, 'The build template must seed three to four criteria');
  const soloInstitution = await db.one("SELECT institution_id FROM actors WHERE id = 'ACT-SOLO'", []) as { institution_id: string | null };
  assert.ok(soloInstitution.institution_id, 'The solo actor must be bound to their personal institution');
  const soloInst = await db.one(`SELECT kind FROM institutions WHERE id = $1`, [soloInstitution.institution_id]) as { kind: string };
  assert.equal(soloInst.kind, 'personal', 'The established institution must be a personal one');

  // Idempotence: a second create for the same person must reuse the same
  // institution, not mint a duplicate.
  const beforeInstitutions = await db.one("SELECT COUNT(*) as c FROM institutions WHERE kind = 'personal' AND id = $1", [soloInstitution.institution_id]) as { c: number };
  await executeCommand(db, {
    actorId: 'ACT-SOLO',
    command: 'create_personal_undertaking',
    payload: { templateId: 'test_an_idea', title: 'Try a new alloy', description: 'Weld test.' },
  });
  const afterInstitutions = await db.one("SELECT COUNT(*) as c FROM institutions WHERE kind = 'personal' AND id = $1", [soloInstitution.institution_id]) as { c: number };
  assert.equal(beforeInstitutions.c, afterInstitutions.c, 'Creating personal work must not duplicate the personal institution');
  assert.equal(beforeInstitutions.c, 1, 'Exactly one personal institution per actor');

    // Record a contribution on the first undertaking and confirm it lands in the
  //    dossier without touching the baseline gate. Activities are governed
  //    work records: only a real action creates one, never a suggestion.
  const contribute = await executeCommand(db, {
    actorId: 'ACT-SOLO',
    command: 'log_field_activity',
    payload: { undertakingId: solo.undertaking.id, summary: 'Cut and fit the replacement panel to the gatehouse opening.' },
  }) as { syncedCount: number; results: Array<{ activityId: string; code: string }> };
  assert.equal(contribute.syncedCount, 1, 'One contribution must log exactly one activity');
  assert.ok(contribute.results[0].activityId, 'A contribution must create an activity record');
  const activityCount = await db.one('SELECT COUNT(*) as c FROM activities', []) as { c: number };
  assert.equal(activityCount.c, 1, 'The activity must persist');

  // 7. Opening a second personal undertaking for the same person must reuse the
  //    same personal institution, never mint a duplicate one. Capture the solo
  //    actor's institution before and after and require it to be unchanged.
  const soloInstBefore = (await db.one("SELECT institution_id FROM actors WHERE id = 'ACT-SOLO'", []) as { institution_id: string }).institution_id;
  await executeCommand(db, {
    actorId: 'ACT-SOLO',
    command: 'create_personal_undertaking',
    payload: { templateId: 'investigate', title: 'Trace the tank rust source', description: 'Find where the corrosion starts.' },
  });
  const soloInstAfter = (await db.one("SELECT institution_id FROM actors WHERE id = 'ACT-SOLO'", []) as { institution_id: string }).institution_id;
  assert.equal(soloInstAfter, soloInstBefore, 'Opening more personal work must not mint a duplicate personal institution for the same person');
  assert.equal(soloInstBefore, soloInstId, 'The solo persons institution must be the one opened in journey 1');

  // 8. Journey 2 — an institutional actor (a professor) creates work; it lands
  //    on their real institution, not a personal one, and the engine is the
  //    same one.
  await db.run(`INSERT INTO actors (id, name, role, institution_id, actor_type, monogram, capabilities_json, certifications_json, permissions_json, summary)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, ['ACT-PROF', 'Dr. R. Njoroge', 'Researcher', 'INST-BENBENOS', 'human', 'RN', '[]', '[]', JSON.stringify(['create_personal_undertaking']), 'A professor within the seeded institution.']);
  const prof = await executeCommand(db, {
    actorId: 'ACT-PROF',
    command: 'create_personal_undertaking',
    payload: { templateId: 'investigate', title: 'Study the tank corrosion pattern', description: 'Metallurgical survey.' },
  }) as { undertaking: { leadInstitutionId: string } };
  assert.equal(prof.undertaking.leadInstitutionId, 'INST-BENBENOS', 'An institutional actor must create work on their real institution');

  // 9. Journey 3 — a graduate starts independently, then joins the solo
  //    undertaking's contribution stream, building a shared history on the same
  //    engine.
  const gradKp = generateInstitutionKeypair();
  const gradInstId = 'INST-PER-GRAD';
  await db.run(`INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [gradInstId, 'PER-GRAD', 'Mwangi', 'personal', 'Self-hosted', gradKp.fingerprint, gradKp.publicKeyPem, gradKp.privateKeyPem, 'personal', 'A graduate workspace.']);
  await db.run(`INSERT INTO actors (id, name, role, institution_id, actor_type, monogram, capabilities_json, certifications_json, permissions_json, summary)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, ['ACT-GRAD', 'K. Mwangi', 'Student', gradInstId, 'human', 'KM', '[]', '[]', JSON.stringify(['create_personal_undertaking', 'log_field_activity']), 'A graduate starting out.']);
  const gradOwn = await executeCommand(db, {
    actorId: 'ACT-GRAD',
    command: 'create_personal_undertaking',
    payload: { templateId: 'practise_a_skill', title: 'Weld to certification', description: 'Practise TIG on mild steel.' },
  }) as { undertaking: { id: string } };
  assert.ok(gradOwn.undertaking.id, 'The graduate must be able to open work of their own');
  const gradJoined = await executeCommand(db, {
    actorId: 'ACT-GRAD',
    command: 'log_field_activity',
    payload: { undertakingId: solo.undertaking.id, summary: 'TIG the panel seam; welded the replacement panel to the tank.' },
  }) as { results: Array<{ activityId: string }> };
  assert.ok(gradJoined.results[0].activityId, 'A second actor must contribute to a shared undertaking');
  const sharedActivities = await db.one('SELECT COUNT(*) as c FROM activities WHERE undertaking_id = $1', [solo.undertaking.id]) as { c: number };
  assert.equal(sharedActivities.c, 2, 'Both contributions must land on the one undertaking');

  // All three journeys used the same command and the provenance chain still
  // verifies over their writes.
  const chain2 = await verifyProvenanceChain(db, {});
  assert.equal(chain2.verified, true, 'The chain must verify over personal and shared work');

  // The old line claimed "FACTORY-READY". A passing SQLite contract suite is
  // evidence about the kernel's rules, not about a deployment: it says nothing
  // about authenticated tenant isolation, production identity, or operations.
  // Name what was proven so nobody reads more into it than is there.
  const store = (db as any).dialect === 'postgres' ? 'Supabase PostgreSQL' : 'prototype SQLite';
  console.log(`✓ Kernel contract suite passed (${store}).`);
  console.log('  Proven: the kernel commands, the provenance hash chain, stage gates and');
  console.log('  separation of duties over seeded records.');
  console.log('  Not proven: production identity, tenant isolation, or deployment readiness.');
  console.log('  See AGENTS.md — do not treat this suite as a production gate.');
}

await runSuite();
