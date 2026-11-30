import type Database from 'better-sqlite3';
import { generateInstitutionKeypair, sha256Hex } from './crypto.js';
import type {
  AgentAutopilotRun,
  AssetInvestment,
  BuilderAsset,
  CommonsIdea,
  HumanFlowBootstrapState,
  UserWallet,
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
      owner_actor_id TEXT NOT NULL,
      owner_name TEXT NOT NULL,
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
      posted_by_actor_id TEXT NOT NULL,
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
  `);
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

  // 1. Ensure flagship human institutions & personas (Kemoly + Christine) exist idempotently
  const aptKeys = generateInstitutionKeypair();
  const comKeys = generateInstitutionKeypair();

  db.prepare(`
    INSERT OR IGNORE INTO institutions (
      id, code, name, kind, jurisdiction, public_key_fingerprint,
      public_key_pem, private_key_pem, accent_role, description
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'INST-APTLABS',
    'APTLABS',
    'APT-LABS Builders Studio',
    'studio_collective',
    'Nairobi & Kirinyaga, Kenya',
    aptKeys.fingerprint,
    aptKeys.publicKeyPem,
    aptKeys.privateKeyPem,
    'authority',
    'Core software, operating-system, and productive asset engineering collective building BenbenOS and APT-LABS.'
  );

  db.prepare(`
    INSERT OR IGNORE INTO institutions (
      id, code, name, kind, jurisdiction, public_key_fingerprint,
      public_key_pem, private_key_pem, accent_role, description
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'INST-COMMONS',
    'COMMONS',
    'Civic Capital & Sociology Commons',
    'civic_commons',
    'East Africa',
    comKeys.fingerprint,
    comKeys.publicKeyPem,
    comKeys.privateKeyPem,
    'verified',
    'Community capital backers, sociologists, and applied researchers funding and studying productive local enterprises.'
  );

  const fullBuilderPerms = JSON.stringify([
    'authorise_undertaking',
    'bind_commitment',
    'resolve_encumbrance',
    'resolve_sync_conflict',
    'submit_claim',
    'verify_claim',
    'link_erp',
    'publish_knowledge',
    'studio_edit',
    'studio_publish',
    'connect_dispatch',
    'create_intention',
    'report_need',
  ]);

  db.prepare(`
    INSERT OR IGNORE INTO actors (
      id, name, role, institution_id, actor_type, monogram,
      capabilities_json, certifications_json, permissions_json, summary
    ) VALUES (?, ?, ?, ?, 'human', ?, ?, ?, ?, ?)
  `).run(
    'ACT-KEMOLY',
    'Kemoly',
    'Systems Builder & Founder',
    'INST-APTLABS',
    'KM',
    JSON.stringify(['systems_architecture', 'benbenos_kernel', 'product_design', 'asset_minting']),
    JSON.stringify(['APT-LABS Core Architect', 'BenbenOS Maintainer']),
    fullBuilderPerms,
    'Builds BenbenOS and the APT-LABS platform, ships verified commits, mints productive asset units, and collaborates across engineering & open work.'
  );

  db.prepare(`
    INSERT OR IGNORE INTO actors (
      id, name, role, institution_id, actor_type, monogram,
      capabilities_json, certifications_json, permissions_json, summary
    ) VALUES (?, ?, ?, ?, 'human', ?, ?, ?, ?, ?)
  `).run(
    'ACT-CHRISTINE',
    'Christine',
    'Capital Backer & Sociologist',
    'INST-COMMONS',
    'CH',
    JSON.stringify(['sociology_research', 'impact_underwriting', 'community_governance', 'ethnography']),
    JSON.stringify(['Applied Sociology Fellow', 'Verified Community Backer']),
    fullBuilderPerms,
    'Funds local software and industrial assets, stewards the Sociology Commons, and contributes research & field insight to community enterprises.'
  );

  const now = new Date().toISOString();

  // Backfill: intake runs through `submit_intention`, which requires `report_need`.
  // Databases seeded before that rename only carry `create_intention`, so grant it idempotently.
  for (const actorId of ['ACT-KEMOLY', 'ACT-CHRISTINE']) {
    const row = db.prepare('SELECT permissions_json FROM actors WHERE id = ?').get(actorId) as
      | { permissions_json: string }
      | undefined;
    if (!row) continue;
    const perms: string[] = JSON.parse(row.permissions_json);
    if (perms.includes('report_need')) continue;
    db.prepare('UPDATE actors SET permissions_json = ? WHERE id = ?').run(
      JSON.stringify([...perms, 'report_need']),
      actorId
    );
  }

  // 2. Seed wallets
  const insertWallet = db.prepare(`
    INSERT OR IGNORE INTO user_wallets (actor_id, cash_kes, minted_units, invested_kes, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  insertWallet.run('ACT-KEMOLY', 185000, 8200, 95000, now);
  insertWallet.run('ACT-CHRISTINE', 620000, 420, 485000, now);
  insertWallet.run('ACT-WANJIKU', 410000, 1150, 260000, now);

  // Idempotent: keeps a claimable job that matches the learning-shell proposal open on
  // both fresh and already-seeded databases (the block below returns early when assets exist).
  db.prepare(`
    INSERT OR IGNORE INTO work_opportunities (
      id, code, title, community, asset_id, asset_name, reward_kes,
      commitment_type, description, posted_by_actor_id, claimed_by_actor_id,
      claimed_by_name, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'open', ?)
  `).run(
    'WRK-05',
    'WORK-105',
    'BenbenOS Learning Shell: cognitive-load pacing module',
    'Builders',
    'ASSET-BENBENOS',
    'BenbenOS',
    120000,
    'Sprint · 6 days',
    'Ship the scheduling core of a learning shell: retrieval prompts on a forgetting curve, scaffold fading per skill, and one provenance entry per attempt. Pays KES 120,000 + 90 minted BenbenOS units on a verified completion claim.',
    'ACT-KEMOLY',
    new Date().toISOString()
  );

  const assetCount = (db.prepare('SELECT COUNT(*) as c FROM builder_assets').get() as { c: number }).c;
  if (assetCount > 0) return;

  // 3. Seed flagship builder & community assets (BenbenOS, APT-LABS, Cold-Chain Cell, Sociology Atlas)
  const insertAsset = db.prepare(`
    INSERT INTO builder_assets (
      id, code, name, tagline, category, owner_actor_id, owner_name, version,
      progress_pct, commits_count, minted_units, unit_price_kes,
      funding_goal_kes, funding_raised_kes, open_roles_json, collaborators_json,
      latest_commit_msg, latest_commit_hash, linked_cell_id, status, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertAsset.run(
    'ASSET-BENBENOS',
    'BENBEN-OS',
    'BenbenOS',
    'Minimalist sovereign operating system & composable micro-kernel for local builders.',
    'software',
    'ACT-KEMOLY',
    'Kemoly',
    'v0.9.4',
    74,
    142,
    2400,
    1250,
    3000000,
    1850000,
    JSON.stringify(['Rust Window Compositor Engineer', 'Typography & Motion Designer']),
    JSON.stringify([
      { actorId: 'ACT-KEMOLY', name: 'Kemoly', role: 'Lead Architect' },
      { actorId: 'ACT-PETER', name: 'Peter Kamau', role: 'Field Hardware Tester' },
    ]),
    'feat(compositor): sub-4ms frame pacing & golden-grid surface allocator',
    sha256Hex('benbenos-commit-142'),
    null,
    'building',
    '2026-11-26T08:15:00Z'
  );

  insertAsset.run(
    'ASSET-APTLABS',
    'APTLABS-OS',
    'APT-LABS Workspace',
    'Productive power infrastructure turning ideas, verified commits, and capital into real assets.',
    'platform',
    'ACT-KEMOLY',
    'Kemoly',
    'v2.4.0',
    88,
    318,
    5800,
    1500,
    5000000,
    4200000,
    JSON.stringify(['Applied Graph Economist', 'Community Onboarding Lead']),
    JSON.stringify([
      { actorId: 'ACT-KEMOLY', name: 'Kemoly', role: 'Founder & Builder' },
      { actorId: 'ACT-CHRISTINE', name: 'Christine', role: 'Sociology & Capital Advisor' },
      { actorId: 'ACT-WANJIKU', name: 'Dr. Wanjiku Njoroge', role: 'Institutional Pilot Lead' },
    ]),
    'feat(autopilot): silent Ed25519 receipting & one-tap commit minting flow',
    sha256Hex('aptlabs-commit-318'),
    null,
    'funding',
    '2026-11-26T09:05:00Z'
  );

  insertAsset.run(
    'ASSET-COLDCHAIN',
    'MK-CC500',
    'Mt. Kenya Solar Cold-Chain Cell',
    '500L solar-direct dairy & vaccine chillers built at 68% domestic value in Kirinyaga.',
    'industrial',
    'ACT-WANJIKU',
    'Dr. Wanjiku Njoroge',
    'v1.2.0',
    68,
    54,
    3100,
    2480,
    14880000,
    9200000,
    JSON.stringify(['Solar Refrigeration Commissioning Tech', 'Cooperative Field Coordinator']),
    JSON.stringify([
      { actorId: 'ACT-WANJIKU', name: 'Dr. Wanjiku Njoroge', role: 'Cell Sponsor' },
      { actorId: 'ACT-CHRISTINE', name: 'Christine', role: 'Impact Backer' },
    ]),
    'verify(eaqa): 4.0°C thermal pull-down certified on batch 01 prototype',
    sha256Hex('coldchain-commit-54'),
    'CELL-2026-01',
    'funding',
    '2026-11-25T16:40:00Z'
  );

  insertAsset.run(
    'ASSET-SOCIO-ATLAS',
    'SOCIO-EA',
    'East Africa Sociology & Trust Atlas',
    'Field sociology study mapping how cooperative ownership accelerates local prosperity.',
    'research',
    'ACT-CHRISTINE',
    'Christine',
    'v1.1.0',
    62,
    39,
    980,
    800,
    900000,
    480000,
    JSON.stringify(['Rural Ethnography Fellow', 'Swahili & Kikuyu Qualitative Coder']),
    JSON.stringify([
      { actorId: 'ACT-CHRISTINE', name: 'Christine', role: 'Principal Sociologist' },
    ]),
    'publish(field-notes): 14 Kirinyaga dairy cooperative trust interviews synthesized',
    sha256Hex('socio-atlas-commit-39'),
    null,
    'building',
    '2026-11-26T07:30:00Z'
  );

  // 4. Seed initial investments (Christine's live portfolio)
  const insertInv = db.prepare(`
    INSERT INTO asset_investments (
      id, asset_id, asset_name, investor_actor_id, investor_name,
      amount_kes, units_allocated, tx_hash, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertInv.run(
    'INV-2026-01',
    'ASSET-BENBENOS',
    'BenbenOS',
    'ACT-CHRISTINE',
    'Christine',
    250000,
    200,
    sha256Hex('inv-christine-benbenos'),
    '2026-11-22T11:20:00Z'
  );
  insertInv.run(
    'INV-2026-02',
    'ASSET-APTLABS',
    'APT-LABS Workspace',
    'ACT-CHRISTINE',
    'Christine',
    150000,
    100,
    sha256Hex('inv-christine-aptlabs'),
    '2026-11-24T14:05:00Z'
  );
  insertInv.run(
    'INV-2026-03',
    'ASSET-COLDCHAIN',
    'Mt. Kenya Solar Cold-Chain Cell',
    'ACT-CHRISTINE',
    'Christine',
    85000,
    34,
    sha256Hex('inv-christine-coldchain'),
    '2026-11-25T09:50:00Z'
  );

  // 5. Seed Commons Ideas & Sociology discussions
  const insertIdea = db.prepare(`
    INSERT INTO commons_ideas (
      id, author_actor_id, author_name, author_role, community, title, body,
      seeking_collaborators, votes, linked_asset_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertIdea.run(
    'IDEA-01',
    'ACT-KEMOLY',
    'Kemoly',
    'Systems Builder & Founder',
    'Builders',
    'BenbenOS v1.0: Zero-Bloat Local-First Shell for African Builders',
    'We just cut BenbenOS frame latency under 4ms. Looking for one systems engineer and one interaction designer to co-author the modular app launcher. Verified commits automatically mint BenbenOS creator units.',
    1,
    19,
    'ASSET-BENBENOS',
    '2026-11-26T08:20:00Z'
  );

  insertIdea.run(
    'IDEA-02',
    'ACT-CHRISTINE',
    'Christine',
    'Capital Backer & Sociologist',
    'Sociology',
    'Why Community Ownership Beats Extractive Platforms in Rural Cooperatives',
    'Across 14 field interviews in Kirinyaga and Nyeri, cooperatives adopt new technical tools 3.4× faster when royalty rights and data remain visibly owned by local creators rather than opaque external platforms.',
    1,
    27,
    'ASSET-SOCIO-ATLAS',
    '2026-11-25T18:10:00Z'
  );

  insertIdea.run(
    'IDEA-03',
    'ACT-CHRISTINE',
    'Christine',
    'Capital Backer & Sociologist',
    'Sociology',
    'Open Reading Circle: Social Capital, Trust Networks & Productive Commons',
    'Inviting sociologists, community organizers, and builders to map informal trust practices (chamas, harambee, guild apprenticeships) so APT-LABS workflows reflect real human reciprocity rather than cold corporate bureaucracy.',
    1,
    15,
    'ASSET-SOCIO-ATLAS',
    '2026-11-24T15:30:00Z'
  );

  insertIdea.run(
    'IDEA-04',
    'ACT-KEMOLY',
    'Kemoly',
    'Systems Builder & Founder',
    'Open Ideas',
    'Let Background Agents Handle 90% of Ledger & Compliance Paperwork',
    'Proposal: Builders should only click "Push Commit" and backers should only click "Back Project". Autonomous agents should quietly sign Ed25519 receipts, compute royalties, and keep all three authoritative ledgers reconciled.',
    0,
    31,
    'ASSET-APTLABS',
    '2026-11-26T09:10:00Z'
  );

  // 6. Seed Paid Work Opportunities (for Kemoly, Christine, and collaborators!)
  const insertWork = db.prepare(`
    INSERT INTO work_opportunities (
      id, code, title, community, asset_id, asset_name, reward_kes,
      commitment_type, description, posted_by_actor_id, claimed_by_actor_id,
      claimed_by_name, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertWork.run(
    'WRK-01',
    'WORK-101',
    'BenbenOS Modular Dock & Smooth Gesture Engine',
    'Builders',
    'ASSET-BENBENOS',
    'BenbenOS',
    85000,
    'Milestone · 5 days',
    'Implement fluid 60fps workspace dock transitions and keyboard-first launcher inside BenbenOS v0.9.5. Pays KES 85,000 + 60 minted BenbenOS units on merge.',
    'ACT-KEMOLY',
    null,
    null,
    'open',
    '2026-11-25T10:00:00Z'
  );

  insertWork.run(
    'WRK-02',
    'WORK-102',
    'Field Sociology Report: Youth Apprenticeships in Solar Cold-Chain',
    'Sociology',
    'ASSET-COLDCHAIN',
    'Mt. Kenya Solar Cold-Chain Cell',
    65000,
    'Research Brief · 1 week',
    'Interview 8 incoming TVET apprentices and dairy cooperative elders in Kirinyaga to identify retention barriers and social-support structures.',
    'ACT-WANJIKU',
    null,
    null,
    'open',
    '2026-11-25T13:30:00Z'
  );

  insertWork.run(
    'WRK-03',
    'WORK-103',
    'APT-LABS One-Tap Investor Onboarding & M-Pesa Rail UX',
    'Builders',
    'ASSET-APTLABS',
    'APT-LABS Workspace',
    95000,
    'Sprint · 4 days',
    'Refine instant deposit confirmation, clean portfolio receipt cards, and zero-jargon status messages for everyday backers.',
    'ACT-CHRISTINE',
    null,
    null,
    'open',
    '2026-11-26T07:45:00Z'
  );

  insertWork.run(
    'WRK-04',
    'WORK-104',
    'Community Ethics & Non-Extractive Royalty Charter (Plain Language)',
    'Sociology',
    'ASSET-SOCIO-ATLAS',
    'East Africa Sociology & Trust Atlas',
    45000,
    'Editorial · 3 days',
    'Translate our technical IP & royalty safeguards into a crystal-clear 1-page charter in English and Swahili for local creators.',
    'ACT-CHRISTINE',
    null,
    null,
    'open',
    '2026-11-26T08:30:00Z'
  );

  // 7. Seed quiet background autopilot runs
  appendAutopilot(
    db,
    'Ledger Sync Agent',
    'BenbenOS commit #142',
    'Signed Ed25519 receipt, minted +40 BenbenOS build units, and synced Production & Rights Ledger.',
    18
  );
  appendAutopilot(
    db,
    'Capital Readiness Agent',
    'Mt. Kenya Cold-Chain Cell',
    'Compiled 5-point underwriting dossier & matched 3 cooperative lenders automatically.',
    35
  );
  appendAutopilot(
    db,
    'Collaborator Match Agent',
    'Sociology Commons · IDEA-02',
    'Linked Christine’s cooperative trust study to Mt. Kenya Cold-Chain onboarding work.',
    12
  );
}

export function getHumanFlowBootstrapState(db: Database.Database, actorId: string): HumanFlowBootstrapState {
  seedHumanFlowIfEmpty(db);

  const now = new Date().toISOString();
  db.prepare(
    'INSERT OR IGNORE INTO user_wallets (actor_id, cash_kes, minted_units, invested_kes, updated_at) VALUES (?, 150000, 100, 0, ?)'
  ).run(actorId, now);

  const mapWallet = (r: any): UserWallet => ({
    actorId: r.actor_id,
    cashKes: r.cash_kes,
    mintedUnits: r.minted_units,
    investedKes: r.invested_kes,
    updatedAt: r.updated_at,
  });

  const walletRow = db.prepare('SELECT * FROM user_wallets WHERE actor_id = ?').get(actorId);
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

  return {
    wallet: mapWallet(walletRow),
    allWallets,
    assets,
    investments,
    ideas,
    opportunities,
    autopilotLog,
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
  rail = 'M-Pesa Instant Rail'
): { actorId: string; addedKes: number; newBalanceKes: number } {
  seedHumanFlowIfEmpty(db);
  const cleanAmt = Math.max(1000, Math.round(Number(amountKes) || 50000));
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO user_wallets (actor_id, cash_kes, minted_units, invested_kes, updated_at)
    VALUES (?, ?, 0, 0, ?)
    ON CONFLICT(actor_id) DO UPDATE SET cash_kes = cash_kes + ?, updated_at = ?
  `).run(actorId, cleanAmt, now, cleanAmt, now);

  const wallet = db.prepare('SELECT cash_kes FROM user_wallets WHERE actor_id = ?').get(actorId) as { cash_kes: number };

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
    `Verified ${rail} settlement for ${actorName} and reconciled Monetary Settlement Ledger.`,
    10
  );

  return { actorId, addedKes: cleanAmt, newBalanceKes: wallet.cash_kes };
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
  ideaId: string
): { ideaId: string; votes: number } {
  seedHumanFlowIfEmpty(db);
  db.prepare('UPDATE commons_ideas SET votes = votes + 1 WHERE id = ?').run(ideaId);
  const row = db.prepare('SELECT votes FROM commons_ideas WHERE id = ?').get(ideaId) as { votes: number } | undefined;
  if (!row) throw new Error(`Idea ${ideaId} not found.`);
  return { ideaId, votes: row.votes };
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
  const collabs: Array<{ actorId: string; name: string; role: string }> = JSON.parse(asset.collaborators_json);
  if (!collabs.some((c) => c.actorId === actorId)) {
    collabs.push({ actorId, name: actorName, role: actorRole });
    db.prepare('UPDATE builder_assets SET collaborators_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(collabs),
      new Date().toISOString(),
      assetId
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
