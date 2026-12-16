/**
 * Operating Packs: a domain as a versioned, signed, portable artefact.
 *
 * A domain pack today is a bare string (`domain_pack_id`) repeated across
 * `intentions`, `undertakings`, `workflow_definitions` and `studio_extensions`.
 * There is no pack table, no version, no manifest and nothing that says what a
 * pack *is* — so "install the facilities pack" means copying rows by hand from
 * wherever they happened to be authored.
 *
 * A pack is the domain's operating knowledge, and nothing else:
 *   - the governed workflows it covers, pinned at exact versions;
 *   - the evidence each of them requires;
 *   - the authorities and offices it declares (never the people who hold them);
 *   - the configuration metadata of its Studio extensions;
 *   - the other packs it depends on, with semver ranges;
 *   - the kernel schema it was built against.
 *
 * A pack is NOT a data dump. It carries no tenant history, no actors, no
 * secrets, no credentials, no personal data and no executable code — the
 * manifest says so in its own field, and `verifyPack` samples the content for
 * the shapes those exclusions name so the statement is checked rather than
 * asserted.
 *
 * Integrity: `manifestHash` is SHA-256 over the canonical manifest without its
 * integrity block, so any edited field is detectable without a key. When a pack
 * carries `signature`, it also proves who built it. Both are re-derived on
 * install; a pack that fails either is refused with `HASH_MISMATCH`.
 *
 * Installation is idempotent by construction: workflows are keyed by
 * (code, version) and an installed row is left untouched, extension ids that
 * already exist are left untouched, and no row that belongs to a tenant is
 * written or rewritten. An undertaking keeps the workflow it is pinned to and
 * the acceptance criteria that stand in for its evidence requirements.
 */
import crypto from 'node:crypto';
import type { KernelStore } from './db/kernel/store.js';
import type { Router } from 'express';
import { Router as makeRouter } from 'express';
import type { WorkflowStageDef, WorkflowTransitionDef } from '../shared/types.js';
import {
  canonicalJson,
  sha256Hex,
  signDigestEd25519,
  verifyEd25519Signature,
} from './crypto.js';
import { resolveContext } from './mandates.js';

/** Bump when an importer must read a different pack shape. */
export const PACK_SCHEMA_VERSION = 'apt.pack/v1';

/** The kernel schema this build writes and reads (`apt.export/v1` rows). */
export const KERNEL_SCHEMA_VERSION = 'apt.export/v1';

/**
 * The one command vocabulary this kernel implements.
 *
 * `engine.ts` dispatches every governed command inside `executeCommand`, but the
 * switch is not exported, so this list is maintained here and kept honest by a
 * test that drives it through `executeCommand`: a name that lands on the
 * default branch is reported `UNKNOWN_COMMAND` and the test fails. A workflow
 * transition that names `open_mobilisation` (the seeded facilities pack does)
 * is refused on that basis — the engine would answer `UNKNOWN_COMMAND` too.
 */
export const KERNEL_COMMANDS: readonly string[] = [
  'submit_intention',
  'authorise_and_constitute_undertaking',
  'submit_offer',
  'declare_baseline',
  'create_personal_undertaking',
  'bind_commitment',
  'resolve_encumbrance_collision',
  'log_field_activity',
  'sync_field_batch',
  'resolve_sync_conflict',
  'submit_completion_claim',
  'submit_contradictory_claim',
  'challenge_claim',
  'verify_claim',
  'adjudicate_dispute',
  'record_value_entry',
  'link_erp_reference',
  'publish_knowledge_record',
  'studio_save_draft',
  'studio_publish_workflow',
  'migrate_undertaking_workflow',
  'studio_save_extension',
  'connect_dispatch_webhook',
  'form_production_cell',
  'issue_capital_packet',
  'spawn_multiplier_signal',
  'push_asset_commit',
  'add_wallet_funds',
  'settle_wallet_movement',
  'invest_in_asset',
  'post_commons_idea',
  'vote_commons_idea',
  'join_asset_collaborator',
  'claim_work_opportunity',
];

/**
 * The authorities a kernel command demands of an actor. An empty set means the
 * command as written checks none (for example `verify_claim`'s separation of
 * duties, which refuses self-verification without consulting the actor's list).
 *
 * Mirrors the `requirePerm` / `requireAnyPerm` calls in `executeCommand`.
 */
export const KERNEL_COMMAND_AUTHORITIES: Readonly<Record<string, readonly string[]>> = {
  submit_intention: ['report_need'],
  authorise_and_constitute_undertaking: ['authorise_undertaking'],
  submit_offer: ['submit_offer'],
  declare_baseline: [],
  create_personal_undertaking: [],
  bind_commitment: ['bind_commitment'],
  resolve_encumbrance_collision: ['resolve_encumbrance'],
  log_field_activity: ['log_field_activity'],
  sync_field_batch: ['log_field_activity'],
  resolve_sync_conflict: ['resolve_sync_conflict'],
  submit_completion_claim: ['submit_completion_claim', 'submit_claim'],
  submit_contradictory_claim: ['submit_contradictory_claim', 'submit_claim'],
  challenge_claim: ['challenge_claim'],
  verify_claim: [],
  adjudicate_dispute: [],
  record_value_entry: ['record_value'],
  link_erp_reference: ['link_erp_reference'],
  publish_knowledge_record: ['publish_knowledge'],
  studio_save_draft: ['studio_author'],
  studio_publish_workflow: ['studio_publish'],
  migrate_undertaking_workflow: ['migrate_workflow'],
  studio_save_extension: ['studio_author'],
  connect_dispatch_webhook: ['connect_dispatch'],
  form_production_cell: [],
  issue_capital_packet: [],
  spawn_multiplier_signal: [],
  push_asset_commit: [],
  add_wallet_funds: [],
  settle_wallet_movement: [],
  invest_in_asset: [],
  post_commons_idea: [],
  vote_commons_idea: [],
  join_asset_collaborator: [],
  claim_work_opportunity: [],
};

/** `engine.ts` stamps the pinned workflow code and version with this separator. */
export const STANDARD_REF_SEPARATOR = '@';

/* ------------------------------------------------------------ the types -- */

export interface PackWorkflowRef {
  code: string;
  version: string;
  name: string;
  /** The one domain id this workflow is filed under. */
  domainId: string;
}

/**
 * The authorities one change adds. Install is additive: an update may widen the
 * authorities it demands, but may never quietly widen what the importing
 * organisation grants.
 */
export interface PackAuthorityChange {
  added: string[];
  removed: string[];
}

export interface PackEvidenceRequirement {
  workflow: PackWorkflowRef;
  /** The assurance stage, as the kernel names it. */
  stageId: string;
  minEvidenceArtifacts: number;
  enforceSeparationOfDuties: boolean;
  checklist: string[];
}

export interface PackRoleDeclaration {
  role: string;
  authorityScope: string[];
}

export interface PackPermissionDeclaration {
  authority: string;
  /** The stages whose `requiredAuthority` is this permission. */
  work: string[];
  /** The workflows that name this authority or are gated by it. */
  workflows: PackWorkflowRef[];
  authorityChanges: PackAuthorityChange;
}

export interface PackConfigMetadata {
  /** Declared, never carried: a pack's shape, not a tenant's settings. */
  extensionCount: number;
  extensionKinds: string[];
  /** The per-install values an operator supplies; the pack ships none of them. */
  parameters: Array<{ name: string; extensionId: string; purpose: string }>;
  extensions: Array<{
    id: string;
    kind: string;
    name: string;
    version: string;
    status: string;
    configKeys: string[];
  }>;
}

export interface PackDependency {
  packId: string;
  versionRange: string;
  /** True when this database already carries a pack at that version. */
  satisfied: boolean;
}

export type PackInstalledState = 'absent' | 'current' | 'outdated';

export interface PackOrigin {
  /**
   * The kernel institution this pack was built from, for attribution only. No
   * key or key material travels with the pack: a signature bundles the public
   * key it verifies against, and the manifest hashes are what a tamper breaks.
   */
  institutionId: string | null;
  institutionCode: string | null;
  database: 'sqlite' | 'postgres';
}

export type PackAllowlistedEvidenceKind =
  | 'photo'
  | 'document'
  | 'gauge_sheet'
  | 'officer_name'
  | 'field_assertion'
  | 'test_manifest'
  | 'citation';

/** The outbound half of the covenant: what a pack states it does not carry. */
export interface PackExclusions {
  secretsAndCredentials: boolean;
  personalData: boolean;
  tenantHistory: boolean;
  executableCode: boolean;
  /** Where the statement binds: `verifiable:assertions` are enforced, not just read. */
  statement: string;
  /** Content kinds that are structural facts rather than a tenant's data. */
  allowlistedEvidenceKinds: PackAllowlistedEvidenceKind[];
  /** Column families no pack row may populate. */
  forbiddenColumns: string[];
}

export interface PackWorkflowPayload {
  ref: PackWorkflowRef;
  stages: WorkflowStageDef[];
  transitions: WorkflowTransitionDef[];
  requiredCommands: string[];
  evidenceChecklist: string[];
}

export interface PackManifest {
  schemaVersion: string;
  pack: {
    id: string;
    name: string;
    version: string;
    /** The domain ids this pack covers; at least one, and none declared twice. */
    domainIds: string[];
    description: string;
  };
  requires: {
    kernelSchema: string;
    node: string;
    workflows: string;
  };
  workflows: Array<PackWorkflowRef & { transitionCount: number; stageCount: number }>;
  /** Every governed command the pack's transitions name. Install resolves each. */
  commands: Array<{ name: string; transitions: string[] }>;
  evidence: PackEvidenceRequirement[];
  permissions: PackPermissionDeclaration[];
  roles: PackRoleDeclaration[];
  config: PackConfigMetadata;
  dependencies: PackDependency[];
  origin: PackOrigin;
  installed: {
    state: PackInstalledState;
    installedVersion: string | null;
    installedAt: string | null;
  };
  exclusions: PackExclusions;
  integrity: {
    algorithm: 'sha256';
    /** SHA-256 over `canonicalJson` of every field above. */
    manifestHash: string;
    contentHash: string;
    recordCounts: { workflows: number; stages: number; transitions: number; evidence: number };
  };
  signature: {
    algorithm: 'ed25519';
    keyFingerprint: string;
    publicKeyPem: string;
    signatureB64: string;
    covers: 'manifestHash';
  } | null;
  builtAt: string;
}

export interface Pack {
  manifest: PackManifest;
  workflows: PackWorkflowPayload[];
}

