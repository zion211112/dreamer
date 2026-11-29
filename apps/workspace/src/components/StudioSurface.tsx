import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  GitBranch,
  Layers,
  Play,
  Rocket,
  Save,
  Shield,
  Sliders,
  XCircle,
} from 'lucide-react';
import type { BootstrapPayload, WorkflowDefinition, WorkflowStageDef } from '../../shared/types';
import { api } from '../api';
import { EpistemicPill } from './EpistemicUI';

interface Props {
  data: BootstrapPayload;
  studioTab: 'workflows' | 'packs' | 'ontology' | 'authority' | 'ai_connectors';
  selectedWorkflowId?: string;
  onSelectWorkflowId?: (id: string) => void;
  onExecuteCommand: (command: string, payload: Record<string, unknown>) => Promise<any>;
}

export function StudioSurface({
  data,
  studioTab,
  selectedWorkflowId,
  onSelectWorkflowId,
  onExecuteCommand,
}: Props) {
  const [internalWfId, setInternalWfId] = useState<string>(
    data.workflows.find((w) => w.status === 'draft')?.id ?? data.workflows[0]?.id ?? ''
  );

  const selectedWfId = selectedWorkflowId ?? internalWfId;
  const setSelectedWfId = (id: string) => {
    setInternalWfId(id);
    onSelectWorkflowId?.(id);
  };

  const selectedWf: WorkflowDefinition | undefined =
    data.workflows.find((w) => w.id === selectedWfId) ?? data.workflows[0];

  const [editStages, setEditStages] = useState<WorkflowStageDef[]>(selectedWf?.stages ?? []);
  const [editChecklist, setEditChecklist] = useState<string>(
    (selectedWf?.mandatoryEvidenceChecklist ?? []).join('\n')
  );
  const [validationRes, setValidationRes] = useState<{
    valid: boolean;
    issues: Array<{ severity: 'error' | 'warning'; message: string }>;
  } | null>(null);

  // Interactive Dry-Run Simulator controls
  const [simActorId, setSimActorId] = useState('ACT-AMINA');
  const [simArtifacts, setSimArtifacts] = useState(3);
  const [simSameSubmitter, setSimSameSubmitter] = useState(false);
  const [simResult, setSimResult] = useState<any>(null);

  useEffect(() => {
    if (selectedWf) {
      setEditStages(selectedWf.stages);
      setEditChecklist(selectedWf.mandatoryEvidenceChecklist.join('\n'));
      setValidationRes(null);
      setSimResult(null);
    }
  }, [selectedWf?.id, selectedWf?.version, selectedWf?.status]);

  const updateStage = (idx: number, patch: Partial<WorkflowStageDef>) => {
    setEditStages((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  if (studioTab === 'workflows') {
    return (
      <div className="canvas-scroll">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            paddingBottom: 16,
            borderBottom: '1px solid var(--border-hairline)',
            marginBottom: 20,
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div>
            <div className="mono" style={{ fontSize: 10, letterSpacing: '0.09em', color: 'var(--ink-tertiary)', marginBottom: 5 }}>
              STUDIO · {selectedWf ? `${selectedWf.code}@${selectedWf.version}` : 'WORKFLOW COMPILER'}
            </div>
            <h1 className="constitutional-title">
              {selectedWf?.name ?? 'Versioned Workflow State Machines'}
            </h1>
            <p style={{ margin: '6px 0 0', fontSize: 12.5, color: 'var(--ink-secondary)', maxWidth: 680 }}>
              Lifecycle <span className="mono" style={{ fontSize: 11.5 }}>Draft → Validate → Simulate → Publish</span>. Published semver releases immediately govern newly constituted Undertakings in Operate while active Undertakings remain pinned.
            </p>
          </div>

          {selectedWf && (
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <EpistemicPill label={selectedWf.status} />
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
                {editStages.length} stages · {selectedWf.mandatoryEvidenceChecklist.length} checklist items
              </span>
            </div>
          )}
        </div>

        {selectedWf && (
          <>
            {/* Visual State-Machine SVG Pipeline */}
            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">
                  VISUAL STATE MACHINE — {selectedWf.name} ({selectedWf.code}@{selectedWf.version})
                </span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <EpistemicPill label={selectedWf.status} />
                  <button
                    className="btn btn-sm"
                    disabled={!data.currentActor.permissions.includes('studio_author')}
                    onClick={async () => {
                      const res = await onExecuteCommand('studio_save_draft', {
                        workflowId: selectedWf.id,
                        stages: editStages,
                        transitions: selectedWf.transitions,
                        mandatoryEvidenceChecklist: editChecklist
                          .split('\n')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      });
                      if (res?.result?.workflowId) setSelectedWfId(res.result.workflowId);
                    }}
                  >
                    <Save size={11} /> {selectedWf.status === 'draft' ? 'Save Draft' : 'Branch New Draft'}
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={async () => {
                      const v = await api.validateWorkflow({
                        stages: editStages,
                        transitions: selectedWf.transitions,
                        mandatoryEvidenceChecklist: editChecklist
                          .split('\n')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      });
                      setValidationRes(v);
                    }}
                  >
                    Validate
                  </button>
                  {selectedWf.status === 'draft' && (
                    <button
                      className="btn btn-sm btn-verified"
                      disabled={!data.currentActor.permissions.includes('studio_publish')}
                      onClick={() =>
                        onExecuteCommand('studio_publish_workflow', { workflowId: selectedWf.id })
                      }
                    >
                      <Rocket size={11} /> Publish to Operate
                    </button>
                  )}
                </div>
              </div>

              {/* Clean SVG Horizontal State Machine Diagram */}
              <div style={{ padding: 14, overflowX: 'auto', borderBottom: '1px solid var(--border-hairline)', background: 'var(--bg-canvas)' }}>
                <svg width={Math.max(880, editStages.length * 165)} height={124}>
                  {editStages.map((s, idx) => {
                    const x = 14 + idx * 162;
                    return (
                      <g key={s.id} transform={`translate(${x}, 14)`}>
                        <rect
                          x={0}
                          y={0}
                          width={142}
                          height={94}
                          rx={2}
                          fill="var(--bg-surface)"
                          stroke={s.enforceSeparationOfDuties ? 'var(--ep-authority)' : 'var(--border-strong)'}
                          strokeWidth={1.2}
                        />
                        <rect
                          x={0}
                          y={0}
                          width={142}
                          height={20}
                          fill={s.enforceSeparationOfDuties ? 'var(--ep-authority-bg)' : 'var(--bg-recessed)'}
                        />
                        <text x={7} y={13} fontFamily="var(--font-mono)" fontSize="9" fontWeight="600" fill="var(--ink-secondary)">
                          PHASE 0{s.phase} · {s.slaHours}H SLA
                        </text>
                        <text x={7} y={38} fontFamily="var(--font-sans)" fontSize="11" fontWeight="600" fill="var(--ink-primary)">
                          {s.label.slice(0, 20)}
                        </text>
                        <text x={7} y={55} fontFamily="var(--font-mono)" fontSize="8.8" fill="var(--ink-secondary)">
                          auth: {s.requiredAuthority.slice(0, 18)}
                        </text>
                        <text x={7} y={70} fontFamily="var(--font-mono)" fontSize="8.8" fill="var(--ep-verified)">
                          min artifacts: {s.minEvidenceArtifacts}
                        </text>
                        <text x={7} y={84} fontFamily="var(--font-mono)" fontSize="8.5" fill={s.enforceSeparationOfDuties ? 'var(--ep-authority)' : 'var(--ink-tertiary)'}>
                          {s.enforceSeparationOfDuties ? 'SOD: ENFORCED' : 'SOD: STANDARD'}
                        </text>
                        {idx < editStages.length - 1 && (
                          <path
                            d="M 142 47 L 160 47 M 155 43 L 160 47 L 155 51"
                            stroke="var(--ink-tertiary)"
                            strokeWidth="1.2"
                            fill="none"
                          />
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>

              {validationRes && (
                <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--border-hairline)' }}>
                  <div className={`notice ${validationRes.valid ? 'verified' : 'breach'}`} style={{ marginBottom: 0 }}>
                    <div>
                      <strong>{validationRes.valid ? 'Validation Passed:' : 'Validation Blocked:'}</strong>{' '}
                      {validationRes.issues.length === 0
                        ? 'All constitutional invariants, transition links, and SoD gates verified.'
                        : validationRes.issues.map((i) => `[${i.severity.toUpperCase()}] ${i.message}`).join(' · ')}
                    </div>
                  </div>
                </div>
              )}

              {/* Live Stage Parameter Table */}
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Stage</th>
                    <th>Required Authority</th>
                    <th>Min SHA-256 Artifacts</th>
                    <th>SLA (Hours)</th>
                    <th>Separation of Duties</th>
                    <th>Escalation Target</th>
                  </tr>
                </thead>
                <tbody>
                  {editStages.map((s, idx) => (
                    <tr key={s.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{s.label}</div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>{s.id}</div>
                      </td>
                      <td className="mono" style={{ fontSize: 11 }}>{s.requiredAuthority}</td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          max={10}
                          className="input mono"
                          style={{ width: 70, padding: '4px 6px' }}
                          value={s.minEvidenceArtifacts}
                          onChange={(e) => updateStage(idx, { minEvidenceArtifacts: Number(e.target.value) })}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={12}
                          max={720}
                          className="input mono"
                          style={{ width: 78, padding: '4px 6px' }}
                          value={s.slaHours}
                          onChange={(e) => updateStage(idx, { slaHours: Number(e.target.value) })}
                        />
                      </td>
                      <td>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 11.5 }}>
                          <input
                            type="checkbox"
                            checked={s.enforceSeparationOfDuties}
                            onChange={(e) => updateStage(idx, { enforceSeparationOfDuties: e.target.checked })}
                          />
                          <span className="mono">{s.enforceSeparationOfDuties ? 'HARD_ENFORCE' : 'OFF'}</span>
                        </label>
                      </td>
                      <td style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{s.escalationTarget}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Interactive Dry-Run Simulator + Mandatory Evidence Checklist */}
            <div className="split-grid">
              <div className="section-block">
                <div className="section-head">
                  <span className="section-head-title">
                    <Play size={12} /> INTERACTIVE WORKFLOW DRY-RUN SIMULATOR
                  </span>
                </div>
                <div className="section-body">
                  <div className="field-group">
                    <label className="field-label">Simulate Acting Persona</label>
                    <select className="select" value={simActorId} onChange={(e) => setSimActorId(e.target.value)}>
                      {data.actors.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} — {a.role}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="split-grid">
                    <div className="field-group">
                      <label className="field-label">Supplied Evidence Artifacts</label>
                      <input
                        type="number"
                        min={0}
                        max={8}
                        className="input mono"
                        value={simArtifacts}
                        onChange={(e) => setSimArtifacts(Number(e.target.value))}
                      />
                    </div>
                    <div className="field-group">
                      <label className="field-label">SoD Stress Test</label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 7, fontSize: 12 }}>
                        <input
                          type="checkbox"
                          checked={simSameSubmitter}
                          onChange={(e) => setSimSameSubmitter(e.target.checked)}
                        />
                        Submitter == Verifier
                      </label>
                    </div>
                  </div>
                  <button
                    className="btn btn-authority"
                    onClick={async () => {
                      const res = await api.simulateWorkflow({
                        workflowId: selectedWf.id,
                        testActorId: simActorId,
                        artifactCount: simArtifacts,
                        sameSubmitterAsVerifier: simSameSubmitter,
                      });
                      setSimResult(res);
                    }}
                  >
                    <Play size={12} /> Run Simulation Against {selectedWf.code}@{selectedWf.version}
                  </button>

                  {simResult && (
                    <div style={{ marginTop: 12, borderTop: '1px solid var(--border-hairline)', paddingTop: 10 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>{simResult.summary}</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        {simResult.steps.map((st: any) => (
                          <div
                            key={st.stageId}
                            style={{
                              padding: '7px 9px',
                              border: `1px solid ${st.passed ? 'var(--ep-verified-border)' : 'var(--ep-breach-border)'}`,
                              background: st.passed ? 'var(--ep-verified-bg)' : 'var(--ep-breach-bg)',
                              fontSize: 11.5,
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <strong>{st.stageLabel}</strong>
                              <span className="mono" style={{ fontSize: 10, fontWeight: 600 }}>
                                {st.passed ? (
                                  <><CheckCircle2 size={11} style={{ verticalAlign: -1 }} /> PASS</>
                                ) : (
                                  <><XCircle size={11} style={{ verticalAlign: -1 }} /> BLOCKED</>
                                )}
                              </span>
                            </div>
                            {st.reasons.length > 0 && (
                              <div style={{ marginTop: 3, color: 'var(--ep-breach)' }}>{st.reasons.join(' · ')}</div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="section-block">
                <div className="section-head">
                  <span className="section-head-title">MANDATORY EVIDENCE STANDARD CHECKLIST</span>
                </div>
                <div className="section-body">
                  <p style={{ margin: '0 0 8px', fontSize: 12, color: 'var(--ink-secondary)' }}>
                    Every newly constituted Undertaking under this workflow automatically inherits these acceptance standards:
                  </p>
                  <textarea
                    className="textarea mono"
                    style={{ minHeight: 165 }}
                    value={editChecklist}
                    onChange={(e) => setEditChecklist(e.target.value)}
                  />
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  if (studioTab === 'packs') {
    const packs = [
      {
        id: 'pack/facilities-maintenance',
        title: 'Institutional Facilities & Maintenance',
        status: 'ACTIVE COMMERCIAL WEDGE',
        tone: 'verified' as const,
        workflows: data.workflows.filter((w) => w.domainPackId === 'pack/facilities-maintenance'),
        undertakings: data.undertakings.filter((u) => u.domainPackId === 'pack/facilities-maintenance').length,
        description:
          'Multi-institution county/school facilities lifecycle: structural intake, explainable prioritisation, crane/crew encumbrance scheduling, offline field logging, independent ISO/IEC 17020 verification, IFMIS reconciliation, and asset memory.',
      },
      {
        id: 'pack/agricultural-cooperative',
        title: 'Agricultural Cooperative Production & Aggregation',
        status: 'PUBLISHED BLUEPRINT',
        tone: 'authority' as const,
        workflows: data.workflows.filter((w) => w.domainPackId === 'pack/agricultural-cooperative'),
        undertakings: data.undertakings.filter((u) => u.domainPackId === 'pack/agricultural-cooperative').length,
        description:
          'Connects smallholder plots, shared drying pads, moisture assurance certificates (<=13.5%), weighbridge lot attribution, and transparent cooperative proceeds distribution over the exact same permanent ontology.',
      },
      {
        id: 'pack/county-public-works',
        title: 'County Capital Public Works & Staged Escrow',
        status: 'DRAFT PACK',
        tone: 'contested' as const,
        workflows: data.workflows.filter((w) => w.domainPackId === 'pack/county-public-works'),
        undertakings: 0,
        description:
          'Multi-tranche civil engineering undertakings with BoQ milestone verification, NEMA ESIA evidence gates, and multi-agency retention release controls.',
      },
    ];

    return (
      <div className="canvas-scroll">
        <div style={{ paddingBottom: 14, borderBottom: '1px solid var(--border-hairline)', marginBottom: 16 }}>
          <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)', marginBottom: 4 }}>
            STUDIO · HOT-LOADABLE DOMAIN PACKS
          </div>
          <h1 className="constitutional-title">Governed Domain Packs (One Permanent Ontology)</h1>
          <p style={{ margin: '5px 0 0', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
            Domain packs extend vocabulary, workflows, authority policies, and evidence standards without ever creating separate disconnected databases.
          </p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {packs.map((p) => (
            <div key={p.id} className="section-block" style={{ marginBottom: 0 }}>
              <div className="section-head">
                <span className="section-head-title">
                  <Layers size={12} /> {p.id}
                </span>
                <EpistemicPill label={p.status} tone={p.tone} />
              </div>
              <div className="section-body">
                <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 4 }}>{p.title}</div>
                <p style={{ margin: '0 0 10px', color: 'var(--ink-secondary)', fontSize: 12.5 }}>{p.description}</p>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="mono" style={{ fontSize: 11 }}>Active Undertakings: {p.undertakings}</span>
                  {p.workflows.map((w) => (
                    <span key={w.id} className="ep-pill neutral" style={{ fontSize: 10 }}>
                      {w.code}@{w.version} ({w.status})
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* PHASE 5: PRODUCTION CELL FOUNDRY TEMPLATES & MISSING-SKILL TRAINING WORKFLOWS */}
        <div className="section-block" style={{ marginTop: 18 }}>
          <div className="section-head">
            <span className="section-head-title">
              <Cpu size={12} /> PRODUCTION CELL FOUNDRY · AUTO-GENERATED TRAINING &amp; APPRENTICESHIP WORKFLOWS
            </span>
            <span className="mono" style={{ fontSize: 10, color: 'var(--ep-verified)' }}>
              JOBS ENGINE → STUDIO CAPABILITY COMPILER
            </span>
          </div>
          <div className="section-body">
            <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              Whenever the Productive Possibility Engine identifies a role marked <span className="mono">training_required</span>{' '}
              inside a Production Cell, Studio automatically publishes a governed apprenticeship &amp; competency verification workflow so local capability accumulates permanently.
            </p>
            <table className="ledger-table">
              <thead>
                <tr>
                  <th style={{ width: 220 }}>Studio Training Workflow</th>
                  <th>Role &amp; Production Context</th>
                  <th style={{ width: 110, textAlign: 'right' }}>Headcount</th>
                  <th style={{ width: 120, textAlign: 'right' }}>Apprentices</th>
                  <th style={{ width: 130 }}>Verification Gate</th>
                </tr>
              </thead>
              <tbody>
                {data.ppe.signals
                  .flatMap((sig) =>
                    sig.jobsBlueprint
                      .filter((r) => Boolean(r.studioTrainingModule))
                      .map((r) => ({ ...r, signalCode: sig.code, signalTitle: sig.title }))
                  )
                  .map((item) => (
                    <tr key={`${item.signalCode}-${item.id}`}>
                      <td className="code-id" style={{ color: 'var(--ep-provisional)' }}>
                        {item.studioTrainingModule}
                      </td>
                      <td>
                        <strong>{item.title}</strong>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-tertiary)' }}>
                          {item.signalCode} · {item.signalTitle}
                        </div>
                      </td>
                      <td className="mono" style={{ textAlign: 'right' }}>
                        {item.headcount}
                      </td>
                      <td className="mono" style={{ textAlign: 'right', color: 'var(--ep-verified)' }}>
                        +{item.apprenticeshipSlots}
                      </td>
                      <td>
                        <EpistemicPill label="EAQA / TVET SEAL" tone="verified" dot={false} />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // Ontology / Authority / AI & Connectors Disciplines
  const filteredExts = data.studioExtensions.filter((e) => {
    if (studioTab === 'ontology') return e.kind === 'ontology_field' || e.kind === 'form_schema' || e.kind === 'evidence_standard';
    if (studioTab === 'authority') return e.kind === 'authority_rule';
    return e.kind === 'connector' || e.kind === 'ai_policy';
  });

  const heading =
    studioTab === 'ontology'
      ? 'Ontology Extensions, Role-Scoped Forms & Evidence Standards'
      : studioTab === 'authority'
      ? 'Authority Matrices & Separation of Duties Governance'
      : 'External Connectors & Four-Tier AI Governance Charter';

  return (
    <div className="canvas-scroll">
      <div style={{ paddingBottom: 14, borderBottom: '1px solid var(--border-hairline)', marginBottom: 16 }}>
        <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)', marginBottom: 4 }}>
          STUDIO · DECLARATIVE GOVERNANCE COMPILER
        </div>
        <h1 className="constitutional-title">{heading}</h1>
      </div>

      {filteredExts.map((ext) => (
        <div key={ext.id} className="section-block">
          <div className="section-head">
            <span className="section-head-title">
              {ext.kind === 'authority_rule' ? <Shield size={12} /> : ext.kind === 'ai_policy' ? <Cpu size={12} /> : <Sliders size={12} />}
              {ext.id} · {ext.kind.replace(/_/g, ' ')}
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <EpistemicPill label={`v${ext.version}`} tone="authority" dot={false} />
              <EpistemicPill label={ext.status} />
            </div>
          </div>
          <div className="section-body">
            <div style={{ fontWeight: 600, marginBottom: 8 }}>{ext.name}</div>
            <pre
              className="mono"
              style={{
                margin: 0,
                padding: 12,
                background: 'var(--bg-canvas)',
                border: '1px solid var(--border-hairline)',
                fontSize: 11.5,
                overflowX: 'auto',
                lineHeight: 1.5,
              }}
            >
              {JSON.stringify(ext.config, null, 2)}
            </pre>
          </div>
        </div>
      ))}
    </div>
  );
}
