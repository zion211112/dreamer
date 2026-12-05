import { useEffect, useState } from 'react';
import { GitBranch, Play, Rocket, Save } from './icons';
import type {
  BootstrapPayload,
  StudioExtension,
  WorkflowDefinition,
  WorkflowStageDef,
} from '../../shared/types';
import { api } from '../api';
import { EpistemicPill } from './EpistemicUI';
import { Chip, Empty, Section, Surface } from '../operate/ui';
import {
  FieldList,
  RuleBoard,
  SpecSheet,
  TierLadder,
  type AiTiers,
  type SchemaField,
  type SodRule,
} from './GovernancePanels';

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

  // A Save button that never changes invites a second draft of an unchanged
  // workflow. Publish is the only action when nothing has been edited.
  const dirty = selectedWf
    ? JSON.stringify(editStages) !== JSON.stringify(selectedWf.stages) ||
      editChecklist !== selectedWf.mandatoryEvidenceChecklist.join('\n')
    : false;

  if (studioTab === 'workflows') {
    return (
      <div className="canvas-scroll op-canvas">
        <Surface
          wide
          eyebrow={<span>{data.currentInstitution.name}</span>}
          title={selectedWf?.name ?? 'Versioned workflow state machines'}
          lead={
            <>
              A workflow is a typed state machine: it fixes the stages, the authority each stage
              needs, and the evidence a claim must carry. A published release governs newly
              constituted undertakings; undertakings already bound keep the version they were
              constituted under.
            </>
          }
          aside={
            selectedWf ? (
              <>
                <span className="op-aside-line">
                  {editStages.length} stages · {selectedWf.mandatoryEvidenceChecklist.length} evidence items
                </span>
              </>
            ) : null
          }
        >

        {selectedWf && (
          <>
            <Section
              title="Stage machine"
              meta={`${selectedWf.code}@${selectedWf.version} · ${editStages.length} stages`}
              action={
                <div className="op-section-tail">
                  <Chip
                    label={selectedWf.status}
                    tone={selectedWf.status === 'draft' ? 'contested' : 'verified'}
                  />
                  <button
                    className="op-btn"
                    disabled={
                      !data.currentActor.permissions.includes('studio_author') ||
                      (selectedWf.status === 'draft' && !dirty)
                    }
                    title={
                      selectedWf.status === 'draft' && !dirty
                        ? 'No changes to save'
                        : undefined
                    }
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
                    className="op-btn"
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
                      className="op-btn"
                      data-variant="primary"
                      disabled={!data.currentActor.permissions.includes('studio_publish')}
                      onClick={() =>
                        onExecuteCommand('studio_publish_workflow', { workflowId: selectedWf.id })
                      }
                    >
                      <Rocket size={11} /> Publish to Operate
                    </button>
                  )}
                </div>
              }
            >

              <ol className="op-stages">
                {editStages.map((s) => (
                  <li className="op-stage" data-sod={s.enforceSeparationOfDuties} key={s.id}>
                    <span className="op-stage-code">
                      Phase 0{s.phase} · {s.slaHours}h SLA
                    </span>
                    <span className="op-stage-name">{s.label}</span>
                    <span className="op-stage-meta" title={s.requiredAuthority}>
                      {s.requiredAuthority}
                    </span>
                    <span className="op-stage-meta">{s.minEvidenceArtifacts} min artifacts</span>
                    <span className="op-stage-sod">
                      {s.enforceSeparationOfDuties ? "SoD enforced" : "No SoD gate"}
                    </span>
                  </li>
                ))}
              </ol>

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

              <div className="op-ledger-wrap" role="region" aria-label="Stage parameters, scrollable" tabIndex={0}>
                <table className="op-ledger op-ledger--stage">
                  <caption className="sr-only">Editable stage parameters</caption>
                  <colgroup>
                    <col style={{ width: 210 }} />
                    <col style={{ width: 176 }} />
                    <col style={{ width: 124 }} />
                    <col style={{ width: 96 }} />
                    <col style={{ width: 132 }} />
                    <col />
                  </colgroup>
                  <thead>
                  <tr>
                    <th>Stage</th>
                    <th>Required Authority</th>
                    <th>Artifacts</th>
                    <th>SLA (h)</th>
                    <th>SoD</th>
                    <th>Escalation Target</th>
                  </tr>
                </thead>
                <tbody>
                  {editStages.map((s, idx) => (
                    <tr key={s.id}>
                      <td data-label="Stage">
                        <div style={{ fontWeight: 600 }}>{s.label}</div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>{s.id}</div>
                      </td>
                      <td className="mono" data-label="Authority" style={{ fontSize: 11 }}>
                        {s.requiredAuthority}
                      </td>
                      <td data-label="Artifacts">
                        <input
                          type="number"
                          min={0}
                          max={10}
                          className="input mono"
                          aria-label={`Minimum evidence artifacts for ${s.label}`}
                          style={{ width: 64 }}
                          value={s.minEvidenceArtifacts}
                          onChange={(e) => updateStage(idx, { minEvidenceArtifacts: Number(e.currentTarget.value) })}
                        />
                      </td>
                      <td data-label="SLA (hours)">
                        <input
                          type="number"
                          min={12}
                          max={720}
                          className="input mono"
                          aria-label={`Service-level target in hours for ${s.label}`}
                          style={{ width: 72 }}
                          value={s.slaHours}
                          onChange={(e) => updateStage(idx, { slaHours: Number(e.currentTarget.value) })}
                        />
                      </td>
                      <td data-label="SoD gate">
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 11.5 }}>
                          <input
                            type="checkbox"
                            checked={s.enforceSeparationOfDuties}
                            onChange={(e) => updateStage(idx, { enforceSeparationOfDuties: e.currentTarget.checked })}
                          />
                          <span className="mono">{s.enforceSeparationOfDuties ? 'HARD_ENFORCE' : 'OFF'}</span>
                        </label>
                      </td>
                      <td data-label="Escalation" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                        {s.escalationTarget}
                      </td>
                    </tr>
                  ))}
                  </tbody>
                </table>
              </div>
            </Section>

            {/* Dry-run simulator and the evidence standard it enforces */}
            <div className="split-grid">
              <Section
                title="Dry-run simulator"
                meta={`${selectedWf.code}@${selectedWf.version}`}
              >
                <div className="op-field">
                  <span>Acting persona</span>
                  <select
                    className="op-input"
                    value={simActorId}
                    onChange={(e) => setSimActorId(e.currentTarget.value)}
                  >
                    {data.actors.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} — {a.role}
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 14 }}>
                  <div className="op-field">
                    <span>Evidence artifacts</span>
                    <input
                      className="op-input mono"
                      type="number"
                      min={0}
                      max={8}
                      value={simArtifacts}
                      onChange={(e) => setSimArtifacts(Number(e.currentTarget.value))}
                    />
                  </div>
                  <div className="op-field">
                    <span>SoD stress test</span>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, paddingTop: 9 }}>
                      <input
                        type="checkbox"
                        checked={simSameSubmitter}
                        onChange={(e) => setSimSameSubmitter(e.currentTarget.checked)}
                      />
                      Submitter is verifier
                    </label>
                  </div>
                </div>

                <button
                  className="op-btn"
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
                  <Play size={11} /> Run against {selectedWf.code}@{selectedWf.version}
                </button>

                {simResult && (
                  <>
                    <p className="op-note">{simResult.summary}</p>
                    <ul className="op-sim">
                      {simResult.steps.map((st: any) => (
                        <li key={st.stageId} data-passed={st.passed}>
                          <span className="op-sim-stage">{st.stageLabel}</span>
                          <Chip tone={st.passed ? 'verified' : 'breach'} label={st.passed ? 'Pass' : 'Blocked'} />
                          {st.reasons.length > 0 && (
                            <span className="op-sim-reason">{st.reasons.join(' · ')}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </Section>

              <Section title="Evidence standard" meta="inherited by new undertakings">
                <p className="op-note" style={{ marginTop: 0 }}>
                  Every undertaking started under this workflow must satisfy these artifacts before
                  a claim can be verified.
                </p>
                <textarea
                  className="op-input op-textarea mono"
                  style={{ minHeight: 190 }}
                  aria-label="Mandatory evidence checklist"
                  value={editChecklist}
                  onChange={(e) => setEditChecklist(e.currentTarget.value)}
                />
              </Section>
            </div>
          </>
        )}
        </Surface>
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
      <div className="canvas-scroll op-canvas">
        <Surface
          wide
          eyebrow={<span>{data.currentInstitution.name}</span>}
          title="Governed domain packs"
          lead="A pack adds vocabulary, workflows, policies and evidence standards to one permanent ontology. Installing a pack extends the ontology under a named authority; it never forks it."
          aside={
            <span className="op-aside-line">
              {packs.length} packs · {packs.reduce((n, pack) => n + pack.workflows.length, 0)} workflows
            </span>
          }
        >
        {packs.map((p) => (
          <Section
            key={p.id}
            title={p.title}
            meta={`${p.id} · ${p.undertakings} active undertakings`}
            action={<EpistemicPill label={p.status} tone={p.tone} />}
          >
            <p className="op-note">{p.description}</p>
            <div className="op-actions">
              {p.workflows.map((w) => (
                <span key={w.id} className="op-token">
                  {w.code}@{w.version.replace(/-draft$/i, '')}
                  <span className="op-token-state" data-state={w.status}>
                    {w.status}
                  </span>
                </span>
              ))}
            </div>
          </Section>
        ))}

        <Section
          title="Production cell foundry"
          meta="Jobs engine → Studio capability compiler"
          action={<Chip tone="verified" plain label="Auto-published" />}
        >
            <p className="op-note">
              Whenever the Productive Possibility Engine identifies a role marked{' '}
              <span className="mono">training_required</span> inside a Production Cell, Studio
              publishes an apprenticeship and competency workflow.
            </p>
            <div className="op-ledger-wrap" role="region" aria-label="Foundry workflows, scrollable" tabIndex={0}>
            <table className="op-ledger op-ledger--foundry">
              <caption className="sr-only">Studio training workflows published from the Productive Possibility Engine</caption>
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
                      <td data-label="Workflow" className="code-id" style={{ color: 'var(--ep-provisional)' }}>
                        {item.studioTrainingModule}
                      </td>
                      <td data-label="Role">
                        <strong>{item.title}</strong>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-tertiary)' }}>
                          {item.signalCode} · {item.signalTitle}
                        </div>
                      </td>
                      <td data-label="Headcount" className="mono" style={{ textAlign: 'right' }}>
                        {item.headcount}
                      </td>
                      <td data-label="Apprentices" className="mono" style={{ textAlign: 'right', color: 'var(--ep-verified)' }}>
                        +{item.apprenticeshipSlots}
                      </td>
                      <td data-label="Verification Gate">
                        <EpistemicPill label="EAQA / TVET SEAL" tone="verified" dot={false} />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            </div>
        </Section>
      </Surface>
      </div>
    );
  }

  // Ontology / Authority / AI & Connectors disciplines.
  const filteredExts = data.studioExtensions.filter((e) => {
    if (studioTab === 'ontology') return e.kind === 'ontology_field' || e.kind === 'form_schema' || e.kind === 'evidence_standard';
    if (studioTab === 'authority') return e.kind === 'authority_rule';
    return e.kind === 'connector' || e.kind === 'ai_policy';
  });

  const tabCopy = {
    ontology: {
      title: 'Vocabulary, forms and evidence standards',
      lead: 'The ontology fixes what can be said, a form fixes what must be captured, and an evidence standard fixes what makes a claim durable. These are definitions rather than settings: changing one changes what the institution is able to prove.',
    },
    authority: {
      title: 'Who may decide, and who may not decide twice',
      lead: 'Each rule names a scope, an expression the kernel evaluates, and an enforcement mode. A hard block is not advice — the command is refused before it is written.',
    },
    ai_connectors: {
      title: 'Agent freedoms and external boundaries',
      lead: 'An agent is granted a tier, never a general permission. Connectors name which side owns each record so an external ledger is never quietly overwritten.',
    },
  }[studioTab];

  const renderDefinition = (ext: StudioExtension) => {
    switch (ext.kind) {
      case 'authority_rule': {
        const config = ext.config as { rules?: SodRule[] };
        return (
          <>
            <p className="op-note">
              Evaluated on every command in scope. A hard block refuses the command; it never
              warns and proceeds.
            </p>
            <RuleBoard rules={config.rules ?? []} />
          </>
        );
      }
      case 'ai_policy': {
        const config = ext.config as {
          agentId: string;
          tiers: AiTiers;
          canPromoteToVerified?: boolean;
        };
        return (
          <TierLadder
            agentId={config.agentId}
            tiers={config.tiers ?? {}}
            canPromote={Boolean(config.canPromoteToVerified)}
          />
        );
      }
      case 'connector': {
        const config = ext.config as {
          direction?: string;
          authoritativeOwner?: string;
          syncMode?: string;
          neverOverwriteExternalLedger?: boolean;
          endpoint?: string;
        };
        return (
          <SpecSheet
            rows={[
              { label: 'Direction', value: config.direction ?? 'Not stated' },
              { label: 'Authoritative owner', value: config.authoritativeOwner ?? 'Not stated' },
              { label: 'Sync mode', value: config.syncMode ?? 'Not stated' },
              { label: 'Endpoint', value: config.endpoint ?? 'Not stated', mono: true },
              {
                label: 'External ledger',
                value: config.neverOverwriteExternalLedger
                  ? 'Read-only from here — the external ledger stays authoritative'
                  : 'Writable from this side',
              },
            ]}
          />
        );
      }
      case 'evidence_standard': {
        const config = ext.config as {
          requiredArtifacts?: number;
          cryptographicDigest?: string;
          attestationFormat?: string;
          requirePhysicalCorroborationForHighRisk?: boolean;
        };
        return (
          <SpecSheet
            rows={[
              { label: 'Required artifacts', value: `${config.requiredArtifacts ?? 0} per claim` },
              {
                label: 'Digest',
                value: config.cryptographicDigest?.replace(/_/g, ' ') ?? 'Not stated',
                mono: true,
              },
              {
                label: 'Attestation',
                value: config.attestationFormat?.replace(/_/g, ' ') ?? 'Not stated',
              },
              {
                label: 'High-risk claims',
                value: config.requirePhysicalCorroborationForHighRisk
                  ? 'Physical corroboration required'
                  : 'Documentary evidence is sufficient',
              },
            ]}
          />
        );
      }
      case 'form_schema': {
        const config = ext.config as {
          targetRole?: string;
          offlineCapable?: boolean;
          autoHashAttachments?: boolean | string;
          fields?: SchemaField[];
        };
        return (
          <>
            <SpecSheet
              rows={[
                { label: 'Target role', value: config.targetRole ?? 'Any actor in scope' },
                {
                  label: 'Offline capture',
                  value: config.offlineCapable ? 'Supported — entries queue locally' : 'Requires a connection',
                },
                {
                  label: 'Attachments',
                  value:
                    typeof config.autoHashAttachments === 'string'
                      ? config.autoHashAttachments + ' on capture'
                      : config.autoHashAttachments
                      ? 'Hashed on capture'
                      : 'Hashed on submit',
                },
              ]}
            />
            <FieldList fields={config.fields ?? []} />
          </>
        );
      }
      case 'ontology_field': {
        const config = ext.config as { targetEntity?: string; fields?: SchemaField[] };
        return (
          <>
            <SpecSheet
              rows={[
                {
                  label: 'Target entity',
                  value: <span className="mono">{config.targetEntity ?? 'Not stated'}</span>,
                },
              ]}
            />
            <FieldList fields={config.fields ?? []} />
          </>
        );
      }
      default:
        return <p className="op-note">This definition kind has no structured view yet.</p>;
    }
  };

  return (
    <div className="canvas-scroll op-canvas">
      <Surface
        wide
        eyebrow={<span>{data.currentInstitution.name}</span>}
        title={tabCopy.title}
        lead={tabCopy.lead}
        aside={
            <span className="op-aside-line">
              {filteredExts.length} {filteredExts.length === 1 ? 'definition' : 'definitions'} in force
            </span>
          }
      >
        {filteredExts.length === 0 ? (
          <Empty
            title="No definitions in this discipline yet."
            hint="Published definitions appear here with the enforcement the kernel applies to them."
          />
        ) : (
          filteredExts.map((ext) => (
            <Section
              key={ext.id}
              title={ext.name}
              meta={`${ext.id} · ${ext.kind.replace(/_/g, ' ')}`}
              action={
                <>
                  <Chip tone="authority" plain label={`v${ext.version}`} />
                  <Chip label={ext.status} />
                </>
              }
            >
              {renderDefinition(ext)}
            </Section>
          ))
        )}
      </Surface>
    </div>
  );
}
