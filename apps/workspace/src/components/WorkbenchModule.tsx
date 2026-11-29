import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Coins,
  Factory,
  GitBranch,
  GitCommitHorizontal,
  GraduationCap,
  Layers,
  Plus,
  Shield,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  BootstrapPayload,
  BuilderAsset,
  ProductionCell,
  UndertakingDossier,
  VerifiableEvidenceBundle,
} from '../../shared/types';
import { EpistemicPill, FourAxisPips, formatKes } from './EpistemicUI';
import { UndertakingWorkspace, type UndertakingStratum } from './UndertakingWorkspace';
import { BenbenosPilotSurface } from './BenbenosPilotSurface';

type StageFilter = 'pilot' | 'assets' | 'cells' | 'all' | 'intake';

interface Props {
  data: BootstrapPayload;
  dossier: UndertakingDossier | null;
  selectedAssetId?: string;
  onSelectAsset?: (id: string) => void;
  selectedUndertakingId: string;
  showSelectedUndertaking?: boolean;
  showSelectedAsset?: boolean;
  activeStratum: UndertakingStratum;
  onSelectUndertaking: (id: string) => void;
  onChangeStratum: (s: UndertakingStratum) => void;
  onExecuteCommand: (command: string, payload: Record<string, unknown>) => Promise<any>;
  onSelectInspect: (item: any) => void;
  onExportVcToVerifier: (claimId: string) => Promise<VerifiableEvidenceBundle | void>;
  onOpenCommonsBriefs: () => void;
  onOpenCapitalRail?: () => void;
  onOpenStudioPacks?: () => void;
  onOpenIntelligencePpe?: () => void;
}

