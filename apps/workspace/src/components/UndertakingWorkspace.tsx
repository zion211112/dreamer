import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck,
  GitBranch,
  KeyRound,
  Layers,
  Lock,
  Plus,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
} from './icons';
import type {
  Actor,
  Claim,
  Institution,
  LineageNode,
  UndertakingDossier,
  VerifiableEvidenceBundle,
  WorkflowDefinition,
} from '../../shared/types';
import {
  EpistemicPill,
  FourAxisStrip,
  HashBadge,
  ScopeBadge,
  formatKes,
  formatShortTime,
} from './EpistemicUI';
import { LineageGraph } from './LineageGraph';

export type UndertakingStratum =
  | 'brief'
  | 'mandate'
  | 'commitments'
  | 'work'
  | 'resources'
  | 'assurance'
  | 'value'
  | 'memory';

interface Props {
  dossier: UndertakingDossier;
  currentActor: Actor;
  actors: Actor[];
  institutions: Institution[];
  workflows: WorkflowDefinition[];
  activeStratum: UndertakingStratum;
  onChangeStratum: (s: UndertakingStratum) => void;
  onExecuteCommand: (command: string, payload: Record<string, unknown>) => Promise<any>;
  onSelectInspect: (item: {
    entityType: string;
    entityId: string;
    code: string;
    title: string;
    scope?: any;
    hash?: string;
    subtitle?: string;
    meta?: Record<string, string>;
  }) => void;
  onExportVcToVerifier: (claimId: string) => Promise<VerifiableEvidenceBundle | void>;
}

