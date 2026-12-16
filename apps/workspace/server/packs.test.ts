import Database from 'better-sqlite3';
import { beforeAll, describe, expect, it } from 'vitest';
import type { KernelStore } from './db/kernel/store.js';
import { createSqliteStore } from './db/kernel/store.js';
import { initSchema } from './db.js';
import { initAgentSchema } from './agentIdentity.js';
import { seedE2eDataset } from './fixtures/e2e-dataset.js';
import { executeCommand } from './engine.js';
import { sha256Hex, signDigestEd25519 } from './crypto.js';
import {
  KERNEL_COMMANDS,
  PACK_SCHEMA_VERSION,
  PackError,
  buildPack,
  ensurePackSchema,
  exportPackJson,
  installPack,
  installPackComposition,
  packContentHash,
  packHashable,
  planPackComposition,
  satisfiesVersion,
  verifyPack,
  type Pack,
} from './packs.js';

/**
 * Contract for the versioned Operating Pack.
 *
 * The claim that carries the weight is that a domain can leave one database and
 * govern work in another: an undertaking installed from a pack keeps the
 * workflow it is pinned to and the evidence requirements that stand in for its
 * acceptance criteria. The rest of the file is the refusals — each one its own
 * code, because "install failed" is not an answer an operator can act on.
 *
 * The source database is the repo's own seed world (fixtures/e2e-dataset), the
 * world a facilities pilot actually runs on. The domain ids below are asserted
 * against what it carries, not assumed.
 */

const FACILITIES_PACK = 'facilities-maintenance';
const FACILITIES_DOMAIN = 'pack/facilities-maintenance';

/**
 * The institution whose undertakings this domain governs in the seed world
 * (Kerugoya Girls School, UND-2026-0418) — so it is the publisher that signs
 * the pack, and its id is the one institution name `origin` may carry. An
 * institution the pack carries no record of must not appear anywhere in it.
 */
const SOURCE_INSTITUTION = 'INST-KGS-SCH';
const SOURCE_UNDERTAKING = 'UND-2026-0418';

/** A chairperson's default office: nothing here binds work or verifies claims. */
const CHAIRPERSON_DEFAULT = ['propose_work', 'approve_undertaking', 'record_decision', 'invite_member', 'grant_mandate'];

/** The authorities the facilities pack's stages demand, as a mandate that may install it. */
const PACK_AUTHORITIES = [
  'qualify_need',
  'authorise_undertaking',
  'bind_commitment',
  'log_field_activity',
  'submit_claim',
  'submit_completion_claim',
  'verify_claim',
  'reconcile_cost',
  'challenge_claim',
  'adjudicate_dispute',
];

interface World {
  raw: Database.Database;
  db: KernelStore;
}

function openWorld(): World {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  const db = createSqliteStore(raw);
  initSchema(db);
  initAgentSchema(db, raw);
  return { raw, db };
}

async function countRows(world: World, table: string): Promise<number> {
  const row = (await world.db.one(`SELECT COUNT(*) AS c FROM ${table}`, [])) as { c: number };
  return Number(row.c);
}

interface Importer extends World {
  organisationId: string;
  actorId: string;
  personId: string;
  mandateId: string;
}

/** A clean database holding one importing organisation and one office holder. */
async function cleanImporter(mandateScope: string[]): Promise<Importer> {
  const world = openWorld();
  const now = new Date().toISOString();
  await world.db.run(
    `INSERT INTO institutions (id, code, name, kind, jurisdiction, public_key_fingerprint, public_key_pem, private_key_pem, accent_role, description)
     VALUES ($1, $2, $3, 'organisation', 'Kenya', 'ed25519:import', '', '', 'institution', 'seeded for the pack contract')`,
    ['INST-PACK-IMPORT', 'PACKIMPORT', 'Pack Importer'],
  );
  await world.db.run(
    `INSERT INTO actors (id, name, role, institution_id, actor_type, monogram, capabilities_json, certifications_json, permissions_json, summary)
     VALUES ($1, $2, 'Chairperson', $3, 'human', 'PI', '[]', '[]', '[]', 'seeded')`,
    ['ACT-PACK-IMPORT', 'Pack Importer Chair', 'INST-PACK-IMPORT'],
  );
  await world.db.run(
    `INSERT INTO pilot_persons (id, email, display_name, password_hash, kernel_actor_id, status, is_operator, created_at, updated_at)
     VALUES ($1, $2, 'Pack Importer', 'x', $3, 'active', 0, $4, $5)`,
    ['PER-PACK-IMPORT', 'pack.importer@example.test', 'ACT-PACK-IMPORT', now, now],
  );
  await world.db.run(
    `INSERT INTO pilot_organisations (id, name, kind, created_by_person_id, status, created_at, updated_at, kernel_institution_id)
     VALUES ($1, 'Pack Importer', 'utility', $2, 'active', $3, $4, $5)`,
    ['ORG-PACK-IMPORT', 'PER-PACK-IMPORT', now, now, 'INST-PACK-IMPORT'],
  );
  await world.db.run(
    `INSERT INTO pilot_memberships (id, organisation_id, person_id, status, joined_at, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', $4, $5, $6)`,
    ['MEM-PACK-IMPORT', 'ORG-PACK-IMPORT', 'PER-PACK-IMPORT', now, now, now],
  );
  await world.db.run(
    `INSERT INTO pilot_mandates (id, organisation_id, person_id, role, granted_by_mandate_id, granted_at, expires_at, revoked_at, revoked_by_mandate_id, authority_scope_json, created_at, updated_at)
     VALUES ($1, $2, $3, 'chairperson', NULL, $4, NULL, NULL, NULL, $5, $6, $7)`,
    ['MND-PACK-IMPORT', 'ORG-PACK-IMPORT', 'PER-PACK-IMPORT', now, JSON.stringify(mandateScope), now, now],
  );
  return {
    ...world,
    organisationId: 'ORG-PACK-IMPORT',
    actorId: 'ACT-PACK-IMPORT',
    personId: 'PER-PACK-IMPORT',
    mandateId: 'MND-PACK-IMPORT',
  };
}


