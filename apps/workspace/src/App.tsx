import { Fragment } from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  Cpu,
  Database,
  Globe,
  Handshake,
  Layers,
  List,
  Lock,
  Moon,
  Network,
  PanelLeft,
  PanelLeftClose,
  RefreshCw,
  Search,
  Sun,
  Wallet,
  Workflow,
  Wrench,
  X,
} from './components/icons';
import type { BootstrapPayload, VerifiableEvidenceBundle } from '../shared/types';
import { applyOptimistic, rollbackOptimistic } from './operate/optimistic';
import { AptLabsMark } from './components/AptLabsMark';
import { EntrySurface } from './components/EntrySurface';
import { ErrorBoundary } from './components/ErrorBoundary';
import { api, type PublicFeedPayload } from './api';
import { LandingSurface } from './components/LandingSurface';
import { OperateSurface } from './operate/OperateSurface';
import { ConnectSurface, type ConnectTab } from './operate/Connect';
import { StudioSurface } from './studio/StudioSurface';
import './operate/operate.css';
import './styles/connect.css';
import './styles/unlocked.css';
import { CommandPalette } from './components/InspectorAndPalette';
import { ProfilePanel } from './components/ProfilePanel';
import { ContextStrip } from './operate/ContextStrip';

type ModuleId = 'operate' | 'connect' | 'studio';
type OperateModule = 'today' | 'work' | 'community' | 'records' | 'network' | 'wallet';

interface ToastItem {
  id: number;
  message: string;
  tone: 'ok' | 'error';
}

const MODULE_META: Record<ModuleId, { title: string; tag: string }> = {
  operate: { title: 'Operate', tag: '' },
  connect: { title: 'Connect', tag: 'INTEGRATE' },
  studio: { title: 'Studio', tag: 'AUTHOR' },
};

const OPERATE_LABEL: Record<OperateModule, string> = {
  today: 'Today',
  work: 'My work',
  community: 'Community',
  records: 'Records',
  network: 'Network',
  wallet: 'Wallet',
};

/** Studio names its own surface; the crumb should not repeat the module word. */
const STUDIO_LABEL = 'Workflow compiler';

const CONNECT_LABEL: Record<ConnectTab, string> = {
  registry: 'Integrations',
  catalog: 'Catalog',
  connections: 'Connections',
  tools: 'Tools',
  data: 'Data',
  events: 'Events',
  keys: 'API keys',
  protocol: 'Protocol',
};

function normalizeOperateSlug(slug: string): OperateModule {
  switch (slug) {
    case 'network':
    case 'graph':
    case 'capacity':
      return 'network';
    case 'commons':
    case 'explore':
    case 'community':
      return 'community';
    case 'workbench':
    case 'undertakings':
    case 'work':
      return 'work';
    case 'records':
    case 'assurance':
      return 'records';
    default:
      return 'today';
  }
}

