import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createSqliteStore, type KernelStore } from './db/kernel/store.js';
import { initSchema } from './db.js';
import { initAuthSchema } from './auth.js';
import { initAgentSchema } from './agentIdentity.js';
import {
  EXPORT_SCHEMA_VERSION,
  ExportError,
  exportOrganisation,
  importBundle,
  verifyBundle,
  type ExportBundle,
} from './orgExport.js';

/**
 * Contract for the organisation's own export.
 *
 * The claim that carries the weight is confidentiality: the kernel holds
 * several institutions, so an export that carries a second organisation's
 * records is not a portability feature, it is a leak with a filename. The test
 * therefore asserts on the serialized bytes, not only on the record ids — a
 * record id is one way for the leak to show, and not the only one.
 */

const NOW = new Date().toISOString();

const A = {
  organisationId: 'ORG-EXPORT-A',
  institutionId: 'INST-ORG-EXPORTA',
  actorId: 'ACT-EXPORTA',
  personId: 'PER-EXPORTA',
};
const B = {
  organisationId: 'ORG-EXPORT-B',
  institutionId: 'INST-ORG-EXPORTB',
  actorId: 'ACT-EXPORTB',
  personId: 'PER-EXPORTB',
};

/** A distinctive marker: if this string appears in A's bundle, the test failed. */
const B_MARKER = 'Zz-Other-Institution-Private-Marker-9271';

function seedWorld(raw: Database.Database, store: KernelStore): void {
  for (const party of [A, B]) {
    raw
      .prepare(
        `INSERT INTO pilot_persons (id, email, display_name, password_hash, kernel_actor_id, status, is_operator, created_at, updated_at)
         VALUES (?, ?, ?, 'x', ?, 'active', 0, ?, ?)`,
      )
      .run(party.personId, `${party.personId.toLowerCase()}@example.test`, party.personId, party.actorId, NOW, NOW);
    raw
      .prepare(
        `INSERT INTO pilot_organisations (id, name, kind, created_by_person_id, status, created_at, updated_at, kernel_institution_id)
         VALUES (?, ?, 'utility', ?, 'active', ?, ?, ?)`,
      )
      .run(
        party.organisationId,
        party === A ? 'Kimunye Water Committee' : `Other Utility ${B_MARKER}`,
        party.personId,
        NOW,
        NOW,
        party.institutionId,
      );
    raw
      .prepare(
        `INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
         VALUES (?, ?, ?, 'organisation', 'Kenya', ?, ?, ?, 'institution', 'seeded')`,
      )
      .run(
        party.institutionId,
        party === A ? 'KMW' : 'OTH',
        party === A ? 'Kimunye Water Committee' : `Other Utility ${B_MARKER}`,
        'ed25519:seed',
        SEEDED_KEYS.publicKeyPem,
        SEEDED_KEYS.privateKeyPem,
      );
    raw
      .prepare(
        `INSERT INTO actors (id, name, role, institution_id, actor_type, monogram, capabilities_json, certifications_json, permissions_json, summary)
         VALUES (?, ?, 'Builder', ?, 'human', 'XX', '[]', '[]', '[]', 'seeded')`,
      )
      .run(party.actorId, `Person of ${party.organisationId}`, party.institutionId);
    raw
      .prepare(
        `INSERT INTO knowledge_records (id, code, undertaking_id, resource_id, kind, title, summary, body, reusable_tags_json, author_id, institution_id, visibility_scope, reuse_count, created_at)
         VALUES (?, ?, NULL, NULL, 'note', ?, 's', 'b', '[]', ?, ?, 'public_commons', 0, ?)`,
      )
      .run(
        `KNW-${party.organisationId}`,
        `KNW-${party.organisationId}`,
        party === A ? 'A note about the Kimunye intake' : `B note ${B_MARKER}`,
        party.actorId,
        party.institutionId,
        NOW,
      );
  }

  // A provenance chain that interleaves the two organisations, which is what
  // makes a partial extract partial: A's entries have B's between them.
  const entries = [
    { seq: 1, institution: A.institutionId, entity: 'KNW-ORG-EXPORT-A' },
    { seq: 2, institution: B.institutionId, entity: 'KNW-ORG-EXPORT-B' },
    { seq: 3, institution: A.institutionId, entity: 'KNW-ORG-EXPORT-A' },
  ];
  let prev = '0'.repeat(64);
  for (const entry of entries) {
    const createdAt = new Date(Date.parse(NOW) + entry.seq * 1000).toISOString();
    const payloadHash = 'p'.repeat(64);
    const entryHash = sha256HexPlaceholder({
      seq: entry.seq,
      prevLogHash: prev,
      payloadHash,
      actorId: entry.institution === A.institutionId ? A.actorId : B.actorId,
      commandName: 'publish_knowledge_record',
      createdAt,
      representedOrganisationId: null,
      mandateId: null,
    });
    raw
      .prepare(
        `INSERT INTO provenance_log (id, seq, entity_type, entity_id, command_name, actor_id, institution_id, actor_type, rationale, payload_hash, prev_log_hash, entry_hash, created_at, represented_organisation_id, mandate_id)
         VALUES (?, ?, 'knowledge', ?, 'publish_knowledge_record', ?, ?, 'human', 'seeded', ?, ?, ?, ?, NULL, NULL)`,
      )
      .run(
        `PRV-${String(entry.seq).padStart(4, '0')}`,
        entry.seq,
        entry.entity,
        entry.institution === A.institutionId ? A.actorId : B.actorId,
        entry.institution,
        payloadHash,
        prev,
        entryHash,
        createdAt,
      );
    prev = entryHash;
  }
}

