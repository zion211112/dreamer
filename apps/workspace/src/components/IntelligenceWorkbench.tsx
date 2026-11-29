import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Building2,
  CheckCircle2,
  Cpu,
  Factory,
  Layers,
  Lock,
  Search,
  Shield,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  BootstrapPayload,
  EconomicSignal,
  IntelligenceCitation,
  IntelligenceResponse,
} from '../../shared/types';
import { api } from '../api';
import { EpistemicPill, HashBadge, formatKes, formatShortTime } from './EpistemicUI';
import type { UndertakingStratum } from './UndertakingWorkspace';

type IntelligenceLevel = 'autopilot' | 'industrial' | 'enterprise' | 'operational';

interface Props {
  data: BootstrapPayload;
  onOpenUndertaking: (undertakingId: string, stratum?: UndertakingStratum) => void;
  onSelectCitation: (cit: IntelligenceCitation) => void;
  onExecuteCommand: (command: string, payload: Record<string, unknown>) => Promise<any>;
  onOpenProductionCells?: () => void;
  onOpenCapitalRail?: () => void;
}

const PRESET_LENSES = [
  { label: 'Network-Wide Risk & Bottleneck Brief', query: 'overview of all risks, contested claims, bottlenecks and knowledge' },
  { label: 'Contested Claims & Unverified Evidence', query: 'Which reported results lack sufficient evidence or are contested?' },
  { label: 'Resource Bottlenecks & Stalled Mobilisation', query: 'Which resources or crane collisions are stalling mobilisation?' },
  { label: 'Bi-Temporal Offline Sync Conflicts', query: 'Which field captures have unresolved offline sync conflicts?' },
  { label: 'Reusable Historical Methods & Repeated Failures', query: 'Which repeated maintenance defects and reusable methods exist?' },
];

