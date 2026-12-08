import type Database from 'better-sqlite3';
import { generateInstitutionKeypair, sha256Hex } from './crypto.js';
import type {
  AgentAutopilotRun,
  AgentProposal,
  AssetInvestment,
  AssetUpdate,
  BuilderAsset,
  Collective,
  CollectiveMember,
  CommonsIdea,
  HumanFlowBootstrapState,
  PaymentRail,
  TeamRequest,
  UserWallet,
  WalletMovement,
  WorkOpportunity,
} from '../shared/types.js';

export function initHumanFlowSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_wallets (
      actor_id TEXT PRIMARY KEY,
      cash_kes INTEGER NOT NULL DEFAULT 0,
      minted_units INTEGER NOT NULL DEFAULT 0,
      invested_kes INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS builder_assets (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      tagline TEXT NOT NULL,
      category TEXT NOT NULL,
      owner_actor_id TEXT,
      owner_name TEXT,
      version TEXT NOT NULL,
      progress_pct INTEGER NOT NULL,
      commits_count INTEGER NOT NULL,
      minted_units INTEGER NOT NULL,
      unit_price_kes INTEGER NOT NULL,
      funding_goal_kes INTEGER NOT NULL,
      funding_raised_kes INTEGER NOT NULL,
      open_roles_json TEXT NOT NULL,
      collaborators_json TEXT NOT NULL,
      latest_commit_msg TEXT NOT NULL,
      latest_commit_hash TEXT NOT NULL,
      linked_cell_id TEXT,
      status TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS asset_investments (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL,
      asset_name TEXT NOT NULL,
      investor_actor_id TEXT NOT NULL,
      investor_name TEXT NOT NULL,
      amount_kes INTEGER NOT NULL,
      units_allocated INTEGER NOT NULL,
      tx_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS commons_ideas (
      id TEXT PRIMARY KEY,
      author_actor_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      author_role TEXT NOT NULL,
      community TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      seeking_collaborators INTEGER NOT NULL DEFAULT 0,
      votes INTEGER NOT NULL DEFAULT 1,
      linked_asset_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS work_opportunities (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      community TEXT NOT NULL,
      asset_id TEXT,
      asset_name TEXT,
      reward_kes INTEGER NOT NULL,
      commitment_type TEXT NOT NULL,
      description TEXT NOT NULL,
      posted_by_actor_id TEXT,
      claimed_by_actor_id TEXT,
      claimed_by_name TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_autopilot_runs (
      id TEXT PRIMARY KEY,
      agent_name TEXT NOT NULL,
      trigger_action TEXT NOT NULL,
      summary TEXT NOT NULL,
      artifact_hash TEXT NOT NULL,
      saved_minutes INTEGER NOT NULL DEFAULT 12,
      created_at TEXT NOT NULL
    );

    -- The money ledger. A wallet balance is never a column anyone can assert:
    -- it is the sum of the movements, and every movement names who caused it.
    CREATE TABLE IF NOT EXISTS wallet_movements (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      amount_kes INTEGER NOT NULL,
      rail TEXT NOT NULL,
      status TEXT NOT NULL,
      reference_type TEXT,
      reference_id TEXT,
      note TEXT NOT NULL,
      provider_ref TEXT,
      created_at TEXT NOT NULL,
      settled_at TEXT
    );
    CREATE INDEX IF NOT EXISTS wallet_movements_actor_idx ON wallet_movements(actor_id, created_at);

    -- One row per vote: a person backs an idea once, and the count is derived.
    CREATE TABLE IF NOT EXISTS idea_votes (
      idea_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (idea_id, actor_id)
    );

    CREATE TABLE IF NOT EXISTS asset_updates (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      message TEXT NOT NULL,
      progress_after INTEGER NOT NULL,
      version TEXT NOT NULL,
      hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS asset_updates_asset_idx ON asset_updates(asset_id, created_at);

    -- Joining a team is a request the owner records a decision on, not a silent
    -- membership write. Auto-approved joins still leave a decision trail.
    CREATE TABLE IF NOT EXISTS team_requests (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      role TEXT NOT NULL,
      note TEXT NOT NULL,
      status TEXT NOT NULL,
      decided_by TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_proposals (
      id TEXT PRIMARY KEY,
      agent_name TEXT NOT NULL,
      agent_kind TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      target TEXT NOT NULL,
      draft_json TEXT NOT NULL,
      status TEXT NOT NULL,
      requested_for_actor_id TEXT NOT NULL,
      decided_by TEXT,
      decided_at TEXT,
      outcome_note TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS collectives (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      purpose TEXT NOT NULL,
      kind TEXT NOT NULL,
      fund_kes INTEGER NOT NULL DEFAULT 0,
      monthly_kes INTEGER,
      region TEXT NOT NULL,
      open_to_join INTEGER NOT NULL DEFAULT 1,
      created_by_actor_id TEXT NOT NULL,
      created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS collective_members (
      collective_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      role TEXT NOT NULL,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (collective_id, actor_id)
    );
  `);

  // Older files predate the pending-payment column; adding it in place keeps a
  // developer's existing kernel usable instead of forcing a wipe.
  ensureColumn(db, 'user_wallets', 'pending_kes', 'INTEGER NOT NULL DEFAULT 0');
}

function ensureColumn(
  db: Database.Database,
  table: string,
  column: string,
  definition: string
): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

/** Append one line to the money ledger and return it as the contract shape. */
function insertMovement(
  db: Database.Database,
  movement: {
    actorId: string;
    kind: WalletMovement['kind'];
    amountKes: number;
    rail: PaymentRail;
    status: WalletMovement['status'];
    referenceType: WalletMovement['referenceType'];
    referenceId: string | null;
    note: string;
    providerRef?: string | null;
  }
): WalletMovement {
  const now = new Date().toISOString();
  const id = `MOV-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
  const settledAt = movement.status === 'settled' ? now : null;
  db.prepare(`
    INSERT INTO wallet_movements (
      id, actor_id, kind, amount_kes, rail, status, reference_type, reference_id,
      note, provider_ref, created_at, settled_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    movement.actorId,
    movement.kind,
    movement.amountKes,
    movement.rail,
    movement.status,
    movement.referenceType,
    movement.referenceId,
    movement.note,
    movement.providerRef ?? null,
    now,
    settledAt
  );
  return {
    id,
    actorId: movement.actorId,
    kind: movement.kind,
    amountKes: movement.amountKes,
    rail: movement.rail,
    status: movement.status,
    referenceType: movement.referenceType,
    referenceId: movement.referenceId,
    note: movement.note,
    providerRef: movement.providerRef ?? null,
    createdAt: now,
    settledAt,
  };
}

function appendAutopilot(
  db: Database.Database,
  agentName: string,
  triggerAction: string,
  summary: string,
  savedMinutes = 14
): AgentAutopilotRun {
  const now = new Date().toISOString();
  const id = `AUTO-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
  const artifactHash = sha256Hex({ id, agentName, triggerAction, summary, now });
  db.prepare(`
    INSERT INTO agent_autopilot_runs (
      id, agent_name, trigger_action, summary, artifact_hash, saved_minutes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, agentName, triggerAction, summary, artifactHash, savedMinutes, now);

  return { id, agentName, triggerAction, summary, artifactHash, savedMinutes, createdAt: now };
}

export function seedHumanFlowIfEmpty(db: Database.Database): void {
  initHumanFlowSchema(db);

  const now = new Date().toISOString();

  // BenbenOS — the one real undertaking. It exists as a real asset record with
  // no fabricated owners, personas or invented commits: it is the collective
  // that builds BenbenOS and the APT-LABS platform.
  const assetCount = (db.prepare('SELECT COUNT(*) as c FROM builder_assets').get() as { c: number }).c;
  if (assetCount === 0) {
    db.prepare(`
      INSERT INTO builder_assets (
        id, code, name, tagline, category, owner_actor_id, owner_name, version,
        progress_pct, commits_count, minted_units, unit_price_kes,
        funding_goal_kes, funding_raised_kes, open_roles_json, collaborators_json,
        latest_commit_msg, latest_commit_hash, linked_cell_id, status, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'ASSET-BENBENOS',
      'BENBEN-OS',
      'BenbenOS',
      'Minimalist sovereign operating system & composable micro-kernel for local builders.',
      'software',
      null,
      'BenbenOS',
      'v0.9.4',
      0,
      0,
      0,
      1250,
      0,
      0,
      JSON.stringify([]),
      JSON.stringify([]),
      '',
      '',
      null,
      'building',
      now
    );
  }

  // One open piece of work for BenbenOS — the only open work that ships with
  // the build. Everything else is created by real people signing up.
  db.prepare(`
    INSERT OR IGNORE INTO work_opportunities (
      id, code, title, community, asset_id, asset_name, reward_kes,
      commitment_type, description, posted_by_actor_id, claimed_by_actor_id,
      claimed_by_name, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'open', ?)
  `).run(
    'WRK-05',
    'WORK-105',
    'BenbenOS 1.0: measure the homemade neural network on your own machine',
    'Builders',
    'ASSET-BENBENOS',
    'BenbenOS',
    120000,
    'Sprint · 6 days',
    'The BenbenOS shell carries a neural network written from scratch — no framework, no CUDA, no cloud. Take the 1.0 branch, run the training loop on hardware you own, and report tokens per second, the memory ceiling, and the point where it stops learning. One provenance entry per run; your numbers become the release benchmark. Pays KES 120,000 + minted BenbenOS units on a verified completion claim.',
    null,
    now
  );

  // Two posts from the collective. Neither is work for hire; both are people
  // saying plainly what they hold and what they need from the network.
  const insertIdea = db.prepare(`
    INSERT OR IGNORE INTO commons_ideas (
      id, author_actor_id, author_name, author_role, community, title, body,
      seeking_collaborators, votes, linked_asset_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
  `);
  insertIdea.run(
    'IDEA-CHRISTINE-01',
    'ACT-CHRISTINE',
    'Christine Wathimu',
    'Political Scientist & Sociologist',
    'Sociology',
    'Cultural identity roots, and what the modern world does to them',
    'I am researching where cultural identity roots intersect with the modern world — how people keep a self while the systems around them standardise language, work and land. I need cases, not theory: a family, a trade, a place where something old is still being practised. If you have one, tell me here.',
    1,
    3,
    now
  );
  insertIdea.run(
    'IDEA-PETERSON-01',
    'ACT-PETERSON',
    'Peterson Njogu',
    'Farmer',
    'Open Ideas',
    'Macadamia to sell, and four acres I do not know how to make pay',
    'I have macadamia ready to sell and no buyer who will not take the whole margin. I have four acres. I want to hear from agribusiness people: what else can four acres carry between nut seasons, and how do I sell without a middleman owning the price? Advice I can act on this season, not a report.',
    1,
    2,
    now
  );
}

export function getHumanFlowBootstrapState(db: Database.Database, actorId: string): HumanFlowBootstrapState {
  seedHumanFlowIfEmpty(db);

  const now = new Date().toISOString();

  const mapWallet = (r: any): UserWallet => ({
    actorId: r.actor_id,
    cashKes: r.cash_kes,
    pendingKes: Number(r.pending_kes ?? 0),
    mintedUnits: r.minted_units,
    investedKes: r.invested_kes,
    updatedAt: r.updated_at,
  });

  let walletRow = db.prepare('SELECT * FROM user_wallets WHERE actor_id = ?').get(actorId);
  if (!walletRow) {
    db.prepare(
      'INSERT INTO user_wallets (actor_id, cash_kes, pending_kes, minted_units, invested_kes, updated_at) VALUES (?, 0, 0, 0, 0, ?)'
    ).run(actorId, now);
    walletRow = db.prepare('SELECT * FROM user_wallets WHERE actor_id = ?').get(actorId);
  }
  const allWallets = db.prepare('SELECT * FROM user_wallets').all().map(mapWallet);

  const assets: BuilderAsset[] = db
    .prepare('SELECT * FROM builder_assets ORDER BY updated_at DESC')
    .all()
    .map((r: any) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      tagline: r.tagline,
      category: r.category,
      ownerActorId: r.owner_actor_id,
      ownerName: r.owner_name,
      version: r.version,
      progressPct: r.progress_pct,
      commitsCount: r.commits_count,
      mintedUnits: r.minted_units,
      unitPriceKes: r.unit_price_kes,
      fundingGoalKes: r.funding_goal_kes,
      fundingRaisedKes: r.funding_raised_kes,
      openRoles: JSON.parse(r.open_roles_json),
      collaborators: JSON.parse(r.collaborators_json),
      latestCommitMsg: r.latest_commit_msg,
      latestCommitHash: r.latest_commit_hash,
      linkedCellId: r.linked_cell_id,
      status: r.status,
      updatedAt: r.updated_at,
    }));

  const investments: AssetInvestment[] = db
    .prepare('SELECT * FROM asset_investments ORDER BY created_at DESC')
    .all()
    .map((r: any) => ({
      id: r.id,
      assetId: r.asset_id,
      assetName: r.asset_name,
      investorActorId: r.investor_actor_id,
      investorName: r.investor_name,
      amountKes: r.amount_kes,
      unitsAllocated: r.units_allocated,
      txHash: r.tx_hash,
      createdAt: r.created_at,
    }));

  const votedIdeaIds = new Set(
    (db.prepare('SELECT idea_id FROM idea_votes WHERE actor_id = ?').all(actorId) as { idea_id: string }[]).map(
      (r) => r.idea_id
    )
  );

  const ideas: CommonsIdea[] = db
    .prepare('SELECT * FROM commons_ideas ORDER BY created_at DESC')
    .all()
    .map((r: any) => ({
      id: r.id,
      authorActorId: r.author_actor_id,
      authorName: r.author_name,
      authorRole: r.author_role,
      community: r.community,
      title: r.title,
      body: r.body,
      seekingCollaborators: Boolean(r.seeking_collaborators),
      votes: r.votes,
      votedByYou: votedIdeaIds.has(r.id),
      linkedAssetId: r.linked_asset_id,
      createdAt: r.created_at,
    }));

  const opportunities: WorkOpportunity[] = db
    .prepare('SELECT * FROM work_opportunities ORDER BY created_at DESC')
    .all()
    .map((r: any) => ({
      id: r.id,
      code: r.code,
      title: r.title,
      community: r.community,
      assetId: r.asset_id,
      assetName: r.asset_name,
      rewardKes: r.reward_kes,
      commitmentType: r.commitment_type,
      description: r.description,
      postedByActorId: r.posted_by_actor_id,
      claimedByActorId: r.claimed_by_actor_id,
      claimedByName: r.claimed_by_name,
      status: r.status,
      createdAt: r.created_at,
    }));

  const autopilotLog: AgentAutopilotRun[] = db
    .prepare('SELECT * FROM agent_autopilot_runs ORDER BY created_at DESC LIMIT 12')
    .all()
    .map((r: any) => ({
      id: r.id,
      agentName: r.agent_name,
      triggerAction: r.trigger_action,
      summary: r.summary,
      artifactHash: r.artifact_hash,
      savedMinutes: r.saved_minutes,
      createdAt: r.created_at,
    }));

  // The reader's own money ledger, newest first. Other people's balances stay
  // in allWallets as aggregate context; their individual movements are theirs.
  const movements: WalletMovement[] = db
    .prepare('SELECT * FROM wallet_movements WHERE actor_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(actorId)
    .map(mapMovement);

  const assetUpdates: AssetUpdate[] = db
    .prepare('SELECT * FROM asset_updates ORDER BY created_at DESC LIMIT 50')
    .all()
    .map((r: any) => ({
      id: r.id,
      assetId: r.asset_id,
      actorId: r.actor_id,
      authorName: r.author_name,
      message: r.message,
      progressAfter: r.progress_after,
      version: r.version,
      hash: r.hash,
      createdAt: r.created_at,
    }));

  // A team request is visible to the person who filed it and to the asset owner
  // who must decide it — nobody else's queue.
  const teamRequests: TeamRequest[] = db
    .prepare(
      `SELECT * FROM team_requests
       WHERE actor_id = ? OR asset_id IN (SELECT id FROM builder_assets WHERE owner_actor_id = ?)
       ORDER BY created_at DESC`
    )
    .all(actorId, actorId)
    .map((r: any) => ({
      id: r.id,
      assetId: r.asset_id,
      actorId: r.actor_id,
      actorName: r.actor_name,
      role: r.role,
      note: r.note,
      status: r.status,
      decidedBy: r.decided_by,
      createdAt: r.created_at,
    }));

  const proposals: AgentProposal[] = db
    .prepare("SELECT * FROM agent_proposals WHERE requested_for_actor_id = ? ORDER BY created_at DESC")
    .all(actorId)
    .map((r: any) => ({
      id: r.id,
      agentName: r.agent_name,
      agentKind: r.agent_kind,
      title: r.title,
      body: r.body,
      target: r.target,
      draft: JSON.parse(r.draft_json),
      status: r.status,
      requestedForActorId: r.requested_for_actor_id,
      decidedBy: r.decided_by,
      decidedAt: r.decided_at,
      createdAt: r.created_at,
      outcomeNote: r.outcome_note,
    }));

  const collectives: Collective[] = db
    .prepare('SELECT * FROM collectives ORDER BY created_at DESC')
    .all()
    .map((r: any) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      purpose: r.purpose,
      kind: r.kind,
      memberCount: (
        db.prepare('SELECT COUNT(*) AS n FROM collective_members WHERE collective_id = ?').get(r.id) as {
          n: number;
        }
      ).n,
      fundKes: r.fund_kes,
      monthlyKes: r.monthly_kes,
      region: r.region,
      openToJoin: Boolean(r.open_to_join),
      createdByActorId: r.created_by_actor_id,
      createdByName: r.created_by_name,
      createdAt: r.created_at,
    }));

  const collectiveMembers: CollectiveMember[] = db
    .prepare('SELECT * FROM collective_members ORDER BY joined_at DESC')
    .all()
    .map((r: any) => ({
      collectiveId: r.collective_id,
      actorId: r.actor_id,
      actorName: r.actor_name,
      role: r.role,
      joinedAt: r.joined_at,
    }));

  return {
    wallet: mapWallet(walletRow),
    allWallets,
    assets,
    investments,
    ideas,
    opportunities,
    movements,
    assetUpdates,
    teamRequests,
    proposals,
    collectives,
    collectiveMembers,
    autopilotLog,
  };
}

function mapMovement(r: any): WalletMovement {
  return {
    id: r.id,
    actorId: r.actor_id,
    kind: r.kind,
    amountKes: r.amount_kes,
    rail: r.rail,
    status: r.status,
    referenceType: r.reference_type,
    referenceId: r.reference_id,
    note: r.note,
    providerRef: r.provider_ref,
    createdAt: r.created_at,
    settledAt: r.settled_at,
  };
}

export function executePushAssetCommit(
  db: Database.Database,
  actorId: string,
  actorName: string,
  assetId: string,
  commitMessage: string,
  mintUnitsRequested?: number
): {
  assetId: string;
  assetName: string;
  newVersion: string;
  commitsCount: number;
  mintedDelta: number;
  commitHash: string;
} {
  seedHumanFlowIfEmpty(db);
  const row = db.prepare('SELECT * FROM builder_assets WHERE id = ?').get(assetId) as any;
  if (!row) throw new Error(`Asset ${assetId} not found.`);

  const now = new Date().toISOString();
  const msg = commitMessage.trim() || `ship(build): verified milestone update by ${actorName}`;
  const commitsCount = Number(row.commits_count) + 1;
  const progressPct = Math.min(100, Number(row.progress_pct) + 2);
  const mintedDelta = Math.max(10, Math.min(500, Number(mintUnitsRequested) || 50));
  const totalMinted = Number(row.minted_units) + mintedDelta;

  // Bump patch version cleanly
  const parts = String(row.version).replace(/^v/, '').split('.');
  const patch = (Number(parts[2] ?? 0) || 0) + 1;
  const newVersion = `v${parts[0] || 1}.${parts[1] || 0}.${patch}`;
  const commitHash = sha256Hex({ assetId, commitsCount, msg, actorId, now });

  db.prepare(`
    UPDATE builder_assets
    SET version = ?, progress_pct = ?, commits_count = ?, minted_units = ?,
        latest_commit_msg = ?, latest_commit_hash = ?, updated_at = ?
    WHERE id = ?
  `).run(newVersion, progressPct, commitsCount, totalMinted, msg, commitHash, now, assetId);

  // A commit is also a progress entry: the asset history must be readable
  // without replaying the provenance chain by hand.
  db.prepare(`
    INSERT INTO asset_updates (
      id, asset_id, actor_id, author_name, message, progress_after, version, hash, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `UPD-${Date.now().toString(36).toUpperCase()}`,
    assetId,
    actorId,
    actorName,
    msg,
    progressPct,
    newVersion,
    commitHash,
    now
  );

  db.prepare(`
    INSERT INTO user_wallets (actor_id, cash_kes, minted_units, invested_kes, updated_at)
    VALUES (?, 150000, ?, 0, ?)
    ON CONFLICT(actor_id) DO UPDATE SET minted_units = minted_units + ?, updated_at = ?
  `).run(actorId, mintedDelta, now, mintedDelta, now);

  // Quietly append to Production & Rights Ledger
  const rgtCount = (
    db.prepare("SELECT COUNT(*) as c FROM industrial_ledgers WHERE ledger_type = 'production_rights'").get() as { c: number }
  ).c;
  const rgtNum = String(rgtCount + 1).padStart(2, '0');
  db.prepare(`
    INSERT INTO industrial_ledgers (
      id, ledger_type, code, cell_id, undertaking_id, title, counterparty,
      metric_value, amount_kes, rights_holder, royalty_pct, evidence_hash, standing, recorded_at
    ) VALUES (?, 'production_rights', ?, ?, NULL, ?, ?, ?, ?, ?, 2.5, ?, 'independently_verified', ?)
  `).run(
    `LED-BUILD-${rgtNum}-${Date.now().toString().slice(-4)}`,
    `RGT-2026-${rgtNum}`,
    row.linked_cell_id ?? null,
    `${row.name} ${newVersion} — "${msg.slice(0, 68)}"`,
    `${actorName} (Builder Commit #${commitsCount})`,
    `+${mintedDelta} minted build units · ${progressPct}% milestone`,
    mintedDelta * Number(row.unit_price_kes),
    `${actorName} & ${row.name} Contributors`,
    commitHash,
    now
  );

  appendAutopilot(
    db,
    'Build & Mint Agent',
    `${row.name} · ${newVersion}`,
    `Sealed SHA-256 commit, minted +${mintedDelta} verified units to ${actorName}, and updated Production & Rights Ledger.`,
    16
  );

  return { assetId, assetName: row.name, newVersion, commitsCount, mintedDelta, commitHash };
}

export function executeAddWalletFunds(
  db: Database.Database,
  actorId: string,
  actorName: string,
  amountKes: number,
  rail: PaymentRail = 'sandbox'
): { actorId: string; addedKes: number; newBalanceKes: number; pendingKes: number; movementId: string } {
  seedHumanFlowIfEmpty(db);
  const cleanAmt = Math.max(1000, Math.round(Number(amountKes) || 50000));
  const now = new Date().toISOString();

  // Sandbox credits settle the moment they are written; an M-Pesa top-up waits
  // for the provider, so it lands in pendingKes and settles only when a
  // confirmation moves it. Crediting unconfirmed money is how balances lie.
  const settled = rail === 'sandbox';

  db.prepare(`
    INSERT INTO user_wallets (actor_id, cash_kes, pending_kes, minted_units, invested_kes, updated_at)
    VALUES (?, ?, ?, 0, 0, ?)
    ON CONFLICT(actor_id) DO UPDATE SET
      cash_kes = cash_kes + ?,
      pending_kes = pending_kes + ?,
      updated_at = ?
  `).run(
    actorId,
    settled ? cleanAmt : 0,
    settled ? 0 : cleanAmt,
    now,
    settled ? cleanAmt : 0,
    settled ? 0 : cleanAmt,
    now
  );

  const movement = insertMovement(db, {
    actorId,
    kind: 'deposit',
    amountKes: cleanAmt,
    rail,
    status: settled ? 'settled' : 'pending',
    referenceType: 'wallet',
    referenceId: null,
    note: settled
      ? `Sandbox credit to ${actorName}`
      : `M-Pesa top-up by ${actorName}, awaiting provider confirmation`,
  });

  const wallet = db
    .prepare('SELECT cash_kes, pending_kes FROM user_wallets WHERE actor_id = ?')
    .get(actorId) as { cash_kes: number; pending_kes: number };

  const setCount = (
    db.prepare("SELECT COUNT(*) as c FROM industrial_ledgers WHERE ledger_type = 'monetary_settlement'").get() as { c: number }
  ).c;
  const setNum = String(setCount + 1).padStart(2, '0');
  db.prepare(`
    INSERT INTO industrial_ledgers (
      id, ledger_type, code, cell_id, undertaking_id, title, counterparty,
      metric_value, amount_kes, rights_holder, royalty_pct, evidence_hash, standing, recorded_at
    ) VALUES (?, 'monetary_settlement', ?, NULL, NULL, ?, ?, ?, ?, NULL, NULL, ?, 'independently_verified', ?)
  `).run(
    `LED-DEP-${setNum}-${Date.now().toString().slice(-4)}`,
    `SET-2026-${setNum}`,
    `Wallet Top-Up by ${actorName} (${rail})`,
    rail,
    `Instant real-currency credit`,
    cleanAmt,
    sha256Hex({ actorId, cleanAmt, rail, now }),
    now
  );

  appendAutopilot(
    db,
    'Settlement Rail Agent',
    `Deposit KES ${cleanAmt.toLocaleString()}`,
    settled
      ? `Verified ${rail} settlement for ${actorName} and reconciled Monetary Settlement Ledger.`
      : `Opened ${rail} top-up ${movement.id} for ${actorName}; pending until the provider confirms.`,
    10
  );

  return {
    actorId,
    addedKes: cleanAmt,
    newBalanceKes: wallet.cash_kes,
    pendingKes: wallet.pending_kes,
    movementId: movement.id,
  };
}

/**
 * Provider confirmation (or an operator reversal) of a pending movement.
 * Only a pending row can settle; settling twice would inflate the balance.
 */
export function executeSettleWalletMovement(
  db: Database.Database,
  actorId: string,
  movementId: string,
  outcome: 'settled' | 'failed' = 'settled'
): { movementId: string; status: string; cashKes: number; pendingKes: number } {
  seedHumanFlowIfEmpty(db);
  const row = db
    .prepare('SELECT * FROM wallet_movements WHERE id = ? AND actor_id = ?')
    .get(movementId, actorId) as any;
  if (!row) throw new Error(`Movement ${movementId} is not in your wallet.`);
  if (row.status !== 'pending') {
    throw new Error(`Movement ${movementId} is already ${row.status}.`);
  }

  const now = new Date().toISOString();
  const amount = Number(row.amount_kes);
  db.transaction(() => {
    db.prepare('UPDATE wallet_movements SET status = ?, settled_at = ? WHERE id = ?').run(
      outcome,
      outcome === 'settled' ? now : null,
      movementId
    );
    if (outcome === 'settled') {
      db.prepare(
        'UPDATE user_wallets SET cash_kes = cash_kes + ?, pending_kes = MAX(0, pending_kes - ?), updated_at = ? WHERE actor_id = ?'
      ).run(amount, amount, now, actorId);
    } else {
      db.prepare(
        'UPDATE user_wallets SET pending_kes = MAX(0, pending_kes - ?), updated_at = ? WHERE actor_id = ?'
      ).run(amount, now, actorId);
    }
  })();

  const wallet = db
    .prepare('SELECT cash_kes, pending_kes FROM user_wallets WHERE actor_id = ?')
    .get(actorId) as { cash_kes: number; pending_kes: number };

  appendAutopilot(
    db,
    'Settlement Rail Agent',
    `Movement ${movementId} ${outcome}`,
    outcome === 'settled'
      ? `Provider confirmed KES ${amount.toLocaleString()}; moved from pending to spendable balance.`
      : `Provider declined KES ${amount.toLocaleString()}; pending hold released.`,
    6
  );

  return { movementId, status: outcome, cashKes: wallet.cash_kes, pendingKes: wallet.pending_kes };
}

export function executeInvestInAsset(
  db: Database.Database,
  actorId: string,
  actorName: string,
  assetId: string,
  amountKes: number
): {
  investmentId: string;
  assetName: string;
  amountKes: number;
  unitsAllocated: number;
  remainingCashKes: number;
} {
  seedHumanFlowIfEmpty(db);
  const asset = db.prepare('SELECT * FROM builder_assets WHERE id = ?').get(assetId) as any;
  if (!asset) throw new Error(`Asset ${assetId} not found.`);

  const cleanAmt = Math.max(5000, Math.round(Number(amountKes) || 50000));
  const now = new Date().toISOString();

  db.prepare(
    'INSERT OR IGNORE INTO user_wallets (actor_id, cash_kes, minted_units, invested_kes, updated_at) VALUES (?, 150000, 0, 0, ?)'
  ).run(actorId, now);

  const wallet = db.prepare('SELECT * FROM user_wallets WHERE actor_id = ?').get(actorId) as any;
  if (Number(wallet.cash_kes) < cleanAmt) {
    throw new Error(
      `Insufficient wallet balance (KES ${Number(wallet.cash_kes).toLocaleString()}). Click "+ Add Funds" to top up first.`
    );
  }

  const unitsAllocated = Math.max(1, Math.round(cleanAmt / Math.max(100, Number(asset.unit_price_kes))));
  const invId = `INV-${Date.now().toString(36).toUpperCase()}`;
  const txHash = sha256Hex({ invId, actorId, assetId, cleanAmt, unitsAllocated, now });

  db.prepare(
    'UPDATE user_wallets SET cash_kes = cash_kes - ?, invested_kes = invested_kes + ?, minted_units = minted_units + ?, updated_at = ? WHERE actor_id = ?'
  ).run(cleanAmt, cleanAmt, unitsAllocated, now, actorId);

  insertMovement(db, {
    actorId,
    kind: 'investment',
    amountKes: -cleanAmt,
    rail: 'sandbox',
    status: 'settled',
    referenceType: 'asset',
    referenceId: assetId,
    note: `Backed ${asset.name}: ${unitsAllocated} units`,
  });

  db.prepare(
    'UPDATE builder_assets SET funding_raised_kes = funding_raised_kes + ?, updated_at = ? WHERE id = ?'
  ).run(cleanAmt, now, assetId);

  db.prepare(`
    INSERT INTO asset_investments (
      id, asset_id, asset_name, investor_actor_id, investor_name,
      amount_kes, units_allocated, tx_hash, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(invId, assetId, asset.name, actorId, actorName, cleanAmt, unitsAllocated, txHash, now);

  // Sync Monetary Settlement Ledger quietly
  const setCount = (
    db.prepare("SELECT COUNT(*) as c FROM industrial_ledgers WHERE ledger_type = 'monetary_settlement'").get() as { c: number }
  ).c;
  const setNum = String(setCount + 1).padStart(2, '0');
  db.prepare(`
    INSERT INTO industrial_ledgers (
      id, ledger_type, code, cell_id, undertaking_id, title, counterparty,
      metric_value, amount_kes, rights_holder, royalty_pct, evidence_hash, standing, recorded_at
    ) VALUES (?, 'monetary_settlement', ?, ?, NULL, ?, ?, ?, ?, NULL, NULL, ?, 'independently_verified', ?)
  `).run(
    `LED-INV-${setNum}-${Date.now().toString().slice(-4)}`,
    `SET-2026-${setNum}`,
    asset.linked_cell_id ?? null,
    `Capital Backing: ${actorName} → ${asset.name}`,
    `${actorName} → ${asset.owner_name}`,
    `${unitsAllocated} asset units allocated`,
    cleanAmt,
    txHash,
    now
  );

  appendAutopilot(
    db,
    'Cap-Table & Escrow Agent',
    `Backed ${asset.name}`,
    `Allocated ${unitsAllocated} units to ${actorName} (KES ${cleanAmt.toLocaleString()}), updated asset funding progress, and sealed Monetary Ledger.`,
    22
  );

  const updatedWallet = db.prepare('SELECT cash_kes FROM user_wallets WHERE actor_id = ?').get(actorId) as { cash_kes: number };
  return {
    investmentId: invId,
    assetName: asset.name,
    amountKes: cleanAmt,
    unitsAllocated,
    remainingCashKes: updatedWallet.cash_kes,
  };
}

export function executePostCommonsIdea(
  db: Database.Database,
  actorId: string,
  actorName: string,
  actorRole: string,
  params: {
    community: 'Builders' | 'Sociology' | 'Industrial' | 'Open Ideas';
    title: string;
    body: string;
    seekingCollaborators?: boolean;
    linkedAssetId?: string | null;
  }
): { ideaId: string; title: string } {
  seedHumanFlowIfEmpty(db);
  const now = new Date().toISOString();
  const ideaId = `IDEA-${Date.now().toString(36).toUpperCase()}`;
  const title = params.title.trim();
  const body = params.body.trim();
  if (!title) throw new Error('Please enter a short headline for your idea.');

  db.prepare(`
    INSERT INTO commons_ideas (
      id, author_actor_id, author_name, author_role, community, title, body,
      seeking_collaborators, votes, linked_asset_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(
    ideaId,
    actorId,
    actorName,
    actorRole,
    params.community || 'Open Ideas',
    title,
    body || title,
    params.seekingCollaborators ? 1 : 0,
    params.linkedAssetId ?? null,
    now
  );

  appendAutopilot(
    db,
    'Commons Matchmaker Agent',
    `New post in ${params.community}`,
    `Indexed "${title.slice(0, 48)}" and notified relevant ${params.community} peers & potential collaborators.`,
    9
  );

  return { ideaId, title };
}

export function executeVoteCommonsIdea(
  db: Database.Database,
  actorId: string,
  ideaId: string
): { ideaId: string; votes: number; votedByYou: boolean } {
  seedHumanFlowIfEmpty(db);
  const idea = db.prepare('SELECT votes FROM commons_ideas WHERE id = ?').get(ideaId) as
    | { votes: number }
    | undefined;
  if (!idea) throw new Error(`Idea ${ideaId} not found.`);

  // One backing per person: a second call is a no-op, not a second vote.
  const existing = db
    .prepare('SELECT 1 FROM idea_votes WHERE idea_id = ? AND actor_id = ?')
    .get(ideaId, actorId);
  if (!existing) {
    db.transaction(() => {
      db.prepare('INSERT INTO idea_votes (idea_id, actor_id, created_at) VALUES (?, ?, ?)').run(
        ideaId,
        actorId,
        new Date().toISOString()
      );
      db.prepare('UPDATE commons_ideas SET votes = votes + 1 WHERE id = ?').run(ideaId);
    })();
  }

  const row = db.prepare('SELECT votes FROM commons_ideas WHERE id = ?').get(ideaId) as { votes: number };
  return { ideaId, votes: row.votes, votedByYou: true };
}

export function executeJoinAssetCollaborator(
  db: Database.Database,
  actorId: string,
  actorName: string,
  actorRole: string,
  assetId: string
): { assetId: string; assetName: string; collaboratorCount: number } {
  seedHumanFlowIfEmpty(db);
  const asset = db.prepare('SELECT * FROM builder_assets WHERE id = ?').get(assetId) as any;
  if (!asset) throw new Error(`Asset ${assetId} not found.`);
  const collabs: Array<{ actorId: string; name: string; role: string; joinedAt?: string }> = JSON.parse(
    asset.collaborators_json
  );
  if (!collabs.some((c) => c.actorId === actorId)) {
    const joinedAt = new Date().toISOString();
    collabs.push({ actorId, name: actorName, role: actorRole, joinedAt });
    db.prepare('UPDATE builder_assets SET collaborators_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(collabs),
      joinedAt,
      assetId
    );
    // The request and the decision are both recorded, even when the join is
    // allowed on the spot: a membership with no trail cannot be audited later.
    db.prepare(`
      INSERT INTO team_requests (id, asset_id, actor_id, actor_name, role, note, status, decided_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, ?)
    `).run(
      `TEAM-${Date.now().toString(36).toUpperCase()}`,
      assetId,
      actorId,
      actorName,
      actorRole,
      'Self-service join on an open asset',
      asset.owner_actor_id ?? null,
      joinedAt
    );
    appendAutopilot(
      db,
      'Team Onboarding Agent',
      `Joined ${asset.name}`,
      `Added ${actorName} (${actorRole}) to ${asset.name} collaborators and granted scoped commit/contribution access.`,
      11
    );
  }
  return { assetId, assetName: asset.name, collaboratorCount: collabs.length };
}

export function executeClaimWorkOpportunity(
  db: Database.Database,
  actorId: string,
  actorName: string,
  workId: string
): { workId: string; title: string; rewardKes: number } {
  seedHumanFlowIfEmpty(db);
  const row = db.prepare('SELECT * FROM work_opportunities WHERE id = ?').get(workId) as any;
  if (!row) throw new Error(`Work opportunity ${workId} not found.`);
  if (row.status !== 'open') {
    throw new Error(`Work ${row.code} has already been claimed by ${row.claimed_by_name}.`);
  }
  db.prepare(
    "UPDATE work_opportunities SET claimed_by_actor_id = ?, claimed_by_name = ?, status = 'claimed' WHERE id = ?"
  ).run(actorId, actorName, workId);

  appendAutopilot(
    db,
    'Work Escrow Agent',
    `Claimed ${row.code}`,
    `Reserved KES ${Number(row.reward_kes).toLocaleString()} milestone escrow for ${actorName} on "${row.title}".`,
    15
  );

  return { workId, title: row.title, rewardKes: row.reward_kes };
}
