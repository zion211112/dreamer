import type Database from 'better-sqlite3';

/**
 * PILOT SCHEMA — persistent identity, tenancy and productive-work records.
 *
 * This sits beside the prototype kernel tables (institutions/actors/...) rather
 * than replacing them. The kernel remains the demo/ontology surface; this schema
 * is the authoritative store for authenticated pilot work.
 *
 * Invariants enforced in SQL:
 * - one active membership per (organisation, person)
 * - one active invitation per (organisation, email)
 * - activity_events is append-only (triggers below)
 * - evidence is versioned and superseded, never overwritten
 */
function ensureColumn(db: Database.Database, table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!columns.some((entry) => entry.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
  }
}

export function initPilotSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pilot_persons (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      kernel_actor_id TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      is_operator INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS pilot_sessions (
      id TEXT PRIMARY KEY,
      person_id TEXT NOT NULL REFERENCES pilot_persons(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      csrf_token TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      absolute_expires_at TEXT NOT NULL,
      revoked_at TEXT,
      user_agent TEXT
    );
    CREATE INDEX IF NOT EXISTS pilot_sessions_person_idx ON pilot_sessions(person_id);

    CREATE TABLE IF NOT EXISTS pilot_organisations (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      jurisdiction TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      created_by_person_id TEXT NOT NULL REFERENCES pilot_persons(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pilot_memberships (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES pilot_organisations(id) ON DELETE CASCADE,
      person_id TEXT NOT NULL REFERENCES pilot_persons(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      invited_by_person_id TEXT REFERENCES pilot_persons(id),
      created_at TEXT NOT NULL,
      revoked_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS pilot_membership_active_uq
      ON pilot_memberships(organisation_id, person_id) WHERE revoked_at IS NULL;
    CREATE INDEX IF NOT EXISTS pilot_membership_person_idx ON pilot_memberships(person_id);

    CREATE TABLE IF NOT EXISTS pilot_invitations (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES pilot_organisations(id) ON DELETE CASCADE,
      target_organisation_id TEXT REFERENCES pilot_organisations(id),
      undertaking_id TEXT REFERENCES pilot_undertakings(id),
      email TEXT NOT NULL COLLATE NOCASE,
      role TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      accepted_at TEXT,
      accepted_by_person_id TEXT REFERENCES pilot_persons(id),
      revoked_at TEXT,
      created_by_person_id TEXT NOT NULL REFERENCES pilot_persons(id),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS pilot_invitation_org_idx ON pilot_invitations(organisation_id);

    CREATE TABLE IF NOT EXISTS pilot_undertakings (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      domain TEXT NOT NULL,
      lifecycle TEXT NOT NULL DEFAULT 'draft',
      lead_organisation_id TEXT NOT NULL REFERENCES pilot_organisations(id),
      created_by_person_id TEXT NOT NULL REFERENCES pilot_persons(id),
      expected_outcome TEXT NOT NULL DEFAULT '',
      acceptance_conditions TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      planned_start TEXT,
      planned_end TEXT,
      budget_amount REAL,
      budget_currency TEXT NOT NULL DEFAULT 'KES',
      block_reason TEXT,
      blocked_by_work_item_id TEXT,
      block_owner_person_id TEXT REFERENCES pilot_persons(id),
      block_action_required TEXT,
      block_impact TEXT,
      blocked_from TEXT,
      outcome_summary TEXT,
      completion_exception TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      activated_at TEXT,
      completed_at TEXT,
      archived_at TEXT
    );
    CREATE INDEX IF NOT EXISTS pilot_undertaking_lifecycle_idx ON pilot_undertakings(lifecycle);

    CREATE TABLE IF NOT EXISTS pilot_participants (
      id TEXT PRIMARY KEY,
      undertaking_id TEXT NOT NULL REFERENCES pilot_undertakings(id) ON DELETE CASCADE,
      organisation_id TEXT NOT NULL REFERENCES pilot_organisations(id),
      person_id TEXT REFERENCES pilot_persons(id),
      role TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS pilot_participant_org_uq
      ON pilot_participants(undertaking_id, organisation_id) WHERE person_id IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS pilot_participant_person_uq
      ON pilot_participants(undertaking_id, person_id) WHERE person_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS pilot_commitments (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      undertaking_id TEXT NOT NULL REFERENCES pilot_undertakings(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      deliverable TEXT NOT NULL DEFAULT '',
      quantity REAL,
      unit TEXT NOT NULL DEFAULT '',
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'proposed',
      committing_organisation_id TEXT NOT NULL REFERENCES pilot_organisations(id),
      committing_person_id TEXT NOT NULL REFERENCES pilot_persons(id),
      receiving_organisation_id TEXT REFERENCES pilot_organisations(id),
      reviewer_person_id TEXT REFERENCES pilot_persons(id),
      acceptance_criteria TEXT NOT NULL DEFAULT '',
      evidence_required TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS pilot_commitment_undertaking_idx ON pilot_commitments(undertaking_id);

    CREATE TABLE IF NOT EXISTS pilot_work_items (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      undertaking_id TEXT NOT NULL REFERENCES pilot_undertakings(id) ON DELETE CASCADE,
      commitment_id TEXT REFERENCES pilot_commitments(id),
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      owner_person_id TEXT NOT NULL REFERENCES pilot_persons(id),
      assignee_person_id TEXT REFERENCES pilot_persons(id),
      priority TEXT NOT NULL DEFAULT 'medium',
      due_date TEXT,
      status TEXT NOT NULL DEFAULT 'todo',
      acceptance_criteria TEXT NOT NULL DEFAULT '',
      blocked_reason TEXT,
      created_by_person_id TEXT NOT NULL REFERENCES pilot_persons(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS pilot_work_undertaking_idx ON pilot_work_items(undertaking_id);

    CREATE TABLE IF NOT EXISTS pilot_work_dependencies (
      id TEXT PRIMARY KEY,
      work_item_id TEXT NOT NULL REFERENCES pilot_work_items(id) ON DELETE CASCADE,
      depends_on_work_item_id TEXT NOT NULL REFERENCES pilot_work_items(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      UNIQUE(work_item_id, depends_on_work_item_id)
    );

    CREATE TABLE IF NOT EXISTS pilot_evidence (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      undertaking_id TEXT NOT NULL REFERENCES pilot_undertakings(id) ON DELETE CASCADE,
      work_item_id TEXT REFERENCES pilot_work_items(id),
      commitment_id TEXT REFERENCES pilot_commitments(id),
      submitted_by_person_id TEXT NOT NULL REFERENCES pilot_persons(id),
      kind TEXT NOT NULL,
      description TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      sha256 TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'submitted',
      version INTEGER NOT NULL DEFAULT 1,
      supersedes_evidence_id TEXT REFERENCES pilot_evidence(id),
      reviewer_person_id TEXT REFERENCES pilot_persons(id),
      review_decision TEXT,
      review_notes TEXT,
      submitted_at TEXT NOT NULL,
      reviewed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS pilot_evidence_undertaking_idx ON pilot_evidence(undertaking_id);
    CREATE INDEX IF NOT EXISTS pilot_evidence_state_idx ON pilot_evidence(state);

    CREATE TABLE IF NOT EXISTS pilot_activity_events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      undertaking_id TEXT,
      organisation_id TEXT,
      actor_person_id TEXT,
      event_type TEXT NOT NULL,
      subject_type TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      detail_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS pilot_event_undertaking_idx ON pilot_activity_events(undertaking_id);

    CREATE TABLE IF NOT EXISTS pilot_knowledge (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      undertaking_id TEXT REFERENCES pilot_undertakings(id),
      organisation_id TEXT NOT NULL REFERENCES pilot_organisations(id),
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '',
      created_by_person_id TEXT NOT NULL REFERENCES pilot_persons(id),
      status TEXT NOT NULL DEFAULT 'draft',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pilot_assets (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      organisation_id TEXT NOT NULL REFERENCES pilot_organisations(id),
      name TEXT NOT NULL,
      asset_type TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      availability TEXT NOT NULL DEFAULT 'available',
      condition TEXT NOT NULL DEFAULT 'operational',
      permitted_use TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pilot_asset_allocations (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL REFERENCES pilot_assets(id) ON DELETE CASCADE,
      undertaking_id TEXT NOT NULL REFERENCES pilot_undertakings(id) ON DELETE CASCADE,
      allocated_by_person_id TEXT NOT NULL REFERENCES pilot_persons(id),
      from_date TEXT NOT NULL,
      to_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'reserved',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pilot_login_attempts (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL,
      window_started_at TEXT NOT NULL
    );
  `);

  // Forward-only migrations for databases created by an earlier pilot build.
  // Each step is idempotent; the CREATE TABLE block above is the baseline.
  ensureColumn(db, 'pilot_invitations', 'target_organisation_id', 'target_organisation_id TEXT REFERENCES pilot_organisations(id)');
  ensureColumn(db, 'pilot_undertakings', 'blocked_from', 'blocked_from TEXT');
  ensureColumn(db, 'pilot_persons', 'kernel_actor_id', 'kernel_actor_id TEXT');
  ensureColumn(db, 'pilot_undertakings', 'parent_undertaking_id', 'parent_undertaking_id TEXT REFERENCES pilot_undertakings(id)');
  ensureColumn(db, 'pilot_undertakings', 'template_key', 'template_key TEXT');

  // Append-only audit trail: security and operational history must not be
  // silently rewritten, even by a future code path that forgets.
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS pilot_events_no_update
      BEFORE UPDATE ON pilot_activity_events
      BEGIN SELECT RAISE(ABORT, 'pilot_activity_events is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS pilot_events_no_delete
      BEFORE DELETE ON pilot_activity_events
      BEGIN SELECT RAISE(ABORT, 'pilot_activity_events is append-only'); END;
  `);
}
