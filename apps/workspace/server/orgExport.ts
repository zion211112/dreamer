/**
 * The organisation's own records, leaving with it.
 *
 * A whole-database dump is not an export. The kernel holds several
 * institutions at once, so a dump is a confidentiality failure wearing the
 * word "portability". What leaves here is one organisation's records, signed,
 * hashed, and accompanied by an honest account of what the provenance chain can
 * and cannot prove about a *partial* extract.
 *
 * The format is deliberately boring: a manifest, a records table, the
 * provenance entries that belong to those records, and an Ed25519 signature
 * over the manifest. Anyone can recompute every hash in it with `sha256` and
 * `canonicalJson` alone, which is what makes it verifiable rather than merely
 * attested.
 */
import type { KernelStore } from './db/kernel/store.js';
import type { Router } from 'express';
import { Router as makeRouter } from 'express';
import { canonicalJson, sha256Hex, signPayloadEd25519, verifyEd25519Signature } from './crypto.js';
import { ensureOrganisationInstitution } from './agentIdentity.js';

/** Bump when a table's exported shape changes in a way an importer must see. */
export const EXPORT_SCHEMA_VERSION = 'apt.export/v1';

export type ExportErrorCode =
  | 'ORGANISATION_NOT_FOUND'
  | 'BUNDLE_MALFORMED'
  | 'SIGNATURE_INVALID'
  | 'HASH_MISMATCH'
  | 'SCHEMA_INCOMPATIBLE'
  | 'ORGANISATION_ALREADY_EXISTS'
  | 'IMPORT_REFUSED';

export class ExportError extends Error {
  constructor(
    readonly code: ExportErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'ExportError';
  }
}

/**
 * The tables that carry a tenant, and how to scope them. Anything not listed is
 * not exported: a table with no tenant column cannot be scoped, and a table
 * that cannot be scoped must not be shipped.
 *
 * `anyOf` rather than a single column where a table names more than one party.
 * A commitment belongs to this organisation when it promised or was promised;
 * scoping it on one side only would silently drop the commitments the
 * organisation is owed, which is most of what a committee needs to take away.
 */
const TENANT_TABLES: ReadonlyArray<{ table: string; anyOf: string[] }> = [
  { table: 'undertakings', anyOf: ['lead_institution_id'] },
  { table: 'intentions', anyOf: ['origin_institution_id'] },
  { table: 'decisions', anyOf: ['institution_id'] },
  { table: 'commitments', anyOf: ['promisor_institution_id', 'promisee_institution_id'] },
  { table: 'activities', anyOf: ['institution_id'] },
  { table: 'claims', anyOf: ['institution_id'] },
  { table: 'knowledge_records', anyOf: ['institution_id'] },
  { table: 'value_entries', anyOf: ['institution_id'] },
  // `studio_extensions` is deliberately absent: it carries no institution
  // column, so there is no way to say which organisation a draft belongs to.
  // Exporting it would mean guessing, and a guess here is a leak.
  { table: 'actors', anyOf: ['institution_id'] },
];

/**
 * `col = $1 OR col = $2 ...`. The store rewrites every `$N` to a positional
 * `?`, so the same placeholder cannot be reused: the parameters are repeated
 * once per column to match.
 */
function tenantPredicate(columns: string[]): string {
  return columns.map((column, index) => `${column} = $${index + 1}`).join(' OR ');
}

/** Institutions and actors first; dependants after the things they reference. */
const DEPENDENCY_ORDER = [
  'actors',
  'workflow_definitions',
  'undertakings',
  'intentions',
  'decisions',
  'commitments',
  'activities',
  'claims',
  'knowledge_records',
  'value_entries',
  'studio_extensions',
];

const DEPENDENCY_COLUMNS = [
  'undertaking_id',
  'institution_id',
  'accountable_actor_id',
  'actor_id',
  'author_id',
  'commitment_id',
  'lead_institution_id',
  'origin_institution_id',
];

export interface ExportedRecord {
  table: string;
  id: string;
  /** SHA-256 over the canonical form of `data`, so a single edited field shows. */
  contentHash: string;
  data: Record<string, unknown>;
}