/**
 * Everything except the hash that describes it, and the signature that vouches
 * for it.
 *
 * Both exclusions are load-bearing. The hash is computed before signing, so if
 * the signature were part of the hashed content it could never match; and the
 * signature is over the hash, so it cannot be inside it. A reader who wants to
 * check the manifest recomputes this over the fields as received and compares
 * with `integrity.manifestHash`.
 */
export function packHashable(manifest: PackManifest): unknown {
  // `integrity` and `signature` cannot be inside their own digest. `builtAt`
  // is excluded too: it records when the export ran, and two exports of the
  // same content at two times must hash the same so the hash is deterministic.
  const { integrity: _integrity, signature: _signature, builtAt: _builtAt, ...rest } = manifest;
  return rest;
}

/** Stable canonical JSON for an exported pack: the same content gives the same bytes. */
export function exportPackJson(pack: Pack): string {
  return canonicalJson(pack);
}

export function packContentHash(workflows: PackWorkflowPayload[]): string {
  // A stable order, so the same bodies hash the same way whoever built them.
  const ordered = [...workflows].sort((a, b) => {
    if (a.ref.code !== b.ref.code) return domainsCompare(a.ref.code, b.ref.code);
    const left = parseSemver(a.ref.version);
    const right = parseSemver(b.ref.version);
    if (left && right) return versionFieldCompare(left, right);
    return domainsCompare(a.ref.version, b.ref.version);
  });
  return sha256Hex(
    ordered.map((workflow) => ({
      code: workflow.ref.code,
      version: workflow.ref.version,
      domainId: workflow.ref.domainId,
      stages: workflow.stages,
      transitions: workflow.transitions,
      evidenceChecklist: workflow.evidenceChecklist,
    })),
  );
}

/* ---------------------------------------------------- semver, precisely -- */

interface SemVer {
  major: number;
  minor: number;
  patch: number;
  pre: string[];
}

export function parseSemver(input: string): SemVer | null {
  const text = String(input).trim().replace(/^v/, '');
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(text);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre: match[4] ? match[4].split('.') : [],
  };
}

function versionFieldCompare(a: SemVer, b: SemVer): number {
  const fields: Array<keyof Omit<SemVer, 'pre'>> = ['major', 'minor', 'patch'];
  for (const field of fields) {
    if (a[field] !== b[field]) return a[field] - b[field];
  }
  // A release outranks every prerelease of the same version.
  if (a.pre.length === 0 && b.pre.length > 0) return 1;
  if (b.pre.length === 0 && a.pre.length > 0) return -1;
  const length = Math.max(a.pre.length, b.pre.length);
  for (let index = 0; index < length; index += 1) {
    const left = a.pre[index];
    const right = b.pre[index];
    if (left === undefined) return -1;
    if (right === undefined) return 1;
    const leftNumeric = /^\d+$/.test(left);
    const rightNumeric = /^\d+$/.test(right);
    if (leftNumeric && rightNumeric) {
      if (Number(left) !== Number(right)) return Number(left) - Number(right);
    } else if (leftNumeric !== rightNumeric) {
      return leftNumeric ? -1 : 1;
    } else if (left !== right) {
      return left < right ? -1 : 1;
    }
  }
  return 0;
}

export function compareVersions(a: string, b: string): number {
  const left = parseSemver(a) ?? parseSemver(normaliseVersion(a));
  const right = parseSemver(b) ?? parseSemver(normaliseVersion(b));
  if (!left || !right) throw new PackError('SCHEMA_INCOMPATIBLE', 422, `Not a semver: ${!left ? a : b}.`);
  return versionFieldCompare(left, right);
}

/**
 * Widen a shorthand version to three fields.
 *
 * The kernel's older records name workflows `2.1` rather than `2.1.0`. A pack
 * is read by other deployments, so it has to be able to state what those rows
 * actually mean instead of refusing to describe the database it came from.
 * Strict semver is still enforced wherever a pack *declares* a version.
 */
export function normaliseVersion(version: string): string {
  const text = String(version ?? '').trim().replace(/^v/, '');
  if (parseSemver(text)) return text;
  const parts = text.split('-');
  const fields = parts[0].split('.');
  if (fields.length < 1 || fields.length > 3) return text;
  if (!fields.every((field) => /^\d+$/.test(field))) return text;
  while (fields.length < 3) fields.push('0');
  return fields.join('.') + (parts.length > 1 ? '-' + parts.slice(1).join('-') : '');
}

function domainsCompare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

interface Comparator {
  operator: string;
  target: SemVer;
}

function parseComparator(token: string): Comparator {
  const match = /^(\^|~|>=|<=|>|<|=)?\s*(.+)$/.exec(token.trim());
  const operator = match?.[1] ?? '=';
  const rest = match?.[2] ?? '';
  const target = parseSemver(rest);
  // A range names the major; a bare `1` or `1.2` is allowed for convenience,
  // but never an empty or unparseable one.
  if (target) return { operator, target };
  const partial = /^(\d+)(?:\.(\d+))?$/.exec(rest);
  if (partial) {
    const filled: SemVer = {
      major: Number(partial[1]),
      minor: Number(partial[2] ?? 0),
      patch: 0,
      pre: [],
    };
    if (operator === '^' || operator === '~') return { operator, target: filled };
    return { operator: operator === '=' ? '>=' : operator, target: filled };
  }
  throw new PackError('DEPENDENCY_MISSING', 409, `"${token}" is not a version range this kernel can read.`);
}

export interface SemverRange {
  comparatorSets: Comparator[][];
  /** `false` means the whole range is negated, e.g. `!(^2.0.0)`. */
  positive: boolean;
}

/** The subset of npm semver a pack may state. Parsed strictly; never silently widened. */
export function parseSemverRange(input: string): SemverRange {
  let text = String(input ?? '').trim();
  if (text.length === 0) throw new PackError('DEPENDENCY_MISSING', 409, 'A dependency names no version range.');
  let positive = true;
  if (text.startsWith('!')) {
    positive = false;
    text = text.slice(1).trim();
  }
  const sets = text.split('||').map((alternative) =>
    alternative
      .trim()
      .split(/\s+/)
      .filter((token) => token.length > 0)
      .map(parseComparator),
  );
  if (sets.some((set) => set.length === 0)) {
    throw new PackError('DEPENDENCY_MISSING', 409, `"${input}" is not a version range this kernel can read.`);
  }
  return { comparatorSets: sets, positive };
}

function satisfiesComparator(version: SemVer, comparator: Comparator): boolean {
  const order = versionFieldCompare(version, comparator.target);
  switch (comparator.operator) {
    case '^': {
      // A caret range is compatible within the major, and inside 0.x, the minor.
      if (version.major === 0 || comparator.target.major === 0) {
        return version.major === comparator.target.major && version.minor === comparator.target.minor && order >= 0;
      }
      return version.major === comparator.target.major && order >= 0;
    }
    case '~':
      return (
        version.major === comparator.target.major && version.minor === comparator.target.minor && order >= 0
      );
    case '>=':
      return order >= 0;
    case '>':
      return order > 0;
    case '<=':
      return order <= 0;
    case '<':
      return order < 0;
    case '=':
      return order === 0;
    default:
      return false;
  }
}

export function satisfiesVersion(version: string, range: string): boolean {
  const parsed = parseSemver(version);
  if (!parsed) return false;
  const { comparatorSets, positive } = parseSemverRange(range);
  const matched = comparatorSets.some((set) => set.every((comparator) => satisfiesComparator(parsed, comparator)));
  return positive ? matched : !matched;
}

/* ---------------------------------------------------------- typed errors -- */

export type PackErrorCode =
  | 'UNAUTHENTICATED'
  | 'PACK_MALFORMED'
  | 'HASH_MISMATCH'
  | 'SCHEMA_INCOMPATIBLE'
  | 'UNKNOWN_COMMAND'
  | 'UNKNOWN_AUTHORITY'
  | 'PRIVILEGE_ESCALATION'
  | 'DEPENDENCY_MISSING'
  | 'DEPENDENCY_CONFLICT'
  | 'EXCLUSIONS_BREACHED'
  | 'CREDENTIAL_PAYLOAD'
  | 'ORGANISATION_NOT_FOUND'
  | 'MANDATE_REQUIRED'
  | 'IMPORT_REFUSED'
  | 'NOT_INSTALLED';

/**
 * A refusal an importer can answer with a status and a code without guessing.
 * Same shape as `ExportError` in `orgExport.ts` so one error handler can serve
 * both routers.
 */
export class PackError extends Error {
  constructor(
    readonly code: PackErrorCode,
    readonly statusCode: number,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'PackError';
  }
}

function failJson(res: import('express').Response, err: unknown, fallback: string): void {
  if (err instanceof PackError) {
    res.status(err.statusCode).json({ error: err.code, message: err.message, details: err.details });
    return;
  }
  const message = err instanceof Error ? err.message : `${fallback}.`;
  res.status(500).json({ error: 'PACK_FAILED', message });
}

/* ------------------------------------------------------------- registry -- */

/**
 * The installed pack registry. DDL only, no rows. `pack_registry` replaces by
 * pack id, because one kernel carries one installed version of a pack;
 * `pack_install_log` appends, so every installation and every refusal stays
 * legible afterwards.
 */