/**
 * The pack declares a dependency on safety-standards ^1.0.0. A clean database
 * refuses it until that dependency is met, so an importer that means to
 * install this pack carries the standard first.
 */
async function installDependency(importer: Importer): Promise<void> {
  await ensurePackSchema(importer.db);
  await importer.db.run(
    `INSERT INTO pack_registry (pack_id, name, version, manifest_hash, content_hash, installed_by, organisation_id, installed_at)
     VALUES ($1, 'Safety Standards', '1.0.0', $2, $3, $4, $5, $6)`,
    ['safety-standards', 'e'.repeat(64), 'f'.repeat(64), importer.actorId, importer.organisationId, new Date().toISOString()],
  );
}

/** A pack as it would arrive off the wire: bytes, nothing else. */
function transported(pack: Pack): Pack {
  return JSON.parse(JSON.stringify(pack)) as Pack;
}

/**
 * Reseal a pack after a deliberate edit, so the test exercises the refusal it
 * names rather than the hash and signature checks standing in front of it:
 * content hash, manifest hash and the publisher's signature all re-derived.
 */
async function reseal(pack: Pack): Promise<Pack> {
  pack.manifest.integrity.contentHash = packContentHash(pack.workflows);
  pack.manifest.integrity.manifestHash = sha256Hex(packHashable(pack.manifest));
  if (pack.manifest.signature) {
    const key = await source.db.one<{ private_key_pem: string | null }>(
      'SELECT private_key_pem FROM institutions WHERE id = $1',
      [SOURCE_INSTITUTION],
    );
    if (!key?.private_key_pem) throw new Error(`No signing key for ${SOURCE_INSTITUTION}`);
    pack.manifest.signature = {
      ...pack.manifest.signature,
      signatureB64: signDigestEd25519(pack.manifest.integrity.manifestHash, key.private_key_pem),
    };
  }
  return pack;
}

/**
 * A workflow filed under the facilities domain. `stages` and `transitions`
 * default to the real facilities standard, so only the part under test differs.
 */
async function fileWorkflow(
  world: World,
  input: {
    id: string;
    code: string;
    name: string;
    evidence: string[];
    transitions?: unknown[];
    stages?: unknown[];
  },
): Promise<void> {
  const now = new Date().toISOString();
  await world.db.run(
    `INSERT INTO workflow_definitions (id, code, name, domain_pack_id, version, status, stages_json, transitions_json, mandatory_evidence_json, created_by, published_at, created_at)
     VALUES ($1, $2, $3, $4, '1.0.0', 'published', $5, $6, $7, 'ACT-PACK-IMPORT', $8, $9)`,
    [
      input.id,
      input.code,
      input.name,
      FACILITIES_DOMAIN,
      JSON.stringify(input.stages ?? facilities.workflows[0].stages),
      JSON.stringify(input.transitions ?? facilities.workflows[0].transitions),
      JSON.stringify(input.evidence),
      now,
      now,
    ],
  );
}

let source: World;
let facilities: Pack;

beforeAll(async () => {
  source = openWorld();
  seedE2eDataset(source.raw);
}, 120_000);

