import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { sha256Hex } from './canonical';

/**
 * Ed25519 signing custody (docs/decisions/B16-signing-key-custody.md):
 * env var APT_SIGNING_KEY_PEM wins; dev fallback generates once and persists
 * to .apt-signing-key.pem at the repo root (gitignored).
 */
const KEY_FILE = path.join(process.cwd(), '.apt-signing-key.pem');
let cachedPrivateKeyPem: string | null = null;

function loadSigningKeyPem(): string | null {
  if (cachedPrivateKeyPem) return cachedPrivateKeyPem;
  const fromEnv = process.env['APT_SIGNING_KEY_PEM'];
  if (fromEnv && fromEnv.trim()) {
    cachedPrivateKeyPem = fromEnv;
    return cachedPrivateKeyPem;
  }
  if (existsSync(KEY_FILE)) {
    try {
      cachedPrivateKeyPem = readFileSync(KEY_FILE, 'utf8');
      createPrivateKey(cachedPrivateKeyPem);
      return cachedPrivateKeyPem;
    } catch {
      cachedPrivateKeyPem = null;
    }
  }
  try {
    const { privateKey } = generateKeyPairSync('ed25519');
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
    const pemText = String(pem);
    writeFileSync(KEY_FILE, pemText, { mode: 0o600 });
    cachedPrivateKeyPem = pemText;
    return cachedPrivateKeyPem;
  } catch {
    return null;
  }
}

export function signingConfigured(): boolean {
  return loadSigningKeyPem() !== null;
}

function privateKey(): KeyObject {
  return createPrivateKey(loadSigningKeyPem() as string);
}

/** Short fingerprint over the SPKI DER of the bundled/stored public key. */
export function keyFingerprint(publicKeyPem: string): string {
  const der = createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' });
  return createHash('sha256').update(der).digest('hex').slice(0, 16);
}

export interface ReportBundleSubject {
  reportId: string;
  undertakingId: string;
  report: string;
  standing: string;
  hashAnchor: string | null;
  artifacts: Array<{ id: string; label: string; kind: string; summary: string; sha256: string; capturedAt: string }>;
  createdAt: string;
}

export interface IssuerInfo {
  orgId: string;
  orgName: string;
}

export type ReportBundle = {
  '@context': string[];
  type: string[];
  issuer: IssuerInfo & { keyFingerprint: string };
  credentialSubject: ReportBundleSubject;
  payloadHash: string;
  proof: {
    type: 'Ed25519Signature2020';
    created: string;
    proofPurpose: 'assertionMethod';
    verificationMethod: string;
    signature: string;
  };
};

/** W3C VC 2.0 bundle: payloadHash = sha256(canonical({credentialSubject, issuer})); signature over the payloadHash. */
export function buildReportBundle(subject: ReportBundleSubject, issuer: IssuerInfo): ReportBundle {
  const publicKeyPem = createPublicKey(privateKey()).export({ type: 'spki', format: 'pem' }).toString();
  const issuerSealed = { ...issuer, keyFingerprint: keyFingerprint(publicKeyPem) };
  const payloadHash = sha256Hex({ credentialSubject: subject, issuer: issuerSealed });
  const signature = sign(null, Buffer.from(payloadHash, 'utf8'), privateKey());
  return {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    type: ['VerifiableCredential'],
    issuer: issuerSealed,
    credentialSubject: subject,
    payloadHash,
    proof: {
      type: 'Ed25519Signature2020',
      created: new Date().toISOString(),
      proofPurpose: 'assertionMethod',
      verificationMethod: publicKeyPem,
      signature: signature.toString('base64'),
    },
  };
}

export interface VerifyResult {
  cryptographicIntegrity: boolean;
  issuerKnown: boolean;
  factualStanding: string | null;
  warnings: string[];
  summary: string;
}

/** Verifies an untrusted bundle against three separate dimensions. */
export function verifyBundle(bundle: unknown, issuerKnown: boolean): VerifyResult {
  const warnings: string[] = [];
  const record = (typeof bundle === 'object' && bundle !== null ? bundle : {}) as Partial<ReportBundle>;
  const subject = record.credentialSubject as ReportBundleSubject | undefined;
  const issuer = record.issuer as (IssuerInfo & { keyFingerprint?: string }) | undefined;
  const proof = record.proof as Partial<ReportBundle['proof']> | undefined;

  let hashMatches = false;
  if (subject && issuer && typeof record.payloadHash === 'string') {
    hashMatches = sha256Hex({ credentialSubject: subject, issuer }) === record.payloadHash;
    if (!hashMatches) warnings.push('credential payload does not match its recorded hash');
  } else {
    warnings.push('bundle is missing payload hash or subject');
  }

  let signatureValid = false;
  if (proof?.verificationMethod && typeof proof.signature === 'string' && typeof record.payloadHash === 'string') {
    try {
      const publicKey = createPublicKey(proof.verificationMethod);
      if (publicKey.asymmetricKeyType === 'ed25519') {
        signatureValid = verify(null, Buffer.from(record.payloadHash, 'utf8'), publicKey, Buffer.from(proof.signature, 'base64'));
        if (!signatureValid) warnings.push('signature does not verify against the bundled key');
      } else {
        warnings.push('bundled verification key is not Ed25519');
      }
    } catch {
      warnings.push('bundled verification key is not a usable public key');
    }
  } else {
    warnings.push('proof is missing signature or verification key');
  }

  const bundledFingerprint = proof?.verificationMethod && keyFingerprintUsable(proof.verificationMethod)
    ? keyFingerprint(proof.verificationMethod)
    : null;
  if (issuer?.keyFingerprint && bundledFingerprint && issuer.keyFingerprint !== bundledFingerprint) {
    warnings.push('issuer key fingerprint does not match the bundled key');
  }

  const factualStanding = typeof subject?.standing === 'string' ? subject.standing : null;
  const cryptographicIntegrity = hashMatches && signatureValid;
  const summary = cryptographicIntegrity
    ? (issuerKnown ? 'Hash and signature verify; issuer is a known organization.' : 'Hash and signature verify; issuer is not a known organization.')
    : 'Cryptographic integrity fails; the bundle does not match its recorded hash and signature.';
  return { cryptographicIntegrity, issuerKnown, factualStanding, warnings, summary };
}

function keyFingerprintUsable(pem: string): boolean {
  try {
    createPublicKey(pem);
    return true;
  } catch {
    return false;
  }
}
