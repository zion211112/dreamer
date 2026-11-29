import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Compass,
  Download,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { BootstrapPayload, Intention, Undertaking } from '../../shared/types';
import { api } from '../api';
import {
  EpistemicPill,
  FourAxisStrip,
  HashBadge,
  ScopeBadge,
  formatKes,
  formatShortTime,
} from './EpistemicUI';
import type { UndertakingStratum } from './UndertakingWorkspace';

interface DeskProps {
  data: BootstrapPayload;
  onOpenUndertaking: (undertakingId: string, stratum?: UndertakingStratum) => void;
  onExecuteCommand: (command: string, payload: Record<string, unknown>) => Promise<any>;
  onNavigateLens: (lens: string) => void;
}

export function MyDeskView({
  data,
  onOpenUndertaking,
  onExecuteCommand,
  onNavigateLens,
}: DeskProps) {
  const { currentActor, currentInstitution, sovereigntyStats } = data;
  const instMap = useMemo(() => new Map(data.institutions.map((i) => [i.id, i])), [data.institutions]);
  const actorMap = useMemo(() => new Map(data.actors.map((a) => [a.id, a])), [data.actors]);

  const qualifiedNeeds = data.intentions.filter((i) => !i.undertakingId && !i.duplicateOf);
  const contestedClaims = data.claims.filter(
    (c) => c.assuranceState === 'contested' || c.reviewDisposition === 'pending' || c.claimType === 'contradictory_account'
  );
  const collisions = data.encumbrances.filter((e) => e.status === 'conflict');
  const syncConflicts = data.activities.filter((a) => a.syncConflict && !a.syncConflict.resolved);
  const proposedCommitments = data.commitments.filter((c) => c.obligationState === 'proposed');

  return (
    <div className="canvas-scroll">
      {/* Personal Operational Header — NOT a vanity KPI dashboard */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          gap: 16,
          paddingBottom: 16,
          borderBottom: '1px solid var(--border-hairline)',
          marginBottom: 18,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)', marginBottom: 4 }}>
            OPERATIONAL QUEUE · {currentInstitution.code} · {currentInstitution.jurisdiction}
          </div>
          <h1 className="constitutional-title">My Desk — {currentActor.name}</h1>
          <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 4 }}>
            {currentActor.role} · <span className="mono" style={{ fontSize: 11 }}>{sovereigntyStats.activeScopeLabel}</span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {sovereigntyStats.redactedPrivateCount > 0 && (
            <span className="ep-pill federated">
              <Lock size={10} /> {sovereigntyStats.redactedPrivateCount} PRIVATE RECORDS REDACTED
            </span>
          )}
          <span className="ep-pill authority">
            {sovereigntyStats.visibleUndertakingCount}/{sovereigntyStats.totalNetworkUndertakings} UNDERTAKINGS IN SCOPE
          </span>
        </div>
      </div>

      {/* Role-Specific Exception & Conflict Strip */}
      {(collisions.length > 0 || syncConflicts.length > 0) && (
        <div className="notice breach">
          <div>
            <strong>Active Operational Exceptions Requiring Intervention:</strong>{' '}
            {collisions.length > 0 && `${collisions.length} resource encumbrance collision(s) blocking commitment binding. `}
            {syncConflicts.length > 0 && `${syncConflicts.length} offline field capture sync conflict(s) preserved awaiting explicit adjudication.`}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {collisions.length > 0 && (
              <button
                className="btn btn-sm btn-breach"
                onClick={() => onOpenUndertaking(collisions[0].undertakingId, 'resources')}
              >
                Resolve Collision
              </button>
            )}
            {syncConflicts.length > 0 && (
              <button
                className="btn btn-sm btn-breach"
                onClick={() => onOpenUndertaking(syncConflicts[0].undertakingId, 'work')}
              >
                Adjudicate Sync
              </button>
            )}
          </div>
        </div>
      )}

      {/* Queue 1: Decisions & Mandates Awaiting Authority */}
      <div className="section-block">
        <div className="section-head">
          <span className="section-head-title">01 · DECISIONS &amp; AUTHORISATIONS AWAITING MANDATE</span>
          <button className="btn btn-sm btn-ghost" onClick={() => onNavigateLens('explore')}>
            Open Intake <ArrowUpRight size={12} />
          </button>
        </div>
        <table className="ledger-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Operational Context</th>
              <th>Prioritisation / Gate</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {qualifiedNeeds.map((need) => (
              <tr key={need.id}>
                <td className="code-id">{need.code}</td>
                <td>
                  <div style={{ fontWeight: 600 }}>{need.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                    {need.rubricRationale}
                  </div>
                </td>
                <td className="mono" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
                  U:{need.urgencyScore} · E:{need.exposureScore} · F:{need.feasibilityScore}
                </td>
                <td>
                  <button
                    className="btn btn-sm btn-authority"
                    disabled={!currentActor.permissions.includes('authorise_undertaking')}
                    title={
                      currentActor.permissions.includes('authorise_undertaking')
                        ? 'Authorise mandate & constitute Undertaking'
                        : 'Requires Director mandate authority'
                    }
                    onClick={async () => {
                      const res = await onExecuteCommand('authorise_and_constitute_undertaking', {
                        intentionId: need.id,
                        budgetEnvelopeKes: 3800000,
                      });
                      if (res?.result?.undertakingId) {
                        onOpenUndertaking(res.result.undertakingId, 'mandate');
                      }
                    }}
                  >
                    Authorise &amp; Constitute
                  </button>
                </td>
              </tr>
            ))}
            {proposedCommitments.map((c) => (
              <tr key={c.id}>
                <td className="code-id">{c.code}</td>
                <td>
                  <div style={{ fontWeight: 600 }}>{c.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                    Offer from {instMap.get(c.promisorInstitutionId)?.name} against {c.undertakingId} ({formatKes(c.amountKes)})
                  </div>
                </td>
                <td>
                  <EpistemicPill label={c.obligationState} />
                </td>
                <td>
                  <button
                    className="btn btn-sm"
                    onClick={() => onOpenUndertaking(c.undertakingId, 'commitments')}
                  >
                    Review Offer
                  </button>
                </td>
              </tr>
            ))}
            {qualifiedNeeds.length === 0 && proposedCommitments.length === 0 && (
              <tr>
                <td colSpan={4} style={{ color: 'var(--ink-tertiary)', textAlign: 'center', padding: 18 }}>
                  No pending mandate authorisations under {currentInstitution.code}.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Queue 2: Claims & Coexisting Accounts Requiring Assurance */}
      <div className="section-block">
        <div className="section-head">
          <span className="section-head-title">02 · ASSURANCE DOCKET — CLAIMS &amp; CONTRADICTORY ACCOUNTS</span>
          <button className="btn btn-sm btn-ghost" onClick={() => onNavigateLens('assurance')}>
            Full Docket <ArrowUpRight size={12} />
          </button>
        </div>
        <table className="ledger-table">
          <thead>
            <tr>
              <th>Claim</th>
              <th>Assertion &amp; Origin</th>
              <th>Standing</th>
              <th>Adjudicate</th>
            </tr>
          </thead>
          <tbody>
            {contestedClaims.map((cl) => (
              <tr key={cl.id} className="clickable" onClick={() => onOpenUndertaking(cl.undertakingId, 'assurance')}>
                <td>
                  <div className="code-id">{cl.code}</div>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>{cl.undertakingId}</div>
                </td>
                <td>
                  <div style={{ fontWeight: 600 }}>{cl.title}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                    {actorMap.get(cl.submittedBy)?.name} ({instMap.get(cl.institutionId)?.code}) · {cl.evidenceArtifacts.length} hashed artifact(s)
                  </div>
                </td>
                <td>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                    <EpistemicPill label={cl.assuranceState} />
                    {cl.submittedBy === currentActor.id && (
                      <span className="mono" style={{ fontSize: 9.5, color: 'var(--ep-breach)' }}>SoD: CANNOT SELF-VERIFY</span>
                    )}
                  </div>
                </td>
                <td>
                  <button className="btn btn-sm">Open Adjudicator</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Queue 3: Active Undertakings in Scope */}
      <div className="section-block">
        <div className="section-head">
          <span className="section-head-title">03 · ACTIVE UNDERTAKINGS IN YOUR SOVEREIGN SCOPE</span>
        </div>
        <table className="ledger-table">
          <thead>
            <tr>
              <th>Code / Workflow</th>
              <th>Undertaking</th>
              <th>Four-Axis Epistemic Vector</th>
              <th>Envelope</th>
            </tr>
          </thead>
          <tbody>
            {data.undertakings.map((u) => (
              <tr key={u.id} className="clickable" onClick={() => onOpenUndertaking(u.id, 'brief')}>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <div className="code-id">{u.code}</div>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>wf@{u.workflowVersion}</div>
                </td>
                <td>
                  <div style={{ fontWeight: 600 }}>{u.title}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                    Stage: {u.currentStage.replace(/_/g, ' ')} · Lead: {instMap.get(u.leadInstitutionId)?.code}
                  </div>
                </td>
                <td>
                  <FourAxisStrip
                    compact
                    lifecycle={u.lifecycleState}
                    obligation={u.obligationState}
                    execution={u.executionState}
                    assurance={u.assuranceState}
                  />
                </td>
                <td className="mono" style={{ whiteSpace: 'nowrap', fontSize: 11.5, color: u.budgetRedacted ? 'var(--ep-federated)' : 'var(--ink-primary)' }}>
                  {formatKes(u.budgetEnvelopeKes, u.budgetRedacted)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------- NETWORK ENGINE VIEW ---------- */

export function NetworkEngineView({
  data,
  onOpenUndertaking,
}: {
  data: BootstrapPayload;
  onOpenUndertaking: (undertakingId: string, stratum?: UndertakingStratum) => void;
}) {
  const [capability, setCapability] = useState('');
  const [startDate, setStartDate] = useState('2026-12-01');
  const [endDate, setEndDate] = useState('2026-12-10');
  const [result, setResult] = useState<{ actors: any[]; resources: any[] } | null>(null);

  useEffect(() => {
    api.queryNetworkReadiness({ capability, startDate, endDate }).then(setResult).catch(console.error);
  }, [capability, startDate, endDate]);

  return (
    <div className="canvas-scroll">
      <div style={{ paddingBottom: 14, borderBottom: '1px solid var(--border-hairline)', marginBottom: 16 }}>
        <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)', marginBottom: 4 }}>
          ENGINE 01 · NETWORK &amp; CAPACITY MOBILISATION
        </div>
        <h1 className="constitutional-title">Operational Readiness, Custody &amp; Encumbrance Registry</h1>
        <p style={{ margin: '6px 0 0', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          Not a contact directory: query certified actors, asset ownership vs. custody, and real time-windowed encumbrance collisions before mobilising an Undertaking.
        </p>
      </div>

      {/* Live Operational Readiness Query Bar */}
      <div className="section-block">
        <div className="section-head">
          <span className="section-head-title">
            <Search size={12} /> OPERATIONAL READINESS QUERY
          </span>
        </div>
        <div className="section-body">
          <div className="tri-grid">
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label">Capability / Certification Filter</label>
              <input
                className="input"
                value={capability}
                onChange={(e) => setCapability(e.target.value)}
                placeholder="e.g., roofing, heavy_lift, solar, ISO, NCA..."
              />
            </div>
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label">Mobilisation Window Start</label>
              <input className="input mono" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label">Mobilisation Window End</label>
              <input className="input mono" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>
        </div>
      </div>

      {/* Resources & Encumbrance Availability */}
      <div className="section-block">
        <div className="section-head">
          <span className="section-head-title">RESOURCES, CUSTODY &amp; WINDOW ENCUMBRANCES ({result?.resources.length ?? 0})</span>
        </div>
        <table className="ledger-table">
          <thead>
            <tr>
              <th>Asset / Resource</th>
              <th>Owner vs. Custodian</th>
              <th>Capabilities</th>
              <th>Window Availability</th>
              <th>Standing</th>
            </tr>
          </thead>
          <tbody>
            {(result?.resources ?? []).map((r) => (
              <tr key={r.id}>
                <td>
                  <div className="code-id">{r.code}</div>
                  <div style={{ fontWeight: 600 }}>{r.name}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-tertiary)' }}>{r.location}</div>
                </td>
                <td style={{ fontSize: 11.5 }}>
                  <div><strong>Owner:</strong> {r.ownerName}</div>
                  <div style={{ color: 'var(--ink-secondary)' }}><strong>Custodian:</strong> {r.custodianName}</div>
                </td>
                <td>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {r.capabilityTags.map((t: string) => (
                      <span key={t} className="mono" style={{ fontSize: 10, padding: '1px 5px', background: 'var(--bg-recessed)' }}>
                        {t}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="mono" style={{ fontSize: 11.5 }}>
                  <div>Free: {r.freeQty} / {r.availableQty} {r.unit}</div>
                  {r.overlappingUndertakings.length > 0 && (
                    <div style={{ marginTop: 4, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {r.overlappingUndertakings.map((uid: string) => (
                        <button
                          key={uid}
                          className="btn btn-sm btn-ghost mono"
                          style={{ padding: '1px 5px', fontSize: 10, border: '1px solid var(--border-hairline)' }}
                          onClick={() => onOpenUndertaking(uid, 'resources')}
                        >
                          {uid}
                        </button>
                      ))}
                    </div>
                  )}
                </td>
                <td>
                  <EpistemicPill label={r.hasCollision ? 'conflict' : r.conditionState} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Certified Actors & Institutions */}
      <div className="section-block">
        <div className="section-head">
          <span className="section-head-title">
            <Users size={12} /> QUALIFIED ACTORS, CERTIFICATIONS &amp; MANDATES ({result?.actors.length ?? 0})
          </span>
        </div>
        <table className="ledger-table">
          <thead>
            <tr>
              <th>Actor</th>
              <th>Sovereign Institution</th>
              <th>Certifications</th>
              <th>Operational Capabilities</th>
            </tr>
          </thead>
          <tbody>
            {(result?.actors ?? []).map((a) => (
              <tr key={a.id}>
                <td>
                  <div style={{ fontWeight: 600 }}>{a.name}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>{a.role}</div>
                </td>
                <td style={{ fontSize: 12 }}>{a.institutionName}</td>
                <td>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {a.certifications.map((c: string) => (
                      <EpistemicPill key={c} label={c} tone="authority" dot={false} />
                    ))}
                  </div>
                </td>
                <td>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {a.capabilities.map((c: string) => (
                      <span key={c} className="mono" style={{ fontSize: 10, padding: '1px 5px', background: 'var(--bg-recessed)' }}>
                        {c}
                      </span>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------- ASSURANCE ENGINE DOCKET ---------- */

export function AssuranceDocketView({
  data,
  onOpenUndertaking,
  onExportVcToVerifier,
}: {
  data: BootstrapPayload;
  onOpenUndertaking: (undertakingId: string, stratum?: UndertakingStratum) => void;
  onExportVcToVerifier: (claimId: string) => Promise<any>;
}) {
  const actorMap = useMemo(() => new Map(data.actors.map((a) => [a.id, a])), [data.actors]);
  const instMap = useMemo(() => new Map(data.institutions.map((i) => [i.id, i])), [data.institutions]);

  return (
    <div className="canvas-scroll">
      <div style={{ paddingBottom: 14, borderBottom: '1px solid var(--border-hairline)', marginBottom: 16 }}>
        <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)', marginBottom: 4 }}>
          ENGINE 03 · INDEPENDENT ASSURANCE &amp; ATTESTATION DOCKET
        </div>
        <h1 className="constitutional-title">Claims, Evidence Provenance &amp; W3C Verifiable Credentials</h1>
        <p style={{ margin: '6px 0 0', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          Every claim maintains separate Lifecycle, Review Disposition, and Factual Verification standing. Export any claim as an Ed25519-signed W3C VC 2.0 bundle for independent third-party verification.
        </p>
      </div>

      <div className="section-block">
        <div className="section-head">
          <span className="section-head-title">
            <ShieldCheck size={12} /> NETWORK-WIDE CLAIMS &amp; COEXISTING ACCOUNTS ({data.claims.length})
          </span>
        </div>
        <table className="ledger-table">
          <thead>
            <tr>
              <th>Claim</th>
              <th>Assertion &amp; Submitter</th>
              <th>Cryptographic Proof</th>
              <th>Standing</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {data.claims.map((cl) => (
              <tr key={cl.id}>
                <td>
                  <div className="code-id">{cl.code}</div>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>{cl.undertakingId}</div>
                </td>
                <td>
                  <div style={{ fontWeight: 600 }}>{cl.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>{cl.assertionText}</div>
                  <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)', marginTop: 4 }}>
                    By {actorMap.get(cl.submittedBy)?.name} ({instMap.get(cl.institutionId)?.code}) · {cl.evidenceArtifacts.length} artifacts
                  </div>
                </td>
                <td>
                  <HashBadge hash={cl.payloadHash} />
                  <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)', marginTop: 4 }}>
                    OBS {formatShortTime(cl.observedAt)}
                  </div>
                </td>
                <td>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                    <EpistemicPill label={cl.assuranceState} />
                    <EpistemicPill label={`disp:${cl.reviewDisposition}`} tone="neutral" dot={false} />
                  </div>
                </td>
                <td>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <button className="btn btn-sm btn-authority" onClick={() => onOpenUndertaking(cl.undertakingId, 'assurance')}>
                      Adjudicate
                    </button>
                    <button className="btn btn-sm" onClick={() => onExportVcToVerifier(cl.id)}>
                      <Download size={11} /> Verify VC
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------- EXPLORE, NEEDS INTAKE (WORKFLOW A) & COMMONS ---------- */

export function ExploreCommonsView({
  data,
  onExecuteCommand,
  onOpenUndertaking,
}: {
  data: BootstrapPayload;
  onExecuteCommand: (command: string, payload: Record<string, unknown>) => Promise<any>;
  onOpenUndertaking: (undertakingId: string, stratum?: UndertakingStratum) => void;
}) {
  const [showIntake, setShowIntake] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('Kerugoya / Kirinyaga');
  const [resourceId, setResourceId] = useState('RES-FAC-005');
  const [urgency, setUrgency] = useState(86);
  const [exposure, setExposure] = useState(88);
  const [feasibility, setFeasibility] = useState(84);
  const [packId, setPackId] = useState('pack/facilities-maintenance');

  const instMap = useMemo(() => new Map(data.institutions.map((i) => [i.id, i])), [data.institutions]);

  return (
    <div className="canvas-scroll">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          paddingBottom: 14,
          borderBottom: '1px solid var(--border-hairline)',
          marginBottom: 16,
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div>
          <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)', marginBottom: 4 }}>
            EXPLORE &amp; COMMONS · WORKFLOW A INTAKE &amp; INSTITUTIONAL MEMORY
          </div>
          <h1 className="constitutional-title">Needs Intake, Prioritisation &amp; Reusable Knowledge Commons</h1>
        </div>
        <button
          className="btn btn-authority"
          disabled={!data.currentActor.permissions.includes('report_need')}
          onClick={() => setShowIntake((v) => !v)}
        >
          <Plus size={13} /> Register New Need (Workflow A)
        </button>
      </div>

      {showIntake && (
        <div className="section-block" style={{ background: 'var(--bg-elevated)' }}>
          <div className="section-head">
            <span className="section-head-title">
              <Compass size={12} /> STRUCTURED NEED INTAKE (AUTOMATIC DUPLICATE DETECTION ACTIVE)
            </span>
          </div>
          <div className="section-body">
            <div className="split-grid">
              <div className="field-group">
                <label className="field-label">Need / Incident Title</label>
                <input
                  className="input"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Sagana Girls Kitchen Storm Drainage Subsidence"
                />
              </div>
              <div className="field-group">
                <label className="field-label">Domain Pack</label>
                <select className="select" value={packId} onChange={(e) => setPackId(e.target.value)}>
                  <option value="pack/facilities-maintenance">Institutional Facilities &amp; Maintenance</option>
                  <option value="pack/agricultural-cooperative">Agricultural Cooperative Aggregation</option>
                </select>
              </div>
            </div>
            <div className="split-grid">
              <div className="field-group">
                <label className="field-label">Affected Facility / Asset</label>
                <select className="select" value={resourceId} onChange={(e) => setResourceId(e.target.value)}>
                  <option value="">None / Unregistered Facility</option>
                  {data.resources.filter((r) => r.resourceType === 'facility').map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code} — {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field-group">
                <label className="field-label">Location</label>
                <input className="input" value={location} onChange={(e) => setLocation(e.target.value)} />
              </div>
            </div>
            <div className="field-group">
              <label className="field-label">Observed Physical Condition &amp; Immediate Risk</label>
              <textarea
                className="textarea"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe measurable defect, affected learners/community, and safety exposure..."
              />
            </div>
            <div className="tri-grid">
              <div className="field-group">
                <label className="field-label">Urgency ({urgency}/100)</label>
                <input type="range" min={10} max={100} value={urgency} onChange={(e) => setUrgency(Number(e.target.value))} />
              </div>
              <div className="field-group">
                <label className="field-label">Exposure ({exposure}/100)</label>
                <input type="range" min={10} max={100} value={exposure} onChange={(e) => setExposure(Number(e.target.value))} />
              </div>
              <div className="field-group">
                <label className="field-label">Feasibility ({feasibility}/100)</label>
                <input type="range" min={10} max={100} value={feasibility} onChange={(e) => setFeasibility(Number(e.target.value))} />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn btn-authority"
                onClick={async () => {
                  await onExecuteCommand('submit_intention', {
                    title,
                    description,
                    location,
                    affectedResourceId: resourceId || null,
                    urgencyScore: urgency,
                    exposureScore: exposure,
                    feasibilityScore: feasibility,
                    domainPackId: packId,
                  });
                  setShowIntake(false);
                  setTitle('');
                  setDescription('');
                }}
              >
                Register Need with Duplicate Check
              </button>
              <button className="btn" onClick={() => setShowIntake(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Open & Historical Needs Table */}
      <div className="section-block">
        <div className="section-head">
          <span className="section-head-title">REGISTERED INTENTIONS &amp; NEEDS ({data.intentions.length})</span>
        </div>
        <table className="ledger-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Condition &amp; Qualification</th>
              <th>Explainable Rubric</th>
              <th>Disposition / Action</th>
            </tr>
          </thead>
          <tbody>
            {data.intentions.map((intent: Intention) => (
              <tr key={intent.id}>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <div className="code-id">{intent.code}</div>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                    {instMap.get(intent.originInstitutionId)?.code}
                  </div>
                </td>
                <td>
                  <div style={{ fontWeight: 600 }}>{intent.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>{intent.description}</div>
                  {intent.duplicateOf && (
                    <div className="ep-pill contested" style={{ marginTop: 6 }}>
                      <AlertTriangle size={10} /> PROBABLE DUPLICATE OF {intent.duplicateOf}
                    </div>
                  )}
                </td>
                <td className="mono" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
                  <div>URG {intent.urgencyScore}</div>
                  <div>EXP {intent.exposureScore}</div>
                  <div>FEA {intent.feasibilityScore}</div>
                </td>
                <td>
                  {intent.undertakingId ? (
                    <button
                      className="btn btn-sm"
                      onClick={() => onOpenUndertaking(intent.undertakingId!, 'brief')}
                    >
                      Open {intent.undertakingId}
                    </button>
                  ) : (
                    <button
                      className="btn btn-sm btn-authority"
                      disabled={!data.currentActor.permissions.includes('authorise_undertaking')}
                      onClick={async () => {
                        const res = await onExecuteCommand('authorise_and_constitute_undertaking', {
                          intentionId: intent.id,
                          budgetEnvelopeKes: 3800000,
                        });
                        if (res?.result?.undertakingId) {
                          onOpenUndertaking(res.result.undertakingId, 'mandate');
                        }
                      }}
                    >
                      Authorise Mandate
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Reusable Institutional Knowledge Commons */}
      <div className="section-block">
        <div className="section-head">
          <span className="section-head-title">
            <BookOpen size={12} /> SHARED INSTITUTIONAL MEMORY &amp; VALIDATED METHODS ({data.knowledge.length})
          </span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {data.knowledge.map((k) => (
            <div key={k.id} style={{ padding: 14, borderBottom: '1px solid var(--border-subtle)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="code-id">{k.code}</span>
                  <EpistemicPill label={k.kind} tone="verified" dot={false} />
                  <ScopeBadge scope={k.visibilityScope} />
                </div>
                <span className="mono" style={{ fontSize: 11, color: 'var(--ep-verified)' }}>
                  <CheckCircle2 size={11} style={{ verticalAlign: -1 }} /> REUSED {k.reuseCount}×
                </span>
              </div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>{k.title}</div>
              <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--ink-secondary)' }}>{k.body}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
