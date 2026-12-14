import Database from 'better-sqlite3';
import { beforeAll, describe, expect, it } from 'vitest';
import { createSqliteStore, type KernelStore } from './db/kernel/store.js';
import { initSchema } from './db.js';
import { initAuthSchema } from './auth.js';
import {
  CredentialError,
  initCredentialSchema,
  issueContributionCredential,
  listCredentials,
  revokeContributionCredential,
  verifyContributionCredential,
  type ContributionCredential,
} from './credentials.js';
import { generateInstitutionKeypair } from './crypto.js';

/**
 * Contract for the contribution credential.
 *
 * The claim that matters is that this credential cannot be manufactured. It is
 * refused for unverified work, it is bound to the person it names, and a
 * revoked one still verifies cryptographically while being reported as
 * revoked — because a valid signature and a live claim are different facts.
 */

const NOW = new Date().toISOString();
const PERSON = 'PER-CRED-0001';
const ACTOR = 'ACT-CRED-0001';
const INSTITUTION = 'INST-CRED-ISSUER';
const UNDERTAKING = 'UND-CRED-0001';

let raw: Database.Database;
let db: KernelStore;
let keys: { publicKeyPem: string; privateKeyPem: string; fingerprint: string };

function seedClaim(id: string, assuranceState: string): void {
  raw
    .prepare(
      `INSERT INTO claims (id, code, undertaking_id, commitment_id, title, claim_type, assertion_text, submitted_by,
         institution_id, evidence_artifacts_json, payload_hash, issuer_signature_b64, lifecycle_state, assurance_state,
         review_disposition, reviewer_id, review_notes, challenged_items_json, adjudicated_at, observed_at, recorded_at, visibility_scope)
       VALUES (?, ?, ?, NULL, 'Intake repaired', 'completion', 'The intake was repaired to spec.', ?, ?, ?, 'h', 'sig',
         'submitted', ?, 'accepted', NULL, NULL, '[]', ?, ?, ?, 'public_commons')`,
    )
    .run(
      id,
      id,
      UNDERTAKING,
      ACTOR,
      INSTITUTION,
      JSON.stringify([{ type: 'photo', sha256: 'a'.repeat(64), caption: 'Before and after' }]),
      assuranceState,
      NOW,
      NOW,
      NOW,
    );
}

beforeAll(async () => {
  keys = generateInstitutionKeypair();
  raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  db = createSqliteStore(raw);
  initSchema(db);
  initAuthSchema(db);
  initCredentialSchema(db);

  raw
    .prepare(
      `INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
       VALUES (?, 'KMW', 'Kimunye Water Committee', 'organisation', 'Kenya', ?, ?, ?, 'institution', 'seeded')`,
    )
    .run(INSTITUTION, keys.fingerprint, keys.publicKeyPem, keys.privateKeyPem);
  raw
    .prepare(
      `INSERT INTO actors (id, name, role, institution_id, actor_type, monogram, capabilities_json, certifications_json, permissions_json, summary)
       VALUES (?, 'Wanjiku Mwangi', 'Builder', ?, 'human', 'WM', '[]', '[]', '[]', 'seeded')`,
    )
    .run(ACTOR, INSTITUTION);
  raw
    .prepare(
      `INSERT INTO pilot_persons (id, email, display_name, password_hash, kernel_actor_id, status, is_operator, created_at, updated_at)
       VALUES (?, 'wanjiku@example.test', 'Wanjiku Mwangi', 'x', ?, 'active', 0, ?, ?)`,
    )
    .run(PERSON, ACTOR, NOW, NOW);
  raw
    .prepare(
      `INSERT INTO workflow_definitions (id, code, name, domain_pack_id, version, status, stages_json, transitions_json,
         mandatory_evidence_json, created_by, published_at, created_at)
       VALUES ('WF-CRED', 'WF-CRED', 'Intake repair', 'facilities-maintenance', '1.0.0', 'published', '[]', '[]', '[]', ?, ?, ?)`,
    )
    .run(ACTOR, NOW, NOW);
  raw
    .prepare(
      `INSERT INTO undertakings (id, code, title, purpose, domain_pack_id, workflow_id, workflow_version, current_stage,
         lead_institution_id, accountable_actor_id, origin_intention_id, budget_envelope_kes, external_erp_ref,
         lifecycle_state, obligation_state, execution_state, assurance_state, mandate_text, acceptance_criteria_json,
         participating_institutions_json, created_at, updated_at)
       VALUES (?, 'UND-CRED-0001', 'Repair the Kimunye intake', 'Water flows again', 'facilities-maintenance',
         'WF-CRED', '1.0.0', 'assurance', ?, ?, NULL, 100000, NULL, 'active', 'bound', 'executing', 'assured',
         'Repair to spec', ?, '[]', ?, ?)`,
    )
    .run(UNDERTAKING, INSTITUTION, ACTOR, JSON.stringify(['Leak stopped for 30 days', 'Flow rate restored']), NOW, NOW);

  seedClaim('CLM-VERIFIED', 'independently_verified');
  seedClaim('CLM-PENDING', 'submitted');
}, 60_000);