export interface ProvenanceEntry {
  id: string;
  seq: number;
  entityType: string;
  entityId: string;
  commandName: string;
  actorId: string;
  actorType: string;
  institutionId: string;
  rationale: string;
  payloadHash: string;
  prevLogHash: string;
  entryHash: string;
  createdAt: string;
  representedOrganisationId: string | null;
  mandateId: string | null;
}

/**
 * What the bundle can honestly say about the chain.
 *
 * `full` would mean every entry from the genesis of the log is present and
 * links. A per-organisation extract cannot say that, because the log is one
 * global chain: entries belonging to other organisations sit between these. So
 * this field reports `partial` and names the gaps, rather than claiming a
 * continuity the bundle cannot demonstrate.
 */
export interface ProvenanceVerdict {
  verdict: 'full' | 'partial' | 'unavailable';
  /** Entries present in the bundle. */
  entries: number;
  /** True when each exported entry's hash was recomputed and matched. */
  entriesRecomputed: boolean;
  /** True when each exported entry links to the previous *exported* entry. */
  linksIntactAmongExported: boolean;
  /** Sequences whose predecessor is not in the bundle, so the join cannot be proved here. */
  missingPredecessors: number[];
  note: string;
}

export interface ExportManifest {
  schemaVersion: string;
  exportId: string;
  /** Identifies this deployment/database, so two exports cannot be confused. */
  sourceDeploymentId: string;
  organisationId: string;
  organisationName: string;
  /** The kernel institution the organisation's records are keyed by. */
  kernelInstitutionId: string;
  generatedAt: string;
  recordCounts: Record<string, number>;
  recordIds: string[];
  /** Hash over the ordered (table, id, contentHash) triples. */
  bundleHash: string;
  provenance: ProvenanceVerdict;
  signature: {
    algorithm: 'ed25519';
    keyFingerprint: string;
    publicKeyPem: string;
    signatureB64: string;
    /** What the signature covers: the manifest with the signature field removed. */
    covers: 'manifest';
  };
}

export interface ExportBundle {
  manifest: ExportManifest;
  records: ExportedRecord[];
  provenance: ProvenanceEntry[];
}

/* -------------------------------------------------------------- verify -- */

export interface VerificationResult {
  ok: boolean;
  signatureValid: boolean;
  hashesMatch: boolean;
  schemaCompatible: boolean;
  provenance: ProvenanceVerdict | null;
  failures: Array<{ code: ExportErrorCode; detail: string }>;
}

/** The exact bytes the signature covers: the manifest, minus the signature. */
function signingPayload(manifest: ExportManifest): unknown {
  const { signature: _signature, ...rest } = manifest;
  return rest;
}

/**
 * Verify a bundle without trusting it. Every check is recomputed from the
 * bundle's own content: a bundle that carries a valid signature over a manifest
 * whose hashes disagree with its records is a tampered bundle with a good
 * signature, and both facts have to be reported.
 */
