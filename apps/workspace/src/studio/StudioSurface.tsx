import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BootstrapPayload,
  StudioExtension,
  WorkflowDefinition,
  WorkflowStageDef,
  WorkflowTransitionDef,
  WorkflowDiagnostic,
} from '../../shared/types';
import { api } from '../api';
import { Chip, Empty } from '../operate/ui';
import { toneForState } from '../components/EpistemicUI';
import {
  Activity,
  AlertTriangle,
  Check,
  Download,
  GitBranch,
  LayoutGrid,
  Minus,
  Play,
  Plus,
  Save,
  ShieldCheck,
  Table2,
  Trash2,
  X,
} from '../components/icons';
import { StageCanvas, defaultPositions, worldSize, type CanvasSelection, type Point } from './StageCanvas';
import '../styles/workflow-studio.css';

/* ==========================================================================
   STUDIO — the workflow compiler.

   The canvas edits the same stage machine the engine runs: authority, evidence,
   SLA and separation of duties per stage; transitions named by command. Edits
   stay local until they are saved through studio_save_draft, validated against
   the kernel's own rules, simulated with a real actor, and published through
   studio_publish_workflow. Nothing here invents a second truth.
   ========================================================================== */

type StudioView = 'machine' | 'ledger' | 'observe' | 'release' | 'packs';
type ConsoleTab = 'issues' | 'assay' | 'log';
type Busy = 'validate' | 'assay' | 'save' | 'publish' | null;

interface DraftState {
  workflowId: string;
  code: string;
  name: string;
  version: string;
  status: WorkflowDefinition['status'];
  domainPackId: string;
  createdBy: string;
  publishedAt: string | null;
  stages: WorkflowStageDef[];
  transitions: WorkflowTransitionDef[];
  checklist: string[];
}

interface ValidationResult {
  valid: boolean;
  issues: WorkflowDiagnostic[];
}

interface SimulationResult {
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
    minEvidence: number;
    enforceSod: boolean;
    reasons: string[];
  }>;
}

/** The assay's scenario conditions. Every dimension is explicit and the run
    is a total function of them: same workflow + same scenario = same verdict. */
interface AssayScenarioDraft {
  artifactCount: number;
  sameSubmitterAsVerifier: boolean;
  guardHolds: boolean;
  slaWithinLimit: boolean;
  resourceFree: boolean;
}

/** Named presets the kernel already understands. A preset is data, not code: */
const ASSAY_PRESETS: Array<{ key: string; label: string; note: string; draft: AssayScenarioDraft }> = [
  { key: 'valid', label: 'Valid completion', note: 'A well-credentialed verifier brings the required evidence and the guard holds.', draft: { artifactCount: 4, sameSubmitterAsVerifier: false, guardHolds: true, slaWithinLimit: true, resourceFree: true } },
  { key: 'missing-evidence', label: 'Missing evidence', note: 'The verifier has authority but brings fewer artifacts than the stage requires.', draft: { artifactCount: 0, sameSubmitterAsVerifier: false, guardHolds: true, slaWithinLimit: true, resourceFree: true } },
  { key: 'sod-violation', label: 'Separation-of-duties violation', note: 'The submitter also verifies. A stage that enforces SOD must refuse this.', draft: { artifactCount: 4, sameSubmitterAsVerifier: true, guardHolds: true, slaWithinLimit: true, resourceFree: true } },
  { key: 'invalid-authority', label: 'Invalid authority', note: 'The actor holds no authority the workflow grants, so every gate refuses them.', draft: { artifactCount: 4, sameSubmitterAsVerifier: false, guardHolds: true, slaWithinLimit: true, resourceFree: true } },
  { key: 'blocked-transition', label: 'Blocked transition', note: 'The guard does not hold: the transition condition is false and the wire stays closed.', draft: { artifactCount: 4, sameSubmitterAsVerifier: false, guardHolds: false, slaWithinLimit: true, resourceFree: true } },
  { key: 'sla-breach', label: 'SLA breach', note: 'The scenario clock is outside the stage limit, so the SLA gate blocks it.', draft: { artifactCount: 4, sameSubmitterAsVerifier: false, guardHolds: true, slaWithinLimit: false, resourceFree: true } },
];

interface LogEntry {
  id: number;
  at: string;
  kind: 'info' | 'ok' | 'error';
  text: string;
}

const STAGE_ARCHETYPES = [
  { key: 'intake', label: 'Intake', authority: 'author_undertaking', evidence: 1, sla: 168, sod: false },
  { key: 'field', label: 'Field work', authority: 'log_field_activity', evidence: 1, sla: 336, sod: false },
  { key: 'assure', label: 'Assurance', authority: 'submit_completion_claim', evidence: 2, sla: 168, sod: true },
  { key: 'verify', label: 'Verification', authority: 'verify_claim', evidence: 1, sla: 168, sod: true },
  { key: 'release', label: 'Release', authority: 'publish_knowledge', evidence: 1, sla: 336, sod: false },
];

const PACK_LABEL: Record<StudioExtension['kind'], string> = {
  ontology_field: 'Ontology fields',
  authority_rule: 'Authority rules',
  form_schema: 'Form schemas',
  evidence_standard: 'Evidence standards',
  connector: 'Connectors',
  ai_policy: 'AI policy',
};

