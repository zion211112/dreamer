import { Fragment } from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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

import { ErrorBoundary } from './components/ErrorBoundary';
import { api } from './api';
import {
  FourAxisPips,
  MonogramAvatar,
  toneForState,
} from './components/EpistemicUI';
import { LandingSurface } from './components/LandingSurface';
import { NetworkModule } from './components/NetworkModule';
import { IntelligenceWorkbench } from './components/IntelligenceWorkbench';
import { StudioSurface } from './components/StudioSurface';
import { OperateSurface } from './operate/OperateSurface';
import './operate/operate.css';

import { ConnectSurface, FieldModeSurface } from './components/ConnectAndField';
import {
  CommandPalette,
  type InspectedEntity,
} from './components/InspectorAndPalette';
import { ProfilePanel } from './components/ProfilePanel';

type ModuleId = 'operate' | 'studio' | 'connect';
type OperateModule = 'today' | 'work' | 'community' | 'records' | 'network' | 'intelligence';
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
  today: 'Today',
  work: 'My work',
  community: 'Community',
  records: 'Records',
  network: 'Network',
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

function normalizeOperateSlug(slug: string): OperateModule {
  switch (slug) {
    case 'commons':
    case 'explore':
    case 'community':
      return 'community';
    case 'network':
      return 'network';
    case 'workbench':
    case 'undertakings':
    case 'work':
      return 'work';
    case 'records':
    case 'assurance':
      return 'records';
    case 'intelligence':
      return 'intelligence';
    default:
      return 'today';
  }
}

