import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { createSqliteStore, type KernelStore } from './db/kernel/store.js';
import { kernelStoreFromEnv } from './db/kernel/connect.js';
import { initPpeSchema } from './ppe.js';
import { initHumanFlowSchema } from './humanFlow.js';
import { initAuthSchema } from './auth.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'aptlabs.db');

/**
 * The kernel is serialized by construction (single process, one transaction per
 * command, idempotency keys). That only holds when every instance reads and
 * writes the SAME store. An ephemeral, per-instance location such as /tmp forks
 * state between serverless instances and silently resets on cold start, so a
 * serverless deployment without an explicit durable path is refused at boot
 * instead of pretending a per-instance file is the kernel (B21).
 */
function runtimeDbPath(): string {
  if (process.env.APT_DB_PATH) return process.env.APT_DB_PATH;
  if (!process.env.VERCEL) return DB_PATH;
  throw new Error(
    'APT_DB_PATH is required on serverless deployments: the kernel must point at a durable, ' +
      'instance-shared store (e.g. a file on a mounted volume). A per-instance default such as ' +
      "/tmp would fork provenance-sealed state between instances and silently reset on cold start. " +
      'Set APT_DB_PATH to a persistent path, or move the kernel to PostgreSQL/Drizzle (B12).',
  );
}

let dbInstance: KernelStore | null = null;
let rawSqlite: Database.Database | null = null;

/**
 * The raw SQLite handle, for the browser suite's fixtures only.
 *
 * Those fixtures build a fixed world with synchronous inserts and run only when
 * APT_E2E=1 against a throwaway file. They are test scaffolding, not kernel
 * code, so they are not part of the PostgreSQL port. Returns null when the
 * kernel runs on PostgreSQL.
 */
export function getRawSqliteDb(): Database.Database | null {
  return rawSqlite;
}

/**
 * The kernel store. `APT_KERNEL_STORE=postgres` puts the kernel on Supabase
 * PostgreSQL; anything else keeps the prototype SQLite file (B21, B22).
 */
export function getDb(customPath?: string): KernelStore {
  if (dbInstance && !customPath) return dbInstance;
  if (!customPath && process.env.APT_KERNEL_STORE === 'postgres') {
    dbInstance = kernelStoreFromEnv();
    return dbInstance;
  }
  const target = customPath ?? runtimeDbPath();
  if (target !== ':memory:') {
    fs.mkdirSync(path.dirname(target), { recursive: true });
  }
  const db = new Database(target);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  // Durability/performance floor for a single-node kernel: WAL commits no
  // longer fsync on every transaction (NORMAL is safe against crashes, only
  // vulnerable to power loss), a busy timeout keeps concurrent readers from
  // failing spuriously, and a real page cache cuts repeat reads.
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('cache_size = -16000');
  const store = createSqliteStore(db);
  // PostgreSQL's schema is applied by `npm run db:kernel:migrate`, before the
  // server starts. Running DDL from the kernel too would race the first seed.
  if (store.dialect === 'sqlite') initSchema(store);
  if (!customPath) {
    dbInstance = store;
    rawSqlite = db;
  }
  return store;
}