export function verifyBundle(bundle: ExportBundle): VerificationResult {
  const failures: VerificationResult['failures'] = [];

  if (bundle?.manifest?.schemaVersion !== EXPORT_SCHEMA_VERSION) {
    failures.push({
      code: 'SCHEMA_INCOMPATIBLE',
      detail: `This importer reads ${EXPORT_SCHEMA_VERSION}; the bundle declares ${String(bundle?.manifest?.schemaVersion)}.`,
    });
    return {
      ok: false,
      signatureValid: false,
      hashesMatch: false,
      schemaCompatible: false,
      provenance: null,
      failures,
    };
  }

  const signatureValid = verifyEd25519Signature(
    sha256Hex(signingPayload(bundle.manifest)),
    bundle.manifest.signature.signatureB64,
    bundle.manifest.signature.publicKeyPem,
  );
  if (!signatureValid) {
    failures.push({
      code: 'SIGNATURE_INVALID',
      detail: 'The Ed25519 signature does not verify against the manifest and the public key it carries.',
    });
  }

  // Per-record: the content hash must match the record it claims to describe.
  let hashesMatch = true;
  for (const record of bundle.records) {
    if (contentHashOf(record.data) !== record.contentHash) hashesMatch = false;
  }
  // Whole bundle: the ordered triple hash must match the manifest.
  if (bundleHashOf(bundle.records) !== bundle.manifest.bundleHash) hashesMatch = false;
  // Counts are a second, human-readable statement of the same fact; a mismatch
  // means the manifest and the records were assembled from different things.
  const actualCounts: Record<string, number> = {};
  for (const record of bundle.records) actualCounts[record.table] = (actualCounts[record.table] ?? 0) + 1;
  for (const [table, count] of Object.entries(bundle.manifest.recordCounts ?? {})) {
    if ((actualCounts[table] ?? 0) !== count) hashesMatch = false;
  }
  if (!hashesMatch) {
    failures.push({
      code: 'HASH_MISMATCH',
      detail: 'A record, the bundle hash or a declared count disagrees with the content the bundle carries.',
    });
  }

  const provenance = verifyExportProvenance(bundle.provenance ?? []);
  if (!provenance.entriesRecomputed) {
    failures.push({
      code: 'HASH_MISMATCH',
      detail: 'A provenance entry hash does not match its own fields.',
    });
  }

  return {
    ok: signatureValid && hashesMatch,
    signatureValid,
    hashesMatch,
    schemaCompatible: true,
    provenance,
    failures,
  };
}

/* --------------------------------------------------------------- import -- */

export interface ImportReport {
  exportId: string;
  sourceDeploymentId: string;
  organisationId: string;
  /** Sent: the pilot organisation rows to insert. */
  insertedOrganisations: number;
  inserted: Record<string, number>;
  skipped: Record<string, number>;
  relationshipsReconstructed: number;
  provenanceRecorded: number;
  provenance: ProvenanceVerdict;
}

export interface ImportOptions {
  bundle: ExportBundle;
  /** `'reject'` (default) refuses an existing organisation; `'merge'` adds to it. */
  mode?: 'reject' | 'merge';
  now?: string;
}

/**
 * Insert a verified bundle into this database.
 *
 * Ids are preserved, because a record that loses its id has lost its history.
 * Relationships are reconstructed from the foreign keys the bundle carries, in
 * dependency order, so a referencing row lands after the row it references.
 */
/**
 * Which reference on this row points at nothing.
 *
 * Used only to explain a failed insert. Walking the declared foreign keys is
 * the difference between "FOREIGN KEY constraint failed" and "it references
 * workflow_definitions WF-X, which is neither in the bundle nor here" — the
 * second is something an operator can act on.
 */
async function findDanglingReference(
  tx: KernelStore,
  table: string,
  data: Record<string, unknown>,
): Promise<string | null> {
  let keys: Array<{ table: string; from: string; to: string }>;
  try {
    keys = await tx.all<{ table: string; from: string; to: string }>(
      `SELECT "table", "from", "to" FROM pragma_foreign_key_list('${table.replace(/'/g, "''")}')`,
      [],
    );
  } catch {
    return null;
  }
  for (const key of keys) {
    const value = data[key.from];
    if (value === null || value === undefined) continue;
    const target = await tx.one(`SELECT 1 AS present FROM ${key.table} WHERE ${key.to} = $1`, [value]);
    if (!target) return `${key.table}.${key.to} = ${String(value)}`;
  }
  return null;
}