export function UndertakingWorkspace({
  dossier,
  currentActor,
  actors,
  institutions,
  workflows,
  activeStratum,
  onChangeStratum,
  onExecuteCommand,
  onSelectInspect,
  onExportVcToVerifier,
}: Props) {
  const { undertaking } = dossier;
  const [selectedClaimId, setSelectedClaimId] = useState<string>(dossier.claims[0]?.id ?? '');
  const [selectedLineageId, setSelectedLineageId] = useState<string | null>(undertaking.id);

  // Inline governed forms
  const [showDecisionForm, setShowDecisionForm] = useState(false);
  const [decTitle, setDecTitle] = useState('');
  // Builders are seeded with `submit_claim`; contractors carry the narrower names.
  // Either authority may file a claim, so the controls must not hide behind one spelling.
  const hasClaimAuthority =
    currentActor.permissions.includes('submit_claim') ||
    currentActor.permissions.includes('submit_completion_claim') ||
    currentActor.permissions.includes('submit_contradictory_claim');

  const [decType, setDecType] = useState<'adjudicate_dispute' | 'amend_scope' | 'reopen'>('adjudicate_dispute');
  const [decRationale, setDecRationale] = useState('');
  const [decScope, setDecScope] = useState<'undertaking_scoped' | 'institutional_private'>('undertaking_scoped');

  const [showClaimForm, setShowClaimForm] = useState<'none' | 'completion' | 'contradictory'>('none');
  const [claimTitle, setClaimTitle] = useState('');
  const [claimAssertion, setClaimAssertion] = useState('');
  const [claimArtifactLines, setClaimArtifactLines] = useState(
    'Post-rework ridge flashing ultrasonic seam scan\nKEBS 24-gauge folded ridge apron delivery note\nWitnessed 45mm/hr spray test photo log\nSchool custodian sign-off sheet'
  );

  const [showValueForm, setShowValueForm] = useState(false);
  const [valDim, setValDim] = useState<'input' | 'contribution' | 'external_cost' | 'outcome' | 'distribution'>('external_cost');
  const [valTitle, setValTitle] = useState('');
  const [valQty, setValQty] = useState('1');
  const [valUnit, setValUnit] = useState('ifmis_voucher');
  const [valKes, setValKes] = useState('1356000');
  const [valErpRef, setValErpRef] = useState('IFMIS-VCH-2026-88412-FINAL');
  const [valMethod, setValMethod] = useState('Authoritative IFMIS treasury settlement voucher pointer reconciled against verified completion claim.');

  const [showKnowledgeForm, setShowKnowledgeForm] = useState(false);
  const [knwKind, setKnwKind] = useState<'method' | 'lesson' | 'preventive_trigger'>('lesson');
  const [knwTitle, setKnwTitle] = useState('');
  const [knwSummary, setKnwSummary] = useState('');

  const [showOfferForm, setShowOfferForm] = useState(false);
  const [offerTitle, setOfferTitle] = useState('');
  const [offerAmount, setOfferAmount] = useState('1650000');
  const [offerDeliverable, setOfferDeliverable] = useState('');

  const [challengeReason, setChallengeReason] = useState('');
  const [verifyNotes, setVerifyNotes] = useState(
    'Physical rework re-inspected on site; folded 24-gauge flashing apron and storm spray test passed zero-ingress standard.'
  );

  const actorMap = useMemo(() => new Map(actors.map((a) => [a.id, a])), [actors]);
  const instMap = useMemo(() => new Map(institutions.map((i) => [i.id, i])), [institutions]);

  const activeClaim: Claim | undefined =
    dossier.claims.find((c) => c.id === selectedClaimId) ?? dossier.claims[0];

  const openCollisions = dossier.encumbrances.filter(
    (e) => e.status === 'conflict' || (e.collidingUndertakings?.length ?? 0) > 0
  );
  const openSyncConflicts = dossier.activities.filter(
    (a) => a.syncConflict && !a.syncConflict.resolved
  );
  const contestedClaims = dossier.claims.filter(
    (c) => c.assuranceState === 'contested' || c.claimType === 'contradictory_account'
  );

  const publishedNewerWf = workflows.find(
    (w) =>
      w.domainPackId === undertaking.domainPackId &&
      w.status === 'published' &&
      w.version !== undertaking.workflowVersion &&
      w.version > undertaking.workflowVersion
  );

  const strata: Array<{
    id: UndertakingStratum;
    label: string;
    badge?: string | number;
    badgeTone?: 'alert' | 'contested';
  }> = [
    { id: 'brief', label: 'Brief & Intent' },
    { id: 'mandate', label: 'Mandate & Decisions', badge: dossier.decisions.length },
    { id: 'commitments', label: 'Commitments', badge: dossier.commitments.length },
    {
      id: 'work',
      label: 'Work & Schedule',
      badge: openSyncConflicts.length > 0 ? `${openSyncConflicts.length} SYNC` : dossier.activities.length,
      badgeTone: openSyncConflicts.length > 0 ? 'alert' : undefined,
    },
    {
      id: 'resources',
      label: 'Resources & Custody',
      badge: openCollisions.length > 0 ? `${openCollisions.length} COLLISION` : dossier.encumbrances.length,
      badgeTone: openCollisions.length > 0 ? 'alert' : undefined,
    },
    {
      id: 'assurance',
      label: 'Evidence & Assurance',
      badge: contestedClaims.length > 0 ? 'CONTESTED' : dossier.claims.length,
      badgeTone: contestedClaims.length > 0 ? 'contested' : undefined,
    },
    { id: 'value', label: 'Outcomes & Value', badge: dossier.valueEntries.length },
    { id: 'memory', label: 'Memory & Lineage', badge: dossier.knowledge.length },
  ];

  const handleLineageClick = (node: LineageNode) => {
    setSelectedLineageId(node.id);
    onSelectInspect({
      entityType: node.entityType,
      entityId: node.id,
      code: node.code,
      title: node.label,
      subtitle: `${node.statusTag} · Custodian: ${instMap.get(node.institutionId)?.name ?? node.institutionId}`,
      meta: {
        Entity: node.entityType.toUpperCase(),
        Custodian: instMap.get(node.institutionId)?.code ?? node.institutionId,
        Standing: node.statusTag,
      },
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Constitutional Undertaking Header */}
      <div
        style={{
          padding: '22px 32px 16px',
          background: 'var(--bg-canvas)',
          borderBottom: '1px solid var(--border-subtle)',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            marginBottom: 10,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="code-id" style={{ color: 'var(--ep-authority)', fontSize: 11.5 }}>
              {undertaking.code}
            </span>
            <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
              ·
            </span>
            <span className="ep-pill authority">
              <GitBranch size={9.5} />
              {dossier.workflow?.code ?? 'wf/fac-maint'}@{undertaking.workflowVersion}
            </span>
            <EpistemicPill
              label={undertaking.currentStage.replace(/_/g, ' ')}
              tone={
                undertaking.assuranceState === 'independently_verified'
                  ? 'verified'
                  : undertaking.assuranceState === 'contested'
                  ? 'contested'
                  : 'authority'
              }
            />
            {undertaking.originIntentionId && (
              <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                {undertaking.originIntentionId}
              </span>
            )}
            {dossier.redactedCount > 0 && (
              <span className="ep-pill federated">
                <Lock size={9.5} />
                {dossier.redactedCount} PRIVATE REDACTED
              </span>
            )}
          </div>

          <FourAxisStrip
            lifecycle={undertaking.lifecycleState}
            obligation={undertaking.obligationState}
            execution={undertaking.executionState}
            assurance={undertaking.assuranceState}
          />
        </div>

        <h1 className="record-title">{undertaking.title}</h1>

        <div
          style={{
            marginTop: 10,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            fontSize: 11.5,
            color: 'var(--ink-secondary)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <span>
              <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>LEAD </span>
              <strong>{instMap.get(undertaking.leadInstitutionId)?.name}</strong>
            </span>
            <span>
              <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>MANDATE </span>
              {actorMap.get(undertaking.accountableActorId)?.name}
            </span>
            <span>
              <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>ENVELOPE </span>
              <span className="mono" style={{ color: undertaking.budgetRedacted ? 'var(--ep-federated)' : 'var(--ink-primary)' }}>
                {formatKes(undertaking.budgetEnvelopeKes, undertaking.budgetRedacted)}
              </span>
            </span>
            {undertaking.externalErpRef && (
              <span>
                <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>ERP REF </span>
                <span className="mono">{undertaking.externalErpRef}</span>
              </span>
            )}
          </div>

          {publishedNewerWf && currentActor.permissions.includes('migrate_workflow') && (
            <button
              className="btn btn-sm btn-authority"
              onClick={() =>
                onExecuteCommand('migrate_undertaking_workflow', {
                  undertakingId: undertaking.id,
                  targetWorkflowId: publishedNewerWf.id,
                  rationale: `Director-approved live migration from v${undertaking.workflowVersion} to Studio v${publishedNewerWf.version}.`,
                })
              }
            >
              <Sparkles size={12} />
              Migrate to Studio v{publishedNewerWf.version}
            </button>
          )}
        </div>
      </div>

      {/* Eight Integrated Strata Tabs */}
      <div className="strata-bar" role="tablist">
        {strata.map((s) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={activeStratum === s.id}
            className={`strata-tab ${activeStratum === s.id ? 'active' : ''}`}
            onClick={() => onChangeStratum(s.id)}
          >
            {s.label}
            {s.badge !== undefined && (
              <span className={`strata-badge ${s.badgeTone ?? ''}`}>{s.badge}</span>
            )}
          </button>
        ))}
      </div>

      {/* Adaptive Primary Canvas per Stratum */}
      <div className="canvas-scroll">
        {/* STRATUM 1: BRIEF & INTENT */}
        {activeStratum === 'brief' && (
          <div>
            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">
                  <Layers size={12} /> OPERATIONAL PURPOSE &amp; SCOPE
                </span>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
                  Pack: {undertaking.domainPackId}
                </span>
              </div>
              <div className="section-body">
                <p style={{ margin: '0 0 14px', fontSize: 13.5, lineHeight: 1.58 }}>
                  {undertaking.purpose}
                </p>
                <div className="kv-grid" style={{ marginBottom: 0 }}>
                  <div className="kv-cell">
                    <div className="kv-label">Participating Sovereign Institutions</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                      {undertaking.participatingInstitutionIds.map((pid) => (
                        <span key={pid} className="ep-pill federated">
                          {instMap.get(pid)?.code ?? pid}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="kv-cell">
                    <div className="kv-label">Pinned Workflow Profile</div>
                    <div className="kv-val mono" style={{ fontSize: 12 }}>
                      {dossier.workflow?.code}@{undertaking.workflowVersion}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--ink-tertiary)', marginTop: 2 }}>
                      Min evidence artifacts: {dossier.workflow?.stages.find((s) => s.id === 'capture_assure')?.minEvidenceArtifacts ?? 3} · SoD Enforced
                    </div>
                  </div>
                  <div className="kv-cell">
                    <div className="kv-label">Constituted / Last Updated</div>
                    <div className="kv-val mono" style={{ fontSize: 11.5 }}>
                      {formatShortTime(undertaking.createdAt)}
                    </div>
                    <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
                      upd {formatShortTime(undertaking.updatedAt)}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {dossier.originIntention && (
              <div className="section-block">
                <div className="section-head">
                  <span className="section-head-title">
                    ORIGIN NEED ({dossier.originIntention.code})
                  </span>
                  <ScopeBadge scope={dossier.originIntention.visibilityScope} />
                </div>
                <div className="section-body">
                  <p style={{ margin: '0 0 12px', color: 'var(--ink-secondary)' }}>
                    {dossier.originIntention.description}
                  </p>
                  <div className="tri-grid" style={{ marginBottom: 12 }}>
                    {[
                      { label: 'Urgency', val: dossier.originIntention.urgencyScore },
                      { label: 'Public / Learner Exposure', val: dossier.originIntention.exposureScore },
                      { label: 'Execution Feasibility', val: dossier.originIntention.feasibilityScore },
                    ].map((m) => (
                      <div
                        key={m.label}
                        style={{
                          border: '1px solid var(--border-hairline)',
                          padding: '9px 11px',
                          background: 'var(--bg-canvas)',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                          <span className="field-label">{m.label}</span>
                          <span className="mono" style={{ fontWeight: 600 }}>{m.val}/100</span>
                        </div>
                        <div style={{ height: 4, background: 'var(--border-hairline)' }}>
                          <div style={{ width: `${m.val}%`, height: '100%', background: 'var(--ep-authority)' }} />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                    <strong>Contestability Rationale:</strong> {dossier.originIntention.rubricRationale}
                  </div>
                </div>
              </div>
            )}

            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">
                  <FileCheck size={12} /> BINDING ACCEPTANCE CRITERIA
                </span>
                <span className="mono" style={{ fontSize: 11 }}>
                  {undertaking.acceptanceCriteria.filter((c) => c.satisfied).length}/{undertaking.acceptanceCriteria.length} SATISFIED
                </span>
              </div>
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Standard</th>
                    <th>Acceptance Condition</th>
                    <th>Standing</th>
                  </tr>
                </thead>
                <tbody>
                  {undertaking.acceptanceCriteria.map((ac) => (
                    <tr key={ac.id}>
                      <td className="mono" style={{ width: 140, color: 'var(--ink-secondary)' }}>{ac.standardRef}</td>
                      <td>{ac.label}</td>
                      <td style={{ width: 150 }}>
                        <EpistemicPill
                          label={ac.satisfied ? 'verified' : 'pending'}
                          tone={ac.satisfied ? 'verified' : 'contested'}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* STRATUM 2: MANDATE & DECISIONS */}
        {activeStratum === 'mandate' && (
          <div>
            <div style={{ marginBottom: 16 }}>
              <div className="field-label" style={{ marginBottom: 6 }}>
                CONSTITUTIONAL MANDATE STATEMENT
              </div>
              <blockquote className="mandate-quote">{undertaking.mandateText}</blockquote>
            </div>

            {dossier.redactedCount > 0 && (
              <div className="notice authority">
                <div>
                  <strong>Sovereignty Boundary Enforced:</strong> {dossier.redactedCount} institutional-private record(s) on this undertaking (such as County internal negotiation ceilings) are physically excluded from your response payload under <code>{currentActor.institutionId}</code> scope.
                </div>
              </div>
            )}

            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">
                  <Scale size={12} /> SIGNED INSTITUTIONAL DECISION LEDGER (ED25519)
                </span>
                <button
                  className="btn btn-sm btn-authority"
                  disabled={!currentActor.permissions.includes('adjudicate_dispute')}
                  title={
                    currentActor.permissions.includes('adjudicate_dispute')
                      ? 'Record signed institutional decision'
                      : 'Requires Director mandate authority (adjudicate_dispute)'
                  }
                  onClick={() => setShowDecisionForm((v) => !v)}
                >
                  <Plus size={12} /> Record Decision
                </button>
              </div>

              {showDecisionForm && (
                <div style={{ padding: 14, borderBottom: '1px solid var(--border-hairline)', background: 'var(--bg-canvas)' }}>
                  <div className="split-grid">
                    <div className="field-group">
                      <label className="field-label">Decision Type</label>
                      <select
                        className="select"
                        value={decType}
                        onChange={(e) => setDecType(e.currentTarget.value as any)}
                      >
                        <option value="adjudicate_dispute">Adjudicate Dispute / Contested Claim</option>
                        <option value="amend_scope">Amend Scope / Variation Approval</option>
                        <option value="reopen">Reopen Undertaking for Latent Defect</option>
                      </select>
                    </div>
                    <div className="field-group">
                      <label className="field-label">Sovereignty Visibility Scope</label>
                      <select
                        className="select"
                        value={decScope}
                        onChange={(e) => setDecScope(e.currentTarget.value as any)}
                      >
                        <option value="undertaking_scoped">Undertaking-Scoped (All Participants)</option>
                        <option value="institutional_private">Institutional Private (Host Dept Only)</option>
                      </select>
                    </div>
                  </div>
                  <div className="field-group">
                    <label className="field-label">Decision Title</label>
                    <input
                      className="input"
                      placeholder="e.g., Directive to Execute East Flashing Rework Under Retention"
                      value={decTitle}
                      onChange={(e) => setDecTitle(e.currentTarget.value)}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">Formal Rationale (Rendered in Archival Serif &amp; Signed Ed25519)</label>
                    <textarea
                      className="textarea"
                      placeholder="State legal/technical grounds, evidence considered, and resulting obligations..."
                      value={decRationale}
                      onChange={(e) => setDecRationale(e.currentTarget.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="btn btn-authority"
                      onClick={async () => {
                        await onExecuteCommand('adjudicate_dispute', {
                          undertakingId: undertaking.id,
                          decisionType: decType,
                          title: decTitle || 'Formal Institutional Ruling',
                          rationale: decRationale,
                          visibilityScope: decScope,
                        });
                        setDecTitle('');
                        setDecRationale('');
                        setShowDecisionForm(false);
                      }}
                    >
                      Sign &amp; Append Decision
                    </button>
                    <button className="btn" onClick={() => setShowDecisionForm(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {dossier.decisions.map((d) => (
                  <div
                    key={d.id}
                    onClick={() =>
                      onSelectInspect({
                        entityType: 'decision',
                        entityId: d.id,
                        code: d.id,
                        title: d.title,
                        scope: d.visibilityScope,
                        hash: d.payloadHash,
                        subtitle: `${d.mandateAuthority} · ${formatShortTime(d.adjudicatedAt)}`,
                      })
                    }
                    style={{
                      padding: 14,
                      borderBottom: '1px solid var(--border-subtle)',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="code-id">{d.id}</span>
                        <EpistemicPill label={d.decisionType} tone="authority" />
                        <ScopeBadge scope={d.visibilityScope} />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <HashBadge hash={d.payloadHash} prefix="ED25519" />
                        <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
                          {formatShortTime(d.adjudicatedAt)}
                        </span>
                      </div>
                    </div>
                    <div style={{ fontWeight: 600, marginBottom: 4 }}>{d.title}</div>
                    <div className="serif" style={{ fontSize: 14.5, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                      “{d.rationale}”
                    </div>
                    <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)', marginTop: 6 }}>
                      Signed by {actorMap.get(d.actorId)?.name ?? d.actorId} · {d.mandateAuthority}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* STRATUM 3: COMMITMENTS */}
        {activeStratum === 'commitments' && (
          <div>
            {openCollisions.length > 0 && (
              <div className="notice breach">
                <div>
                  <strong>Workflow Guard Active:</strong> An unresolved resource encumbrance collision exists on this Undertaking. Binding new commitments is structurally blocked until the collision in <em>Resources &amp; Custody</em> is de-conflicted.
                </div>
                <button className="btn btn-sm btn-breach" onClick={() => onChangeStratum('resources')}>
                  Inspect Collision
                </button>
              </div>
            )}

            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">MULTI-PARTY OBLIGATIONS &amp; COMMITMENTS</span>
                {currentActor.permissions.includes('submit_offer') && (
                  <button className="btn btn-sm btn-primary" onClick={() => setShowOfferForm((v) => !v)}>
                    <Plus size={12} /> Submit External Offer
                  </button>
                )}
              </div>

              {showOfferForm && (
                <div style={{ padding: 14, borderBottom: '1px solid var(--border-hairline)', background: 'var(--bg-canvas)' }}>
                  <div className="split-grid">
                    <div className="field-group">
                      <label className="field-label">Offer / Obligation Title</label>
                      <input
                        className="input"
                        placeholder="e.g., Remedial Ridge Flashing & Waterproofing Package"
                        value={offerTitle}
                        onChange={(e) => setOfferTitle(e.currentTarget.value)}
                      />
                    </div>
                    <div className="field-group">
                      <label className="field-label">Proposed Value (KES)</label>
                      <input
                        className="input mono"
                        value={offerAmount}
                        onChange={(e) => setOfferAmount(e.currentTarget.value)}
                      />
                    </div>
                  </div>
                  <div className="field-group">
                    <label className="field-label">Deliverable Summary</label>
                    <textarea
                      className="textarea"
                      value={offerDeliverable}
                      onChange={(e) => setOfferDeliverable(e.currentTarget.value)}
                      placeholder="Specify technical deliverables, certifications, and acceptance tests..."
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="btn btn-authority"
                      onClick={async () => {
                        await onExecuteCommand('submit_offer', {
                          undertakingId: undertaking.id,
                          title: offerTitle || 'Contractor Mobilisation Offer',
                          amountKes: Number(offerAmount),
                          deliverableSummary: offerDeliverable,
                        });
                        setShowOfferForm(false);
                        setOfferTitle('');
                        setOfferDeliverable('');
                      }}
                    >
                      Submit Offer
                    </button>
                    <button className="btn" onClick={() => setShowOfferForm(false)}>Cancel</button>
                  </div>
                </div>
              )}

              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Obligation &amp; Counterparties</th>
                    <th>Terms &amp; Preconditions</th>
                    <th>Due / Amount</th>
                    <th>Standing / Action</th>
                  </tr>
                </thead>
                <tbody>
                  {dossier.commitments.map((c) => (
                    <tr
                      key={c.id}
                      className="clickable"
                      onClick={() =>
                        onSelectInspect({
                          entityType: 'commitment',
                          entityId: c.id,
                          code: c.code,
                          title: c.title,
                          scope: c.visibilityScope,
                          subtitle: `${instMap.get(c.promisorInstitutionId)?.name} → ${instMap.get(c.promiseeInstitutionId)?.name}`,
                        })
                      }
                    >
                      <td className="code-id">{c.code}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{c.title}</div>
                        <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                          {c.deliverableSummary}
                        </div>
                        <div className="mono" style={{ fontSize: 10.5, color: 'var(--ep-federated)', marginTop: 4 }}>
                          {instMap.get(c.promisorInstitutionId)?.code} → {instMap.get(c.promiseeInstitutionId)?.code}
                        </div>
                      </td>
                      <td style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                        {c.terms.map((t, i) => (
                          <div key={i}>· {t}</div>
                        ))}
                      </td>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                        <div>{c.dueDate}</div>
                        <div style={{ color: 'var(--ink-secondary)', fontSize: 11 }}>{formatKes(c.amountKes)}</div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
                          <EpistemicPill label={c.obligationState} />
                          {c.obligationState === 'proposed' && (
                            <button
                              className="btn btn-sm btn-authority"
                              disabled={!currentActor.permissions.includes('bind_commitment')}
                              onClick={(e) => {
                                e.stopPropagation();
                                onExecuteCommand('bind_commitment', { commitmentId: c.id });
                              }}
                            >
                              Bind Commitment
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {dossier.commitments.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ color: 'var(--ink-tertiary)', textAlign: 'center', padding: 24 }}>
                        No commitments visible under current institutional scope.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* STRATUM 4: WORK & SCHEDULE */}
        {activeStratum === 'work' && (
          <div>
            {openSyncConflicts.map((act) => (
              <div key={act.id} className="notice breach">
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                    <AlertTriangle size={14} /> BI-TEMPORAL OFFLINE SYNC CONFLICT ({act.syncConflict!.conflictId}) — NO SILENT OVERWRITE
                  </div>
                  <div className="split-grid" style={{ marginTop: 8 }}>
                    <div style={{ background: 'var(--bg-surface)', padding: 10, border: '1px solid var(--border-hairline)', color: 'var(--ink-primary)' }}>
                      <div className="field-label">Server Desk Record ({formatShortTime(act.syncConflict!.serverRecordedAt)})</div>
                      <div style={{ fontSize: 12, marginTop: 4 }}>{act.syncConflict!.serverValue}</div>
                    </div>
                    <div style={{ background: 'var(--bg-surface)', padding: 10, border: '1px solid var(--ep-breach-border)', color: 'var(--ink-primary)' }}>
                      <div className="field-label">Offline Field Capture ({formatShortTime(act.syncConflict!.deviceObservedAt)} · {act.syncConflict!.deviceId})</div>
                      <div style={{ fontSize: 12, marginTop: 4 }}>{act.syncConflict!.fieldValue}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <button
                      className="btn btn-sm btn-authority"
                      disabled={!currentActor.permissions.includes('resolve_sync_conflict')}
                      onClick={() =>
                        onExecuteCommand('resolve_sync_conflict', {
                          activityId: act.id,
                          choice: 'adopt_field',
                        })
                      }
                    >
                      Adopt Field Capture (Preserve History)
                    </button>
                    <button
                      className="btn btn-sm"
                      disabled={!currentActor.permissions.includes('resolve_sync_conflict')}
                      onClick={() =>
                        onExecuteCommand('resolve_sync_conflict', {
                          activityId: act.id,
                          choice: 'retain_server',
                        })
                      }
                    >
                      Retain Desk Hold (Archive Field Delta)
                    </button>
                  </div>
                </div>
              </div>
            ))}

            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">
                  <Wrench size={12} /> EXECUTION WORK PACKAGES, VARIATIONS &amp; FIELD LOGS
                </span>
                <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
                  Bi-temporal provenance: observed_at vs. recorded_at vs. synced_at
                </span>
              </div>
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Activity / Work Package</th>
                    <th>Actor &amp; Device</th>
                    <th>Bi-Temporal Stamps</th>
                    <th>Execution</th>
                  </tr>
                </thead>
                <tbody>
                  {dossier.activities.map((a) => (
                    <tr
                      key={a.id}
                      className="clickable"
                      onClick={() =>
                        onSelectInspect({
                          entityType: 'activity',
                          entityId: a.id,
                          code: a.code,
                          title: a.workPackageTitle,
                          scope: a.visibilityScope,
                          hash: a.attachments[0]?.sha256,
                          subtitle: `${a.activityType} · ${a.locationCoords}`,
                        })
                      }
                    >
                      <td className="code-id">{a.code}</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <EpistemicPill label={a.activityType} tone={a.activityType === 'defect' ? 'breach' : a.activityType === 'variation' ? 'contested' : 'neutral'} dot={false} />
                          <strong>{a.workPackageTitle}</strong>
                        </div>
                        <div style={{ color: 'var(--ink-secondary)', marginTop: 4 }}>{a.summary}</div>
                        {a.attachments.length > 0 && (
                          <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                            {a.attachments.map((att) => (
                              <HashBadge key={att.id} hash={att.sha256} prefix={att.filename.slice(0, 18)} />
                            ))}
                          </div>
                        )}
                      </td>
                      <td style={{ fontSize: 11.5 }}>
                        <div>{actorMap.get(a.actorId)?.name}</div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                          {a.deviceId ?? 'DESK'}
                        </div>
                      </td>
                      <td className="mono" style={{ fontSize: 10.5, whiteSpace: 'nowrap' }}>
                        <div>OBS {formatShortTime(a.observedAt)}</div>
                        <div style={{ color: 'var(--ink-tertiary)' }}>SYN {formatShortTime(a.syncedAt ?? a.recordedAt)}</div>
                      </td>
                      <td>
                        <EpistemicPill label={a.syncConflict && !a.syncConflict.resolved ? 'conflict' : a.executionState} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* STRATUM 5: RESOURCES & CUSTODY */}
        {activeStratum === 'resources' && (
          <div>
            {openCollisions.map((col) => (
              <div key={col.id} className="notice breach">
                <div>
                  <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <AlertTriangle size={14} /> ENCUMBRANCE COLLISION ON {col.resource?.code} ({col.resource?.name})
                  </div>
                  <div style={{ fontSize: 12, marginTop: 4 }}>
                    Window <strong>{col.startDate} → {col.endDate}</strong> collides with{' '}
                    <span className="mono">{col.collidingUndertakings?.join(', ') || 'peer undertaking'}</span>.{' '}
                    {col.notes}
                  </div>
                </div>
                <button
                  className="btn btn-sm btn-authority"
                  disabled={!currentActor.permissions.includes('resolve_encumbrance')}
                  onClick={() =>
                    onExecuteCommand('resolve_encumbrance_collision', {
                      encumbranceId: col.id,
                      newStartDate: '2026-12-10',
                      newEndDate: '2026-12-15',
                    })
                  }
                >
                  Re-Slot to Dec 10–15
                </button>
              </div>
            ))}

            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">ALLOCATED ASSETS, CUSTODY &amp; ENCUMBRANCE WINDOWS</span>
              </div>
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Resource</th>
                    <th>Owner / Custodian</th>
                    <th>Window</th>
                    <th>Qty</th>
                    <th>Encumbrance Standing</th>
                  </tr>
                </thead>
                <tbody>
                  {dossier.encumbrances.map((e) => (
                    <tr key={e.id}>
                      <td>
                        <div className="code-id">{e.resource?.code ?? e.resourceId}</div>
                        <div style={{ fontWeight: 500 }}>{e.resource?.name}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>{e.notes}</div>
                      </td>
                      <td style={{ fontSize: 11.5 }}>
                        <div>Own: {instMap.get(e.resource?.ownerInstitutionId ?? '')?.code}</div>
                        <div style={{ color: 'var(--ink-secondary)' }}>Cust: {instMap.get(e.resource?.custodianInstitutionId ?? '')?.code}</div>
                      </td>
                      <td className="mono" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>
                        {e.startDate} → {e.endDate}
                      </td>
                      <td className="mono">
                        {e.qty} {e.resource?.unit}
                      </td>
                      <td>
                        <EpistemicPill label={e.status} />
                      </td>
                    </tr>
                  ))}
                  {dossier.encumbrances.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', color: 'var(--ink-tertiary)', padding: 20 }}>
                        No active resource encumbrances allocated yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* STRATUM 6: EVIDENCE & ASSURANCE — SPLIT-SCREEN ADJUDICATOR */}
        {activeStratum === 'assurance' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                {dossier.claims.length} accounts · {contestedClaims.length} contested
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {hasClaimAuthority && (
                  <button
                    className="btn btn-sm btn-authority"
                    onClick={() => setShowClaimForm(showClaimForm === 'completion' ? 'none' : 'completion')}
                  >
                    <Plus size={12} /> Submit Completion Claim
                  </button>
                )}
                {hasClaimAuthority && (
                  <button
                    className="btn btn-sm btn-breach"
                    onClick={() => setShowClaimForm(showClaimForm === 'contradictory' ? 'none' : 'contradictory')}
                  >
                    <ShieldAlert size={12} /> File Contradictory Claim
                  </button>
                )}
              </div>
            </div>

            {showClaimForm !== 'none' && (
              <div className="section-block" style={{ background: 'var(--bg-elevated)' }}>
                <div className="section-head">
                  <span className="section-head-title">
                    {showClaimForm === 'completion'
                      ? `SUBMIT SIGNED COMPLETION CLAIM (PINNED wf@${undertaking.workflowVersion} MIN ARTIFACTS: ${dossier.workflow?.stages.find((s) => s.id === 'capture_assure')?.minEvidenceArtifacts ?? 3})`
                      : 'FILE COEXISTING CONTRADICTORY CUSTODIAL ACCOUNT'}
                  </span>
                </div>
                <div className="section-body">
                  <div className="field-group">
                    <label className="field-label">Claim Title</label>
                    <input
                      className="input"
                      value={claimTitle}
                      onChange={(e) => setClaimTitle(e.currentTarget.value)}
                      placeholder={
                        showClaimForm === 'completion'
                          ? 'e.g., Remedial Ridge Flashing Completion Claim'
                          : 'e.g., Independent School Custodian Defect Account'
                      }
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">Formal Assertion</label>
                    <textarea
                      className="textarea"
                      value={claimAssertion}
                      onChange={(e) => setClaimAssertion(e.currentTarget.value)}
                      placeholder="State exact verifiable physical assertion..."
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">Supporting Evidence Artifacts (one per line — auto-hashed SHA-256)</label>
                    <textarea
                      className="textarea mono"
                      value={claimArtifactLines}
                      onChange={(e) => setClaimArtifactLines(e.currentTarget.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="btn btn-authority"
                      onClick={async () => {
                        const artifacts = claimArtifactLines
                          .split('\n')
                          .map((l) => l.trim())
                          .filter(Boolean)
                          .map((label) => ({ label, kind: 'photo', summary: label }));
                        await onExecuteCommand(
                          showClaimForm === 'completion' ? 'submit_completion_claim' : 'submit_contradictory_claim',
                          {
                            undertakingId: undertaking.id,
                            title: claimTitle || 'Operational Evidence Claim',
                            assertionText: claimAssertion || 'Formal assertion submitted with SHA-256 manifest.',
                            artifacts,
                          }
                        );
                        setShowClaimForm('none');
                        setClaimTitle('');
                        setClaimAssertion('');
                      }}
                    >
                      Sign (Ed25519) &amp; Submit Claim
                    </button>
                    <button className="btn" onClick={() => setShowClaimForm('none')}>Cancel</button>
                  </div>
                </div>
              </div>
            )}

            <div className="split-grid">
              {/* Left Column: Claims & Contradictory Accounts List */}
              <div className="section-block" style={{ marginBottom: 0 }}>
                <div className="section-head">
                  <span className="section-head-title">ASSERTIONS &amp; COEXISTING ACCOUNTS ({dossier.claims.length})</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {dossier.claims.map((cl) => {
                    const isSelected = activeClaim?.id === cl.id;
                    return (
                      <div
                        key={cl.id}
                        onClick={() => {
                          setSelectedClaimId(cl.id);
                          onSelectInspect({
                            entityType: 'claim',
                            entityId: cl.id,
                            code: cl.code,
                            title: cl.title,
                            scope: cl.visibilityScope,
                            hash: cl.payloadHash,
                            subtitle: `Assurance: ${cl.assuranceState} · Disposition: ${cl.reviewDisposition}`,
                          });
                        }}
                        style={{
                          padding: 13,
                          borderBottom: '1px solid var(--border-subtle)',
                          cursor: 'pointer',
                          background: isSelected ? 'var(--bg-selected)' : 'transparent',
                          borderLeft: isSelected ? '3px solid var(--ep-authority)' : '3px solid transparent',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 5 }}>
                          <span className="code-id">{cl.code}</span>
                          <EpistemicPill
                            label={cl.claimType === 'contradictory_account' ? 'contradictory' : cl.assuranceState}
                            tone={cl.claimType === 'contradictory_account' ? 'breach' : undefined}
                          />
                        </div>
                        <div style={{ fontWeight: 600, fontSize: 12.5 }}>{cl.title}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 4 }}>
                          Submitted by {actorMap.get(cl.submittedBy)?.name} ({instMap.get(cl.institutionId)?.code})
                        </div>
                        <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                          <HashBadge hash={cl.payloadHash} />
                          <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                            OBS {formatShortTime(cl.observedAt)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                  {dossier.claims.length === 0 && (
                    <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-tertiary)' }}>
                      No completion claims filed yet on this Undertaking.
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Split Evidence Adjudicator */}
              <div className="section-block" style={{ marginBottom: 0 }}>
                <div className="section-head">
                  <span className="section-head-title">
                    <ShieldCheck size={12} /> Adjudication
                  </span>
                  {activeClaim && (
                    <button
                      className="btn btn-sm"
                      onClick={() => onExportVcToVerifier(activeClaim.id)}
                    >
                      <Download size={11} /> Export W3C VC 2.0
                    </button>
                  )}
                </div>

                {activeClaim ? (
                  <div className="section-body">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                      <span className="code-id" style={{ fontSize: 12 }}>{activeClaim.code}</span>
                      <div style={{ display: 'flex', gap: 5 }}>
                        <EpistemicPill label={`Disp: ${activeClaim.reviewDisposition}`} />
                        <EpistemicPill label={activeClaim.assuranceState} />
                      </div>
                    </div>

                    <p style={{ margin: '0 0 12px', fontSize: 12.5, lineHeight: 1.5 }}>{activeClaim.assertionText}</p>

                    {/* Three Distinct Trust Dimensions */}
                    <div className="tri-grid" style={{ marginBottom: 12 }}>
                      <div style={{ padding: 8, border: '1px solid var(--ep-verified-border)', background: 'var(--ep-verified-bg)' }}>
                        <div className="field-label" style={{ color: 'var(--ep-verified)' }}>1. Integrity</div>
                        <div className="mono" style={{ fontSize: 11, fontWeight: 600 }}>SHA-256 INTACT</div>
                      </div>
                      <div style={{ padding: 8, border: '1px solid var(--ep-authority-border)', background: 'var(--ep-authority-bg)' }}>
                        <div className="field-label" style={{ color: 'var(--ep-authority)' }}>2. Issuer Key</div>
                        <div className="mono" style={{ fontSize: 11, fontWeight: 600 }}>ED25519 AUTHENTIC</div>
                      </div>
                      <div
                        style={{
                          padding: 8,
                          border: `1px solid ${
                            activeClaim.assuranceState === 'independently_verified'
                              ? 'var(--ep-verified-border)'
                              : 'var(--ep-contested-border)'
                          }`,
                          background:
                            activeClaim.assuranceState === 'independently_verified'
                              ? 'var(--ep-verified-bg)'
                              : 'var(--ep-contested-bg)',
                        }}
                      >
                        <div className="field-label">3. Factual Truth</div>
                        <div className="mono" style={{ fontSize: 11, fontWeight: 600 }}>
                          {activeClaim.assuranceState.toUpperCase()}
                        </div>
                      </div>
                    </div>

                    {/* Evidence Artifacts */}
                    <div className="field-label" style={{ marginBottom: 6 }}>
                      Artifacts ({activeClaim.evidenceArtifacts.length})
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
                      {activeClaim.evidenceArtifacts.map((art) => (
                        <div
                          key={art.id}
                          style={{
                            padding: 9,
                            border: `1px solid ${art.challenged ? 'var(--ep-breach-border)' : 'var(--border-hairline)'}`,
                            background: art.challenged ? 'var(--ep-breach-bg)' : 'var(--bg-canvas)',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                            <strong style={{ fontSize: 12 }}>{art.label}</strong>
                            {art.challenged ? (
                              <EpistemicPill label="challenged" tone="breach" />
                            ) : (
                              <EpistemicPill label={art.kind} tone="neutral" dot={false} />
                            )}
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 3 }}>
                            {art.summary}
                          </div>
                          {art.challengeReason && (
                            <div style={{ fontSize: 11.5, color: 'var(--ep-breach)', marginTop: 4, fontWeight: 500 }}>
                              Challenge: {art.challengeReason}
                            </div>
                          )}
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
                            <HashBadge hash={art.sha256} />
                            {currentActor.permissions.includes('challenge_claim') &&
                              activeClaim.submittedBy !== currentActor.id &&
                              !art.challenged && (
                                <button
                                  className="btn btn-sm btn-breach"
                                  onClick={() =>
                                    onExecuteCommand('challenge_claim', {
                                      claimId: activeClaim.id,
                                      artifactId: art.id,
                                      reason:
                                        challengeReason ||
                                        `Artifact "${art.label}" failed physical site verification; corrective rework required.`,
                                    })
                                  }
                                >
                                  Challenge Item
                                </button>
                              )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {activeClaim.reviewNotes && (
                      <div style={{ padding: 10, background: 'var(--bg-recessed)', border: '1px solid var(--border-hairline)', marginBottom: 12 }}>
                        <div className="field-label">Reviewer Findings ({actorMap.get(activeClaim.reviewerId ?? '')?.name ?? 'Pending'})</div>
                        <div style={{ fontSize: 12, marginTop: 4 }}>{activeClaim.reviewNotes}</div>
                      </div>
                    )}

                    {/* Separation of Duties & Adjudication Controls */}
                    {activeClaim.submittedBy === currentActor.id ||
                    activeClaim.institutionId === currentActor.institutionId ? (
                      <div className="notice breach" style={{ marginBottom: 0 }}>
                        <div>
                          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                            <KeyRound size={13} /> SEPARATION OF DUTIES ENFORCED (SOD-01/02)
                          </div>
                          <div style={{ fontSize: 11.5, marginTop: 3 }}>
                            {currentActor.name} ({instMap.get(currentActor.institutionId)?.code}) authored this claim and is structurally barred by the backend kernel from verifying it. Switch persona to <strong>Eng. Amina Odhiambo (EAQA Verifier)</strong> to adjudicate.
                          </div>
                        </div>
                      </div>
                    ) : (
                      activeClaim.assuranceState !== 'independently_verified' &&
                      currentActor.permissions.includes('verify_claim') && (
                        <div style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: 12 }}>
                          <div className="field-group">
                            <label className="field-label">Independent Verification Rationale / Challenge Note</label>
                            <input
                              className="input"
                              value={verifyNotes}
                              onChange={(e) => {
                                setVerifyNotes(e.currentTarget.value);
                                setChallengeReason(e.currentTarget.value);
                              }}
                            />
                          </div>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button
                              className="btn btn-verified"
                              onClick={() =>
                                onExecuteCommand('verify_claim', {
                                  claimId: activeClaim.id,
                                  reviewNotes: verifyNotes,
                                })
                              }
                            >
                              <CheckCircle2 size={13} /> Independently Verify &amp; Sign VC
                            </button>
                            <button
                              className="btn btn-breach"
                              onClick={() =>
                                onExecuteCommand('challenge_claim', {
                                  claimId: activeClaim.id,
                                  reason: verifyNotes,
                                })
                              }
                            >
                              Challenge Claim
                            </button>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                ) : (
                  <div className="section-body" style={{ color: 'var(--ink-tertiary)' }}>
                    Select a claim to examine evidence integrity and adjudication standing.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* STRATUM 7: OUTCOMES & NON-REDUCTIVE VALUE LEDGER */}
        {activeStratum === 'value' && (
          <div>
            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">
                  NON-REDUCTIVE FIVE-DIMENSION VALUE LEDGER (NO SPECULATIVE TOKENS · ERP POINTERS PRESERVED)
                </span>
                {(currentActor.permissions.includes('record_value') ||
                  currentActor.permissions.includes('link_erp_reference')) && (
                  <button className="btn btn-sm btn-authority" onClick={() => setShowValueForm((v) => !v)}>
                    <Plus size={12} /> Record Value / ERP Pointer
                  </button>
                )}
              </div>

              {showValueForm && (
                <div style={{ padding: 14, borderBottom: '1px solid var(--border-hairline)', background: 'var(--bg-canvas)' }}>
                  <div className="tri-grid">
                    <div className="field-group">
                      <label className="field-label">Value Dimension</label>
                      <select className="select" value={valDim} onChange={(e) => setValDim(e.currentTarget.value as any)}>
                        <option value="external_cost">External Cost (ERP / IFMIS Pointer)</option>
                        <option value="input">Physical Input</option>
                        <option value="contribution">Non-Monetised Contribution</option>
                        <option value="outcome">Realised Physical Outcome</option>
                        <option value="distribution">Beneficiary Distribution</option>
                      </select>
                    </div>
                    <div className="field-group">
                      <label className="field-label">Quantity &amp; Unit</label>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input className="input mono" value={valQty} onChange={(e) => setValQty(e.currentTarget.value)} style={{ width: 84 }} />
                        <input className="input mono" value={valUnit} onChange={(e) => setValUnit(e.currentTarget.value)} />
                      </div>
                    </div>
                    <div className="field-group">
                      <label className="field-label">Authoritative KES Ref (Optional)</label>
                      <input className="input mono" value={valKes} onChange={(e) => setValKes(e.currentTarget.value)} />
                    </div>
                  </div>
                  <div className="split-grid">
                    <div className="field-group">
                      <label className="field-label">Entry Description</label>
                      <input className="input" value={valTitle} onChange={(e) => setValTitle(e.currentTarget.value)} placeholder="e.g., Final Retention Settlement Voucher" />
                    </div>
                    <div className="field-group">
                      <label className="field-label">External ERP / IFMIS Voucher ID</label>
                      <input className="input mono" value={valErpRef} onChange={(e) => setValErpRef(e.currentTarget.value)} />
                    </div>
                  </div>
                  <div className="field-group">
                    <label className="field-label">Attribution Methodology</label>
                    <input className="input" value={valMethod} onChange={(e) => setValMethod(e.currentTarget.value)} />
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="btn btn-authority"
                      onClick={async () => {
                        const cmd = valDim === 'external_cost' && currentActor.permissions.includes('link_erp_reference')
                          ? 'link_erp_reference'
                          : 'record_value_entry';
                        await onExecuteCommand(cmd, {
                          undertakingId: undertaking.id,
                          dimension: valDim,
                          title: valTitle || 'Reconciled Value Entry',
                          quantity: Number(valQty),
                          unit: valUnit,
                          monetaryRefKes: valKes ? Number(valKes) : null,
                          externalErpRef: valDim === 'external_cost' ? valErpRef : null,
                          methodology: valMethod,
                        });
                        setShowValueForm(false);
                        setValTitle('');
                      }}
                    >
                      Commit to Value Ledger
                    </button>
                    <button className="btn" onClick={() => setShowValueForm(false)}>Cancel</button>
                  </div>
                </div>
              )}

              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Dimension</th>
                    <th>Description &amp; Methodology</th>
                    <th>Quantity / Monetary Ref</th>
                    <th>Authoritative External System</th>
                    <th>Standing</th>
                  </tr>
                </thead>
                <tbody>
                  {dossier.valueEntries.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <EpistemicPill
                          label={v.dimension}
                          tone={
                            v.dimension === 'external_cost'
                              ? 'authority'
                              : v.dimension === 'outcome' || v.dimension === 'distribution'
                              ? 'verified'
                              : 'federated'
                          }
                          dot={false}
                        />
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{v.title}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 3 }}>
                          <em>Methodology:</em> {v.methodology}
                        </div>
                        {v.varianceNote && (
                          <div style={{ fontSize: 11.5, color: 'var(--ep-contested)', marginTop: 2 }}>
                            Variance: {v.varianceNote}
                          </div>
                        )}
                      </td>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                        <div>
                          {v.quantity.toLocaleString()} {v.unit}
                        </div>
                        {v.monetaryRefKes != null && (
                          <div style={{ fontWeight: 600, color: 'var(--ep-authority)' }}>
                            {formatKes(v.monetaryRefKes)}
                          </div>
                        )}
                      </td>
                      <td style={{ fontSize: 11.5 }}>
                        {v.externalErpRef ? (
                          <>
                            <div className="mono" style={{ fontWeight: 600 }}>{v.externalErpRef}</div>
                            <div style={{ color: 'var(--ink-tertiary)' }}>{v.externalSystem}</div>
                          </>
                        ) : (
                          <span style={{ color: 'var(--ink-tertiary)' }}>Non-monetary operational unit</span>
                        )}
                      </td>
                      <td>
                        <EpistemicPill label={v.assuranceStanding} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* STRATUM 8: MEMORY & INTERACTIVE CAUSAL LINEAGE GRAPH */}
        {activeStratum === 'memory' && (
          <div>
            <div style={{ marginBottom: 16 }}>
              <LineageGraph
                nodes={dossier.lineage.nodes}
                edges={dossier.lineage.edges}
                institutions={institutions}
                selectedNodeId={selectedLineageId}
                onSelectNode={handleLineageClick}
              />
            </div>

            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">COMPOUNDING INSTITUTIONAL KNOWLEDGE &amp; PREVENTIVE TRIGGERS</span>
                {currentActor.permissions.includes('publish_knowledge') && (
                  <button className="btn btn-sm btn-authority" onClick={() => setShowKnowledgeForm((v) => !v)}>
                    <Plus size={12} /> Capture Lesson / Method
                  </button>
                )}
              </div>

              {showKnowledgeForm && (
                <div style={{ padding: 14, borderBottom: '1px solid var(--border-hairline)', background: 'var(--bg-canvas)' }}>
                  <div className="split-grid">
                    <div className="field-group">
                      <label className="field-label">Memory Type</label>
                      <select className="select" value={knwKind} onChange={(e) => setKnwKind(e.currentTarget.value as any)}>
                        <option value="lesson">Operational Lesson</option>
                        <option value="method">Reusable Validated Method</option>
                        <option value="preventive_trigger">Recurring Preventive Obligation</option>
                      </select>
                    </div>
                    <div className="field-group">
                      <label className="field-label">Title</label>
                      <input className="input" value={knwTitle} onChange={(e) => setKnwTitle(e.currentTarget.value)} placeholder="e.g., Folded 24-Gauge Flashing Specification for Highland Dormitories" />
                    </div>
                  </div>
                  <div className="field-group">
                    <label className="field-label">Reusable Institutional Knowledge</label>
                    <textarea className="textarea" value={knwSummary} onChange={(e) => setKnwSummary(e.currentTarget.value)} placeholder="Document verified engineering specs, failure modes, or scheduled maintenance triggers..." />
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="btn btn-authority"
                      onClick={async () => {
                        await onExecuteCommand('publish_knowledge_record', {
                          undertakingId: undertaking.id,
                          kind: knwKind,
                          title: knwTitle || 'Institutional Memory Entry',
                          summary: knwSummary,
                          body: knwSummary,
                        });
                        setShowKnowledgeForm(false);
                        setKnwTitle('');
                        setKnwSummary('');
                      }}
                    >
                      Publish to Institutional Memory
                    </button>
                    <button className="btn" onClick={() => setShowKnowledgeForm(false)}>Cancel</button>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {dossier.knowledge.map((k) => (
                  <div key={k.id} style={{ padding: 14, borderBottom: '1px solid var(--border-subtle)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="code-id">{k.code}</span>
                        <EpistemicPill label={k.kind} tone="authority" dot={false} />
                        <ScopeBadge scope={k.visibilityScope} />
                      </div>
                      <span className="mono" style={{ fontSize: 10.5, color: 'var(--ep-verified)' }}>
                        REUSED {k.reuseCount}×
                      </span>
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{k.title}</div>
                    <p style={{ margin: '4px 0 6px', fontSize: 12.5, color: 'var(--ink-secondary)' }}>{k.body}</p>
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      {k.reusableTags.map((t) => (
                        <span key={t} className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)', background: 'var(--bg-recessed)', padding: '1px 5px' }}>
                          #{t}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">TAMPER-EVIDENT HASH-CHAINED PROVENANCE TRAIL</span>
              </div>
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Seq</th>
                    <th>Command &amp; Rationale</th>
                    <th>Actor</th>
                    <th>Hash Chain</th>
                  </tr>
                </thead>
                <tbody>
                  {dossier.provenance.map((p) => (
                    <tr key={p.id}>
                      <td className="mono">#{p.seq}</td>
                      <td>
                        <div className="mono" style={{ fontSize: 11, fontWeight: 600 }}>{p.commandName}</div>
                        <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{p.rationale}</div>
                      </td>
                      <td style={{ fontSize: 11.5 }}>
                        <div>{actorMap.get(p.actorId)?.name ?? p.actorId}</div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                          {formatShortTime(p.createdAt)}
                        </div>
                      </td>
                      <td>
                        <HashBadge hash={p.entryHash} prefix="CHAIN" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
