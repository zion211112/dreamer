import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Coins,
  Compass,
  GitCommitHorizontal,
  Heart,
  Layers,
  Plus,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react';
import type { BootstrapPayload, BuilderAsset } from '../../shared/types';
import { formatKes } from './EpistemicUI';

interface Props {
  data: BootstrapPayload;
  onExecuteCommand: (command: string, payload: Record<string, unknown>) => Promise<any>;
  onNavigate: (surface: 'operate' | 'studio' | 'connect', tab: string) => void;
  onOpenAssetInWorkbench: (assetId: string) => void;
  onToggleDeepOverview: () => void;
}

export function SublimeDesk({
  data,
  onExecuteCommand,
  onNavigate,
  onOpenAssetInWorkbench,
  onToggleDeepOverview,
}: Props) {
  const actor = data.currentActor;
  const isInvestorLead = actor.id === 'ACT-CHRISTINE';
  const perms: string[] = actor.permissions ?? [];
  const needsYou = useMemo(() => {
    const rows: Array<{ label: string; count: number; go: [string, string] }> = [];
    if (perms.includes('verify_claim'))
      rows.push({
        label: 'Claims awaiting your verification',
        count: data.claims.filter((c: any) => c.assuranceState === 'contested' || c.reviewDisposition === 'pending').length,
        go: ['operate', 'workbench'],
      });
    if (perms.includes('corroborate_delivery'))
      rows.push({
        label: 'Contested accounts at your site',
        count: data.claims.filter((c: any) => c.assuranceState === 'contested').length,
        go: ['operate', 'workbench'],
      });
    if (perms.includes('authorise_undertaking'))
      rows.push({
        label: 'Needs awaiting authorisation',
        count: data.intentions.filter((i: any) => i.lifecycleState === 'submitted').length,
        go: ['operate', 'commons'],
      });
    if (perms.includes('submit_completion_claim'))
      rows.push({
        label: 'Work in your hands',
        count: data.undertakings.filter((u: any) => u.executionState === 'in_progress' || u.executionState === 'mobilising').length,
        go: ['operate', 'workbench'],
      });
    if (perms.includes('report_need'))
      rows.push({
        label: 'Open needs you can add to',
        count: data.intentions.filter((i: any) => i.lifecycleState === 'active').length,
        go: ['operate', 'commons'],
      });
    return rows.filter((r) => r.count > 0);
  }, [data, perms]);

  const wallet = data.human.wallet;
  const assets = data.human.assets;

  const ownedAssets = useMemo(
    () => assets.filter((a) => a.ownerActorId === actor.id),
    [assets, actor.id]
  );

  const [selectedAssetId, setSelectedAssetId] = useState<string>(
    ownedAssets[0]?.id ?? assets[0]?.id ?? 'ASSET-BENBENOS'
  );
  const activeAsset =
    assets.find((a) => a.id === selectedAssetId) ?? ownedAssets[0] ?? assets[0];

  const deskMode: 'builder' | 'backer' | 'authority' | 'verifier' | 'producer' | 'custodian' = isInvestorLead
    ? 'backer'
    : ownedAssets.length > 0
    ? 'builder'
    : perms.includes('authorise_undertaking')
    ? 'authority'
    : perms.includes('verify_claim')
    ? 'verifier'
    : perms.includes('submit_completion_claim')
    ? 'producer'
    : 'custodian';
  const deskAssets = ownedAssets.length > 0 ? ownedAssets : assets;
  const firstName = actor.name.replace(/^(Eng\.|Dr\.|Mr\.|Mrs\.|Ms\.|Prof\.)\s+/, '').split(' ')[0];

  // A persona switch must not leave you looking at the previous person's asset.
  useEffect(() => {
    setSelectedAssetId(ownedAssets[0]?.id ?? assets[0]?.id ?? '');
  }, [actor.id]);

  // Builder 1-tap commit state
  const [commitMsg, setCommitMsg] = useState('');
  const [mintAmount, setMintAmount] = useState(50);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Investor 1-tap top-up & backing state
  const [showTopup, setShowTopup] = useState(false);
  const [customDeposit, setCustomDeposit] = useState('100000');
  const [investAmount, setInvestAmount] = useState(50000);

  // Quick Idea composer toggle
  const [showQuickIdea, setShowQuickIdea] = useState(false);
  const [ideaTitle, setIdeaTitle] = useState('');
  const [ideaBody, setIdeaBody] = useState('');
  const [ideaCommunity, setIdeaCommunity] = useState<'Builders' | 'Sociology' | 'Industrial' | 'Open Ideas'>(
    isInvestorLead ? 'Sociology' : 'Builders'
  );
  const [seekingCollab, setSeekingCollab] = useState(true);

  const myInvestments = useMemo(
    () => data.human.investments.filter((i) => i.investorActorId === actor.id),
    [data.human.investments, actor.id]
  );

  const openOpportunities = useMemo(
    () => data.human.opportunities.filter((w) => w.status === 'open'),
    [data.human.opportunities]
  );

  const totalMinutesSaved = useMemo(
    () => data.human.autopilotLog.reduce((s, r) => s + r.savedMinutes, 0),
    [data.human.autopilotLog]
  );

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusyKey(key);
    try {
      await fn();
    } finally {
      setBusyKey(null);
    }
  };

  const handleQuickCommit = async () => {
    if (!activeAsset) return;
    await runAction('commit', async () => {
      await onExecuteCommand('push_asset_commit', {
        assetId: activeAsset.id,
        commitMessage:
          commitMsg.trim() || `ship(${activeAsset.code.toLowerCase()}): refined core milestone`,
        mintUnits: mintAmount,
      });
      setCommitMsg('');
    });
  };

  const handleAddFunds = async (amount: number) => {
    await runAction(`deposit-${amount}`, async () => {
      await onExecuteCommand('add_wallet_funds', {
        amountKes: amount,
        rail: 'M-Pesa Instant Rail',
      });
      setShowTopup(false);
    });
  };

  const handleInvest = async (assetId: string, amount: number) => {
    await runAction(`invest-${assetId}`, async () => {
      await onExecuteCommand('invest_in_asset', {
        assetId,
        amountKes: amount,
      });
    });
  };

  const handlePostQuickIdea = async () => {
    if (!ideaTitle.trim()) return;
    await runAction('post-idea', async () => {
      await onExecuteCommand('post_commons_idea', {
        community: ideaCommunity,
        title: ideaTitle.trim(),
        body: ideaBody.trim() || ideaTitle.trim(),
        seekingCollaborators: seekingCollab,
        linkedAssetId: activeAsset?.id ?? null,
      });
      setIdeaTitle('');
      setIdeaBody('');
      setShowQuickIdea(false);
    });
  };

  return (
    <div className="sublime-shell-scroll">
      {/* Calm Luxury Editorial Greeting */}
      <header className="sublime-greeting">
        <div>
          <div className="sublime-eyebrow" style={{ marginBottom: 8 }}>
            MY DESK
          </div>
          <h1 className="sublime-display">Welcome back, {firstName}.</h1>
          <p className="sublime-sub">
            {data.currentInstitution.name}
            {needsYou.length > 0 ? ` · ${needsYou.reduce((n, r) => n + r.count, 0)} items need your signature` : ''}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            className="btn-sublime-ghost"
            onClick={() => setShowTopup((v) => !v)}
            title="Add funds to your workspace wallet"
          >
            <Wallet size={13} className="sublime-gold-text" />
            <span>{formatKes(wallet.cashKes)}</span>
            <Plus size={12} />
          </button>
          <button className="btn-sublime-ghost" onClick={onToggleDeepOverview}>
            <Layers size={13} /> Ontology
          </button>
        </div>
      </header>

      {/* Instant 1-Tap Add Funds Strip (Expandable, zero friction) */}
      {showTopup && (
        <div
          className="sublime-card sublime-card-gold"
          style={{
            marginBottom: 22,
            padding: '18px 22px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div className="sublime-eyebrow sublime-gold-text">ADD FUNDS</div>
            <div style={{ fontSize: 13.5, color: 'var(--ink-secondary)', marginTop: 4 }}>M-PESA or bank transfer</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {[50000, 150000, 500000].map((amt) => (
              <button
                key={amt}
                className="btn-sublime-gold"
                disabled={busyKey !== null}
                onClick={() => handleAddFunds(amt)}
              >
                + {formatKes(amt)}
              </button>
            ))}
            <input
              className="sublime-input mono"
              style={{ width: 120, padding: '8px 12px', fontSize: 12.5 }}
              type="number"
              min={5000}
              step={5000}
              value={customDeposit}
              onChange={(e) => setCustomDeposit(e.target.value)}
            />
            <button
              className="btn-sublime-sage"
              disabled={busyKey !== null}
              onClick={() => handleAddFunds(Number(customDeposit) || 50000)}
            >
              Deposit
            </button>
          </div>
        </div>
      )}

      {/* ====================================================================
          GOLDEN RATIO (φ = 1.618 : 1) MAIN HORIZON
          Left (61.8%): Minimal Human Intent Surface (Push Commit OR Invest)
          Right (38.2%): Sacred-Geometry Golden Orbit + Quiet Background Agents
          ==================================================================== */}
      <section className="sublime-phi-grid">
        {/* LEFT GOLDEN COLUMN (61.8%) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {deskMode === 'builder' && activeAsset ? (
            /* KEMOLY / BUILDER EFFORTLESS 1-TAP WORK & MINT CARD */
            <div className="sublime-card sublime-card-gold">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
                <h2 style={{ fontFamily: 'var(--font-sans)', fontSize: 19, fontWeight: 550, margin: 0 }}>
                  {activeAsset.name}
                </h2>
                <button className="btn-sublime-ghost" onClick={() => onOpenAssetInWorkbench(activeAsset.id)}>
                  Open Studio <ArrowRight size={12} />
                </button>
              </div>

              {/* Clean Progress & Backing Bar */}
              <div style={{ margin: '20px 0 18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 7 }}>
                  <span style={{ color: 'var(--ink-secondary)' }}>
                    <strong style={{ color: 'var(--ink-primary)' }}>{activeAsset.progressPct}%</strong> released · {activeAsset.commitsCount} commits
                  </span>
                  <span className="mono" style={{ color: 'var(--gold)' }}>
                    {formatKes(activeAsset.fundingRaisedKes)} of {formatKes(activeAsset.fundingGoalKes)}
                  </span>
                </div>
                <div className="sublime-progress-track">
                  <div className="sublime-progress-fill" style={{ width: `${activeAsset.progressPct}%` }} />
                </div>
              </div>

              {/* THE ONE EFFORTLESS ACTION: PUSH COMMIT & MINT */}
              <div
                style={{
                  padding: 16,
                  borderRadius: 14,
                  background: 'rgba(0, 0, 0, 0.2)',
                  border: '1px solid var(--border-hairline)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span className="sublime-eyebrow">SHIP WORK</span>
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    className="sublime-input"
                    style={{ flex: '1 1 260px' }}
                    value={commitMsg}
                    onChange={(e) => setCommitMsg(e.target.value)}
                    placeholder="What did you ship?"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleQuickCommit();
                    }}
                  />
                  <select
                    className="sublime-input mono"
                    style={{ width: 126, padding: '11px 10px', fontSize: 12 }}
                    value={mintAmount}
                    onChange={(e) => setMintAmount(Number(e.target.value))}
                    title="Units to mint on commit"
                  >
                    <option value={25}>+25 units</option>
                    <option value={50}>+50 units</option>
                    <option value={100}>+100 units</option>
                  </select>
                  <button
                    className="btn-sublime-gold"
                    disabled={busyKey === 'commit'}
                    onClick={handleQuickCommit}
                  >
                    <GitCommitHorizontal size={15} />
                    {busyKey === 'commit' ? 'Shipping…' : 'Push & mint'}
                  </button>
                </div>
              </div>

              {/* Clean Quiet Stats Footer */}
              <div className="sublime-divider" />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                  <span>
                    <Users size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
                    {activeAsset.collaborators.length} collaborators
                  </span>
                  <span>
                    <Coins size={13} style={{ verticalAlign: -2, marginRight: 5, color: 'var(--gold)' }} />
                    Your units: <strong style={{ color: 'var(--ink-primary)' }}>{wallet.mintedUnits.toLocaleString()}</strong>
                  </span>
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn-sublime-ghost" onClick={() => setShowQuickIdea((v) => !v)}>
                    <Sparkles size={13} /> Post idea
                  </button>
                  <button className="btn-sublime-ghost" onClick={() => onNavigate('operate', 'network')}>
                    Find Work <ArrowRight size={12} />
                  </button>
                </div>
              </div>
            </div>
          ) : deskMode !== 'backer' ? (
            /* MANDATE QUEUE — records this actor's permissions make them the right person for */
            <div className="sublime-card sublime-card-gold">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginBottom: 14 }}>
                <div className="sublime-eyebrow sublime-gold-text">NEEDS YOU</div>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>{actor.role}</span>
              </div>
              {needsYou.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>Nothing awaits your signature today.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {needsYou.map((row, i) => (
                    <button
                      key={row.label}
                      onClick={() => onNavigate(row.go[0] as any, row.go[1])}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14,
                        padding: '13px 2px', textAlign: 'left', background: 'transparent', border: 'none',
                        borderTop: i === 0 ? 'none' : '1px solid var(--border-subtle)', cursor: 'pointer',
                      }}
                    >
                      <span style={{ fontSize: 13.5, color: 'var(--ink-primary)' }}>{row.label}</span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span className="mono" style={{ fontSize: 15, color: 'var(--gold)', fontVariantNumeric: 'tabular-nums' }}>{row.count}</span>
                        <ArrowRight size={13} style={{ color: 'var(--ink-tertiary)' }} />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* CHRISTINE / BACKER & SOCIOLOGIST EFFORTLESS 1-TAP FUNDING & COMMONS CARD */
            <div className="sublime-card sublime-card-gold">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}>
                <div>
                  <div className="sublime-eyebrow sublime-gold-text">WALLET</div>
                  <div className="sublime-stat-row" style={{ marginTop: 10 }}>
                    <div>
                      <div className="sublime-stat-val">{formatKes(wallet.cashKes)}</div>
                      <div className="sublime-stat-label">Available to back</div>
                    </div>
                    <div>
                      <div className="sublime-stat-val sublime-gold-text">{formatKes(wallet.investedKes)}</div>
                      <div className="sublime-stat-label">Invested in local assets</div>
                    </div>
                    <div>
                      <div className="sublime-stat-val sublime-sage-text">{myInvestments.length}</div>
                      <div className="sublime-stat-label">Active positions</div>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="btn-sublime-gold" onClick={() => setShowTopup((v) => !v)}>
                    <Plus size={14} /> Add Funds
                  </button>
                  <button className="btn-sublime-ghost" onClick={() => setShowQuickIdea((v) => !v)}>
                    <Sparkles size={13} /> Post in Sociology Commons
                  </button>
                </div>
              </div>

              <div className="sublime-divider" />

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
                <span className="sublime-eyebrow">BACK A BUILDER</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 12, color: 'var(--ink-tertiary)' }}>Ticket size:</span>
                  {[25000, 50000, 100000].map((amt) => (
                    <button
                      key={amt}
                      className={`persona-pill-btn ${investAmount === amt ? 'active' : ''}`}
                      style={{
                        border:
                          investAmount === amt
                            ? '1px solid var(--gold-border)'
                            : '1px solid var(--border-subtle)',
                        fontSize: 11.5,
                      }}
                      onClick={() => setInvestAmount(amt)}
                    >
                      {formatKes(amt)}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                {assets.slice(0, 3).map((asset) => {
                  const pct = Math.min(
                    100,
                    Math.round((asset.fundingRaisedKes / Math.max(1, asset.fundingGoalKes)) * 100)
                  );
                  return (
                    <div
                      key={asset.id}
                      style={{
                        padding: '15px 16px',
                        borderRadius: 12,
                        background: 'rgba(0, 0, 0, 0.18)',
                        border:
                          asset.id === selectedAssetId
                            ? '1px solid var(--gold-border)'
                            : '1px solid var(--border-subtle)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 14,
                        flexWrap: 'wrap',
                      }}
                      onClick={() => setSelectedAssetId(asset.id)}
                    >
                      <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <strong style={{ fontSize: 15 }}>{asset.name}</strong>
                          <span className="sublime-chip mono" style={{ fontSize: 10 }}>
                            by {asset.ownerName}
                          </span>
                        </div>
                        <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 3 }}>
                          {asset.tagline}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
                          <div className="sublime-progress-track" style={{ maxWidth: 180 }}>
                            <div className="sublime-progress-fill" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="mono" style={{ fontSize: 11, color: 'var(--gold)' }}>
                            {formatKes(asset.fundingRaisedKes)} / {formatKes(asset.fundingGoalKes)} ({pct}%)
                          </span>
                        </div>
                      </div>

                      <button
                        className="btn-sublime-gold"
                        disabled={busyKey === `invest-${asset.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleInvest(asset.id, investAmount);
                        }}
                      >
                        <Coins size={14} />
                        {busyKey === `invest-${asset.id}`
                          ? 'Backing…'
                          : `Back ${formatKes(investAmount)}`}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Inline 1-Tap Idea / Sociology Post Drawer */}
          {showQuickIdea && (
            <div className="sublime-card" style={{ padding: '20px 24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <span className="sublime-eyebrow sublime-sage-text">POST AN IDEA</span>
                <select
                  className="sublime-input"
                  style={{ width: 165, padding: '6px 10px', fontSize: 12 }}
                  value={ideaCommunity}
                  onChange={(e) => setIdeaCommunity(e.target.value as any)}
                >
                  <option value="Sociology">Sociology Commons</option>
                  <option value="Builders">Builders Studio</option>
                  <option value="Industrial">Industrial Cells</option>
                  <option value="Open Ideas">Open Ideas</option>
                </select>
              </div>
              <input
                className="sublime-input"
                style={{ marginBottom: 10 }}
                value={ideaTitle}
                onChange={(e) => setIdeaTitle(e.target.value)}
                placeholder="Headline"
              />
              <textarea
                className="sublime-input"
                style={{ minHeight: 74, resize: 'vertical', marginBottom: 12 }}
                value={ideaBody}
                onChange={(e) => setIdeaBody(e.target.value)}
                placeholder="Describe what you're exploring or what kind of collaborator would make it shine…"
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: 'var(--ink-secondary)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={seekingCollab}
                    onChange={(e) => setSeekingCollab(e.target.checked)}
                  />
                  Open to collaborators
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn-sublime-ghost" onClick={() => setShowQuickIdea(false)}>
                    Cancel
                  </button>
                  <button
                    className="btn-sublime-sage"
                    disabled={!ideaTitle.trim() || busyKey === 'post-idea'}
                    onClick={handlePostQuickIdea}
                  >
                    Publish to {ideaCommunity}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT GOLDEN COLUMN (38.2%): SACRED ORBIT + QUIET AUTONOMOUS AGENTS */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {deskMode === 'builder' || deskMode === 'backer' ? (
          <div className="sublime-card" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="sublime-eyebrow">YOUR ASSETS</span>
              <button className="btn-sublime-ghost" style={{ padding: '4px 10px', fontSize: 11 }} onClick={() => onNavigate('operate', 'workbench')}>
                Workbench <ArrowRight size={11} />
              </button>
            </div>
            {deskAssets.map((a) => (
              <button
                key={a.id}
                onClick={() => setSelectedAssetId(a.id)}
                style={{ display: 'flex', flexDirection: 'column', gap: 7, textAlign: 'left', background: 'rgba(0,0,0,0.16)', border: a.id === activeAsset?.id ? '1px solid var(--gold-border)' : '1px solid var(--border-subtle)', borderRadius: 12, padding: '11px 13px', color: 'inherit', cursor: 'pointer' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
                  <span>{a.name}</span>
                  <span className="mono sublime-gold-text" style={{ fontSize: 12 }}>{a.progressPct}%</span>
                </div>
                <div style={{ height: 4, borderRadius: 4, background: 'var(--border-subtle)', overflow: 'hidden' }}>
                  <div style={{ width: `${a.progressPct}%`, height: '100%', background: 'var(--gold)' }} />
                </div>
              </button>
            ))}
          </div>
          ) : (
            /* What this actor is permitted to see, and what policy withheld */
            <div className="sublime-card" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="sublime-eyebrow">YOUR SCOPE</span>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>{data.currentInstitution.code}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
                <span style={{ color: 'var(--ink-secondary)' }}>Undertakings you can open</span>
                <span className="mono" style={{ color: 'var(--ink-primary)', fontVariantNumeric: 'tabular-nums' }}>
                  {data.sovereigntyStats.visibleUndertakingCount} / {data.sovereigntyStats.totalNetworkUndertakings}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
                <span style={{ color: 'var(--ink-secondary)' }}>Withheld by policy</span>
                <span className="mono" style={{ color: 'var(--ep-federated)', fontVariantNumeric: 'tabular-nums' }}>
                  {data.sovereigntyStats.redactedPrivateCount}
                </span>
              </div>
              <div style={{ height: 4, borderRadius: 4, background: 'var(--border-subtle)', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.round((data.sovereigntyStats.visibleUndertakingCount / Math.max(1, data.sovereigntyStats.totalNetworkUndertakings)) * 100)}%`,
                    height: '100%',
                    background: 'var(--gold)',
                  }}
                />
              </div>
            </div>
          )}

          {/* QUIET AUTONOMOUS BACKGROUND AGENTS */}
          <div className="sublime-card" style={{ padding: '18px 20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 500 }}>
                <span className="autopilot-dot" />
                {deskMode === 'builder' || deskMode === 'backer' ? 'Agent activity' : 'Agents across the network'}
              </span>
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--ep-verified)' }}>
                ~{totalMinutesSaved}m saved
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {data.human.autopilotLog.slice(0, 3).map((run) => (
                <div
                  key={run.id}
                  style={{
                    paddingBottom: 9,
                    borderBottom: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
                    <strong style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>{run.agentName}</strong>
                    <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                      {run.triggerAction}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 3, lineHeight: 1.45 }}>
                    {run.summary}
                  </div>
                </div>
              ))}
            </div>
            <button
              className="btn-sublime-ghost"
              style={{ width: '100%', marginTop: 10, justifyContent: 'space-between' }}
              onClick={() => onNavigate('operate', 'intelligence')}
            >
              <span>All agents</span>
              <ArrowRight size={12} />
            </button>
          </div>
        </div>
      </section>

      {/* ====================================================================
          BELOW THE HORIZON: 3 SERENE HUMAN LANES (WORK · COMMONS · ASSETS)
          ==================================================================== */}
      <section className="sublime-tri-grid">
        {/* LANE 1: PAID WORK YOU CAN CLAIM IN ONE TAP */}
        <div className="sublime-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="sublime-eyebrow">OPEN PAID WORK</span>
            <button className="btn-sublime-ghost" style={{ padding: '4px 10px', fontSize: 11 }} onClick={() => onNavigate('operate', 'network')}>
              All work <ArrowRight size={11} />
            </button>
          </div>
          {openOpportunities.slice(0, 2).map((w) => (
            <div
              key={w.id}
              style={{
                padding: '13px 14px',
                borderRadius: 12,
                background: 'rgba(0,0,0,0.16)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span className="sublime-chip" style={{ fontSize: 10.5 }}>{w.community}</span>
                <span className="mono sublime-gold-text" style={{ fontSize: 12, fontWeight: 500 }}>
                  {formatKes(w.rewardKes)}
                </span>
              </div>
              <div style={{ fontSize: 13.5, fontWeight: 500, marginTop: 7, lineHeight: 1.35 }}>{w.title}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
                <span style={{ fontSize: 11.5, color: 'var(--ink-tertiary)' }}>{w.commitmentType}</span>
                <button
                  className="btn-sublime-sage"
                  style={{ padding: '6px 12px', fontSize: 11.5 }}
                  disabled={busyKey === `claim-${w.id}`}
                  onClick={() =>
                    runAction(`claim-${w.id}`, async () => {
                      await onExecuteCommand('claim_work_opportunity', { workId: w.id });
                    })
                  }
                >
                  <Check size={12} /> Claim Work
                </button>
              </div>
            </div>
          ))}
          {openOpportunities.length === 0 && (
            <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
              All current tasks are claimed! Post a new collaboration call in Commons.
            </div>
          )}
        </div>

        {/* LANE 2: SOCIOLOGY & BUILDER COMMONS */}
        <div className="sublime-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="sublime-eyebrow">COMMONS</span>
            <button className="btn-sublime-ghost" style={{ padding: '4px 10px', fontSize: 11 }} onClick={() => onNavigate('operate', 'commons')}>
              Open Commons <ArrowRight size={11} />
            </button>
          </div>
          {data.human.ideas.slice(0, 2).map((idea) => (
            <div
              key={idea.id}
              style={{
                padding: '13px 14px',
                borderRadius: 12,
                background: 'rgba(0,0,0,0.16)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span className={`sublime-chip ${idea.community === 'Sociology' ? 'sublime-chip-sage' : ''}`} style={{ fontSize: 10.5 }}>
                  {idea.community}
                </span>
                <span style={{ fontSize: 11, color: 'var(--ink-tertiary)' }}>{idea.authorName}</span>
              </div>
              <div style={{ fontSize: 13.5, fontWeight: 500, marginTop: 7, lineHeight: 1.35 }}>{idea.title}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 9 }}>
                <span style={{ fontSize: 11.5, color: 'var(--ink-tertiary)' }}>
                  {idea.seekingCollaborators ? 'Seeking collaborators' : 'Community note'}
                </span>
                <button
                  className="btn-sublime-ghost"
                  style={{ padding: '4px 10px', fontSize: 11 }}
                  onClick={() => onExecuteCommand('vote_commons_idea', { ideaId: idea.id })}
                >
                  <Heart size={11} /> {idea.votes}
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* LANE 3: BACKED PORTFOLIO / PRODUCTIVE CELLS */}
        <div className="sublime-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="sublime-eyebrow">
              {isInvestorLead ? 'YOUR BACKED ASSETS' : 'PRODUCTION CELLS'}
            </span>
            <button
              className="btn-sublime-ghost"
              style={{ padding: '4px 10px', fontSize: 11 }}
              onClick={() => onNavigate('operate', isInvestorLead ? 'records' : 'workbench')}
            >
              View all <ArrowRight size={11} />
            </button>
          </div>
          {isInvestorLead ? (
            myInvestments.slice(0, 3).map((inv) => (
              <div
                key={inv.id}
                style={{
                  padding: '12px 14px',
                  borderRadius: 12,
                  background: 'rgba(0,0,0,0.16)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 500 }}>{inv.assetName}</div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--ink-tertiary)', marginTop: 2 }}>
                    {inv.unitsAllocated} verified units
                  </div>
                </div>
                <span className="mono sublime-gold-text" style={{ fontSize: 12.5 }}>
                  {formatKes(inv.amountKes)}
                </span>
              </div>
            ))
          ) : (
            data.ppe.cells.slice(0, 2).map((cell) => (
              <div
                key={cell.id}
                style={{
                  padding: '13px 14px',
                  borderRadius: 12,
                  background: 'rgba(0,0,0,0.16)',
                  border: '1px solid var(--border-subtle)',
                  cursor: 'pointer',
                }}
                onClick={() => onNavigate('operate', 'workbench')}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="sublime-chip sublime-chip-sage" style={{ fontSize: 10.5 }}>
                    {cell.domesticValueAddedPct}% Domestic Value
                  </span>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--ink-tertiary)' }}>
                    {cell.jobsCreated} jobs
                  </span>
                </div>
                <div style={{ fontSize: 13.5, fontWeight: 500, marginTop: 7 }}>{cell.name}</div>
                <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 3 }}>
                  {formatKes(cell.confirmedPoValueKes)} confirmed buyer PO
                </div>
              </div>
            ))
          )}
          <button
            className="btn-sublime-ghost"
            style={{ marginTop: 'auto', justifyContent: 'space-between' }}
            onClick={() => onNavigate('connect', 'capital')}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Compass size={13} className="sublime-gold-text" /> Proof-to-Capital Rail
            </span>
            <ArrowRight size={12} />
          </button>
        </div>
      </section>
    </div>
  );
}