/** Mirrors the entry hash the engine computes; kept local so the test can seed. */
function sha256HexPlaceholder(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value, Object.keys(value as object).sort()))
    .digest('hex');
}

let SEEDED_KEYS: { publicKeyPem: string; privateKeyPem: string };

let raw: Database.Database;
let db: KernelStore;

beforeAll(async () => {
  const crypto = await import('node:crypto');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  SEEDED_KEYS = { publicKeyPem: publicKey, privateKeyPem: privateKey };

  raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  db = createSqliteStore(raw);
  initSchema(db);
  initAuthSchema(db);
  initAgentSchema(db, raw);
  seedWorld(raw, db);

  // A published workflow and an undertaking pinning it. The workflow is shared
  // vocabulary and carries no institution column, so it is not in the tenant
  // scoping list; the export pins it because the undertaking cannot be restored
  // without it.
  raw
    .prepare(
      `INSERT INTO workflow_definitions (id, code, name, domain_pack_id, version, status, stages_json, transitions_json,
         mandatory_evidence_json, created_by, published_at, created_at)
       VALUES ('WF-ORG-EXPORT', 'WF-ORG-EXPORT', 'Intake repair', 'facilities-maintenance', '1.0.0', 'published',
         '[]', '[]', '[]', ?, ?, ?)`,
    )
    .run(A.actorId, NOW, NOW);
  raw
    .prepare(
      `INSERT INTO undertakings (id, code, title, purpose, domain_pack_id, workflow_id, workflow_version, current_stage,
         lead_institution_id, accountable_actor_id, origin_intention_id, budget_envelope_kes, external_erp_ref,
         lifecycle_state, obligation_state, execution_state, assurance_state, mandate_text, acceptance_criteria_json,
         participating_institutions_json, created_at, updated_at)
       VALUES ('UND-ORG-EXPORT-A', 'UND-ORG-EXPORT-A', 'Repair the intake', 'Water flows', 'facilities-maintenance',
         'WF-ORG-EXPORT', '1.0.0', 'assurance', ?, ?, NULL, 100000, NULL, 'active', 'bound', 'executing', 'assured',
         'Repair to spec', '[]', '[]', ?, ?)`,
    )
    .run(A.institutionId, A.actorId, NOW, NOW);
}, 60_000);

