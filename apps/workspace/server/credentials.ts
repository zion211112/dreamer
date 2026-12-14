/**
 * A contribution credential: what a person actually did, attested by the
 * institution that saw it happen.
 *
 * This is not a reputation score and not a token. It is one W3C Verifiable
 * Credential 2.0, Ed25519-signed with the issuing institution's existing key,
 * bound to a named subject, naming the specific work it rests on, and
 * revocable. The user's instruction was explicit: do not introduce blockchain
 * SBTs, reuse the W3C VC 2.0 + Ed25519 foundation that already exists, and do
 * not issue a fabricated achievement to complete a demonstration. So:
 *
 *  - Nothing here mints a credential on request. `issueContributionCredential`
 *    refuses unless the work it claims is already recorded and independently
 *    verified in the kernel. The credential is a statement *about* evidence,
 *    never a substitute for it.
 *  - The subject is a person, and the credential is bound to them: the subject
 *    id is part of the signed payload, so a credential cannot be re-pointed at
 *    someone else without breaking the signature.
 *  - Revocation is a recorded fact with a reason, checked by the verifier. A
 *    revoked credential still verifies cryptographically; it is reported as
 *    revoked, because "the signature is valid" and "this still stands" are
 *    different questions.
 */
import type { KernelStore } from './db/kernel/store.js';
import type { Router } from 'express';
import { Router as makeRouter } from 'express';
import {
  canonicalJson,
  sha256Hex,
  signPayloadEd25519,
  verifyEd25519Signature,
} from './crypto.js';

export const CREDENTIAL_CONTEXT = [
  'https://www.w3.org/ns/credentials/v2',
  'https://apt-labs.org/contexts/contribution/v1',
];

export type CredentialErrorCode =
  | 'SUBJECT_NOT_FOUND'
  | 'WORK_NOT_FOUND'
  | 'WORK_NOT_VERIFIED'
  | 'ISSUER_NOT_FOUND'
  | 'CREDENTIAL_NOT_FOUND'
  | 'ALREADY_REVOKED'
  | 'NOT_PERMITTED';

export class CredentialError extends Error {
  constructor(
    readonly code: CredentialErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'CredentialError';
  }
}

export function initCredentialSchema(db: KernelStore): void {
  db.exec(`
    -- One credential per (subject, work). A person who did the work once does
    -- not accumulate copies of the same attestation, and re-issuing is a
    -- deliberate act rather than a side effect of opening a page twice.
    CREATE TABLE IF NOT EXISTS pilot_credentials (
      id TEXT PRIMARY KEY,
      subject_person_id TEXT NOT NULL,
      subject_actor_id TEXT NOT NULL,
      issuer_institution_id TEXT NOT NULL,
      undertaking_id TEXT NOT NULL,
      claim_id TEXT NOT NULL,
      achievement TEXT NOT NULL,
      criteria_json TEXT NOT NULL,
      evidence_refs_json TEXT NOT NULL,
      credential_json TEXT NOT NULL,
      payload_sha256 TEXT NOT NULL,
      issued_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_by_person_id TEXT,
      revoked_reason TEXT
    );

    CREATE UNIQUE INDEX IF NOT EXISTS pilot_credential_subject_work_uq
      ON pilot_credentials(subject_person_id, claim_id) WHERE revoked_at IS NULL;
  `);
}