export function initSchema(db: KernelStore): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS institutions (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      jurisdiction TEXT NOT NULL,
      public_key_fingerprint TEXT NOT NULL,
      public_key_pem TEXT NOT NULL,
      private_key_pem TEXT NOT NULL,
      accent_role TEXT NOT NULL,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS actors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      actor_type TEXT NOT NULL,
      monogram TEXT NOT NULL,
      capabilities_json TEXT NOT NULL,
      certifications_json TEXT NOT NULL,
      permissions_json TEXT NOT NULL,
      summary TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS resources (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      owner_institution_id TEXT NOT NULL REFERENCES institutions(id),
      custodian_institution_id TEXT NOT NULL REFERENCES institutions(id),
      location TEXT NOT NULL,
      capability_tags_json TEXT NOT NULL,
      condition_state TEXT NOT NULL,
      unit TEXT NOT NULL,
      available_qty REAL NOT NULL,
      metadata_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS intentions (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      origin_institution_id TEXT NOT NULL REFERENCES institutions(id),
      submitted_by TEXT NOT NULL REFERENCES actors(id),
      affected_resource_id TEXT REFERENCES resources(id),
      location TEXT NOT NULL,
      urgency_score INTEGER NOT NULL,
      exposure_score INTEGER NOT NULL,
      feasibility_score INTEGER NOT NULL,
      rubric_rationale TEXT NOT NULL,
      duplicate_of TEXT,
      visibility_scope TEXT NOT NULL,
      observed_at TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      lifecycle_state TEXT NOT NULL,
      undertaking_id TEXT,
      domain_pack_id TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workflow_definitions (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      domain_pack_id TEXT NOT NULL,
      version TEXT NOT NULL,
      status TEXT NOT NULL,
      stages_json TEXT NOT NULL,
      transitions_json TEXT NOT NULL,
      mandatory_evidence_json TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES actors(id),
      published_at TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(code, version)
    );

    CREATE TABLE IF NOT EXISTS undertakings (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      purpose TEXT NOT NULL,
      domain_pack_id TEXT NOT NULL,
      workflow_id TEXT NOT NULL REFERENCES workflow_definitions(id),
      workflow_version TEXT NOT NULL,
      current_stage TEXT NOT NULL,
      lead_institution_id TEXT NOT NULL REFERENCES institutions(id),
      accountable_actor_id TEXT NOT NULL REFERENCES actors(id),
      origin_intention_id TEXT REFERENCES intentions(id),
      budget_envelope_kes REAL NOT NULL,
      external_erp_ref TEXT,
      lifecycle_state TEXT NOT NULL,
      obligation_state TEXT NOT NULL,
      execution_state TEXT NOT NULL,
      assurance_state TEXT NOT NULL,
      mandate_text TEXT NOT NULL,
      acceptance_criteria_json TEXT NOT NULL,
      participating_institutions_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS decisions (
      id TEXT PRIMARY KEY,
      undertaking_id TEXT NOT NULL REFERENCES undertakings(id),
      decision_type TEXT NOT NULL,
      title TEXT NOT NULL,
      rationale TEXT NOT NULL,
      actor_id TEXT NOT NULL REFERENCES actors(id),
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      mandate_authority TEXT NOT NULL,
      visibility_scope TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      signature_b64 TEXT NOT NULL,
      adjudicated_at TEXT NOT NULL,
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS commitments (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      undertaking_id TEXT NOT NULL REFERENCES undertakings(id),
      title TEXT NOT NULL,
      promisor_institution_id TEXT NOT NULL REFERENCES institutions(id),
      promisor_actor_id TEXT NOT NULL REFERENCES actors(id),
      promisee_institution_id TEXT NOT NULL REFERENCES institutions(id),
      deliverable_summary TEXT NOT NULL,
      terms_json TEXT NOT NULL,
      amount_kes REAL,
      due_date TEXT NOT NULL,
      obligation_state TEXT NOT NULL,
      visibility_scope TEXT NOT NULL,
      preconditions_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS resource_encumbrances (
      id TEXT PRIMARY KEY,
      resource_id TEXT NOT NULL REFERENCES resources(id),
      undertaking_id TEXT NOT NULL REFERENCES undertakings(id),
      commitment_id TEXT REFERENCES commitments(id),
      reserved_by TEXT NOT NULL REFERENCES actors(id),
      qty REAL NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      status TEXT NOT NULL,
      notes TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activities (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      undertaking_id TEXT NOT NULL REFERENCES undertakings(id),
      commitment_id TEXT REFERENCES commitments(id),
      work_package_title TEXT NOT NULL,
      activity_type TEXT NOT NULL,
      actor_id TEXT NOT NULL REFERENCES actors(id),
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      summary TEXT NOT NULL,
      location_coords TEXT NOT NULL,
      execution_state TEXT NOT NULL,
      observed_at TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      synced_at TEXT,
      device_id TEXT,
      sync_conflict_json TEXT,
      visibility_scope TEXT NOT NULL,
      attachments_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS claims (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      undertaking_id TEXT NOT NULL REFERENCES undertakings(id),
      commitment_id TEXT REFERENCES commitments(id),
      title TEXT NOT NULL,
      claim_type TEXT NOT NULL,
      assertion_text TEXT NOT NULL,
      submitted_by TEXT NOT NULL REFERENCES actors(id),
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      evidence_artifacts_json TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      issuer_signature_b64 TEXT NOT NULL,
      lifecycle_state TEXT NOT NULL,
      assurance_state TEXT NOT NULL,
      review_disposition TEXT NOT NULL,
      reviewer_id TEXT REFERENCES actors(id),
      review_notes TEXT,
      challenged_items_json TEXT NOT NULL,
      adjudicated_at TEXT,
      observed_at TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      visibility_scope TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS value_entries (
      id TEXT PRIMARY KEY,
      undertaking_id TEXT NOT NULL REFERENCES undertakings(id),
      dimension TEXT NOT NULL,
      title TEXT NOT NULL,
      actor_id TEXT NOT NULL REFERENCES actors(id),
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      quantity REAL NOT NULL,
      unit TEXT NOT NULL,
      monetary_ref_kes REAL,
      external_erp_ref TEXT,
      external_system TEXT,
      methodology TEXT NOT NULL,
      variance_note TEXT,
      assurance_standing TEXT NOT NULL,
      visibility_scope TEXT NOT NULL,
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS knowledge_records (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      undertaking_id TEXT REFERENCES undertakings(id),
      resource_id TEXT REFERENCES resources(id),
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      body TEXT NOT NULL,
      reusable_tags_json TEXT NOT NULL,
      author_id TEXT NOT NULL REFERENCES actors(id),
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      visibility_scope TEXT NOT NULL,
      reuse_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS studio_extensions (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      domain_pack_id TEXT NOT NULL,
      version TEXT NOT NULL,
      status TEXT NOT NULL,
      config_json TEXT NOT NULL,
      updated_by TEXT NOT NULL REFERENCES actors(id),
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS outbox_events (
      id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      aggregate_id TEXT NOT NULL,
      actor_id TEXT NOT NULL REFERENCES actors(id),
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      target_system TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      payload_json TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      delivery_status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      delivered_at TEXT
    );

    CREATE TABLE IF NOT EXISTS provenance_log (
      id TEXT PRIMARY KEY,
      seq INTEGER NOT NULL UNIQUE,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      command_name TEXT NOT NULL,
      actor_id TEXT NOT NULL REFERENCES actors(id),
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      actor_type TEXT NOT NULL,
      rationale TEXT NOT NULL,
      payload_hash TEXT NOT NULL,
      prev_log_hash TEXT NOT NULL,
      entry_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      -- B23 §4.5: who the actor was acting for, under which grant. NULL means
      -- the person acted for themselves, which is a weaker claim, never a fake one.
      represented_organisation_id TEXT,
      mandate_id TEXT
    );

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      key TEXT PRIMARY KEY,
      command_name TEXT NOT NULL,
      result_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- Hot-path indices: every join below is a per-read or per-write path in
    -- the dossier, Today, metrics and provenance routes. Without them each
    -- query degrades to a table scan as the kernel grows.
    CREATE INDEX IF NOT EXISTS undertakings_lifecycle_idx ON undertakings(lifecycle_state);
    CREATE INDEX IF NOT EXISTS undertakings_workflow_idx ON undertakings(workflow_id);
    CREATE INDEX IF NOT EXISTS decisions_undertaking_idx ON decisions(undertaking_id);
    CREATE INDEX IF NOT EXISTS commitments_undertaking_idx ON commitments(undertaking_id);
    CREATE INDEX IF NOT EXISTS commitments_state_idx ON commitments(obligation_state);
    CREATE INDEX IF NOT EXISTS activities_undertaking_idx ON activities(undertaking_id);
    CREATE INDEX IF NOT EXISTS activities_sync_idx ON activities(synced_at) WHERE synced_at IS NULL;
    CREATE INDEX IF NOT EXISTS claims_undertaking_idx ON claims(undertaking_id);
    CREATE INDEX IF NOT EXISTS claims_assurance_idx ON claims(assurance_state);
    CREATE INDEX IF NOT EXISTS value_entries_undertaking_idx ON value_entries(undertaking_id);
    CREATE INDEX IF NOT EXISTS value_entries_dimension_idx ON value_entries(dimension);
    CREATE INDEX IF NOT EXISTS knowledge_undertaking_idx ON knowledge_records(undertaking_id);
    CREATE INDEX IF NOT EXISTS provenance_entity_idx ON provenance_log(entity_type, entity_id);
    CREATE INDEX IF NOT EXISTS provenance_created_idx ON provenance_log(created_at);
    CREATE INDEX IF NOT EXISTS encumbrances_resource_idx ON resource_encumbrances(resource_id);
    CREATE INDEX IF NOT EXISTS intentions_state_idx ON intentions(lifecycle_state);
  `);
  initPpeSchema(db);
  initHumanFlowSchema(db);
  initAuthSchema(db);

  // B23 §4.5 — representation on write. Columns added after the first release
  // are widened in place, so a kernel populated before this stays usable.
  void ensureRepresentationColumns(db);
}

/** Runs once per store, after the base schema. Async, so failures reach the caller. */
async function ensureRepresentationColumns(db: KernelStore): Promise<void> {
  await ensureColumn(db, 'provenance_log', 'represented_organisation_id', 'TEXT');
  await ensureColumn(db, 'provenance_log', 'mandate_id', 'TEXT');
}

async function ensureColumn(
  db: KernelStore,
  table: string,
  column: string,
  definition: string,
): Promise<void> {
  if (db.dialect === 'postgres') {
    await db.exec(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${definition}`);
    return;
  }
  const columns = await db.all<{ name: string }>(`PRAGMA table_info(${table})`);
  if (!columns.some((c) => c.name === column)) {
    await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