function toDraft(workflow: WorkflowDefinition): DraftState {
  return {
    workflowId: workflow.id,
    code: workflow.code,
    name: workflow.name,
    version: workflow.version,
    status: workflow.status,
    domainPackId: workflow.domainPackId,
    createdBy: workflow.createdBy,
    publishedAt: workflow.publishedAt,
    stages: workflow.stages.map((stage) => ({ ...stage })),
    transitions: workflow.transitions.map((transition) => ({ ...transition })),
    checklist: [...workflow.mandatoryEvidenceChecklist],
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'The kernel refused the request.';
}

function stamp(): string {
  return new Date().toLocaleTimeString('en-GB', { hour12: false });
}

export function StudioSurface({
  data,
  notify,
  onRefresh,
}: {
  data: BootstrapPayload;
  notify: (message: string, tone?: 'ok' | 'error') => void;
  onRefresh?: () => Promise<unknown>;
}) {
  const workflows = data.workflows;
  const [view, setView] = useState<StudioView>('machine');
  // Open on a definition whose wires resolve: a compiler should not greet the
  // author with another fixture's broken stage ids.
  const [activeId, setActiveId] = useState<string | null>(() => {
    const consistent = workflows.filter((item) =>
      item.transitions.every(
        (transition) =>
          item.stages.some((stage) => stage.id === transition.from) &&
          item.stages.some((stage) => stage.id === transition.to)
      )
    );
    return (consistent.find((item) => item.status === 'published') ?? consistent[0] ?? workflows[0])?.id ?? null;
  });
  // Runtime observation: the live undertakings of the active workflow. Rows
  // the reader may not see are not in the result, not redacted in place.
  const [runtime, setRuntime] = useState<import('../../shared/types').WorkflowRuntimeList | null>(null);
  const [runtimeFilters, setRuntimeFilters] = useState<{
    workflowId?: string;
    status?: Array<'active' | 'awaiting_action' | 'blocked' | 'overdue' | 'completed' | 'failed'>;
    page?: number;
    pageSize?: number;
  }>({});
  const [runtimeBusy, setRuntimeBusy] = useState(false);

  const loadRuntime = useCallback(
    async (overrides: typeof runtimeFilters = {}) => {
      setRuntimeBusy(true);
      try {
        const workflowId = overrides.workflowId ?? activeId ?? undefined;
        const result = await api.getWorkflowRuntime({ workflowId, ...overrides });
        setRuntime(result);
      } catch {
        setRuntime({ rows: [], total: 0, page: 1, pageSize: 40 });
      } finally {
        setRuntimeBusy(false);
      }
    },
    [activeId]
  );

  // Load the runtime list when entering OBSERVE, and refresh on filter change.
  useEffect(() => {
    if (view === 'observe') void loadRuntime(runtimeFilters);
  }, [view, runtimeFilters]);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [positions, setPositions] = useState<Record<string, Point>>({});
  const [selection, setSelection] = useState<CanvasSelection | null>(null);
  const [dirty, setDirty] = useState(false);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.9);
  const [issues, setIssues] = useState<ValidationResult | null>(null);
  const [simulation, setSimulation] = useState<SimulationResult | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [assayScenario, setAssayScenario] = useState<AssayScenarioDraft>({
    artifactCount: 3,
    sameSubmitterAsVerifier: false,
    guardHolds: true,
    slaWithinLimit: true,
    resourceFree: true,
  });
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('issues');
  const [log, setLog] = useState<LogEntry[]>([]);
  const [newChecklistItem, setNewChecklistItem] = useState('');
  const logSeq = useRef(0);
  const stageWrap = useRef<HTMLDivElement | null>(null);
  // The canvas opens at a zoom that fits the whole stage machine. A manual
  // zoom holds until the workflow changes or the reader presses FIT.
  const manualZoom = useRef(false);
  const fitPending = useRef(true);
  const positionsRef = useRef(positions);
  positionsRef.current = positions;

  const workflow = useMemo(
    () => workflows.find((item) => item.id === activeId) ?? null,
    [workflows, activeId]
  );

  const permissions = data.currentActor?.permissions ?? [];
  const canAuthor = permissions.includes('studio_author');
  const canPublish = permissions.includes('studio_publish');

  const pushLog = useCallback((kind: LogEntry['kind'], text: string) => {
    logSeq.current += 1;
    setLog((prev) => [{ id: logSeq.current, at: stamp(), kind, text }, ...prev].slice(0, 40));
  }, []);

  // Fit chooses the largest scale that shows the whole machine inside the
  // canvas without shrinking the stage labels past legibility. A machine too
  // wide for that floor scrolls rather than becoming unreadable: 40% nodes
  // were 86px wide and nobody could read them. FIT is therefore two values —
  // the floor below which the canvas refuses to fit, and the ceiling above
  // which the view stops growing.
  const ZOOM_FLOOR = 0.62;
  const ZOOM_CEIL = 1.15;
  const fitWidth = useCallback((layout: Record<string, Point>) => {
    const element = stageWrap.current;
    const width = element?.clientWidth ?? 0;
    if (!width) return;
    const size = worldSize(layout);
    const next = (width - 32) / size.width;
    setZoom(Number(Math.max(ZOOM_FLOOR, Math.min(ZOOM_CEIL, next)).toFixed(2)));
  }, []);

  useEffect(() => {
    // A save returns a new draft id; the refreshed payload may arrive a tick
    // later. Keep the working draft until it does instead of blanking the deck.
    if (!workflow) return;
    const next = toDraft(workflow);
    setDraft(next);
    setPositions((prev) => {
      const layout = defaultPositions(next.stages);
      for (const stage of next.stages) {
        if (prev[stage.id]) layout[stage.id] = prev[stage.id];
      }
      return layout;
    });
    manualZoom.current = false;
    fitPending.current = true;
    setSelection(null);
    setSimulation(null);
    setDirty(false);
    setLinkFrom(null);
  }, [workflow?.id, workflow?.version]);

  useEffect(() => {
    if (!draft || !fitPending.current) return;
    fitPending.current = false;
    fitWidth(positions);
  }, [draft, positions, fitWidth]);

  useEffect(() => {
    const element = stageWrap.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (!manualZoom.current) fitWidth(positionsRef.current);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [draft?.workflowId, fitWidth]);

  /* The validation the reader sees is the kernel's, not a local guess. */
  useEffect(() => {
    if (!draft) return;
    const snapshot = {
      stages: draft.stages,
      transitions: draft.transitions,
      mandatoryEvidenceChecklist: draft.checklist,
    };
    const timer = window.setTimeout(() => {
      api
        .validateWorkflow(snapshot)
        .then((result) => setIssues(result))
        .catch(() => setIssues(null));
    }, 420);
    return () => window.clearTimeout(timer);
  }, [draft]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return;
      if (event.key === 'Escape') {
        setLinkFrom(null);
        setSelection(null);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const errors = issues?.issues.filter((issue) => issue.severity === 'error') ?? [];
  const warnings = issues?.issues.filter((issue) => issue.severity === 'warning') ?? [];

  // Structured issue ownership: the kernel attaches a stable `code` and a
  // precise locator (`stageId`, `transitionId`, `fieldPath`) to every issue.
  // We branch on those fields — never on `message` — so the console and the
  // canvas flag the same source the engine actually checked.
  const issuesByStage = useMemo(() => {
    const map: Record<string, 'error' | 'warning'> = {};
    for (const issue of issues?.issues ?? []) {
      const locate = issue.stageId ?? (issue.transitionId ? issue.transitionId : null);
      if (locate) {
        if (map[locate] !== 'error') map[locate] = issue.severity;
      }
      // A guard issue sits on the transition's `from` stage; flag it there too.
      if (issue.transitionId && !issue.stageId && issue.fieldPath === 'guardExpression') {
        const trans = draft?.transitions.find((t) => t.id === issue.transitionId);
        if (trans && map[trans.from] !== 'error') map[trans.from] = issue.severity;
      }
    }
    return map;
  }, [issues, draft?.transitions]);

  function markDirty(next: DraftState) {
    setDraft(next);
    setDirty(true);
    setSimulation(null);
  }

  function patchStage(id: string, patch: Partial<WorkflowStageDef>) {
    if (!draft) return;
    markDirty({ ...draft, stages: draft.stages.map((stage) => (stage.id === id ? { ...stage, ...patch } : stage)) });
  }

  function patchTransition(id: string, patch: Partial<WorkflowTransitionDef>) {
    if (!draft) return;
    markDirty({
      ...draft,
      transitions: draft.transitions.map((transition) =>
        transition.id === id ? { ...transition, ...patch } : transition
      ),
    });
  }

  function moveStage(id: string, point: Point) {
    setPositions((prev) => ({ ...prev, [id]: point }));
  }

  function addStage(archetype: (typeof STAGE_ARCHETYPES)[number]) {
    if (!draft) return;
    const taken = new Set(draft.stages.map((stage) => stage.label.toLowerCase()));
    let label = archetype.label;
    let suffix = 2;
    while (taken.has(label.toLowerCase())) {
      label = `${archetype.label} ${suffix}`;
      suffix += 1;
    }
    const stage: WorkflowStageDef = {
      id: `${archetype.key}_${Date.now().toString(36).slice(-4)}`,
      label,
      phase: Math.max(0, ...draft.stages.map((item) => item.phase)) + 1,
      requiredAuthority: archetype.authority,
      minEvidenceArtifacts: archetype.evidence,
      slaHours: archetype.sla,
      enforceSeparationOfDuties: archetype.sod,
      escalationTarget: data.currentInstitution?.name ?? 'Institution',
      reopenable: true,
    };
    setPositions((prev) => {
      const layout = defaultPositions([...draft.stages, stage]);
      return { ...layout, ...prev, [stage.id]: layout[stage.id] };
    });
    markDirty({ ...draft, stages: [...draft.stages, stage] });
    setSelection({ kind: 'stage', id: stage.id });
    pushLog('info', `Stage inserted: ${stage.label} / ${stage.requiredAuthority}.`);
  }

  function deleteStage(id: string) {
    if (!draft) return;
    markDirty({
      ...draft,
      stages: draft.stages.filter((stage) => stage.id !== id),
      transitions: draft.transitions.filter((transition) => transition.from !== id && transition.to !== id),
    });
    setSelection(null);
    pushLog('info', `Stage removed: ${id} and every wire it carried.`);
  }

  function connect(from: string, to: string) {
    if (!draft) return;
    if (from === to) {
      notify('A stage cannot advance to itself.', 'error');
      return;
    }
    if (draft.transitions.some((transition) => transition.from === from && transition.to === to)) {
      notify('That wire already exists.', 'error');
      return;
    }
    const source = draft.stages.find((stage) => stage.id === from);
    const target = draft.stages.find((stage) => stage.id === to);
    if (!source || !target) return;
    const transition: WorkflowTransitionDef = {
      id: `t-${from}-${to}-${Date.now().toString(36).slice(-3)}`,
      from,
      to,
      command: `advance_to_${to}`,
      label: `${source.label} → ${target.label}`,
      guardExpression: `${source.label.toLowerCase()} complete`,
      requiredPermission: target.requiredAuthority,
    };
    markDirty({ ...draft, transitions: [...draft.transitions, transition] });
    setSelection({ kind: 'transition', id: transition.id });
    pushLog('info', `Wire added: ${source.label} → ${target.label}.`);
  }

  function handleStageClick(id: string) {
    if (linkFrom === '__pick__') {
      setLinkFrom(id);
      setSelection({ kind: 'stage', id });
      return;
    }
    if (linkFrom) {
      if (linkFrom === id) {
        setLinkFrom(null);
        return;
      }
      connect(linkFrom, id);
      setLinkFrom(null);
      return;
    }
    setSelection({ kind: 'stage', id });
  }

  async function persistDraft(): Promise<string | null> {
    if (!draft || !canAuthor) return null;
    const response = await api.executeCommand('studio_save_draft', {
      workflowId: draft.workflowId,
      stages: draft.stages,
      transitions: draft.transitions,
      mandatoryEvidenceChecklist: draft.checklist,
    });
    const workflowId = String(response.result?.workflowId ?? draft.workflowId);
    const version = String(response.result?.version ?? draft.version);
    setDraft((current) =>
      current ? { ...current, workflowId, version, status: 'draft' } : current
    );
    setActiveId(workflowId);
    setDirty(false);
    pushLog('ok', `Draft saved: ${draft.code}@${version} (${draft.stages.length} stages, ${draft.transitions.length} wires).`);
    return workflowId;
  }

  async function handleSave() {
    if (!canAuthor) {
      notify('Saving a draft needs studio_author.', 'error');
      return;
    }
    setBusy('save');
    try {
      const id = await persistDraft();
      if (id) {
        notify(`Draft saved as ${id}.`, 'ok');
        await onRefresh?.();
      }
    } catch (error) {
      pushLog('error', errorMessage(error));
      notify(errorMessage(error), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function handleValidate() {
    if (!draft) return;
    setBusy('validate');
    setConsoleTab('issues');
    try {
      const result = await api.validateWorkflow({
        stages: draft.stages,
        transitions: draft.transitions,
        mandatoryEvidenceChecklist: draft.checklist,
      });
      setIssues(result);
      pushLog(
        result.valid ? 'ok' : 'error',
        `Validate ${draft.code}@${draft.version}: ${result.issues.length} issue(s), ${result.valid ? 'passes' : 'refused'}.`
      );
    } catch (error) {
      pushLog('error', errorMessage(error));
      notify(errorMessage(error), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function handleAssay() {
    if (!draft) return;
    setBusy('assay');
    setConsoleTab('issues');
    try {
      const result = await api.validateWorkflow({
        stages: draft.stages,
        transitions: draft.transitions,
        mandatoryEvidenceChecklist: draft.checklist,
      });
      setIssues(result);
      if (!result.valid) {
        notify('Assay stopped: fix the errors first.', 'error');
        pushLog('error', 'Assay stopped before simulation: validation has errors.');
        return;
      }
      if (dirty) {
        notify('Save the draft first. Assay runs against the kernel copy.', 'error');
        pushLog('error', 'Assay held: the canvas has unsaved changes.');
        return;
      }
      const assay = await api.simulateWorkflow({
        workflowId: draft.workflowId,
        testActorId: data.currentActor.id,
        artifactCount: assayScenario.artifactCount,
        sameSubmitterAsVerifier: assayScenario.sameSubmitterAsVerifier,
        scenario: {
          guardHolds: assayScenario.guardHolds,
          slaWithinLimit: assayScenario.slaWithinLimit,
          resourceFree: assayScenario.resourceFree,
        },
      });
      setSimulation(assay);
      setConsoleTab('assay');
      pushLog('ok', `Assay ${assay.workflowVersion}: ${assay.summary}`);
      notify(`Assay complete for ${draft.code}.`, 'ok');
    } catch (error) {
      pushLog('error', errorMessage(error));
      notify(errorMessage(error), 'error');
    } finally {
      setBusy(null);
    }
  }

  // Pick a named preset: it loads the scenario's conditions into the editor
  // and marks the active one. The reader still has to press RUN ASSAY — a
  // preset only fills the form, it never fires the run itself.
  function pickPreset(preset: (typeof ASSAY_PRESETS)[number]) {
    setAssayScenario(preset.draft);
    setActivePreset(preset.key);
    setSimulation(null);
    pushLog('info', `Preset ${preset.label} loaded into the scenario editor.`);
  }

  async function handlePublish() {
    if (!draft) return;
    if (!canPublish) {
      notify('Publishing needs studio_publish.', 'error');
      return;
    }
    setBusy('publish');
    try {
      const validation = await api.validateWorkflow({
        stages: draft.stages,
        transitions: draft.transitions,
        mandatoryEvidenceChecklist: draft.checklist,
      });
      setIssues(validation);
      if (!validation.valid) {
        setConsoleTab('issues');
        notify('Publish refused: the definition has errors.', 'error');
        pushLog('error', 'Publish refused locally: validation has errors.');
        return;
      }
      const saved = await persistDraft();
      if (!saved) return;
      const response = await api.executeCommand('studio_publish_workflow', { workflowId: saved });
      const version = String(response.result?.version ?? draft.version);
      pushLog('ok', `Published ${draft.code}@${version}. The engine may now govern new undertakings with it.`);
      notify(`Published ${draft.code}@${version}.`, 'ok');
      await onRefresh?.();
    } catch (error) {
      pushLog('error', errorMessage(error));
      notify(errorMessage(error), 'error');
    } finally {
      setBusy(null);
    }
  }

  function handleRevert() {
    if (!workflow) return;
    setDraft(toDraft(workflow));
    setPositions(defaultPositions(workflow.stages));
    setSelection(null);
    setDirty(false);
    setSimulation(null);
    setLinkFrom(null);
    pushLog('info', `Reverted canvas to ${workflow.code}@${workflow.version}.`);
  }

  function handleExport() {
    if (!draft) return;
    const payload = {
      code: draft.code,
      version: draft.version,
      status: draft.status,
      domainPackId: draft.domainPackId,
      stages: draft.stages,
      transitions: draft.transitions,
      mandatoryEvidenceChecklist: draft.checklist,
      layout: positions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${draft.code}-${draft.version}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    pushLog('info', `Exported ${draft.code}@${draft.version} with its layout.`);
  }

  function fitCanvas() {
    if (!draft) return;
    manualZoom.current = false;
    fitWidth(positions);
    // Fit is a view command, not just a scale: the reader expects the whole
    // machine centred, not the corner they last panned to.
    const element = stageWrap.current?.querySelector<HTMLElement>('.st-canvas');
    if (element) element.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
  }

  if (workflows.length === 0) {
    return (
      <div className="studio studio--empty">
        <Empty
          title="No workflow definitions in the kernel"
          hint="Studio edits definitions the engine already holds. Nothing here can create one outside the governed command bus."
        />
      </div>
    );
  }

  const selectedStage =
    selection?.kind === 'stage' ? draft?.stages.find((stage) => stage.id === selection.id) ?? null : null;
  const selectedTransition =
    selection?.kind === 'transition'
      ? draft?.transitions.find((transition) => transition.id === selection.id) ?? null
      : null;

  return (
    <div className="studio">
      <header className="studio-mast">
        <div className="studio-mast-id">
          <p className="studio-eyebrow">APT-LABS // STUDIO // STAGE MACHINE</p>
          <h1 className="studio-title">Workflow compiler</h1>
          <p className="studio-sub">Draft. Validate. Simulate. Publish.</p>
        </div>
        <dl className="studio-readout">
          <div data-tone={errors.length > 0 ? 'breach' : 'neutral'}>
            <dt>Issues</dt>
            <dd>{String(errors.length + warnings.length).padStart(2, '0')}</dd>
            <span>
              {errors.length} err / {warnings.length} warn
            </span>
          </div>
          <div>
            <dt>Definitions</dt>
            <dd>{String(workflows.length).padStart(2, '0')}</dd>
            <span>{workflows.filter((item) => item.status === 'published').length} published</span>
          </div>
          <div>
            <dt>Domain packs</dt>
            <dd>{String(data.studioExtensions.length).padStart(2, '0')}</dd>
            <span>specialise, not fork</span>
          </div>
          <div data-tone={dirty ? 'attention' : 'neutral'}>
            <dt>Draft</dt>
            <dd>{dirty ? 'UNSAVED' : 'CLEAN'}</dd>
            <span>{draft ? `${draft.stages.length} stages / ${draft.transitions.length} wires` : '—'}</span>
          </div>
          <div data-tone={canAuthor ? 'verified' : 'breach'}>
            <dt>Authority</dt>
            <dd>{canAuthor ? 'AUTHOR' : 'READ ONLY'}</dd>
            <span>{canPublish ? 'studio_publish held' : 'studio_publish absent'}</span>
          </div>
        </dl>
      </header>

      <div className="studio-bar">
        <div className="st-views" role="tablist" aria-label="Studio view">
          {(
            [
              { key: 'machine', index: '01', label: 'Machine', icon: <LayoutGrid size={12} aria-hidden="true" /> },
              { key: 'ledger', index: '02', label: 'Ledger', icon: <Table2 size={12} aria-hidden="true" /> },
              { key: 'observe', index: '03', label: 'Observe', icon: <Activity size={12} aria-hidden="true" /> },
              { key: 'release', index: '04', label: 'Release', icon: <GitBranch size={12} aria-hidden="true" /> },
              { key: 'packs', index: '05', label: 'Packs', icon: <GitBranch size={12} aria-hidden="true" /> },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={view === tab.key}
              className="st-view"
              data-active={view === tab.key}
              onClick={() => setView(tab.key)}
            >
              <span className="st-view-index">{tab.index}</span>
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>

        <div className="st-actions">
          <button
            type="button"
            className="st-btn"
            data-on={linkFrom ? 'true' : 'false'}
            onClick={() => {
              setView('machine');
              setLinkFrom((current) => (current ? null : '__pick__'));
              setSelection(null);
            }}
            disabled={!canAuthor}
            title="Draw a wire: click one stage, then the next"
          >
            <GitBranch size={12} aria-hidden="true" />
            {linkFrom ? 'Pick target' : 'Wire'}
          </button>
          <button type="button" className="st-btn" onClick={handleValidate} disabled={busy !== null}>
            <ShieldCheck size={12} aria-hidden="true" />
            Validate
          </button>
          <button type="button" className="st-btn" onClick={handleAssay} disabled={busy !== null}>
            <Play size={12} aria-hidden="true" />
            Assay
          </button>
          <span className="st-bar-rule" aria-hidden="true" />
          <button type="button" className="st-btn" onClick={handleRevert} disabled={!dirty || busy !== null}>
            Revert
          </button>
          <button
            type="button"
            className="st-btn"
            onClick={handleSave}
            disabled={!canAuthor || busy !== null}
            title="Write the canvas to the kernel; a published version branches a new draft"
          >
            <Save size={12} aria-hidden="true" />
            {busy === 'save' ? 'Saving' : 'Save draft'}
          </button>
          <button
            type="button"
            className="st-btn"
            data-variant="primary"
            onClick={handlePublish}
            disabled={
              !canPublish ||
              busy !== null ||
              errors.length > 0 ||
              (draft?.status === 'published' && !dirty)
            }
            title={
              !canPublish
                ? 'studio_publish is not held'
                : draft?.status === 'published' && !dirty
                  ? 'Save a draft version before publishing'
                  : 'Publish this draft'
            }
          >
            {busy === 'publish' ? 'Publishing' : 'Publish'}
          </button>
          <button
            type="button"
            className="st-btn"
            data-variant="icon"
            onClick={handleExport}
            disabled={!draft}
            aria-label="Export definition and layout as JSON"
            title="Export definition and layout as JSON"
          >
            <Download size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="studio-deck">
        <aside className="st-index" aria-label="Workflow definitions">
          <div className="st-index-head">
            <span>Definitions</span>
            <span className="mono">{String(workflows.length).padStart(2, '0')}</span>
          </div>
          <ul className="st-index-list">
            {workflows.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="st-index-item"
                  data-active={item.id === workflow?.id}
                  onClick={() => {
                    if (dirty && item.id !== workflow?.id) {
                      notify('Unsaved changes. Save or revert before switching definition.', 'error');
                      return;
                    }
                    setActiveId(item.id);
                  }}
                  aria-current={item.id === workflow?.id}
                >
                  <span className="st-index-name">{item.name}</span>
                  <span className="st-index-code mono">
                    {item.code} / v{item.version}
                  </span>
                  <span className="st-index-state">
                    <Chip label={item.status} tone={toneForState(item.status)} plain />
                    <span className="mono">{item.stages.length} ST</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {view === 'machine' ? (
            <div className="st-palette">
              <div className="st-index-head">
                <span>Insert stage</span>
                <Plus size={11} aria-hidden="true" />
              </div>
              <p className="st-palette-note mono">adds at phase {draft ? Math.max(0, ...draft.stages.map((s) => s.phase)) + 1 : 1}</p>
              <div className="st-palette-list">
                {STAGE_ARCHETYPES.map((archetype) => (
                  <button
                    key={archetype.key}
                    type="button"
                    className="st-palette-item"
                    onClick={() => addStage(archetype)}
                    disabled={!canAuthor}
                  >
                    <span>{archetype.label}</span>
                    <span className="mono">{archetype.authority}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="st-index-foot mono">
            <span>KERNEL</span>
            <span>{data.currentInstitution?.code ?? '—'}</span>
          </div>
        </aside>

        <section className="st-work" aria-label="Stage machine workspace">
          {view === 'machine' && draft ? (
            <>
              <div className="st-machine-bar">
                <div className="st-machine-id">
                  <span>
                    {draft.code} / v{draft.version}
                  </span>
                  <strong>{draft.name}</strong>
                </div>
                <span className="st-machine-count">
                  {draft.stages.length} ST / {draft.transitions.length} WIRE / {draft.checklist.length} EVID
                </span>
              </div>
              <div className="st-canvas-wrap" ref={stageWrap}>
              <StageCanvas
                stages={draft.stages}
                transitions={draft.transitions}
                positions={positions}
                selection={selection}
                issuesByStage={issuesByStage}
                linkFrom={linkFrom}
                zoom={zoom}
                onSelectStage={handleStageClick}
                onSelectTransition={(id) => setSelection({ kind: 'transition', id })}
                onMoveStage={moveStage}
              />
              <div className="st-zoom" role="group" aria-label="Canvas zoom">
                <button
                  type="button"
                  onClick={() => {
                    manualZoom.current = true;
                    setZoom((value) =>
                      Math.max(0.25, Number((value - 0.1).toFixed(2)))
                    );
                  }}
                  aria-label="Zoom out"
                >
                  <Minus size={12} aria-hidden="true" />
                </button>
                <output className="mono" aria-live="polite">
                  {Math.round(zoom * 100)}%
                </output>
                <button
                  type="button"
                  onClick={() => {
                    manualZoom.current = true;
                    setZoom((value) =>
                      Math.min(1.6, Number((value + 0.1).toFixed(2)))
                    );
                  }}
                  aria-label="Zoom in"
                >
                  <Plus size={12} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="st-zoom-fit mono"
                  onClick={fitCanvas}
                  title="Fit the whole stage machine in view at a readable scale"
                >
                  FIT VIEW
                </button>
              </div>
              {linkFrom ? (
                <p className="st-link-banner mono" role="status">
                  WIRE MODE · pick the {linkFrom === '__pick__' ? 'source' : 'target'} stage · ESC to
                  cancel
                </p>
              ) : null}
              </div>
            </>
          ) : null}

                    {view === 'ledger' && draft ? <LedgerView draft={draft} onInspect={(next) => {
            setSelection(next);
            setView('machine');
          }} /> : null}
          {view === 'observe' && workflow ? (
            <ObserveView
              workflow={workflow}
              runtime={runtime}
              filters={runtimeFilters}
              busy={runtimeBusy}
              onFilter={(next) => setRuntimeFilters(next)}
              onRefresh={() => void loadRuntime(runtimeFilters)}
            />
          ) : null}
          {view === 'release' ? (
            <ReleaseView
              workflows={workflows}
              initialCode={workflow?.code ?? null}
              canAuthor={canAuthor}
              canPublish={canPublish}
              notify={notify}
              onRefresh={onRefresh}
            />
          ) : null}
          {view === 'packs' ? <PacksView extensions={data.studioExtensions} /> : null}

          <div className="st-console">
            <div className="st-console-tabs" role="tablist" aria-label="Kernel console">
              <button
                type="button"
                role="tab"
                aria-selected={consoleTab === 'issues'}
                data-active={consoleTab === 'issues'}
                onClick={() => setConsoleTab('issues')}
              >
                Issues
                <span className="mono">{String(errors.length + warnings.length).padStart(2, '0')}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={consoleTab === 'assay'}
                data-active={consoleTab === 'assay'}
                onClick={() => setConsoleTab('assay')}
              >
                Assay
                <span className="mono">{simulation ? '01' : '00'}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={consoleTab === 'log'}
                data-active={consoleTab === 'log'}
                onClick={() => setConsoleTab('log')}
              >
                Kernel log
                <span className="mono">{String(log.length).padStart(2, '0')}</span>
              </button>
              <span className="st-console-status mono">
                {busy ? `RUNNING ${busy.toUpperCase()}` : issues ? (issues.valid ? 'VALID' : 'REFUSED') : 'IDLE'}
              </span>
            </div>

            <div className="st-console-body">
              {consoleTab === 'issues' ? (
                issues === null ? (
                  <p className="st-console-empty mono">validation pending</p>
                ) : issues.issues.length === 0 ? (
                  <p className="st-console-clean mono">
                    <Check size={12} aria-hidden="true" /> no issues · the kernel accepts this machine
                  </p>
                ) : (
                  <ul className="st-issues">
                    {[...errors, ...warnings].map((issue, index) => (
                      <li key={`${issue.message}-${index}`} data-severity={issue.severity}>
                        <span className="st-issue-severity mono">{issue.severity}</span>
                        <span>{issue.message}</span>
                      </li>
                    ))}
                  </ul>
                )
              ) : null}

              {consoleTab === 'assay' ? (
                <div className="st-assay-lab">
                  <div className="st-assay-presets" role="list" aria-label="Scenario presets">
                    {ASSAY_PRESETS.map((preset) => (
                      <button
                        key={preset.key}
                        type="button"
                        role="listitem"
                        className="st-preset"
                        data-active={activePreset === preset.key}
                        onClick={() => pickPreset(preset)}
                        disabled={busy !== null}
                      >
                        <span className="mono st-preset-key">{preset.key}</span>
                        <span className="st-preset-label">{preset.label}</span>
                        <span className="st-preset-note">{preset.note}</span>
                      </button>
                    ))}
                  </div>
                  <div className="st-scenario-editor" aria-label="Scenario conditions">
                    <span className="st-scenario-title mono">SCENARIO CONDITIONS</span>
                    <label className="st-scenario-field">
                      <span>Artifacts supplied</span>
                      <input
                        type="number"
                        min={0}
                        value={assayScenario.artifactCount}
                        disabled={busy !== null}
                        onChange={(event) => {
                          const value = Math.max(0, Number(event.target.value) || 0);
                          setAssayScenario((prev) => ({ ...prev, artifactCount: value }));
                          setActivePreset(null);
                        }}
                      />
                    </label>
                    <label className="st-scenario-field">
                      <span>Submitter = verifier (SOD)</span>
                      <input
                        type="checkbox"
                        checked={assayScenario.sameSubmitterAsVerifier}
                        disabled={busy !== null}
                        onChange={(event) => {
                          setAssayScenario((prev) => ({ ...prev, sameSubmitterAsVerifier: event.target.checked }));
                          setActivePreset(null);
                        }}
                      />
                    </label>
                    <label className="st-scenario-field">
                      <span>Guard holds</span>
                      <input
                        type="checkbox"
                        checked={assayScenario.guardHolds}
                        disabled={busy !== null}
                        onChange={(event) => {
                          setAssayScenario((prev) => ({ ...prev, guardHolds: event.target.checked }));
                          setActivePreset(null);
                        }}
                      />
                    </label>
                    <label className="st-scenario-field">
                      <span>SLA within limit</span>
                      <input
                        type="checkbox"
                        checked={assayScenario.slaWithinLimit}
                        disabled={busy !== null}
                        onChange={(event) => {
                          setAssayScenario((prev) => ({ ...prev, slaWithinLimit: event.target.checked }));
                          setActivePreset(null);
                        }}
                      />
                    </label>
                    <label className="st-scenario-field">
                      <span>Resource available</span>
                      <input
                        type="checkbox"
                        checked={assayScenario.resourceFree}
                        disabled={busy !== null}
                        onChange={(event) => {
                          setAssayScenario((prev) => ({ ...prev, resourceFree: event.target.checked }));
                          setActivePreset(null);
                        }}
                      />
                    </label>
                  </div>
                  {simulation ? (
                    <div className="st-assay" data-sim={true}>
                      <p className="st-assay-summary">
                        <span className="mono">{simulation.workflowVersion}</span>
                        {simulation.summary}
                      </p>
                      <p className="st-assay-sim-note mono">
                        SIMULATED ASSAY — no undertaking created, no SLA clock advanced, no evidence written.
                      </p>
                      <ul className="st-assay-steps">
                        {simulation.steps.map((step) => (
                          <li key={step.stageId} data-passed={step.passed}>
                            <span className="mono">{step.stageId}</span>
                            <span>{step.stageLabel}</span>
                            <span className="mono">{step.requiredAuthority}</span>
                            <span className="mono">E{step.minEvidence}</span>
                            <span className="mono">{step.slaHours}h</span>
                            <span className="st-assay-verdict mono">{step.passed ? 'PASS' : 'REFUSED'}</span>
                            <span className="st-assay-why">{step.reasons.join(' · ') || '—'}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {consoleTab === 'log' ? (
                log.length === 0 ? (
                  <p className="st-console-empty mono">no kernel traffic this session</p>
                ) : (
                  <ul className="st-log">
                    {log.map((entry) => (
                      <li key={entry.id} data-kind={entry.kind}>
                        <span className="mono">{entry.at}</span>
                        <span>{entry.text}</span>
                      </li>
                    ))}
                  </ul>
                )
              ) : null}
            </div>
          </div>
        </section>

        <aside className="st-inspector" aria-label="Inspector">
          {draft ? (
            <>
              <div className="st-insp-head">
                <span className="mono">{draft.code} / v{draft.version}</span>
                <Chip label={draft.status} tone={toneForState(draft.status)} plain />
              </div>

              {selectedStage ? (
                <StageForm
                  stage={selectedStage}
                  disabled={!canAuthor}
                  onPatch={(patch) => patchStage(selectedStage.id, patch)}
                  onClose={() => setSelection(null)}
                  onDelete={() => deleteStage(selectedStage.id)}
                  transitions={draft.transitions.filter((transition) => transition.from === selectedStage.id)}
                  onSelectTransition={(id) => setSelection({ kind: 'transition', id })}
                />
              ) : selectedTransition ? (
                <TransitionForm
                  transition={selectedTransition}
                  stages={draft.stages}
                  disabled={!canAuthor}
                  onPatch={(patch) => patchTransition(selectedTransition.id, patch)}
                  onClose={() => setSelection(null)}
                  onDelete={() => {
                    if (!draft) return;
                    markDirty({
                      ...draft,
                      transitions: draft.transitions.filter((item) => item.id !== selectedTransition.id),
                    });
                    setSelection(null);
                  }}
                />
              ) : (
                <WorkflowForm
                  draft={draft}
                  canAuthor={canAuthor}
                  canPublish={canPublish}
                  errors={errors.length}
                  warnings={warnings.length}
                  newItem={newChecklistItem}
                  onNewItem={setNewChecklistItem}
                  onAddItem={() => {
                    const value = newChecklistItem.trim();
                    if (!value) return;
                    markDirty({ ...draft, checklist: [...draft.checklist, value] });
                    setNewChecklistItem('');
                  }}
                  onRemoveItem={(index) =>
                    markDirty({ ...draft, checklist: draft.checklist.filter((_, i) => i !== index) })
                  }
                />
              )}
            </>
          ) : (
            <p className="st-console-empty mono">no definition selected</p>
          )}
        </aside>
      </div>
    </div>
  );
}

/* -- Inspector: workflow ---------------------------------------------------- */

function WorkflowForm({
  draft,
  canAuthor,
  canPublish,
  errors,
  warnings,
  newItem,
  onNewItem,
  onAddItem,
  onRemoveItem,
}: {
  draft: DraftState;
  canAuthor: boolean;
  canPublish: boolean;
  errors: number;
  warnings: number;
  newItem: string;
  onNewItem: (value: string) => void;
  onAddItem: () => void;
  onRemoveItem: (index: number) => void;
}) {
  return (
    <div className="st-form">
      <div className="st-form-head">
        <span>01 / Definition</span>
        <span className="mono">{draft.stages.length} ST</span>
      </div>
      <dl className="st-facts">
        <div>
          <dt>Name</dt>
          <dd>{draft.name}</dd>
        </div>
        <div>
          <dt>Domain pack</dt>
          <dd className="mono">{draft.domainPackId}</dd>
        </div>
        <div>
          <dt>Created by</dt>
          <dd className="mono">{draft.createdBy}</dd>
        </div>
        <div>
          <dt>Published</dt>
          <dd className="mono">{draft.publishedAt ? draft.publishedAt.slice(0, 10) : 'not yet'}</dd>
        </div>
        <div>
          <dt>Gate</dt>
          <dd>
            {errors === 0
              ? warnings === 0
                ? 'Clean'
                : `${warnings} warning(s)`
              : `${errors} error(s) block publish`}
          </dd>
        </div>
        <div>
          <dt>Publish</dt>
          <dd>{canPublish ? 'studio_publish held' : 'studio_publish absent'}</dd>
        </div>
      </dl>

      <div className="st-form-head">
        <span>02 / Mandatory evidence</span>
        <span className="mono">{draft.checklist.length}</span>
      </div>
      <ul className="st-checklist">
        {draft.checklist.map((item, index) => (
          <li key={`${item}-${index}`}>
            <ShieldCheck size={12} aria-hidden="true" />
            <span>{item}</span>
            {canAuthor ? (
              <button type="button" onClick={() => onRemoveItem(index)} aria-label={`Remove ${item}`}>
                <X size={11} aria-hidden="true" />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {canAuthor ? (
        <div className="st-add-row">
          <input
            className="st-input"
            value={newItem}
            placeholder="Add a checklist item"
            aria-label="Add a checklist item"
            onChange={(event) => onNewItem(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                onAddItem();
              }
            }}
          />
          <button type="button" className="st-btn" onClick={onAddItem} disabled={!newItem.trim()}>
            Add
          </button>
        </div>
      ) : null}

      <p className="st-insp-note mono">
        {canAuthor ? 'SELECT A STAGE OR WIRE TO EDIT IT' : 'READ ONLY · studio_author NOT HELD'}
      </p>
    </div>
  );
}

/* -- Inspector: stage ------------------------------------------------------- */

function StageForm({
  stage,
  disabled,
  transitions,
  onPatch,
  onClose,
  onDelete,
  onSelectTransition,
}: {
  stage: WorkflowStageDef;
  disabled: boolean;
  transitions: WorkflowTransitionDef[];
  onPatch: (patch: Partial<WorkflowStageDef>) => void;
  onClose: () => void;
  onDelete: () => void;
  onSelectTransition: (id: string) => void;
}) {
  return (
    <div className="st-form">
      <div className="st-form-head">
        <span>01 / Stage</span>
        <button type="button" className="st-icon-btn" onClick={onClose} aria-label="Close stage inspector">
          <X size={12} aria-hidden="true" />
        </button>
      </div>
      <p className="st-form-id mono">{stage.id}</p>

      <label className="st-field">
        <span>Label</span>
        <input
          className="st-input"
          value={stage.label}
          disabled={disabled}
          onChange={(event) => onPatch({ label: event.target.value })}
        />
      </label>

      <div className="st-field-row">
        <label className="st-field">
          <span>Phase</span>
          <input
            className="st-input"
            type="number"
            min={1}
            max={99}
            value={stage.phase}
            disabled={disabled}
            onChange={(event) => onPatch({ phase: Math.max(1, Number(event.target.value) || 1) })}
          />
        </label>
        <label className="st-field">
          <span>SLA hours</span>
          <input
            className="st-input"
            type="number"
            min={1}
            value={stage.slaHours}
            disabled={disabled}
            onChange={(event) => onPatch({ slaHours: Math.max(1, Number(event.target.value) || 1) })}
          />
        </label>
      </div>

      <label className="st-field">
        <span>Required authority</span>
        <input
          className="st-input"
          value={stage.requiredAuthority}
          disabled={disabled}
          onChange={(event) => onPatch({ requiredAuthority: event.target.value })}
        />
      </label>

      <div className="st-field-row">
        <label className="st-field">
          <span>Min evidence</span>
          <input
            className="st-input"
            type="number"
            min={0}
            max={99}
            value={stage.minEvidenceArtifacts}
            disabled={disabled}
            onChange={(event) =>
              onPatch({ minEvidenceArtifacts: Math.max(0, Number(event.target.value) || 0) })
            }
          />
        </label>
        <label className="st-field">
          <span>Escalates to</span>
          <input
            className="st-input"
            value={stage.escalationTarget}
            disabled={disabled}
            onChange={(event) => onPatch({ escalationTarget: event.target.value })}
          />
        </label>
      </div>

      <label className="st-check">
        <input
          type="checkbox"
          checked={stage.enforceSeparationOfDuties}
          disabled={disabled}
          onChange={(event) => onPatch({ enforceSeparationOfDuties: event.target.checked })}
        />
        <span>
          Separation of duties
          <em className="mono">submitter ≠ verifier</em>
        </span>
      </label>

      <label className="st-check">
        <input
          type="checkbox"
          checked={stage.reopenable}
          disabled={disabled}
          onChange={(event) => onPatch({ reopenable: event.target.checked })}
        />
        <span>
          Reopenable
          <em className="mono">a closed stage may return</em>
        </span>
      </label>

      <div className="st-form-head">
        <span>02 / Outgoing wires</span>
        <span className="mono">{transitions.length}</span>
      </div>
      {transitions.length === 0 ? (
        <p className="st-console-empty mono">no outgoing wire · this stage cannot advance</p>
      ) : (
        <ul className="st-wire-list">
          {transitions.map((transition) => (
            <li key={transition.id}>
              <button type="button" onClick={() => onSelectTransition(transition.id)}>
                <span className="mono">{transition.command}</span>
                <span className="mono">→ {transition.to}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {!disabled ? (
        <button type="button" className="st-btn st-btn--danger" onClick={onDelete}>
          <Trash2 size={12} aria-hidden="true" />
          Delete stage
        </button>
      ) : null}
      <p className="st-insp-note mono">CHANGES STAY LOCAL UNTIL SAVE DRAFT</p>
    </div>
  );
}

/* -- Inspector: transition -------------------------------------------------- */

function TransitionForm({
  transition,
  stages,
  disabled,
  onPatch,
  onClose,
  onDelete,
}: {
  transition: WorkflowTransitionDef;
  stages: WorkflowStageDef[];
  disabled: boolean;
  onPatch: (patch: Partial<WorkflowTransitionDef>) => void;
  onClose: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="st-form">
      <div className="st-form-head">
        <span>01 / Transition</span>
        <button type="button" className="st-icon-btn" onClick={onClose} aria-label="Close transition inspector">
          <X size={12} aria-hidden="true" />
        </button>
      </div>
      <p className="st-form-id mono">{transition.id}</p>

      <div className="st-field-row">
        <label className="st-field">
          <span>From</span>
          <select
            className="st-input"
            value={transition.from}
            disabled={disabled}
            onChange={(event) => onPatch({ from: event.target.value })}
          >
            {stages.map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.label}
              </option>
            ))}
          </select>
        </label>
        <label className="st-field">
          <span>To</span>
          <select
            className="st-input"
            value={transition.to}
            disabled={disabled}
            onChange={(event) => onPatch({ to: event.target.value })}
          >
            {stages.map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="st-field">
        <span>Command</span>
        <input
          className="st-input"
          value={transition.command}
          disabled={disabled}
          onChange={(event) => onPatch({ command: event.target.value })}
        />
      </label>

      <label className="st-field">
        <span>Label</span>
        <input
          className="st-input"
          value={transition.label}
          disabled={disabled}
          onChange={(event) => onPatch({ label: event.target.value })}
        />
      </label>

      <label className="st-field">
        <span>Required permission</span>
        <input
          className="st-input"
          value={transition.requiredPermission}
          disabled={disabled}
          onChange={(event) => onPatch({ requiredPermission: event.target.value })}
        />
      </label>

      <label className="st-field">
        <span>Guard expression</span>
        <input
          className="st-input"
          value={transition.guardExpression}
          disabled={disabled}
          onChange={(event) => onPatch({ guardExpression: event.target.value })}
        />
      </label>

      {!disabled ? (
        <button type="button" className="st-btn st-btn--danger" onClick={onDelete}>
          <Trash2 size={12} aria-hidden="true" />
          Delete wire
        </button>
      ) : null}
      <p className="st-insp-note mono">
        THE COMMAND NAMED HERE IS WHAT FIRES THE MOVE. THE KERNEL DOES NOT CHECK COMMAND NAMES.
      </p>
    </div>
  );
}

/* -- Ledger view ------------------------------------------------------------ */

function LedgerView({
  draft,
  onInspect,
}: {
  draft: DraftState;
  onInspect: (selection: CanvasSelection) => void;
}) {
  return (
    <div className="st-ledger">
      <div className="st-ledger-block">
        <div className="st-form-head">
          <span>01 / Stages</span>
          <span className="mono">{String(draft.stages.length).padStart(2, '0')}</span>
        </div>
        <table>
          <thead>
            <tr>
              <th>Phase</th>
              <th>Stage</th>
              <th>Required authority</th>
              <th>Evidence</th>
              <th>SLA</th>
              <th>SOD</th>
              <th>Reopen</th>
            </tr>
          </thead>
          <tbody>
            {[...draft.stages]
              .sort((a, b) => a.phase - b.phase)
              .map((stage) => (
                <tr key={stage.id}>
                  <td className="mono">{String(stage.phase).padStart(2, '0')}</td>
                  <th scope="row">
                    <button type="button" onClick={() => onInspect({ kind: 'stage', id: stage.id })}>
                      {stage.label}
                      <span className="mono">{stage.id}</span>
                    </button>
                  </th>
                  <td className="mono">{stage.requiredAuthority}</td>
                  <td className="mono">{stage.minEvidenceArtifacts}</td>
                  <td className="mono">{stage.slaHours}h</td>
                  <td className="mono">{stage.enforceSeparationOfDuties ? 'REQ' : '—'}</td>
                  <td className="mono">{stage.reopenable ? 'YES' : 'NO'}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      <div className="st-ledger-block">
        <div className="st-form-head">
          <span>02 / Transitions</span>
          <span className="mono">{String(draft.transitions.length).padStart(2, '0')}</span>
        </div>
        <table>
          <thead>
            <tr>
              <th>From</th>
              <th>To</th>
              <th>Command</th>
              <th>Permission</th>
              <th>Guard</th>
            </tr>
          </thead>
          <tbody>
            {draft.transitions.map((transition) => (
              <tr key={transition.id}>
                <td className="mono">{transition.from}</td>
                <td className="mono">{transition.to}</td>
                <th scope="row">
                  <button type="button" onClick={() => onInspect({ kind: 'transition', id: transition.id })}>
                    {transition.command}
                    <span className="mono">{transition.label}</span>
                  </button>
                </th>
                <td className="mono">{transition.requiredPermission}</td>
                <td className="mono st-guard-cell">{transition.guardExpression}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* -- Observe view — runtime observation over real kernel state ------------- */

type RuntimeStatus = 'active' | 'awaiting_action' | 'blocked' | 'overdue' | 'completed' | 'failed';

type RuntimeFilter = {
  workflowId?: string;
  status?: RuntimeStatus[];
  page?: number;
  pageSize?: number;
};

function statusTone(status: string): 'ok' | 'warn' | 'bad' | 'muted' {
  switch (status) {
    case 'active':
      return 'ok';
    case 'awaiting_action':
    case 'overdue':
      return 'warn';
    case 'blocked':
    case 'failed':
      return 'bad';
    default:
      return 'muted';
  }
}

function ObserveView({
  workflow,
  runtime,
  filters,
  busy,
  onFilter,
  onRefresh,
}: {
  workflow: WorkflowDefinition;
  runtime: import('../../shared/types').WorkflowRuntimeList | null;
  filters: RuntimeFilter;
  busy: boolean;
  onFilter: (next: RuntimeFilter) => void;
  onRefresh: () => void;
}) {
  const statuses: RuntimeFilter['status'] = useMemo(
    () => (filters.status ?? []),
    [filters.status]
  );

  const toggleStatus = (s: RuntimeStatus) => {
    const next = statuses.includes(s) ? statuses.filter((x) => x !== s) : [...statuses, s];
    onFilter({ ...filters, status: next.length ? next : undefined, page: 1 });
  };

  const openDossier = (undertakingId: string) => {
    window.location.hash = `#/undertakings/${encodeURIComponent(undertakingId)}`;
  };

  const rows = runtime?.rows ?? [];
  const total = runtime?.total ?? 0;
  const page = runtime?.page ?? 1;
  const pageSize = runtime?.pageSize ?? 40;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="st-observe" role="region" aria-label="Workflow runtime observation">
      <div className="st-observe-head">
        <div className="st-observe-meta">
          <span className="st-observe-wf mono">
            {workflow.code} / {workflow.version}
          </span>
          <span className="st-observe-count">
            {busy ? 'loading…' : `${total} undertaking(s) · page ${page} / ${totalPages}`}
          </span>
        </div>
        <button type="button" className="st-btn" onClick={onRefresh} disabled={busy}>
          <Activity size={12} aria-hidden="true" />
          {busy ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <div className="st-observe-filters" role="group" aria-label="Status filters">
        {(['active', 'awaiting_action', 'blocked', 'overdue', 'completed', 'failed'] as const).map(
          (s) => (
            <button
              key={s}
              type="button"
              className="st-observe-chip"
              data-on={statuses.includes(s)}
              onClick={() => toggleStatus(s)}
            >
              {s.replace(/_/g, ' ')}
            </button>
          )
        )}
        {statuses.length > 0 && (
          <button
            type="button"
            className="st-observe-chip st-observe-clear"
            onClick={() => onFilter({ ...filters, status: undefined, page: 1 })}
          >
            clear
          </button>
        )}
      </div>

      <div className="st-observe-table-wrap">
        {rows.length === 0 && !busy ? (
          <div className="st-observe-empty">
            <Empty
              title={total === 0 ? 'No undertakings visible' : 'No rows match the current filters'}
              hint={
                total === 0
                  ? 'The kernel records no running undertakings for this workflow version that you may see. Publish one and start work to populate this view.'
                  : 'Remove a filter or widen the page to see rows. Rows the reader may not access are not in the result, not redacted in place.'
              }
              action={
                total > 0 ? (
                  <button type="button" className="st-btn" onClick={() => onFilter({ ...filters, status: undefined, page: 1 })}>
                    Clear filters
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <table className="st-observe-table">
            <thead>
              <tr>
                <th>Undertaking</th>
                <th>Stage</th>
                <th>Actor</th>
                <th>Evidence</th>
                <th>SLA</th>
                <th>Status</th>
                <th>Last event</th>
                <th aria-hidden="true" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const u = row.undertaking;
                const tone = statusTone(row.status);
                return (
                  <tr key={u.id} data-tone={tone}>
                    <td className="mono">
                      <button
                        type="button"
                        className="st-observe-link"
                        onClick={() => openDossier(u.id)}
                        title="Open execution dossier"
                      >
                        {u.code}
                      </button>
                    </td>
                    <td>{u.currentStage}</td>
                    <td className="mono">{row.currentStageActor?.name ?? '—'}</td>
                    <td className="mono">
                      {row.evidenceCount}/{row.minEvidenceRequired}
                      {row.evidenceShortfall > 0 && (
                        <span className="st-observe-shortfall"> ({row.evidenceShortfall} short)</span>
                      )}
                    </td>
                    <td className="mono">
                      {row.sla ? (
                        <span data-sla={row.sla.withinLimit ? 'ok' : 'overdue'}>
                          {row.sla.hoursInStage}h / {row.sla.slaHours}h
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <span className="st-observe-badge" data-tone={tone}>{row.status.replace(/_/g, ' ')}</span>
                    </td>
                    <td className="mono" title={row.lastEvent ? `${row.lastEvent.commandName} @ ${new Date(row.lastEvent.at).toLocaleString()}` : undefined}>
                      {row.lastEvent ? row.lastEvent.commandName : '—'}
                    </td>
                    <td className="mono">
                      <button
                        type="button"
                        className="st-observe-link"
                        onClick={() => openDossier(u.id)}
                        aria-label={`Open dossier for ${u.code}`}
                      >
                        →
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {totalPages > 1 && (
        <div className="st-observe-pager" role="navigation" aria-label="Page navigation">
          <button
            type="button"
            className="st-btn"
            onClick={() => onFilter({ ...filters, page: Math.max(1, page - 1) })}
            disabled={page <= 1}
          >
            Prev
          </button>
          <span className="mono">{page} / {totalPages}</span>
          <button
            type="button"
            className="st-btn"
            onClick={() => onFilter({ ...filters, page: Math.min(totalPages, page + 1) })}
            disabled={page >= totalPages}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}

/* -- Release view: version comparison, migration preview, archival --------- */

type VersionDiff = Awaited<ReturnType<typeof api.compareWorkflowVersions>>;
type MigrationPreview = Awaited<ReturnType<typeof api.migrateWorkflowPreview>>;

function changedFields(changes: Record<string, boolean>): string {
  return Object.entries(changes)
    .filter(([, changed]) => changed)
    .map(([field]) => field)
    .join(', ');
}

function ReleaseView({
  workflows,
  initialCode,
  canAuthor,
  canPublish,
  notify,
  onRefresh,
}: {
  workflows: WorkflowDefinition[];
  initialCode: string | null;
  canAuthor: boolean;
  canPublish: boolean;
  notify: (message: string, tone?: 'ok' | 'error') => void;
  onRefresh?: () => Promise<unknown>;
}) {
  const codes = useMemo(
    () => [...new Set(workflows.map((item) => item.code))].sort(),
    [workflows]
  );
  const [code, setCode] = useState<string>(() =>
    initialCode && workflows.some((item) => item.code === initialCode) ? initialCode : codes[0] ?? ''
  );
  const versions = useMemo(
    () =>
      workflows
        .filter((item) => item.code === code)
        .sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true })),
    [workflows, code]
  );
  const versionsKey = versions.map((v) => `${v.id}:${v.version}:${v.status}`).join('|');
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [diff, setDiff] = useState<VersionDiff | null>(null);
  const [diffBusy, setDiffBusy] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [preview, setPreview] = useState<MigrationPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [archiveBusy, setArchiveBusy] = useState<string | null>(null);

  // A code change picks the oldest and newest version of that code. The two
  // selects stay editable so any pair can be compared.
  useEffect(() => {
    setFromId(versions[0]?.id ?? '');
    setToId(versions.length > 1 ? versions[versions.length - 1].id : versions[0]?.id ?? '');
    setDiff(null);
    setPreview(null);
    setDiffError(null);
    setPreviewError(null);
  }, [code, versionsKey]);

  const fromVersion = versions.find((item) => item.id === fromId) ?? null;
  const toVersion = versions.find((item) => item.id === toId) ?? null;
  const canCompare = canAuthor && !!fromVersion && !!toVersion && fromVersion.id !== toVersion.id;
  const canPreview = canAuthor && !!toVersion && toVersion.status === 'published';

  const runCompare = async () => {
    if (!canCompare || !fromVersion || !toVersion) return;
    setDiffBusy(true);
    setDiffError(null);
    try {
      const result = await api.compareWorkflowVersions({
        workflowIdFrom: fromVersion.id,
        workflowIdTo: toVersion.id,
      });
      setDiff(result);
    } catch (error) {
      setDiff(null);
      setDiffError(errorMessage(error));
    } finally {
      setDiffBusy(false);
    }
  };

  const runPreview = async () => {
    if (!canPreview || !toVersion) return;
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      const result = await api.migrateWorkflowPreview({ targetWorkflowId: toVersion.id });
      setPreview(result);
    } catch (error) {
      setPreview(null);
      setPreviewError(errorMessage(error));
    } finally {
      setPreviewBusy(false);
    }
  };

  const runArchive = async (version: WorkflowDefinition) => {
    setArchiveBusy(version.id);
    try {
      const result = await api.archiveWorkflow({ workflowId: version.id });
      notify(`Archived ${result.code}@${result.version}. New undertakings no longer use it.`);
      setDiff(null);
      setPreview(null);
      await onRefresh?.();
    } catch (error) {
      notify(errorMessage(error), 'error');
    } finally {
      setArchiveBusy(null);
    }
  };

  return (
    <div className="st-release" role="region" aria-label="Workflow release comparison and migration">
      <div className="st-observe-head">
        <div className="st-observe-meta">
          <span className="st-observe-wf mono">Release · version comparison and migration</span>
          <span className="st-observe-count">
            {versions.length} version(s) of {code || '—'}
          </span>
        </div>
      </div>

      {codes.length === 0 ? (
        <Empty
          title="No workflow definitions"
          hint="Publish a workflow version before you compare releases."
        />
      ) : (
        <>
          <div className="st-release-pickers">
            <label className="st-field">
              <span>Workflow code</span>
              <select
                className="st-input"
                value={code}
                onChange={(event) => setCode(event.target.value)}
              >
                {codes.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </label>
            <label className="st-field">
              <span>From version</span>
              <select
                className="st-input"
                value={fromId}
                onChange={(event) => setFromId(event.target.value)}
              >
                {versions.map((item) => (
                  <option key={item.id} value={item.id}>
                    v{item.version} · {item.status}
                  </option>
                ))}
              </select>
            </label>
            <label className="st-field">
              <span>To version</span>
              <select
                className="st-input"
                value={toId}
                onChange={(event) => setToId(event.target.value)}
              >
                {versions.map((item) => (
                  <option key={item.id} value={item.id}>
                    v{item.version} · {item.status}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="st-release-actions">
            <button
              type="button"
              className="st-btn"
              data-variant="primary"
              onClick={() => void runCompare()}
              disabled={!canCompare || diffBusy}
              title={canAuthor ? 'Diff the two selected versions' : 'studio_author is required'}
            >
              {diffBusy ? 'Comparing…' : 'Compare versions'}
            </button>
            <button
              type="button"
              className="st-btn"
              onClick={() => void runPreview()}
              disabled={!canPreview || previewBusy}
              title={
                !canAuthor
                  ? 'studio_author is required'
                  : toVersion?.status !== 'published'
                    ? 'Pick a published target version'
                    : 'Show which active undertakings this target version affects'
              }
            >
              {previewBusy ? 'Checking…' : 'Migration preview'}
            </button>
            {!canAuthor && <span className="st-release-note mono">READ ONLY · studio_author not held</span>}
          </div>

          {diffError && (
            <p className="st-release-error mono" role="alert">{diffError}</p>
          )}

          {diff && (
            <div className="st-release-block">
              <div className="st-form-head">
                <span>Diff · {diff.from.code} v{diff.from.version} → v{diff.to.version}</span>
                <span className="st-observe-badge" data-tone={diff.consequential ? 'warn' : 'ok'}>
                  {diff.consequential ? 'consequential' : 'no consequential change'}
                </span>
              </div>
              <p className="st-release-note">{diff.note}</p>
              <dl className="st-release-diff">
                {diff.addedStages.length > 0 && (
                  <div>
                    <dt>Added stages</dt>
                    <dd>{diff.addedStages.map((s) => `${s.id} — ${s.label}`).join('; ')}</dd>
                  </div>
                )}
                {diff.removedStages.length > 0 && (
                  <div>
                    <dt>Removed stages</dt>
                    <dd>{diff.removedStages.map((s) => `${s.id} — ${s.label}`).join('; ')}</dd>
                  </div>
                )}
                {diff.changedStages.length > 0 && (
                  <div>
                    <dt>Changed stages</dt>
                    <dd>
                      {diff.changedStages.map((s) => `${s.label} (${changedFields(s.changes)})`).join('; ')}
                    </dd>
                  </div>
                )}
                {diff.addedTransitions.length > 0 && (
                  <div>
                    <dt>Added transitions</dt>
                    <dd>
                      {diff.addedTransitions.map((t) => `${t.from} → ${t.to} (${t.command})`).join('; ')}
                    </dd>
                  </div>
                )}
                {diff.removedTransitions.length > 0 && (
                  <div>
                    <dt>Removed transitions</dt>
                    <dd>
                      {diff.removedTransitions.map((t) => `${t.from} → ${t.to} (${t.command})`).join('; ')}
                    </dd>
                  </div>
                )}
                {diff.changedTransitions.length > 0 && (
                  <div>
                    <dt>Changed transitions</dt>
                    <dd>
                      {diff.changedTransitions
                        .map((t) => `${t.from} → ${t.to} (${changedFields(t.changes)})`)
                        .join('; ')}
                    </dd>
                  </div>
                )}
                {diff.addedEvidence.length > 0 && (
                  <div>
                    <dt>Added evidence</dt>
                    <dd>{diff.addedEvidence.join('; ')}</dd>
                  </div>
                )}
                {diff.removedEvidence.length > 0 && (
                  <div>
                    <dt>Removed evidence</dt>
                    <dd>{diff.removedEvidence.join('; ')}</dd>
                  </div>
                )}
                {!diff.consequential && (
                  <div>
                    <dt>Changes</dt>
                    <dd>No differences detected between these versions.</dd>
                  </div>
                )}
              </dl>
            </div>
          )}

          {previewError && (
            <p className="st-release-error mono" role="alert">{previewError}</p>
          )}

          {preview && (
            <div className="st-release-block">
              <div className="st-form-head">
                <span>
                  Migration preview · target {preview.targetWorkflow.code} v{preview.targetWorkflow.version}
                </span>
                <span className="st-observe-badge" data-tone={preview.allSafe ? 'ok' : 'bad'}>
                  {preview.allSafe ? 'all safe' : 'manual intervention'}
                </span>
              </div>
              <p className="st-release-note">{preview.note}</p>
              <p className="st-release-count mono">
                {preview.activeUndertakings} active undertaking(s) outside this version
              </p>
              {preview.affected.length > 0 && (
                <table className="st-observe-table">
                  <thead>
                    <tr>
                      <th>Undertaking</th>
                      <th>Current version</th>
                      <th>Current stage</th>
                      <th>Stage safe</th>
                      <th>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.affected.map((row) => (
                      <tr key={row.undertakingId} data-tone={row.stageSafe ? undefined : 'bad'}>
                        <td className="mono">{row.undertakingCode}</td>
                        <td className="mono">v{row.currentVersion}</td>
                        <td className="mono">{row.currentStage}</td>
                        <td>{row.stageSafe ? 'yes' : 'no'}</td>
                        <td>{row.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          <div className="st-release-block">
            <div className="st-form-head">
              <span>Versions · {code}</span>
              <span className="mono">{versions.length}</span>
            </div>
            <table className="st-observe-table">
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Status</th>
                  <th>Published</th>
                  <th aria-hidden="true" />
                </tr>
              </thead>
              <tbody>
                {versions.map((item) => (
                  <tr key={item.id}>
                    <td className="mono">{item.id}</td>
                    <td>{item.status}</td>
                    <td className="mono">{item.publishedAt ? item.publishedAt.slice(0, 10) : '—'}</td>
                    <td>
                      {item.status === 'published' && (
                        <button
                          type="button"
                          className="st-btn"
                          onClick={() => void runArchive(item)}
                          disabled={!canPublish || archiveBusy !== null}
                          title={
                            canPublish
                              ? 'Stop this version from being used by new undertakings'
                              : 'studio_publish is required'
                          }
                        >
                          {archiveBusy === item.id ? 'Archiving…' : 'Archive'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="st-ledger-note mono">
              <AlertTriangle size={11} aria-hidden="true" /> Archiving changes which version new undertakings use. Existing work stays pinned to the version it started on.
            </p>
          </div>
        </>
      )}
    </div>
  );
}

/* -- Packs view ------------------------------------------------------------- */

function PacksView({ extensions }: { extensions: StudioExtension[] }) {
  const grouped = useMemo(() => {
    const map = new Map<StudioExtension['kind'], StudioExtension[]>();
    for (const extension of extensions) {
      const list = map.get(extension.kind) ?? [];
      list.push(extension);
      map.set(extension.kind, list);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [extensions]);

  if (extensions.length === 0) {
    return (
      <div className="st-ledger">
        <p className="st-console-empty mono">no domain packs published</p>
      </div>
    );
  }

  return (
    <div className="st-ledger">
      {grouped.map(([kind, items], index) => (
        <div className="st-ledger-block" key={kind}>
          <div className="st-form-head">
            <span>
              {String(index + 1).padStart(2, '0')} / {PACK_LABEL[kind] ?? kind}
            </span>
            <span className="mono">{String(items.length).padStart(2, '0')}</span>
          </div>
          <table>
            <thead>
              <tr>
                <th>Pack</th>
                <th>Domain</th>
                <th>Version</th>
                <th>Status</th>
                <th>Config keys</th>
              </tr>
            </thead>
            <tbody>
              {items.map((extension) => (
                <tr key={extension.id}>
                  <th scope="row">{extension.name}</th>
                  <td className="mono">{extension.domainPackId}</td>
                  <td className="mono">v{extension.version}</td>
                  <td>
                    <Chip label={extension.status} tone={toneForState(extension.status)} plain />
                  </td>
                  <td className="mono">{Object.keys(extension.config ?? {}).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <p className="st-ledger-note mono">
        <AlertTriangle size={11} aria-hidden="true" /> A pack specialises the shared kernel. It never redefines person, authority, evidence or settlement.
      </p>
    </div>
  );
}