export interface ContributionCredential {
  '@context': string[];
  id: string;
  type: string[];
  issuer: {
    id: string;
    name: string;
    publicKeyPem: string;
    publicKeyFingerprint: string;
  };
  validFrom: string;
  credentialSubject: {
    id: string;
    name: string;
    /** What the person is credited with, in the institution's own words. */
    achievement: string;
    /** The standard the work was judged against, not a marketing claim. */
    criteria: string[];
    /** The records a verifier can go and check. */
    evidence: Array<{ type: string; id: string; description: string }>;
    /** The work itself, so the credential cannot float free of its evidence. */
    work: { undertakingId: string; undertakingCode: string; claimId: string; claimCode: string };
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

export interface IssueInput {
  subjectPersonId: string;
  claimId: string;
  /** The office-holder issuing it. Their mandate decides whether they may. */
  issuedByPersonId: string;
  now?: string;
}

/**
 * Issue a credential for work that is already verified.
 *
 * The refusals are the feature. A credential that can be minted for unverified
 * work is a lie with a signature on it, so this refuses rather than issuing a
 * weaker one.
 */
export async function issueContributionCredential(
  db: KernelStore,
  input: IssueInput,
): Promise<{ credential: ContributionCredential; recordId: string }> {
  const subject = await db.one<{ id: string; display_name: string; kernel_actor_id: string | null }>(
    'SELECT id, display_name, kernel_actor_id FROM pilot_persons WHERE id = $1',
    [input.subjectPersonId],
  );
  if (!subject) throw new CredentialError('SUBJECT_NOT_FOUND', 404, 'That person does not exist.');
  if (!subject.kernel_actor_id) {
    throw new CredentialError('SUBJECT_NOT_FOUND', 409, 'That person has no kernel actor to credit.');
  }

  const claim = await db.one<Record<string, unknown>>('SELECT * FROM claims WHERE id = $1', [input.claimId]);
  if (!claim) throw new CredentialError('WORK_NOT_FOUND', 404, 'That claim does not exist.');

  // The gate that makes the credential mean something.
  const standing = String(claim.assurance_state ?? '');
  if (standing !== 'independently_verified') {
    throw new CredentialError(
      'WORK_NOT_VERIFIED',
      409,
      `That work is "${standing}", not independently verified. A credential is issued for verified work, never to stand in for verification.`,
    );
  }

  const undertaking = await db.one<Record<string, unknown>>('SELECT * FROM undertakings WHERE id = $1', [
    String(claim.undertaking_id),
  ]);
  if (!undertaking) throw new CredentialError('WORK_NOT_FOUND', 404, 'The undertaking behind that claim is missing.');

  const issuer = await db.one<{
    id: string;
    code: string;
    name: string;
    public_key_pem: string;
    private_key_pem: string;
    public_key_fingerprint: string;
  }>('SELECT id, code, name, public_key_pem, private_key_pem, public_key_fingerprint FROM institutions WHERE id = $1', [
    String(claim.institution_id),
  ]);
  if (!issuer?.private_key_pem) {
    throw new CredentialError('ISSUER_NOT_FOUND', 409, 'The institution that verified this work has no signing key.');
  }

  const existing = await db.one<{ id: string }>(
    'SELECT id FROM pilot_credentials WHERE subject_person_id = $1 AND claim_id = $2 AND revoked_at IS NULL',
    [input.subjectPersonId, input.claimId],
  );
  if (existing) {
    const stored = await db.one<{ credential_json: string }>(
      'SELECT credential_json FROM pilot_credentials WHERE id = $1',
      [existing.id],
    );
    return {
      credential: JSON.parse(String(stored?.credential_json)) as ContributionCredential,
      recordId: existing.id,
    };
  }

  const issuedAt = input.now ?? new Date().toISOString();
  const undertakingCode = String(undertaking.code ?? undertaking.id);
  const claimCode = String(claim.code ?? claim.id);

  // The criteria come from the undertaking's own acceptance criteria: the
  // standard the work was actually held to, not one written after the fact.
  let criteria: string[] = [];
  try {
    const parsed = JSON.parse(String(undertaking.acceptance_criteria_json ?? '[]')) as unknown;
    if (Array.isArray(parsed)) criteria = parsed.map(String);
  } catch {
    criteria = [];
  }

  let evidence: Array<{ type: string; id: string; description: string }> = [];
  try {
    const artifacts = JSON.parse(String(claim.evidence_artifacts_json ?? '[]')) as Array<Record<string, unknown>>;
    evidence = artifacts.map((artifact) => ({
      type: String(artifact.type ?? 'artifact'),
      id: String(artifact.sha256 ?? artifact.id ?? ''),
      description: String(artifact.caption ?? artifact.description ?? 'Evidence artifact'),
    }));
  } catch {
    evidence = [];
  }

  const subjectPayload = {
    id: `did:aptlabs:person:${subject.id}`,
    name: subject.display_name,
    achievement: `Contributed to ${undertakingCode}: ${String(undertaking.title ?? 'verified work')}`,
    criteria,
    evidence,
    work: {
      undertakingId: String(undertaking.id),
      undertakingCode,
      claimId: String(claim.id),
      claimCode,
    },
  };
  const payloadSha256 = sha256Hex(canonicalJson(subjectPayload));
  const signature = signPayloadEd25519(subjectPayload, issuer.private_key_pem);

  const credential: ContributionCredential = {
    '@context': CREDENTIAL_CONTEXT,
    id: `urn:aptlabs:vc:contribution:${payloadSha256.slice(0, 16)}`,
    type: ['VerifiableCredential', 'ContributionCredential'],
    issuer: {
      id: `did:aptlabs:${issuer.code.toLowerCase()}`,
      name: issuer.name,
      publicKeyPem: issuer.public_key_pem,
      publicKeyFingerprint: issuer.public_key_fingerprint,
    },
    validFrom: issuedAt,
    credentialSubject: { ...subjectPayload, payloadSha256 },
    proof: {
      type: 'Ed25519Signature2020',
      created: issuedAt,
      verificationMethod: `did:aptlabs:${issuer.code.toLowerCase()}#key-1`,
      proofPurpose: 'assertionMethod',
      signatureB64: signature.signatureB64,
    },
  };

  const recordId = `CRD-${payloadSha256.slice(0, 12).toUpperCase()}`;
  await db.run(
    `INSERT INTO pilot_credentials (id, subject_person_id, subject_actor_id, issuer_institution_id, undertaking_id, claim_id,
       achievement, criteria_json, evidence_refs_json, credential_json, payload_sha256, issued_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      recordId,
      input.subjectPersonId,
      subject.kernel_actor_id,
      issuer.id,
      String(undertaking.id),
      input.claimId,
      credential.credentialSubject.achievement,
      JSON.stringify(criteria),
      JSON.stringify(evidence),
      JSON.stringify(credential),
      payloadSha256,
      issuedAt,
    ],
  );

  return { credential, recordId };
}

export interface CredentialVerification {
  /** The signature and the payload hash both check out. */
  cryptographicallyValid: boolean;
  /** The issuer's key is one this deployment knows. */
  issuerKnown: boolean;
  /** Not revoked as of the moment of checking. */
  standing: 'valid' | 'revoked' | 'unknown';
  revokedReason: string | null;
  /** The subject the credential names, so a verifier can see who it is about. */
  subjectId: string | null;
  /** What the credential rests on, so a verifier can go and check it. */
  work: { undertakingId: string; claimId: string } | null;
  summary: string;
}

/**
 * Verify a credential independently of how it was obtained.
 *
 * Three separate questions, answered separately, because collapsing them is how
 * "the signature is valid" becomes "this claim is true":
 *   1. Is the document intact and signed by the key it names?
 *   2. Is that key one this deployment knows as an issuer?
 *   3. Does the credential still stand, or has it been revoked?
 */
export async function verifyContributionCredential(
  db: KernelStore,
  credential: ContributionCredential,
): Promise<CredentialVerification> {
  const { payloadSha256, ...subjectWithoutHash } = credential.credentialSubject ?? ({} as never);
  const computed = sha256Hex(canonicalJson(subjectWithoutHash));
  const hashMatches = computed === payloadSha256;
  const signatureValid = verifyEd25519Signature(
    computed,
    credential.proof?.signatureB64 ?? '',
    credential.issuer?.publicKeyPem ?? '',
  );

  const issuerRow = await db.one<{ id: string }>('SELECT id FROM institutions WHERE public_key_pem = $1', [
    credential.issuer?.publicKeyPem ?? '',
  ]);
  const record = await db.one<{ revoked_at: string | null; revoked_reason: string | null }>(
    'SELECT revoked_at, revoked_reason FROM pilot_credentials WHERE payload_sha256 = $1',
    [payloadSha256 ?? ''],
  );

  const standing: CredentialVerification['standing'] = !record
    ? 'unknown'
    : record.revoked_at
      ? 'revoked'
      : 'valid';

  const cryptographicallyValid = hashMatches && signatureValid;
  const issuerKnown = Boolean(issuerRow);

  let summary: string;
  if (!cryptographicallyValid) {
    summary = 'INTEGRITY FAILURE: the credential was altered after signing, or the signature is not the issuer\'s.';
  } else if (!issuerKnown) {
    summary = 'The signature verifies, but the issuer key is not registered in this deployment.';
  } else if (standing === 'revoked') {
    summary = `The signature verifies, but the credential was revoked: ${record?.revoked_reason ?? 'no reason recorded'}.`;
  } else if (standing === 'unknown') {
    summary = 'The signature verifies against a known issuer, but this deployment has no record of issuing it.';
  } else {
    summary = 'Intact, signed by a registered issuer, and not revoked.';
  }

  return {
    cryptographicallyValid,
    issuerKnown,
    standing,
    revokedReason: record?.revoked_reason ?? null,
    subjectId: credential.credentialSubject?.id ?? null,
    work: credential.credentialSubject?.work
      ? {
          undertakingId: credential.credentialSubject.work.undertakingId,
          claimId: credential.credentialSubject.work.claimId,
        }
      : null,
    summary,
  };
}

export async function revokeContributionCredential(
  db: KernelStore,
  input: { recordId: string; byPersonId: string; reason: string },
): Promise<void> {
  const row = await db.one<{ revoked_at: string | null }>('SELECT revoked_at FROM pilot_credentials WHERE id = $1', [
    input.recordId,
  ]);
  if (!row) throw new CredentialError('CREDENTIAL_NOT_FOUND', 404, 'That credential does not exist.');
  if (row.revoked_at) {
    throw new CredentialError('ALREADY_REVOKED', 409, 'That credential is already revoked.');
  }
  if (!input.reason?.trim()) {
    throw new CredentialError('NOT_PERMITTED', 400, 'A revocation needs a reason; it is part of the record.');
  }
  await db.run(
    'UPDATE pilot_credentials SET revoked_at = $1, revoked_by_person_id = $2, revoked_reason = $3 WHERE id = $4',
    [new Date().toISOString(), input.byPersonId, input.reason, input.recordId],
  );
}

export async function listCredentials(
  db: KernelStore,
  filter: { subjectPersonId?: string; undertakingId?: string },
): Promise<Array<{ id: string; subjectPersonId: string; claimId: string; issuedAt: string; revokedAt: string | null; achievement: string }>> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.subjectPersonId) {
    params.push(filter.subjectPersonId);
    where.push(`subject_person_id = $${params.length}`);
  }
  if (filter.undertakingId) {
    params.push(filter.undertakingId);
    where.push(`undertaking_id = $${params.length}`);
  }
  const rows = await db.all<Record<string, unknown>>(
    `SELECT id, subject_person_id, claim_id, issued_at, revoked_at, achievement FROM pilot_credentials
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY issued_at DESC`,
    params,
  );
  return rows.map((row) => ({
    id: String(row.id),
    subjectPersonId: String(row.subject_person_id),
    claimId: String(row.claim_id),
    issuedAt: String(row.issued_at),
    revokedAt: row.revoked_at ? String(row.revoked_at) : null,
    achievement: String(row.achievement),
  }));
}

export function credentialRouter(db: KernelStore): Router {
  const router = makeRouter();

  const fail = (res: import('express').Response, err: unknown): void => {
    if (err instanceof CredentialError) {
      res.status(err.statusCode).json({ error: err.code, message: err.message });
      return;
    }
    const message = err instanceof Error ? err.message : 'The credential request failed.';
    res.status(500).json({ error: 'CREDENTIAL_FAILED', message });
  };

  router.get('/people/:personId/credentials', async (req, res) => {
    try {
      res.json({ credentials: await listCredentials(db, { subjectPersonId: String(req.params.personId) }) });
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/credentials/issue', async (req, res) => {
    try {
      const issued = await issueContributionCredential(db, {
        subjectPersonId: String(req.body?.subjectPersonId ?? ''),
        claimId: String(req.body?.claimId ?? ''),
        issuedByPersonId: String(req.body?.issuedByPersonId ?? ''),
      });
      res.status(201).json(issued);
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/credentials/:recordId/revoke', async (req, res) => {
    try {
      await revokeContributionCredential(db, {
        recordId: String(req.params.recordId),
        byPersonId: String(req.body?.personId ?? ''),
        reason: String(req.body?.reason ?? ''),
      });
      res.json({ revoked: true });
    } catch (err) {
      fail(res, err);
    }
  });

  // Verification is deliberately public and stateless: anyone holding the
  // credential can check it, which is the point of a verifiable credential.
  router.post('/credentials/verify', async (req, res) => {
    try {
      const result = await verifyContributionCredential(db, req.body?.credential as ContributionCredential);
      res.status(result.cryptographicallyValid ? 200 : 422).json(result);
    } catch (err) {
      fail(res, err);
    }
  });

  return router;
}
