import { useMemo, useState } from 'react';
import type { BootstrapPayload, WorkflowDefinition } from '../../shared/types';
import { api } from '../api';
import { Chip, Empty, Loading, Section, Tabs } from '../operate/ui';
import { toneForState } from './EpistemicUI';
import { Check, Play, ShieldCheck } from './icons';
import '../styles/studio.css';

/* ==========================================================================
   STUDIO — the authoring surface over the kernel's own workflow model.

   A workflow here is not a drawing. It is the stage machine the engine
   actually runs: stages with the authority and evidence each one demands,
   transitions named by the command that fires them, and a mandatory evidence
   checklist the kernel refuses to let a claim skip. Studio reads those
   definitions, assays them before anyone depends on them, and shows the
   domain packs that specialise them.

   Nothing in this module forks the truth. It writes through the same governed
   command bus as every other surface, and the kernel decides whether the
   reader holds studio_author or studio_publish.
   ========================================================================== */

type StudioTab = 'workflows' | 'packs' | 'assay';

export function StudioSurface({
  data,
  notify,
}: {
  data: BootstrapPayload;
  notify: (message: string, tone?: 'ok' | 'error') => void;
}) {
  const [tab, setTab] = useState<StudioTab>('workflows');
  const [selectedId, setSelectedId] = useState<string | null>(data.workflows[0]?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [assay, setAssay] = useState<AssayResult | null>(null);

  const workflows = data.workflows;
  const selected = useMemo(
    () => workflows.find((workflow) => workflow.id === selectedId) ?? workflows[0] ?? null,
    [workflows, selectedId]
  );

  const holds = (permission: string) => data.currentActor.permissions.includes(permission);

  async function runAssay(workflow: WorkflowDefinition) {
    setBusy(true);
    try {
      const validation = await api.validateWorkflow({
        stages: workflow.stages,
        transitions: workflow.transitions,
        mandatoryEvidenceChecklist: workflow.mandatoryEvidenceChecklist,
      });
      const simulation = await api.simulateWorkflow({
        workflowId: workflow.id,
        testActorId: data.currentActor.id,
        artifactCount: workflow.stages.reduce((max, stage) => Math.max(max, stage.minEvidenceArtifacts), 1),
        sameSubmitterAsVerifier: true,
      });
      setAssay({ workflow, validation, simulation });
      setTab('assay');
      notify(`Assayed ${workflow.code}. ${validation.issues.length} issue(s) surfaced.`, 'ok');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'The assay could not be run.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="studio">
      <header className="studio-head">
        <p className="studio-eyebrow">Studio · Authoring</p>
        <h1 className="studio-title">Studio</h1>
        <p className="studio-lead">
          The stage machines the engine runs, the domain packs that specialise them, and the assay that
          checks a workflow before anyone depends on it.
        </p>
      </header>

      <Tabs
        label="Studio view"
        value={tab}
        tabs={[
          { value: 'workflows', label: 'Workflows', count: workflows.length },
          { value: 'packs', label: 'Domain packs', count: data.studioExtensions.length },
          { value: 'assay', label: 'Assay' },
        ]}
        onChange={setTab}
      />

      {tab === 'workflows' ? (
        <WorkflowsPanel
          workflows={workflows}
          selected={selected}
          onSelect={setSelectedId}
          onAssay={runAssay}
          busy={busy}
          canAuthor={holds('studio_author')}
          canPublish={holds('studio_publish')}
        />
      ) : null}

      {tab === 'packs' ? <PacksPanel extensions={data.studioExtensions} /> : null}

      {tab === 'assay' ? (
        assay ? (
          <AssayPanel result={assay} />
        ) : (
          <Empty
            title="No assay run yet"
            hint="Choose a workflow and run the assay. It validates the stage machine and simulates a submitter who is also the verifier, which the kernel is required to refuse."
          />
        )
      ) : null}
    </div>
  );
}

interface AssayResult {
  workflow: WorkflowDefinition;
  validation: { valid: boolean; issues: Array<{ severity: 'error' | 'warning'; message: string }> };
  simulation: {
    workflowId: string;
    workflowVersion: string;
    testedActor: string;
    testedRole: string;
    summary: string;
    steps: Array<{
      stageId: string;
      stageLabel: string;
      passed: boolean;
      slaHours: number;
      requiredAuthority: string;
      reasons: string[];
    }>;
  };
}

/* -- Workflows -------------------------------------------------------------- */

function WorkflowsPanel({
  workflows,
  selected,
  onSelect,
  onAssay,
  busy,
  canAuthor,
  canPublish,
}: {
  workflows: WorkflowDefinition[];
  selected: WorkflowDefinition | null;
  onSelect: (id: string) => void;
  onAssay: (workflow: WorkflowDefinition) => void;
  busy: boolean;
  canAuthor: boolean;
  canPublish: boolean;
}) {
  if (workflows.length === 0) {
    return (
      <Empty
        title="No workflow definitions"
        hint="A workflow is the stage machine the engine runs. Until one is published, undertakings cannot move between stages."
      />
    );
  }

  return (
    <div className="studio-workflows">
      <ul className="studio-wf-list" aria-label="Workflow definitions">
        {workflows.map((workflow) => (
          <li key={workflow.id}>
            <button
              type="button"
              className={`studio-wf-item${workflow.id === selected?.id ? ' is-active' : ''}`}
              onClick={() => onSelect(workflow.id)}
              aria-current={workflow.id === selected?.id}
            >
              <span className="studio-wf-name">{workflow.name}</span>
              <span className="studio-wf-code mono">
                {workflow.code} · v{workflow.version}
              </span>
              <Chip label={workflow.status} tone={toneForState(workflow.status)} plain />
            </button>
          </li>
        ))}
      </ul>

      {selected ? (
        <div className="studio-wf-detail">
          <Section
            title={selected.name}
            meta={`${selected.stages.length} stages · ${selected.transitions.length} transitions · ${selected.domainPackId}`}
            action={
              <button type="button" className="op-btn" data-variant="quiet" onClick={() => onAssay(selected)} disabled={busy}>
                <Play size={12} aria-hidden="true" />
                Run assay
              </button>
            }
          >
            <dl className="studio-wf-meta">
              <div>
                <dt>Status</dt>
                <dd>{selected.status}</dd>
              </div>
              <div>
                <dt>Version</dt>
                <dd>{selected.version}</dd>
              </div>
              <div>
                <dt>Domain pack</dt>
                <dd>{selected.domainPackId}</dd>
              </div>
              <div>
                <dt>Published</dt>
                <dd>{selected.publishedAt ?? 'Not published'}</dd>
              </div>
              <div>
                <dt>Authorship</dt>
                <dd>
                  {canAuthor ? 'You hold studio_author' : 'studio_author not held'}
                  {canPublish ? ' · studio_publish held' : ''}
                </dd>
              </div>
            </dl>
          </Section>

          <Section title="Stages" meta="What each stage demands before the engine will move past it">
            <table className="studio-table">
              <thead>
                <tr>
                  <th>Stage</th>
                  <th>Phase</th>
                  <th>Required authority</th>
                  <th>Min evidence</th>
                  <th>SLA</th>
                  <th>Separation</th>
                  <th>Reopenable</th>
                </tr>
              </thead>
              <tbody>
                {selected.stages.map((stage) => (
                  <tr key={stage.id}>
                    <th scope="row">
                      {stage.label}
                      <span className="studio-cell-sub mono">{stage.id}</span>
                    </th>
                    <td>{stage.phase}</td>
                    <td>{stage.requiredAuthority}</td>
                    <td>{stage.minEvidenceArtifacts}</td>
                    <td>{stage.slaHours}h</td>
                    <td>{stage.enforceSeparationOfDuties ? <Check size={13} aria-hidden="true" /> : '—'}</td>
                    <td>{stage.reopenable ? 'Yes' : 'No'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>

          <Section title="Transitions" meta="The command that fires each move, and the guard it must pass">
            <table className="studio-table">
              <thead>
                <tr>
                  <th>From</th>
                  <th>To</th>
                  <th>Command</th>
                  <th>Required permission</th>
                  <th>Guard</th>
                </tr>
              </thead>
              <tbody>
                {selected.transitions.map((transition) => (
                  <tr key={transition.id}>
                    <td>{transition.from}</td>
                    <td>{transition.to}</td>
                    <td>
                      <span className="studio-mono-cell mono">{transition.command}</span>
                    </td>
                    <td>{transition.requiredPermission}</td>
                    <td className="studio-guard">{transition.guardExpression}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>

          <Section title="Mandatory evidence" meta="The kernel refuses a claim that skips any of these">
            <ul className="studio-evidence">
              {selected.mandatoryEvidenceChecklist.map((item) => (
                <li key={item}>
                  <ShieldCheck size={13} aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
          </Section>
        </div>
      ) : null}
    </div>
  );
}

/* -- Domain packs ----------------------------------------------------------- */

const PACK_LABEL: Record<string, string> = {
  ontology_field: 'Ontology fields',
  authority_rule: 'Authority rules',
  form_schema: 'Form schemas',
  evidence_standard: 'Evidence standards',
  connector: 'Connectors',
  ai_policy: 'AI policy',
};

function PacksPanel({ extensions }: { extensions: BootstrapPayload['studioExtensions'] }) {
  const grouped = useMemo(() => {
    const map = new Map<string, typeof extensions>();
    for (const extension of extensions) {
      const list = map.get(extension.kind) ?? [];
      list.push(extension);
      map.set(extension.kind, list);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [extensions]);

  if (extensions.length === 0) {
    return (
      <Empty
        title="No domain packs published"
        hint="A domain pack specialises the shared kernel for one bounded context without redefining person, authority, evidence or settlement."
      />
    );
  }

  return (
    <>
      {grouped.map(([kind, items]) => (
        <Section key={kind} title={PACK_LABEL[kind] ?? kind} meta={`${items.length} pack(s)`}>
          <ul className="studio-packs">
            {items.map((extension) => (
              <li key={extension.id}>
                <span className="studio-pack-name">{extension.name}</span>
                <span className="studio-pack-meta mono">
                  {extension.domainPackId} · v{extension.version}
                </span>
                <Chip label={extension.status} tone={toneForState(extension.status)} plain />
                <span className="studio-pack-config mono">
                  {Object.keys(extension.config ?? {}).length} configuration key(s)
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </>
  );
}

/* -- Assay ------------------------------------------------------------------ */

function AssayPanel({ result }: { result: AssayResult }) {
  const { workflow, validation, simulation } = result;
  const errors = validation.issues.filter((issue) => issue.severity === 'error');
  const warnings = validation.issues.filter((issue) => issue.severity === 'warning');

  return (
    <>
      <Section
        title={`Assay — ${workflow.name}`}
        meta={`${workflow.code} v${workflow.version}`}
        action={
          <Chip
            label={validation.valid ? 'Valid' : errors.length > 0 ? 'Errors' : 'Warnings'}
            tone={validation.valid ? 'verified' : errors.length > 0 ? 'breach' : 'contested'}
          />
        }
      >
        {validation.issues.length === 0 ? (
          <p className="studio-assay-clean">
            <Check size={13} aria-hidden="true" />
            No issues. The stage machine is internally consistent.
          </p>
        ) : (
          <ul className="studio-issues">
            {[...errors, ...warnings].map((issue, index) => (
              <li key={`${issue.message}-${index}`} data-severity={issue.severity}>
                <span className="studio-issue-severity mono">{issue.severity}</span>
                {issue.message}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="Separation-of-duties simulation"
        meta={`${simulation.testedRole} · ${simulation.workflowVersion}`}
      >
        <p className="studio-sim-summary">{simulation.summary}</p>
        <table className="studio-table">
          <thead>
            <tr>
              <th>Stage</th>
              <th>Result</th>
              <th>Required authority</th>
              <th>SLA</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            {simulation.steps.map((step) => (
              <tr key={step.stageId} data-passed={step.passed}>
                <th scope="row">
                  {step.stageLabel}
                  <span className="studio-cell-sub mono">{step.stageId}</span>
                </th>
                <td>
                  <Chip label={step.passed ? 'Passed' : 'Refused'} tone={step.passed ? 'verified' : 'breach'} plain />
                </td>
                <td>{step.requiredAuthority}</td>
                <td>{step.slaHours}h</td>
                <td className="studio-guard">{step.reasons.join(' · ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="studio-sim-note">
          The simulation runs a submitter who is also the verifier. A stage that passes this test is a
          stage with no separation of duties, and the engine is required to refuse it.
        </p>
      </Section>
    </>
  );
}