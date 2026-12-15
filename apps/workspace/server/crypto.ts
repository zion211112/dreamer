import crypto from 'node:crypto';
import type { Claim, Institution, Undertaking, VerifiableEvidenceBundle, VCVerificationResult } from '../shared/types.js';

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalJson(item)).join(',') + ']';
  }
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return (
    '{' +
    keys
      .map((k) => JSON.stringify(k) + ':' + canonicalJson((value as Record<string, unknown>)[k]))
      .join(',') +
    '}'
  );
}

export function sha256Hex(input: string | unknown): string {
  const str = typeof input === 'string' ? input : canonicalJson(input);
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

export function generateInstitutionKeypair(): {
  publicKeyPem: string;
  privateKeyPem: string;
  fingerprint: string;
} {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const fingerprint = 'ed25519:' + sha256Hex(publicKey).slice(0, 16);
  return { publicKeyPem: publicKey, privateKeyPem: privateKey, fingerprint };
}

export function signPayloadEd25519(payload: unknown, privateKeyPem: string): {
  payloadHash: string;
  signatureB64: string;
} {
  const payloadHash = sha256Hex(payload);
  const sig = crypto.sign(null, Buffer.from(payloadHash, 'utf8'), privateKeyPem);
  return { payloadHash, signatureB64: sig.toString('base64') };
}

/**
 * Sign a digest that already exists — no second hash.
 *
 * `signPayloadEd25519` hashes whatever it is given, so it pairs with a verifier
 * handed the *returned* `payloadHash`. A verifier handed a digest that was
 * computed elsewhere — the pack manifest's `manifestHash` — needs this instead:
 * hashing again here signs something the verifier never reads, and the pack
 * fails verification against its own signature.
 */
export function signDigestEd25519(digestHex: string, privateKeyPem: string): string {
  return crypto.sign(null, Buffer.from(digestHex, 'utf8'), privateKeyPem).toString('base64');
}

export function verifyEd25519Signature(
  payloadHash: string,
  signatureB64: string,
  publicKeyPem: string
): boolean {
  try {
    return crypto.verify(
      null,
      Buffer.from(payloadHash, 'utf8'),
      publicKeyPem,
      Buffer.from(signatureB64, 'base64')
    );
  } catch {
    return false;
  }
}

export function buildClaimSigningPayload(claim: {
  code: string;
  undertakingId: string;
  title: string;
  assertionText: string;
  submittedBy: string;
  observedAt: string;
  evidenceArtifacts: unknown[];
}) {
  return {
    code: claim.code,
    undertakingId: claim.undertakingId,
    title: claim.title,
    assertionText: claim.assertionText,
    submittedBy: claim.submittedBy,
    observedAt: claim.observedAt,
    evidenceArtifacts: claim.evidenceArtifacts,
  };
}

export function buildVerifiableEvidenceBundle(
  claim: Claim,
  undertaking: Undertaking,
  issuerInstitution: Institution & { privateKeyPem: string }
): VerifiableEvidenceBundle {
  const subjectPayload = {
    claimId: claim.id,
    claimCode: claim.code,
    undertakingCode: undertaking.code,
    title: claim.title,
    assertionText: claim.assertionText,
    submittedBy: claim.submittedBy,
    observedAt: claim.observedAt,
    recordedAt: claim.recordedAt,
    adjudicatedAt: claim.adjudicatedAt,
    assuranceStanding: claim.assuranceState,
    reviewDisposition: claim.reviewDisposition,
    reviewerId: claim.reviewerId,
    reviewNotes: claim.reviewNotes,
    artifacts: claim.evidenceArtifacts,
  };

  const { payloadHash, signatureB64 } = signPayloadEd25519(
    subjectPayload,
    issuerInstitution.privateKeyPem
  );

  return {
    '@context': [
      'https://www.w3.org/ns/credentials/v2',
      'https://apt-labs.org/contexts/productive-assurance/v1',
    ],
    id: `urn:aptlabs:vc:${claim.code}:${payloadHash.slice(0, 12)}`,
    type: ['VerifiableCredential', 'ProductiveAssuranceAttestation'],
    issuer: {
      id: `did:aptlabs:${issuerInstitution.code.toLowerCase()}`,
      name: issuerInstitution.name,
      jurisdiction: issuerInstitution.jurisdiction,
      publicKeyPem: issuerInstitution.publicKeyPem,
      publicKeyFingerprint: issuerInstitution.publicKeyFingerprint,
    },
    validFrom: claim.adjudicatedAt ?? claim.recordedAt,
    credentialSubject: {
      ...subjectPayload,
      payloadSha256: payloadHash,
    },
    proof: {
      type: 'Ed25519Signature2020',
      created: new Date().toISOString(),
      verificationMethod: `did:aptlabs:${issuerInstitution.code.toLowerCase()}#key-1`,
      proofPurpose: 'assertionMethod',
      signatureB64,
    },
  };
}

export function verifyVerifiableBundle(
  bundle: VerifiableEvidenceBundle,
  knownInstitutions: Institution[]
): VCVerificationResult {
  const warnings: string[] = [];
  const { payloadSha256, ...subjectWithoutHash } = bundle.credentialSubject;
  const computedPayloadHash = sha256Hex(subjectWithoutHash);
  const hashMatches = computedPayloadHash === payloadSha256;

  if (!hashMatches) {
    warnings.push(
      'Payload SHA-256 mismatch: credentialSubject was altered after signing.'
    );
  }

  const matchedInstitution = knownInstitutions.find(
    (inst) => inst.publicKeyPem.trim() === bundle.issuer.publicKeyPem.trim()
  );

  const signatureValidAgainstBundledKey = verifyEd25519Signature(
    computedPayloadHash,
    bundle.proof.signatureB64,
    bundle.issuer.publicKeyPem
  );

  const cryptographicIntegrity = hashMatches && signatureValidAgainstBundledKey;

  let issuerAuthenticity = false;
  if (matchedInstitution) {
    issuerAuthenticity = verifyEd25519Signature(
      computedPayloadHash,
      bundle.proof.signatureB64,
      matchedInstitution.publicKeyPem
    );
  } else {
    warnings.push(
      'Issuer public key does not match any registered institution in this network registry.'
    );
  }

  const factualStanding = bundle.credentialSubject.assuranceStanding;
  if (factualStanding !== 'independently_verified') {
    warnings.push(
      `Cryptographic validity does NOT imply factual truth: assurance standing is "${factualStanding}" (${bundle.credentialSubject.reviewDisposition}).`
    );
  }

  let summary = '';
  if (cryptographicIntegrity && issuerAuthenticity && factualStanding === 'independently_verified') {
    summary =
      'All three trust dimensions satisfied: untouched payload integrity, verified institutional Ed25519 key, and independent factual adjudication.';
  } else if (cryptographicIntegrity && issuerAuthenticity) {
    summary =
      'Cryptographically intact and signed by a registered institution, but factual verification standing is NOT yet independently verified.';
  } else if (!hashMatches || !signatureValidAgainstBundledKey) {
    summary =
      'INTEGRITY FAILURE: cryptographic digest or Ed25519 signature invalid. Document has been tampered with or corrupted.';
  } else {
    summary =
      'Payload signature verifies against embedded key, but issuer key is not trusted in the institutional registry.';
  }

  return {
    cryptographicIntegrity,
    issuerAuthenticity,
    factualVerificationStanding: factualStanding,
    computedPayloadHash,
    declaredPayloadHash: payloadSha256,
    issuerMatchedInstitution: matchedInstitution ? matchedInstitution.name : null,
    summary,
    warnings,
  };
}
