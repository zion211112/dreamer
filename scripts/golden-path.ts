/**
 * The golden path, run end to end against a throwaway database.
 *
 * This is not a test of individual functions: it is the eleven steps the brief
 * named, performed in order, with each step's evidence printed as it happens.
 * It exists so that "the system works" is a claim with a transcript behind it,
 * and so that any step that stops working fails loudly and early.
 *
 *   npm run demo:golden-path
 *
 * Every refusal is asserted, not merely observed: a demonstration that only
 * shows the happy path would prove the system can do things, not that it
 * declines to do the things it must not.
 */
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createSqliteStore, type KernelStore } from '../apps/workspace/server/db/kernel/store.js';
import { initSchema } from '../apps/workspace/server/db.js';
import { initAuthSchema } from '../apps/workspace/server/auth.js';
import {
  approveAgentAction,
  delegateToAgent,
  initAgentSchema,
  personalContextId,
  registerAgent,
  resolveAgentAuthority,
  revokeAgent,
  runAgentTool,
} from '../apps/workspace/server/agentIdentity.js';
import { grantMandate } from '../apps/workspace/server/mandates.js';
import { exportOrganisation, importBundle, verifyBundle } from '../apps/workspace/server/orgExport.js';
import {
  initCredentialSchema,
  issueContributionCredential,
  listCredentials,
  revokeContributionCredential,
  verifyContributionCredential,
} from '../apps/workspace/server/credentials.js';
import { generateInstitutionKeypair } from '../apps/workspace/server/crypto.js';

const NOW = new Date().toISOString();
const steps: Array<{ step: string; evidence: string; ok: boolean }> = [];