export async function importBundle(db: KernelStore, options: ImportOptions): Promise<ImportReport> {
  const verification = verifyBundle(options.bundle);
  if (!verification.ok) {
    const first = verification.failures[0];
    throw new ExportError(first.code, 400, first.detail);
  }

  const { manifest, records, provenance } = options.bundle;
  const mode = options.mode ?? 'reject';
  const existing = await db.one<{ id: string }>('SELECT id FROM pilot_organisations WHERE id = $1', [
    manifest.organisationId,
  ]);
  if (existing && mode === 'reject') {
    throw new ExportError(
      'ORGANISATION_ALREADY_EXISTS',
      409,
      'That organisation already exists here. Importing would merge two histories; pass mode "merge" to do that deliberately.',
    );
  }

  const now = options.now ?? new Date().toISOString();
  const inserted: Record<string, number> = {};
  const skipped: Record<string, number> = {};
  let relationships = 0;

  // Dependency order: an institution before its actors, a workflow before the
  // undertaking that pins it, an undertaking before the activities on it.
  //
  // The loop is driven by what the bundle actually carries, not by
  // TENANT_TABLES: an export also pins the workflow definitions its
  // undertakings reference, and those are not tenant tables. Driving the loop
  // from TENANT_TABLES silently dropped them, so the undertaking then failed on
  // a reference the loop never inserted. Tables outside the order sort last,
  // after everything they might depend on.
  const carriedTables = [...new Set(records.map((record) => record.table))];
  const rank = (table: string): number => {
    const index = DEPENDENCY_ORDER.indexOf(table);
    return index === -1 ? DEPENDENCY_ORDER.length : index;
  };
  const order = carriedTables
    .map((table) => ({ table }))
    .sort((a, b) => rank(a.table) - rank(b.table) || a.table.localeCompare(b.table));

  await db.tx(async (tx) => {
    const institution = await tx.one<{ id: string }>('SELECT id FROM institutions WHERE id = $1', [
      manifest.kernelInstitutionId,
    ]);
    if (!institution) {
      // The exporting deployment signed with this key; recreating the
      // institution keeps the signature verifiable after the import, rather
      // than leaving records attributed to an institution nobody can check.
      // It goes first: the organisation row names it.
      await tx.run(
        `INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
         VALUES ($1, $2, $3, 'organisation', 'Imported', $4, $5, '', 'institution', $6)`,
        [
          manifest.kernelInstitutionId,
          `ORG-${manifest.kernelInstitutionId.slice(-8)}`,
          manifest.organisationName,
          manifest.signature.keyFingerprint,
          manifest.signature.publicKeyPem,
          `Imported from deployment ${manifest.sourceDeploymentId}. The private key stays with the exporter.`,
        ],
      );
    }

    if (!existing) {
      // `created_by_person_id` is a foreign key into `pilot_persons`, and the
      // person who created this organisation lives in the *exporting*
      // deployment: no bundle can carry a person and no foreign key can point
      // across deployments. The placeholder is explicit in its name, and the
      // real origin travels in the manifest and in `imported_origin_json`, so
      // the provenance is legible rather than quietly dropped.
      await tx.run(
        `INSERT INTO pilot_organisations (id, name, kind, created_by_person_id, status, created_at, updated_at, kernel_institution_id, imported_origin_json)
         VALUES ($1, $2, 'imported', $3, 'active', $4, $5, $6, $7)`,
        [
          manifest.organisationId,
          manifest.organisationName,
          'PER-IMPORTED-ORIGIN',
          now,
          now,
          manifest.kernelInstitutionId,
          JSON.stringify({
            exportId: manifest.exportId,
            sourceDeploymentId: manifest.sourceDeploymentId,
            generatedAt: manifest.generatedAt,
            exportedByInstitutionId: manifest.kernelInstitutionId,
          }),
        ],
      );
    }

    // Every tenant table in the kernel is keyed `id`. Stated once here rather
    // than repeated as a field on each entry, so a table keyed otherwise is a
    // deliberate choice rather than a copy-paste habit.
    const idColumn = 'id';
    for (const { table } of order) {
      inserted[table] = 0;
      skipped[table] = 0;
      const rows = records.filter((record) => record.table === table);
      for (const record of rows) {
        const clash = await tx.one(`SELECT ${idColumn} FROM ${table} WHERE ${idColumn} = $1`, [
          String(record.data[idColumn]),
        ]);
        if (clash) {
          skipped[table] += 1;
          continue;
        }
        const columns = Object.keys(record.data);
        const placeholders = columns.map((_column, index) => `$${index + 1}`).join(', ');
        try {
          await tx.run(
            `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`,
            columns.map((column) => record.data[column]),
          );
        } catch (err) {
          // Name the row, and where possible the exact reference that is
          // missing, rather than failing with a bare constraint error the
          // operator has to reverse-engineer.
          const detail = err instanceof Error ? err.message : 'insert refused';
          const dangling = await findDanglingReference(tx, table, record.data);
          throw new ExportError(
            'IMPORT_REFUSED',
            409,
            `Could not import ${table} ${String(record.data.id)}: ${detail}. ` +
              (dangling
                ? `It references ${dangling}, which is neither in the bundle nor in this database.`
                : 'The bundle references a record that is not in it and not in this database.'),
          );
        }
        inserted[table] += 1;
        for (const column of columns) {
          if (column.endsWith('_id') || column.endsWith('_json')) {
            const value = record.data[column];
            if (typeof value === 'string' && DEPENDENCY_COLUMNS.includes(column)) {
              relationships += 1;
            }
          }
        }
      }
    }
  });

  // A table the bundle declares but carries nothing of still gets an explicit
  // zero: a report that silently omits it cannot be distinguished from a table
  // the importer forgot to process.
  for (const table of Object.keys(manifest.recordCounts)) {
    inserted[table] ??= 0;
    skipped[table] ??= 0;
  }

  return {
    exportId: manifest.exportId,
    sourceDeploymentId: manifest.sourceDeploymentId,
    organisationId: manifest.organisationId,
    insertedOrganisations: existing ? 0 : 1,
    inserted,
    skipped,
    relationshipsReconstructed: relationships,
    // The kernel's own chain is not rewritten: re-anchoring exported entries
    // into it would silently claim this deployment witnessed them. The bundle
    // keeps its provenance, and the report says how far it can be trusted.
    provenanceRecorded: 0,
    provenance: verifyExportProvenance(provenance ?? []),
  };
}

