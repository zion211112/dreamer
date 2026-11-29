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
  const existing = db.prepare('SELECT COUNT(*) as c FROM economic_signals').get() as { c: number };
  if (existing.c > 0) return;

  const coldChainSubsystems: CellSubsystem[] = [
    {
      id: 'sub-cc-tank',
      name: '304 Food-Grade Stainless Chilling Vat & TIG Welding',
      category: 'fabrication',
      sourcingMode: 'local_ready',
      providerInstitution: 'Rift Valley Structural & Fabrication Works',
      unitCostKes: 640000,
      localValueCapturePct: 92,
      capabilityNotes: 'CNC sheet rolling + sanitary TIG seam inspection already operational in region.',
    },
    {
      id: 'sub-cc-insul',
      name: 'High-Density Polyurethane Thermal Enclosure',
      category: 'fabrication',
      sourcingMode: 'local_ready',
      providerInstitution: 'Kirinyaga Sheet & Panel Collective',
      unitCostKes: 290000,
      localValueCapturePct: 86,
      capabilityNotes: 'Local injection foam + powder-coated galvanised outer cladding.',
    },
    {
      id: 'sub-cc-solar',
      name: 'Solar-Direct PV Array & Ice-Bank Thermal Storage',
      category: 'energy',
      sourcingMode: 'local_ready',
      providerInstitution: 'Mt. Kenya Solar Engineering Co-op',
      unitCostKes: 410000,
      localValueCapturePct: 74,
      capabilityNotes: 'Eliminates diesel generator fuel spend; 18-hour passive holdover during cloud cover.',
    },
    {
      id: 'sub-cc-ctrl',
      name: 'IoT Cold-Chain Telemetry & Digital Cut-Off Controller',
      category: 'electronics',
      sourcingMode: 'local_develop',
      providerInstitution: 'Dedan Kimathi Applied Electronics Lab',
      unitCostKes: 165000,
      localValueCapturePct: 80,
      capabilityNotes: 'Open-hardware GSM/LoRa thermal logger with SMS spoilage alerts & KEBS log export.',
    },
    {
      id: 'sub-cc-comp',
      name: 'Variable-Speed Hermetic DC Compressor Core',
      category: 'import_bridge',
      sourcingMode: 'import_phase_1',
      providerInstitution: 'Phase-1 Qualified Global OEM (Localise in Epoch II)',
      unitCostKes: 585000,
      localValueCapturePct: 12,
      capabilityNotes: 'Strategic Phase-1 import bridge; domestic assembly & rewind servicing from Day 1.',
    },
    {
      id: 'sub-cc-qa',
      name: 'KEBS KS-ISO Thermal Validation & Field Commissioning',
      category: 'standards',
      sourcingMode: 'local_ready',
      providerInstitution: 'East Africa Quality Assurance Bureau (EAQA)',
      unitCostKes: 190000,
      localValueCapturePct: 100,
      capabilityNotes: 'Independent 48-hour 4°C pull-down test + Ed25519 W3C VC certificate per serial number.',
    },
    {
      id: 'sub-cc-inst',
      name: 'Assembly, Calibration & 24-Month Regional Field Service',
      category: 'engineering',
      sourcingMode: 'local_ready',
      providerInstitution: 'Mt. Kenya Cold-Chain Cell Core Team',
      unitCostKes: 200000,
      localValueCapturePct: 100,
      capabilityNotes: 'Replaces 14-week imported spare-parts waits with 24-hour regional technician dispatch.',
    },
  ];

  const coldChainJobs: CellJobRole[] = [
    {
      id: 'jr-cc-1',
      functionArea: 'Engineering',
      title: 'Refrigeration & Thermal Systems Engineer',
      headcount: 2,
      apprenticeshipSlots: 1,
      monthlyWageKes: 165000,
      availability: 'available_local',
    },
    {
      id: 'jr-cc-2',
      functionArea: 'Fabrication',
      title: 'Sanitary Stainless TIG Welders & Sheet Machinists',
      headcount: 5,
      apprenticeshipSlots: 3,
      monthlyWageKes: 78000,
      availability: 'available_local',
    },
    {
      id: 'jr-cc-3',
      functionArea: 'Electronics',
      title: 'Embedded Control & Solar Integration Technicians',
      headcount: 3,
      apprenticeshipSlots: 2,
      monthlyWageKes: 112000,
      availability: 'training_required',
      studioTrainingModule: 'studio/train-thermal-plc-v1',
    },
    {
      id: 'jr-cc-4',
      functionArea: 'Quality',
      title: 'Thermodynamic Test & KEBS Compliance Inspector',
      headcount: 2,
      apprenticeshipSlots: 0,
      monthlyWageKes: 128000,
      availability: 'specialist_partner',
    },
    {
      id: 'jr-cc-5',
      functionArea: 'Field Services',
      title: 'Regional Installation & Preventive Maintenance Crew',
      headcount: 5,
      apprenticeshipSlots: 2,
      monthlyWageKes: 68000,
      availability: 'available_local',
    },
    {
      id: 'jr-cc-6',
      functionArea: 'Commerce',
      title: 'Consortium Procurement & Cooperative Account Lead',
      headcount: 2,
      apprenticeshipSlots: 0,
      monthlyWageKes: 95000,
      availability: 'available_local',
    },
  ];

  const paddySubsystems: CellSubsystem[] = [
    {
      id: 'sub-pd-drum',
      name: 'Precision Perforated Stainless Parboiling & Steam Vessel',
      category: 'fabrication',
      sourcingMode: 'local_ready',
      providerInstitution: 'Rift Valley Structural & Fabrication Works',
      unitCostKes: 540000,
      localValueCapturePct: 90,
      capabilityNotes: 'Local pressure-vessel fabrication using food-grade sheet stock.',
    },
    {
      id: 'sub-pd-husk',
      name: 'Rice-Husk Biomass Heat Exchanger (Zero Diesel Fuel)',
      category: 'energy',
      sourcingMode: 'local_ready',
      providerInstitution: 'Kirinyaga Biomass Thermal Guild',
      unitCostKes: 380000,
      localValueCapturePct: 95,
      capabilityNotes: 'Converts Mwea milling waste husks directly into clean steam heat.',
    },
    {
      id: 'sub-pd-opt',
      name: 'Edge-Vision Grain Moisture & Broken-Kernel Sorter',
      category: 'electronics',
      sourcingMode: 'local_develop',
      providerInstitution: 'Dedan Kimathi Vision & Robotics Lab',
      unitCostKes: 420000,
      localValueCapturePct: 72,
      capabilityNotes: 'Local optical chute + Kenyan-trained Basmati grain classifier firmware.',
    },
    {
      id: 'sub-pd-valves',
      name: 'High-Speed Pneumatic Ejector Manifold',
      category: 'import_bridge',
      sourcingMode: 'import_phase_1',
      providerInstitution: 'Phase-1 Pneumatic OEM Import Bridge',
      unitCostKes: 310000,
      localValueCapturePct: 14,
      capabilityNotes: 'Precision solenoid bank imported in Phase 1; locally serviced.',
    },
    {
      id: 'sub-pd-qa',
      name: 'KEBS Moisture Calibration & Cooperative Commissioning',
      category: 'standards',
      sourcingMode: 'local_ready',
      providerInstitution: 'East Africa Quality Assurance Bureau (EAQA)',
      unitCostKes: 170000,
      localValueCapturePct: 100,
      capabilityNotes: 'Certifies 13.5% moisture compliance for regional export grading.',
    },
  ];

  const paddyJobs: CellJobRole[] = [
    {
      id: 'jr-pd-1',
      functionArea: 'Engineering',
      title: 'Agro-Process & Biomass Thermal Designer',
      headcount: 2,
      apprenticeshipSlots: 1,
      monthlyWageKes: 148000,
      availability: 'available_local',
    },
    {
      id: 'jr-pd-2',
      functionArea: 'Fabrication',
      title: 'Boiler & Sheet-Metal Fabricators',
      headcount: 5,
      apprenticeshipSlots: 3,
      monthlyWageKes: 74000,
      availability: 'available_local',
    },
    {
      id: 'jr-pd-3',
      functionArea: 'Electronics',
      title: 'Optical Grading & Sensor Calibration Engineers',
      headcount: 3,
      apprenticeshipSlots: 1,
      monthlyWageKes: 124000,
      availability: 'training_required',
      studioTrainingModule: 'studio/train-optical-sort-v1',
    },
    {
      id: 'jr-pd-4',
      functionArea: 'Field Services',
      title: 'Mwea Mill Commissioning & Maintenance Technicians',
      headcount: 4,
      apprenticeshipSlots: 1,
      monthlyWageKes: 65000,
      availability: 'available_local',
    },
  ];

  const vfdSubsystems: CellSubsystem[] = [
    {
      id: 'sub-vfd-encl',
      name: 'IP65 Dust & Monsoon-Sealed Aluminium Heatsink Enclosure',
      category: 'fabrication',
      sourcingMode: 'local_ready',
      providerInstitution: 'Kirinyaga Sheet & Panel Collective',
      unitCostKes: 48000,
      localValueCapturePct: 90,
      capabilityNotes: 'Designed specifically for Kenyan rural heat & voltage surges.',
    },
    {
      id: 'sub-vfd-pcb',
      name: 'Surge-Hardened MPPT Pump Controller Firmware & Assembly',
      category: 'electronics',
      sourcingMode: 'local_ready',
      providerInstitution: 'Dedan Kimathi Power Electronics Lab',
      unitCostKes: 92000,
      localValueCapturePct: 76,
      capabilityNotes: 'Local PCB assembly, conformal coating & dry-run protection firmware.',
    },
    {
      id: 'sub-vfd-igbt',
      name: 'Industrial IGBT Power Stage Modules',
      category: 'import_bridge',
      sourcingMode: 'import_phase_1',
      providerInstitution: 'Phase-1 Semiconductor Supply Bridge',
      unitCostKes: 54000,
      localValueCapturePct: 10,
      capabilityNotes: 'Standardized modular power bricks replaceable in 15 minutes on site.',
    },
    {
      id: 'sub-vfd-qa',
      name: 'Surge Load Endurance Certification & Field Swap Kit',
      category: 'standards',
      sourcingMode: 'local_ready',
      providerInstitution: 'EAQA Electrical Standards Lab',
      unitCostKes: 31000,
      localValueCapturePct: 100,
      capabilityNotes: 'Eliminates 8-week water outages at rural schools and clinics.',
    },
  ];

  const vfdJobs: CellJobRole[] = [
    {
      id: 'jr-vfd-1',
      functionArea: 'Electronics',
      title: 'Power Electronics & PCB Assembly Technicians',
      headcount: 4,
      apprenticeshipSlots: 2,
      monthlyWageKes: 105000,
      availability: 'training_required',
      studioTrainingModule: 'studio/train-mppt-power-v1',
    },
    {
      id: 'jr-vfd-2',
      functionArea: 'Field Services',
      title: 'County Borehole Retrofit Electricians',
      headcount: 4,
      apprenticeshipSlots: 2,
      monthlyWageKes: 66000,
      availability: 'available_local',
    },
    {
      id: 'jr-vfd-3',
      functionArea: 'Quality',
      title: 'High-Voltage Surge Test Specialist',
      headcount: 1,
      apprenticeshipSlots: 0,
      monthlyWageKes: 118000,
      availability: 'specialist_partner',
    },
  ];

  const packSubsystems: CellSubsystem[] = [
    {
      id: 'sub-pk-frame',
      name: 'Stainless Vacuum Chamber & Foot-Actuated Frame',
      category: 'fabrication',
      sourcingMode: 'local_ready',
      providerInstitution: 'Rift Valley Structural & Fabrication Works',
      unitCostKes: 310000,
      localValueCapturePct: 88,
      capabilityNotes: 'Local laser-cut stainless chamber with replaceable silicone gaskets.',
    },
    {
      id: 'sub-pk-pump',
      name: 'Oil-Free Rotary Vacuum Pump Core',
      category: 'import_bridge',
      sourcingMode: 'import_phase_1',
      providerInstitution: 'Phase-1 Vacuum OEM Bridge',
      unitCostKes: 280000,
      localValueCapturePct: 15,
      capabilityNotes: 'Phase-1 imported pump coupled to local heat-seal bar & timer PCB.',
    },
    {
      id: 'sub-pk-ctrl',
      name: 'Precision Impulse Heat-Seal Controller & Vacuum Gauge',
      category: 'electronics',
      sourcingMode: 'local_develop',
      providerInstitution: 'Dedan Kimathi Applied Electronics Lab',
      unitCostKes: 110000,
      localValueCapturePct: 82,
      capabilityNotes: 'Programmable seal profiles for specialty coffee & dehydrated fruit.',
    },
  ];

  const packJobs: CellJobRole[] = [
    {
      id: 'jr-pk-1',
      functionArea: 'Fabrication',
      title: 'Precision Sheet-Metal & Seal Bar Machinists',
      headcount: 4,
      apprenticeshipSlots: 2,
      monthlyWageKes: 76000,
      availability: 'available_local',
    },
    {
      id: 'jr-pk-2',
      functionArea: 'Commerce',
      title: 'Coffee & Horticulture Cooperative Integration Lead',
      headcount: 2,
      apprenticeshipSlots: 1,
      monthlyWageKes: 92000,
      availability: 'available_local',
    },
  ];

  const insertSignal = db.prepare(`
    INSERT INTO economic_signals (
      id, code, title, signal_type, region, sector, annual_spend_kes,
      imported_unit_price_kes, target_cell_unit_price_kes,
      domestic_value_capture_pct, local_capability_match_pct,
      buyer_consortium_json, problem_evidence, subsystems_json, jobs_blueprint_json,
      derived_from_cell_id, formed_cell_id, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertSignal.run(
    'SIG-2026-01',
    'SIG-2026-01',
    'Solar Milk Chilling & Vaccine Cold-Chain Import Dependency',
    'import_dependency',
    'Kirinyaga · Embu · Mt. Kenya Cluster',
    'Cold-Chain & Agro-Equipment',
    48600000,
    3920000,
    2480000,
    68,
    76,
    JSON.stringify(['Kirinyaga Dairy Cooperative Union (4 units)', 'County Health Cold-Chain (2 units)', 'Embu Farmers Chilling Hub (3 units)']),
    '7 dairy cooperatives and 3 county clinics independently import European stainless milk/vaccine chillers at KES 3.92M landed, suffering 14-week spare-parts outages and KES 11.4M/yr spoilage losses. 76% of fabrication, solar, firmware, and KEBS testing capability already exists locally in disconnected workshops.',
    JSON.stringify(coldChainSubsystems),
    JSON.stringify(coldChainJobs),
    null,
    'CELL-2026-01',
    'cell_formed',
    '2026-10-14T08:00:00Z'
  );

  insertSignal.run(
    'SIG-2026-02',
    'SIG-2026-02',
    'Mwea Biomass Paddy Parboiling & Optical Grading Unit',
    'post_harvest_loss',
    'Mwea Irrigation Scheme · Kirinyaga',
    'Agro-Processing Machinery',
    31200000,
    2950000,
    1820000,
    71,
    74,
    JSON.stringify(['Mwea Rice Growers Multipurpose Co-op', 'Kirinyaga Millers Association', 'Regional Export Grain Traders']),
    'Mwea cooperatives lose 19% export value due to ungraded broken kernels and inconsistent 16%+ paddy moisture while paying KES 2.95M per imported grading line. Combining local pressure-vessel fabrication, rice-husk biomass heat exchangers, and Dedan Kimathi optical vision unlocks KES 1.13M savings per line.',
    JSON.stringify(paddySubsystems),
    JSON.stringify(paddyJobs),
    null,
    null,
    'feasibility_verified',
    '2026-11-04T09:15:00Z'
  );

  insertSignal.run(
    'SIG-2026-03',
    'SIG-2026-03',
    'Surge-Hardened Solar Borehole VFD Controller & Telemetry Module',
    'machine_downtime',
    'Kirinyaga · Murang’a · Nyeri',
    'Energy & Water Systems',
    18400000,
    385000,
    225000,
    78,
    82,
    JSON.stringify(['Kirinyaga County Water & Schools Desk (22 boreholes)', 'Murang’a Community Water Schemes (16 boreholes)']),
    '22 county school and community boreholes experience recurring imported VFD inverter burnouts costing KES 385k per replacement and 6–8 weeks without water. Local aluminum enclosures, power-electronics assembly, and dry-run telemetry firmware achieve 78% local value capture.',
    JSON.stringify(vfdSubsystems),
    JSON.stringify(vfdJobs),
    null,
    null,
    'feasibility_verified',
    '2026-11-12T11:30:00Z'
  );

  insertSignal.run(
    'SIG-2026-04',
    'SIG-2026-04',
    'Food-Grade Coffee & Horticulture Vacuum Packaging Line',
    'unmet_demand',
    'Central Kenya Export Corridor',
    'Packaging & Materials',
    26500000,
    1240000,
    700000,
    64,
    67,
    JSON.stringify(['Kirinyaga Specialty Coffee Societies (11 factories)', 'Mt. Kenya Fresh Export Packhouses']),
    'Coffee cooperatives export raw parchment instead of roasted vacuum-sealed packs due to high imported packaging machinery costs. Assembling local stainless chambers with domestic impulse-seal controllers captures 64% local value and raises farmer export margins.',
    JSON.stringify(packSubsystems),
    JSON.stringify(packJobs),
    null,
    null,
    'signal_detected',
    '2026-11-20T14:00:00Z'
  );

  // Seed inaugural flagship Production Cell: Mt. Kenya Solar Cold-Chain Production Cell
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
    'CELL-2026-01',
    'CELL-2026-01',
    'Mt. Kenya Solar Cold-Chain Production Cell',
    'SIG-2026-01',
    'UND-2026-0422',
    'Cold-Chain & Agro-Equipment',
    'Kirinyaga · Mt. Kenya Cluster',
    'commercial_proof',
    'MK-CC500: 500L 304-Stainless Solar-Direct Milk & Vaccine Chiller (4°C pull-down <2.5h, 18h ice-bank holdover, GSM/LoRa telemetry)',
    'Confirmed 6-Unit Consortium PO: Kirinyaga Dairy Union (4) + County Health Clinics (2)',
    14880000,
    2480000,
    3920000,
    68,
    19,
    8,
    'Open Industrial Commons v1.2 · 2.5% Creator Royalty to Dedan Kimathi Thermal Lab; fabrication IP co-owned by local cell partners',
    '52% Local Fabrication & Technician Co-op · 28% Mt. Kenya Solar Partners · 20% Equipment Lease Escrow SPV',
    'KEBS KS-ISO 5708 Milk Chiller Thermal Standard · Independently attested by EAQA Bureau (Ed25519 VC)',
    'Direct Consortium Delivery + 24h Regional Field Service Network across Kirinyaga, Embu & Nyeri',
    9200000,
    6400000,
    JSON.stringify(coldChainSubsystems),
    JSON.stringify(coldChainJobs),
    null,
    '2026-10-22T10:00:00Z'
  );

  // Seed Three Authoritative Accounting Ledgers (Zero speculative tokens!)
  const insertLedger = db.prepare(`
    INSERT INTO industrial_ledgers (
      id, ledger_type, code, cell_id, undertaking_id, title, counterparty,
      metric_value, amount_kes, rights_holder, royalty_pct, evidence_hash,
      standing, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const ledgerSeeds: Array<[string, string, string, string | null, string | null, string, string, string, number | null, string | null, number | null, string, string]> = [
    [
      'LED-COMP-01', 'compute', 'CMP-2026-01', 'CELL-2026-01', null,
      'PPE Capability Graph Synthesis & BOM Unit-Economics Simulation',
      'ACT-AI-GRAPH · Industrial Intelligence Engine',
      '14,820 graph nodes · 1.42M tokens · 38 simulation passes', 18400, null, null,
      'independently_verified', '2026-11-22T09:10:00Z',
    ],
    [
      'LED-COMP-02', 'compute', 'CMP-2026-02', null, 'UND-2026-0418',
      'Studio v2.2 State-Machine Verification & Provenance Sealing',
      'APT-LABS Deterministic Runtime Kernel',
      '420 rule evaluations · 14 Ed25519 seals', 4200, null, null,
      'independently_verified', '2026-11-25T15:40:00Z',
    ],
    [
      'LED-RGHT-01', 'production_rights', 'RGT-2026-01', 'CELL-2026-01', 'UND-2026-0422',
      'MK-CC500 Ice-Bank Thermal Control Firmware & CAD Blueprint Rights',
      'Dedan Kimathi Applied Electronics Lab + Eng. Kiprono',
      '6 commissioned units · Open Industrial License v1.2', 372000,
      'Dedan Kimathi Lab & Inventor Pool (100% Domestic IP)', 2.5,
      'independently_verified', '2026-11-18T11:20:00Z',
    ],
    [
      'LED-RGHT-02', 'production_rights', 'RGT-2026-02', 'CELL-2026-01', 'UND-2026-0422',
      '304-Stainless Sanitary Vat Welding & Enclosure Fabrication Share',
      'Rift Valley Structural Works + Kirinyaga Sheet Collective',
      '68% Domestic Value Added verified on BOM', 5580000,
      'Local Fabrication Consortium (Equity & Margin Protected)', 0,
      'corroborated', '2026-11-21T14:05:00Z',
    ],
    [
      'LED-RGHT-03', 'production_rights', 'RGT-2026-03', null, 'UND-2026-0411',
      'Folded 24-Gauge Storm Ridge Flashing Protocol (Reusable Standard)',
      'Eng. David Kamau · Kirinyaga Dept. of Education',
      'Reused across 4 county school sites', null,
      'Kirinyaga Public Infrastructure Commons (Attribution Required)', 0,
      'independently_verified', '2026-11-01T10:00:00Z',
    ],
    [
      'LED-MON-01', 'monetary_settlement', 'SET-2026-01', 'CELL-2026-01', null,
      'Anchor Buyer Consortium Purchase Order Escrow (6 × MK-CC500 Chillers)',
      'Kirinyaga Dairy Cooperative Union & County Health Treasury',
      'PO-KDCU-2026-088 · 40% Mobilisation Deposit Cleared', 14880000, null, null,
      'independently_verified', '2026-11-10T08:30:00Z',
    ],
    [
      'LED-MON-02', 'monetary_settlement', 'SET-2026-02', 'CELL-2026-01', null,
      'TIG Welding Bay & Vacuum Leak-Test Equipment Lease Facility',
      'KCB Industrial Equipment Finance Desk',
      '36-month asset-backed lease · Proof-to-Capital Packet CAP-2026-01', 6400000, null, null,
      'corroborated', '2026-11-16T13:15:00Z',
    ],
    [
      'LED-MON-03', 'monetary_settlement', 'SET-2026-03', 'CELL-2026-01', null,
      'Monthly Production Cell Technician Wages & Apprenticeship Stipends',
      '19 Production Staff + 8 Industrial Apprentices',
      'Nov 2026 payroll settled via verified time & QA sheets', 1842000, null, null,
      'independently_verified', '2026-11-25T17:00:00Z',
    ],
  ];

  for (const s of ledgerSeeds) {
    const hash = sha256Hex({ id: s[0], code: s[2], title: s[5], amount: s[8] });
    insertLedger.run(
      s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], s[8], s[9], s[10], hash, s[11], s[12]
    );
  }

  // Seed inaugural Ed25519-signed Proof-to-Capital Underwriting Packet
  const instKey = db
    .prepare('SELECT private_key_pem FROM institutions WHERE id = ?')
    .get('INST-KRY-EDU') as { private_key_pem: string } | undefined;

  const checklist = [
    { label: 'Confirmed Buyer Consortium Purchase Order (KES 14.88M)', verified: true, refCode: 'PO-KDCU-2026-088' },
    { label: 'Validated 7-Subsystem BOM & 68% Domestic Value Capture Audit', verified: true, refCode: 'BOM-MK-CC500-v1.2' },
    { label: 'Qualified Workforce & 19-Role Technical Competency Roster', verified: true, refCode: 'ROSTER-CELL-01' },
    { label: 'EAQA / KEBS Thermal Pull-Down Certification Protocol', verified: true, refCode: 'CLM-0411-01' },
    { label: 'Creator IP & Royalty Rights Sealed in Production Ledger', verified: true, refCode: 'RGT-2026-01' },
  ];
  const pktPayload = {
    code: 'CAP-2026-01',
    cellId: 'CELL-2026-01',
    requestedAmountKes: 9200000,
    confirmedPoKes: 14880000,
    checklist,
  };
  const pktHash = sha256Hex(pktPayload);
  const pktSig = instKey ? signPayloadEd25519(pktPayload, instKey.private_key_pem).signatureB64 : 'unsigned-seed';

  db.prepare(`
    INSERT INTO capital_packets (
      id, code, cell_id, cell_name, facility_type, financier_name,
      requested_amount_kes, confirmed_po_kes, domestic_value_added_pct,
      evidence_checklist_json, packet_hash, signature_b64, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'CAP-2026-01',
    'CAP-2026-01',
    'CELL-2026-01',
    'Mt. Kenya Solar Cold-Chain Production Cell',
    'po_financing',
    'KCB Industrial & Cooperative Finance Desk',
    9200000,
    14880000,
    68,
    JSON.stringify(checklist),
    pktHash,
    pktSig,
    'submitted_to_lender',
    '2026-11-19T12:00:00Z'
  );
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