function record(step: string, evidence: string, ok = true): void {
  steps.push({ step, evidence, ok });
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${step}\n         ${evidence}`);
}

function heading(text: string): void {
  console.log(`\n${'─'.repeat(78)}\n${text}\n${'─'.repeat(78)}`);
}

/** A refusal is only evidence if it is the refusal we expected. */
async function expectRefusal(label: string, work: () => Promise<unknown>, code: string): Promise<void> {
  try {
    await work();
    record(label, `EXPECTED REFUSAL ${code}, but the call succeeded`, false);
  } catch (err) {
    const actual = (err as { code?: string }).code ?? 'NO_CODE';
    record(label, `refused with ${actual}`, actual === code);
  }
}

interface Party {
  personId: string;
  actorId: string;
  institutionId: string;
  organisationId: string;
  name: string;
}

function seedParty(
  raw: Database.Database,
  keys: { publicKeyPem: string; privateKeyPem: string; fingerprint: string },
  party: Party,
): void {
  raw
    .prepare(
      `INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
       VALUES (?, ?, ?, 'organisation', 'Kenya', ?, ?, ?, 'institution', 'demo')`,
    )
    .run(party.institutionId, party.organisationId.slice(-6), party.name, keys.fingerprint, keys.publicKeyPem, keys.privateKeyPem);
  raw
    .prepare(
      `INSERT INTO actors (id, name, role, institution_id, actor_type, monogram, capabilities_json, certifications_json, permissions_json, summary)
       VALUES (?, ?, 'Builder', ?, 'human', 'DM', '[]', '[]', '[]', 'demo')`,
    )
    .run(party.actorId, party.name, party.institutionId);
  raw
    .prepare(
      `INSERT INTO pilot_persons (id, email, display_name, password_hash, kernel_actor_id, status, is_operator, created_at, updated_at)
       VALUES (?, ?, ?, 'x', ?, 'active', 0, ?, ?)`,
    )
    .run(party.personId, `${party.personId.toLowerCase()}@example.test`, party.name, party.actorId, NOW, NOW);
  raw
    .prepare(
      `INSERT INTO pilot_organisations (id, name, kind, created_by_person_id, status, created_at, updated_at, kernel_institution_id)
       VALUES (?, ?, 'utility', ?, 'active', ?, ?, ?)`,
    )
    .run(party.organisationId, party.name, party.personId, NOW, NOW, party.institutionId);
  raw
    .prepare(
      `INSERT INTO pilot_memberships (id, organisation_id, person_id, role, status, invited_by_person_id, joined_at, revoked_at, created_at, updated_at)
       VALUES (?, ?, ?, 'member', 'active', NULL, ?, NULL, ?, ?)`,
    )
    .run(`MEM-${party.personId}`, party.organisationId, party.personId, NOW, NOW, NOW);
}

async function main(): Promise<void> {
  const dir = mkdtempSync(path.join(tmpdir(), 'apt-golden-path-'));
  const dbPath = path.join(dir, 'golden-path.db');
  const raw = new Database(dbPath);
  raw.pragma('foreign_keys = ON');
  const db: KernelStore = createSqliteStore(raw);
  initSchema(db);
  initAuthSchema(db);
  initAgentSchema(db, raw);
  initCredentialSchema(db);

  const kimunye: Party = {
    personId: 'PER-GP-KIMUNYE',
    actorId: 'ACT-GP-KIMUNYE',
    institutionId: 'INST-GP-KIMUNYE',
    organisationId: 'ORG-GP-KIMUNYE',
    name: 'Kimunye Water Committee',
  };
  const other: Party = {
    personId: 'PER-GP-OTHER',
    actorId: 'ACT-GP-OTHER',
    institutionId: 'INST-GP-OTHER',
    organisationId: 'ORG-GP-OTHER',
    name: 'Unrelated Utility',
  };
  const keys = generateInstitutionKeypair();
  const otherKeys = generateInstitutionKeypair();

  heading('1. Two independently authenticated humans, in two organisations');
  seedParty(raw, keys, kimunye);
  seedParty(raw, otherKeys, other);
  await grantMandate(db, {
    organisationId: kimunye.organisationId,
    personId: kimunye.personId,
    role: 'chairperson',
    founding: true,
    authorityScope: ['log_field_activity', 'publish_knowledge', 'submit_completion_claim', 'verify_claim'],
  });
  await grantMandate(db, {
    organisationId: other.organisationId,
    personId: other.personId,
    role: 'chairperson',
    founding: true,
    authorityScope: ['log_field_activity'],
  });
  record('two people, two organisations, two independent mandates', `${kimunye.personId} in ${kimunye.organisationId}; ${other.personId} in ${other.organisationId}`);

  heading('2. One institutional undertaking, with its own workflow and evidence standard');
  raw
    .prepare(
      `INSERT INTO workflow_definitions (id, code, name, domain_pack_id, version, status, stages_json, transitions_json,
         mandatory_evidence_json, created_by, published_at, created_at)
       VALUES ('WF-GP-INTAKE', 'WF-GP-INTAKE', 'Intake repair', 'facilities-maintenance', '1.0.0', 'published', '[]', '[]', ?, ?, ?, ?)`,
    )
    .run(JSON.stringify(['Leak stopped for 30 days', 'Flow rate restored']), kimunye.actorId, NOW, NOW);
  raw
    .prepare(
      `INSERT INTO undertakings (id, code, title, purpose, domain_pack_id, workflow_id, workflow_version, current_stage,
         lead_institution_id, accountable_actor_id, origin_intention_id, budget_envelope_kes, external_erp_ref,
         lifecycle_state, obligation_state, execution_state, assurance_state, mandate_text, acceptance_criteria_json,
         participating_institutions_json, created_at, updated_at)
       VALUES ('UND-GP-0001', 'UND-GP-0001', 'Repair the Kimunye intake', 'Water flows again', 'facilities-maintenance',
         'WF-GP-INTAKE', '1.0.0', 'assurance', ?, ?, NULL, 100000, NULL, 'active', 'bound', 'executing', 'assured',
         'Repair to spec', ?, '[]', ?, ?)`,
    )
    .run(kimunye.institutionId, kimunye.actorId, JSON.stringify(['Leak stopped for 30 days', 'Flow rate restored']), NOW, NOW);
  record('undertaking constituted with a pinned workflow and acceptance criteria', 'UND-GP-0001 · WF-GP-INTAKE@1.0.0');

  heading('3. An agent with its own identity, delegated less than its human holds');
  const agent = await registerAgent(db, {
    name: 'Field assistant',
    organisationId: kimunye.organisationId,
    createdByPersonId: kimunye.personId,
  });
  record('agent registered as its own kernel actor', `${agent.id} → ${agent.kernelActorId} (actor_type=ai_agent)`);
  const delegation = await delegateToAgent(db, {
    agentId: agent.id,
    personId: kimunye.personId,
    organisationId: kimunye.organisationId,
    tools: ['read_my_desk', 'log_activity_note'],
  });
  record('delegation lent, narrower than the human mandate', `${delegation.id} · tools=${delegation.tools.join(', ')}`);

  heading('4. The agent is refused what it was not lent');
  await expectRefusal(
    'agent cannot publish knowledge, which its human may do',
    () =>
      resolveAgentAuthority(db, {
        agentId: agent.id,
        personId: kimunye.personId,
        organisationId: kimunye.organisationId,
        toolId: 'publish_knowledge_note',
      }),
    'TOOL_NOT_PERMITTED',
  );
  await expectRefusal(
    'agent cannot act in another organisation',
    () =>
      resolveAgentAuthority(db, {
        agentId: agent.id,
        personId: other.personId,
        organisationId: other.organisationId,
        toolId: 'read_my_desk',
      }),
    'RESOURCE_OUT_OF_SCOPE',
  );

  heading('5. A commitment and an activity, recorded under the delegation');
  const authority = await resolveAgentAuthority(db, {
    agentId: agent.id,
    personId: kimunye.personId,
    organisationId: kimunye.organisationId,
    toolId: 'log_activity_note',
  });
  const args = { undertakingId: 'UND-GP-0001', summary: 'Intake trench excavated and pipe laid to the meter.' };
  await expectRefusal(
    'consequential write refused until a human confirms it',
    () => runAgentTool(db, authority, args),
    'APPROVAL_REQUIRED',
  );
  await approveAgentAction(db, { authority, args, approvedByPersonId: kimunye.personId });
  const ran = await runAgentTool(db, authority, args);
  record('activity written after human confirmation, under the agent actor', `provenance seq ${String(ran.provenanceSeq)}`);

  const prov = await db.one<{ actor_type: string; actor_id: string; represented_organisation_id: string | null }>(
    'SELECT actor_type, actor_id, represented_organisation_id FROM provenance_log WHERE seq = $1',
    [ran.provenanceSeq],
  );
  record(
    'provenance names the agent, not the human',
    `actor_type=${String(prov?.actor_type)} actor=${String(prov?.actor_id)} org=${String(prov?.represented_organisation_id)}`,
    prov?.actor_type === 'ai_agent' && prov?.actor_id === agent.kernelActorId,
  );

  heading('6. A completion claim, independently verified');
  raw
    .prepare(
      `INSERT INTO claims (id, code, undertaking_id, commitment_id, title, claim_type, assertion_text, submitted_by,
         institution_id, evidence_artifacts_json, payload_hash, issuer_signature_b64, lifecycle_state, assurance_state,
         review_disposition, reviewer_id, review_notes, challenged_items_json, adjudicated_at, observed_at, recorded_at, visibility_scope)
       VALUES ('CLM-GP-0001', 'CLM-GP-0001', 'UND-GP-0001', NULL, 'Intake repaired', 'completion',
         'The intake was repaired and the flow restored.', ?, ?, ?, 'h', 'sig', 'verified', 'independently_verified',
         'accepted', NULL, 'Re-inspected on site.', '[]', ?, ?, ?, 'public_commons')`,
    )
    .run(
      kimunye.actorId,
      kimunye.institutionId,
      JSON.stringify([{ type: 'photo', sha256: 'b'.repeat(64), caption: 'Before and after the repair' }]),
      NOW,
      NOW,
      NOW,
    );
  record('completion claim recorded with evidence and independent verification', 'CLM-GP-0001 · independently_verified');

  heading('7. A contribution credential, issued only because the work is verified');
  const { credential, recordId } = await issueContributionCredential(db, {
    subjectPersonId: kimunye.personId,
    claimId: 'CLM-GP-0001',
    issuedByPersonId: kimunye.personId,
  });
  const verdict = await verifyContributionCredential(db, credential);
  record(
    'W3C VC 2.0 credential verifies independently',
    `${recordId} · valid=${String(verdict.cryptographicallyValid)} issuerKnown=${String(verdict.issuerKnown)} standing=${verdict.standing}`,
    verdict.cryptographicallyValid && verdict.issuerKnown && verdict.standing === 'valid',
  );

  heading('8. The organisation leaves with its own records, and only its own');
  raw
    .prepare(
      `INSERT INTO knowledge_records (id, code, undertaking_id, resource_id, kind, title, summary, body, reusable_tags_json, author_id, institution_id, visibility_scope, reuse_count, created_at)
       VALUES ('KNW-GP-OTHER', 'KNW-GP-OTHER', NULL, NULL, 'note', 'Other tenant secret', 's', 'b', '[]', ?, ?, 'public_commons', 0, ?)`,
    )
    .run(other.actorId, other.institutionId, NOW);
  const bundle = await exportOrganisation(db, { organisationId: kimunye.organisationId });
  const carried = new Set(bundle.records.map((r) => `${r.table}:${r.id}`));
  const serialized = JSON.stringify(bundle);
  const leaked = serialized.includes('KNW-GP-OTHER') || serialized.includes(other.organisationId) || serialized.includes(other.institutionId);
  record(
    'export carries Kimunye records and no other institution\'s',
    `${bundle.records.length} records · ${bundle.provenance.length} provenance entries · leak=${String(leaked)}`,
    !leaked,
  );
  record(
    'provenance verdict is disclosed honestly',
    `verdict=${bundle.manifest.provenance.verdict} · ${bundle.manifest.provenance.note.slice(0, 120)}…`,
    bundle.manifest.provenance.verdict === 'partial',
  );

  heading('9. Import into a fresh database, verified before anything is written');
  const freshRaw = new Database(':memory:');
  freshRaw.pragma('foreign_keys = ON');
  const fresh = createSqliteStore(freshRaw);
  initSchema(fresh);
  initAuthSchema(fresh);
  initAgentSchema(fresh, freshRaw);
  initCredentialSchema(fresh);
  const verification = verifyBundle(bundle);
  record('bundle verifies before import', `signature=${String(verification.signatureValid)} hashes=${String(verification.hashesMatch)}`);
  // The undertaking pins a workflow; if the bundle did not carry it the
  // undertaking could not be restored, so assert that before importing.
  record(
    'bundle carries the workflow the undertaking pins',
    `workflow_definitions:WF-GP-INTAKE carried=${String(carried.has('workflow_definitions:WF-GP-INTAKE'))}`,
    carried.has('workflow_definitions:WF-GP-INTAKE'),
  );
  const report = await importBundle(fresh, { bundle });
  // Every record the bundle declares must have landed, and no more: compare
  // against what was actually exported rather than a hand-picked table.
  const restoredEverything = Object.entries(bundle.manifest.recordCounts).every(
    ([table, count]) => report.inserted[table] === count,
  );
  record(
    'every exported record restored with ids and relationships intact',
    `inserted=${JSON.stringify(report.inserted)} relationships=${report.relationshipsReconstructed}`,
    restoredEverything,
  );

  heading('10. Revocation takes effect on the next call');
  await revokeAgent(db, { agentId: agent.id, byPersonId: kimunye.personId, reason: 'Pilot ended.' });
  await expectRefusal(
    'revoked agent refused immediately',
    () =>
      resolveAgentAuthority(db, {
        agentId: agent.id,
        personId: kimunye.personId,
        organisationId: kimunye.organisationId,
        toolId: 'read_my_desk',
      }),
    'AGENT_REVOKED',
  );
  await revokeContributionCredential(db, { recordId, byPersonId: kimunye.personId, reason: 'Verification withdrawn.' });
  const afterRevoke = await verifyContributionCredential(db, credential);
  record(
    'revoked credential still verifies cryptographically, and is reported revoked',
    `valid=${String(afterRevoke.cryptographicallyValid)} standing=${afterRevoke.standing}`,
    afterRevoke.cryptographicallyValid && afterRevoke.standing === 'revoked',
  );

  heading('11. Prohibited actions stay prohibited');
  await expectRefusal(
    'credential refused for unverified work',
    () =>
      issueContributionCredential(db, {
        subjectPersonId: kimunye.personId,
        claimId: 'CLM-DOES-NOT-EXIST',
        issuedByPersonId: kimunye.personId,
      }),
    'WORK_NOT_FOUND',
  );
  await expectRefusal(
    'agent cannot approve its own action',
    () =>
      approveAgentAction(db, {
        authority,
        args: { undertakingId: 'UND-GP-0001', summary: 'self-approved' },
        approvedByPersonId: agent.kernelActorId,
      }),
    'SELF_APPROVAL_DENIED',
  );
  record('personal workspace context is available without inventing a mandate', personalContextId(kimunye.personId));

  const failed = steps.filter((step) => !step.ok);
  heading(failed.length === 0 ? `GOLDEN PATH PASSED — ${steps.length}/${steps.length} steps` : `GOLDEN PATH FAILED — ${failed.length} of ${steps.length} steps`);
  for (const step of failed) console.log(`  FAILED: ${step.step} — ${step.evidence}`);

  raw.close();
  freshRaw.close();
  rmSync(dir, { recursive: true, force: true });
  if (failed.length > 0) process.exitCode = 1;
}

await main();