export function WorkbenchModule({
  data,
  dossier,
  selectedAssetId,
  onSelectAsset,
  selectedUndertakingId,
  showSelectedUndertaking = false,
  showSelectedAsset = false,
  activeStratum,
  onSelectUndertaking,
  onChangeStratum,
  onExecuteCommand,
  onSelectInspect,
  onExportVcToVerifier,
  onOpenCommonsBriefs,
  onOpenCapitalRail,
  onOpenStudioPacks,
  onOpenIntelligencePpe,
}: Props) {
  const [stageFilter, setStageFilter] = useState<StageFilter>(
    showSelectedUndertaking ? 'all' : showSelectedAsset ? 'assets' : 'pilot',
  );
  const [internalAssetId, setInternalAssetId] = useState<string>(
    data.human.assets[0]?.id ?? 'ASSET-BENBENOS'
  );
  const currentAssetId = selectedAssetId ?? internalAssetId;
  const pickAsset = (id: string) => {
    setInternalAssetId(id);
    onSelectAsset?.(id);
  };
  const activeAsset: BuilderAsset | undefined = useMemo(
    () => data.human.assets.find((a) => a.id === currentAssetId) ?? data.human.assets[0],
    [data.human.assets, currentAssetId]
  );

  const [commitMsg, setCommitMsg] = useState('');
  const [mintUnits, setMintUnits] = useState(50);
  const [backAmount, setBackAmount] = useState(50000);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [selectedCellId, setSelectedCellId] = useState<string>(
    data.ppe.cells[0]?.id ?? 'CELL-2026-01'
  );
  const [spawningMultiplier, setSpawningMultiplier] = useState(false);

  const selectedCell: ProductionCell | undefined = useMemo(
    () => data.ppe.cells.find((c) => c.id === selectedCellId) ?? data.ppe.cells[0],
    [data.ppe.cells, selectedCellId]
  );

  const openIntake = useMemo(
    () => data.intentions.filter((i) => !i.undertakingId),
    [data.intentions]
  );

  const stageCounts = useMemo(() => {
    return {
      assets: data.human.assets.length,
      cells: data.ppe.cells.length,
      all: data.undertakings.length,
      intake: openIntake.length,
    };
  }, [data.human.assets.length, data.ppe.cells.length, data.undertakings.length, openIntake.length]);

  const visibleUndertakings = data.undertakings;

  const linkedPackets = useMemo(
    () =>
      selectedCell
        ? data.ppe.capitalPackets.filter((p) => p.cellId === selectedCell.id)
        : [],
    [data.ppe.capitalPackets, selectedCell]
  );

  const spawnedSignal = useMemo(
    () =>
      selectedCell?.multiplierSpawnedSignalId
        ? data.ppe.signals.find((s) => s.id === selectedCell.multiplierSpawnedSignalId)
        : undefined,
    [data.ppe.signals, selectedCell]
  );

  const handleSpawnMultiplier = async (cellId: string) => {
    setSpawningMultiplier(true);
    try {
      await onExecuteCommand('spawn_multiplier_signal', { cellId });
    } finally {
      setSpawningMultiplier(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Minimal Stage Strip: Assets & Builds · Production Cells · Undertakings */}
      <div className="wb-stage-strip">
        <div className="wb-stage-tabs">
          {(
            [
              { id: 'pilot', label: 'Animation pilot' },
              { id: 'assets', label: 'Assets & Builds', count: stageCounts.assets },
              { id: 'cells', label: 'Production Cells', count: stageCounts.cells },
              { id: 'all', label: 'Undertakings', count: stageCounts.all },
              { id: 'intake', label: 'Intake', count: stageCounts.intake },
            ] as Array<{ id: StageFilter; label: string; count?: number }>
          ).map(({ id, label, count }) => (
            <button
              key={id}
              className={`wb-stage-pill ${stageFilter === id ? 'active' : ''}`}
              onClick={() => setStageFilter(id)}
            >
              <span>{label}</span>
              {count !== undefined && <span className="wb-stage-count">{count}</span>}
            </button>
          ))}
        </div>

        {stageFilter !== 'pilot' && (
          <div className="wb-quick-switcher">
            {stageFilter === 'assets' ? (
            data.human.assets.map((a) => (
              <button
                key={a.id}
                className={`wb-work-chip ${activeAsset?.id === a.id ? 'active' : ''}`}
                onClick={() => pickAsset(a.id)}
              >
                <span>{a.name}</span>
                <span className="mono" style={{ fontSize: 10, color: 'var(--gold)' }}>
                  {a.version}
                </span>
              </button>
            ))
            ) : stageFilter === 'cells' ? (
              <>
                {data.ppe.cells.map((c) => (
                  <button
                    key={c.id}
                    className={`wb-work-chip ${selectedCell?.id === c.id ? 'active' : ''}`}
                    onClick={() => setSelectedCellId(c.id)}
                    title={c.name}
                  >
                    <span className="mono">{c.code}</span>
                    <span className="mono" style={{ fontSize: 10, color: 'var(--ep-verified)' }}>
                      {c.domesticValueAddedPct}% DVA
                    </span>
                  </button>
                ))}
                {onOpenIntelligencePpe && (
                  <button className="btn btn-sm btn-verified" onClick={onOpenIntelligencePpe}>
                    <Sparkles size={11} /> Form New Cell
                  </button>
                )}
              </>
            ) : (
              <>
                {stageFilter !== 'intake' &&
                  visibleUndertakings.map((u) => (
                    <button
                      key={u.id}
                      className={`wb-work-chip ${u.id === selectedUndertakingId ? 'active' : ''}`}
                      onClick={() => onSelectUndertaking(u.id)}
                      title={u.title}
                    >
                      <span className="mono">{u.code.replace('UND-2026-', '#')}</span>
                      <FourAxisPips
                        lifecycle={u.lifecycleState}
                        obligation={u.obligationState}
                        execution={u.executionState}
                        assurance={u.assuranceState}
                      />
                    </button>
                  ))}
                <button className="btn btn-sm" onClick={onOpenCommonsBriefs}>
                  <Plus size={11} /> Intake
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* ====================================================================
          DEFAULT SUBLIME VIEW: ASSETS & BUILDS (BENBENOS, APT-LABS, ETC.)
          ==================================================================== */}
      {stageFilter === 'pilot' ? (
        <BenbenosPilotSurface mode="workbench" onOpenCommons={onOpenCommonsBriefs} />
      ) : stageFilter === 'assets' && activeAsset ? (() => {
        const fundedPct = Math.min(
          100,
          Math.round((activeAsset.fundingRaisedKes / Math.max(1, activeAsset.fundingGoalKes)) * 100)
        );
        const assetBackers = data.human.investments.filter((i) => i.assetId === activeAsset.id);
        const alreadyCollab = activeAsset.collaborators.some(
          (c) => c.actorId === data.currentActor.id
        );

        const pushCommit = async () => {
          setBusyAction('commit');
          try {
            await onExecuteCommand('push_asset_commit', {
              assetId: activeAsset.id,
              commitMessage:
                commitMsg.trim() || `ship(${activeAsset.code.toLowerCase()}): verified milestone update`,
              mintUnits,
            });
            setCommitMsg('');
          } finally {
            setBusyAction(null);
          }
        };

        const backAsset = async () => {
          setBusyAction('back');
          try {
            await onExecuteCommand('invest_in_asset', {
              assetId: activeAsset.id,
              amountKes: backAmount,
            });
          } finally {
            setBusyAction(null);
          }
        };

        const joinTeam = async () => {
          setBusyAction('join');
          try {
            await onExecuteCommand('join_asset_collaborator', { assetId: activeAsset.id });
          } finally {
            setBusyAction(null);
          }
        };

        return (
          <div className="sublime-shell-scroll">
            <div className="sublime-greeting" style={{ marginBottom: 22 }}>
              <div>
                <div className="sublime-eyebrow sublime-gold-text" style={{ marginBottom: 6 }}>
                  {activeAsset.category.toUpperCase()} ASSET · {activeAsset.code} · STEWARDED BY {activeAsset.ownerName.toUpperCase()}
                </div>
                <h1 className="sublime-display">{activeAsset.name}</h1>
                <p className="sublime-sub">{activeAsset.tagline}</p>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="sublime-chip sublime-chip-gold mono">
                  {activeAsset.version} · {activeAsset.mintedUnits.toLocaleString()} minted units
                </span>
                {activeAsset.linkedCellId && (
                  <button className="btn-sublime-ghost" onClick={() => setStageFilter('cells')}>
                    Inspect Production Cell <ArrowRight size={12} />
                  </button>
                )}
              </div>
            </div>

            <div className="sublime-phi-grid">
              {/* LEFT GOLDEN COLUMN: PUSH BUILD COMMIT & MINT */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div className="sublime-card sublime-card-gold">
                  <div className="sublime-stat-row" style={{ marginBottom: 20 }}>
                    <div>
                      <div className="sublime-stat-val">{activeAsset.progressPct}%</div>
                      <div className="sublime-stat-label">Milestone progress</div>
                    </div>
                    <div>
                      <div className="sublime-stat-val">{activeAsset.commitsCount}</div>
                      <div className="sublime-stat-label">Verified commits</div>
                    </div>
                    <div>
                      <div className="sublime-stat-val sublime-gold-text">
                        {activeAsset.mintedUnits.toLocaleString()}
                      </div>
                      <div className="sublime-stat-label">Minted units</div>
                    </div>
                    <div>
                      <div className="sublime-stat-val sublime-sage-text">
                        {formatKes(activeAsset.fundingRaisedKes)}
                      </div>
                      <div className="sublime-stat-label">of {formatKes(activeAsset.fundingGoalKes)}</div>
                    </div>
                  </div>

                  <div className="sublime-progress-track" style={{ marginBottom: 10 }}>
                    <div className="sublime-progress-fill" style={{ width: `${activeAsset.progressPct}%` }} />
                  </div>
                  <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-tertiary)', marginBottom: 20 }}>
                    Latest commit: “{activeAsset.latestCommitMsg}” · sha256:{activeAsset.latestCommitHash.slice(0, 12)}
                  </div>

                  {/* Single Calm Build & Mint Form */}
                  <div
                    style={{
                      padding: 18,
                      borderRadius: 14,
                      background: 'rgba(0,0,0,0.2)',
                      border: '1px solid var(--border-hairline)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 12,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="sublime-eyebrow">PUSH WORK &amp; MINT ASSET UNITS</span>
                      <span style={{ fontSize: 11.5, color: 'var(--ep-verified)' }}>
                        <span className="autopilot-dot" style={{ marginRight: 6 }} />
                        Agents handle Ed25519 receipt &amp; ledger sync
                      </span>
                    </div>
                    <input
                      className="sublime-input"
                      value={commitMsg}
                      onChange={(e) => setCommitMsg(e.target.value)}
                      placeholder={`Describe what you built or improved on ${activeAsset.name}…`}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') pushCommit();
                      }}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>Mint on verify:</span>
                        {[25, 50, 100, 150].map((u) => (
                          <button
                            key={u}
                            className={`persona-pill-btn ${mintUnits === u ? 'active' : ''}`}
                            style={{ border: '1px solid var(--border-subtle)', fontSize: 11.5 }}
                            onClick={() => setMintUnits(u)}
                          >
                            +{u}
                          </button>
                        ))}
                      </div>
                      <button
                        className="btn-sublime-gold"
                        disabled={busyAction === 'commit'}
                        onClick={pushCommit}
                      >
                        <GitCommitHorizontal size={15} />
                        {busyAction === 'commit' ? 'Pushing & Minting…' : `Push Commit & Mint +${mintUnits}`}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Recent Backers & Collaborators */}
                <div className="sublime-two-grid">
                  <div className="sublime-card">
                    <div className="sublime-eyebrow" style={{ marginBottom: 12 }}>
                      COLLABORATORS ({activeAsset.collaborators.length})
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {activeAsset.collaborators.map((c) => (
                        <div
                          key={c.actorId}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            paddingBottom: 8,
                            borderBottom: '1px solid var(--border-subtle)',
                          }}
                        >
                          <strong style={{ fontSize: 13.5, fontWeight: 500 }}>{c.name}</strong>
                          <span style={{ fontSize: 12, color: 'var(--ink-tertiary)' }}>{c.role}</span>
                        </div>
                      ))}
                    </div>
                    {!alreadyCollab && (
                      <button
                        className="btn-sublime-sage"
                        style={{ width: '100%', marginTop: 14 }}
                        disabled={busyAction === 'join'}
                        onClick={joinTeam}
                      >
                        <UserPlus size={14} /> Join as Collaborator
                      </button>
                    )}
                  </div>

                  <div className="sublime-card">
                    <div className="sublime-eyebrow" style={{ marginBottom: 12 }}>
                      RECENT BACKERS ({assetBackers.length})
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {assetBackers.slice(0, 4).map((b) => (
                        <div
                          key={b.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            paddingBottom: 8,
                            borderBottom: '1px solid var(--border-subtle)',
                          }}
                        >
                          <div>
                            <div style={{ fontSize: 13.5, fontWeight: 500 }}>{b.investorName}</div>
                            <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
                              +{b.unitsAllocated} units
                            </div>
                          </div>
                          <span className="mono sublime-gold-text" style={{ fontSize: 12.5 }}>
                            {formatKes(b.amountKes)}
                          </span>
                        </div>
                      ))}
                      {assetBackers.length === 0 && (
                        <div style={{ fontSize: 12.5, color: 'var(--ink-tertiary)' }}>
                          Be the first community member to back {activeAsset.name}.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* RIGHT GOLDEN COLUMN: 1-TAP BACKING & OPEN COLLABORATOR ROLES */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div className="sublime-card">
                  <div className="sublime-eyebrow sublime-gold-text" style={{ marginBottom: 8 }}>
                    BACK THIS ASSET
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--ink-secondary)', marginBottom: 14, lineHeight: 1.5 }}>
                    Unit reference price: <strong className="mono">{formatKes(activeAsset.unitPriceKes)}</strong> ·
                    Your wallet: <strong className="mono">{formatKes(data.human.wallet.cashKes)}</strong>
                  </div>

                  <div style={{ marginBottom: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
                      <span style={{ color: 'var(--ink-secondary)' }}>Funding progress</span>
                      <span className="mono sublime-gold-text">{fundedPct}%</span>
                    </div>
                    <div className="sublime-progress-track">
                      <div className="sublime-progress-fill" style={{ width: `${fundedPct}%` }} />
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
                    {[25000, 50000, 100000, 250000].map((amt) => (
                      <button
                        key={amt}
                        className={`persona-pill-btn ${backAmount === amt ? 'active' : ''}`}
                        style={{
                          border:
                            backAmount === amt
                              ? '1px solid var(--gold-border)'
                              : '1px solid var(--border-subtle)',
                        }}
                        onClick={() => setBackAmount(amt)}
                      >
                        {formatKes(amt)}
                      </button>
                    ))}
                  </div>

                  <button
                    className="btn-sublime-gold"
                    style={{ width: '100%' }}
                    disabled={busyAction === 'back'}
                    onClick={backAsset}
                  >
                    <Coins size={15} />
                    {busyAction === 'back'
                      ? 'Processing…'
                      : `Back ${activeAsset.name} · ${formatKes(backAmount)}`}
                  </button>
                </div>

                <div className="sublime-card">
                  <div className="sublime-eyebrow" style={{ marginBottom: 10 }}>
                    OPEN COLLABORATION ROLES
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {activeAsset.openRoles.map((role) => (
                      <div
                        key={role}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 10,
                          background: 'rgba(0,0,0,0.16)',
                          border: '1px solid var(--border-subtle)',
                          fontSize: 13,
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                        }}
                      >
                        <span>{role}</span>
                        <span className="sublime-chip sublime-chip-sage" style={{ fontSize: 10 }}>
                          Open
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })() : stageFilter === 'cells' && selectedCell ? (() => {
        const localCostKes = selectedCell.subsystems.reduce((sum, s) => sum + s.unitCostKes, 0);
        const grossMarginPct = Math.round(
          ((selectedCell.unitPriceKes - localCostKes) / Math.max(1, selectedCell.unitPriceKes)) * 100
        );
        const confirmedUnits = Math.max(
          1,
          Math.round(selectedCell.confirmedPoValueKes / Math.max(1, selectedCell.unitPriceKes))
        );
        return (
        <div className="canvas-scroll">
          <div className="oma-page-head" style={{ marginBottom: 14 }}>
            <div>
              <div
                className="mono"
                style={{ fontSize: 10, letterSpacing: '0.1em', color: 'var(--ep-verified)', marginBottom: 4 }}
              >
                03 · WORKBENCH · PRODUCTION CELL FOUNDRY · {selectedCell.code} ·{' '}
                {selectedCell.epochStage.toUpperCase()}
              </div>
              <h1 className="constitutional-title">{selectedCell.name}</h1>
              <div style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 4 }}>
                {selectedCell.productSpec}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {selectedCell.undertakingId && (
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    onSelectUndertaking(selectedCell.undertakingId!);
                    setStageFilter('all');
                  }}
                >
                  Open Linked Undertaking <ArrowRight size={11} />
                </button>
              )}
              {onOpenCapitalRail && (
                <button className="btn btn-sm btn-authority" onClick={onOpenCapitalRail}>
                  <Shield size={11} /> Proof-to-Capital Rail ({linkedPackets.length})
                </button>
              )}
            </div>
          </div>

          {/* Core Production Cell Strategic KPI Strip */}
          <div className="pp-metric-strip" style={{ marginBottom: 14 }}>
            <div className="pp-kpi">
              <span className="pp-kpi-label">DOMESTIC VALUE ADDED</span>
              <span className="pp-kpi-val">{selectedCell.domesticValueAddedPct}%</span>
              <span className="pp-kpi-sub">Local value capture</span>
            </div>
            <div className="pp-kpi">
              <span className="pp-kpi-label">CONFIRMED DEMAND PO</span>
              <span className="pp-kpi-val">{formatKes(selectedCell.confirmedPoValueKes)}</span>
              <span className="pp-kpi-sub">{confirmedUnits} units anchored</span>
            </div>
            <div className="pp-kpi">
              <span className="pp-kpi-label">LOCAL VS IMPORT UNIT</span>
              <span className="pp-kpi-val">{formatKes(selectedCell.unitPriceKes)}</span>
              <span className="pp-kpi-sub">
                vs {formatKes(selectedCell.importedAlternativeKes)} import
              </span>
            </div>
            <div className="pp-kpi">
              <span className="pp-kpi-label">PRODUCTIVE JOBS</span>
              <span className="pp-kpi-val">{selectedCell.jobsCreated}</span>
              <span className="pp-kpi-sub">+{selectedCell.apprenticeshipsCreated} apprenticeships</span>
            </div>
            <div className="pp-kpi">
              <span className="pp-kpi-label">CAPITAL COMMITTED</span>
              <span className="pp-kpi-val">
                {Math.round(
                  (selectedCell.capitalCommittedKes / Math.max(1, selectedCell.capitalRequirementKes)) * 100
                )}
                %
              </span>
              <span className="pp-kpi-sub">
                {formatKes(selectedCell.capitalCommittedKes)} / {formatKes(selectedCell.capitalRequirementKes)}
              </span>
            </div>
            <div className="pp-kpi">
              <span className="pp-kpi-label">GROSS MARGIN / UNIT</span>
              <span className="pp-kpi-val">{grossMarginPct}%</span>
              <span className="pp-kpi-sub">Non-extractive domestic IP</span>
            </div>
          </div>

          {/* Industrial Multiplication Engine Banner */}
          <div className="multiplier-banner">
            <div style={{ maxWidth: 680 }}>
              <div
                className="mono"
                style={{ fontSize: 10, letterSpacing: '0.09em', color: 'var(--ep-verified)', marginBottom: 4 }}
              >
                <GitBranch size={11} style={{ verticalAlign: -1, marginRight: 5 }} />
                INDUSTRIAL MULTIPLICATION ENGINE · ENTERPRISE 1 → TIER-2 SUPPLIER CELL
              </div>
              {spawnedSignal ? (
                <div style={{ fontSize: 12.5, color: 'var(--ink-primary)' }}>
                  <strong>{selectedCell.code}</strong> has anchored Tier-2 upstream opportunity{' '}
                  <span className="mono" style={{ color: 'var(--ep-verified)' }}>
                    {spawnedSignal.code}
                  </span>
                  : <strong>{spawnedSignal.title}</strong> ({formatKes(spawnedSignal.annualSpendKes)}/yr local demand).
                </div>
              ) : (
                <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                  Enterprise 1 currently imports Phase-1 bridge components. Trigger Industrial Multiplication to turn{' '}
                  <strong>{selectedCell.name}</strong> into the anchor buyer for a Tier-2 local component Production Cell.
                </div>
              )}
            </div>

            {spawnedSignal ? (
              <button className="btn btn-sm btn-verified" onClick={onOpenIntelligencePpe}>
                Form Tier-2 Cell in PPE <ArrowRight size={11} />
              </button>
            ) : (
              <button
                className="btn btn-sm btn-verified"
                disabled={spawningMultiplier}
                onClick={() => handleSpawnMultiplier(selectedCell.id)}
              >
                <Sparkles size={11} />{' '}
                {spawningMultiplier ? 'Detecting Upstream Tier-2...' : 'Spawn Tier-2 Multiplier Opportunity'}
              </button>
            )}
          </div>

          {/* 10-ELEMENT PRODUCTION CELL CONSTITUTION */}
          <div className="cell-constitution-grid">
            {/* Elements 01 & 02: Spec + Demand Anchor */}
            <div className="cell-constitution-card">
              <div className="cell-const-index">01 · PRODUCT SPECIFICATION &amp; 02 · DEMAND ANCHOR</div>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-primary)' }}>
                {selectedCell.sector} · {selectedCell.region}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                {selectedCell.productSpec}
              </div>
              <div
                style={{
                  padding: '9px 11px',
                  borderRadius: 6,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 12,
                }}
              >
                <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-tertiary)', marginBottom: 3 }}>
                  VERIFIED BUYER CONSORTIUM ANCHOR
                </div>
                <strong style={{ color: 'var(--ink-primary)' }}>{selectedCell.demandAnchor}</strong>
              </div>
            </div>

            {/* Elements 04, 06, 07: Distribution, Workflows & Standards */}
            <div className="cell-constitution-card">
              <div className="cell-const-index">04 · DISTRIBUTION &amp; SERVICE · 06 · WORKFLOW · 07 · STANDARDS</div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                <strong style={{ color: 'var(--ink-primary)' }}>Distribution &amp; Service Channel:</strong>{' '}
                {selectedCell.distributionChannel}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                <strong style={{ color: 'var(--ink-primary)' }}>Standards Protocol:</strong>{' '}
                {selectedCell.standardsCertification}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                <EpistemicPill label={`Origin Signal: ${selectedCell.signalId}`} tone="authority" />
                <EpistemicPill label={selectedCell.epochStage.replace(/_/g, ' ')} tone="verified" />
              </div>
            </div>

            {/* Element 03: Bill of Materials & Subsystem Capability Decomposition (FULL WIDTH) */}
            <div className="cell-constitution-card" style={{ gridColumn: '1 / -1' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div className="cell-const-index">
                  <Layers size={11} style={{ verticalAlign: -1, marginRight: 5 }} />
                  03 · BILL OF MATERIALS &amp; LOCAL CAPABILITY DECOMPOSITION ({selectedCell.subsystems.length}{' '}
                  SUBSYSTEMS)
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <span className="sourcing-pill local_ready">
                    Local Ready: {selectedCell.subsystems.filter((s) => s.sourcingMode === 'local_ready').length}
                  </span>
                  <span className="sourcing-pill local_develop">
                    Local Develop: {selectedCell.subsystems.filter((s) => s.sourcingMode === 'local_develop').length}
                  </span>
                  <span className="sourcing-pill import_phase_1">
                    Import Phase-1 Bridge:{' '}
                    {selectedCell.subsystems.filter((s) => s.sourcingMode === 'import_phase_1').length}
                  </span>
                </div>
              </div>

              <table className="ledger-table" style={{ marginTop: 4 }}>
                <thead>
                  <tr>
                    <th>Subsystem / Component</th>
                    <th>Local Partner / Bridge Source</th>
                    <th style={{ width: 145 }}>Capability Readiness</th>
                    <th style={{ width: 125, textAlign: 'right' }}>Unit Cost</th>
                    <th style={{ width: 115, textAlign: 'right' }}>Local Capture</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedCell.subsystems.map((sub) => (
                    <tr key={sub.id}>
                      <td>
                        <strong>{sub.name}</strong>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-tertiary)', marginTop: 2 }}>
                          {sub.capabilityNotes}
                        </div>
                      </td>
                      <td style={{ fontSize: 12 }}>{sub.providerInstitution}</td>
                      <td>
                        <span className={`sourcing-pill ${sub.sourcingMode}`}>
                          {sub.sourcingMode === 'local_ready'
                            ? 'LOCAL READY'
                            : sub.sourcingMode === 'local_develop'
                            ? 'LOCAL DEVELOP'
                            : 'IMPORT PHASE-1'}
                        </span>
                      </td>
                      <td className="mono" style={{ textAlign: 'right', fontSize: 12 }}>
                        {formatKes(sub.unitCostKes)}
                      </td>
                      <td
                        className="mono"
                        style={{
                          textAlign: 'right',
                          fontSize: 12,
                          color:
                            sub.localValueCapturePct >= 75
                              ? 'var(--ep-verified)'
                              : sub.localValueCapturePct >= 40
                              ? 'var(--ep-contested)'
                              : 'var(--ep-federated)',
                        }}
                      >
                        {sub.localValueCapturePct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Element 05: Jobs Engine — Jobs Emerge Directly from Production Formation (FULL WIDTH) */}
            <div className="cell-constitution-card" style={{ gridColumn: '1 / -1' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div className="cell-const-index">
                  <Users size={11} style={{ verticalAlign: -1, marginRight: 5 }} />
                  05 · JOBS ENGINE · AUTO-GENERATED ROLES, APPRENTICESHIPS &amp; MISSING-SKILL STUDIO WORKFLOWS
                </div>
                {onOpenStudioPacks && (
                  <button className="btn btn-sm" onClick={onOpenStudioPacks}>
                    <GraduationCap size={11} /> Open Studio Training Workflows
                  </button>
                )}
              </div>

              <table className="ledger-table" style={{ marginTop: 4 }}>
                <thead>
                  <tr>
                    <th style={{ width: 130 }}>Function Area</th>
                    <th>Role Title</th>
                    <th style={{ width: 105, textAlign: 'right' }}>Headcount</th>
                    <th style={{ width: 115, textAlign: 'right' }}>Apprentices</th>
                    <th style={{ width: 125, textAlign: 'right' }}>Monthly Wage</th>
                    <th style={{ width: 220 }}>Readiness / Studio Module</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedCell.jobsBlueprint.map((r) => (
                    <tr key={r.id}>
                      <td className="mono" style={{ fontSize: 11, color: 'var(--ink-tertiary)' }}>
                        {r.functionArea}
                      </td>
                      <td>
                        <strong>{r.title}</strong>
                      </td>
                      <td className="mono" style={{ textAlign: 'right' }}>
                        {r.headcount}
                      </td>
                      <td className="mono" style={{ textAlign: 'right', color: 'var(--ep-verified)' }}>
                        +{r.apprenticeshipSlots}
                      </td>
                      <td className="mono" style={{ textAlign: 'right' }}>
                        {formatKes(r.monthlyWageKes)}
                      </td>
                      <td>
                        {r.studioTrainingModule ? (
                          <button
                            className="sourcing-pill local_develop"
                            style={{ cursor: 'pointer' }}
                            onClick={onOpenStudioPacks}
                            title="Open missing-skill training workflow in Studio"
                          >
                            <GraduationCap size={10} /> {r.studioTrainingModule}
                          </button>
                        ) : (
                          <span className="sourcing-pill local_ready">
                            {r.availability.replace(/_/g, ' ').toUpperCase()}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Elements 08, 09, 10: Unit Economics + Domestic IP & Royalty Governance + Accountability */}
            <div className="cell-constitution-card">
              <div className="cell-const-index">08 · UNIT ECONOMICS &amp; IMPORT PARITY</div>
              <div className="mono" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 11.5 }}>
                <div style={{ padding: 9, background: 'var(--bg-elevated)', borderRadius: 6 }}>
                  <div style={{ fontSize: 9.5, color: 'var(--ink-tertiary)' }}>TARGET CELL PRICE</div>
                  <div style={{ fontSize: 15, color: 'var(--ep-verified)', marginTop: 2 }}>
                    {formatKes(selectedCell.unitPriceKes)}
                  </div>
                </div>
                <div style={{ padding: 9, background: 'var(--bg-elevated)', borderRadius: 6 }}>
                  <div style={{ fontSize: 9.5, color: 'var(--ink-tertiary)' }}>LANDED IMPORT PRICE</div>
                  <div style={{ fontSize: 15, color: 'var(--ink-primary)', marginTop: 2 }}>
                    {formatKes(selectedCell.importedAlternativeKes)}
                  </div>
                </div>
                <div style={{ padding: 9, background: 'var(--bg-elevated)', borderRadius: 6 }}>
                  <div style={{ fontSize: 9.5, color: 'var(--ink-tertiary)' }}>BOM SUBSYSTEM COST</div>
                  <div style={{ fontSize: 14, color: 'var(--ink-primary)', marginTop: 2 }}>
                    {formatKes(localCostKes)}
                  </div>
                </div>
                <div style={{ padding: 9, background: 'var(--bg-elevated)', borderRadius: 6 }}>
                  <div style={{ fontSize: 9.5, color: 'var(--ink-tertiary)' }}>IMPORT SAVINGS / UNIT</div>
                  <div style={{ fontSize: 14, color: 'var(--ep-verified)', marginTop: 2 }}>
                    {formatKes(Math.max(0, selectedCell.importedAlternativeKes - selectedCell.unitPriceKes))}
                  </div>
                </div>
              </div>
            </div>

            <div className="cell-constitution-card">
              <div className="cell-const-index">09 · DOMESTIC OWNERSHIP &amp; CREATOR IP RIGHTS · 10 · ACCOUNTABILITY</div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
                <strong style={{ color: 'var(--ink-primary)' }}>Ownership Structure:</strong>{' '}
                {selectedCell.ownershipStructure}
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '8px 10px',
                  borderRadius: 6,
                  background: 'rgba(126, 166, 134, 0.08)',
                  border: '1px solid rgba(126, 166, 134, 0.25)',
                  fontSize: 11.5,
                  gap: 8,
                }}
              >
                <span>
                  <Factory size={12} style={{ verticalAlign: -2, marginRight: 5 }} />
                  {selectedCell.ipLicenseTerms}
                </span>
                <span className="mono" style={{ fontSize: 10, color: 'var(--ep-verified)', flexShrink: 0 }}>
                  NON-EXTRACTIVE
                </span>
              </div>
            </div>
          </div>
        </div>
        );
      })() : stageFilter === 'intake' ? (
        /* Intake Stage Queue View */
        <div className="canvas-scroll">
          <div className="oma-page-head">
            <div>
              <div
                className="mono"
                style={{ fontSize: 10, letterSpacing: '0.1em', color: 'var(--ink-tertiary)', marginBottom: 4 }}
              >
                03 · WORKBENCH · INTAKE &amp; OPPORTUNITY CONVERSION
              </div>
              <h1 className="constitutional-title">Awaiting Mandate Authorisation</h1>
            </div>
            <button className="btn btn-sm btn-authority" onClick={onOpenCommonsBriefs}>
              Open Commons Brief Compiler <ArrowRight size={11} />
            </button>
          </div>

          <div className="section-block">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th style={{ width: 120 }}>Code</th>
                  <th>Opportunity Brief</th>
                  <th style={{ width: 110 }}>Urgency</th>
                  <th style={{ width: 180, textAlign: 'right' }}>Authorise into Execution</th>
                </tr>
              </thead>
              <tbody>
                {openIntake.map((intent) => {
                  const canAuth = data.currentActor.permissions.includes('authorise_undertaking');
                  return (
                    <tr key={intent.id}>
                      <td className="code-id">{intent.code}</td>
                      <td>
                        <strong>{intent.title}</strong>
                        <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                          {intent.description}
                        </div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)', marginTop: 4 }}>
                          {intent.location} · {intent.domainPackId}
                        </div>
                      </td>
                      <td>
                        <EpistemicPill
                          label={`U${intent.urgencyScore}/10`}
                          tone={
                            intent.urgencyScore >= 9
                              ? 'breach'
                              : intent.urgencyScore >= 7
                              ? 'contested'
                              : 'neutral'
                          }
                        />
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          className="btn btn-sm btn-verified"
                          disabled={!canAuth}
                          onClick={async () => {
                            const res = await onExecuteCommand('authorise_undertaking', {
                              intentionId: intent.id,
                              mandateText: `Authorised in Workbench from ${intent.code}: ${intent.title}`,
                              budgetEnvelopeKes: 1450000,
                            });
                            setStageFilter('all');
                            if (res?.result?.undertakingId) {
                              onSelectUndertaking(res.result.undertakingId);
                            }
                          }}
                        >
                          <CheckCircle2 size={11} /> Authorise Work
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {openIntake.length === 0 && (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', color: 'var(--ink-tertiary)', padding: 24 }}>
                      All briefs are authorised.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        dossier && (
          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
            <UndertakingWorkspace
              dossier={dossier}
              currentActor={data.currentActor}
              actors={data.actors}
              institutions={data.institutions}
              workflows={data.workflows}
              activeStratum={activeStratum}
              onChangeStratum={onChangeStratum}
              onExecuteCommand={onExecuteCommand}
              onSelectInspect={onSelectInspect}
              onExportVcToVerifier={onExportVcToVerifier}
            />
          </div>
        )
      )}
    </div>
  );
}