describe('contribution credential — issuance', () => {
  it('refuses to issue for work that is not independently verified', async () => {
    await expect(
      issueContributionCredential(db, {
        subjectPersonId: PERSON,
        claimId: 'CLM-PENDING',
        issuedByPersonId: PERSON,
      }),
    ).rejects.toMatchObject({ code: 'WORK_NOT_VERIFIED' });
    // Nothing was written: a refusal leaves no half-credential behind.
    expect(await listCredentials(db, { subjectPersonId: PERSON })).toHaveLength(0);
  });

  it('issues a W3C VC 2.0 credential bound to the subject and the work', async () => {
    const { credential, recordId } = await issueContributionCredential(db, {
      subjectPersonId: PERSON,
      claimId: 'CLM-VERIFIED',
      issuedByPersonId: PERSON,
    });
    expect(credential['@context'][0]).toBe('https://www.w3.org/ns/credentials/v2');
    expect(credential.type).toContain('VerifiableCredential');
    expect(credential.type).toContain('ContributionCredential');
    expect(credential.credentialSubject.id).toBe(`did:aptlabs:person:${PERSON}`);
    expect(credential.credentialSubject.work.claimId).toBe('CLM-VERIFIED');
    expect(credential.credentialSubject.work.undertakingId).toBe(UNDERTAKING);
    // Criteria come from the undertaking's own acceptance criteria.
    expect(credential.credentialSubject.criteria).toContain('Leak stopped for 30 days');
    // Evidence points at the artifacts, so a verifier can go and check.
    expect(credential.credentialSubject.evidence[0].id).toBe('a'.repeat(64));
    expect(recordId).toMatch(/^CRD-/);
  });

  it('does not mint a second credential for the same work', async () => {
    const first = await issueContributionCredential(db, {
      subjectPersonId: PERSON,
      claimId: 'CLM-VERIFIED',
      issuedByPersonId: PERSON,
    });
    const second = await issueContributionCredential(db, {
      subjectPersonId: PERSON,
      claimId: 'CLM-VERIFIED',
      issuedByPersonId: PERSON,
    });
    expect(second.recordId).toBe(first.recordId);
    expect(await listCredentials(db, { subjectPersonId: PERSON })).toHaveLength(1);
  });
});

describe('contribution credential — independent verification', () => {
  async function issued(): Promise<ContributionCredential> {
    const { credential } = await issueContributionCredential(db, {
      subjectPersonId: PERSON,
      claimId: 'CLM-VERIFIED',
      issuedByPersonId: PERSON,
    });
    return credential;
  }

  it('verifies intact, signed by a known issuer, and standing', async () => {
    const verdict = await verifyContributionCredential(db, await issued());
    expect(verdict.cryptographicallyValid).toBe(true);
    expect(verdict.issuerKnown).toBe(true);
    expect(verdict.standing).toBe('valid');
    expect(verdict.subjectId).toBe(`did:aptlabs:person:${PERSON}`);
  });

  it('fails when the achievement is edited', async () => {
    const credential = await issued();
    const tampered = JSON.parse(JSON.stringify(credential)) as ContributionCredential;
    tampered.credentialSubject.achievement = 'Personally rebuilt the entire water system';
    const verdict = await verifyContributionCredential(db, tampered);
    expect(verdict.cryptographicallyValid).toBe(false);
    expect(verdict.summary).toContain('INTEGRITY FAILURE');
  });

  it('fails when the subject is re-pointed at someone else', async () => {
    const credential = await issued();
    const stolen = JSON.parse(JSON.stringify(credential)) as ContributionCredential;
    stolen.credentialSubject.id = 'did:aptlabs:person:PER-SOMEONE-ELSE';
    const verdict = await verifyContributionCredential(db, stolen);
    // The subject is inside the signed payload, so re-pointing breaks it.
    expect(verdict.cryptographicallyValid).toBe(false);
  });

  it('reports a revoked credential as revoked, not as invalid', async () => {
    const credential = await issued();
    const [record] = await listCredentials(db, { subjectPersonId: PERSON });
    await revokeContributionCredential(db, {
      recordId: record.id,
      byPersonId: PERSON,
      reason: 'The verification was withdrawn after a re-inspection.',
    });
    const verdict = await verifyContributionCredential(db, credential);
    // The signature is still the issuer's: that is a fact about the document.
    expect(verdict.cryptographicallyValid).toBe(true);
    // But it no longer stands: that is a fact about the claim.
    expect(verdict.standing).toBe('revoked');
    expect(verdict.revokedReason).toContain('withdrawn');
  });

  it('refuses a revocation with no reason', async () => {
    const [record] = await listCredentials(db, { subjectPersonId: PERSON });
    await expect(
      revokeContributionCredential(db, { recordId: record.id, byPersonId: PERSON, reason: '  ' }),
    ).rejects.toBeInstanceOf(CredentialError);
  });
});
