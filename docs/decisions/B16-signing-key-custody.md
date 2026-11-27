# B16 — Ed25519 signing-key custody

**Status:** Accepted (2026-11-27) · **Supersedes:** the open Phase 6 custody question in
`workspace-plan.md` §2 · **Grounds:** B14 (plaintext-in-DB rejection), charter A5.

## Decision

1. The platform Ed25519 private key is **never stored in the database** and never committed.
2. Production custody: the key is supplied by the environment — `APT_SIGNING_KEY_PEM`
   (PKCS#8 PEM), set through the host secret store. Rotation is an operational runbook item:
   new key, re-sign nothing (old VC bundles stay verifiable against their embedded public key;
   `issuerKnown` reflects registry trust at verification time).
3. Development custody: when the env var is absent, the server generates a key once and persists
   it to `.apt-signing-key.pem` at the repository root (gitignored). This file is a dev
   convenience only; a deployment without the env var that materializes such a file is a
   misconfiguration, not a supported mode.
4. When no key is configured and no dev file can be written, VC issuance endpoints return
   `503 { error: 'signing_unconfigured' }`. Verification of an externally supplied bundle never
   requires the private key and always works.

## Consequences

- VC bundles sign with the platform key; the issuer block names the organization
  (`issuerKnown` is registry membership, `cryptographicIntegrity` is math, `factualStanding`
  is the record's evidence standing — the three dimensions stay separate per A5).
- The DB keeps at most the public key fingerprint if a registry table is added later; private
  material never enters a row, a migration, or a backup.
