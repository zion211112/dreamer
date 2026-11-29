import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, Briefcase, Cpu, Database, GitBranch, Globe, Layers, Lock, Moon, Network, PanelLeft, PanelLeftClose, PanelRight, Search, Smartphone, Sun, X } from 'lucide-react';
import { FourAxisPips, MonogramAvatar, TectonicMark, toneForState } from './components/EpistemicUI';
import type { UndertakingStratum } from './components/UndertakingWorkspace';
import { WorkspaceOverview } from './components/WorkspaceOverview';
import { SublimeDesk } from './components/SublimeDesk';
import { CommonsModule } from './components/CommonsModule';
import { NetworkModule } from './components/NetworkModule';
import { WorkbenchModule } from './components/WorkbenchModule';
import { RecordsModule } from './components/RecordsModule';
import { IntelligenceWorkbench } from './components/IntelligenceWorkbench';
import { FieldModeSurface } from './components/ConnectAndField';
import { CommandPalette, RightInspector, type InspectedEntity } from './components/InspectorAndPalette';
import { ErrorBoundary } from './components/ErrorBoundary';
import { api } from './api';

type ModuleId = 'operate' | 'studio' | 'connect';
type OperateModule = 'overview' | 'commons' | 'network' | 'workbench' | 'records' | 'intelligence';
interface ToastItem { id: number; message: string; tone: 'ok' | 'error'; }
interface Actor { id: string; name: string; role: string; institutionId: string; institutionName: string; actorType: 'human' | 'ai_agent'; monogram: string; capabilities: string[]; certifications: string[]; permissions: string[]; summary: string; }
interface Institution { id: string; code: string; name: string; kind: string; jurisdiction: string; publicKeyFingerprint: string; publicKeyPem: string; accentRole: 'authority' | 'institution' | 'federated' | 'verifier' | 'treasury'; description: string; }
interface BootstrapPayload { currentActor: Actor; currentInstitution: Institution; institutions: Institution[]; actors: Actor[]; undertakings: any[]; intentions: any[]; claims: any[]; activities: any[]; commitments: any[]; knowledge: any[]; workflows: any[]; studioExtensions: any[]; outbox: any[]; provenance: any[]; sovereigntyStats: { activeScopeLabel: string; redactedPrivateCount: number; visibleUndertakingCount: number; totalNetworkUndertakings: number; openSyncConflicts: number; openEncumbranceCollisions: number; }; ppe: any; human: any; }

const MODULE_META: Record<ModuleId, { title: string; tag: string }> = { operate: { title: 'Operate', tag: '' }, studio: { title: 'Studio', tag: 'CONFIGURE' }, connect: { title: 'Connect', tag: 'INTEROP' } };
const OPERATE_LABEL: Record<OperateModule, string> = { overview: 'My Desk', commons: '01 · Commons', network: '02 · Network', workbench: '03 · Workbench', records: '04 · Records', intelligence: '05 · Intelligence' };
const STRATUM_LABEL: Record<UndertakingStratum, string> = { brief: 'Brief & Intent', mandate: 'Mandate & Decisions', commitments: 'Commitments', work: 'Work & Schedule', resources: 'Resources & Custody', assurance: 'Evidence & Assurance', value: 'Outcomes & Value', memory: 'Memory & Lineage' };

function normalizeOperateSlug(slug: string): OperateModule { switch (slug) { case 'commons': case 'explore': return 'commons'; case 'network': return 'network'; case 'workbench': case 'undertakings': return 'workbench'; case 'records': case 'assurance': return 'records'; case 'intelligence': return 'intelligence'; default: return 'overview'; } }