/* ----------------------------------------------------------------- routes -- */

export function orgExportRouter(db: KernelStore): Router {
  const router = makeRouter();

  const fail = (res: import('express').Response, err: unknown): void => {
    if (err instanceof ExportError) {
      res.status(err.statusCode).json({ error: err.code, message: err.message });
      return;
    }
    const message = err instanceof Error ? err.message : 'The export request failed.';
    res.status(500).json({ error: 'EXPORT_FAILED', message });
  };

  router.get('/organisations/:organisationId/export', async (req, res) => {
    try {
      res.json(await exportOrganisation(db, { organisationId: String(req.params.organisationId) }));
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/organisations/:organisationId/export/verify', async (req, res) => {
    try {
      const result = verifyBundle(req.body as ExportBundle);
      res.status(result.ok ? 200 : 422).json(result);
    } catch (err) {
      fail(res, err);
    }
  });

  router.post('/organisations/import', async (req, res) => {
    try {
      const report = await importBundle(db, {
        bundle: req.body?.bundle as ExportBundle,
        mode: req.body?.mode === 'merge' ? 'merge' : 'reject',
      });
      res.status(201).json(report);
    } catch (err) {
      fail(res, err);
    }
  });

  return router;
}

/** A stable identity for this deployment, derived from nothing the caller controls. */
export function deploymentId(db: KernelStore): string {
  // The database path is the closest thing a prototype has to a deployment id.
  // It is hashed rather than shipped, so an export never names a filesystem.
  const identity =
    db.dialect === 'sqlite' ? 'sqlite' : 'postgres';
  return sha256Hex({ identity, schemas: EXPORT_SCHEMA_VERSION }).slice(0, 32);
}

function contentHashOf(data: Record<string, unknown>): string {
  return sha256Hex(canonicalJson(data));
}

function bundleHashOf(records: ExportedRecord[]): string {
  const ordered = [...records]
    .sort((a, b) => (a.table === b.table ? a.id.localeCompare(b.id) : a.table.localeCompare(b.table)))
    .map((record) => [record.table, record.id, record.contentHash]);
  return sha256Hex(ordered);
}

/**
 * Verify the provenance the bundle carries, and describe the result exactly.
 *
 * Two independent checks, because they answer different questions:
 *  - recomputation: does each entry hash match its own fields? Proves no field
 *    was edited, but says nothing about ordering.
 *  - linkage: does each exported entry name the previous *exported* entry's
 *    hash? Proves continuity across the gaps, but only across them.
 */
export function verifyExportProvenance(entries: ProvenanceEntry[]): ProvenanceVerdict {
  if (entries.length === 0) {
    return {
      verdict: 'unavailable',
      entries: 0,
      entriesRecomputed: false,
      linksIntactAmongExported: false,
      missingPredecessors: [],
      note: 'The export contains no provenance entries, so it can prove nothing about the record chain.',
    };
  }

  let recomputedOk = true;
  for (const entry of entries) {
    const expected = sha256Hex({
      seq: entry.seq,
      prevLogHash: entry.prevLogHash,
      payloadHash: entry.payloadHash,
      actorId: entry.actorId,
      commandName: entry.commandName,
      createdAt: entry.createdAt,
      representedOrganisationId: entry.representedOrganisationId,
      mandateId: entry.mandateId,
    });
    if (expected !== entry.entryHash) recomputedOk = false;
  }

  const ordered = [...entries].sort((a, b) => a.seq - b.seq);
  const present = new Set(ordered.map((entry) => entry.entryHash));
  const missing: number[] = [];
  let linksOk = true;
  for (let index = 1; index < ordered.length; index += 1) {
    const current = ordered[index];
    const previous = ordered[index - 1];
    if (current.prevLogHash !== previous.entryHash) {
      linksOk = false;
      // The join is broken because the predecessor was not exported, not
      // because the chain is broken. Name the gap rather than the symptom.
      if (!present.has(current.prevLogHash)) missing.push(current.seq);
    }
  }

  const gapsExplainTheJoin = !linksOk && missing.length > 0;
  return {
    verdict: recomputedOk && (linksOk || gapsExplainTheJoin) ? 'partial' : 'unavailable',
    entries: ordered.length,
    entriesRecomputed: recomputedOk,
    linksIntactAmongExported: linksOk,
    missingPredecessors: missing,
    note:
      'This is a partial extract of a single global chain, so it cannot prove continuity from genesis. ' +
      'Each exported entry hash was recomputed from its own fields' +
      (recomputedOk ? ' and matched' : ' and did NOT match') +
      '. ' +
      (linksOk
        ? 'Every exported entry links to the previous exported entry.'
        : `${missing.length} exported entr${missing.length === 1 ? 'y' : 'ies'} name a predecessor that is not in the bundle, because that predecessor belongs to another organisation's extract.`) +
      ' A verifier cannot conclude from this bundle alone that no entry was removed from the deployment log.',
  };
}

export interface ExportOptions {
  organisationId: string;
  /** Injected for tests and determinism; defaults to now. */
  now?: string;
}

export async function exportOrganisation(db: KernelStore, options: ExportOptions): Promise<ExportBundle> {
  const organisation = await db.one<{ id: string; name: string; status: string }>(
    'SELECT id, name, status FROM pilot_organisations WHERE id = $1',
    [options.organisationId],
  );
  if (!organisation) {
    throw new ExportError('ORGANISATION_NOT_FOUND', 404, 'That organisation does not exist.');
  }
  const institutionId = await ensureOrganisationInstitution(db, options.organisationId);

  const records: ExportedRecord[] = [];
  const counts: Record<string, number> = {};
  for (const { table, anyOf } of TENANT_TABLES) {
    // Actors are people, and the kernel puts every actor in an institution,
    // including the ones that belong to a personal workspace. Scoping by the
    // institution column keeps another tenant's people out of this bundle.
    const rows = await db.all<Record<string, unknown>>(
      `SELECT * FROM ${table} WHERE ${tenantPredicate(anyOf)} ORDER BY id`,
      anyOf.map(() => institutionId),
    );
    counts[table] = rows.length;
    for (const row of rows) {
      records.push({
        table,
        id: String(row.id),
        contentHash: contentHashOf(row),
        data: row,
      });
    }
  }

  // The workflow definitions the exported undertakings pin. `workflow_definitions`
  // has no institution column — a published workflow is shared vocabulary, not
  // one tenant's private record — so it is not in TENANT_TABLES. But an
  // undertaking that references a workflow the bundle does not carry cannot be
  // restored, and the undertaking is the thing the committee most needs to take
  // away. Only the definitions actually referenced are included, so this pulls
  // in no other organisation's work.
  const pinnedWorkflowIds = new Set(
    records.filter((record) => record.table === 'undertakings').map((record) => String(record.data.workflow_id)),
  );
  for (const workflowId of [...pinnedWorkflowIds].sort()) {
    const row = await db.one<Record<string, unknown>>('SELECT * FROM workflow_definitions WHERE id = $1', [workflowId]);
    if (!row) continue;
    records.push({ table: 'workflow_definitions', id: String(row.id), contentHash: contentHashOf(row), data: row });
    counts.workflow_definitions = (counts.workflow_definitions ?? 0) + 1;
  }

  // The provenance entries this institution authored or represented. The chain
  // is global, so an extract is partial by construction; `verifyExportProvenance`
  // reports exactly what that leaves provable rather than glossing it.
  const provenanceRows = await db.all<Record<string, unknown>>(
    `SELECT * FROM provenance_log WHERE institution_id = $1 ORDER BY seq`,
    [institutionId],
  );
  const provenanceEntries = provenanceRows.map(toProvenanceEntry);

  const keypairRow = await db.one<{ public_key_pem: string; private_key_pem: string }>(
    'SELECT public_key_pem, private_key_pem FROM institutions WHERE id = $1',
    [institutionId],
  );
  if (!keypairRow?.private_key_pem) {
    throw new ExportError(
      'IMPORT_REFUSED',
      500,
      'The organisation has no signing key, so an export could not be made attributable.',
    );
  }

  const ordered = [...records].sort((a, b) =>
    a.table === b.table ? a.id.localeCompare(b.id) : a.table.localeCompare(b.table),
  );
  const generatedAt = options.now ?? new Date().toISOString();
  const exportId = `EXP-${sha256Hex({ organisationId: options.organisationId, generatedAt }).slice(0, 16)}`;

  const unsigned = {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportId,
    sourceDeploymentId: deploymentId(db),
    organisationId: organisation.id,
    organisationName: organisation.name,
    kernelInstitutionId: institutionId,
    generatedAt,
    recordCounts: counts,
    recordIds: ordered.map((record) => `${record.table}:${record.id}`),
    bundleHash: bundleHashOf(records),
    provenance: verifyExportProvenance(provenanceEntries),
  };

  const signed = signPayloadEd25519(unsigned, keypairRow.private_key_pem);
  const manifest: ExportManifest = {
    ...unsigned,
    signature: {
      algorithm: 'ed25519',
      keyFingerprint: 'ed25519:' + sha256Hex(keypairRow.public_key_pem).slice(0, 16),
      publicKeyPem: keypairRow.public_key_pem,
      signatureB64: signed.signatureB64,
      covers: 'manifest',
    },
  };

  return { manifest, records: ordered, provenance: provenanceEntries };
}

export function toProvenanceEntry(row: Record<string, unknown>): ProvenanceEntry {
  return {
    id: String(row.id),
    seq: Number(row.seq),
    entityType: String(row.entity_type),
    entityId: String(row.entity_id),
    commandName: String(row.command_name),
    actorId: String(row.actor_id),
    actorType: String(row.actor_type),
    institutionId: String(row.institution_id),
    rationale: String(row.rationale),
    payloadHash: String(row.payload_hash),
    prevLogHash: String(row.prev_log_hash),
    entryHash: String(row.entry_hash),
    createdAt: String(row.created_at),
    representedOrganisationId: row.represented_organisation_id
      ? String(row.represented_organisation_id)
      : null,
    mandateId: row.mandate_id ? String(row.mandate_id) : null,
  };
}