describe('organisation export — confidentiality', () => {
  it('carries one organisation\'s records and none of another\'s', async () => {
    const bundle = await exportOrganisation(db, { organisationId: A.organisationId });
    expect(bundle.manifest.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    expect(bundle.manifest.organisationId).toBe(A.organisationId);

    // No record id belonging to B.
    expect(bundle.records.some((record) => record.id.includes('EXPORT-B'))).toBe(false);
    // No provenance entry belonging to B.
    expect(bundle.provenance.some((entry) => entry.institutionId === B.institutionId)).toBe(false);
    // And the strongest form: B's content is nowhere in the serialized bundle.
    const serialized = JSON.stringify(bundle);
    expect(serialized.includes(B_MARKER)).toBe(false);
    expect(serialized.includes(B.organisationId)).toBe(false);
    expect(serialized.includes(B.institutionId)).toBe(false);
    expect(serialized.includes(B.actorId)).toBe(false);

    // A's own records did travel.
    expect(bundle.records.some((record) => record.id === 'KNW-ORG-EXPORT-A')).toBe(true);
  });

  it('discloses that a partial extract cannot prove chain continuity', async () => {
    const bundle = await exportOrganisation(db, { organisationId: A.organisationId });
    expect(bundle.manifest.provenance.verdict).toBe('partial');
    expect(bundle.manifest.provenance.entriesRecomputed).toBe(true);
    // A's entries are seq 1 and 3: the middle of the chain is B's and is not
    // here, so the join between 1 and 3 cannot be proved from this bundle.
    expect(bundle.manifest.provenance.linksIntactAmongExported).toBe(false);
    expect(bundle.manifest.provenance.missingPredecessors).toContain(3);
    expect(bundle.manifest.provenance.note).toContain('partial');
  });
});

describe('organisation export — verification', () => {
  it('verifies a bundle it just produced', async () => {
    const bundle = await exportOrganisation(db, { organisationId: A.organisationId });
    const verdict = verifyBundle(bundle);
    expect(verdict.ok).toBe(true);
    expect(verdict.signatureValid).toBe(true);
    expect(verdict.hashesMatch).toBe(true);
  });

  it('refuses an edited record', async () => {
    const bundle = await exportOrganisation(db, { organisationId: A.organisationId });
    const tampered: ExportBundle = JSON.parse(JSON.stringify(bundle));
    const target = tampered.records.find((record) => record.id === 'KNW-ORG-EXPORT-A');
    expect(target).toBeTruthy();
    target!.data.title = 'A note about something else entirely';
    const verdict = verifyBundle(tampered);
    expect(verdict.ok).toBe(false);
    expect(verdict.failures.map((failure) => failure.code)).toContain('HASH_MISMATCH');
  });

  it('refuses a signature by another key', async () => {
    const bundle = await exportOrganisation(db, { organisationId: A.organisationId });
    const crypto = await import('node:crypto');
    const other = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const forged: ExportBundle = JSON.parse(JSON.stringify(bundle));
    forged.manifest.signature.publicKeyPem = other.publicKey;
    const verdict = verifyBundle(forged);
    expect(verdict.ok).toBe(false);
    expect(verdict.signatureValid).toBe(false);
    expect(verdict.failures.map((failure) => failure.code)).toContain('SIGNATURE_INVALID');
  });

  it('refuses an incompatible schema version before trusting anything in it', async () => {
    const bundle = await exportOrganisation(db, { organisationId: A.organisationId });
    const future: ExportBundle = JSON.parse(JSON.stringify(bundle));
    future.manifest.schemaVersion = 'apt.export/v99';
    const verdict = verifyBundle(future);
    expect(verdict.ok).toBe(false);
    expect(verdict.schemaCompatible).toBe(false);
    expect(verdict.failures[0].code).toBe('SCHEMA_INCOMPATIBLE');
  });
});

describe('organisation export — import into a fresh database', () => {
  async function freshStore(): Promise<{ store: KernelStore; raw: Database.Database }> {
    const fresh = new Database(':memory:');
    fresh.pragma('foreign_keys = ON');
    const store = createSqliteStore(fresh);
    initSchema(store);
    initAuthSchema(store);
    initAgentSchema(store, fresh);
    return { store, raw: fresh };
  }

  it('round-trips the records with their ids and relationships intact', async () => {
    const bundle = await exportOrganisation(db, { organisationId: A.organisationId });
    const { store, raw: freshRaw } = await freshStore();

    const report = await importBundle(store, { bundle });
    expect(report.organisationId).toBe(A.organisationId);
    expect(report.inserted.knowledge_records).toBeGreaterThanOrEqual(1);
    expect(report.inserted.actors).toBeGreaterThanOrEqual(1);

    const restored = freshRaw
      .prepare('SELECT id, institution_id, author_id, title FROM knowledge_records WHERE id = ?')
      .get('KNW-ORG-EXPORT-A') as { institution_id: string; author_id: string; title: string };
    expect(restored).toBeTruthy();
    expect(restored.institution_id).toBe(A.institutionId);
    expect(restored.author_id).toBe(A.actorId);

    // The signing key travelled, so the bundle is still verifiable against the
    // institution the imported records are attributed to.
    const institution = freshRaw
      .prepare('SELECT public_key_pem FROM institutions WHERE id = ?')
      .get(A.institutionId) as { public_key_pem: string };
    expect(institution.public_key_pem).toBe(bundle.manifest.signature.publicKeyPem);

    // Nothing of B's came along.
    const foreign = freshRaw
      .prepare('SELECT COUNT(*) AS n FROM knowledge_records WHERE institution_id = ?')
      .get(B.institutionId) as { n: number };
    expect(foreign.n).toBe(0);
  });

  it('carries the workflow its undertakings pin, and restores the undertaking', async () => {
    // A regression guard. The export pins the workflow definitions its
    // undertakings reference (they are shared vocabulary, not tenant tables, so
    // they are not in the tenant scoping list), and the import must drive its
    // insert order from what the bundle carries rather than from that list. When
    // it drove the order from the list, the workflow was exported but never
    // inserted, and the undertaking failed on a reference the importer had
    // dropped — a bundle that verified and then would not restore.
    const bundle = await exportOrganisation(db, { organisationId: A.organisationId });
    const pinned = 'WF-ORG-EXPORT';
    expect(bundle.records.some((record) => record.table === 'workflow_definitions' && record.id === pinned)).toBe(true);

    const { raw: freshRaw } = await freshStore();
    const store = createSqliteStore(freshRaw);
    const report = await importBundle(store, { bundle });

    expect(report.inserted.workflow_definitions).toBeGreaterThanOrEqual(1);
    expect(report.inserted.undertakings).toBeGreaterThanOrEqual(1);
    const workflow = freshRaw.prepare('SELECT id FROM workflow_definitions WHERE id = ?').get(pinned);
    expect(workflow).toBeTruthy();
    const undertaking = freshRaw.prepare('SELECT workflow_id FROM undertakings WHERE workflow_id = ?').get(pinned) as
      | { workflow_id: string }
      | undefined;
    expect(undertaking?.workflow_id).toBe(pinned);
  });

  it('refuses to merge into an organisation that already exists, unless told to', async () => {
    const bundle = await exportOrganisation(db, { organisationId: A.organisationId });
    // Importing into the database it came from is exactly the accidental merge.
    await expect(importBundle(db, { bundle })).rejects.toMatchObject({
      code: 'ORGANISATION_ALREADY_EXISTS',
    });
    const merged = await importBundle(db, { bundle, mode: 'merge' });
    // Idempotent by id: the second time nothing is inserted.
    expect(Object.values(merged.inserted).every((count) => count === 0)).toBe(true);
  });

  it('refuses a tampered bundle rather than importing part of it', async () => {
    const bundle = await exportOrganisation(db, { organisationId: A.organisationId });
    const tampered: ExportBundle = JSON.parse(JSON.stringify(bundle));
    tampered.records[0].data.role = 'Chairperson';
    const { store } = await freshStore();
    await expect(importBundle(store, { bundle: tampered })).rejects.toBeInstanceOf(ExportError);
  });
});
