import assert from 'node:assert/strict';
import { getDb } from './db.js';
import { seedIfEmpty } from './seed.js';
import { seedHumanFlowIfEmpty } from './humanFlow.js';
import { generateInstitutionKeypair } from './crypto.js';
import {
  EngineError,
  executeCommand,
  getBootstrap,
  verifyProvenanceChain,
} from './engine.js';
import { initSbtSchema, mintSbt, getSbTsForActor, getSbTsForPerson, revokeSbt } from './sbt.js';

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

function runSuite() {
  const db = getDb(':memory:');
  seedIfEmpty(db);
  seedHumanFlowIfEmpty(db);

  // 1. Factory-ready seed: exactly one real institution, one real asset, one
  //    open work opportunity. Everything else is absent, not invented.
  const institutions = db.prepare('SELECT * FROM institutions ORDER BY code').all() as any[];
  assert.equal(institutions.length, 1, 'Factory-ready build must seed exactly one institution');
  assert.equal(institutions[0].id, 'INST-BENBENOS');
  assert.equal(institutions[0].code, 'BENBENOS');
  assert.equal(institutions[0].kind, 'builder_collective');
  assert.ok(institutions[0].public_key_pem.length > 0, 'Institution must carry a real Ed25519 keypair');

  const actors = db.prepare('SELECT COUNT(*) as c FROM actors').get() as { c: number };
  assert.equal(actors.c, 0, 'Factory-ready build must not invent actors');

  const undertakings = db.prepare('SELECT COUNT(*) as c FROM undertakings').get() as { c: number };
  assert.equal(undertakings.c, 0, 'Factory-ready build must not invent undertakings');

  const assets = db.prepare('SELECT * FROM builder_assets').all() as any[];
  assert.equal(assets.length, 1, 'Factory-ready build must seed exactly one asset: BenbenOS');
  const benbenos = assets[0];
  assert.equal(benbenos.id, 'ASSET-BENBENOS');
  assert.equal(benbenos.code, 'BENBEN-OS');
  assert.equal(benbenos.owner_actor_id, null, 'Asset must not invent an owner');
  assert.equal(benbenos.commits_count, 0, 'Asset must not invent commits');
  assert.equal(benbenos.minted_units, 0, 'Asset must not invent minted units');
  assert.equal(benbenos.funding_raised_kes, 0, 'Asset must not invent funding');

  const work = db.prepare('SELECT * FROM work_opportunities').all() as any[];
  assert.equal(work.length, 1, 'Factory-ready build must seed exactly one open work opportunity');
  assert.equal(work[0].id, 'WRK-05');
  assert.equal(work[0].code, 'WORK-105');
  assert.equal(work[0].status, 'open', 'The seeded work must be open');
  assert.equal(work[0].claimed_by_actor_id, null, 'The seeded work must not invent a claimant');

  const wallets = db.prepare('SELECT COUNT(*) as c FROM user_wallets').get() as { c: number };
  assert.equal(wallets.c, 0, 'Factory-ready build must not invent wallet balances');

  // 2. Bootstrap renders honest empty scope for an actor that does not exist.
  const emptyBoot = getBootstrap(db, 'ACT-NONE');
  assert.equal(emptyBoot.currentActor.id, 'ACT-NONE', 'Synthetic fallback must keep the requested id');
  assert.equal(emptyBoot.undertakings.length, 0, 'Empty kernel must show zero undertakings');
  assert.equal(emptyBoot.human.wallet.cashKes, 0, 'Empty kernel must show a zero wallet');

  // 3. SBTS lifecycle: mint, scope-read, revoke. Non-transferable by
  //    construction — there is no transfer command.
  initSbtSchema(db);
  const token = mintSbt(db, {
    actorId: 'ACT-NONE',
    personId: null,
    kind: 'skill',
    title: 'Verify a skill to mint SBTS',
    evidenceHash: 'a'.repeat(64),
    issuer: 'human_admin',
    issuerName: 'Operator One',
  });
  assert.equal(token.status, 'minted');
  assert.match(token.tokenCode, /^SBT-\d{4}$/);
  const scoped = getSbTsForActor(db, 'ACT-NONE');
  assert.equal(scoped.length, 1, 'Tokens must be scoped to the actor');
  assert.equal(scoped[0].id, token.id);
  assert.equal(getSbTsForPerson(db, 'PER-NONE').length, 0, 'Tokens must not leak to unrelated persons');
  const revoked = revokeSbt(db, token.id);
  assert.equal(revoked.status, 'revoked');
  assert.ok(revoked.revokedAt, 'Revocation must record when');

  // 4. Governor end-to-end on the real seed: a minimal personal actor claims
  //    the one open work opportunity. The write must append a provenance entry
  //    the chain can verify over.
  const kp = generateInstitutionKeypair();
  const instId = 'INST-PER-VERIFY';
  const actorId = 'ACT-VERIFY';
  db.prepare(
    `INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(instId, 'VERIFY', 'Verify workspace', 'personal', 'Self-hosted', kp.fingerprint, kp.publicKeyPem, kp.privateKeyPem, 'personal', 'Verify workspace fixture.');
  db.prepare(
    `INSERT INTO actors (id, name, role, institution_id, actor_type, monogram, capabilities_json, certifications_json, permissions_json, summary)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(actorId, 'Verifier', 'Builder', instId, 'human', 'VE', '[]', '[]', '[]', 'Verify workspace fixture.');

  const claim = executeCommand(db, {
    actorId,
    command: 'claim_work_opportunity',
    payload: { workId: 'WRK-05' },
  }) as { workId: string; rewardKes: number };
  assert.equal(claim.workId, 'WRK-05');
  assert.equal(claim.rewardKes, 120000);

  const claimed = db.prepare("SELECT * FROM work_opportunities WHERE id = 'WRK-05'").get() as any;
  assert.equal(claimed.status, 'claimed', 'Claim must flip the work opportunity to claimed');
  assert.equal(claimed.claimed_by_actor_id, actorId, 'Claim must name the claiming actor');

  const chain = verifyProvenanceChain(db, {});
  assert.equal(chain.verified, true, 'Chain over the claim entries must verify');
  assert.equal(chain.checked, 1, 'One governed write must append exactly one entry');
  assert.equal(chain.brokenLinkAt, null);

  // Tamper with the newest entry's predecessor link: the chain must catch it.
  const newest = db.prepare('SELECT seq, prev_log_hash FROM provenance_log ORDER BY seq DESC LIMIT 1').get() as any;
  db.prepare('UPDATE provenance_log SET prev_log_hash = ? WHERE seq = ?').run('f'.repeat(64), newest.seq);
  const tamperedChain = verifyProvenanceChain(db, {});
  assert.equal(tamperedChain.verified, false, 'Tampered chain must not verify');
  assert.equal(tamperedChain.brokenLinkAt, newest.seq);
  db.prepare('UPDATE provenance_log SET prev_log_hash = ? WHERE seq = ?').run(newest.prev_log_hash, newest.seq);

  // 5. A claim that names a nonexistent work must be refused, not half-applied.
  let refused = false;
  try {
    executeCommand(db, { actorId, command: 'claim_work_opportunity', payload: { workId: 'WRK-DOES-NOT-EXIST' } });
  } catch (err) {
    assert.ok(err instanceof EngineError || err instanceof Error);
    refused = true;
  }
  assert.ok(refused, 'Claiming unknown work must be refused');

  console.log('✓ ALL APT-LABS FACTORY-READY CONTRACT TESTS PASSED!');
}

runSuite();