export function App() {
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [moduleId, setModuleId] = useState<ModuleId>('operate');
  const [operateModule, setOperateModule] = useState<OperateModule>('overview');
  const [fieldMode, setFieldMode] = useState(false);
  const [deepOverview, setDeepOverview] = useState(false);
  const [selectedAssetId, setSelectedAssetId] = useState('ASSET-BENBENOS');
  const [selectedUndertakingId, setSelectedUndertakingId] = useState('UND-2026-0418');
  const [showSelectedUndertaking, setShowSelectedUndertaking] = useState(false);
  const [showSelectedAsset, setShowSelectedAsset] = useState(false);
  const [activeStratum, setActiveStratum] = useState<UndertakingStratum>('assurance');
  const [dossier, setDossier] = useState<any>(null);
  const [inspected, setInspected] = useState<InspectedEntity | null>(null);
  const [navOpen, setNavOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [personaPopover, setPersonaPopover] = useState<'none' | 'rail' | 'topbar'>('none');
  const [theme, setTheme] = useState<'slate' | 'mineral'>('slate');
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((message: string, tone: 'ok' | 'error' = 'ok') => { const id = Date.now() + Math.random(); setToasts((prev) => [...prev.slice(-3), { id, message, tone }]); setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4200); }, []);
  useEffect(() => { document.documentElement.setAttribute('data-theme', theme); }, [theme]);

  const refreshAll = useCallback(async () => { try { const boot = await api.bootstrap('ACT-KEMOLY'); setData(boot); const validUnd = boot.undertakings.find((u) => u.id === selectedUndertakingId)?.id ?? boot.undertakings[0]?.id; if (validUnd) { setSelectedUndertakingId(validUnd); const d = await api.getUndertaking(validUnd, 'ACT-KEMOLY'); setDossier(d); } else { setDossier(null); } } catch (e: any) { pushToast(e.message || 'Failed to hydrate workspace', 'error'); } }, [selectedUndertakingId, pushToast]);
  useEffect(() => { refreshAll(); }, [refreshAll]);
  useEffect(() => { if (!selectedUndertakingId || !data) return; if (!data.undertakings.some((u) => u.id === selectedUndertakingId)) return; api.getUndertaking(selectedUndertakingId, 'ACT-KEMOLY').then((d) => { setDossier(d); setInspected(null); }).catch((e) => pushToast(e.message, 'error')); }, [selectedUndertakingId, data, pushToast]);

  useEffect(() => { const onKeyDown = (e: KeyboardEvent) => { const tag = (e.target as HTMLElement)?.tagName; const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'; if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen((v) => !v); return; } if (e.key === 'Escape') { setPaletteOpen(false); setPersonaPopover('none'); return; } if (inInput || paletteOpen) return; if (moduleId === 'operate' && e.key.toLowerCase() === 'i') { setInspectorOpen((v) => !v); } else if (e.key === '[' && moduleId === 'operate') { setNavOpen((v) => !v); } else if (moduleId === 'operate' && operateModule === 'workbench' && data && (e.key.toLowerCase() === 'j' || e.key.toLowerCase() === 'k')) { const idx = data.undertakings.findIndex((u) => u.id === selectedUndertakingId); if (idx >= 0) { const nextIdx = e.key.toLowerCase() === 'j' ? Math.min(data.undertakings.length - 1, idx + 1) : Math.max(0, idx - 1); setSelectedUndertakingId(data.undertakings[nextIdx].id); } } }; window.addEventListener('keydown', onKeyDown); return () => window.removeEventListener('keydown', onKeyDown); }, [data, moduleId, operateModule, paletteOpen, selectedUndertakingId]);

  useEffect(() => {
    if (moduleId !== 'operate') {
      setInspectorOpen(false);
      setInspected(null);
      setPersonaPopover('none');
      setShowSelectedUndertaking(false);
    }
  }, [moduleId]);

  useEffect(() => {
    if (operateModule !== 'workbench') {
      setShowSelectedUndertaking(false);
      setShowSelectedAsset(false);
    }
  }, [operateModule]);

  // Console error capture hook - runs once on mount
  useEffect(() => {
    const origError = console.error;
    console.error = (...args: any[]) => { (window as any).__qa_errors?.push(args.map(String).join(' ')); origError(...args); };
    (window as any).__qa_errors = (window as any).__qa_errors ?? [];
    window.addEventListener('error', e => (window as any).__qa_errors!.push('uncaught: ' + e.message));
    window.addEventListener('unhandledrejection', e => (window as any).__qa_errors!.push('rejection: ' + String(e.reason)));
    return () => { console.error = origError; };
  }, []);

  const handleExecuteCommand = useCallback(async (command: string, payload: Record<string, unknown>) => { try { const res = await api.executeCommand('ACT-KEMOLY', command, payload); const targetUnd = typeof res.result?.undertakingId === 'string' ? res.result.undertakingId : selectedUndertakingId; await refreshAll(); pushToast(`Committed "${command}" · sealed to provenance chain.`); return res; } catch (err: any) { pushToast(err.message || `Command ${command} rejected`, 'error'); throw err; } }, [pushToast, refreshAll, selectedUndertakingId]);
  const handleExecuteGate = useCallback(async (gate: any) => { if (!dossier) return; if (gate.command === 'bind_commitment' && gate.targetId) await handleExecuteCommand('bind_commitment', { commitmentId: gate.targetId }); else if (gate.command === 'resolve_encumbrance_collision' && gate.targetId) await handleExecuteCommand('resolve_encumbrance_collision', { encumbranceId: gate.targetId, newStartDate: '2026-12-10', newEndDate: '2026-12-15' }); else if (gate.command === 'resolve_sync_conflict' && gate.targetId) await handleExecuteCommand('resolve_sync_conflict', { activityId: gate.targetId, choice: 'adopt_field' }); else if (gate.command === 'verify_claim' && gate.targetId) await handleExecuteCommand('verify_claim', { claimId: gate.targetId, reviewNotes: 'Independently verified.' }); else if (gate.command === 'challenge_claim' && gate.targetId) await handleExecuteCommand('challenge_claim', { claimId: gate.targetId, reason: 'Challenged via Inspector.' }); else if (gate.command === 'submit_completion_claim') { setModuleId('operate'); setOperateModule('workbench'); setActiveStratum('assurance'); } else if (gate.command === 'adjudicate_dispute') { setModuleId('operate'); setOperateModule('workbench'); setActiveStratum('mandate'); } else if (gate.command === 'link_erp_reference') { setModuleId('operate'); setOperateModule('workbench'); setActiveStratum('value'); } }, [dossier, handleExecuteCommand]);
  const handleExportVcToVerifier = useCallback(async (_claimId: string) => { setModuleId('connect'); pushToast('Connect is under development.', 'error'); }, [pushToast]);
  const handleOpenUndertaking = useCallback((undertakingId: string, stratum: UndertakingStratum = 'brief') => { setFieldMode(false); setModuleId('operate'); setOperateModule('workbench'); setSelectedUndertakingId(undertakingId); setActiveStratum(stratum); setShowSelectedUndertaking(true); setShowSelectedAsset(false); }, []);
  const handleOpenPilotWorkbench = useCallback(() => { setModuleId('operate'); setOperateModule('workbench'); setShowSelectedUndertaking(false); setShowSelectedAsset(false); }, []);

  if (!data) return <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-canvas)', fontFamily: 'var(--font-mono)', fontSize: 11, letterSpacing: '0.12em', color: 'var(--ink-tertiary)' }}>APT-LABS · INITIALIZING SHARED GRAPH KERNEL</div>;
  if (fieldMode) return <> <FieldModeSurface data={data} onExecuteCommand={handleExecuteCommand} onExitFieldMode={() => setFieldMode(false)} /> <div className="toast-stack">{toasts.map((t) => <div key={t.id} className={`toast ${t.tone === 'error' ? 'error' : ''}`}><span>{t.message}</span></div>)}</div> </>;

  const openExceptionsCount = data.sovereigntyStats.openEncumbranceCollisions + data.sovereigntyStats.openSyncConflicts;
  const contestedCount = data.claims.filter((c) => c.assuranceState === 'contested' || c.claimType === 'contradictory_account').length;
  const actorTone = data.currentInstitution.accentRole === 'federated' ? 'federated' : data.currentInstitution.accentRole === 'verifier' ? 'verified' : 'authority';
  const breadcrumbSegments: string[] = [MODULE_META[moduleId].title.toUpperCase()];
  if (moduleId === 'operate') { breadcrumbSegments.push(OPERATE_LABEL[operateModule]); if (operateModule === 'workbench' && dossier) { breadcrumbSegments.push(dossier.undertaking.code, STRATUM_LABEL[activeStratum]); } } else { breadcrumbSegments.push('Under development'); }

  return (
    <div className="shell">
      <nav className="module-rail" aria-label="Sovereign Environments">
        <button className="rail-brand" onClick={() => { setModuleId('operate'); setOperateModule('overview'); }} title="APT-LABS · Institutional Overview"><TectonicMark size={19} /></button>
        <div className="rail-modules" role="tablist" aria-orientation="vertical">
          <button role="tab" aria-selected={moduleId === 'operate'} data-module="operate" className={`rail-module-btn ${moduleId === 'operate' ? 'active' : ''}`} onClick={() => { setModuleId('operate'); setNavOpen(true); }} title="Operate — 01 Commons · 02 Network · 03 Workbench · 04 Records · 05 Intelligence"><Layers size={17} strokeWidth={1.6} /><span className="rail-module-label">Operate</span>{(openExceptionsCount > 0 || contestedCount > 0) && <span className={`rail-pip ${openExceptionsCount > 0 ? 'breach' : ''}`} />}</button>
          <button role="tab" aria-label="Studio — under development" aria-selected={moduleId === 'studio'} data-module="studio" className={`rail-module-btn ${moduleId === 'studio' ? 'active' : ''}`} onClick={() => { setModuleId('studio'); setNavOpen(true); }} title="Studio — under development"><GitBranch size={17} strokeWidth={1.6} /><span className="rail-module-label">Studio</span><Lock className="rail-module-lock" size={9} aria-hidden="true" /></button>
          <button role="tab" aria-label="Connect — under development" aria-selected={moduleId === 'connect'} data-module="connect" className={`rail-module-btn ${moduleId === 'connect' ? 'active' : ''}`} onClick={() => { setModuleId('connect'); setNavOpen(true); }} title="Connect — under development"><Globe size={17} strokeWidth={1.6} /><span className="rail-module-label">Connect</span><Lock className="rail-module-lock" size={9} aria-hidden="true" /></button>
        </div>
        <div className="rail-spacer" />
        <div className="rail-dock">
          <button className="rail-icon-btn" onClick={() => setFieldMode(true)} title="Offline-First Field Mode"><Smartphone size={15} strokeWidth={1.6} /></button>
          <button className="rail-icon-btn" onClick={() => setPaletteOpen(true)} title="Command Palette (⌘K)"><Search size={15} strokeWidth={1.6} /></button>
          <button className="rail-icon-btn" onClick={() => setTheme((t) => (t === 'slate' ? 'mineral' : 'slate'))} title={`Switch to ${theme === 'slate' ? 'Daylight Mineral' : 'Signature Dark Instrument'}`}>{theme === 'slate' ? <Sun size={15} strokeWidth={1.6} /> : <Moon size={15} strokeWidth={1.6} />}</button>
          <button className="rail-persona-trigger" onClick={() => setPersonaPopover((p) => (p === 'rail' ? 'none' : 'rail'))} title={`Sovereignty: ${data.currentActor.name} (${data.currentInstitution.name})`}><MonogramAvatar monogram={data.currentActor.monogram} tone={actorTone} /></button>
        </div>
      </nav>
      {navOpen && moduleId === 'operate' && (
        <aside className="context-nav" aria-label={`${MODULE_META[moduleId].title} Navigator`}>
          <div className="pane-header"><div className="nav-module-heading"><span className="nav-module-word">{MODULE_META[moduleId].title}</span>{MODULE_META[moduleId].tag && <span className="nav-module-tag">{MODULE_META[moduleId].tag}</span>}</div><button className="btn btn-sm btn-ghost" onClick={() => setNavOpen(false)} title="Collapse Navigator ([)" style={{ padding: 4 }}><PanelLeftClose size={13} /></button></div>
          <div className="nav-scroll">
            {moduleId === 'operate' && ( <>
              <div className="nav-group">
                <button className={`nav-item ${operateModule === 'overview' ? 'active' : ''}`} onClick={() => { setOperateModule('overview'); setDeepOverview(false); }}><span className="nav-item-left"><Layers size={13.5} strokeWidth={1.6} /> My Desk</span></button>
                <div className="nav-section-head" style={{ paddingTop: 10 }}><span>WORKSPACE</span></div>
                <button className={`nav-item ${operateModule === 'commons' ? 'active' : ''}`} onClick={() => setOperateModule('commons')}>
                  <span className="nav-item-left"><BookOpen size={13.5} strokeWidth={1.6} /><span>Commons</span></span>
                  <span className="nav-count">{data.human?.ideas?.length ?? 0}</span>
                </button>
                <button className={`nav-item ${operateModule === 'network' ? 'active' : ''}`} onClick={() => setOperateModule('network')}>
                  <span className="nav-item-left"><Network size={13.5} strokeWidth={1.6} /><span>Network & Work</span></span>
                  <span className="nav-count">{data.human?.opportunities?.filter((o) => o.status === 'open').length ?? 0}</span>
                </button>
                <button className={`nav-item ${operateModule === 'workbench' ? 'active' : ''}`} onClick={() => setOperateModule('workbench')}>
                  <span className="nav-item-left"><Briefcase size={13.5} strokeWidth={1.6} /><span>Workbench</span></span>
                </button>
                <button className={`nav-item ${operateModule === 'records' ? 'active' : ''}`} onClick={() => setOperateModule('records')}>
                  <span className="nav-item-left"><Database size={13.5} strokeWidth={1.6} /><span>Records</span></span>
                </button>
                <button className={`nav-item ${operateModule === 'intelligence' ? 'active' : ''}`} onClick={() => setOperateModule('intelligence')}>
                  <span className="nav-item-left"><Cpu size={13.5} strokeWidth={1.6} /><span>Intelligence</span></span>
                  <span className="autopilot-dot" title="Background agents active" />
                </button>
              </div>
            </> )}
          </div>
          <button className="nav-sovereignty-foot" onClick={() => setPersonaPopover((p) => (p === 'rail' ? 'none' : 'rail'))} title="Switch Sovereign Jurisdiction & Persona">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
              <span className="mono" style={{ fontSize: 10, fontWeight: 600, color: 'var(--ink-primary)' }}>{data.currentInstitution.code}</span>
              {data.sovereigntyStats.redactedPrivateCount > 0 ? ( <span className="mono" style={{ fontSize: 9.5, color: 'var(--ep-federated)' }}><Lock size={9} style={{ verticalAlign: -1 }} /> {data.sovereigntyStats.redactedPrivateCount} hidden</span> ) : ( <span className="mono" style={{ fontSize: 9.5, color: 'var(--ep-verified)' }}>{data.sovereigntyStats.visibleUndertakingCount}/{data.sovereigntyStats.totalNetworkUndertakings} scope</span> )}
            </div>
            <div style={{ fontSize: 11, color: 'var(--ink-tertiary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', width: '100%' }}>{data.currentActor.name} · {data.currentActor.role}</div>
          </button>
        </aside>
      )}
      <main className="canvas-pane">
        <header className="topbar">
          <div className="topbar-left"> {!navOpen && moduleId === 'operate' && <button className="btn btn-sm btn-ghost" onClick={() => setNavOpen(true)} title="Expand Navigator ([)" style={{ padding: 4, marginRight: 2 }}><PanelLeft size={14} /></button>} <nav className="crumb-trail" aria-label="Breadcrumb">{breadcrumbSegments.map((seg, i) => (<React.Fragment key={`${seg}-${i}`}>{i > 0 && <span className="crumb-sep">/</span>}<span className={i === breadcrumbSegments.length - 1 ? 'crumb-current' : ''}>{seg}</span></React.Fragment>))}</nav> </div>
          <div className="topbar-right" style={{ gap: 10 }}>
            {moduleId === 'operate' && <div className="persona-quick-switch" aria-label="Quick persona switch">
              <button className={`persona-pill-btn ${true ? 'active' : ''}`} onClick={() => {}} title="Kemoly (Builder)" disabled><span>Kemoly</span><span style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>Builder</span></button>
            </div>}
            {moduleId === 'operate' && <button className={`btn btn-sm ${inspectorOpen ? '' : 'btn-ghost'}`} onClick={() => setInspectorOpen((v) => !v)} title="Toggle Deep Inspector (I)" style={{ height: 28 }}><PanelRight size={13} /></button>}
          </div>
        </header>
        {moduleId === 'operate' && operateModule === 'overview' && ( deepOverview ? ( <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}><div style={{ padding: '10px 26px', borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span className="sublime-eyebrow">Homepage</span><button className="btn-sublime-ghost" style={{ padding: '5px 12px', fontSize: 11.5 }} onClick={() => setDeepOverview(false)}>← Back to My Desk</button></div><ErrorBoundary><WorkspaceOverview data={data} onOpenUndertaking={handleOpenUndertaking} onNavigate={(s, tab) => { setModuleId(s); if (s === 'operate') setOperateModule(normalizeOperateSlug(tab)); }} onExecuteCommand={handleExecuteCommand} /></ErrorBoundary></div> ) : ( <ErrorBoundary><SublimeDesk data={data} onExecuteCommand={handleExecuteCommand} onNavigate={(s, tab) => { setModuleId(s); if (s === 'operate') setOperateModule(normalizeOperateSlug(tab)); }} onOpenAssetInWorkbench={(assetId) => { setSelectedAssetId(assetId); setOperateModule('workbench'); setShowSelectedAsset(true); setShowSelectedUndertaking(false); }} onToggleDeepOverview={() => setDeepOverview(true)} /></ErrorBoundary> ) )}
        {moduleId === 'operate' && operateModule === 'commons' && <ErrorBoundary><CommonsModule data={data} onExecuteCommand={handleExecuteCommand} onOpenUndertaking={handleOpenUndertaking} onOpenWorkbench={handleOpenPilotWorkbench} onOpenIntelligencePpe={() => { setModuleId('operate'); setOperateModule('intelligence'); }} /></ErrorBoundary> }
        {moduleId === 'operate' && operateModule === 'network' && <ErrorBoundary><NetworkModule data={data} onOpenUndertaking={handleOpenUndertaking} onSwitchPersona={() => {}} onExecuteCommand={handleExecuteCommand} onOpenStudioPacks={() => setModuleId('studio')} onOpenIntelligencePpe={() => { setModuleId('operate'); setOperateModule('intelligence'); }} /></ErrorBoundary> }
        {moduleId === 'operate' && operateModule === 'workbench' && <ErrorBoundary><WorkbenchModule data={data} dossier={dossier} selectedAssetId={selectedAssetId} onSelectAsset={setSelectedAssetId} selectedUndertakingId={selectedUndertakingId} showSelectedUndertaking={showSelectedUndertaking} showSelectedAsset={showSelectedAsset} activeStratum={activeStratum} onSelectUndertaking={setSelectedUndertakingId} onChangeStratum={setActiveStratum} onExecuteCommand={handleExecuteCommand} onSelectInspect={(item) => { setInspected(item); setInspectorOpen(true); }} onExportVcToVerifier={handleExportVcToVerifier} onOpenCommonsBriefs={() => setOperateModule('commons')} onOpenCapitalRail={() => setModuleId('connect')} onOpenStudioPacks={() => setModuleId('studio')} onOpenIntelligencePpe={() => { setModuleId('operate'); setOperateModule('intelligence'); }} /></ErrorBoundary> }
        {moduleId === 'operate' && operateModule === 'records' && <ErrorBoundary><RecordsModule data={data} onOpenUndertaking={handleOpenUndertaking} onExportVcToVerifier={handleExportVcToVerifier} /></ErrorBoundary> }
        {moduleId === 'operate' && operateModule === 'intelligence' && <ErrorBoundary><IntelligenceWorkbench data={data} onOpenUndertaking={handleOpenUndertaking} onExecuteCommand={handleExecuteCommand} onOpenProductionCells={() => { setModuleId('operate'); setOperateModule('workbench'); }} onOpenCapitalRail={() => setModuleId('connect')} onSelectCitation={(cit) => { setInspected({ entityType: cit.entityType, entityId: cit.entityId, code: cit.code, title: cit.label, subtitle: 'Cited by ACT-AI-GRAPH operational reasoning' }); setInspectorOpen(true); }} /></ErrorBoundary> }
        {moduleId !== 'operate' && <section className="module-placeholder" aria-labelledby="module-placeholder-title">
          <h1 id="module-placeholder-title">{MODULE_META[moduleId].title}</h1>
          <p>Under development</p>
        </section>}
      </main>
      {inspectorOpen && moduleId === 'operate' && <RightInspector data={data} dossier={dossier} inspected={inspected} onExecuteGate={handleExecuteGate} onClose={() => setInspectorOpen(false)} />}
      {personaPopover !== 'none' && moduleId === 'operate' && ( <>
        <div style={{ position: 'fixed', inset: 0, zIndex: 85 }} onClick={() => setPersonaPopover('none')} />
        <div className="sovereignty-popover" style={personaPopover === 'rail' ? { left: 76, bottom: 14 } : { top: 54, right: inspectorOpen ? 330 : 24 }}>
          <div className="sovereignty-pop-head"><div><div className="pane-title">SOVEREIGN JURISDICTION</div><div style={{ fontSize: 11, color: 'var(--ink-secondary)', marginTop: 2 }}>Backend-enforced visibility & SoD authority</div></div><button className="btn btn-sm btn-ghost" onClick={() => setPersonaPopover('none')} style={{ padding: 3 }}><X size={12} /></button></div>
          {data.actors.filter((a) => a.actorType !== 'ai_agent').map((a) => ( <button key={a.id} className={`persona-option ${a.id === 'ACT-KEMOLY' ? 'active' : ''}`} onClick={() => {}} disabled><MonogramAvatar monogram={a.monogram} /><div style={{ minWidth: 0, flex: 1 }}><div style={{ fontWeight: 550, fontSize: 12, color: 'var(--ink-primary)' }}>{a.name}</div><div style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>{a.role}</div><div className="mono" style={{ fontSize: 9.5, color: 'var(--ep-federated)', marginTop: 1 }}>{a.institutionName}</div></div></button> ))}
        </div>
      </> )}
      <CommandPalette open={paletteOpen} data={data} onClose={() => setPaletteOpen(false)} onOpenUndertaking={(id) => handleOpenUndertaking(id, 'brief')} onSwitchPersona={() => {}} onNavigateSurface={(s, tab) => { setModuleId(s); setNavOpen(true); if (s === 'operate') setOperateModule(normalizeOperateSlug(tab)); }} onEnterFieldMode={() => setFieldMode(true)} />
      <div className="toast-stack" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`toast ${t.tone === 'error' ? 'error' : ''}`}><span>{t.message}</span></div>)}</div>
    </div>
  );
}
export default App;