export function App() {
  const [actorId, setActorId] = useState<string>('ACT-NADIA');
  // Entry gate: landing → sign-in → workspace. Entry is only reachable with a
  // live session; the workspace reads at that session's actor scope.
  const [entryStage, setEntryStage] = useState<'landing' | 'access' | 'workspace'>('landing');
  // Set when the server says the session is gone, so the door can explain itself.
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [moduleId, setModuleId] = useState<ModuleId>('operate');
  const [operateModule, setOperateModule] = useState<OperateModule>('today');
  const [studioTab, setStudioTab] = useState<StudioTab>('workflows');
  const [connectTab, setConnectTab] = useState<ConnectTab>('capital');
  const [fieldMode, setFieldMode] = useState(false);
  const [selectedAssetId, setSelectedAssetId] = useState<string>('ASSET-BENBENOS');
  // Set when another surface asks to open a specific dossier; the operate
  // surface consumes it and then clears it.
  const [focusUndertakingId, setFocusUndertakingId] = useState<string | null>(null);
  // The dossier the work surface is showing. The shell mirrors it into the
  // address so a dossier can be linked to and a reload lands where it left off.
  const [openDossierId, setOpenDossierId] = useState<string | null>(null);
  const hashReady = useRef(false);

  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>('WF-FAC-2.2-DRAFT');
  const [inspected, setInspected] = useState<InspectedEntity | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);

  const [navOpen, setNavOpen] = useState(() => !window.matchMedia('(max-width: 880px)').matches);
  const navToggleRef = useRef<HTMLButtonElement | null>(null);

  // The navigator's initial state is read once at mount; without this it stays open
  // when the window narrows, and its 220px column covers the canvas entirely.
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 880px)');
    const sync = () => setNavOpen(!mq.matches);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  const [loadError, setLoadError] = useState<string | null>(null);
    const [paletteOpen, setPaletteOpen] = useState(false);
  const [personaPopover, setPersonaPopover] = useState<'none' | 'topbar'>('none');
  const [profileOpen, setProfileOpen] = useState(false);
  // The instrument's light is a preference, so it outlives the tab.
  const [theme, setTheme] = useState<'slate' | 'mineral'>(() => {
    try {
      return localStorage.getItem('aptlabs.theme') === 'slate' ? 'slate' : 'mineral';
    } catch {
      return 'mineral';
    }
  });
      const monotonicActorId = String(actorId?.replace(/\D/g, '').slice(0, 4) ?? '0000');
  const actorName = data?.currentActor?.name ?? '';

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
      setOperateModule('today');
    }
    if (
      moduleId === 'operate' &&
      (operateModule === 'network' || operateModule === 'intelligence')
    ) {
      setOperateModule('today');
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
    // The phone's address bar is part of the surface: keep its tint with the theme.
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'slate' ? '#141816' : '#f7f6f3');
    try {
      localStorage.setItem('aptlabs.theme', theme);
    } catch {
      /* a private window may refuse storage; the theme still applies */
    }
  }, [theme]);

  const refreshAll = useCallback(
    async (targetActorId = actorId) => {
      const boot = await api.bootstrap(targetActorId);
      setData(boot);
      return boot;
    },
    [actorId]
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

  // A 401 mid-session means the cookie is gone: send the reader back to the
  // door with the reason, rather than leaving a dead error note in a surface
  // that can no longer load anything.
  useEffect(() => {
    const onExpired = () => {
      setSessionNotice('Your session ended. Sign in again.');
      setEntryStage('access');
    };
    window.addEventListener('apt:session-expired', onExpired);
    return () => window.removeEventListener('apt:session-expired', onExpired);
  }, []);

  useEffect(() => {
    if (entryStage !== 'workspace') return;
    setLoadError(null);
    refreshAll(actorId).catch((e) => {
      setLoadError(e.message || 'Unable to load the workspace.');
    });
  }, [actorId, entryStage]);

  // Global keyboard grammar: ⌘K / Ctrl+K opens the palette, [ toggles the navigator, Esc closes.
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
        // On a phone the navigator is a drawer over the canvas, so Escape closes
        // it and hands focus back to the toggle that opened it; on a wide screen
        // it is a pane and there is nothing to dismiss.
        if (window.matchMedia('(max-width: 880px)').matches) {
          setNavOpen(false);
          window.setTimeout(() => navToggleRef.current?.focus(), 0);
        }
        return;
      }
      if (inInput || paletteOpen) return;

      if (e.key === '[') {
        setNavOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletteOpen]);

  const handleExecuteCommand = useCallback(
    async (command: string, payload: Record<string, unknown>) => {
      try {
        const res = await api.executeCommand(command, payload);
        await refreshAll(actorId);
        pushToast(`Committed "${command}" · sealed to provenance chain.`);
        return res;
      } catch (err: any) {
        pushToast(err.message || `Command ${command} rejected by runtime`, 'error');
        throw err;
      }
    },
    [actorId, pushToast, refreshAll]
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

  const handleOpenUndertaking = useCallback((undertakingId: string) => {
    setFieldMode(false);
    setFocusUndertakingId(undertakingId);
    setModuleId('operate');
    setOperateModule('work');
  }, []);

  // A workspace URL names a surface, and a dossier names its undertaking:
  // `#/records` or `#/work/UND-2026-0418`. Reads are one-time on entry and on a
  // hash change; writes replace rather than push, so the back button still
  // leaves the workspace instead of walking a trail of tabs.
  // Gate on "data is here", not on the data object itself: a refresh after a
  // command must not re-apply the stale hash and yank the user back to Today.
  const hasData = Boolean(data);
  useLayoutEffect(() => {
    if (entryStage !== 'workspace' || !hasData) return;
    const apply = () => {
      const match = window.location.hash.match(
        /^#\/(today|work|community|records|network|intelligence)(?:\/([A-Za-z0-9_-]+))?$/
      );
      if (!match) return;
      setModuleId('operate');
      if (match[1] === 'work' && match[2]) {
        handleOpenUndertaking(match[2]);
      } else {
        setOperateModule(match[1] as OperateModule);
      }
    };
    apply();
    hashReady.current = true;
    window.addEventListener('hashchange', apply);
    return () => window.removeEventListener('hashchange', apply);
  }, [entryStage, hasData, handleOpenUndertaking]);

  useEffect(() => {
    if (!hashReady.current || entryStage !== 'workspace' || moduleId !== 'operate' || !data) return;
    const next =
      operateModule === 'work' && openDossierId
        ? '#/work/' + openDossierId
        : '#/' + operateModule;
    if (window.location.hash === next) return;
    window.history.replaceState(null, '', next);
  }, [entryStage, moduleId, operateModule, openDossierId, data]);


  const handleOpenPilotWorkbench = useCallback(() => {
    setModuleId('operate');
    setOperateModule('work');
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
        notice={sessionNotice}
        onStage={(next) => {
          setSessionNotice(null);
          setEntryStage(next);
        }}
        onEnter={(nextActorId) => {
          setSessionNotice(null);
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
      {/* Keyboard travellers should not have to tab the rail every time. */}
      <a className="skip-link" href="#canvas">
        Skip to workspace
      </a>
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

        <nav className="rail-modules" aria-label="Workspace modules">
          <button
            aria-current={moduleId === 'operate' ? 'page' : undefined}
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
              aria-current={moduleId === 'studio' ? 'page' : undefined}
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
              aria-current={moduleId === 'connect' ? 'page' : undefined}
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
        </nav>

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
            aria-label="Open offline-first field mode"
          >
            <Smartphone size={15} strokeWidth={1.6} />
          </button>
          <button
            className="rail-icon-btn"
            onClick={() => setPaletteOpen(true)}
            title="Command Palette (⌘K)"
            aria-label="Open command palette"
            aria-haspopup="dialog"
            aria-keyshortcuts="Control+K Meta+K"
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
                    className={`nav-item ${operateModule === 'today' ? 'active' : ''}`}
                    onClick={() => setOperateModule('today')}
                  >
                    <span className="nav-item-left"><Layers size={13.5} strokeWidth={1.6} /> Today</span>
                  </button>

                  <button
                    className={`nav-item ${operateModule === 'work' ? 'active' : ''}`}
                    onClick={() => setOperateModule('work')}
                  >
                    <span className="nav-item-left"><Briefcase size={13.5} strokeWidth={1.6} /> My work</span>
                    <span className="nav-count">{data.undertakings.length}</span>
                  </button>
                  <button
                    className={`nav-item ${operateModule === 'community' ? 'active' : ''}`}
                    onClick={() => setOperateModule('community')}
                  >
                    <span className="nav-item-left">
                      <BookOpen size={13.5} strokeWidth={1.6} />
                      <span>Community</span>
                    </span>
                    <span className="nav-count">
                      {data.human.opportunities.filter((opportunity) => opportunity.status === 'open').length}
                    </span>
                  </button>

                  <button
                    className={`nav-item ${operateModule === 'records' ? 'active' : ''}`}
                    onClick={() => setOperateModule('records')}
                    title={
                      pendingOutboxCount > 0
                        ? `${pendingOutboxCount} outbox events still to dispatch`
                        : 'Append-only record of every governed action'
                    }
                  >
                    <span className="nav-item-left"><Database size={13.5} strokeWidth={1.6} /> Records</span>
                    {pendingOutboxCount > 0 && <span className="nav-count contested">{pendingOutboxCount}</span>}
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

                {studioTab === 'workflows' && (
                  <>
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

                {connectTab === 'vc_verifier' && (
                  <>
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
              </>
            )}
          </div>

        </aside>
      )}

      {/* ====================================================================
          PLANE 2: PRIMARY CANVAS (FIVE CONNECTED MODULES OVER ONE KERNEL)
          ==================================================================== */}
      <main className="canvas-pane" id="canvas" tabIndex={-1}>
        <header className="topbar">
          <div className="topbar-left">
            {(!navOpen || window.matchMedia('(max-width: 880px)').matches) && (
              <button
                ref={navToggleRef}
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


        </header>

        {/* One boundary below the chrome: a surface that fails to render leaves the
            rail, navigation and breadcrumb usable, and leaving the view resets it. */}
        <ErrorBoundary resetKey={moduleId + ':' + operateModule + ':' + connectTab + ':' + studioTab}>
        {/* OPERATE — task-first: Today, My work, Community, Records */}
        {moduleId === 'operate' &&
          (operateModule === 'today' ||
            operateModule === 'work' ||
            operateModule === 'community' ||
            operateModule === 'records') && (
            <div className="operate-scroll">
              <OperateSurface
                data={data}
                module={operateModule}
                onNavigate={(next) => setOperateModule(next)}
                onRefresh={async () => {
                  await refreshAll(actorId);
                }}
                notify={pushToast}
                focusUndertakingId={focusUndertakingId}
                onFocusConsumed={() => setFocusUndertakingId(null)}
                onDossierChange={setOpenDossierId}
              />
            </div>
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
              setOperateModule('work');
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
          </ErrorBoundary>
      </main>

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
        onOpenUndertaking={(id: string) => handleOpenUndertaking(id)}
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
          theme={theme === 'slate' ? 'slate' : 'light'}
          onClose={() => setProfileOpen(false)}
          onToggleTheme={() => setTheme((t) => (t === 'slate' ? 'mineral' : 'slate'))}
          onToggleAdvanced={() => setAdvancedMode((v) => !v)}
        />
      )}


    </div>
  );
}

export default App;