export function App() {
  const [actorId, setActorId] = useState<string>('');
  // Entry gate: landing → access (sign in) → workspace. Open work is free:
  // landing → unlocked → unlocked Operate page.
  const [entryStage, setEntryStage] = useState<'landing' | 'access' | 'unlocked' | 'workspace'>('landing');
  // Set when the server says the session is gone, so the door can explain itself.
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [moduleId, setModuleId] = useState<ModuleId>('operate');
  const [operateModule, setOperateModule] = useState<OperateModule>('today');
  const [connectTab, setConnectTab] = useState<ConnectTab>('registry');
  const [selectedAssetId, setSelectedAssetId] = useState<string>('ASSET-BENBENOS');
  const [focusUndertakingId, setFocusUndertakingId] = useState<string | null>(null);
  const [openDossierId, setOpenDossierId] = useState<string | null>(null);
  const hashReady = useRef(false);

  const [inspected, setInspected] = useState<{
    entityType: string;
    entityId: string;
    code: string;
    title: string;
    subtitle?: string;
  } | null>(null);

  const [navOpen, setNavOpen] = useState(() => !window.matchMedia('(max-width: 880px)').matches);
  const navToggleRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 880px)');
    const sync = () => setNavOpen(!mq.matches);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const [loadError, setLoadError] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [theme, setTheme] = useState<'slate' | 'mineral'>(() => {
    try {
      return localStorage.getItem('aptlabs.theme') === 'slate' ? 'slate' : 'mineral';
    } catch {
      return 'mineral';
    }
  });
  const actorName = data?.currentActor?.name ?? '';
  const actorInitials =
    actorName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '··';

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

  // Liveness for every module that reads the bootstrap payload: re-read on
  // return and every 30s, throttled so a focus storm cannot storm the kernel.
  useEffect(() => {
    if (entryStage !== 'workspace') return;
    let last = Date.now();
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - last < 15_000) return;
      last = Date.now();
      void refreshAll().catch(() => undefined);
    };
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [entryStage, refreshAll]);

  // Agent deck: a working assistant thread that grounds replies in the live session.
  const [agentDockOpen, setAgentDockOpen] = useState(true);
  interface AgentMsg {
    id: number;
    from: 'user' | 'agent';
    text: string;
  }
  const [agentMessages, setAgentMessages] = useState<AgentMsg[]>([
    {
      id: 1,
      from: 'agent',
      text: 'Ask about your work, records, or people — or tell me what to do next.',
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
          'work',
          `You have ${ctx.openWork} open item${ctx.openWork === 1 ? '' : 's'} on your desk right now. I've switched to My work — press J/K to step through them, or tell me which one to open.`
        );
      }
      if (/\b(record|note|knowledge|learn|entry|capture)\b/.test(t)) {
        return nav(
          'records',
          `Records holds ${ctx.records} captured item${ctx.records === 1 ? '' : 's'} for you. I've opened Records — you can add a new record there.`
        );
      }
      if (/\b(network|graph|capacity|connect|relationship|who knows|supplier|facility|workshop)\b/.test(t)) {
        return nav(
          'network',
          'Network is the relationship and capacity lens. I have opened it on Explore — pick an entity to read its standing, its connections and what you may do next. A capability match there means possibly relevant, nothing stronger.'
        );
      }
      if (/\b(people|team|member|who|partner|community|opportunity|idea)\b/.test(t)) {
        return nav(
          'community',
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

  // Whether a model provider is configured for this deployment. Until it is,
  // the deck answers from the payload it already holds and says so — it never
  // pretends to have asked a model.
  const [agentOnline, setAgentOnline] = useState<boolean | null>(null);
  const [agentThinking, setAgentThinking] = useState(false);

  // Asked only once a session exists. The route requires one, and its 401 was
  // otherwise read as an expired session — which sent every first-time visitor
  // straight from the landing to the sign-in door, and made the door untestable.
  useEffect(() => {
    if (entryStage !== 'workspace') return;
    api
      .agentConfig()
      .then((config) => setAgentOnline(config.configured))
      .catch(() => setAgentOnline(false));
  }, [entryStage]);

  const sendAgentMessage = useCallback(async () => {
    const text = agentDraft.trim();
    if (!text || agentThinking) return;
    const seq = () => {
      agentMsgSeq.current += 1;
      return agentMsgSeq.current;
    };
    const userMsg: AgentMsg = { id: seq(), from: 'user', text };
    setAgentMessages((m) => [...m, userMsg].slice(-24));
    setAgentDraft('');

    const ctx = {
      actor: data?.currentActor?.name ?? 'you',
      module: MODULE_META[moduleId].title,
      openWork: data?.undertakings?.length ?? 0,
      records: data?.knowledge?.length ?? 0,
      openOpps: data?.human?.opportunities?.filter((o) => o.status === 'open').length ?? 0,
    };

    if (!agentOnline) {
      const reply = replyFromAgent(text, ctx);
      setAgentMessages((m) => [...m, { id: seq(), from: 'agent' as const, text: reply }].slice(-24));
      return;
    }

    setAgentThinking(true);
    try {
      const history = agentMessages
        .filter((m) => m.id !== 1)
        .slice(-8)
        .map((m) => ({ role: m.from === 'user' ? ('user' as const) : ('assistant' as const), text: m.text }));
      const reply = await api.agentAsk(text, history);
      if (reply.navigateTo) {
        setModuleId('operate');
        setOperateModule(reply.navigateTo as OperateModule);
      }
      const touched = reply.toolsUsed.length ? `  ·  read ${reply.toolsUsed.join(', ')}` : '';
      setAgentMessages((m) =>
        [...m, { id: seq(), from: 'agent' as const, text: reply.text + touched }].slice(-24)
      );
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'the provider did not answer';
      setAgentMessages((m) =>
        [...m, { id: seq(), from: 'agent' as const, text: `I could not reach the model. ${reason}` }].slice(-24)
      );
    } finally {
      setAgentThinking(false);
    }
  }, [agentDraft, agentThinking, agentOnline, agentMessages, data, moduleId, replyFromAgent]);

  // Resume a signed-in session on load; the workspace is not shown without one.
  useEffect(() => {
    let cancelled = false;
    api
      .session()
      .then((session) => {
        if (cancelled || !session) return;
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

  const [commandBusy, setCommandBusy] = useState(false);

  const handleExecuteCommand = useCallback(
    async (command: string, payload: Record<string, unknown>) => {
      setCommandBusy(true);
      // Optimistic commit: show the write's known local effect immediately,
      // fire with an idempotency key so a retry can never double-commit, and
      // reconcile with kernel truth on settle. Unknown effects wait instead
      // of pretending; a refused write rolls back to the pre-write snapshot.
      const snapshot = data;
      const preview = snapshot ? applyOptimistic(snapshot, command, payload, new Date().toISOString()) : null;
      if (preview) setData(preview.data);
      const idempotencyKey = `${command}-${crypto.randomUUID()}`;
      try {
        const res = await api.executeCommand(command, payload, idempotencyKey);
        await refreshAll(actorId);
        pushToast(`Committed "${command}" · sealed to provenance chain.`);
        return res;
      } catch (err: any) {
        if (snapshot && preview) setData(rollbackOptimistic(snapshot, preview.pendingIds));
        pushToast(err.message || `Command ${command} rejected by runtime`, 'error');
        throw err;
      } finally {
        setCommandBusy(false);
      }
    },
    [actorId, data, pushToast, refreshAll]
  );

  const handleOpenUndertaking = useCallback(
    (undertakingId: string) => {
      setFocusUndertakingId(undertakingId);
      // Keep the writer's address in step, or the effect below overwrites the
      // deep link with a bare '#/work' the moment the dossier opens.
      setOpenDossierId(undertakingId);
      setModuleId('operate');
      setOperateModule('work');
    },
    []
  );

  const hasData = Boolean(data);
  useLayoutEffect(() => {
    if (entryStage !== 'workspace' || !hasData) return;
    const apply = () => {
      // Two address families share one hash space: the Operate surfaces
      // (`#/today`, `#/work/<id>`) and the whole-workspace modules
      // (`#/studio`, `#/connect`). The module routes used to be missing, so a
      // reload or a typed address dropped the reader back onto Today while the
      // URL still said Studio.
      if (/^#\/(studio|connect)$/.test(window.location.hash)) {
        setModuleId(window.location.hash.slice(2) as ModuleId);
        return;
      }
      const match = window.location.hash.match(
        // Dossier addresses are written with whatever id the record has:
        // PWL-042, SOV-F580C47A, UND-PER-F580C47A-042, UND-2026-0422. The
        // reader used to accept only letters, digits, _ and -, so every
        // address the writer emitted was rejected on reload and the dossier
        // was silently lost.
        /^#\/(today|work|community|records|network|wallet)(?:\/([A-Za-z0-9._-]+))?$/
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
    if (!hashReady.current || entryStage !== 'workspace' || !data) return;
    // The writer must mirror whichever module is actually rendered; otherwise
    // the URL drifts and the next hashchange hands the reader the wrong screen.
    const next =
      moduleId === 'studio' || moduleId === 'connect'
        ? '#/' + moduleId
        : operateModule === 'work' && openDossierId
          ? '#/work/' + openDossierId
          : '#/' + operateModule;
    if (window.location.hash === next) return;
    window.history.replaceState(null, '', next);
  }, [entryStage, moduleId, operateModule, openDossierId, data]);

  // Studio carries its own definition rail; the workspace navigator would only
  // repeat it and take width from the canvas. Bind that to the module rather
  // than to the click, so a deep link to #/studio opens the same way a click
  // does. Leaving Studio restores the navigator on desktop.
  useEffect(() => {
    if (entryStage !== 'workspace') return;
    if (moduleId === 'studio') {
      setNavOpen(false);
    } else if (!window.matchMedia('(max-width: 880px)').matches) {
      setNavOpen(true);
    }
  }, [moduleId, entryStage]);

  const handleOpenPilotWorkbench = useCallback(() => {
    setModuleId('operate');
    setOperateModule('work');
  }, []);

  if (entryStage === 'landing') {
    return (
      <LandingSurface
        onEnter={() => setEntryStage('access')}
        onUnlocked={() => setEntryStage('unlocked')}
      />
    );
  }

  if (entryStage === 'unlocked') {
    return (
      <UnlockedPage
        onEnter={() => setEntryStage('access')}
        onBack={() => setEntryStage('landing')}
      />
    );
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
        onUnlocked={() => setEntryStage('unlocked')}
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
            <button
              className="btn"
              onClick={() => {
                setLoadError(null);
                refreshAll().catch((e) => setLoadError(e.message || 'Unable to load the workspace.'));
              }}
            >
              Retry
            </button>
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

  const breadcrumbSegments: string[] = [MODULE_META[moduleId].title.toUpperCase()];
  if (moduleId === 'operate') {
    breadcrumbSegments.push(OPERATE_LABEL[operateModule]);
  } else if (moduleId === 'connect') {
    breadcrumbSegments.push(CONNECT_LABEL[connectTab]);
  } else {
    breadcrumbSegments.push(STUDIO_LABEL);
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#canvas">
        Skip to workspace
      </a>

      {/* IN-FLIGHT LINE — liveness while a governed write is in the air. The
          system is never silent: a moving hairline means "heard, working",
          and it stops the moment the commit lands or is refused. */}
      <div className="flight-line" data-active={commandBusy || undefined} aria-hidden="true">
        <span />
      </div>

      {/* MODULE RAIL */}
      <nav className="module-rail" aria-label="Workspace modules">
        <button className="rail-brand" onClick={() => setEntryStage('landing')} title="APT-LABS · Back to landing" aria-label="APT-LABS home">
          <AptLabsMark size={24} />
        </button>

        <nav className="rail-modules" aria-label="Workspace modules">
          <button
            aria-current={moduleId === 'operate' ? 'page' : undefined}
            data-module="operate"
            className={`rail-module-btn ${moduleId === 'operate' ? 'active' : ''}`}
            onClick={() => {
              setModuleId('operate');
            }}
            title="Operate — Today · My work · Community · Records"
          >
            <Layers size={17} strokeWidth={1.6} />
            <span className="rail-module-label">Operate</span>
          </button>

          <button
            aria-current={moduleId === 'connect' ? 'page' : undefined}
            data-module="connect"
            className={`rail-module-btn ${moduleId === 'connect' ? 'active' : ''}`}
            onClick={() => {
              setModuleId('connect');
            }}
            title="Connect — Integrations · Events · API keys · Protocol"
          >
            <Globe size={17} strokeWidth={1.6} />
            <span className="rail-module-label">Connect</span>
          </button>

          <button
            aria-current={moduleId === 'studio' ? 'page' : undefined}
            data-module="studio"
            className={`rail-module-btn ${moduleId === 'studio' ? 'active' : ''}`}
            onClick={() => {
              setModuleId('studio');
            }}
            title="Studio — Workflow compiler"
          >
            <Workflow size={17} strokeWidth={1.6} />
            <span className="rail-module-label">Studio</span>
          </button>
        </nav>

        <div className="rail-spacer" />

        {/* Whose authority the next action carries. Silent when you belong to nothing. */}
        <div className="rail-context">
          <ContextStrip />
        </div>

        <div className="rail-dock">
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
            <span className="profile-mini-avatar-inline mono">{actorInitials}</span>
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
        </div>
      </nav>

      {/* CONTEXT NAVIGATOR */}
      {navOpen && (
        <aside
          className="context-nav"
          aria-label={`${MODULE_META[moduleId].title} Navigator`}
          onClick={(event) => {
            if (window.matchMedia('(max-width: 880px)').matches && (event.target as HTMLElement).closest('.nav-item, .rec-row')) setNavOpen(false);
          }}
        >
          <div className="pane-header">
            <div className="nav-module-heading">
              <span className="nav-module-word">{MODULE_META[moduleId].title}</span>
              {MODULE_META[moduleId].tag && <span className="nav-module-tag">{MODULE_META[moduleId].tag}</span>}
            </div>
            <button className="btn btn-sm btn-ghost" onClick={() => setNavOpen(false)} title="Collapse Navigator ([)" style={{ padding: 4 }}>
              <PanelLeftClose size={13} />
            </button>
          </div>

          <div className="nav-scroll">
            {moduleId === 'operate' && (
              <div className="nav-group">
                <button className={`nav-item ${operateModule === 'today' ? 'active' : ''}`} onClick={() => setOperateModule('today')}>
                  <span className="nav-item-left"><Layers size={13.5} strokeWidth={1.6} /> Today</span>
                </button>
                <button className={`nav-item ${operateModule === 'work' ? 'active' : ''}`} onClick={() => setOperateModule('work')}>
                  <span className="nav-item-left"><Briefcase size={13.5} strokeWidth={1.6} /> My work</span>
                  <span className="nav-count">{data.undertakings.length}</span>
                </button>
                <button className={`nav-item ${operateModule === 'network' ? 'active' : ''}`} onClick={() => setOperateModule('network')}>
                  <span className="nav-item-left"><Network size={13.5} strokeWidth={1.6} /> Network</span>
                </button>
                <button className={`nav-item ${operateModule === 'community' ? 'active' : ''}`} onClick={() => setOperateModule('community')}>
                  <span className="nav-item-left"><BookOpen size={13.5} strokeWidth={1.6} /> Community</span>
                  <span className="nav-count">{data.human.opportunities.filter((o) => o.status === 'open').length}</span>
                </button>
                <button className={`nav-item ${operateModule === 'records' ? 'active' : ''}`} onClick={() => setOperateModule('records')}>
                  <span className="nav-item-left"><Database size={13.5} strokeWidth={1.6} /> Records</span>
                </button>
                <button className={`nav-item ${operateModule === 'wallet' ? 'active' : ''}`} onClick={() => setOperateModule('wallet')}>
                  <span className="nav-item-left"><Wallet size={13.5} strokeWidth={1.6} /> Wallet</span>
                </button>
              </div>
            )}

            {moduleId === 'connect' && (
              <div className="nav-group">
                <button className={`nav-item ${connectTab === 'registry' ? 'active' : ''}`} onClick={() => setConnectTab('registry')}>
                  <span className="nav-item-left"><Globe size={13.5} strokeWidth={1.6} /> Integrations</span>
                </button>
                <button className={`nav-item ${connectTab === 'catalog' ? 'active' : ''}`} onClick={() => setConnectTab('catalog')}>
                  <span className="nav-item-left"><List size={13.5} strokeWidth={1.6} /> Catalog</span>
                </button>
                <button className={`nav-item ${connectTab === 'connections' ? 'active' : ''}`} onClick={() => setConnectTab('connections')}>
                  <span className="nav-item-left"><Handshake size={13.5} strokeWidth={1.6} /> Connections</span>
                </button>
                <button className={`nav-item ${connectTab === 'tools' ? 'active' : ''}`} onClick={() => setConnectTab('tools')}>
                  <span className="nav-item-left"><Wrench size={13.5} strokeWidth={1.6} /> Tools</span>
                </button>
                <button className={`nav-item ${connectTab === 'data' ? 'active' : ''}`} onClick={() => setConnectTab('data')}>
                  <span className="nav-item-left"><RefreshCw size={13.5} strokeWidth={1.6} /> Data</span>
                </button>
                <button className={`nav-item ${connectTab === 'events' ? 'active' : ''}`} onClick={() => setConnectTab('events')}>
                  <span className="nav-item-left"><Network size={13.5} strokeWidth={1.6} /> Events</span>
                </button>
                <button className={`nav-item ${connectTab === 'keys' ? 'active' : ''}`} onClick={() => setConnectTab('keys')}>
                  <span className="nav-item-left"><Lock size={13.5} strokeWidth={1.6} /> API keys</span>
                </button>
                <button className={`nav-item ${connectTab === 'protocol' ? 'active' : ''}`} onClick={() => setConnectTab('protocol')}>
                  <span className="nav-item-left"><BookOpen size={13.5} strokeWidth={1.6} /> Protocol</span>
                </button>
              </div>
            )}

            {moduleId === 'studio' && (
              <div className="nav-group">
                <p className="nav-group-note">
                  {data.workflows.length} definition{data.workflows.length === 1 ? '' : 's'} ·{' '}
                  {data.workflows.filter((workflow) => workflow.status === 'published').length} published ·{' '}
                  {data.workflows.filter((workflow) => workflow.status === 'draft').length} draft
                </p>
                <p className="nav-group-note">
                  {data.currentActor.permissions.includes('studio_author')
                    ? 'studio_author held · drafts save to the kernel'
                    : 'Read only · studio_author not held'}
                </p>
              </div>
            )}
          </div>
        </aside>
      )}

      {/* PRIMARY CANVAS */}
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
                    className={`${i === 0 ? 'crumb-module' : ''} ${i === breadcrumbSegments.length - 1 ? 'crumb-current' : ''} ${i >= 2 ? 'crumb-code' : ''}`.trim()}
                  >
                    {seg}
                  </span>
                </Fragment>
              ))}
            </nav>
          </div>
        </header>

        <ErrorBoundary resetKey={moduleId + ':' + operateModule + ':' + connectTab}>
          {moduleId === 'operate' && (
            <div className="operate-scroll">
              <OperateSurface
                data={data}
                module={operateModule}
                theme={theme}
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

          {moduleId === 'connect' && (
            <ConnectSurface tab={connectTab} />
          )}

          {moduleId === 'studio' && (
            <StudioSurface data={data} notify={pushToast} onRefresh={() => refreshAll(actorId)} />
          )}
        </ErrorBoundary>

        {/* BOTTOM LANE — slim agent rail spanning the canvas, persistent across all modules */}
        {agentDockOpen && (
          <div className="agent-rail" role="region" aria-label="Assistant">
            <div className="agent-rail-row">
              <Cpu size={13} strokeWidth={1.6} className="agent-rail-icon" />
              <div className="agent-rail-composer">
                <input
                  className="agent-rail-input"
                  aria-label="Message assistant"
                  placeholder="Ask about work, records, people…"
                  title="Ask about your work, records, or people"
                  value={agentDraft}
                  onChange={(e) => setAgentDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      sendAgentMessage();
                    }
                  }}
                />
                <button
                  className="agent-rail-send"
                  aria-label="Send"
                  title="Send"
                  onClick={sendAgentMessage}
                  disabled={!agentDraft.trim()}
                >
                  <ArrowRight size={13} strokeWidth={2} />
                </button>
              </div>
              <button
                className="agent-rail-close"
                onClick={() => setAgentDockOpen(false)}
                aria-label="Close Assistant"
                title="Close"
              >
                <X size={12} />
              </button>
            </div>
          </div>
        )}
      </main>

      {/* COMMAND PALETTE (⌘K) */}
      <CommandPalette
        open={paletteOpen}
        data={data}
        onClose={() => setPaletteOpen(false)}
        onOpenUndertaking={(id: string) => handleOpenUndertaking(id)}
        onNavigateSurface={(s, tab) => {
          setModuleId(s as ModuleId);
          if (s === 'operate') setOperateModule(normalizeOperateSlug(tab));
        }}
      />

      {/* TOAST NOTIFICATIONS */}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone === 'error' ? 'error' : ''}`}>
            <span>{t.message}</span>
          </div>
        ))}
      </div>

      {/* ACCOUNT & SETTINGS PANEL */}
      {profileOpen && (
        <ProfilePanel
          data={data}
          name={actorName}
          actorId={actorId}
          theme={theme === 'slate' ? 'slate' : 'light'}
          onClose={() => setProfileOpen(false)}
          onSetTheme={(next) => setTheme(next === 'slate' ? 'slate' : 'mineral')}
        />
      )}

    </div>
  );
}

export default App;

/**
 * The unlocked page — the open half of the workspace. No session required:
 * anyone can read the open work and the visions. Work you own, or create, is
 * behind sign-in.
 */
function UnlockedPage({ onEnter, onBack }: { onEnter: () => void; onBack: () => void }) {
  const [feed, setFeed] = useState<PublicFeedPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .publicFeed()
      .then(setFeed)
      .catch((e) => setError(e.message || 'Could not load open work.'));
  }, []);

  return (
    <div className="unlocked">
      <header className="unlocked-bar">
        <button className="unlocked-brand" type="button" onClick={onBack}>
          <AptLabsMark size={22} />
          APT—LABS
        </button>
        <button className="unlocked-cta" type="button" onClick={onEnter}>
          Sign in
        </button>
      </header>

      <main className="unlocked-main">
        <section className="unlocked-hero">
          <p className="unlocked-eyebrow">Open work · free to read</p>
          <h1 className="unlocked-title">
            See what the <em>factory</em> is building.
          </h1>
          <p className="unlocked-lead">
            Open work, visions and research — free for anyone. Sign in to claim work, post your
            own, and mint SBTS.
          </p>
          <div className="unlocked-actions">
            <button className="unlocked-pill" type="button" onClick={onEnter}>
              Sign in to claim work
            </button>
          </div>
        </section>

        {error ? (
          <p className="unlocked-error" role="alert">{error}</p>
        ) : null}

        <section className="unlocked-section" aria-label="Open work">
          <div className="unlocked-section-head">
            <h2 className="unlocked-section-title">Open work</h2>
            <span className="unlocked-section-count">{feed?.work.length ?? 0}</span>
          </div>
          <div className="unlocked-list">
            {feed?.work.length ? (
              feed.work.map((w) => (
                <article key={w.id} className="unlocked-card">
                  <div className="unlocked-card-top">
                    <span className="unlocked-card-tag">{w.community}</span>
                    <span className="unlocked-card-reward">KES {w.rewardKes.toLocaleString()}</span>
                  </div>
                  <h3 className="unlocked-card-title">{w.title}</h3>
                  <p className="unlocked-card-desc">{w.description}</p>
                  <div className="unlocked-card-meta">
                    {w.assetName ? <span>{w.assetName}</span> : null}
                    <span>{w.commitmentType}</span>
                  </div>
                </article>
              ))
            ) : (
              <p className="unlocked-empty">No open work yet. Sign in to post the first one.</p>
            )}
          </div>
        </section>

        <section className="unlocked-section" aria-label="Visions">
          <div className="unlocked-section-head">
            <h2 className="unlocked-section-title">Visions</h2>
            <span className="unlocked-section-count">{feed?.visions.length ?? 0}</span>
          </div>
          <div className="unlocked-list">
            {feed?.visions.length ? (
              feed.visions.map((v) => (
                <article key={v.id} className="unlocked-card">
                  <div className="unlocked-card-top">
                    <span className="unlocked-card-tag">{v.community}</span>
                    <span className="unlocked-card-reward">{v.votes} votes</span>
                  </div>
                  <h3 className="unlocked-card-title">{v.title}</h3>
                  <p className="unlocked-card-desc">{v.body}</p>
                </article>
              ))
            ) : (
              <p className="unlocked-empty">No visions yet. Sign in to raise one.</p>
            )}
          </div>
        </section>
      </main>

      <footer className="unlocked-foot">
        <button className="unlocked-back" type="button" onClick={onBack}>
          ← Back to landing
        </button>
      </footer>
    </div>
  );
}