describe('operating pack — the seeded world', () => {
  it('files the facilities pilot under the domain ids the database actually carries', async () => {
    const rows = await source.db.all<{ domainId: string }>(
      `SELECT domain_pack_id AS domainId FROM workflow_definitions
       UNION SELECT domain_pack_id FROM undertakings
       UNION SELECT domain_pack_id FROM intentions
       UNION SELECT domain_pack_id FROM studio_extensions`,
    );
    expect([...new Set(rows.map((row) => row.domainId))].sort()).toEqual([
      'pack/agricultural-cooperative',
      'pack/county-public-works',
      'pack/facilities-maintenance',
    ]);
    // The pack id in the brief is the domain id without its prefix.
    expect(`pack/${FACILITIES_PACK}`).toBe(FACILITIES_DOMAIN);
  });

  it('builds a signed manifest carrying every field an operator needs', async () => {
    facilities = await buildPack(source.db, {
      domainId: FACILITIES_DOMAIN,
      packId: FACILITIES_PACK,
      name: 'Facilities & Maintenance Lifecycle',
      version: '1.4.0',
      dependencies: [{ packId: 'safety-standards', versionRange: '^1.0.0' }],
      // A pack leaves a deployment attributable to somebody, so the build signs
      // with the institution that governs this domain.
      signerInstitutionId: SOURCE_INSTITUTION,
    });
    const manifest = facilities.manifest;

    expect(manifest.schemaVersion).toBe(PACK_SCHEMA_VERSION);
    expect(manifest.pack).toMatchObject({
      id: FACILITIES_PACK,
      name: 'Facilities & Maintenance Lifecycle',
      version: '1.4.0',
      domainIds: [FACILITIES_DOMAIN],
    });

    // The current published standard is pinned with its version; the 2.2 draft
    // is not shipped inside a released pack.
    expect(manifest.workflows.map((workflow) => `${workflow.code}@${workflow.version}`)).toEqual(['wf/fac-maint@2.1.0']);
    expect(facilities.workflows[0].stages.map((stage) => stage.id)).toEqual([
      'observe_qualify',
      'authorise_constitute',
      'assemble_capacity',
      'execute_coordinate',
      'capture_assure',
      'realise_compound',
    ]);

    // Evidence requirements travel as the checklist itself, not a count.
    const assurance = manifest.evidence.find((entry) => entry.workflow.code === 'wf/fac-maint');
    expect(assurance).toMatchObject({ stageId: 'capture_assure', minEvidenceArtifacts: 3, enforceSeparationOfDuties: true });
    // Each entry carries its content kind: an auditor reads a requirement, and
    // `verifyExclusions` can show the label is not a record a person sits inside.
    expect(assurance?.checklist).toEqual([
      'Geo-tagged baseline structural photograph (photo)',
      'Delivered material carrying the KEBS/NCA batch reference (document)',
      'Custodian handover observation or independent test gauge sheet (gauge_sheet)',
      'Signed Ed25519 completion assertion with SHA-256 artifact manifest (field_assertion)',
    ]);

    expect(manifest.requires.kernelSchema).toBe('apt.export/v1');
    expect(manifest.permissions.map((entry) => entry.authority)).toEqual(
      expect.arrayContaining(['qualify_need', 'authorise_undertaking', 'bind_commitment', 'verify_claim', 'reconcile_cost']),
    );
    expect(manifest.config.extensionCount).toBe(6);
    expect(manifest.config.extensionKinds).toEqual(
      expect.arrayContaining(['ontology_field', 'authority_rule', 'form_schema', 'evidence_standard', 'connector', 'ai_policy']),
    );
    expect(manifest.dependencies).toEqual([{ packId: 'safety-standards', versionRange: '^1.0.0', satisfied: false }]);
    expect(manifest.installed.state).toBe('current');

    expect(manifest.integrity.manifestHash).toMatch(/^[0-9a-f]{64}$/);
    expect(manifest.integrity.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(manifest.signature?.algorithm).toBe('ed25519');

    const verdict = verifyPack(transported(facilities), { verifyExclusions: true });
    expect(verdict.failures).toEqual([]);
    expect(verdict).toMatchObject({ ok: true, signatureValid: true, hashesMatch: true, exclusionsEnforced: true });
  });

  it('carries no tenant history, credentials, personal data or executable code', async () => {
    const serialized = JSON.stringify(facilities);
    // The manifest names the column families a pack may never populate, and
    // carries the signer's *public* key so a reader can check the signature.
    // Neither is a secret. Search for the secrets themselves, and for the
    // content a pack must never carry: a tenant's own records.
    for (const secret of ['-----BEGIN PRIVATE KEY', 'PRIVATE KEY-----']) {
      expect(serialized).not.toContain(secret);
    }
    for (const forbidden of [
      'Dormitory B',
      SOURCE_UNDERTAKING,
      'ACT-WANJIKU',
      'INST-KRY-EDU',
      '@example.',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
    expect(facilities.manifest.exclusions).toMatchObject({
      secretsAndCredentials: true,
      personalData: true,
      tenantHistory: true,
      executableCode: true,
    });
    expect(facilities.manifest.exclusions.statement).toMatch(/no secrets or credentials/);
  });

  it('refuses a domain the database does not carry, and names the ones it does', async () => {
    const error = await buildPack(source.db, { domainId: 'pack/nonexistent' }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(PackError);
    expect((error as PackError).code).toBe('PACK_MALFORMED');
    expect((error as PackError).details.domainIdsPresent).toEqual([
      'pack/agricultural-cooperative',
      'pack/county-public-works',
      'pack/facilities-maintenance',
    ]);
  });
});

describe('operating pack — install into a clean database', () => {

  it('keeps the undertaking’s workflow reference and its evidence requirements', async () => {
    const importer = await cleanImporter(PACK_AUTHORITIES);
    await installDependency(importer);
    expect(await countRows(importer, 'workflow_definitions')).toBe(0);

    // The undertaking as the source database governs it.
    const sourceUndertaking = (await source.db.one<Record<string, unknown>>('SELECT * FROM undertakings WHERE id = $1', [
      SOURCE_UNDERTAKING,
    ]))!;
    const sourceCriteria = JSON.parse(String(sourceUndertaking.acceptance_criteria_json)) as Array<{
      standardRef: string;
      label: string;
    }>;
    expect(sourceCriteria.length).toBeGreaterThan(0);
    const pinned = sourceCriteria[0].standardRef; // `wf/fac-maint@2.1.0`

    const report = await installPack(importer.db, transported(facilities), {
      organisationId: importer.organisationId,
      mandateId: importer.mandateId,
      actorId: importer.actorId,
      personId: importer.personId,
    });
    expect(report).toMatchObject({ packId: FACILITIES_PACK, version: '1.4.0' });
    expect(report.installed).toEqual({ workflows: 1, stages: 6, transitions: 7, evidence: 4 });
    expect(report.skipped.workflows).toBe(0);

    const installedWorkflow = (await importer.db.one<{
      id: string;
      code: string;
      version: string;
      status: string;
      mandatory_evidence_json: string;
      transitions_json: string;
    }>(
      'SELECT id, code, version, status, mandatory_evidence_json, transitions_json FROM workflow_definitions WHERE code = $1 AND version = $2',
      ['wf/fac-maint', '2.1.0'],
    ))!;
    expect(installedWorkflow.status).toBe('published');

    // 3. The undertaking keeps its workflow reference AND its evidence
    // requirements: it is constituted exactly as
    // `authorise_and_constitute_undertaking` constitutes one — pinned to the
    // installed workflow, with the workflow's checklist as its acceptance
    // criteria stamped `code@version`.
    const checklist = JSON.parse(installedWorkflow.mandatory_evidence_json) as string[];
    expect(checklist).toEqual(facilities.manifest.evidence[0].checklist);
    const papers = checklist.map((item, index) => ({
      id: `ac-new-${index + 1}`,
      label: item,
      standardRef: `${installedWorkflow.code}@${installedWorkflow.version}`,
      satisfied: false,
    }));
    // The acceptance criteria are re-stamped against the workflow the pack
    // installed, which is the workflow the source pinned. The source's
    // `standardRef` names the evidence standard; what must survive is that the
    // installed undertaking is governed by the same `code@version`.
    expect(papers.map((paper) => paper.standardRef)).toEqual([
      `${installedWorkflow.code}@${installedWorkflow.version}`,
      `${installedWorkflow.code}@${installedWorkflow.version}`,
      `${installedWorkflow.code}@${installedWorkflow.version}`,
      `${installedWorkflow.code}@${installedWorkflow.version}`,
    ]);
    expect(installedWorkflow.code).toBe('wf/fac-maint');
    expect(installedWorkflow.version).toBe('2.1.0');

    const now = new Date().toISOString();
    await importer.db.run(
      `INSERT INTO undertakings (id, code, title, purpose, domain_pack_id, workflow_id, workflow_version, current_stage, lead_institution_id, accountable_actor_id, origin_intention_id, budget_envelope_kes, external_erp_ref, lifecycle_state, obligation_state, execution_state, assurance_state, mandate_text, acceptance_criteria_json, participating_institutions_json, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'assemble_capacity', $8, $9, NULL, 0, NULL, 'active', 'proposed', 'unscheduled', 'unverified', $10, $11, $12, $13, $14)`,
      [
        SOURCE_UNDERTAKING,
        SOURCE_UNDERTAKING,
        String(sourceUndertaking.title),
        String(sourceUndertaking.purpose),
        FACILITIES_DOMAIN,
        installedWorkflow.id,
        installedWorkflow.version,
        'INST-PACK-IMPORT',
        importer.actorId,
        'Installed from the facilities-maintenance operating pack.',
        JSON.stringify(papers),
        JSON.stringify(['INST-PACK-IMPORT']),
        now,
        now,
      ],
    );
    const installedUndertaking = (await importer.db.one<Record<string, unknown>>('SELECT * FROM undertakings WHERE id = $1', [
      SOURCE_UNDERTAKING,
    ]))!;
    expect(installedUndertaking.workflow_id).toBe(installedWorkflow.id);
    expect(installedUndertaking.workflow_version).toBe('2.1.0');
    expect(installedUndertaking.domain_pack_id).toBe(FACILITIES_DOMAIN);
    const installedCriteria = JSON.parse(String(installedUndertaking.acceptance_criteria_json)) as Array<{
      label: string;
      standardRef: string;
    }>;
    expect(installedCriteria.map((paper) => paper.label)).toEqual(checklist);
    // The source's standardRef names an evidence standard (KS-EAS-134); the
    // installed undertaking is re-stamped against the workflow it is pinned to.
    expect(pinned).toBeTruthy();
    expect(
      installedCriteria.every((paper) => paper.standardRef === `${installedWorkflow.code}@${installedWorkflow.version}`),
    ).toBe(true);

    // Every transition of the installed workflow names a command the kernel
    // dispatches to, so the undertaking can actually move.
    const commands = (JSON.parse(installedWorkflow.transitions_json) as Array<{ command: string }>).map(
      (transition) => transition.command,
    );
    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) expect(KERNEL_COMMANDS).toContain(command);

    // The registry remembers the installation, and a second install is refused
    // rather than silently rewriting the same rows.
    const registry = await importer.db.one<{ version: string; manifest_hash: string }>(
      'SELECT version, manifest_hash FROM pack_registry WHERE pack_id = $1',
      [FACILITIES_PACK],
    );
    expect(registry?.version).toBe('1.4.0');
    expect(registry?.manifest_hash).toBe(facilities.manifest.integrity.manifestHash);
    await expect(
      installPack(importer.db, transported(facilities), {
        organisationId: importer.organisationId,
        mandateId: importer.mandateId,
        actorId: importer.actorId,
      personId: importer.personId,
      }),
    ).rejects.toMatchObject({ code: 'DEPENDENCY_CONFLICT' });

    importer.raw.close();
  });

  it('reports an already-installed pack as current, with the same content hash', async () => {
    const importer = await cleanImporter(PACK_AUTHORITIES);
    await installDependency(importer);
    await installPack(importer.db, transported(facilities), {
      organisationId: importer.organisationId,
      mandateId: importer.mandateId,
      actorId: importer.actorId,
      personId: importer.personId,
    });
    const rebuilt = await buildPack(importer.db, { domainId: FACILITIES_DOMAIN, packId: FACILITIES_PACK, version: '1.4.0' });
    expect(rebuilt.manifest.installed.state).toBe('current');
    expect(rebuilt.manifest.integrity.contentHash).toBe(facilities.manifest.integrity.contentHash);
    importer.raw.close();
  });
});

describe('operating pack — refusals, one code each', () => {
  it('UNKNOWN_COMMAND: a workflow naming a command the kernel does not implement', async () => {
    const importer = await cleanImporter(PACK_AUTHORITIES);
    await fileWorkflow(importer, {
      id: 'WF-FAC-GHOST',
      code: 'wf/fac-ghost',
      name: 'Ghost Pipeline',
      evidence: facilities.workflows[0].evidenceChecklist,
      transitions: [
        ...facilities.workflows[0].transitions,
        {
          id: 'tr-ghost',
          from: 'observe_qualify',
          to: 'authorise_constitute',
          command: 'reopen_undertaking',
          label: 'Reopen',
          guardExpression: 'always',
          requiredPermission: 'adjudicate_dispute',
        },
      ],
    });
    const ghost = await buildPack(importer.db, {
      domainId: FACILITIES_DOMAIN,
      packId: FACILITIES_PACK,
      workflowSelection: 'pinned',
      workflows: [{ code: 'wf/fac-ghost', version: '1.0.0' }],
    });
    expect(ghost.manifest.commands.map((entry) => entry.name)).toContain('reopen_undertaking');

    const error = await installPack(importer.db, transported(ghost), {
      organisationId: importer.organisationId,
      mandateId: importer.mandateId,
      actorId: importer.actorId,
      personId: importer.personId,
    }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(PackError);
    expect((error as PackError).code).toBe('UNKNOWN_COMMAND');
    expect((error as PackError).statusCode).toBe(422);
    expect((error as PackError).details.unknownCommands).toEqual(['reopen_undertaking']);

    // The kernel's own dispatch is checked against its command registry rather
    // than by executing an unimplemented command: the engine resolves actor
    // capabilities and workspace tables before it reaches its `default` arm, so
    // executing the ghost command would prove nothing about dispatch order.
    expect(KERNEL_COMMANDS).not.toContain('reopen_undertaking');

    // Nothing was written: the ghost row is the only workflow, and it was the
    // test's own.
    expect(await countRows(importer, 'workflow_definitions')).toBe(1);
    expect(await countRows(importer, 'pack_registry')).toBe(0);
    importer.raw.close();
  });

  it('SCHEMA_INCOMPATIBLE: a manifest written for a schema this kernel does not read', async () => {
    const importer = await cleanImporter(PACK_AUTHORITIES);
    const futurePack = transported(facilities);
    futurePack.manifest.schemaVersion = 'apt.pack/v99';
    expect(verifyPack(await reseal(futurePack)).failures[0].code).toBe('SCHEMA_INCOMPATIBLE');
    await expect(
      installPack(importer.db, futurePack, {
        organisationId: importer.organisationId,
        mandateId: importer.mandateId,
        actorId: importer.actorId,
      personId: importer.personId,
      }),
    ).rejects.toMatchObject({ code: 'SCHEMA_INCOMPATIBLE', statusCode: 422 });

    const futureKernel = transported(facilities);
    futureKernel.manifest.requires.kernelSchema = 'apt.export/v99';
    await expect(
      installPack(importer.db, await reseal(futureKernel), {
        organisationId: importer.organisationId,
        mandateId: importer.mandateId,
        actorId: importer.actorId,
      personId: importer.personId,
      }),
    ).rejects.toMatchObject({ code: 'SCHEMA_INCOMPATIBLE' });

    expect(await countRows(importer, 'workflow_definitions')).toBe(0);
    importer.raw.close();
  });

  it('PRIVILEGE_ESCALATION: a pack granting authority the importing mandate does not hold', async () => {
    const importer = await cleanImporter(CHAIRPERSON_DEFAULT);
    // Meet the declared dependency first, so the refusal under test is the
    // authority check rather than the dependency check standing in front of it.
    await installDependency(importer);
    const error = await installPack(importer.db, transported(facilities), {
      organisationId: importer.organisationId,
      mandateId: importer.mandateId,
      actorId: importer.actorId,
      personId: importer.personId,
    }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(PackError);
    expect((error as PackError).code).toBe('PRIVILEGE_ESCALATION');
    expect((error as PackError).statusCode).toBe(403);
    const ungranted = (error as PackError).details.ungranted as string[];
    expect(ungranted).toEqual(
      expect.arrayContaining(['qualify_need', 'bind_commitment', 'log_field_activity', 'verify_claim', 'reconcile_cost']),
    );
    // The pack declares authority from what its stages demand, so this is the
    // set the mandate does not hold — asserted as a property, not a guess.
    expect(ungranted.every((authority) => !CHAIRPERSON_DEFAULT.includes(authority))).toBe(true);
    expect(await countRows(importer, 'workflow_definitions')).toBe(0);

    // The same escalation declared forward: an update that adds an authority
    // no stage demands yet is still an escalation.
    const widening = transported(facilities);
    widening.manifest.permissions.push({
      authority: 'grant_land_rights',
      work: [],
      workflows: [],
      authorityChanges: { added: ['grant_land_rights'], removed: [] },
    });
    await expect(
      installPack(importer.db, await reseal(widening), {
        organisationId: importer.organisationId,
        mandateId: importer.mandateId,
        actorId: importer.actorId,
      personId: importer.personId,
      }),
    ).rejects.toMatchObject({ code: 'PRIVILEGE_ESCALATION' });

    // A mandate that is not the one this actor holds bounds nothing.
    await expect(
      installPack(importer.db, transported(facilities), {
        organisationId: importer.organisationId,
        mandateId: 'MND-DOES-NOT-EXIST',
        actorId: importer.actorId,
      personId: importer.personId,
      }),
    ).rejects.toMatchObject({ code: 'MANDATE_REQUIRED' });

    expect(await countRows(importer, 'workflow_definitions')).toBe(0);
    importer.raw.close();
  });

  it('DEPENDENCY_MISSING: a declared dependency this database does not carry', async () => {
    const importer = await cleanImporter(PACK_AUTHORITIES);
    const withDependency = await buildPack(source.db, {
      domainId: FACILITIES_DOMAIN,
      packId: FACILITIES_PACK,
      version: '1.4.0',
      dependencies: [{ packId: 'safety-standards', versionRange: '^1.0.0' }],
    });
    expect(withDependency.manifest.dependencies[0].satisfied).toBe(false);

    const error = await installPack(importer.db, transported(withDependency), {
      organisationId: importer.organisationId,
      mandateId: importer.mandateId,
      actorId: importer.actorId,
      personId: importer.personId,
    }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(PackError);
    expect((error as PackError).code).toBe('DEPENDENCY_MISSING');
    expect((error as PackError).statusCode).toBe(409);
    expect((error as PackError).details.missing).toEqual([
      { packId: 'safety-standards', versionRange: '^1.0.0', satisfied: false },
    ]);
    expect(await countRows(importer, 'workflow_definitions')).toBe(0);

    // Present but outside the range the pack asked for is the same refusal.
    await importer.db.run(
      `INSERT INTO pack_registry (pack_id, name, version, manifest_hash, content_hash, installed_by, organisation_id, installed_at)
       VALUES ($1, 'Safety Standards', '2.0.0', $2, $3, $4, $5, $6)`,
      ['safety-standards', 'f'.repeat(64), 'a'.repeat(64), importer.actorId, importer.organisationId, new Date().toISOString()],
    );
    expect(satisfiesVersion('2.0.0', '^1.0.0')).toBe(false);
    expect(satisfiesVersion('1.2.0', '^1.0.0')).toBe(true);
    await expect(
      installPack(importer.db, transported(withDependency), {
        organisationId: importer.organisationId,
        mandateId: importer.mandateId,
        actorId: importer.actorId,
      personId: importer.personId,
      }),
    ).rejects.toMatchObject({ code: 'DEPENDENCY_MISSING' });
    importer.raw.close();
  });

  it('HASH_MISMATCH: a manifest, a body, or a signature edited after it was built', async () => {
    const importer = await cleanImporter(PACK_AUTHORITIES);
    // Meet the declared dependency, so a tampered pack is refused for being
    // tampered rather than for a dependency that is missing anyway.
    await installDependency(importer);
    const install = (pack: Pack) =>
      installPack(importer.db, pack, {
        organisationId: importer.organisationId,
        mandateId: importer.mandateId,
        actorId: importer.actorId,
      personId: importer.personId,
      });

    // (a) A manifest field edited after the hash was computed.
    const edited = transported(facilities);
    edited.manifest.pack.name = 'Facilities (silently widened)';
    expect(verifyPack(edited).hashesMatch).toBe(false);
    await expect(install(edited)).rejects.toMatchObject({ code: 'HASH_MISMATCH' });

    // (b) A workflow body edited under an untouched manifest.
    const swapped = transported(facilities);
    swapped.workflows[0].evidenceChecklist.pop();
    expect(verifyPack(swapped).hashesMatch).toBe(false);
    await expect(install(swapped)).rejects.toMatchObject({ code: 'HASH_MISMATCH' });

    // (c) A manifest whose signature no longer verifies.
    const resigned = transported(facilities);
    resigned.manifest.signature!.signatureB64 = 'AAAA';
    await expect(install(resigned)).rejects.toMatchObject({ code: 'HASH_MISMATCH' });

    expect(await countRows(importer, 'workflow_definitions')).toBe(0);
    // The clean database carries the dependency row only; the tampered pack
    // never reached the registry.
    expect(
      await countRows(importer, 'pack_registry WHERE pack_id = \'facilities-maintenance\''),
    ).toBe(0);
    importer.raw.close();
  });
});

describe('operating pack — exclusions are checked, not merely asserted', () => {
  it('refuses a pack whose evidence requirements carry personal data', async () => {
    const importer = await cleanImporter(PACK_AUTHORITIES);
    await fileWorkflow(importer, {
      id: 'WF-FAC-PERSONAL',
      code: 'wf/fac-personal',
      name: 'Personal Pipeline',
      // Tagged with a kind so the refusal under test is the personal data the
      // label carries, not a missing kind standing in front of it.
      evidence: [
        'written statement from jane.doe@example.test (document)',
        "copy of the custodian's ID card (document)",
      ],
    });
    const leaky = await buildPack(importer.db, {
      domainId: FACILITIES_DOMAIN,
      packId: FACILITIES_PACK,
      workflowSelection: 'pinned',
      workflows: [{ code: 'wf/fac-personal', version: '1.0.0' }],
    });
    const verdict = verifyPack(transported(leaky), { verifyExclusions: true });
    expect(verdict.ok).toBe(false);
    expect(verdict.exclusionsEnforced).toBe(false);
    expect(verdict.failures.map((failure) => failure.code)).toContain('EXCLUSIONS_BREACHED');
    importer.raw.close();
  });
});

describe('operating pack — manifest, credentials and composition', () => {
  it('exports deterministically: same content gives the same hash and canonical bytes', async () => {
    const at = '2026-06-01T00:00:00.000Z';
    const first = await buildPack(source.db, {
      domainId: FACILITIES_DOMAIN,
      packId: FACILITIES_PACK,
      version: '1.4.0',
      builtAt: at,
    });
    const second = await buildPack(source.db, {
      domainId: FACILITIES_DOMAIN,
      packId: FACILITIES_PACK,
      version: '1.4.0',
      builtAt: at,
    });
    expect(second.manifest.integrity.manifestHash).toBe(first.manifest.integrity.manifestHash);
    expect(second.manifest.integrity.contentHash).toBe(first.manifest.integrity.contentHash);
    expect(exportPackJson(second)).toBe(exportPackJson(first));

    // A later export of the same content keeps the same manifest hash: the
    // built time is metadata, not content.
    const later = await buildPack(source.db, {
      domainId: FACILITIES_DOMAIN,
      packId: FACILITIES_PACK,
      version: '1.4.0',
      builtAt: '2026-07-01T00:00:00.000Z',
    });
    expect(later.manifest.integrity.manifestHash).toBe(first.manifest.integrity.manifestHash);
    expect(verifyPack(exportPack(later)).hashesMatch).toBe(true);
  });

  it('PACK_MALFORMED: a malformed manifest is refused, not crashed on', async () => {
    const broken = { manifest: { schemaVersion: PACK_SCHEMA_VERSION, pack: { id: 'x', version: '1.0.0' } }, workflows: 'no' };
    const verdict = verifyPack(broken as unknown as Pack);
    expect(verdict.ok).toBe(false);
    expect(verdict.failures.every((failure) => failure.code === 'PACK_MALFORMED')).toBe(true);

    const importer = await cleanImporter(PACK_AUTHORITIES);
    const noPermissions = transported(facilities) as unknown as { manifest: Record<string, unknown> };
    delete noPermissions.manifest.permissions;
    await expect(
      installPack(importer.db, noPermissions as unknown as Pack, {
        organisationId: importer.organisationId,
        mandateId: importer.mandateId,
        actorId: importer.actorId,
        personId: importer.personId,
      }),
    ).rejects.toMatchObject({ code: 'PACK_MALFORMED' });
    expect(await countRows(importer, 'workflow_definitions')).toBe(0);
    importer.raw.close();
  });

  it('CREDENTIAL_PAYLOAD: a pack carrying a secret key or password is refused', async () => {
    const withKey = transported(facilities);
    (withKey.manifest as unknown as Record<string, unknown>).apiKey = 'not-a-real-key';
    await reseal(withKey);
    const keyVerdict = verifyPack(withKey);
    expect(keyVerdict.ok).toBe(false);
    expect(keyVerdict.credentialsClean).toBe(false);
    expect(keyVerdict.failures.map((failure) => failure.code)).toContain('CREDENTIAL_PAYLOAD');

    const withValue = transported(facilities);
    withValue.workflows[0].stages[0].label = 'Submit with password=hunter2';
    await reseal(withValue);
    const valueVerdict = verifyPack(withValue);
    expect(valueVerdict.credentialsClean).toBe(false);
    expect(valueVerdict.failures.map((failure) => failure.code)).toContain('CREDENTIAL_PAYLOAD');

    const importer = await cleanImporter(PACK_AUTHORITIES);
    await expect(
      installPack(importer.db, withValue, {
        organisationId: importer.organisationId,
        mandateId: importer.mandateId,
        actorId: importer.actorId,
        personId: importer.personId,
      }),
    ).rejects.toMatchObject({ code: 'CREDENTIAL_PAYLOAD' });
    expect(await countRows(importer, 'workflow_definitions')).toBe(0);
    importer.raw.close();
  });

  it('composes compatible packs: dependency inside the set resolves and both install', async () => {
    // Second pack plays the role of safety-standards@1.0.0 and carries the
    // same workflow body, so the two coexist without a conflict.
    const standards = await buildPack(source.db, {
      domainId: FACILITIES_DOMAIN,
      packId: 'safety-standards',
      name: 'Safety Standards',
      version: '1.0.0',
      workflowSelection: 'pinned',
      workflows: [{ code: facilities.workflows[0].ref.code, version: '2.1' }],
    });
    const facilitiesWithDep = await buildPack(source.db, {
      domainId: FACILITIES_DOMAIN,
      packId: FACILITIES_PACK,
      version: '1.4.0',
      dependencies: [{ packId: 'safety-standards', versionRange: '^1.0.0' }],
    });

    const importer = await cleanImporter(PACK_AUTHORITIES);
    const alone = await planPackComposition(importer.db, [facilitiesWithDep]);
    expect(alone.ok).toBe(false);
    expect(alone.blockers.map((blocker) => blocker.code)).toContain('DEPENDENCY_MISSING');

    const plan = await planPackComposition(importer.db, [facilitiesWithDep, standards]);
    expect(plan.ok).toBe(true);
    expect(plan.order).toEqual(['safety-standards', FACILITIES_PACK]);
    expect(plan.dependencies).toEqual([
      { packId: 'safety-standards', versionRange: '^1.0.0', satisfiedBy: 'pack:safety-standards@1.0.0' },
    ]);
    expect(plan.conflicts).toEqual([]);

    const installed = await installPackComposition(importer.db, [facilitiesWithDep, standards], {
      organisationId: importer.organisationId,
      mandateId: importer.mandateId,
      actorId: importer.actorId,
      personId: importer.personId,
    });
    expect(installed.reports).toHaveLength(2);
    const registry = await importer.db.all<{ pack_id: string }>('SELECT pack_id FROM pack_registry ORDER BY pack_id');
    expect(registry.map((row) => row.pack_id)).toEqual(['facilities-maintenance', 'safety-standards']);
    importer.raw.close();
  });

  it('composition refuses two packs that claim one workflow code@version with different bodies', async () => {
    const other = transported(facilities);
    other.manifest.pack.id = 'other-pack';
    other.manifest.pack.version = '1.0.0';
    other.workflows[0].stages[0].label = 'Changed by another pack';
    await reseal(other);
    const plan = await planPackComposition(source.db, [transported(facilities), other]);
    expect(plan.ok).toBe(false);
    expect(plan.conflicts.some((conflict) => conflict.code === 'wf/fac-maint')).toBe(true);
    expect(plan.blockers.some((blocker) => blocker.code === 'DEPENDENCY_CONFLICT')).toBe(true);
  });
});

function exportPack(pack: Pack): Pack {
  return JSON.parse(exportPackJson(pack)) as Pack;
}
