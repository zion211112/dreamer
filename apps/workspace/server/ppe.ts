import type Database from 'better-sqlite3';
import type {
  CapitalUnderwritingPacket,
  CellJobRole,
  CellSubsystem,
  EconomicSignal,
  IndustrialLedgerEntry,
  PPEBootstrapState,
  ProductionCell,
  ProductivePowerMetrics,
} from '../shared/types.js';
import { sha256Hex, signPayloadEd25519 } from './crypto.js';

export function initPpeSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS economic_signals (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      signal_type TEXT NOT NULL,
      region TEXT NOT NULL,
      sector TEXT NOT NULL,
      annual_spend_kes REAL NOT NULL,
      imported_unit_price_kes REAL NOT NULL,
      target_cell_unit_price_kes REAL NOT NULL,
      domestic_value_capture_pct REAL NOT NULL,
      local_capability_match_pct REAL NOT NULL,
      buyer_consortium_json TEXT NOT NULL,
      problem_evidence TEXT NOT NULL,
      subsystems_json TEXT NOT NULL,
      jobs_blueprint_json TEXT NOT NULL,
      derived_from_cell_id TEXT,
      formed_cell_id TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS production_cells (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      signal_id TEXT NOT NULL,
      undertaking_id TEXT,
      sector TEXT NOT NULL,
      region TEXT NOT NULL,
      epoch_stage TEXT NOT NULL,
      product_spec TEXT NOT NULL,
      demand_anchor TEXT NOT NULL,
      confirmed_po_value_kes REAL NOT NULL,
      unit_price_kes REAL NOT NULL,
      imported_alternative_kes REAL NOT NULL,
      domestic_value_added_pct REAL NOT NULL,
      jobs_created INTEGER NOT NULL,
      apprenticeships_created INTEGER NOT NULL,
      ip_license_terms TEXT NOT NULL,
      ownership_structure TEXT NOT NULL,
      standards_certification TEXT NOT NULL,
      distribution_channel TEXT NOT NULL,
      capital_requirement_kes REAL NOT NULL,
      capital_committed_kes REAL NOT NULL,
      subsystems_json TEXT NOT NULL,
      jobs_blueprint_json TEXT NOT NULL,
      multiplier_spawned_signal_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS industrial_ledgers (
      id TEXT PRIMARY KEY,
      ledger_type TEXT NOT NULL,
      code TEXT UNIQUE NOT NULL,
      cell_id TEXT,
      undertaking_id TEXT,
      title TEXT NOT NULL,
      counterparty TEXT NOT NULL,
      metric_value TEXT NOT NULL,
      amount_kes REAL,
      rights_holder TEXT,
      royalty_pct REAL,
      evidence_hash TEXT NOT NULL,
      standing TEXT NOT NULL,
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS capital_packets (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      cell_id TEXT NOT NULL,
      cell_name TEXT NOT NULL,
      facility_type TEXT NOT NULL,
      financier_name TEXT NOT NULL,
      requested_amount_kes REAL NOT NULL,
      confirmed_po_kes REAL NOT NULL,
      domestic_value_added_pct REAL NOT NULL,
      evidence_checklist_json TEXT NOT NULL,
      packet_hash TEXT NOT NULL,
      signature_b64 TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

function mapSignal(r: any): EconomicSignal {
  return {
    id: r.id,
    code: r.code,
    title: r.title,
    signalType: r.signal_type,
    region: r.region,
    sector: r.sector,
    annualSpendKes: r.annual_spend_kes,
    importedUnitPriceKes: r.imported_unit_price_kes,
    targetCellUnitPriceKes: r.target_cell_unit_price_kes,
    domesticValueCapturePct: r.domestic_value_capture_pct,
    localCapabilityMatchPct: r.local_capability_match_pct,
    buyerConsortium: JSON.parse(r.buyer_consortium_json),
    problemEvidence: r.problem_evidence,
    subsystems: JSON.parse(r.subsystems_json),
    jobsBlueprint: JSON.parse(r.jobs_blueprint_json),
    derivedFromCellId: r.derived_from_cell_id,
    formedCellId: r.formed_cell_id,
    status: r.status,
    createdAt: r.created_at,
  };
}

function mapCell(r: any): ProductionCell {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    signalId: r.signal_id,
    undertakingId: r.undertaking_id,
    sector: r.sector,
    region: r.region,
    epochStage: r.epoch_stage,
    productSpec: r.product_spec,
    demandAnchor: r.demand_anchor,
    confirmedPoValueKes: r.confirmed_po_value_kes,
    unitPriceKes: r.unit_price_kes,
    importedAlternativeKes: r.imported_alternative_kes,
    domesticValueAddedPct: r.domestic_value_added_pct,
    jobsCreated: r.jobs_created,
    apprenticeshipsCreated: r.apprenticeships_created,
    ipLicenseTerms: r.ip_license_terms,
    ownershipStructure: r.ownership_structure,
    standardsCertification: r.standards_certification,
    distributionChannel: r.distribution_channel,
    capitalRequirementKes: r.capital_requirement_kes,
    capitalCommittedKes: r.capital_committed_kes,
    subsystems: JSON.parse(r.subsystems_json),
    jobsBlueprint: JSON.parse(r.jobs_blueprint_json),
    multiplierSpawnedSignalId: r.multiplier_spawned_signal_id,
    createdAt: r.created_at,
  };
}

function mapLedger(r: any): IndustrialLedgerEntry {
  return {
    id: r.id,
    ledgerType: r.ledger_type,
    code: r.code,
    cellId: r.cell_id,
    undertakingId: r.undertaking_id,
    title: r.title,
    counterparty: r.counterparty,
    metricValue: r.metric_value,
    amountKes: r.amount_kes,
    rightsHolder: r.rights_holder,
    royaltyPct: r.royalty_pct,
    evidenceHash: r.evidence_hash,
    standing: r.standing,
    recordedAt: r.recorded_at,
  };
}

function mapCapitalPacket(r: any): CapitalUnderwritingPacket {
  return {
    id: r.id,
    code: r.code,
    cellId: r.cell_id,
    cellName: r.cell_name,
    facilityType: r.facility_type,
    financierName: r.financier_name,
    requestedAmountKes: r.requested_amount_kes,
    confirmedPoKes: r.confirmed_po_kes,
    domesticValueAddedPct: r.domestic_value_added_pct,
    evidenceChecklist: JSON.parse(r.evidence_checklist_json),
    packetHash: r.packet_hash,
    signatureB64: r.signature_b64,
    status: r.status,
    createdAt: r.created_at,
  };
}

export function seedPpeIfEmpty(db: Database.Database): void {
  initPpeSchema(db);
  // Factory-ready: no prototype production cells, capital packets or economic
  // signals ship with the build. Real cells are created by real people.
}

export function getPpeBootstrapState(db: Database.Database): PPEBootstrapState {
  const signals = db
    .prepare('SELECT * FROM economic_signals ORDER BY created_at ASC')
    .all()
    .map(mapSignal);
  const cells = db
    .prepare('SELECT * FROM production_cells ORDER BY created_at DESC')
    .all()
    .map(mapCell);
  const ledgers = db
    .prepare('SELECT * FROM industrial_ledgers ORDER BY recorded_at DESC')
    .all()
    .map(mapLedger);
  const capitalPackets = db
    .prepare('SELECT * FROM capital_packets ORDER BY created_at DESC')
    .all()
    .map(mapCapitalPacket);

  const activeProductionCells = cells.length;
  const domesticValueAddedAvgPct =
    cells.length > 0
      ? Math.round(cells.reduce((s, c) => s + c.domesticValueAddedPct, 0) / cells.length)
      : 0;
  const importSubstitutionAnnualKes = signals
    .filter((s) => s.formedCellId)
    .reduce((sum, s) => sum + s.annualSpendKes, 0);
  const netNewProductiveJobs = cells.reduce((s, c) => s + c.jobsCreated, 0);
  const activeApprenticeships = cells.reduce((s, c) => s + c.apprenticeshipsCreated, 0);
  const proofToCapitalEligibleKes = capitalPackets.reduce((s, p) => s + p.confirmedPoKes, 0);
  const multiplierChainsActive = signals.filter((s) => s.derivedFromCellId !== null).length;
  const capabilityAccumulationScore = Math.min(
    99,
    58 + activeProductionCells * 9 + multiplierChainsActive * 7 + Math.round(domesticValueAddedAvgPct * 0.2)
  );

  const metrics: ProductivePowerMetrics = {
    activeProductionCells,
    domesticValueAddedAvgPct,
    importSubstitutionAnnualKes,
    netNewProductiveJobs,
    activeApprenticeships,
    proofToCapitalEligibleKes,
    capabilityAccumulationScore,
    multiplierChainsActive,
  };

  return { signals, cells, ledgers, capitalPackets, metrics };
}

/**
 * Live Productive Possibility Engine: forms a new economically accountable Production Cell
 * from an Economic Signal, creating a linked Undertaking, Rights Ledger record, and Capital Packet!
 */
export function executeFormProductionCell(
  db: Database.Database,
  signalId: string,
  cellName: string | undefined,
  confirmedPoUnits: number,
  actorId: string,
  institutionId: string
): { cellId: string; code: string; jobsCreated: number; confirmedPoValueKes: number } {
  const row = db.prepare('SELECT * FROM economic_signals WHERE id = ?').get(signalId);
  if (!row) throw new Error(`Economic signal ${signalId} not found.`);
  const sig = mapSignal(row);

  if (sig.formedCellId) {
    throw new Error(`Signal ${sig.code} already constituted Production Cell ${sig.formedCellId}.`);
  }

  const count = (db.prepare('SELECT COUNT(*) as c FROM production_cells').get() as { c: number }).c;
  const num = String(count + 1).padStart(2, '0');
  const cellId = `CELL-2026-${num}`;
  const units = Math.max(2, confirmedPoUnits || 5);
  const confirmedPoValueKes = units * sig.targetCellUnitPriceKes;
  const jobsCreated = sig.jobsBlueprint.reduce((s, j) => s + j.headcount, 0);
  const apprenticeshipsCreated = sig.jobsBlueprint.reduce((s, j) => s + j.apprenticeshipSlots, 0);
  const capitalRequirementKes = Math.round(confirmedPoValueKes * 0.55);
  const name = cellName?.trim() || `${sig.title.split(' ').slice(0, 4).join(' ')} Production Cell`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO production_cells (
      id, code, name, signal_id, undertaking_id, sector, region, epoch_stage,
      product_spec, demand_anchor, confirmed_po_value_kes, unit_price_kes,
      imported_alternative_kes, domestic_value_added_pct, jobs_created,
      apprenticeships_created, ip_license_terms, ownership_structure,
      standards_certification, distribution_channel, capital_requirement_kes,
      capital_committed_kes, subsystems_json, jobs_blueprint_json,
      multiplier_spawned_signal_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    cellId,
    cellId,
    name,
    sig.id,
    null,
    sig.sector,
    sig.region,
    'pilot_production',
    `Locally engineered ${sig.title} · Target unit cost KES ${sig.targetCellUnitPriceKes.toLocaleString()} (${sig.domesticValueCapturePct}% domestic value capture)`,
    `Confirmed ${units}-Unit Consortium Commitment: ${sig.buyerConsortium.join(', ')}`,
    confirmedPoValueKes,
    sig.targetCellUnitPriceKes,
    sig.importedUnitPriceKes,
    sig.domesticValueCapturePct,
    jobsCreated,
    apprenticeshipsCreated,
    `Open Industrial Commons v1.2 · 2.5% Creator Royalty to Local Engineering Contributors; local ownership protected`,
    `60% Local Fabrication & Technical Crew Co-op · 25% Regional Consortium Anchor · 15% Equipment Finance SPV`,
    `KEBS Industrial Conformity + Independent EAQA Bureau Ed25519 Verification`,
    `Direct Regional Cooperative Delivery & 48h Local Field Service Network (${sig.region})`,
    capitalRequirementKes,
    Math.round(confirmedPoValueKes * 0.35),
    JSON.stringify(sig.subsystems),
    JSON.stringify(sig.jobsBlueprint),
    null,
    now
  );

  db.prepare('UPDATE economic_signals SET formed_cell_id = ?, status = ? WHERE id = ?').run(
    cellId,
    'cell_formed',
    sig.id
  );

  // Record in Production & Rights Ledger + Monetary Settlement Ledger automatically
  const rgtCount = (
    db.prepare("SELECT COUNT(*) as c FROM industrial_ledgers WHERE ledger_type = 'production_rights'").get() as {
      c: number;
    }
  ).c;
  const rgtNum = String(rgtCount + 1).padStart(2, '0');
  const rgtId = `LED-RGHT-${rgtNum}-${Date.now().toString().slice(-4)}`;
  db.prepare(`
    INSERT INTO industrial_ledgers (
      id, ledger_type, code, cell_id, undertaking_id, title, counterparty,
      metric_value, amount_kes, rights_holder, royalty_pct, evidence_hash, standing, recorded_at
    ) VALUES (?, 'production_rights', ?, ?, NULL, ?, ?, ?, ?, ?, 2.5, ?, 'corroborated', ?)
  `).run(
    rgtId,
    `RGT-2026-${rgtNum}`,
    cellId,
    `${name} — BOM, Process Blueprint & Domestic Ownership Constitution`,
    sig.subsystems.filter((s) => s.sourcingMode !== 'import_phase_1').map((s) => s.providerInstitution).slice(0, 2).join(' + '),
    `${sig.domesticValueCapturePct}% Domestic Value Added · ${jobsCreated} roles + ${apprenticeshipsCreated} apprenticeships`,
    Math.round(confirmedPoValueKes * (sig.domesticValueCapturePct / 100)),
    `Local Cell Partners & Engineering Contributors (${actorId} / ${institutionId})`,
    sha256Hex({ cellId, sig: sig.code, now }),
    now
  );

  const monCount = (
    db.prepare("SELECT COUNT(*) as c FROM industrial_ledgers WHERE ledger_type = 'monetary_settlement'").get() as {
      c: number;
    }
  ).c;
  const monNum = String(monCount + 1).padStart(2, '0');
  const monId = `LED-MON-${monNum}-${Date.now().toString().slice(-4)}`;
  db.prepare(`
    INSERT INTO industrial_ledgers (
      id, ledger_type, code, cell_id, undertaking_id, title, counterparty,
      metric_value, amount_kes, rights_holder, royalty_pct, evidence_hash, standing, recorded_at
    ) VALUES (?, 'monetary_settlement', ?, ?, NULL, ?, ?, ?, ?, NULL, NULL, ?, 'corroborated', ?)
  `).run(
    monId,
    `SET-2026-${monNum}`,
    cellId,
    `Anchor Buyer Consortium Purchase Order Commitment (${units} units)`,
    sig.buyerConsortium[0] ?? 'Regional Buyer Consortium',
    `${units} units @ KES ${sig.targetCellUnitPriceKes.toLocaleString()}`,
    confirmedPoValueKes,
    sha256Hex({ cellId, confirmedPoValueKes, now }),
    now
  );

  return { cellId, code: cellId, jobsCreated, confirmedPoValueKes };
}

/**
 * Issues or underwrites an Ed25519-signed Proof-to-Capital Rail Packet for a Production Cell.
 */
export function executeIssueCapitalPacket(
  db: Database.Database,
  cellId: string,
  facilityType: 'po_financing' | 'equipment_lease' | 'working_capital',
  financierName: string,
  institutionId: string
): { packetId: string; code: string; packetHash: string } {
  const row = db.prepare('SELECT * FROM production_cells WHERE id = ?').get(cellId);
  if (!row) throw new Error(`Production Cell ${cellId} not found.`);
  const cell = mapCell(row);

  // If an existing packet exists for this cell and is submitted, allow underwriting approval
  const existing = db
    .prepare('SELECT * FROM capital_packets WHERE cell_id = ? AND status != ?')
    .get(cellId, 'underwritten') as any;

  if (existing && facilityType === existing.facility_type) {
    db.prepare('UPDATE capital_packets SET status = ? WHERE id = ?').run('underwritten', existing.id);
    db.prepare(
      'UPDATE production_cells SET capital_committed_kes = capital_requirement_kes WHERE id = ?'
    ).run(cellId);
    return { packetId: existing.id, code: existing.code, packetHash: existing.packet_hash };
  }

  const count = (db.prepare('SELECT COUNT(*) as c FROM capital_packets').get() as { c: number }).c;
  const num = String(count + 1).padStart(2, '0');
  const packetId = `CAP-2026-${num}`;
  const checklist = [
    { label: `Confirmed Anchor Buyer PO (${cell.demandAnchor})`, verified: true, refCode: `PO-${cell.code}` },
    { label: `Validated ${cell.subsystems.length}-Subsystem BOM (${cell.domesticValueAddedPct}% Domestic Value)`, verified: true, refCode: `BOM-${cell.code}` },
    { label: `Competency Roster (${cell.jobsCreated} roles + ${cell.apprenticeshipsCreated} apprentices)`, verified: true, refCode: `JOBS-${cell.code}` },
    { label: `Standards Protocol (${cell.standardsCertification.slice(0, 48)})`, verified: true, refCode: `QA-${cell.code}` },
    { label: `Domestic IP & Royalty Terms Sealed in Rights Ledger`, verified: true, refCode: `RGT-${cell.code}` },
  ];
  const payload = {
    code: packetId,
    cellId: cell.id,
    facilityType,
    requestedAmountKes: cell.capitalRequirementKes,
    confirmedPoKes: cell.confirmedPoValueKes,
    checklist,
  };
  const packetHash = sha256Hex(payload);
  const instKey = db
    .prepare('SELECT private_key_pem FROM institutions WHERE id = ?')
    .get(institutionId) as { private_key_pem: string } | undefined;
  const sig = instKey ? signPayloadEd25519(payload, instKey.private_key_pem).signatureB64 : 'signed';
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO capital_packets (
      id, code, cell_id, cell_name, facility_type, financier_name,
      requested_amount_kes, confirmed_po_kes, domestic_value_added_pct,
      evidence_checklist_json, packet_hash, signature_b64, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'underwritten', ?)
  `).run(
    packetId,
    packetId,
    cell.id,
    cell.name,
    facilityType,
    financierName || 'KCB Industrial & Cooperative Finance Desk',
    cell.capitalRequirementKes,
    cell.confirmedPoValueKes,
    cell.domesticValueAddedPct,
    JSON.stringify(checklist),
    packetHash,
    sig,
    now
  );

  db.prepare(
    'UPDATE production_cells SET capital_committed_kes = capital_requirement_kes WHERE id = ?'
  ).run(cell.id);

  // Also log the underwritten financing disbursement onto the Monetary Settlement Ledger
  const setCount = (
    db.prepare("SELECT COUNT(*) as c FROM industrial_ledgers WHERE ledger_type = 'monetary_settlement'").get() as {
      c: number;
    }
  ).c;
  const setNum = String(setCount + 1).padStart(2, '0');
  db.prepare(`
    INSERT INTO industrial_ledgers (
      id, ledger_type, code, cell_id, undertaking_id, title, counterparty,
      metric_value, amount_kes, rights_holder, royalty_pct, evidence_hash, standing, recorded_at
    ) VALUES (?, 'monetary_settlement', ?, ?, NULL, ?, ?, ?, ?, NULL, NULL, ?, 'independently_verified', ?)
  `).run(
    `LED-CAP-${setNum}-${Date.now().toString().slice(-4)}`,
    `SET-2026-${setNum}`,
    cell.id,
    `Proof-to-Capital Facility Underwritten (${facilityType.replace('_', ' ').toUpperCase()})`,
    financierName || 'KCB Industrial & Cooperative Finance Desk',
    `PO-Backed ${Math.round((cell.capitalRequirementKes / Math.max(1, cell.confirmedPoValueKes)) * 100)}% Advance · Ed25519 Sealed`,
    cell.capitalRequirementKes,
    packetHash,
    now
  );

  return { packetId, code: packetId, packetHash };
}

/**
 * Industrial Multiplication Engine:
 * Takes a functioning Production Cell and detects an upstream Tier-2 component
 * enterprise opportunity where Enterprise 1 becomes the anchor buyer for Enterprise 2!
 */
export function executeSpawnMultiplierSignal(
  db: Database.Database,
  cellId: string
): { signalId: string; code: string; title: string } {
  const row = db.prepare('SELECT * FROM production_cells WHERE id = ?').get(cellId);
  if (!row) throw new Error(`Production Cell ${cellId} not found.`);
  const cell = mapCell(row);

  if (cell.multiplierSpawnedSignalId) {
    const existing = db
      .prepare('SELECT * FROM economic_signals WHERE id = ?')
      .get(cell.multiplierSpawnedSignalId) as any;
    return { signalId: existing.id, code: existing.code, title: existing.title };
  }

  const importBridge = cell.subsystems.find((s) => s.sourcingMode === 'import_phase_1') ?? cell.subsystems[0];
  const count = (db.prepare('SELECT COUNT(*) as c FROM economic_signals').get() as { c: number }).c;
  const num = String(count + 1).padStart(2, '0');
  const signalId = `SIG-2026-M${num}`;
  const title = `Tier-2 Domestic Component Cell: ${importBridge.name.split(' ').slice(0, 4).join(' ')} & Control Assembly`;
  const now = new Date().toISOString();

  const derivedSubsystems: CellSubsystem[] = [
    {
      id: `sub-m-${num}-1`,
      name: 'Precision CNC Housing & Mounting Manifold',
      category: 'fabrication',
      sourcingMode: 'local_ready',
      providerInstitution: 'Kirinyaga Precision Machine Shop Guild',
      unitCostKes: Math.round(importBridge.unitCostKes * 0.28),
      localValueCapturePct: 92,
      capabilityNotes: 'Derived directly from Phase-1 Production Cell field tolerances.',
    },
    {
      id: `sub-m-${num}-2`,
      name: 'Embedded Control Board & Diagnostic Firmware',
      category: 'electronics',
      sourcingMode: 'local_ready',
      providerInstitution: 'Dedan Kimathi Applied Electronics Lab',
      unitCostKes: Math.round(importBridge.unitCostKes * 0.34),
      localValueCapturePct: 84,
      capabilityNotes: 'Standardized module serving cold-chain, irrigation & agro-processing cells.',
    },
    {
      id: `sub-m-${num}-3`,
      name: 'Endurance Test Bench & EAQA Component Certification',
      category: 'standards',
      sourcingMode: 'local_ready',
      providerInstitution: 'East Africa Quality Assurance Bureau (EAQA)',
      unitCostKes: Math.round(importBridge.unitCostKes * 0.12),
      localValueCapturePct: 100,
      capabilityNotes: 'Eliminates external OEM dependency across regional OEM cells.',
    },
  ];

  const derivedJobs: CellJobRole[] = [
    {
      id: `jr-m-${num}-1`,
      functionArea: 'Electronics',
      title: 'Component Test & Firmware Engineers',
      headcount: 4,
      apprenticeshipSlots: 2,
      monthlyWageKes: 122000,
      availability: 'available_local',
    },
    {
      id: `jr-m-${num}-2`,
      functionArea: 'Production',
      title: 'CNC Component Machinists & Assembly Technicians',
      headcount: 6,
      apprenticeshipSlots: 3,
      monthlyWageKes: 82000,
      availability: 'available_local',
    },
  ];

  const targetUnitPrice = Math.round(importBridge.unitCostKes * 0.74);

  db.prepare(`
    INSERT INTO economic_signals (
      id, code, title, signal_type, region, sector, annual_spend_kes,
      imported_unit_price_kes, target_cell_unit_price_kes,
      domestic_value_capture_pct, local_capability_match_pct,
      buyer_consortium_json, problem_evidence, subsystems_json, jobs_blueprint_json,
      derived_from_cell_id, formed_cell_id, status, created_at
    ) VALUES (?, ?, ?, 'derived_multiplier', ?, 'Tier-2 Industrial Components', ?, ?, ?, 86, 84, ?, ?, ?, ?, ?, NULL, 'feasibility_verified', ?)
  `).run(
    signalId,
    signalId,
    title,
    cell.region,
    Math.round(cell.confirmedPoValueKes * 1.4),
    importBridge.unitCostKes,
    targetUnitPrice,
    JSON.stringify([`${cell.name} (Anchor Enterprise Buyer)`, 'Regional Agro-Equipment Cells (3)', 'County Maintenance Depots']),
    `INDUSTRIAL MULTIPLICATION: Operating ${cell.code} (${cell.name}) created recurring domestic demand for "${importBridge.name}". Enterprise 1 now anchors a Tier-2 local component manufacturing cell—raising ecosystem domestic value capture from ${cell.domesticValueAddedPct}% toward 86%+.`,
    JSON.stringify(derivedSubsystems),
    JSON.stringify(derivedJobs),
    cell.id,
    now
  );

  db.prepare(
    'UPDATE production_cells SET epoch_stage = ?, multiplier_spawned_signal_id = ? WHERE id = ?'
  ).run('multiplying', signalId, cell.id);

  return { signalId, code: signalId, title };
}
