import { Fragment } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  ArrowRight,
  Cpu,
  Database,
  Fingerprint,
  GitBranch,
  Globe,
  Layers,
  Lock,
  Moon,
  Network,
  PanelLeft,
  PanelLeftClose,
  Radio,
  Search,
  Shield,
  Sliders,
  Smartphone,
  Sun,
  Users,
  Workflow,
  X,
} from './components/icons';
import type {
  BootstrapPayload,
  UndertakingDossier,
  VerifiableEvidenceBundle,
} from '../shared/types';
import { AptLabsMark } from './components/AptLabsMark';
import { EntrySurface } from './components/EntrySurface';
import { LandingSurface } from './components/LandingSurface';
import { ErrorBoundary } from './components/ErrorBoundary';
import { api } from './api';
import {
  FourAxisPips,
  MonogramAvatar,
  toneForState,
} from './components/EpistemicUI';
import type { UndertakingStratum } from './components/UndertakingWorkspace';
import { WorkspaceOverview } from './components/WorkspaceOverview';
import { PilotModules, type PilotModule } from './components/PilotModules';
import { CommonsModule } from './components/CommonsModule';
import { NetworkModule } from './components/NetworkModule';
import { WorkbenchModule } from './components/WorkbenchModule';
import { RecordsModule } from './components/RecordsModule';
import { IntelligenceWorkbench } from './components/IntelligenceWorkbench';
import { StudioSurface } from './components/StudioSurface';
import { OnboardSurface } from './components/OnboardSurface';
import { ConnectSurface, FieldModeSurface } from './components/ConnectAndField';
import {
  CommandPalette,
  type InspectedEntity,
} from './components/InspectorAndPalette';
import { ProfilePanel } from './components/ProfilePanel';

type ModuleId = 'operate' | 'studio' | 'connect';
type OperateModule = 'overview' | 'onboard' | 'commons' | 'network' | 'workbench' | 'records' | 'intelligence';
type StudioTab = 'workflows' | 'packs' | 'ontology' | 'authority' | 'ai_connectors';
type ConnectTab = 'flows' | 'capital' | 'portal' | 'outbox' | 'vc_verifier';

interface ToastItem {
  id: number;
  message: string;
  tone: 'ok' | 'error';
}

const MODULE_META: Record<ModuleId, { title: string; tag: string }> = {
  operate: { title: 'Operate', tag: '' },
  studio: { title: 'Studio', tag: 'CONFIGURE' },
  connect: { title: 'Connect', tag: 'INTEROP' },
};

const OPERATE_LABEL: Record<OperateModule, string> = {
  overview: 'Today',
  onboard: 'Onboard',
  commons: 'Community',
  network: 'Network',
  workbench: 'My work',
  records: 'Records',
  intelligence: 'Intelligence',
};

const STUDIO_TAB_LABEL: Record<StudioTab, string> = {
  workflows: 'Workflow Runtime',
  packs: 'Domain Packs',
  ontology: 'Ontology & Forms',
  authority: 'Authority & SoD',
  ai_connectors: 'AI & Connectors',
};

const CONNECT_TAB_LABEL: Record<ConnectTab, string> = {
  flows: 'Integration Flows',
  capital: 'Proof-to-Capital Rail',
  portal: 'Partner Portal',
  outbox: 'Outbox & Webhooks',
  vc_verifier: 'W3C VC Verifier',
};

const STRATUM_LABEL: Record<UndertakingStratum, string> = {
  brief: 'Brief & Intent',
  mandate: 'Mandate & Decisions',
  commitments: 'Commitments',
  work: 'Work & Schedule',
  resources: 'Resources & Custody',
  assurance: 'Evidence & Assurance',
  value: 'Outcomes & Value',
  memory: 'Memory & Lineage',
};

function normalizeOperateSlug(slug: string): OperateModule {
  switch (slug) {
    case 'commons':
    case 'explore':
      return 'commons';
    case 'network':
      return 'network';
    case 'workbench':
    case 'undertakings':
      return 'workbench';
    case 'onboard':
      return 'onboard';
    case 'records':
    case 'assurance':
      return 'records';
    case 'intelligence':
      return 'intelligence';
    default:
      return 'overview';
  }
}

