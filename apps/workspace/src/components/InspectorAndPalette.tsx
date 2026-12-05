import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Command,
  KeyRound,
  Lock,
  Search,
  ShieldCheck,
  UserCheck,
  X,
} from './icons';
import type {
  BootstrapPayload,
  CommandGate,
  UndertakingDossier,
  VisibilityScope,
} from '../../shared/types';
import { EpistemicPill, HashBadge, ScopeBadge, formatShortTime } from './EpistemicUI';

export interface InspectedEntity {
  entityType: string;
  entityId: string;
  code: string;
  title: string;
  scope?: VisibilityScope;
  hash?: string;
  subtitle?: string;
  meta?: Record<string, string>;
}

interface InspectorProps {
  data: BootstrapPayload;
  dossier: UndertakingDossier | null;
  inspected: InspectedEntity | null;
  onExecuteGate: (gate: CommandGate) => Promise<void>;
  onClose: () => void;
}

export function RightInspector({
  data,
  dossier,
  inspected,
  onExecuteGate,
  onClose,
}: InspectorProps) {
  const actorMap = useMemo(() => new Map(data.actors.map((a) => [a.id, a])), [data.actors]);

  const activeSubject: InspectedEntity | null =
    inspected ??
    (dossier
      ? {
          entityType: 'undertaking',
          entityId: dossier.undertaking.id,
          code: dossier.undertaking.code,
          title: dossier.undertaking.title,
          scope: 'undertaking_scoped',
          hash: dossier.provenance[0]?.entryHash,
          subtitle: `Pinned ${dossier.workflow?.code}@${dossier.undertaking.workflowVersion} · Stage: ${dossier.undertaking.currentStage}`,
          meta: {
            Lifecycle: dossier.undertaking.lifecycleState.toUpperCase(),
            Obligation: dossier.undertaking.obligationState.toUpperCase(),
            Execution: dossier.undertaking.executionState.toUpperCase(),
            Assurance: dossier.undertaking.assuranceState.toUpperCase(),
          },
        }
      : null);

  return (
    <aside className="inspector-pane" aria-label="Contextual Inspector">
      <div className="pane-header">
        <span className="pane-title">CONTEXTUAL INSPECTOR</span>
        <button className="btn btn-sm btn-ghost" onClick={onClose} title="Toggle Inspector (I)" aria-label="Close contextual inspector">
          <X size={13} aria-hidden="true" />
        </button>
      </div>

      <div className="inspector-scroll">
        {activeSubject ? (
          <>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 6 }}>
                <span className="code-id" style={{ color: 'var(--ep-authority)' }}>{activeSubject.code}</span>
                {activeSubject.scope && <ScopeBadge scope={activeSubject.scope} />}
              </div>
              <div style={{ fontWeight: 600, fontSize: 13.5, lineHeight: 1.35, marginBottom: 4 }}>
                {activeSubject.title}
              </div>
              {activeSubject.subtitle && (
                <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginBottom: 8 }}>
                  {activeSubject.subtitle}
                </div>
              )}
              {activeSubject.hash && <HashBadge hash={activeSubject.hash} prefix="PROVENANCE" />}
            </div>

            {activeSubject.meta && (
              <div style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: 12 }}>
                <div className="field-label" style={{ marginBottom: 8 }}>Epistemic Telemetry</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  {Object.entries(activeSubject.meta).map(([k, v]) => (
                    <div key={k} style={{ borderLeft: '1px solid var(--border-strong)', paddingLeft: 8 }}>
                      <div className="mono" style={{ fontSize: 9, color: 'var(--ink-tertiary)', textTransform: 'uppercase', letterSpacing: '0.07em' }}>{k}</div>
                      <div className="mono" style={{ fontSize: 10.5, fontWeight: 600, marginTop: 1 }}>{v}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <div style={{ color: 'var(--ink-tertiary)', fontSize: 12 }}>
            Select any Undertaking, Lineage Node, Decision, or Claim to inspect provenance and authority-gated commands.
          </div>
        )}

        {/* Active Authority Context */}
        <div style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: 12 }}>
          <div className="field-label" style={{ marginBottom: 6 }}>Sovereign Jurisdiction</div>
          <div style={{ fontSize: 12, lineHeight: 1.45 }}>
            <div style={{ fontWeight: 600 }}>{data.currentActor.name}</div>
            <div style={{ color: 'var(--ink-secondary)', fontSize: 11.5 }}>{data.currentInstitution.name}</div>
            <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-tertiary)', marginTop: 4 }}>
              ED25519 · {data.currentInstitution.publicKeyFingerprint}
            </div>
          </div>
        </div>

        {/* Server-Computed Authority-Gated Commands */}
        {dossier && (
          <div style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: 12 }}>
            <div className="field-label" style={{ marginBottom: 8 }}>
              Governed Commands · {dossier.availableCommands.filter((g) => g.allowed).length} Ready
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              {dossier.availableCommands.map((gate) => (
                <div
                  key={`${gate.command}-${gate.targetId ?? 'self'}`}
                  className={`cmd-card ${!gate.allowed ? 'locked' : ''} ${
                    gate.sodStatus === 'blocked_conflict' ? 'sod-block' : ''
                  }`}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <strong style={{ fontSize: 11.5, fontWeight: 600 }}>{gate.label}</strong>
                    {gate.allowed ? (
                      <ShieldCheck size={12.5} style={{ color: 'var(--ep-verified)', flexShrink: 0 }} />
                    ) : gate.sodStatus === 'blocked_conflict' ? (
                      <KeyRound size={12.5} style={{ color: 'var(--ep-breach)', flexShrink: 0 }} />
                    ) : (
                      <Lock size={11.5} style={{ color: 'var(--ink-tertiary)', flexShrink: 0 }} />
                    )}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--ink-secondary)', lineHeight: 1.4 }}>
                    {gate.consequence}
                  </div>
                  {!gate.allowed && gate.reasonIfBlocked && (
                    <div
                      style={{
                        fontSize: 10.5,
                        color: gate.sodStatus === 'blocked_conflict' ? 'var(--ep-breach)' : 'var(--ink-tertiary)',
                        fontWeight: gate.sodStatus === 'blocked_conflict' ? 500 : 400,
                      }}
                    >
                      {gate.reasonIfBlocked}
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
                    <span className="mono" style={{ fontSize: 9.5, color: 'var(--ink-tertiary)' }}>
                      {gate.requiredAuthority}
                    </span>
                    <button
                      className={`btn btn-sm ${gate.allowed ? 'btn-authority' : ''}`}
                      disabled={!gate.allowed}
                      onClick={() => onExecuteGate(gate)}
                    >
                      Execute
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Recent Hash-Chained Provenance Spine */}
        <div style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: 12 }}>
          <div className="field-label" style={{ marginBottom: 10 }}>Provenance Chain</div>
          <div className="prov-spine">
            {(dossier?.provenance ?? data.provenance).slice(0, 5).map((p) => (
              <div key={p.id} className="prov-node">
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                  <span className="mono" style={{ fontWeight: 600, fontSize: 10 }}>#{p.seq} {p.commandName}</span>
                  <span className="mono" style={{ fontSize: 9, color: 'var(--ink-tertiary)' }}>
                    {formatShortTime(p.createdAt).slice(5)}
                  </span>
                </div>
                <div style={{ color: 'var(--ink-secondary)', lineHeight: 1.38 }}>{p.rationale}</div>
                <div className="mono" style={{ fontSize: 9, color: 'var(--ink-tertiary)', marginTop: 3 }}>
                  {actorMap.get(p.actorId)?.name ?? p.actorId} · {p.entryHash.slice(0, 10)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}

/* ---------- GLOBAL COMMAND PALETTE (⌘K / Ctrl+K) ---------- */

interface PaletteProps {
  open: boolean;
  data: BootstrapPayload;
  onClose: () => void;
  onOpenUndertaking: (id: string) => void;
  onSwitchPersona: (actorId: string) => void;
  onNavigateSurface: (surface: 'operate' | 'studio' | 'connect', tab: string) => void;
  onEnterFieldMode: () => void;
}

export function CommandPalette({
  open,
  data,
  onClose,
  onOpenUndertaking,
  onSwitchPersona,
  onNavigateSurface,
  onEnterFieldMode,
}: PaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    // The palette borrows the reader's place; closing it gives that place back.
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    setQuery('');
    setSelectedIdx(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      window.clearTimeout(timer);
      returnFocusRef.current?.focus?.();
    };
  }, [open]);

  const items = useMemo(() => {
    const list: Array<{
      id: string;
      group: string;
      label: string;
      sub: string;
      run: () => void;
    }> = [];

    for (const u of data.undertakings) {
      list.push({
        id: `u-${u.id}`,
        group: 'UNDERTAKING',
        label: `${u.code} — ${u.title}`,
        sub: `Workflow v${u.workflowVersion} · ${u.assuranceState.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())}`,
        run: () => onOpenUndertaking(u.id),
      });
    }

    for (const a of data.actors.filter((x) => x.actorType !== 'ai_agent')) {
      list.push({
        id: `p-${a.id}`,
        group: 'SWITCH PERSONA',
        label: `${a.name} (${a.role})`,
        sub: a.institutionName ?? a.institutionId,
        run: () => onSwitchPersona(a.id),
      });
    }

    list.push(
      {
        id: 'nav-studio-wf',
        group: 'SURFACE',
        label: 'Studio · Workflows',
        sub: 'Draft, validate and publish workflows',
        run: () => onNavigateSurface('studio', 'workflows'),
      },
      {
        id: 'nav-connect-vc',
        group: 'SURFACE',
        label: 'Connect · Credential verifier',
        sub: 'Test Ed25519 signatures & SHA-256 payload integrity',
        run: () => onNavigateSurface('connect', 'vc_verifier'),
      },
      {
        id: 'nav-intel',
        group: 'SURFACE',
        label: 'Operate · Governed Operational Graph Intelligence',
        sub: 'Multi-hop analytical synthesis with clickable citations',
        run: () => onNavigateSurface('operate', 'intelligence'),
      },
      {
        id: 'nav-field',
        group: 'FIELD MODE',
        label: 'Enter Offline-First Field Mode Surface',
        sub: 'Device SHA-256 capture, local offline outbox & sync conflicts',
        run: onEnterFieldMode,
      }
    );

    const q = query.trim().toLowerCase();
    if (!q) return list.slice(0, 14);
    return list
      .filter((it) => `${it.group} ${it.label} ${it.sub}`.toLowerCase().includes(q))
      .slice(0, 14);
  }, [data, query, onOpenUndertaking, onSwitchPersona, onNavigateSurface, onEnterFieldMode]);

  useEffect(() => {
    if (!open) return;
    const active = items[selectedIdx];
    if (active) document.getElementById('palette-opt-' + active.id)?.scrollIntoView({ block: 'nearest' });
  }, [open, items, selectedIdx]);

  if (!open) return null;

  const selectedId = items[selectedIdx] ? 'palette-opt-' + items[selectedIdx].id : undefined;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="palette-box"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          // The input is the palette; Tab has nowhere else to go inside it.
          if (e.key === 'Tab') e.preventDefault();
        }}
      >
        <div className="palette-input-row">
          <Search size={15} style={{ color: 'var(--ink-tertiary)' }} />
          <input
            ref={inputRef}
            className="palette-input"
            role="combobox"
            aria-label="Command palette search"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-autocomplete="list"
            aria-activedescendant={selectedId}
            value={query}
            onChange={(e) => {
              setQuery(e.currentTarget.value);
              setSelectedIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && items[selectedIdx]) {
                e.preventDefault();
                items[selectedIdx].run();
                onClose();
              } else if (e.key === 'Escape') {
                onClose();
              }
            }}
            placeholder="Jump to undertaking, person or studio"
          />
          <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>ESC</span>
        </div>
        <div className="palette-list" id="palette-list" role="listbox" aria-label="Palette results">
          {items.map((it, idx) => (
            <button
              key={it.id}
              id={'palette-opt-' + it.id}
              role="option"
              aria-selected={idx === selectedIdx}
              tabIndex={-1}
              className={`palette-item ${idx === selectedIdx ? 'selected' : ''}`}
              onMouseEnter={() => setSelectedIdx(idx)}
              onClick={() => {
                it.run();
                onClose();
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <EpistemicPill
                    label={it.group}
                    tone={it.group === 'SWITCH PERSONA' ? 'federated' : 'authority'}
                    dot={false}
                  />
                  <span style={{ fontWeight: 500, fontSize: 12.5 }}>{it.label}</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--ink-tertiary)', marginTop: 2 }}>{it.sub}</div>
              </div>
              <ArrowRight size={13} style={{ color: 'var(--ink-tertiary)', flexShrink: 0 }} />
            </button>
          ))}
          {items.length === 0 && (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--ink-tertiary)' }}>
              No matching entities or commands in your sovereign scope.
            </div>
          )}
        </div>
        <div
          style={{
            padding: '7px 14px',
            borderTop: '1px solid var(--border-hairline)',
            background: 'var(--bg-recessed)',
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 10.5,
            color: 'var(--ink-tertiary)',
          }}
          className="mono"
        >
          <span><Command size={10} style={{ verticalAlign: -1 }} />K Launch · ↑↓ Select · ↵ Execute</span>
          <span><UserCheck size={10} style={{ verticalAlign: -1 }} /> Scope: {data.currentInstitution.code}</span>
        </div>
      </div>
    </div>
  );
}