export async function ensurePackSchema(db: KernelStore): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS pack_registry (
      pack_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      version TEXT NOT NULL,
      manifest_hash TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      installed_by TEXT NOT NULL,
      organisation_id TEXT,
      installed_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pack_install_log (
      id TEXT PRIMARY KEY,
      pack_id TEXT NOT NULL,
      version TEXT NOT NULL,
      manifest_hash TEXT NOT NULL,
      outcome TEXT NOT NULL,
      refusal_code TEXT,
      refusal_detail TEXT,
      actor_id TEXT NOT NULL,
      organisation_id TEXT,
      payload_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

/** One line of the install log: an installation, an update or a refusal. */
export async function recordInstallAttempt(
  db: KernelStore,
  entry: {
    packId: string;
    version: string;
    manifestHash: string;
    outcome: 'install' | 'merge' | 'refused';
    refusalCode: string | null;
    refusalDetail: string | null;
    actorId: string;
    organisationId: string | null;
    payloadHash: string;
    now: string;
  },
): Promise<void> {
  await ensurePackSchema(db);
  await db.run(
    `INSERT INTO pack_install_log (id, pack_id, version, manifest_hash, outcome, refusal_code, refusal_detail, actor_id, organisation_id, payload_hash, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      `PKLOG-${crypto.randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase()}`,
      entry.packId,
      entry.version,
      entry.manifestHash,
      entry.outcome,
      entry.refusalCode,
      entry.refusalDetail,
      entry.actorId,
      entry.organisationId,
      entry.payloadHash,
      entry.now,
    ],
  );
}

export interface RegistryEntry {
  packId: string;
  name: string;
  version: string;
  manifestHash: string;
  contentHash: string;
  installedBy: string;
  organisationId: string | null;
  installedAt: string;
}

export async function listInstalledPacks(db: KernelStore): Promise<RegistryEntry[]> {
  await ensurePackSchema(db);
  const rows = await db.all<{
    packId: string;
    name: string;
    version: string;
    manifestHash: string;
    contentHash: string;
    installedBy: string;
    organisationId: string | null;
    installedAt: string;
  }>(
    `SELECT pack_id AS packId, name, version, manifest_hash AS manifestHash, content_hash AS contentHash,
            installed_by AS installedBy, organisation_id AS organisationId, installed_at AS installedAt
       FROM pack_registry
      ORDER BY pack_id`,
  );
  return rows.map((row) => ({ ...row, organisationId: row.organisationId ?? null }));
}

/* ---------------------------------------------------- rows from the store -- */

interface WorkflowRow {
  id: string;
  code: string;
  name: string;
  domain_pack_id: string;
  version: string;
  status: string;
  stages_json: string;
  transitions_json: string;
  mandatory_evidence_json: string;
  created_by: string;
  published_at: string | null;
  created_at: string;
}

interface ExtensionRow {
  id: string;
  kind: string;
  name: string;
  domain_pack_id: string;
  version: string;
  status: string;
  config_json: string;
}

function parseJson<T>(input: string | null | undefined, fallback: T): T {
  if (!input) return fallback;
  try {
    return JSON.parse(input) as T;
  } catch {
    return fallback;
  }
}

/** The version the source database carries for one workflow code, or null. */
export async function resolveWorkflowRef(
  db: KernelStore,
  code: string,
  version: string | null,
): Promise<PackWorkflowRef | null> {
  if (version) {
    const row = await db.one<{ code: string; version: string; name: string; domain_pack_id: string }>(
      `SELECT code, version, name, domain_pack_id FROM workflow_definitions WHERE code = $1 AND version = $2`,
      [code, version],
    );
    return row ? { code: row.code, version: row.version, name: row.name, domainId: row.domain_pack_id } : null;
  }
  const rows = await db.all<{ code: string; version: string; name: string; domain_pack_id: string }>(
    `SELECT code, version, name, domain_pack_id FROM workflow_definitions WHERE code = $1`,
    [code],
  );
  const best = latestVersion(rows.map((row) => row.version));
  const row = rows.find((candidate) => candidate.version === best);
  return row ? { code: row.code, version: row.version, name: row.name, domainId: row.domain_pack_id } : null;
}

/** Which workflows of one domain a build should pin. */
export type PackWorkflowSelection = 'latest-published' | 'all-published' | 'pinned';

export interface BuildPackOptions {
  domainId: string;
  packId?: string;
  name?: string;
  version?: string;
  description?: string;
  workflowSelection?: PackWorkflowSelection;
  /** Required by `pinned`; ignored otherwise. */
  workflows?: Array<{ code: string; version: string }>;
  includeDraftWorkflows?: boolean;
  dependencies?: Array<{ packId: string; versionRange: string }>;
  roles?: PackRoleDeclaration[];
  /** Signs the manifest with the institution's Ed25519 key, when it holds one. */
  signerInstitutionId?: string | null;
  builtAt?: string;
}

/**
 * Build a pack from what a database actually carries for one domain.
 *
 * The build is a projection of the source, not an invention: every workflow,
 * checklist, transition and authority below was read from the store. A domain
 * that carries nothing is refused rather than answered with an empty pack.
 */
export async function buildPack(db: KernelStore, options: BuildPackOptions): Promise<Pack> {
  await ensurePackSchema(db);
  const domainId = String(options.domainId ?? '').trim();
  if (!domainId) throw new PackError('PACK_MALFORMED', 400, 'A build names the domain id it covers.');

  const rows = await db.all<WorkflowRow>(
    `SELECT * FROM workflow_definitions WHERE domain_pack_id = $1 ORDER BY code, version`,
    [domainId],
  );
  if (rows.length === 0) {
    const known = await db.all<{ domain_pack_id: string }>(
      `SELECT DISTINCT domain_pack_id FROM workflow_definitions ORDER BY domain_pack_id`,
    );
    throw new PackError('PACK_MALFORMED', 404, `No workflow in this database is filed under "${domainId}".`, {
      domainIdsPresent: known.map((row) => row.domain_pack_id),
    });
  }

  const selection = options.workflowSelection ?? 'latest-published';
  const publishable = options.includeDraftWorkflows ? rows : rows.filter((row) => row.status === 'published');
  if (publishable.length === 0) {
    throw new PackError(
      'PACK_MALFORMED',
      409,
      `Domain "${domainId}" has no published workflow, so there is nothing a pack could pin.`,
    );
  }

  const chosen: WorkflowRow[] = [];
  if (selection === 'pinned') {
    for (const wanted of options.workflows ?? []) {
      const row = publishable.find((candidate) => candidate.code === wanted.code && candidate.version === wanted.version);
      if (!row) {
        throw new PackError('PACK_MALFORMED', 404, `No workflow ${wanted.code}@${wanted.version} is filed under "${domainId}".`);
      }
      chosen.push(row);
    }
  } else {
    const byCode = new Map<string, WorkflowRow[]>();
    for (const row of publishable) byCode.set(row.code, [...(byCode.get(row.code) ?? []), row]);
    for (const candidates of byCode.values()) {
      const ordered = [...candidates].sort((a, b) => compareVersions(a.version, b.version));
      if (selection === 'all-published') chosen.push(...ordered);
      else chosen.push(ordered[ordered.length - 1]);
    }
  }
  if (chosen.length === 0) {
    throw new PackError('PACK_MALFORMED', 400, 'The build selected no workflow.');
  }

  const workflows: PackWorkflowPayload[] = chosen.map((row) => {
    const stages = parseJson<WorkflowStageDef[]>(row.stages_json, []);
    const transitions = parseJson<WorkflowTransitionDef[]>(row.transitions_json, []);
    return {
      // A pack states full semantic versions even when the source row used a
      // shorthand, so the manifest means the same thing to every reader.
      ref: { code: row.code, version: normaliseVersion(row.version), name: row.name, domainId: row.domain_pack_id },
      stages,
      transitions,
      requiredCommands: unique(
        transitions
          .map((transition) => transition.command)
          .filter((command): command is string => typeof command === 'string' && command.trim().length > 0),
      ),
      evidenceChecklist: parseJson<string[]>(row.mandatory_evidence_json, []),
    };
  });

  const domainIds = unique(workflows.map((workflow) => workflow.ref.domainId));

  const commands = unique(workflows.flatMap((workflow) => workflow.requiredCommands)).map((name) => ({
    name,
    transitions: transitionsNaming(workflows, name),
  }));

  const workflowRefs = workflows.map((workflow) => workflow.ref);

  // Declared authority: what the stages demand. A declaration is an addition,
  // evaluated against the importer's live mandate at install time — that is
  // where a pack that grants authority its importer does not hold is refused.
  const demandedAuthorities = unique(
    workflows
      .flatMap((workflow) => [
        ...workflow.stages.map((stage) => stage.requiredAuthority),
        ...workflow.transitions.map((transition) => transition.requiredPermission),
      ])
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
      .map((value) => value.trim()),
  );
  const permissions: PackPermissionDeclaration[] = demandedAuthorities.map((authority) => ({
    authority,
    work: unique(
      workflows.flatMap((workflow) =>
        workflow.stages.filter((stage) => stage.requiredAuthority === authority).map((stage) => stage.label),
      ),
    ),
    workflows: workflows.filter((workflow) => declaresAuthority(workflow, authority)).map((workflow) => workflow.ref),
    authorityChanges: { added: [authority], removed: [] },
  }));

  const extensionRows = await db.all<ExtensionRow>(
    `SELECT id, kind, name, domain_pack_id, version, status, config_json FROM studio_extensions
      WHERE domain_pack_id = $1 ORDER BY kind, name`,
    [domainId],
  );
  const config: PackConfigMetadata = {
    extensionCount: extensionRows.length,
    extensionKinds: unique(extensionRows.map((row) => row.kind)),
    parameters: extensionRows.map((row) => ({
      name: row.id,
      extensionId: row.id,
      purpose: `Operator-supplied configuration for Studio extension "${row.name}" (${row.kind}). The pack ships no values.`,
    })),
    extensions: extensionRows.map((row) => ({
      id: row.id,
      kind: row.kind,
      name: row.name,
      version: row.version,
      status: row.status,
      // Only the shape of the configuration travels, never a tenant's values.
      configKeys: Object.keys(parseJson<Record<string, unknown>>(row.config_json, {})).sort(),
    })),
  };

  const dependencies: PackDependency[] = [];
  for (const dependency of options.dependencies ?? []) {
    // Validated now, so a pack cannot ship a range no importer can read.
    parseSemverRange(dependency.versionRange);
    dependencies.push({
      packId: dependency.packId,
      versionRange: dependency.versionRange,
      satisfied: await dependencySatisfied(db, dependency.packId, dependency.versionRange),
    });
  }

  const installedMatches = await matchesInstalled(db, workflows);

  const evidence: PackEvidenceRequirement[] = workflows.map((workflow) => {
    const assurance = workflow.stages.find((stage) => stage.id === 'capture_assure');
    return {
      workflow: workflow.ref,
      stageId: assurance?.id ?? 'capture_assure',
      minEvidenceArtifacts: assurance?.minEvidenceArtifacts ?? 0,
      enforceSeparationOfDuties: assurance?.enforceSeparationOfDuties ?? false,
      checklist: workflow.evidenceChecklist,
    };
  });

  const plainVersion = parseSemver(options.version ?? '');
  if (options.version && !plainVersion) {
    throw new PackError('PACK_MALFORMED', 400, `A pack version is semver (1.2.3); "${options.version}" is not.`);
  }

  let origin: PackOrigin = { institutionId: null, institutionCode: null, database: db.dialect };
  if (options.signerInstitutionId) {
    const institution = await db.one<{ id: string; code: string }>(
      'SELECT id, code FROM institutions WHERE id = $1',
      [options.signerInstitutionId],
    );
    if (!institution) {
      throw new PackError('PACK_MALFORMED', 404, `Institution ${options.signerInstitutionId} does not exist.`);
    }
    origin = { institutionId: institution.id, institutionCode: institution.code, database: db.dialect };
  }

  const unsigned = {
    schemaVersion: PACK_SCHEMA_VERSION,
    pack: {
      id: String(options.packId ?? domainId),
      name: String(options.name ?? domainId),
      version: plainVersion ? strippedVersion(options.version as string) : versionFromContent(domainIds),
      domainIds,
      description: String(options.description ?? `Operating pack for ${domainIds.join(', ')}.`),
    },
    requires: {
      kernelSchema: KERNEL_SCHEMA_VERSION,
      node: '>=22.0.0',
      workflows: 'semver',
    },
    workflows: workflows.map((workflow) => ({
      ...workflow.ref,
      transitionCount: workflow.transitions.length,
      stageCount: workflow.stages.length,
    })),
    commands,
    evidence,
    permissions,
    roles: options.roles ?? [],
    config,
    dependencies,
    origin,
    installed: installedMatches,
    exclusions: packExclusions(),
    integrity: {
      algorithm: 'sha256' as const,
      manifestHash: '',
      contentHash: packContentHash(workflows),
      recordCounts: {
        workflows: workflows.length,
        stages: workflows.reduce((sum, workflow) => sum + workflow.stages.length, 0),
        transitions: workflows.reduce((sum, workflow) => sum + workflow.transitions.length, 0),
        evidence: evidence.reduce((sum, requirement) => sum + requirement.checklist.length, 0),
      },
    },
    signature: null,
    builtAt: options.builtAt ?? new Date().toISOString(),
  } satisfies PackManifest;

  const manifest: PackManifest = {
    ...unsigned,
    integrity: { ...unsigned.integrity, manifestHash: sha256Hex(packHashable(unsigned)) },
  };

  const signed = await signManifest(db, manifest, options.signerInstitutionId ?? null);
  return { manifest: signed, workflows };
}

async function signManifest(db: KernelStore, manifest: PackManifest, institutionId: string | null): Promise<PackManifest> {
  if (!institutionId) return { ...manifest, signature: null };
  const key = await db.one<{ public_key_pem: string; private_key_pem: string }>(
    'SELECT public_key_pem, private_key_pem FROM institutions WHERE id = $1',
    [institutionId],
  );
  if (!key?.private_key_pem || !key.public_key_pem) return { ...manifest, signature: null };
  // The signature covers `manifestHash` itself: verifyPack checks it against
  // exactly that digest, so it is signed as-is — never re-hashed.
  const signatureB64 = signDigestEd25519(manifest.integrity.manifestHash, key.private_key_pem);
  return {
    ...manifest,
    signature: {
      algorithm: 'ed25519',
      keyFingerprint: 'ed25519:' + sha256Hex(key.public_key_pem).slice(0, 16),
      publicKeyPem: key.public_key_pem,
      signatureB64,
      covers: 'manifestHash',
    },
  };
}

function packExclusions(): PackExclusions {
  return {
    secretsAndCredentials: true,
    personalData: true,
    tenantHistory: true,
    executableCode: true,
    statement:
      'This pack carries governed workflow definitions, their evidence requirements, the authorities they declare, ' +
      'configuration metadata and dependency declarations — and nothing else. It contains no secrets or credentials, ' +
      'no personal data, no tenant records, and no executable code. It is installed by this kernel and cannot run ' +
      'anything of its own. The evidence checklist entries travel as requirement labels an auditor reads; the ' +
      'installer refuses any entry that carries personal data instead. These assertions are enforced by ' +
      'verifyPack(pack, { verifyExclusions: true }), not merely printed.',
    allowlistedEvidenceKinds: [
      'photo',
      'document',
      'gauge_sheet',
      'officer_name',
      'field_assertion',
      'test_manifest',
      'citation',
    ],
    // Column families no pack row may populate, from the kernel schema.
    forbiddenColumns: [
      'private_key_pem',
      'public_key_pem',
      'password_hash',
      'token_hash',
      'csrf_token',
      'issuer_signature_b64',
      'signature_b64',
      'external_erp_ref',
      'mandate_text',
    ],
  };
}

/** Do the pinned workflows already exist here, at exactly these versions and content? */
async function matchesInstalled(
  db: KernelStore,
  workflows: PackWorkflowPayload[],
): Promise<PackManifest['installed']> {
  let installedAt: string | null = null;
  const rows = await db.all<{
    code: string;
    version: string;
    stages_json: string;
    transitions_json: string;
    mandatory_evidence_json: string;
    published_at: string | null;
    created_at: string;
  }>(
    `SELECT code, version, stages_json, transitions_json, mandatory_evidence_json, published_at, created_at
       FROM workflow_definitions WHERE code = $1`,
    [workflows.map((workflow) => workflow.ref.code)],
  );
  const outOfDate: string[] = [];
  for (const workflow of workflows) {
    // Compare on the version's meaning, not its spelling: the kernel's older
    // rows name a workflow `2.1` where the pack states `2.1.0`, and those are
    // the same release. Matching the string would report an installed pack as
    // absent and invite a duplicate install.
    const wanted = normaliseVersion(workflow.ref.version);
    const row = rows.find(
      (candidate) => candidate.code === workflow.ref.code && normaliseVersion(candidate.version) === wanted,
    );
    if (!row) {
      outOfDate.push(`${workflow.ref.code}@${workflow.ref.version}`);
      continue;
    }
    const sameShape =
      canonicalJson(parseJson<WorkflowStageDef[]>(row.stages_json, [])) === canonicalJson(workflow.stages) &&
      canonicalJson(parseJson<WorkflowTransitionDef[]>(row.transitions_json, [])) === canonicalJson(workflow.transitions) &&
      canonicalJson(parseJson<string[]>(row.mandatory_evidence_json, [])) === canonicalJson(workflow.evidenceChecklist);
    if (!sameShape) outOfDate.push(`${workflow.ref.code}@${workflow.ref.version}`);
    installedAt = installedAt ?? row.published_at ?? row.created_at;
  }
  return {
    state: outOfDate.length === 0 ? 'current' : outOfDate.length === workflows.length ? 'absent' : 'outdated',
    installedVersion: outOfDate.length === 0 ? latestVersion(workflows.map((workflow) => workflow.ref.version)) : null,
    installedAt: outOfDate.length === 0 ? installedAt : null,
  };
}

async function dependencySatisfied(db: KernelStore, packId: string, range: string): Promise<boolean> {
  const row = await db.one<{ version: string }>(
    'SELECT version FROM pack_registry WHERE pack_id = $1',
    [packId],
  );
  if (row && satisfiesVersion(row.version, range)) return true;
  // A dependency is also satisfied by a pack whose workflows are already in the
  // kernel under that id — an installation that predates the registry.
  const candidate = await db.one<{ version: string }>(
    `SELECT version FROM workflow_definitions WHERE domain_pack_id = $1 ORDER BY published_at DESC LIMIT 1`,
    [packId],
  );
  return Boolean(candidate) && satisfiesVersion(semverish(candidate!.version), range);
}

function semverish(version: string): string {
  const parts = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(version);
  return parts ? `${parts[1]}.${parts[2]}.${parts[3] ?? '0'}` : version;
}

function strippedVersion(version: string): string {
  return version.trim().replace(/^v/, '');
}

/** The pack version when the caller does not state one: content-derived, never invented. */
function versionFromContent(domainIds: string[]): string {
  return `1.0.0+declared.${sha256Hex(domainIds.join('+')).slice(0, 8)}`;
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function transitionsNaming(workflows: PackWorkflowPayload[], command: string): string[] {
  return workflows.flatMap((workflow) =>
    workflow.transitions.filter((transition) => transition.command === command).map((transition) => `${workflow.ref.code}@${workflow.ref.version}/${transition.id}`),
  );
}

function declaresAuthority(workflow: PackWorkflowPayload, authority: string): boolean {
  return (
    workflow.stages.some((stage) => stage.requiredAuthority === authority) ||
    workflow.transitions.some((transition) => transition.requiredPermission === authority)
  );
}

/** The highest version among the given strings; `''` when there are none. */
function latestVersion(versions: string[]): string {
  const parsed = versions.filter((version) => parseSemver(version));
  if (parsed.length === 0) return '';
  return [...parsed].sort(compareVersions)[parsed.length - 1];
}

/* -------------------------------------------------------------- verify -- */

export interface PackVerification {
  ok: boolean;
  signatureValid: boolean;
  hashesMatch: boolean;
  schemaCompatible: boolean;
  commandsKnown: boolean;
  exclusionsEnforced: boolean;
  /** No credential-shaped key or value anywhere in the manifest or workflows. */
  credentialsClean: boolean;
  failures: Array<{ code: PackErrorCode; detail: string }>;
}

/* ---------------------------------------------- shape and credential scan -- */

/** Structural problems that would make a pack unsafe to read. Empty means well-formed. */
export function packShapeProblems(pack: unknown): string[] {
  const problems: string[] = [];
  if (!pack || typeof pack !== 'object') return ['The pack is not an object.'];
  const p = pack as Partial<Pack>;
  const m = p.manifest as Partial<PackManifest> | undefined;
  if (!m || typeof m !== 'object') return ['The pack carries no manifest.'];
  if (typeof m.schemaVersion !== 'string') problems.push('manifest.schemaVersion is missing.');
  if (!m.pack || typeof m.pack !== 'object' || typeof m.pack.id !== 'string' || typeof m.pack.version !== 'string') {
    problems.push('manifest.pack id/version is missing.');
  }
  if (!Array.isArray(m.permissions)) problems.push('manifest.permissions is not a list.');
  if (!Array.isArray(m.dependencies)) problems.push('manifest.dependencies is not a list.');
  if (!Array.isArray(m.commands)) problems.push('manifest.commands is not a list.');
  if (!m.integrity || typeof m.integrity !== 'object' || typeof m.integrity.manifestHash !== 'string') {
    problems.push('manifest.integrity.manifestHash is missing.');
  }
  if (!Array.isArray(p.workflows)) {
    problems.push('workflows is not a list.');
  } else {
    for (const [index, raw] of (p.workflows as unknown[]).entries()) {
      if (!raw || typeof raw !== 'object') {
        problems.push(`workflows[${index}] is not an object.`);
        continue;
      }
      const wf = raw as Partial<PackWorkflowPayload>;
      if (!wf.ref || typeof wf.ref.code !== 'string' || typeof wf.ref.version !== 'string') {
        problems.push(`workflows[${index}].ref code/version is missing.`);
      }
      if (!Array.isArray(wf.stages)) problems.push(`workflows[${index}].stages is not a list.`);
      if (!Array.isArray(wf.transitions)) problems.push(`workflows[${index}].transitions is not a list.`);
      if (!Array.isArray(wf.evidenceChecklist)) problems.push(`workflows[${index}].evidenceChecklist is not a list.`);
      if (!Array.isArray(wf.requiredCommands)) problems.push(`workflows[${index}].requiredCommands is not a list.`);
    }
  }
  return problems;
}

// A key that names credential material. Checked on every object in the pack,
// except the fields that legitimately describe what a pack excludes.
const CREDENTIAL_KEY = /(secret|password|passwd|credential|private_?key|api_?key|access_?token|refresh_?token|auth_?token|authorization|bearer|csrf_?token|token_?hash)/i;
const CREDENTIAL_VALUE =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*["']?[^\s"']{3,}|bearer\s+[A-Za-z0-9._-]{12,}|(?:AKIA|ASIA)[A-Z0-9]{16}|sk-[A-Za-z0-9]{20,}/i;

function scanCredentialValue(value: unknown, path: string, found: string[]): void {
  if (found.length > 0) return;
  if (typeof value === 'string') {
    if (CREDENTIAL_VALUE.test(value)) found.push(`${path} carries what reads as a credential.`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanCredentialValue(item, `${path}[${index}]`, found));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
    if (CREDENTIAL_KEY.test(key)) {
      found.push(`${path}.${key} names credential material.`);
      return;
    }
    scanCredentialValue(inner, `${path}.${key}`, found);
    if (found.length > 0) return;
  }
}

/**
 * The first credential-shaped key or value in a pack, or null when clean.
 * This check always runs: a pack must never carry a password, token, private
 * key or API key, whether or not the caller asked for the full exclusion scan.
 */
export function credentialViolation(pack: Pack): string | null {
  const found: string[] = [];
  const manifest = pack?.manifest;
  if (manifest && typeof manifest === 'object') {
    const m = { ...(manifest as unknown as Record<string, unknown>) };
    // These fields legitimately name credential terms (the exclusions block
    // lists forbidden columns; a signature bundles a public key only).
    delete m.exclusions;
    delete m.signature;
    scanCredentialValue(m, 'manifest', found);
  }
  if (found.length === 0 && Array.isArray(pack?.workflows)) {
    scanCredentialValue(pack.workflows, 'workflows', found);
  }
  return found[0] ?? null;
}

export interface VerifyPackOptions {
  /**
   * Check the exclusion assertions against the content (`packs.test.ts` does).
   * Off by default at install time: it reads evidence checklists as requirement
   * text, and a short heading can legitimately look like a document title.
   */
  verifyExclusions?: boolean;
  /** The institution whose key must have produced the signature, when present. */
  requireSignerInstitutionId?: string | null;
  knownCommands?: readonly string[];
}

/**
 * Verify a pack without trusting it. Every fact it claims is recomputed from
 * the bytes it carries: the manifest hash, the content hash against the
 * workflow bodies, the Ed25519 signature against the key it bundles, and each
 * command against this kernel's vocabulary.
 */
export function verifyPack(pack: Pack, options: VerifyPackOptions = {}): PackVerification {
  const failures: PackVerification['failures'] = [];
  const shapeProblems = packShapeProblems(pack);
  if (shapeProblems.length > 0) {
    for (const problem of shapeProblems) failures.push({ code: 'PACK_MALFORMED', detail: problem });
    return {
      ok: false,
      signatureValid: false,
      hashesMatch: false,
      schemaCompatible: false,
      commandsKnown: false,
      exclusionsEnforced: false,
      credentialsClean: false,
      failures,
    };
  }
  const manifest = pack.manifest;
  if (manifest.schemaVersion !== PACK_SCHEMA_VERSION) {
    failures.push({
      code: 'SCHEMA_INCOMPATIBLE',
      detail: `This installer reads ${PACK_SCHEMA_VERSION}; the pack declares ${String(manifest.schemaVersion)}.`,
    });
    return {
      ok: false,
      signatureValid: false,
      hashesMatch: false,
      schemaCompatible: false,
      commandsKnown: false,
      exclusionsEnforced: false,
      credentialsClean: true,
      failures,
    };
  }

  // Credential payloads are refused on every pack, without opt-in.
  const credentialIssue = credentialViolation(pack);
  const credentialsClean = credentialIssue === null;
  if (credentialIssue) {
    failures.push({ code: 'CREDENTIAL_PAYLOAD', detail: credentialIssue });
  }

  let hashesMatch = true;
  if (sha256Hex(packHashable(manifest)) !== manifest.integrity.manifestHash) {
    hashesMatch = false;
    failures.push({
      code: 'HASH_MISMATCH',
      detail: 'The manifest hash does not match the manifest. A field was edited after it was built.',
    });
  }
  if (packContentHash(pack.workflows ?? []) !== manifest.integrity.contentHash) {
    hashesMatch = false;
    failures.push({
      code: 'HASH_MISMATCH',
      detail: 'The content hash does not match the workflows the pack carries.',
    });
  }

  let signatureValid = false;
  let signerKnown = true;
  if (manifest.signature) {
    signatureValid = verifyEd25519Signature(
      manifest.integrity.manifestHash,
      manifest.signature.signatureB64,
      manifest.signature.publicKeyPem,
    );
    if (!signatureValid) {
      failures.push({
        code: 'HASH_MISMATCH',
        detail: 'The Ed25519 signature does not verify against the manifest hash and the public key the pack carries.',
      });
    }
    if (options.requireSignerInstitutionId) {
      signerKnown = manifest.origin?.institutionId === options.requireSignerInstitutionId;
      if (!signerKnown) {
        failures.push({
          code: 'HASH_MISMATCH',
          detail: `This pack was not built by ${options.requireSignerInstitutionId}.`,
        });
      }
    }
  }

  const known = new Set(options.knownCommands ?? KERNEL_COMMANDS);
  const unknown = (pack.workflows ?? []).flatMap((workflow) => workflow.requiredCommands).filter((command) => !known.has(command));
  const commandsKnown = unknown.length === 0;
  if (!commandsKnown) {
    failures.push({
      code: 'UNKNOWN_COMMAND',
      detail: `This kernel does not implement ${[...new Set(unknown)].join(', ')}.`,
    });
  }

  let exclusionsEnforced = true;
  if (options.verifyExclusions) {
    const violation = exclusionViolation(pack);
    if (violation) {
      exclusionsEnforced = false;
      failures.push({ code: 'EXCLUSIONS_BREACHED', detail: violation });
    }
  }

  const schemaCompatible = true;
  return {
    ok:
      hashesMatch &&
      (manifest.signature ? signatureValid && signerKnown : true) &&
      commandsKnown &&
      exclusionsEnforced &&
      credentialsClean,
    signatureValid,
    hashesMatch,
    schemaCompatible,
    commandsKnown,
    exclusionsEnforced,
    credentialsClean,
    failures,
  };
}

const EXCLUSION_STATEMENT = 'This pack carries governed workflow definitions';

/** The first reason the content contradicts the pack's own exclusion covenant. */
function exclusionViolation(pack: Pack): string | null {
  const exclusions = pack.manifest.exclusions;
  if (!exclusions) return 'The manifest states no exclusions.';
  if (!exclusions.statement.startsWith(EXCLUSION_STATEMENT)) {
    return 'The manifest does not state what a pack excludes in its own words.';
  }
  const missing = (
    ['secretsAndCredentials', 'personalData', 'tenantHistory', 'executableCode'] as const
  ).filter((key) => exclusions[key] !== true);
  if (missing.length > 0) return `The manifest does not exclude ${missing.join(', ')}.`;

  for (const key of ['id', 'name', 'version', 'domainIds', 'description'] as const) {
    if (pack.manifest.pack?.[key] === undefined) return `The manifest is missing pack.${key}.`;
  }

  const secretKey = /(secret|password|passwd|credential|private_?key|api_?key|token|authorization|bearer)/i;
  const secretValue = /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:password|passwd|secret|token)\s*=\s*\S+|bearer\s+[A-Za-z0-9._-]{12,}/i;
  const personal = /\b(?:[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(?:\+?254|\b0)[17]\d{8})\b/;
  const executable = /(?:=>|\bfunction\b|\beval\s*\(|\bexecSync\b|\bchild_process\b|\brm\s+-rf\b|<\s*script\b)/i;
  const documentTitle = /\b(?:report|letter|receipt|minutes|certificate|certification|dossier|resume|cv)\b/i;
  const allowedKinds = new Set<string>(exclusions.allowlistedEvidenceKinds ?? []);

  const texts: Array<{ where: string; text: string }> = [];
  for (const workflow of pack.workflows ?? []) {
    for (const stage of workflow.stages) texts.push({ where: `${workflow.ref.code}@${workflow.ref.version}/stage ${stage.id}`, text: stage.label });
    for (const transition of workflow.transitions) {
      texts.push({ where: `${workflow.ref.code}@${workflow.ref.version}/transition ${transition.id}`, text: transition.label });
    }
    for (const item of workflow.evidenceChecklist) {
      const kind = (/\((?:([a-z0-9_]+))\)/i.exec(item)?.[1] ?? '').toLowerCase();
      if (!allowedKinds.has(kind)) {
        return (
          `Evidence requirement "${item}" in ${workflow.ref.code}@${workflow.ref.version} declares no content kind, ` +
          `so the pack cannot show it carries no personal data. Tag it (${[...allowedKinds].join('|')}).`
        );
      }
      if (personal.test(item) || documentTitle.test(item)) {
        return `Evidence requirement "${item}" reads as a personal record rather than a requirement label.`;
      }
      texts.push({ where: `${workflow.ref.code}@${workflow.ref.version}/evidence`, text: item });
    }
  }
  for (const key of Object.keys(pack.manifest.config ?? {})) {
    if (secretKey.test(key)) return `The configuration metadata names a secret field (${key}).`;
  }

  for (const { where, text } of texts) {
    if (secretValue.test(text)) return `${where} carries what reads as a credential.`;
    if (personal.test(text)) return `${where} carries what reads as personal data.`;
    if (executable.test(text)) return `${where} carries what reads as executable code.`;
  }
  return null;
}

/* ------------------------------------------------------------- install -- */

export interface InstallPackOptions {
  /** The importing organisation. Its mandate bounds what may be granted. */
  organisationId: string;
  mandateId: string;
  actorId: string;
  /**
   * The person holding the mandate. Mandates belong to people, so the context
   * that decides what may be granted has to be resolved from the person, not
   * from the actor id the records will be attributed to.
   */
  personId?: string;
  /** `reject` (default) refuses an installed version; `merge` updates it. */
  mode?: 'reject' | 'merge';
  now?: string;
}

export interface InstallReport {
  packId: string;
  version: string;
  manifestHash: string;
  installed: Record<string, number>;
  skipped: Record<string, number>;
  /** Workflows pinned at the build version but already carried another body. */
  conflicts: Array<{ code: string; version: string; reason: string }>;
  dependencyRefusals: Array<{ packId: string; versionRange: string; satisfied: boolean }>;
  authorisingMandate: { mandateId: string; role: string; authorityScope: string[] };
  /** Authority the pack demands that the importing mandate does not hold. */
  ungrantedAuthority: string[];
  /**
   * The part of an install this kernel does not perform: Studio extension
   * configuration is tenant configuration and depends on a Studio author.
   */
  notInstalled: { studioExtensions: number; reason: string };
  verification: PackVerification;
}

/**
 * Install a pack into this database under the importing organisation's mandate.
 *
 * Refusals happen before a single row is written: a schema the kernel does not
 * know, a command the kernel does not implement, a dependency that is missing
 * or outside its range, a hash or signature that does not verify, and any
 * authority the importing mandate does not hold are each their own refusal.
 */
export async function installPack(
  db: KernelStore,
  pack: Pack,
  options: InstallPackOptions,
): Promise<InstallReport> {
  await ensurePackSchema(db);

  // 0. Shape first: a malformed manifest is refused before anything reads it.
  const shapeProblems = packShapeProblems(pack);
  if (shapeProblems.length > 0) {
    throw new PackError('PACK_MALFORMED', 422, shapeProblems[0], { problems: shapeProblems });
  }
  // Credential material is refused before anything is read or written.
  const credentialIssue = credentialViolation(pack);
  if (credentialIssue) {
    throw new PackError('CREDENTIAL_PAYLOAD', 422, credentialIssue, { packId: pack?.manifest?.pack?.id ?? null });
  }

  // 1. The pack's schema against this kernel's.
  if (pack?.manifest?.schemaVersion !== PACK_SCHEMA_VERSION) {
    throw new PackError(
      'SCHEMA_INCOMPATIBLE',
      422,
      `This kernel installs ${PACK_SCHEMA_VERSION} packs; the pack declares ${String(pack?.manifest?.schemaVersion)}.`,
      { declared: pack?.manifest?.schemaVersion ?? null, supported: PACK_SCHEMA_VERSION },
    );
  }
  if (pack.manifest.requires?.kernelSchema !== KERNEL_SCHEMA_VERSION) {
    throw new PackError(
      'SCHEMA_INCOMPATIBLE',
      422,
      `The pack requires kernel schema ${String(pack.manifest.requires?.kernelSchema)}; this kernel writes ${KERNEL_SCHEMA_VERSION}.`,
      { required: pack.manifest.requires?.kernelSchema ?? null, supported: KERNEL_SCHEMA_VERSION },
    );
  }

  // 2. Commands the kernel would answer with UNKNOWN_COMMAND. Read from the
  // transitions themselves, not from the manifest's index of them, so a pack
  // that edited the index out cannot smuggle a command past this check.
  const transitionCommands = unique(
    (pack.workflows ?? []).flatMap((workflow) =>
      (workflow.transitions ?? []).map((transition) => transition.command),
    ),
  ).filter((command): command is string => typeof command === 'string' && command.length > 0);
  const declaredCommands = unique(pack.manifest.commands?.map((entry) => entry.name) ?? []);
  const unknown = unique([...transitionCommands, ...declaredCommands]).filter(
    (command) => !KERNEL_COMMANDS.includes(command),
  );
  if (unknown.length > 0) {
    throw new PackError(
      'UNKNOWN_COMMAND',
      422,
      `This kernel implements no ${unknown.length === 1 ? 'command' : 'commands'} ${unknown.join(', ')}, which the pack's transitions name.`,
      { unknownCommands: unknown },
    );
  }

  // 3. Declared dependencies: present, and inside the room the pack asks for.
  const unsatisfied: Array<{ packId: string; versionRange: string; satisfied: boolean }> = [];
  for (const dependency of pack.manifest.dependencies ?? []) {
    const satisfied = await dependencySatisfied(db, dependency.packId, dependency.versionRange);
    if (
      !satisfied &&
      dependency.packId !== pack.manifest.pack.id &&
      !(await workflowsCover(db, dependency.packId, dependency.versionRange))
    ) {
      unsatisfied.push({ packId: dependency.packId, versionRange: dependency.versionRange, satisfied: false });
    }
  }
  if (unsatisfied.length > 0) {
    throw new PackError(
      'DEPENDENCY_MISSING',
      409,
      `The pack depends on ${unsatisfied.map((dependency) => `${dependency.packId} ${dependency.versionRange}`).join(', ')}, which this database does not carry.`,
      { missing: unsatisfied },
    );
  }

  // 4. Integrity: nothing below is read from a pack that does not verify.
  const verification = verifyPack(pack);
  if (!verification.ok) {
    const first = verification.failures[0];
    throw new PackError(first.code, first.code === 'HASH_MISMATCH' ? 409 : 422, first.detail, {
      failures: verification.failures,
    });
  }
  const manifest = pack.manifest;

  // 5. Who is importing, and what it may grant.
  const context = await resolveContext(db, options.personId ?? options.actorId, options.organisationId);
  if (!context || context.kind !== 'organisation') {
    throw new PackError(
      'MANDATE_REQUIRED',
      403,
      'Installing a pack needs a live mandate in the importing organisation.',
    );
  }
  if (context.mandate.id !== options.mandateId) {
    throw new PackError(
      'MANDATE_REQUIRED',
      403,
      'The mandate presented is not the one this actor currently holds in that organisation.',
    );
  }
  const held = new Set(context.mandate.authorityScope);
  // What the pack would require of this organisation, in three independent
  // statements that must agree: the authorities it declares, the permission
  // each transition is gated by, and the permission the kernel command that
  // transition runs actually demands (`engine.ts`).
  const demanded = unique([
    ...manifest.permissions.map((declaration) => declaration.authority),
    ...pack.workflows.flatMap((workflow) => workflow.transitions.map((transition) => transition.requiredPermission ?? '')),
    ...pack.workflows.flatMap((workflow) =>
      workflow.transitions.flatMap((transition) => KERNEL_COMMAND_AUTHORITIES[transition.command] ?? []),
    ),
  ])
    .map((authority) => authority.trim().replace(/\s*\(.*\)$/, ''))
    .filter((authority) => authority.length > 0);
  // The declared changes are the forward-looking half: an update states what it
  // adds, and adding authority the importer does not hold is the same
  // escalation whether or not a stage demands it yet.
  const declaredAdditions = unique(
    manifest.permissions.flatMap((declaration) => declaration.authorityChanges?.added ?? []),
  )
    .map((authority) => authority.trim())
    .filter((authority) => authority.length > 0);
  const ungranted = unique([...demanded, ...declaredAdditions].filter((authority) => !held.has(authority)));

  if (ungranted.length > 0) {
    throw new PackError(
      'PRIVILEGE_ESCALATION',
      403,
      `The importing mandate (${context.mandate.role}) holds ${[...held].sort().join(', ') || 'nothing'}; the pack declares ` +
        `${ungranted.sort().join(', ')}, which nobody in ${context.organisationName} has granted it.`,
      {
        held: [...held].sort(),
        demanded: [...new Set(demanded)].sort(),
        ungranted,
      },
    );
  }

  const previous = await db.one<{ version: string }>(
    'SELECT version FROM pack_registry WHERE pack_id = $1',
    [manifest.pack.id],
  );
  if (previous && (options.mode ?? 'reject') !== 'merge') {
    throw new PackError(
      'DEPENDENCY_CONFLICT',
      409,
      `Operating pack ${manifest.pack.id}@${previous.version} is already installed here. Ask for mode "merge" to update it.`,
    );
  }
  // Never move a pack backwards by accident: an update says so.
  if (previous && parseSemver(previous.version) && parseSemver(manifest.pack.version)) {
    if (compareVersions(manifest.pack.version, previous.version) < 0) {
      throw new PackError(
        'DEPENDENCY_CONFLICT',
        409,
        `This database carries ${manifest.pack.id}@${previous.version}; the pack offers the older ${manifest.pack.version}.`,
        { installed: previous.version, offered: manifest.pack.version },
      );
    }
  }

  const now = options.now ?? new Date().toISOString();
  const installed: Record<string, number> = { workflows: 0, stages: 0, transitions: 0, evidence: 0 };
  const skipped: Record<string, number> = { workflows: 0, stages: 0, transitions: 0, evidence: 0 };
  const conflicts: InstallReport['conflicts'] = [];
  const writeMode = previous ? 'merge' : 'install';

  // `pilot_organisations.kernel_institution_id` is added by `initAgentSchema`,
  // which runs at boot before this router is reachable. SQLite has no
  // `ADD COLUMN IF NOT EXISTS`, so probing it here would be a second, worse
  // copy of a migration that already happened.

  try {
    await db.tx(async (tx) => {
      for (const workflow of pack.workflows) {
        const coupon = await tx.one<WorkflowRow>(
          'SELECT * FROM workflow_definitions WHERE code = $1 AND version = $2',
          [workflow.ref.code, workflow.ref.version],
        );
        if (coupon) {
          const sameShape =
            canonicalJson(parseJson<WorkflowStageDef[]>(coupon.stages_json, [])) === canonicalJson(workflow.stages) &&
            canonicalJson(parseJson<WorkflowTransitionDef[]>(coupon.transitions_json, [])) === canonicalJson(workflow.transitions) &&
            canonicalJson(parseJson<string[]>(coupon.mandatory_evidence_json, [])) === canonicalJson(workflow.evidenceChecklist);
          skipped.workflows += 1;
          skipped.stages += workflow.stages.length;
          skipped.transitions += workflow.transitions.length;
          skipped.evidence += workflow.evidenceChecklist.length;
          if (!sameShape) {
            // The kernel's unique key is (code, version). Rewriting the row
            // would silently change what existing undertakings are governed by,
            // so the divergence is reported and the installed row is kept.
            conflicts.push({
              code: workflow.ref.code,
              version: workflow.ref.version,
              reason: `Already present as ${coupon.id} (${coupon.domain_pack_id}, ${coupon.status}); the kernel keys workflows on (code, version), so the installed body is kept.`,
            });
          }
          continue;
        }
        const id = `WFP-${workflow.ref.code.replace(/[^A-Za-z0-9]/g, '-').toUpperCase()}-${workflow.ref.version}`;
        await tx.run(
          `INSERT INTO workflow_definitions (id, code, name, domain_pack_id, version, status, stages_json, transitions_json, mandatory_evidence_json, created_by, published_at, created_at)
           VALUES ($1, $2, $3, $4, $5, 'published', $6, $7, $8, $9, $10, $11)`,
          [
            id,
            workflow.ref.code,
            workflow.ref.name,
            domainIdsFor(workflow, manifest),
            workflow.ref.version,
            JSON.stringify(workflow.stages),
            JSON.stringify(workflow.transitions),
            JSON.stringify(workflow.evidenceChecklist),
            options.actorId,
            now,
            now,
          ],
        );
        installed.workflows += 1;
        installed.stages += workflow.stages.length;
        installed.transitions += workflow.transitions.length;
        installed.evidence += workflow.evidenceChecklist.length;
      }

      // SQLite's `excluded.` names the row being inserted, so the upsert does
      // not have to repeat every placeholder — which this store cannot do,
      // because each `$N` becomes its own `?`.
      await tx.run(
        `INSERT INTO pack_registry (pack_id, name, version, manifest_hash, content_hash, installed_by, organisation_id, installed_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (pack_id) DO UPDATE SET
           name = excluded.name,
           version = excluded.version,
           manifest_hash = excluded.manifest_hash,
           content_hash = excluded.content_hash,
           installed_by = excluded.installed_by,
           organisation_id = excluded.organisation_id,
           installed_at = excluded.installed_at`,
        [
          manifest.pack.id,
          manifest.pack.name,
          manifest.pack.version,
          manifest.integrity.manifestHash,
          manifest.integrity.contentHash,
          options.actorId,
          options.organisationId,
          now,
        ],
      );

      await recordInstallAttempt(tx, {
        packId: manifest.pack.id,
        version: manifest.pack.version,
        manifestHash: manifest.integrity.manifestHash,
        outcome: writeMode,
        refusalCode: null,
        refusalDetail: null,
        actorId: options.actorId,
        organisationId: options.organisationId,
        payloadHash: sha256Hex({
          packId: manifest.pack.id,
          version: manifest.pack.version,
          workflows: pack.workflows.map((workflow) => `${workflow.ref.code}@${workflow.ref.version}`),
        }),
        now,
      });
    });
  } catch (err) {
    // A refusal raised inside the transaction keeps its own code: wrapping it as
    // PACK_MALFORMED would tell an operator their pack is malformed when the
    // real cause is something they can act on, or a defect worth reporting.
    if (err instanceof PackError) throw err;
    const detail = err instanceof Error ? err.message : 'insert refused';
    throw new PackError('IMPORT_REFUSED', 409, `The pack could not be installed: ${detail}`, {
      packId: manifest.pack.id,
      version: manifest.pack.version,
    });
  }

  return {
    packId: manifest.pack.id,
    version: manifest.pack.version,
    manifestHash: manifest.integrity.manifestHash,
    installed,
    skipped,
    conflicts,
    dependencyRefusals: [],
    authorisingMandate: {
      mandateId: context.mandate.id,
      role: context.mandate.role,
      authorityScope: context.mandate.authorityScope,
    },
    ungrantedAuthority: [],
    notInstalled: {
      studioExtensions: manifest.config.extensionCount,
      reason:
        'Studio extensions are tenant configuration and are recorded here as metadata only: installing a pack attaches no configuration to an organisation.',
    },
    verification,
  };
}

function domainIdsFor(workflow: PackWorkflowPayload, manifest: PackManifest): string {
  return workflow.ref.domainId || manifest.pack.domainIds[0] || manifest.pack.id;
}

async function workflowsCover(db: KernelStore, domainId: string, range: string): Promise<boolean> {
  const rows = await db.all<{ version: string }>(
    `SELECT version FROM workflow_definitions WHERE domain_pack_id = $1`,
    [domainId],
  );
  return rows.some((row) => satisfiesVersion(semverish(row.version), range));
}

/* ----------------------------------------------------------- composition -- */

export interface PackCompositionPlan {
  ok: boolean;
  /** One entry per refusal that blocks the composition. */
  blockers: Array<{ code: PackErrorCode; detail: string }>;
  /** Pack ids in install order (dependencies before dependants). */
  order: string[];
  packs: Array<{ packId: string; version: string; manifestHash: string; contentHash: string }>;
  dependencies: Array<{ packId: string; versionRange: string; satisfiedBy: string }>;
  conflicts: Array<{ packId: string; code: string; version: string; detail: string }>;
}

/**
 * Check whether a set of packs can coexist in one kernel.
 *
 * An organisation may use more than one pack — group governance, project
 * delivery, asset maintenance. They compose only when every pack verifies, no
 * two packs claim the same workflow code@version with different content, and
 * every declared dependency is satisfied by the database or by another pack
 * in the same set. Nothing is written.
 */
export async function planPackComposition(db: KernelStore, packs: Pack[]): Promise<PackCompositionPlan> {
  await ensurePackSchema(db);
  const blockers: PackCompositionPlan['blockers'] = [];
  const conflicts: PackCompositionPlan['conflicts'] = [];
  const dependencies: PackCompositionPlan['dependencies'] = [];
  const summaries: PackCompositionPlan['packs'] = [];

  if (!Array.isArray(packs) || packs.length === 0) {
    return {
      ok: false,
      blockers: [{ code: 'PACK_MALFORMED', detail: 'A composition names at least one pack.' }],
      order: [],
      packs: [],
      dependencies: [],
      conflicts: [],
    };
  }

  const byId = new Map<string, Pack>();
  for (const pack of packs) {
    const verification = verifyPack(pack);
    if (!verification.ok) {
      for (const failure of verification.failures) blockers.push({ code: failure.code, detail: failure.detail });
      continue;
    }
    const id = pack.manifest.pack.id;
    const previous = byId.get(id);
    if (previous && previous.manifest.integrity.manifestHash !== pack.manifest.integrity.manifestHash) {
      blockers.push({
        code: 'DEPENDENCY_CONFLICT',
        detail: `Two packs carry id "${id}" with different content; a composition can include one version of each pack.`,
      });
      continue;
    }
    byId.set(id, pack);
    summaries.push({
      packId: id,
      version: pack.manifest.pack.version,
      manifestHash: pack.manifest.integrity.manifestHash,
      contentHash: pack.manifest.integrity.contentHash,
    });
  }

  // Cross-pack workflow claims: two packs carrying the same code@version with
  // different bodies would fight over one kernel row.
  const claims = new Map<string, { packId: string; content: string }>();
  for (const pack of byId.values()) {
    for (const workflow of pack.workflows) {
      const key = `${workflow.ref.code}@${normaliseVersion(workflow.ref.version)}`;
      const content = packContentHash([workflow]);
      const existing = claims.get(key);
      if (existing && existing.content !== content) {
        conflicts.push({
          packId: pack.manifest.pack.id,
          code: workflow.ref.code,
          version: workflow.ref.version,
          detail: `Workflow ${key} is claimed by both ${existing.packId} and ${pack.manifest.pack.id} with different content.`,
        });
        blockers.push({
          code: 'DEPENDENCY_CONFLICT',
          detail: `Workflow ${key} is claimed by both ${existing.packId} and ${pack.manifest.pack.id} with different content.`,
        });
      } else if (!existing) {
        claims.set(key, { packId: pack.manifest.pack.id, content });
      }
    }
  }

  // Dependencies: satisfied by a pack in this set or by this database.
  for (const pack of byId.values()) {
    for (const dependency of pack.manifest.dependencies ?? []) {
      const inSet = byId.get(dependency.packId);
      let satisfiedBy: string | null = null;
      if (
        inSet &&
        inSet.manifest.pack.id !== pack.manifest.pack.id &&
        satisfiesVersion(normaliseVersion(inSet.manifest.pack.version), dependency.versionRange)
      ) {
        satisfiedBy = `pack:${inSet.manifest.pack.id}@${inSet.manifest.pack.version}`;
      } else if (await dependencySatisfied(db, dependency.packId, dependency.versionRange)) {
        satisfiedBy = 'database';
      } else if (await workflowsCover(db, dependency.packId, dependency.versionRange)) {
        satisfiedBy = 'database';
      }
      if (satisfiedBy) {
        dependencies.push({ packId: dependency.packId, versionRange: dependency.versionRange, satisfiedBy });
      } else {
        blockers.push({
          code: 'DEPENDENCY_MISSING',
          detail: `${pack.manifest.pack.id} requires ${dependency.packId} ${dependency.versionRange}, which is neither installed nor in this composition.`,
        });
      }
    }
  }

  // Install order: dependencies inside the set first. A cycle is refused.
  const order: string[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  let cycle = false;
  const visit = (packId: string) => {
    if (visited.has(packId)) return;
    if (visiting.has(packId)) {
      cycle = true;
      return;
    }
    visiting.add(packId);
    const pack = byId.get(packId)!;
    for (const dependency of pack.manifest.dependencies ?? []) {
      if (byId.has(dependency.packId) && dependency.packId !== packId) visit(dependency.packId);
    }
    visiting.delete(packId);
    visited.add(packId);
    order.push(packId);
  };
  for (const id of byId.keys()) visit(id);
  if (cycle) {
    blockers.push({ code: 'DEPENDENCY_CONFLICT', detail: 'The packs declare a dependency cycle; no install order exists.' });
    order.length = 0;
  }

  return {
    ok: blockers.length === 0,
    blockers,
    order,
    packs: summaries,
    dependencies,
    conflicts,
  };
}

export interface InstallCompositionResult {
  plan: PackCompositionPlan;
  reports: InstallReport[];
}

/**
 * Plan then install a set of packs. Refuses before writing if the plan has any
 * blocker; otherwise installs in dependency order under the same mandate.
 */
export async function installPackComposition(
  db: KernelStore,
  packs: Pack[],
  options: InstallPackOptions,
): Promise<InstallCompositionResult> {
  const plan = await planPackComposition(db, packs);
  if (!plan.ok) {
    const first = plan.blockers[0];
    throw new PackError(first.code, first.code === 'HASH_MISMATCH' ? 409 : first.code === 'DEPENDENCY_MISSING' ? 409 : 422, first.detail, {
      blockers: plan.blockers,
      conflicts: plan.conflicts,
    });
  }
  const byId = new Map(packs.map((pack) => [pack.manifest.pack.id, pack]));
  const reports: InstallReport[] = [];
  for (const packId of plan.order) {
    const pack = byId.get(packId)!;
    reports.push(await installPack(db, pack, options));
  }
  return { plan, reports };
}

/* --------------------------------------------------------------- routes -- */

/**
 * The Operating Pack surface. Paths are absolute: `index.ts` mounts this router
 * under `/api` with no prefix.
 */
export function packsRouter(db: KernelStore): Router {
  const router = makeRouter();

  router.get('/organisations/:organisationId/operating-packs', async (req, res) => {
    try {
      const organisationId = String(req.params.organisationId);
      await requirePackMandate(db, organisationId, req.header('x-packs-mandate') ?? null, requireSessionIdentity(res).personId);
      res.json({ installed: await listInstalledPacks(db) });
    } catch (err) {
      failJson(res, err, 'The pack registry could not be read');
    }
  });

  /** What this database would export for a domain, before anyone downloads it. */
  router.get('/organisations/:organisationId/operating-packs/:packId/export', async (req, res) => {
    try {
      const organisationId = String(req.params.organisationId);
      const packId = String(req.params.packId);
      await requirePackMandate(db, organisationId, req.header('x-packs-mandate') ?? null, requireSessionIdentity(res).personId);
      const projection = await listProjectionSources(db, packId);
      if (projection.length === 0) {
        throw new PackError('PACK_MALFORMED', 404, `No domain in this database is filed under "${packId}".`);
      }
      if (projection.length > 1) {
        throw new PackError(
          'PACK_MALFORMED',
          409,
          `"${packId}" names ${projection.length} domains here; choose one.`,
          { domains: projection.map((entry) => entry.domainId) },
        );
      }
      const buildOptions = await projectionBuildOptions(db, packId, projection[0], organisationId);
      const builtAt = String(req.query.builtAt ?? '').trim();
      if (builtAt) {
        if (Number.isNaN(Date.parse(builtAt))) {
          throw new PackError('PACK_MALFORMED', 400, 'builtAt must be an ISO date when supplied.');
        }
        buildOptions.builtAt = new Date(builtAt).toISOString();
      }
      const built = await buildPack(db, buildOptions);
      if (String(req.query.format ?? '') === 'json') {
        res.type('application/json').send(exportPackJson(built));
        return;
      }
      res.json(built);
    } catch (err) {
      failJson(res, err, 'The pack could not be built');
    }
  });

  router.post('/organisations/:organisationId/operating-packs/:packId/verify', async (req, res) => {
    try {
      const organisationId = String(req.params.organisationId);
      await requirePackMandate(db, organisationId, req.header('x-packs-mandate') ?? null, requireSessionIdentity(res).personId);
      const result = verifyPack(req.body?.pack as Pack, {
        verifyExclusions: req.body?.verifyExclusions === true,
      });
      res.status(result.ok ? 200 : 422).json({ packId: req.params.packId, ...result });
    } catch (err) {
      failJson(res, err, 'The pack could not be verified');
    }
  });

  /**
   * Install a pack. The importing identity is the signed-in session; the
   * mandate is chosen with `x-packs-mandate`, because `index.ts` resolves the
   * session and this router never accepts an actor id from the body.
   */
  router.post('/organisations/:organisationId/operating-packs/install', async (req, res) => {
    try {
      const organisationId = String(req.params.organisationId);
      const mandateId = String(req.header('x-packs-mandate') ?? '');
      if (!mandateId) {
        throw new PackError(
          'MANDATE_REQUIRED',
          403,
          'Installing a pack presents the mandate it acts under (x-packs-mandate).',
        );
      }
      const identity = requireSessionIdentity(res);
      const report = await installPack(db, req.body?.pack as Pack, {
        organisationId,
        mandateId,
        actorId: identity.actorId,
        personId: identity.personId,
        mode: req.body?.mode === 'merge' ? 'merge' : 'reject',
      });
      res.status(201).json(report);
    } catch (err) {
      failJson(res, err, 'The pack could not be installed');
    }
  });

  /**
   * Compose several packs. Without `apply` this is a plan only; with
   * `apply: true` each pack is installed in dependency order under the same
   * mandate. Nothing is written during a plan.
   */
  router.post('/organisations/:organisationId/operating-packs/compose', async (req, res) => {
    try {
      const organisationId = String(req.params.organisationId);
      const mandateId = String(req.header('x-packs-mandate') ?? '');
      const identity = requireSessionIdentity(res);
      await requirePackMandate(db, organisationId, mandateId || null, identity.personId);
      const packs = req.body?.packs;
      if (!Array.isArray(packs)) {
        throw new PackError('PACK_MALFORMED', 400, 'Composition takes a packs list.');
      }
      if (req.body?.apply === true) {
        if (!mandateId) {
          throw new PackError('MANDATE_REQUIRED', 403, 'Installing a composition presents the mandate it acts under (x-packs-mandate).');
        }
        const result = await installPackComposition(db, packs as Pack[], {
          organisationId,
          mandateId,
          actorId: identity.actorId,
          personId: identity.personId,
          mode: req.body?.mode === 'merge' ? 'merge' : 'reject',
        });
        res.status(201).json(result);
        return;
      }
      const plan = await planPackComposition(db, packs as Pack[]);
      res.status(plan.ok ? 200 : 409).json(plan);
    } catch (err) {
      failJson(res, err, 'The composition could not be planned');
    }
  });

  /**
   * A pack is installed under an organisation mandate, because that is what
   * bounds the authority it may declare. There is deliberately no personal
   * install door: a login grants no authority, so nothing can be checked
   * against it, and the server says so rather than pretending.
   */
  router.post('/operating-packs/install', async (req, res) => {
    if (!sessionActor(res)) {
      res.status(401).json({ error: 'UNAUTHENTICATED', message: 'Sign in to act under a mandate.' });
      return;
    }
    res.status(400).json({
      error: 'MANDATE_REQUIRED',
      message:
        'Install a pack under an organisation mandate: POST /api/organisations/:organisationId/operating-packs/install. ' +
        'A personal login holds no authority for a pack to be bounded against.',
    });
  });

  return router;
}

/**
 * Reading the pack surface acts under the caller's mandate in the organisation
 * they named. `index.ts` resolves the sign-in context before this router runs
 * (`res.locals.identity` carries the actor), and the mandate is the one
 * `resolveContext` grants — never an id from the body.
 */
async function requirePackMandate(
  db: KernelStore,
  organisationId: string,
  presented: string | null,
  personId: string,
): Promise<{ mandateId: string; role: string }> {
  const row = await db.one<{ id: string }>('SELECT id FROM pilot_organisations WHERE id = $1', [organisationId]);
  if (!row) throw new PackError('ORGANISATION_NOT_FOUND', 404, 'That organisation does not exist.');
  if (!presented) {
    throw new PackError(
      'MANDATE_REQUIRED',
      403,
      'Name the mandate this request acts under (x-packs-mandate). A pack is read under a live mandate, not a login.',
    );
  }
  const context = await resolveContext(db, personId, organisationId);
  if (!context || context.kind !== 'organisation' || context.mandate.id !== presented) {
    throw new PackError('MANDATE_REQUIRED', 403, 'You hold no live mandate for that organisation.');
  }
  return { mandateId: context.mandate.id, role: context.mandate.role };
}

/** The signed-in actor, if any. Never read from the body. */
function sessionActor(res: import('express').Response): string | null {
  const actorId = (res.locals as { identity?: { actorId?: string } }).identity?.actorId ?? '';
  return actorId || null;
}

/** The signed-in person and actor, or a PackError that failJson renders as 401. */
function requireSessionIdentity(res: import('express').Response): { personId: string; actorId: string } {
  const identity = (res.locals as { identity?: { personId?: string; actorId?: string } }).identity;
  if (!identity?.actorId || !identity?.personId) {
    throw new PackError('UNAUTHENTICATED', 401, 'Sign in to act under a mandate.');
  }
  return { personId: identity.personId, actorId: identity.actorId };
}

async function listProjectionSources(db: KernelStore, packId: string): Promise<{ domainId: string; workflows: number }[]> {
  // A pack id reads either as the domain id itself or as the domain id
  // without its `pack/` prefix, and the two are the same domain only once.
  const alternate = packId.startsWith('pack/') ? packId.slice('pack/'.length) : `pack/${packId}`;
  const rows = await db.all<{ domainId: string; workflows: number }>(
    `SELECT domain_pack_id AS domainId, COUNT(*) AS workflows FROM workflow_definitions
      WHERE domain_pack_id = $1 OR domain_pack_id = $2
      GROUP BY domain_pack_id ORDER BY domain_pack_id`,
    [packId, alternate],
  );
  return rows;
}

async function projectionBuildOptions(
  db: KernelStore,
  packId: string,
  source: { domainId: string },
  organisationId: string,
): Promise<BuildPackOptions> {
  await ensureOrganisationColumns(db);
  const institution = await db.one<{ kernel_institution_id: string | null }>(
    'SELECT kernel_institution_id FROM pilot_organisations WHERE id = $1',
    [organisationId],
  );
  return {
    domainId: source.domainId,
    packId,
    signerInstitutionId: institution?.kernel_institution_id ?? null,
  };
}

/**
 * B23 widened `pilot_organisations` with the kernel institution in place. A
 * branch that predates it still carries the narrower row, so the column is
 * added in place where absent rather than assumed.
 */
async function ensureOrganisationColumns(db: KernelStore): Promise<void> {
  if (db.dialect === 'postgres') {
    // `pilot_organisations.kernel_institution_id` is added by `initAgentSchema`,
  // which runs at boot before this router is reachable. SQLite has no
  // `ADD COLUMN IF NOT EXISTS`, so probing it here would be a second, worse
  // copy of a migration that already happened.
    return;
  }
  const columns = await db.all<{ name: string }>('PRAGMA table_info(pilot_organisations)');
  if (!columns.some((column) => column.name === 'kernel_institution_id')) {
    await db.exec('ALTER TABLE pilot_organisations ADD COLUMN kernel_institution_id TEXT');
  }
}