export function App() {
  const [actorId, setActorId] = useState<string>('ACT-KEMOLY');
  // Entry gate: landing → demo access → workspace. Deliberately in-memory only;
  // there is no session and no persisted auth (see AGENTS.md guardrails).
  const [entryStage, setEntryStage] = useState<'landing' | 'access' | 'workspace'>('landing');
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [moduleId, setModuleId] = useState<ModuleId>('operate');
  const [operateModule, setOperateModule] = useState<OperateModule>('overview');
  const [studioTab, setStudioTab] = useState<StudioTab>('workflows');
  const [connectTab, setConnectTab] = useState<ConnectTab>('capital');
  const [fieldMode, setFieldMode] = useState(false);
  const [deepOverview, setDeepOverview] = useState(false);
  const [selectedAssetId, setSelectedAssetId] = useState<string>('ASSET-BENBENOS');

  const [selectedUndertakingId, setSelectedUndertakingId] = useState<string>('UND-2026-0418');
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>('WF-FAC-2.2-DRAFT');
  const [activeStratum, setActiveStratum] = useState<UndertakingStratum>('assurance');
  const [dossier, setDossier] = useState<UndertakingDossier | null>(null);
  const [inspected, setInspected] = useState<InspectedEntity | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const [navOpen, setNavOpen] = useState(() => !window.matchMedia('(max-width: 880px)').matches);

  // The navigator's initial state is read once at mount; without this it stays open
  // when the window narrows, and its 220px column covers the canvas entirely.
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 880px)');
    const sync = () => setNavOpen(!mq.matches);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  const [returnTo, setReturnTo] = useState<{ module: ModuleId; operate: OperateModule; studio: StudioTab; connect: ConnectTab; label: string } | null>(null);
  const [workbenchAssetView, setWorkbenchAssetView] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
    const [paletteOpen, setPaletteOpen] = useState(false);
  const [personaPopover, setPersonaPopover] = useState<'none' | 'topbar'>('none');
  const [agentDockOpen, setAgentDockOpen] = useState(true);
  const [profileOpen, setProfileOpen] = useState(false);
  const [theme, setTheme] = useState<'slate' | 'mineral'>('mineral');
      const monotonicActorId = String(actorId?.replace(/\D/g, '').slice(0, 4) ?? '0000');
  const actorName = data?.currentActor?.name ?? '';

    // ---------- Account & Settings panel (profile head from bottom-left rail) ----------
  // Uses the imported ProfilePanel component from ./components/ProfilePanel
  interface AgentMsg {
    id: number;
    from: 'user' | 'agent';
    text: string;
  }
  const [agentMessages, setAgentMessages] = useState<AgentMsg[]>([
    {
      id: 1,
      from: 'agent',
      text: `Signed in as ${'you'}. Ask me about your open work, records, or people — or tell me what to do next.`,
    },
  ]);
  const [agentDraft, setAgentDraft] = useState('');
  const agentMsgSeq = useRef(1);

  const replyFromAgent = useCallback(
    (input: string, ctx: { actor: string; module: string; openWork: number; records: number; openOpps: number }) => {
      const t = input.toLowerCase();
      const nav = (m: OperateModule, steer = '') => {
        setModuleId('operate');
        setOperateModule(m);
        return steer;
      };
      if (/\b(work|undertak|task|open|queue|desk|today)\b/.test(t)) {
        return nav(
          'workbench',
          `You have ${ctx.openWork} open item${ctx.openWork === 1 ? '' : 's'} on your desk right now. I've switched to My work — press J/K to step through them, or tell me which one to open.`
        );
      }
      if (/\b(record|note|knowledge|learn|entry|capture)\b/.test(t)) {
        return nav(
          'records',
          `Records holds ${ctx.records} captured item${ctx.records === 1 ? '' : 's'} for you. I've opened Records — you can add a new record there.`
        );
      }
      if (/\b(people|team|member|who|partner|community|opportunity|idea)\b/.test(t)) {
        return nav(
          'commons',
          `Community surfaces ${ctx.openOpps} open opportunit${ctx.openOpps === 1 ? 'y' : 'ies'} across your organisations. I've opened it — switch between People, Opportunities and Knowledge with the tabs.`
        );
      }
      if (/\b(what|who|status|where|how)\b/.test(t)) {
        return `As ${ctx.actor}, you're in ${ctx.module}. ${ctx.openWork} open item${ctx.openWork === 1 ? '' : 's'} on your desk and ${ctx.records} record${ctx.records === 1 ? '' : 's'} in Records. Tell me where to focus and I'll move there.`;
      }
      return `Got it. I can steer you across Today, My work, Community and Records, or open a specific item. Say "my open work" to see your desk, "add a record" to capture something, or "who's in the network" for people.`;
    },
    []
  );

  const sendAgentMessage = useCallback(() => {
    const text = agentDraft.trim();
    if (!text) return;
    const seq = () => {
      agentMsgSeq.current += 1;
      return agentMsgSeq.current;
    };
    const userMsg: AgentMsg = { id: seq(), from: 'user', text };
    const ctx = {
      actor: data?.currentActor?.name ?? 'you',
      module: MODULE_META[moduleId].title,
      openWork: data?.undertakings?.length ?? 0,
      records: data?.human?.ideas?.length ?? 0,
      openOpps: data?.human?.opportunities?.filter((o) => o.status === 'open').length ?? 0,
    };
    const reply = replyFromAgent(text, ctx);
    const agentMsg: AgentMsg = { id: seq(), from: 'agent', text: reply };
    setAgentMessages((m) => [...m, userMsg, agentMsg].slice(-24));
    setAgentDraft('');
  }, [agentDraft, data, moduleId, replyFromAgent]);
  // Beginner-friendly default: advanced surfaces (Studio + deep Operate modules)
  // are locked. Toggle to unlock. Persisted locally.
  const [advancedMode, setAdvancedMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('aptlabs.advanced') === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('aptlabs.advanced', advancedMode ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [advancedMode]);
  // Keep the workspace on a beginner-safe surface when advanced mode is off.
  useEffect(() => {
    if (advancedMode) return;
    if (moduleId === 'studio' || moduleId === 'connect') {
      setModuleId('operate');
      setOperateModule('overview');
    }
    if (
      moduleId === 'operate' &&
      (operateModule === 'onboard' ||
        operateModule === 'network' ||
        operateModule === 'intelligence')
    ) {
      setOperateModule('overview');
    }
  }, [advancedMode, moduleId, operateModule]);
  const [exportedVc, setExportedVc] = useState<VerifiableEvidenceBundle | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((message: string, tone: 'ok' | 'error' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const refreshAll = useCallback(
    async (targetActorId = actorId, targetUndId = selectedUndertakingId) => {
      const boot = await api.bootstrap(targetActorId);
      setData(boot);
      const validUnd =
        boot.undertakings.find((u) => u.id === targetUndId)?.id ?? boot.undertakings[0]?.id;
      if (validUnd) {
        setSelectedUndertakingId(validUnd);
        const d = await api.getUndertaking(validUnd, targetActorId);
        setDossier(d);
      } else {
        setDossier(null);
      }
      return boot;
    },
    [actorId, selectedUndertakingId]
  );

  // Resume a signed-in session on load; the workspace is not shown without one.
  useEffect(() => {
    let cancelled = false;
    api
      .session()
      .then((session) => {
        if (cancelled) return;
        setActorId(session.actorId);
        setEntryStage('workspace');
      })
      .catch(() => {
        /* no session: stay at the entry gate */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (entryStage !== 'workspace') return;
    setLoadError(null);
    refreshAll(actorId, selectedUndertakingId).catch((e) => {
      setLoadError(e.message || 'Unable to load the workspace.');
    });
  }, [actorId, entryStage]);

  useEffect(() => {
    if (!selectedUndertakingId || !data) return;
    if (!data.undertakings.some((u) => u.id === selectedUndertakingId)) return;
    api
      .getUndertaking(selectedUndertakingId, actorId)
      .then((d) => {
        setDossier(d);
        setInspected(null);
      })
      .catch((e) => pushToast(e.message, 'error'));
  }, [selectedUndertakingId]);

  // Global Keyboard Grammar: ⌘K / Ctrl+K, [ (nav), I (inspector), J/K (undertaking), 1-5 (Operate modules), Esc
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        setPaletteOpen(false);
        setPersonaPopover('none');
        return;
      }
      if (inInput || paletteOpen) return;

      if (e.key === '[') {
        setNavOpen((v) => !v);
      } else if (
        moduleId === 'operate' &&
        operateModule === 'workbench' &&
        data &&
        (e.key.toLowerCase() === 'j' || e.key.toLowerCase() === 'k')
      ) {
        const idx = data.undertakings.findIndex((u) => u.id === selectedUndertakingId);
        if (idx >= 0) {
          const nextIdx =
            e.key.toLowerCase() === 'j'
              ? Math.min(data.undertakings.length - 1, idx + 1)
              : Math.max(0, idx - 1);
          setSelectedUndertakingId(data.undertakings[nextIdx].id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [data, moduleId, operateModule, paletteOpen, selectedUndertakingId]);

  const handleExecuteCommand = useCallback(
    async (command: string, payload: Record<string, unknown>) => {
      try {
        const res = await api.executeCommand(actorId, command, payload);
        const targetUnd =
          typeof res.result?.undertakingId === 'string'
            ? res.result.undertakingId
            : selectedUndertakingId;
        await refreshAll(actorId, targetUnd);
        pushToast(`Committed "${command}" · sealed to provenance chain.`);
        return res;
      } catch (err: any) {
        pushToast(err.message || `Command ${command} rejected by runtime`, 'error');
        throw err;
      }
    },
    [actorId, pushToast, refreshAll, selectedUndertakingId]
  );

  const handleExportVcToVerifier = useCallback(
    async (claimId: string) => {
      try {
        const bundle = await api.exportVcBundle(claimId, actorId);
        setExportedVc(bundle);
        setModuleId('connect');
        setConnectTab('vc_verifier');
        pushToast(`Loaded Ed25519 W3C VC 2.0 bundle for ${claimId} into Connect Verifier.`);
        return bundle;
      } catch (err: any) {
        pushToast(err.message, 'error');
      }
    },
    [actorId, pushToast]
  );

  const handleOpenUndertaking = useCallback(
    (undertakingId: string, stratum: UndertakingStratum = 'brief') => {
      setReturnTo({ module: moduleId, operate: operateModule, studio: studioTab, connect: connectTab, label: moduleId === 'operate' ? OPERATE_LABEL[operateModule] : MODULE_META[moduleId].title });
      setWorkbenchAssetView(false);
      setFieldMode(false);
      setModuleId('operate');
      setOperateModule('workbench');
      setSelectedUndertakingId(undertakingId);
      setActiveStratum(stratum);
    },
    [moduleId, operateModule, studioTab, connectTab]
  );

  const handleOpenPilotWorkbench = useCallback(() => {
    setModuleId('operate');
    setOperateModule('workbench');
  }, []);

  const handleSwitchPersona = useCallback(
    (nextActorId: string) => {
      setActorId(nextActorId);
      setPersonaPopover('none');
      setInspected(null);
      const found = data?.actors.find((a) => a.id === nextActorId);
      if (found) {
        pushToast(`Sovereignty → ${found.name} (${found.institutionName ?? found.institutionId})`);
      }
    },
    [data, pushToast]
  );

  if (entryStage === 'landing') {
    // The landing is our own surface, not a static page: it hands straight to
    // the session-bound access step.
    return <LandingSurface onEnter={() => setEntryStage('access')} />;
  }

  if (entryStage !== 'workspace') {
    return (
      <EntrySurface
        stage={entryStage}
        onStage={(next) => setEntryStage(next)}
        onEnter={(nextActorId) => {
          setActorId(nextActorId);
          setEntryStage('workspace');
        }}
      />
    );
  }

  if (!data) {
    return (
      <div
        style={{
          height: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg-canvas)',
          fontFamily: 'var(--font-mono)',
          fontSize: 11,
          letterSpacing: '0.12em',
          color: 'var(--ink-tertiary)',
        }}
      >
        {loadError ? (
          <div role="alert" style={{ textAlign: 'center', padding: 24 }}>
            <p>Could not load the workspace: {loadError}</p>
            <button className="btn" onClick={() => { setLoadError(null); refreshAll().catch((e) => setLoadError(e.message || 'Unable to load the workspace.')); }}>Retry</button>
          </div>
        ) : (
          <div className="loading-skeleton" aria-busy="true">
            <span className="skeleton skeleton-title" />
            <span className="skeleton skeleton-card" />
            <span className="skeleton skeleton-card" style={{ height: 96 }} />
            <span role="status" className="mono" style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              Loading workspace…
            </span>
          </div>
        )}
      </div>
    );
  }

  if (fieldMode) {
    return (
      <>
        <FieldModeSurface
          data={data}
          onExecuteCommand={handleExecuteCommand}
          onExitFieldMode={() => setFieldMode(false)}
        />
        <div className="toast-stack">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.tone === 'error' ? 'error' : ''}`}>
              <span>{t.message}</span>
            </div>
          ))}
        </div>
      </>
    );
  }

  const openExceptionsCount =
    data.sovereigntyStats.openEncumbranceCollisions + data.sovereigntyStats.openSyncConflicts;
  const contestedCount = data.claims.filter(
    (c) => c.assuranceState === 'contested' || c.claimType === 'contradictory_account'
  ).length;
  const openNeedsCount = data.intentions.filter((i) => !i.undertakingId).length;
  const pendingOutboxCount = data.outbox.filter((o) => o.deliveryStatus !== 'delivered').length;
  const draftWorkflowsCount = data.workflows.filter((w) => w.status === 'draft').length;

  // Recursive breadcrumb computation
  const breadcrumbSegments: string[] = [MODULE_META[moduleId].title.toUpperCase()];
  if (moduleId === 'operate') {
    breadcrumbSegments.push(OPERATE_LABEL[operateModule]);
    if (operateModule === 'workbench' && dossier) {
      breadcrumbSegments.push(dossier.undertaking.code, STRATUM_LABEL[activeStratum]);
    }
  } else if (moduleId === 'studio') {
    breadcrumbSegments.push(STUDIO_TAB_LABEL[studioTab]);
    if (studioTab === 'workflows') {
      const wf = data.workflows.find((w) => w.id === selectedWorkflowId);
      if (wf) breadcrumbSegments.push(`${wf.code}@${wf.version}`);
    }
  } else {
    breadcrumbSegments.push(CONNECT_TAB_LABEL[connectTab]);
  }

  return (
    <div className="shell">
      {/* ====================================================================
          PLANE 0: LEFTMOST MODULE RAIL (OPERATE · STUDIO · CONNECT)
          ==================================================================== */}
      <nav className="module-rail" aria-label="Sovereign Environments">
        <button
          className="rail-brand"
          onClick={() => setEntryStage('landing')}
          title="APT-LABS · Back to landing"
          aria-label="APT-LABS home"
        >
          <AptLabsMark size={24} />
        </button>

        <div className="rail-modules" role="tablist" aria-orientation="vertical">
          <button
            role="tab"
            aria-selected={moduleId === 'operate'}
            data-module="operate"
            className={`rail-module-btn ${moduleId === 'operate' ? 'active' : ''}`}
            onClick={() => {
              setModuleId('operate');
              setNavOpen(true);
            }}
            title="Operate — 01 Commons · 02 Network · 03 Workbench · 04 Records · 05 Intelligence"
          >
            <Layers size={17} strokeWidth={1.6} />
            <span className="rail-module-label">Operate</span>
            {(openExceptionsCount > 0 || contestedCount > 0) && (
              <span className={`rail-pip ${openExceptionsCount > 0 ? 'breach' : ''}`} />
            )}
          </button>

          {advancedMode && (
            <button
              role="tab"
              aria-selected={moduleId === 'studio'}
              data-module="studio"
              className={`rail-module-btn ${moduleId === 'studio' ? 'active' : ''}`}
              onClick={() => {
                setModuleId('studio');
                setNavOpen(true);
              }}
              title="Studio — Create and configure workflows, packs, ontology & SoD"
            >
              <GitBranch size={17} strokeWidth={1.6} />
              <span className="rail-module-label">Studio</span>
              {draftWorkflowsCount > 0 && <span className="rail-pip" />}
            </button>
          )}

          {advancedMode && (
            <button
              role="tab"
              aria-selected={moduleId === 'connect'}
              data-module="connect"
              className={`rail-module-btn ${moduleId === 'connect' ? 'active' : ''}`}
              onClick={() => {
                setModuleId('connect');
                setNavOpen(true);
              }}
              title="Connect — Capability flows, partner portal, outbox & W3C VC 2.0"
            >
              <Globe size={17} strokeWidth={1.6} />
              <span className="rail-module-label">Connect</span>
              {pendingOutboxCount > 0 && <span className="rail-pip" />}
            </button>
          )}
        </div>

        <div className="rail-spacer" />

        <div className="rail-dock">
          <button
            className={`rail-icon-btn ${advancedMode ? 'active' : ''}`}
            onClick={() => setAdvancedMode((v) => !v)}
            title={advancedMode ? 'Lock advanced surfaces (Studio, Connect, Network, Intelligence, Onboard)' : 'Unlock advanced surfaces'}
            aria-label={advancedMode ? 'Lock advanced surfaces' : 'Unlock advanced surfaces'}
            aria-pressed={advancedMode}
          >
            <Lock size={15} strokeWidth={1.6} />
          </button>
          <button
            className="rail-icon-btn"
            onClick={() => setFieldMode(true)}
            title="Offline-First Field Mode"
          >
            <Smartphone size={15} strokeWidth={1.6} />
          </button>
          <button
            className="rail-icon-btn"
            onClick={() => setPaletteOpen(true)}
            title="Command Palette (⌘K)"
          >
            <Search size={15} strokeWidth={1.6} />
          </button>
          <button
            className="rail-icon-btn"
            onClick={() => setTheme((t) => (t === 'slate' ? 'mineral' : 'slate'))}
            title={`Switch to ${theme === 'slate' ? 'Daylight Mineral' : 'Signature Dark Instrument'}`}
            aria-label={`Switch to ${theme === 'slate' ? 'Daylight Mineral' : 'Signature Dark Instrument'}`}
            aria-pressed={theme === 'slate'}
          >
            {theme === 'slate' ? <Sun size={15} strokeWidth={1.6} /> : <Moon size={15} strokeWidth={1.6} />}
          </button>
          <button
            className="rail-icon-btn agent-dock-trigger"
            onClick={() => setAgentDockOpen((v) => !v)}
            title={agentDockOpen ? 'Close Agent Deck' : 'Open Agent Deck'}
            aria-label={agentDockOpen ? 'Close Agent Deck' : 'Open Agent Deck'}
            aria-expanded={agentDockOpen}
          >
            <Cpu size={15} strokeWidth={1.6} />
          </button>
          <button
            className="rail-icon-btn profile-trigger"
            onClick={() => setProfileOpen((v) => !v)}
            title="Account & Settings"
            aria-label="Account and settings"
            aria-expanded={profileOpen}
          >
            <span className="profile-mini-avatar-inline mono">{monotonicActorId}</span>
          </button>
        </div>
      </nav>

      {/* ====================================================================
          PLANE 1: RECURSIVE CONTEXT NAVIGATOR
          ==================================================================== */}
      {navOpen && (
        <aside className="context-nav" aria-label={`${MODULE_META[moduleId].title} Navigator`} onClick={(event) => {
          if (window.matchMedia('(max-width: 880px)').matches && (event.target as HTMLElement).closest('.nav-item, .rec-row')) setNavOpen(false);
        }}>
          <div className="pane-header">
            <div className="nav-module-heading">
              <span className="nav-module-word">{MODULE_META[moduleId].title}</span>
              {MODULE_META[moduleId].tag && <span className="nav-module-tag">{MODULE_META[moduleId].tag}</span>}
            </div>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => setNavOpen(false)}
              title="Collapse Navigator ([)"
              style={{ padding: 4 }}
            >
              <PanelLeftClose size={13} />
            </button>
          </div>

          <div className="nav-scroll">
            {/* OPERATE: OVERVIEW + FIVE WORKING MODULES */}
            {moduleId === 'operate' && (
              <>
                <div className="nav-group">
                  <button
                    className={`nav-item ${operateModule === 'overview' ? 'active' : ''}`}
                    onClick={() => {
                      setOperateModule('overview');
                      setDeepOverview(false);
                    }}
                  >
                    <span className="nav-item-left"><Layers size={13.5} strokeWidth={1.6} /> Today</span>
                  </button>

                  {advancedMode && (
                    <button className={`nav-item ${operateModule === 'onboard' ? 'active' : ''}`} onClick={() => { setReturnTo(null); setOperateModule('onboard'); }}>
                      <span className="nav-item-left"><Fingerprint size={13.5} strokeWidth={1.6} /> Onboard</span>
                    </button>
                  )}
                  <button className={`nav-item ${operateModule === 'workbench' ? 'active' : ''}`} onClick={() => { setWorkbenchAssetView(false); setReturnTo(null); setOperateModule('workbench'); }}>
                    <span className="nav-item-left"><Briefcase size={13.5} strokeWidth={1.6} /> My work</span>
                  </button>
                  <button
                    className={`nav-item ${operateModule === 'commons' ? 'active' : ''}`}
                    onClick={() => setOperateModule('commons')}
                  >
                    <span className="nav-item-left">
                      <BookOpen size={13.5} strokeWidth={1.6} />
                      <span>Community</span>
                    </span>
                    <span className="nav-count">{data.human.ideas.length}</span>
                  </button>

                  <button className={`nav-item ${operateModule === 'records' ? 'active' : ''}`} onClick={() => setOperateModule('records')}>
                    <span className="nav-item-left"><Database size={13.5} strokeWidth={1.6} /> Records</span>
                  </button>
                  {advancedMode && (
                    <>
                      <div className="nav-section-head" style={{ paddingTop: 10 }}><span>MORE TOOLS</span></div>
                      <button
                        className={`nav-item ${operateModule === 'network' ? 'active' : ''}`}
                        onClick={() => setOperateModule('network')}
                      >
                        <span className="nav-item-left">
                          <Network size={13.5} strokeWidth={1.6} />
                          <span>Network</span>
                        </span>
                        <span className="nav-count">
                          {data.human.opportunities.filter((o) => o.status === 'open').length}
                        </span>
                      </button>

                      <button
                        className={`nav-item ${operateModule === 'intelligence' ? 'active' : ''}`}
                        onClick={() => setOperateModule('intelligence')}
                      >
                        <span className="nav-item-left">
                          <Cpu size={13.5} strokeWidth={1.6} />
                          <span>Intelligence</span>
                        </span>

                      </button>
                    </>
                  )}
                </div>

              </>
            )}

            {/* STUDIO: CREATE & CONFIGURE */}
            {moduleId === 'studio' && (
              <>
                <div className="nav-group">
                  <button
                    className={`nav-item ${studioTab === 'workflows' ? 'active' : ''}`}
                    onClick={() => setStudioTab('workflows')}
                  >
                    <span className="nav-item-left"><GitBranch size={13.5} strokeWidth={1.6} /> Workflow Runtime</span>
                    <span className="nav-count">{data.workflows.length}</span>
                  </button>
                  <button
                    className={`nav-item ${studioTab === 'packs' ? 'active' : ''}`}
                    onClick={() => setStudioTab('packs')}
                  >
                    <span className="nav-item-left"><Layers size={13.5} strokeWidth={1.6} /> Domain Packs</span>
                    <span className="nav-count">3</span>
                  </button>
                  <button
                    className={`nav-item ${studioTab === 'ontology' ? 'active' : ''}`}
                    onClick={() => setStudioTab('ontology')}
                  >
                    <span className="nav-item-left"><Sliders size={13.5} strokeWidth={1.6} /> Ontology &amp; Forms</span>
                  </button>
                  <button
                    className={`nav-item ${studioTab === 'authority' ? 'active' : ''}`}
                    onClick={() => setStudioTab('authority')}
                  >
                    <span className="nav-item-left"><Shield size={13.5} strokeWidth={1.6} /> Authority &amp; SoD</span>
                  </button>
                  <button
                    className={`nav-item ${studioTab === 'ai_connectors' ? 'active' : ''}`}
                    onClick={() => setStudioTab('ai_connectors')}
                  >
                    <span className="nav-item-left"><Cpu size={13.5} strokeWidth={1.6} /> AI &amp; Connectors</span>
                  </button>
                </div>

                <div className="nav-divider" />

                <div className="nav-group" style={{ flex: 1 }}>
                  <div className="nav-section-head">
                    <span>WORKFLOW DEFINITIONS</span>
                    <span>{data.workflows.length}</span>
                  </div>
                  {data.workflows.map((wf) => {
                    const isSelected = studioTab === 'workflows' && wf.id === selectedWorkflowId;
                    return (
                      <button
                        key={wf.id}
                        className={`rec-row ${isSelected ? 'active' : ''}`}
                        onClick={() => {
                          setStudioTab('workflows');
                          setSelectedWorkflowId(wf.id);
                        }}
                      >
                        <div className="rec-row-top">
                          <span className="rec-row-code">{wf.code}@{wf.version}</span>
                          <span className={`ep-pip ${toneForState(wf.status)}`} title={wf.status} />
                        </div>
                        <div className="rec-row-title">{wf.name}</div>
                        <div className="rec-row-sub">
                          <span>{wf.status.toUpperCase()}</span>
                          <span>{wf.stages.length} stages</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {/* CONNECT: CAPABILITY FLOWS & INTEROPERABILITY */}
            {moduleId === 'connect' && (
              <>
                <div className="nav-group">
                  <button
                    className={`nav-item ${connectTab === 'flows' ? 'active' : ''}`}
                    onClick={() => setConnectTab('flows')}
                  >
                    <span className="nav-item-left"><Workflow size={13.5} strokeWidth={1.6} /> Integration Flows</span>
                    <span className="nav-count">5</span>
                  </button>
                  <button
                    className={`nav-item ${connectTab === 'capital' ? 'active' : ''}`}
                    onClick={() => setConnectTab('capital')}
                  >
                    <span className="nav-item-left"><Shield size={13.5} strokeWidth={1.6} /> Proof-to-Capital Rail</span>
                    <span className="nav-count">{data.ppe.capitalPackets.length}</span>
                  </button>
                  <button
                    className={`nav-item ${connectTab === 'portal' ? 'active' : ''}`}
                    onClick={() => setConnectTab('portal')}
                  >
                    <span className="nav-item-left"><Users size={13.5} strokeWidth={1.6} /> Partner Portal</span>
                  </button>
                  <button
                    className={`nav-item ${connectTab === 'outbox' ? 'active' : ''}`}
                    onClick={() => setConnectTab('outbox')}
                  >
                    <span className="nav-item-left"><Radio size={13.5} strokeWidth={1.6} /> Outbox &amp; Webhooks</span>
                    {pendingOutboxCount > 0 && <span className="nav-count contested">{pendingOutboxCount}</span>}
                  </button>
                  <button
                    className={`nav-item ${connectTab === 'vc_verifier' ? 'active' : ''}`}
                    onClick={() => setConnectTab('vc_verifier')}
                  >
                    <span className="nav-item-left"><Fingerprint size={13.5} strokeWidth={1.6} /> W3C VC Verifier</span>
                  </button>
                </div>

                <div className="nav-divider" />

                <div className="nav-group" style={{ flex: 1 }}>
                  <div className="nav-section-head">
                    <span>ATTESTABLE CLAIMS</span>
                    <span>VC 2.0</span>
                  </div>
                  {data.claims.map((c) => (
                    <button
                      key={c.id}
                      className={`rec-row ${
                        connectTab === 'vc_verifier' && exportedVc?.credentialSubject?.claimCode === c.code
                          ? 'active'
                          : ''
                      }`}
                      onClick={() => handleExportVcToVerifier(c.id)}
                    >
                      <div className="rec-row-top">
                        <span className="rec-row-code">{c.code}</span>
                        <span className={`ep-pip ${toneForState(c.assuranceState)}`} title={c.assuranceState} />
                      </div>
                      <div className="rec-row-title">{c.title}</div>
                      <div className="rec-row-sub">
                        <span>{c.assuranceState.replace(/_/g, ' ')}</span>
                        <span>Ed25519</span>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

        </aside>
      )}

      {/* ====================================================================
          PLANE 2: PRIMARY CANVAS (FIVE CONNECTED MODULES OVER ONE KERNEL)
          ==================================================================== */}
      <main className="canvas-pane">
        <header className="topbar">
          <div className="topbar-left">
            {(!navOpen || window.matchMedia('(max-width: 880px)').matches) && (
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => setNavOpen((open) => !open)}
                aria-label={navOpen ? 'Close navigation' : 'Open navigation'}
                aria-expanded={navOpen}
                title="Toggle navigation"
                style={{ padding: 4, marginRight: 2 }}
              >
                <PanelLeft size={14} />
              </button>
            )}
            {returnTo && moduleId === 'operate' && operateModule === 'workbench' && (
              <button className="btn btn-sm btn-ghost" onClick={() => { setModuleId(returnTo.module); setOperateModule(returnTo.operate); setStudioTab(returnTo.studio); setConnectTab(returnTo.connect); setReturnTo(null); }}>
                ← {returnTo.label}
              </button>
            )}
            <nav className="crumb-trail" aria-label="Breadcrumb">
              {breadcrumbSegments.map((seg, i) => (
                <Fragment key={`${seg}-${i}`}>
                  {i > 0 && <span className="crumb-sep">/</span>}
                  <span
                    className={`${i === 0 ? 'crumb-module' : ''} ${i === breadcrumbSegments.length - 1 ? 'crumb-current' : ''}`.trim()}
                  >
                    {seg}
                  </span>
                </Fragment>
              ))}
            </nav>
          </div>

          <div className="topbar-right" style={{ gap: 10 }}>
            <button
              className="rail-icon-btn"
              onClick={() => setAgentDockOpen((v) => !v)}
              title={agentDockOpen ? 'Hide Assistant' : 'Show Assistant'}
              aria-label={agentDockOpen ? 'Hide Assistant' : 'Show Assistant'}
            >
              <Cpu size={15} strokeWidth={1.6} />
            </button>
          </div>
        </header>

        {/* OPERATE · MY DESK (SUBLIME GOLDEN-RATIO HOME, WITH 1-TAP ONTOLOGY VIEW) */}
        {moduleId === 'operate' && operateModule === 'overview' && (
          deepOverview ? (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
              <div style={{ padding: '10px 26px', borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="sublime-eyebrow">Homepage</span>
                <button className="btn-sublime-ghost" style={{ padding: '5px 12px', fontSize: 11.5 }} onClick={() => setDeepOverview(false)}>
                  ← Back to Today
                </button>
              </div>
              <WorkspaceOverview
                data={data}
                onOpenUndertaking={handleOpenUndertaking}
                onNavigate={(s, tab) => {
                  setModuleId(s);
                  if (s === 'operate') setOperateModule(normalizeOperateSlug(tab));
                  if (s === 'studio') setStudioTab(tab as StudioTab);
                  if (s === 'connect') setConnectTab(tab as ConnectTab);
                }}
                onExecuteCommand={handleExecuteCommand}
              />
            </div>
          ) : (
            <PilotModules
              module="today"
              onToast={pushToast}
              onNavigate={(m: PilotModule) => {
                setModuleId('operate');
                setOperateModule(m === 'today' ? 'overview' : m === 'community' ? 'commons' : m === 'work' ? 'workbench' : 'records');
              }}
            />
          )
        )}

        {/* OPERATE · ONBOARD (SESSION-BOUND LIVE DOMAIN) */}
        {moduleId === 'operate' && operateModule === 'onboard' && advancedMode && (
          <ErrorBoundary>
            <OnboardSurface onToast={pushToast} />
          </ErrorBoundary>
        )}

        {/* OPERATE · 01 COMMONS */}
        {moduleId === 'operate' && operateModule === 'commons' && (
          advancedMode ? (
          <ErrorBoundary>
          <CommonsModule
            data={data}
            onExecuteCommand={handleExecuteCommand}
            onOpenUndertaking={handleOpenUndertaking}
            onOpenWorkbench={handleOpenPilotWorkbench}
            onOpenIntelligencePpe={() => {
              setModuleId('operate');
              setOperateModule('intelligence');
            }}
          />
        </ErrorBoundary>
        ) : (
          <PilotModules
            module="community"
            onToast={pushToast}
            onNavigate={(m: PilotModule) => {
              setModuleId('operate');
              setOperateModule(m === 'today' ? 'overview' : m === 'community' ? 'commons' : m === 'work' ? 'workbench' : 'records');
            }}
          />
        )
        )}

        {/* OPERATE · 02 NETWORK */}
        {moduleId === 'operate' && operateModule === 'network' && advancedMode && (
          <ErrorBoundary>
          <NetworkModule
            data={data}
            onOpenUndertaking={handleOpenUndertaking}
            onSwitchPersona={handleSwitchPersona}
            onExecuteCommand={handleExecuteCommand}
            onOpenStudioPacks={() => {
              setModuleId('studio');
              setStudioTab('packs');
            }}
            onOpenIntelligencePpe={() => {
              setModuleId('operate');
              setOperateModule('intelligence');
            }}
          />
        </ErrorBoundary>
        )}

        {/* OPERATE · 03 WORKBENCH */}
        {moduleId === 'operate' && operateModule === 'workbench' && (
          advancedMode ? (
          <ErrorBoundary>
          <WorkbenchModule
            data={data}
            dossier={dossier}
            selectedAssetId={selectedAssetId}
            showSelectedAsset={workbenchAssetView}
            onSelectAsset={setSelectedAssetId}
            selectedUndertakingId={selectedUndertakingId}
            activeStratum={activeStratum}
            onSelectUndertaking={setSelectedUndertakingId}
            onChangeStratum={setActiveStratum}
            onExecuteCommand={handleExecuteCommand}
            onSelectInspect={(item) => {
              setInspected(item);
              setInspectorOpen(true);
            }}
            onExportVcToVerifier={handleExportVcToVerifier}
            onOpenCommonsBriefs={() => setOperateModule('commons')}
            onOpenCapitalRail={() => {
              setModuleId('connect');
              setConnectTab('capital');
            }}
            onOpenStudioPacks={() => {
              setModuleId('studio');
              setStudioTab('packs');
            }}
            onOpenIntelligencePpe={() => {
              setModuleId('operate');
              setOperateModule('intelligence');
            }}
          />
        </ErrorBoundary>
        ) : (
          <PilotModules
            module="work"
            onToast={pushToast}
            onNavigate={(m: PilotModule) => {
              setModuleId('operate');
              setOperateModule(m === 'today' ? 'overview' : m === 'community' ? 'commons' : m === 'work' ? 'workbench' : 'records');
            }}
          />
        )
        )}

        {/* OPERATE · 04 RECORDS */}
        {moduleId === 'operate' && operateModule === 'records' && (
          advancedMode ? (
          <ErrorBoundary>
          <RecordsModule
            data={data}
            onOpenUndertaking={handleOpenUndertaking}
            onExportVcToVerifier={handleExportVcToVerifier}
          />
        </ErrorBoundary>
        ) : (
          <PilotModules
            module="records"
            onToast={pushToast}
            onNavigate={(m: PilotModule) => {
              setModuleId('operate');
              setOperateModule(m === 'today' ? 'overview' : m === 'community' ? 'commons' : m === 'work' ? 'workbench' : 'records');
            }}
          />
        )
        )}

        {/* OPERATE · 05 INTELLIGENCE */}
        {moduleId === 'operate' && operateModule === 'intelligence' && advancedMode && (
          <ErrorBoundary>
          <IntelligenceWorkbench
            data={data}
            onOpenUndertaking={handleOpenUndertaking}
            onExecuteCommand={handleExecuteCommand}
            onOpenProductionCells={() => {
              setModuleId('operate');
              setOperateModule('workbench');
            }}
            onOpenCapitalRail={() => {
              setModuleId('connect');
              setConnectTab('capital');
            }}
            onSelectCitation={(cit) => {
              setInspected({
                entityType: cit.entityType,
                entityId: cit.entityId,
                code: cit.code,
                title: cit.label,
                subtitle: 'Cited by ACT-AI-GRAPH operational reasoning',
              });
              setInspectorOpen(true);
            }}
          />
        </ErrorBoundary>
        )}

        {/* STUDIO */}
        {moduleId === 'studio' && advancedMode && (
          <ErrorBoundary>
          <StudioSurface
            data={data}
            studioTab={studioTab}
            selectedWorkflowId={selectedWorkflowId}
            onSelectWorkflowId={setSelectedWorkflowId}
            onExecuteCommand={handleExecuteCommand}
          />
        </ErrorBoundary>
        )}

        {/* CONNECT */}
        {moduleId === 'connect' && (
          <ConnectSurface
            data={data}
            connectTab={connectTab}
            initialVcBundle={exportedVc}
            onExecuteCommand={handleExecuteCommand}
            onOpenUndertaking={handleOpenUndertaking}
            onSwitchPersona={handleSwitchPersona}
          />
        )}
      </main>

      {/* AGENT DECK — bottom-center, working assistant over the live session */}
      {agentDockOpen && (
        <section className="agent-dock agent-dock-center" aria-label="Assistant">
          <div className="agent-dock-head">
            <div className="agent-dock-title-row">
              <Cpu size={14} strokeWidth={1.6} />
              <span className="agent-dock-title">Assistant</span>
              <span className="agent-dock-status">
                <span className="agent-dock-status-dot agent-dock-status-live" aria-hidden="true" />
                Live
              </span>
            </div>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => setAgentDockOpen(false)}
              aria-label="Close Agent Deck"
              title="Close Agent Deck"
              style={{ padding: 3 }}
            >
              <X size={12} />
            </button>
          </div>
          <div className="agent-dock-thread" aria-live="polite">
            {agentMessages.map((m) => (
              <div key={m.id} className={`agent-dock-msg agent-dock-${m.from}`}>
                {m.text}
              </div>
            ))}
          </div>
          <div className="agent-dock-composer">
            <textarea
              className="agent-dock-input"
              aria-label="Message assistant"
              placeholder="Ask about your open work, records, people — or what to do next"
              rows={1}
              value={agentDraft}
              onChange={(e) => setAgentDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendAgentMessage();
                }
              }}
            />
            <button
              className="agent-dock-send"
              aria-label="Send message"
              title="Send"
              onClick={sendAgentMessage}
              disabled={!agentDraft.trim()}
            >
              <ArrowRight size={14} strokeWidth={2} style={{ transform: 'rotate(-90deg)' }} />
            </button>
          </div>
        </section>
      )}

      {/* FLOATING SOVEREIGNTY & PERSONA POPOVER */}
      {personaPopover !== 'none' && (
        <>
          <div
            style={{ position: 'fixed', inset: 0, zIndex: 85 }}
            onClick={() => setPersonaPopover('none')}
          />
          <div
            className="sovereignty-popover"
            style={{ top: 54, right: 24 }}
          >
            <div className="sovereignty-pop-head">
              <div>
                <div className="pane-title">SOVEREIGN JURISDICTION</div>
                <div style={{ fontSize: 11, color: 'var(--ink-secondary)', marginTop: 2 }}>
                  Backend-enforced visibility &amp; SoD authority
                </div>
              </div>
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => setPersonaPopover('none')}
                style={{ padding: 3 }}
              >
                <X size={12} />
              </button>
            </div>
            {data.actors
              .filter((a) => a.actorType !== 'ai_agent')
              .map((a) => (
                <button
                  key={a.id}
                  className={`persona-option ${a.id === actorId ? 'active' : ''}`}
                  onClick={() => handleSwitchPersona(a.id)}
                >
                  <MonogramAvatar monogram={a.monogram} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 550, fontSize: 12, color: 'var(--ink-primary)' }}>
                      {a.name}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>{a.role}</div>
                    <div className="mono" style={{ fontSize: 9.5, color: 'var(--ep-federated)', marginTop: 1 }}>
                      {a.institutionName}
                    </div>
                  </div>
                </button>
              ))}
            <div style={{ borderTop: '1px solid var(--border-hairline)', marginTop: 6, paddingTop: 6 }}>
              <button
                className="persona-option"
                onClick={async () => {
                  await api.logout().catch(() => undefined);
                  window.location.href = '/';
                }}
              >
                <span style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>Sign out</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* GLOBAL COMMAND PALETTE (⌘K) */}
      <CommandPalette
        open={paletteOpen}
        data={data}
        onClose={() => setPaletteOpen(false)}
        onOpenUndertaking={(id) => handleOpenUndertaking(id, 'brief')}
        onSwitchPersona={handleSwitchPersona}
        onNavigateSurface={(s, tab) => {
          setModuleId(s);
          setNavOpen(true);
          if (s === 'operate') setOperateModule(normalizeOperateSlug(tab));
          if (s === 'studio') setStudioTab(tab as StudioTab);
          if (s === 'connect') setConnectTab(tab as ConnectTab);
        }}
        onEnterFieldMode={() => setFieldMode(true)}
      />

            {/* TOAST NOTIFICATIONS */}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone === 'error' ? 'error' : ''}`}>
            <span>{t.message}</span>
          </div>
        ))}
      </div>

      {/* ACCOUNT & SETTINGS PANEL — opens from the bottom-left profile head */}
      {profileOpen && (
        <ProfilePanel
          data={data}
          name={actorName}
          actorId={actorId}
          advancedMode={advancedMode}
          onClose={() => setProfileOpen(false)}
          onToggleTheme={() => setTheme((t) => (t === 'slate' ? 'mineral' : 'slate'))}
          onToggleAdvanced={() => setAdvancedMode((v) => !v)}
        />
      )}

      {/* ESC closes both auxiliary panels */}
      {profileOpen && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 75 }}
          onClick={() => setProfileOpen(false)}
        />
      )}
    </div>
  );
}

export default App;