export function IntelligenceWorkbench({
  data,
  onOpenUndertaking,
  onSelectCitation,
  onExecuteCommand,
  onOpenProductionCells,
  onOpenCapitalRail,
}: Props) {
  const [intelLevel, setIntelLevel] = useState<IntelligenceLevel>('autopilot');
  const [selectedSignalId, setSelectedSignalId] = useState<string>(
    data.ppe.signals.find((s) => !s.formedCellId)?.id ?? data.ppe.signals[0]?.id ?? 'SIG-2026-01'
  );
  const [customCellName, setCustomCellName] = useState('');
  const [poUnits, setPoUnits] = useState(6);
  const [formingCell, setFormingCell] = useState(false);

  const selectedSignal: EconomicSignal | undefined = useMemo(
    () => data.ppe.signals.find((s) => s.id === selectedSignalId) ?? data.ppe.signals[0],
    [data.ppe.signals, selectedSignalId]
  );

  const [query, setQuery] = useState(PRESET_LENSES[0].query);
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<IntelligenceResponse | null>(null);
  const [savedFindingIdx, setSavedFindingIdx] = useState<number | null>(null);

  const handleFormCell = async () => {
    if (!selectedSignal || selectedSignal.formedCellId) return;
    setFormingCell(true);
    try {
      await onExecuteCommand('form_production_cell', {
        signalId: selectedSignal.id,
        cellName: customCellName.trim() || undefined,
        confirmedPoUnits: poUnits,
      });
      setCustomCellName('');
    } finally {
      setFormingCell(false);
    }
  };

  const executeQuery = async (q: string) => {
    setLoading(true);
    setSavedFindingIdx(null);
    try {
      const res = await api.runIntelligence(data.currentActor.id, q);
      setResponse(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    executeQuery(PRESET_LENSES[0].query);
  }, [data.currentActor.id]);

  // Live SQLite Telemetry for Analytical Spark-Charts (Quiver / Metabase style)
  const telemetry = useMemo(() => {
    const totalUnd = Math.max(1, data.undertakings.length);
    const verified = data.undertakings.filter((u) => u.assuranceState === 'independently_verified').length;
    const contested = data.undertakings.filter((u) => u.assuranceState === 'contested').length;
    const active = totalUnd - verified - contested;

    const totalRes = Math.max(1, data.resources.length);
    const encumberedRes = new Set(data.encumbrances.map((e) => e.resourceId)).size;
    const collisionRes = new Set(
      data.encumbrances.filter((e) => e.status === 'conflict').map((e) => e.resourceId)
    ).size;

    return {
      totalUnd,
      verified,
      contested,
      active,
      totalRes,
      encumberedRes,
      collisionRes,
      idleRes: Math.max(0, totalRes - encumberedRes),
    };
  }, [data]);

  const flowSteps = [
    { step: '01', label: 'Question', meta: 'Scoped Natural Query' },
    { step: '02', label: 'Evidence', meta: `${data.claims.length} claims · ${data.provenance.length} seals` },
    { step: '03', label: 'Analysis', meta: 'ACT-AI-GRAPH SQLite DAG' },
    { step: '04', label: 'Finding', meta: `${response?.findings.length ?? 0} cited findings` },
    { step: '05', label: 'Decision', meta: 'Human Mandate Gate' },
    { step: '06', label: 'Action', meta: 'Workbench / Commons' },
  ];

  return (
    <div className="canvas-scroll">
      <div className="oma-page-head">
        <div>
          <div className="mono" style={{ fontSize: 10, letterSpacing: '0.1em', color: 'var(--ink-tertiary)', marginBottom: 4 }}>
            05 · INTELLIGENCE · THREE-LEVEL PRODUCTIVE INTELLIGENCE ENGINE
          </div>
          <h1 className="constitutional-title">
            {intelLevel === 'autopilot'
              ? 'Quiet Autonomous Agents & Minimal Human Flow'
              : intelLevel === 'industrial'
              ? 'Productive Possibility Engine (PPE)'
              : intelLevel === 'enterprise'
              ? 'Enterprise Production Cell Economics'
              : 'Operational Graph Intelligence'}
          </h1>
        </div>
        {response && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <EpistemicPill label={`AI TIER: ${response.tier}`} tone="authority" />
            <HashBadge hash={response.provenanceEntryHash} prefix="ACT-AI-GRAPH" />
          </div>
        )}
      </div>

      {/* Three-Level Intelligence + Autonomous Agents Switcher */}
      <div className="intel-level-switcher">
        <button
          className={`intel-level-btn ${intelLevel === 'autopilot' ? 'active' : ''}`}
          onClick={() => setIntelLevel('autopilot')}
        >
          <Sparkles size={13} />
          <span>Autopilot Agents</span>
          <span className="intel-level-badge">{data.human.autopilotLog.length} runs</span>
        </button>
        <button
          className={`intel-level-btn ${intelLevel === 'industrial' ? 'active' : ''}`}
          onClick={() => setIntelLevel('industrial')}
        >
          <Factory size={13} />
          <span>Level 3 · Industrial (PPE)</span>
          <span className="intel-level-badge">{data.ppe.signals.length} signals</span>
        </button>
        <button
          className={`intel-level-btn ${intelLevel === 'enterprise' ? 'active' : ''}`}
          onClick={() => setIntelLevel('enterprise')}
        >
          <Building2 size={13} />
          <span>Level 2 · Enterprise (Cells)</span>
          <span className="intel-level-badge">{data.ppe.cells.length} active</span>
        </button>
        <button
          className={`intel-level-btn ${intelLevel === 'operational' ? 'active' : ''}`}
          onClick={() => setIntelLevel('operational')}
        >
          <Cpu size={13} />
          <span>Level 1 · Operational (Graph)</span>
          <span className="intel-level-badge">{data.undertakings.length} DAGs</span>
        </button>
      </div>

      {/* ====================================================================
          AUTOPILOT AGENTS: WHAT HUMANS DO (1 TAP) VS WHAT LLMS HANDLE SILENTLY
          ==================================================================== */}
      {intelLevel === 'autopilot' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="sublime-phi-grid" style={{ marginBottom: 0 }}>
            {/* Human Minimal Intent Column */}
            <div className="sublime-card sublime-card-gold">
              <div className="sublime-eyebrow sublime-gold-text" style={{ marginBottom: 8 }}>
                WHAT THE HUMAN DOES (ONLY 6 SIMPLE DECISIONS)
              </div>
              <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)', margin: '0 0 18px', lineHeight: 1.55 }}>
                You never manage raw tables, cryptographic hashes, or manual ledger spreadsheets. You only express real-world human intent:
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                {[
                  ['01 · Ship Work', 'Click "Push Commit & Mint" on BenbenOS or APT-LABS.'],
                  ['02 · Add Funds', 'Click "+ Add Funds" via M-Pesa or bank rail.'],
                  ['03 · Back Builders', 'Click "Back Asset" to invest in projects you trust.'],
                  ['04 · Share Ideas', 'Post in Sociology or Builders Commons in plain language.'],
                  ['05 · Claim Paid Work', 'Accept open tasks or join an asset team in one tap.'],
                  ['06 · Greenlight Cells', 'Approve forming a new local Production Cell in PPE.'],
                ].map(([title, desc]) => (
                  <div
                    key={title}
                    style={{
                      padding: '13px 14px',
                      borderRadius: 12,
                      background: 'rgba(0,0,0,0.18)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <strong style={{ fontSize: 13, color: 'var(--gold)', display: 'block', marginBottom: 4 }}>
                      {title}
                    </strong>
                    <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.45 }}>{desc}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Quiet Autonomous Background Agents Column */}
            <div className="sublime-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span className="autopilot-dot" />
                <span className="sublime-eyebrow sublime-sage-text">HANDLED SILENTLY BY BACKGROUND AGENTS</span>
              </div>
              <p style={{ fontSize: 13, color: 'var(--ink-secondary)', margin: '0 0 14px', lineHeight: 1.5 }}>
                Every time you click one of the 6 buttons above, four specialist agents handle the heavy machinery automatically:
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {[
                  ['Build & Mint Agent', 'Seals SHA-256 commit hashes, signs Ed25519 receipts, mints creator units & protects IP royalties.'],
                  ['Settlement & Cap-Table Agent', 'Reconciles M-Pesa deposits, allocates asset units & keeps all 3 Authoritative Ledgers balanced.'],
                  ['Commons Matchmaker Agent', 'Connects Sociology essays, builder pitches, open work & collaborators automatically.'],
                  ['Possibility & Capital Agent', 'Scans import leaks, builds 5-point Proof-to-Capital packets & proposes Tier-2 supplier cells.'],
                ].map(([name, role]) => (
                  <div
                    key={name}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: 'rgba(121, 188, 155, 0.06)',
                      border: '1px solid var(--ep-verified-border)',
                    }}
                  >
                    <strong style={{ fontSize: 12.5, display: 'block' }}>{name}</strong>
                    <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{role}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Live Autonomous Background Execution Log */}
          <div className="sublime-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
              <span className="sublime-eyebrow">LIVE QUIET AGENT ACTIVITY LOG ({data.human.autopilotLog.length} SEALED RUNS)</span>
              <button className="btn-sublime-gold" style={{ padding: '7px 14px', fontSize: 12 }} onClick={() => setIntelLevel('industrial')}>
                Open Level 3 · Productive Possibility Engine <ArrowRight size={12} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {data.human.autopilotLog.map((run) => (
                <div
                  key={run.id}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: 'rgba(0,0,0,0.16)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 14,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 13 }}>{run.agentName}</strong>
                      <span className="sublime-chip mono" style={{ fontSize: 10 }}>{run.triggerAction}</span>
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 3 }}>{run.summary}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="mono sublime-sage-text" style={{ fontSize: 11 }}>~{run.savedMinutes}m saved</div>
                    <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                      sha256:{run.artifactHash.slice(0, 10)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          LEVEL 3 · INDUSTRIAL: PRODUCTIVE POSSIBILITY ENGINE (6-STAGE COMPOSER)
          ==================================================================== */}
      {intelLevel === 'industrial' && selectedSignal && (
        <div>
          {/* 6-Stage Productive Possibility Pipeline Rail */}
          <div className="ppe-stage-rail">
            {[
              { n: '01', label: 'Demand & Import Leak', meta: formatKes(selectedSignal.annualSpendKes) + '/yr' },
              { n: '02', label: 'Subsystem Decomp.', meta: `${selectedSignal.subsystems.length} subsystems` },
              { n: '03', label: 'Capability Graph Match', meta: `${selectedSignal.localCapabilityMatchPct}% local` },
              { n: '04', label: 'Unit Economics', meta: `${selectedSignal.domesticValueCapturePct}% DVA` },
              {
                n: '05',
                label: 'Jobs & Apprentices',
                meta: `${selectedSignal.jobsBlueprint.reduce((s, r) => s + r.headcount, 0)} roles`,
              },
              {
                n: '06',
                label: 'Cell Formation',
                meta: selectedSignal.formedCellId ? selectedSignal.formedCellId : 'Ready to Form',
              },
            ].map((st, i) => (
              <div key={st.n} className={`ppe-stage-pill ${i === 5 && selectedSignal.formedCellId ? 'active' : ''}`}>
                <span className="mono" style={{ fontSize: 9.5, color: 'var(--ep-verified)' }}>
                  STAGE {st.n}
                </span>
                <strong style={{ fontSize: 11.5 }}>{st.label}</strong>
                <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                  {st.meta}
                </span>
              </div>
            ))}
          </div>

          {/* Signal Selector Cards (Kenya Industrial Demand & Tier-2 Multiplier Signals) */}
          <div className="ppe-signal-grid">
            {data.ppe.signals.map((sig) => (
              <button
                key={sig.id}
                className={`ppe-signal-card ${selectedSignal.id === sig.id ? 'selected' : ''}`}
                onClick={() => setSelectedSignalId(sig.id)}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 6 }}>
                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--ep-verified)' }}>
                    {sig.code} · {sig.signalType.replace(/_/g, ' ').toUpperCase()}
                  </span>
                  {sig.formedCellId ? (
                    <EpistemicPill label={`FORMED: ${sig.formedCellId}`} tone="verified" />
                  ) : sig.derivedFromCellId ? (
                    <EpistemicPill label={`TIER-2 FROM ${sig.derivedFromCellId}`} tone="authority" />
                  ) : (
                    <EpistemicPill label="FEASIBILITY VERIFIED" tone="contested" />
                  )}
                </div>
                <strong style={{ fontSize: 13.5, color: 'var(--ink-primary)', lineHeight: 1.3 }}>
                  {sig.title}
                </strong>
                <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <span>Spend: {formatKes(sig.annualSpendKes)}/yr</span>
                  <span>DVA: {sig.domesticValueCapturePct}%</span>
                  <span>Capability: {sig.localCapabilityMatchPct}%</span>
                  <span>{sig.region}</span>
                </div>
              </button>
            ))}
          </div>

          {/* Selected Signal Deep 6-Stage Synthesis & Live Cell Formation Console */}
          <div className="section-block" style={{ marginBottom: 14 }}>
            <div className="section-head">
              <span className="section-head-title">
                <Sparkles size={12} /> PPE SYNTHESIS · {selectedSignal.code} · {selectedSignal.sector}
              </span>
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--ep-verified)' }}>
                Local Target {formatKes(selectedSignal.targetCellUnitPriceKes)} vs Imported{' '}
                {formatKes(selectedSignal.importedUnitPriceKes)} (
                {Math.round(
                  ((selectedSignal.importedUnitPriceKes - selectedSignal.targetCellUnitPriceKes) /
                    Math.max(1, selectedSignal.importedUnitPriceKes)) *
                    100
                )}
                % cheaper)
              </span>
            </div>
            <div className="section-body">
              <p style={{ fontSize: 13, color: 'var(--ink-secondary)', margin: '0 0 12px', lineHeight: 1.55 }}>
                {selectedSignal.problemEvidence}
              </p>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)', alignSelf: 'center' }}>
                  ANCHOR BUYER CONSORTIUM:
                </span>
                {selectedSignal.buyerConsortium.map((buyer) => (
                  <EpistemicPill key={buyer} label={buyer} tone="neutral" dot={false} />
                ))}
              </div>

              {/* Stage 2 & 3: Subsystem Decomposition vs Local Capability Graph */}
              <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)', marginBottom: 6 }}>
                <Layers size={11} style={{ verticalAlign: -1, marginRight: 5 }} />
                SUBSYSTEM DECOMPOSITION &amp; CAPABILITY GRAPH MATCH
              </div>
              <table className="ledger-table" style={{ marginBottom: 16 }}>
                <thead>
                  <tr>
                    <th>Subsystem</th>
                    <th>Matched Local Partner / Bridge</th>
                    <th style={{ width: 140 }}>Sourcing Mode</th>
                    <th style={{ width: 120, textAlign: 'right' }}>Unit Cost</th>
                    <th style={{ width: 100, textAlign: 'right' }}>Local %</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedSignal.subsystems.map((sub) => (
                    <tr key={sub.id}>
                      <td>
                        <strong>{sub.name}</strong>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-tertiary)' }}>{sub.capabilityNotes}</div>
                      </td>
                      <td style={{ fontSize: 12 }}>{sub.providerInstitution}</td>
                      <td>
                        <span className={`sourcing-pill ${sub.sourcingMode}`}>
                          {sub.sourcingMode.replace(/_/g, ' ').toUpperCase()}
                        </span>
                      </td>
                      <td className="mono" style={{ textAlign: 'right', fontSize: 12 }}>
                        {formatKes(sub.unitCostKes)}
                      </td>
                      <td className="mono" style={{ textAlign: 'right', fontSize: 12, color: 'var(--ep-verified)' }}>
                        {sub.localValueCapturePct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Stage 5: Auto-Generated Jobs & Apprenticeship Blueprint */}
              <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)', marginBottom: 6 }}>
                <Users size={11} style={{ verticalAlign: -1, marginRight: 5 }} />
                JOBS ENGINE · PROJECTED PRODUCTIVE ROLES &amp; APPRENTICESHIPS
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8, marginBottom: 16 }}>
                {selectedSignal.jobsBlueprint.map((j) => (
                  <div
                    key={j.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 6,
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-tertiary)' }}>
                      {j.functionArea.toUpperCase()}
                    </div>
                    <strong style={{ fontSize: 12.5, display: 'block', margin: '3px 0' }}>{j.title}</strong>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--ep-verified)' }}>
                      {j.headcount} roles · +{j.apprenticeshipSlots} apprentices · {formatKes(j.monthlyWageKes)}/mo
                    </div>
                    {j.studioTrainingModule && (
                      <div className="mono" style={{ fontSize: 10, color: 'var(--ep-provisional)', marginTop: 4 }}>
                        Studio Training: {j.studioTrainingModule}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Stage 6: Live Production Cell Formation Trigger */}
              {selectedSignal.formedCellId ? (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 7,
                    background: 'rgba(126, 166, 134, 0.09)',
                    border: '1px solid rgba(126, 166, 134, 0.35)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 10,
                  }}
                >
                  <div>
                    <div className="mono" style={{ fontSize: 10, color: 'var(--ep-verified)' }}>
                      <CheckCircle2 size={11} style={{ verticalAlign: -1, marginRight: 5 }} />
                      PRODUCTION CELL FORMED &amp; SEALED IN LEDGERS
                    </div>
                    <div style={{ fontSize: 13, marginTop: 2 }}>
                      Signal <strong>{selectedSignal.code}</strong> is operating as Production Cell{' '}
                      <strong className="mono">{selectedSignal.formedCellId}</strong> in Workbench.
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {onOpenProductionCells && (
                      <button className="btn btn-sm btn-verified" onClick={onOpenProductionCells}>
                        Inspect Cell in 03 · Workbench <ArrowRight size={11} />
                      </button>
                    )}
                    {onOpenCapitalRail && (
                      <button className="btn btn-sm btn-authority" onClick={onOpenCapitalRail}>
                        Open Proof-to-Capital Rail
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    padding: '14px 16px',
                    borderRadius: 7,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-strong)',
                    display: 'flex',
                    alignItems: 'flex-end',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ flex: '1 1 260px' }}>
                    <label className="field-label" style={{ display: 'block', marginBottom: 4 }}>
                      NEW PRODUCTION CELL NAME (OPTIONAL OVERRIDE)
                    </label>
                    <input
                      className="input"
                      value={customCellName}
                      onChange={(e) => setCustomCellName(e.target.value)}
                      placeholder={`${selectedSignal.title.split(' ')[0]} ${selectedSignal.sector} Production Cell`}
                    />
                  </div>
                  <div style={{ width: 150 }}>
                    <label className="field-label" style={{ display: 'block', marginBottom: 4 }}>
                      ANCHOR PO UNITS
                    </label>
                    <input
                      className="input mono"
                      type="number"
                      min={2}
                      max={40}
                      value={poUnits}
                      onChange={(e) => setPoUnits(Math.max(1, Number(e.target.value) || 5))}
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-end' }}>
                    <span className="mono" style={{ fontSize: 10.5, color: 'var(--ep-verified)' }}>
                      Anchored PO: {formatKes(poUnits * selectedSignal.targetCellUnitPriceKes)}
                    </span>
                    <button
                      className="btn btn-verified"
                      disabled={formingCell}
                      onClick={handleFormCell}
                    >
                      <Factory size={13} />{' '}
                      {formingCell ? 'Forming Production Cell...' : 'Form Production Cell & Seal Ledgers'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          LEVEL 2 · ENTERPRISE: PRODUCTION CELL ECONOMICS & BOTTLENECKS
          ==================================================================== */}
      {intelLevel === 'enterprise' && (
        <div>
          <div className="pp-metric-strip">
            <div className="pp-kpi">
              <span className="pp-kpi-label">ACTIVE PRODUCTION CELLS</span>
              <span className="pp-kpi-val">{data.ppe.metrics.activeProductionCells}</span>
              <span className="pp-kpi-sub">Accountable enterprise units</span>
            </div>
            <div className="pp-kpi">
              <span className="pp-kpi-label">AVG DOMESTIC VALUE ADDED</span>
              <span className="pp-kpi-val">{data.ppe.metrics.domesticValueAddedAvgPct}%</span>
              <span className="pp-kpi-sub">Retained local value</span>
            </div>
            <div className="pp-kpi">
              <span className="pp-kpi-label">IMPORT SUBSTITUTION / YR</span>
              <span className="pp-kpi-val">{formatKes(data.ppe.metrics.importSubstitutionAnnualKes)}</span>
              <span className="pp-kpi-sub">Displaced import outflow</span>
            </div>
            <div className="pp-kpi">
              <span className="pp-kpi-label">NET NEW JOBS</span>
              <span className="pp-kpi-val">{data.ppe.metrics.netNewProductiveJobs}</span>
              <span className="pp-kpi-sub">+{data.ppe.metrics.activeApprenticeships} apprentices</span>
            </div>
            <div className="pp-kpi">
              <span className="pp-kpi-label">CAPABILITY SCORE</span>
              <span className="pp-kpi-val">{data.ppe.metrics.capabilityAccumulationScore}/100</span>
              <span className="pp-kpi-sub">Local graph depth</span>
            </div>
            <div className="pp-kpi">
              <span className="pp-kpi-label">MULTIPLIER CHAINS</span>
              <span className="pp-kpi-val">{data.ppe.metrics.multiplierChainsActive}</span>
              <span className="pp-kpi-sub">Tier-2 supplier spawns</span>
            </div>
          </div>

          <div className="section-block">
            <div className="section-head">
              <span className="section-head-title">ENTERPRISE UNIT ECONOMICS &amp; CAPABILITY BOTTLENECK AUDIT</span>
              <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                Live SQLite Production Cells
              </span>
            </div>
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Production Cell</th>
                  <th style={{ width: 110, textAlign: 'right' }}>DVA %</th>
                  <th style={{ width: 135, textAlign: 'right' }}>Target vs Import</th>
                  <th style={{ width: 110, textAlign: 'right' }}>Gross Margin</th>
                  <th style={{ width: 130, textAlign: 'right' }}>Capital Funded</th>
                  <th style={{ width: 170 }}>Bottleneck / Training</th>
                </tr>
              </thead>
              <tbody>
                {data.ppe.cells.map((c) => {
                  const trainingRoles = c.jobsBlueprint.filter((r) => r.availability === 'training_required');
                  const importSubsystems = c.subsystems.filter((s) => s.sourcingMode === 'import_phase_1');
                  const localCost = c.subsystems.reduce((s, sub) => s + sub.unitCostKes, 0);
                  const marginPct = Math.round(((c.unitPriceKes - localCost) / Math.max(1, c.unitPriceKes)) * 100);
                  return (
                    <tr key={c.id}>
                      <td>
                        <div className="mono" style={{ fontSize: 10.5, color: 'var(--ep-verified)' }}>
                          {c.code} · {c.epochStage.toUpperCase()}
                        </div>
                        <strong>{c.name}</strong>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-tertiary)' }}>{c.demandAnchor}</div>
                      </td>
                      <td className="mono" style={{ textAlign: 'right', color: 'var(--ep-verified)' }}>
                        {c.domesticValueAddedPct}%
                      </td>
                      <td className="mono" style={{ textAlign: 'right', fontSize: 11.5 }}>
                        <div>{formatKes(c.unitPriceKes)}</div>
                        <div style={{ color: 'var(--ink-tertiary)', fontSize: 10 }}>
                          vs {formatKes(c.importedAlternativeKes)}
                        </div>
                      </td>
                      <td className="mono" style={{ textAlign: 'right' }}>
                        {marginPct}%
                      </td>
                      <td className="mono" style={{ textAlign: 'right', fontSize: 11.5 }}>
                        {formatKes(c.capitalCommittedKes)} / {formatKes(c.capitalRequirementKes)}
                      </td>
                      <td>
                        <div style={{ fontSize: 11.5, color: 'var(--ep-contested)' }}>
                          {trainingRoles.length} training workflows · {importSubsystems.length} Phase-1 import bridges
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ====================================================================
          LEVEL 1 · OPERATIONAL: QUIVER PIPELINE & SCOPED SQLITE NOTEBOOK
          ==================================================================== */}
      {intelLevel === 'operational' && (
        <>
          {/* Quiver-Style Live Analytical Pipeline Bar: Question → Evidence → Analysis → Finding → Decision → Action */}
          <div className="intel-flow-strip">
        {flowSteps.map((s, idx) => (
          <React.Fragment key={s.step}>
            <div className="intel-flow-node">
              <div className="mono" style={{ fontSize: 9, color: 'var(--ep-verified)' }}>{s.step}</div>
              <div style={{ fontWeight: 600, fontSize: 12 }}>{s.label}</div>
              <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-tertiary)' }}>{s.meta}</div>
            </div>
            {idx < flowSteps.length - 1 && (
              <ArrowRight size={13} style={{ color: 'var(--ink-tertiary)', flexShrink: 0 }} />
            )}
          </React.Fragment>
        ))}
      </div>

      {/* Hex-Style Analytical Telemetry Visual Cell */}
      <div className="split-grid" style={{ marginBottom: 18 }}>
        <div className="section-block" style={{ marginBottom: 0 }}>
          <div className="section-head">
            <span className="section-head-title">CELL 01 · ASSURANCE STANDING ACROSS NETWORK</span>
            <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
              {telemetry.totalUnd} undertakings
            </span>
          </div>
          <div className="section-body">
            <svg width="100%" height={42} viewBox="0 0 420 42" style={{ display: 'block', marginBottom: 8 }}>
              <rect
                x={0}
                y={8}
                width={(telemetry.verified / telemetry.totalUnd) * 420}
                height={18}
                rx={2}
                fill="var(--ep-verified)"
              />
              <rect
                x={(telemetry.verified / telemetry.totalUnd) * 420 + 2}
                y={8}
                width={Math.max(0, (telemetry.active / telemetry.totalUnd) * 420 - 2)}
                height={18}
                rx={2}
                fill="var(--ep-authority)"
              />
              <rect
                x={((telemetry.verified + telemetry.active) / telemetry.totalUnd) * 420 + 2}
                y={8}
                width={Math.max(0, (telemetry.contested / telemetry.totalUnd) * 420 - 2)}
                height={18}
                rx={2}
                fill="var(--ep-contested)"
              />
            </svg>
            <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5 }}>
              <span style={{ color: 'var(--ep-verified)' }}>● VERIFIED: {telemetry.verified}</span>
              <span style={{ color: 'var(--ep-authority)' }}>● IN EXECUTION: {telemetry.active}</span>
              <span style={{ color: 'var(--ep-contested)' }}>● CONTESTED: {telemetry.contested}</span>
            </div>
          </div>
        </div>

        <div className="section-block" style={{ marginBottom: 0 }}>
          <div className="section-head">
            <span className="section-head-title">CELL 02 · RESOURCE UTILISATION &amp; COLLISIONS</span>
            <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
              {telemetry.totalRes} tracked assets
            </span>
          </div>
          <div className="section-body">
            <svg width="100%" height={42} viewBox="0 0 420 42" style={{ display: 'block', marginBottom: 8 }}>
              <rect
                x={0}
                y={8}
                width={(telemetry.collisionRes / telemetry.totalRes) * 420}
                height={18}
                rx={2}
                fill="var(--ep-breach)"
              />
              <rect
                x={(telemetry.collisionRes / telemetry.totalRes) * 420 + 2}
                y={8}
                width={Math.max(0, ((telemetry.encumberedRes - telemetry.collisionRes) / telemetry.totalRes) * 420 - 2)}
                height={18}
                rx={2}
                fill="var(--ep-authority)"
              />
              <rect
                x={(telemetry.encumberedRes / telemetry.totalRes) * 420 + 2}
                y={8}
                width={Math.max(0, (telemetry.idleRes / telemetry.totalRes) * 420 - 2)}
                height={18}
                rx={2}
                fill="var(--border-strong)"
              />
            </svg>
            <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5 }}>
              <span style={{ color: 'var(--ep-breach)' }}>● COLLISION: {telemetry.collisionRes}</span>
              <span style={{ color: 'var(--ep-authority)' }}>● DEPLOYED: {telemetry.encumberedRes - telemetry.collisionRes}</span>
              <span style={{ color: 'var(--ink-secondary)' }}>● AVAILABLE / IDLE: {telemetry.idleRes}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Notebook Query Cell */}
      <div className="section-block">
        <div className="section-head">
          <span className="section-head-title">CELL 03 · SCOPED OPERATIONAL QUESTION</span>
          <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
            Enforces {data.currentInstitution.code} sovereignty visibility
          </span>
        </div>
        <div className="section-body">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              executeQuery(query);
            }}
            style={{ display: 'flex', gap: 8, marginBottom: 10 }}
          >
            <input
              className="input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask across operational undertakings, contested claims, equipment bottlenecks, or reusable institutional memory…"
            />
            <button className="btn btn-authority" type="submit" disabled={loading}>
              <Search size={13} /> {loading ? 'Analysing…' : 'Run Analysis'}
            </button>
          </form>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {PRESET_LENSES.map((lens) => (
              <button
                key={lens.label}
                className="btn btn-sm"
                onClick={() => {
                  setQuery(lens.query);
                  executeQuery(lens.query);
                }}
              >
                <Sparkles size={10} /> {lens.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Grounded Findings & Closed-Loop Exits */}
      {response && (
        <div>
          <div className="section-block">
            <div className="section-head">
              <span className="section-head-title">
                <Cpu size={12} /> CELL 04 · GROUNDED FINDINGS ({response.findings.length})
              </span>
              <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                {response.headline}
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {response.findings.map((f, idx) => (
                <div key={idx} style={{ padding: 16, borderBottom: '1px solid var(--border-subtle)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 6, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <EpistemicPill label={f.severity} tone={f.severity} />
                      <strong style={{ fontSize: 13.5 }}>{f.title}</strong>
                    </div>
                    <button
                      className="btn btn-sm"
                      disabled={savedFindingIdx === idx}
                      onClick={async () => {
                        await onExecuteCommand('create_knowledge', {
                          undertakingId: f.citations[0]?.undertakingId ?? null,
                          kind: 'lesson',
                          title: `[Intelligence Finding] ${f.title}`,
                          summary: f.detail,
                          body: `${f.detail}\n\nProvenance Audit: ${response.provenanceEntryHash}\nCitations: ${f.citations.map((c) => c.code).join(', ')}`,
                          reusableTags: ['intelligence', f.severity],
                          visibilityScope: 'undertaking_scoped',
                        });
                        setSavedFindingIdx(idx);
                      }}
                    >
                      <BookOpen size={11} /> {savedFindingIdx === idx ? 'Saved to Commons' : 'Save → Commons'}
                    </button>
                  </div>

                  <p style={{ margin: '0 0 10px', fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
                    {f.detail}
                  </p>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span className="mono" style={{ fontSize: 9.5, color: 'var(--ink-tertiary)' }}>
                      CITED GRAPH ENTITIES:
                    </span>
                    {f.citations.map((cit) => (
                      <button
                        key={`${cit.entityType}-${cit.entityId}`}
                        className="btn btn-sm mono"
                        style={{ fontSize: 10.5 }}
                        onClick={() => {
                          onSelectCitation(cit);
                          if (cit.undertakingId) {
                            onOpenUndertaking(
                              cit.undertakingId,
                              cit.entityType === 'claim'
                                ? 'assurance'
                                : cit.entityType === 'activity'
                                ? 'work'
                                : cit.entityType === 'knowledge'
                                ? 'memory'
                                : 'brief'
                            );
                          }
                        }}
                      >
                        {cit.code} <ArrowUpRight size={10} />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="split-grid">
            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">
                  <Shield size={12} /> METHODOLOGY &amp; UNCERTAINTY DISCLOSURE
                </span>
              </div>
              <div className="section-body">
                <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginBottom: 10 }}>
                  <strong>Methodology:</strong> {response.methodology}
                </div>
                <div className="field-label" style={{ marginBottom: 5 }}>Explicit Uncertainty &amp; Scope Boundaries</div>
                {response.uncertaintyDisclosures.map((u, i) => (
                  <div key={i} style={{ fontSize: 12, color: 'var(--ep-contested)', display: 'flex', gap: 6, marginBottom: 5 }}>
                    <AlertCircle size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>{u}</span>
                  </div>
                ))}
                <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)', marginTop: 8 }}>
                  Logged under {response.aiActorId} at {formatShortTime(response.executedAt)}
                </div>
              </div>
            </div>

            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">CLOSED-LOOP INTERVENTIONS → 03 WORKBENCH</span>
              </div>
              <div className="section-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {response.suggestedActions.map((act, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: 11,
                      border: '1px solid var(--border-hairline)',
                      borderLeft: `2px solid ${act.tier === 'restricted' ? 'var(--ep-breach)' : 'var(--ep-authority)'}`,
                      background: 'var(--bg-recessed)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                      <strong style={{ fontSize: 12.5 }}>{act.label}</strong>
                      <EpistemicPill
                        label={act.humanAuthorityRequired ? 'HUMAN MANDATE' : act.tier}
                        tone={act.tier === 'restricted' ? 'breach' : 'authority'}
                        dot={false}
                      />
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginBottom: 8 }}>
                      <Lock size={10} style={{ verticalAlign: -1, marginRight: 4 }} />
                      {act.rationale}
                    </div>
                    {act.undertakingId && (
                      <button
                        className="btn btn-sm btn-authority"
                        onClick={() => onOpenUndertaking(act.undertakingId!, 'assurance')}
                      >
                        Send to Workbench ({act.undertakingId}) <ArrowRight size={11} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
