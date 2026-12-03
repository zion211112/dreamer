import { useCallback, useEffect, useState } from 'react';
import { pilot } from '../api';
import { ArrowRight, CircleDot, FileCheck, Plus, Wrench } from './icons';
import '../styles/pilot-modules.css';
import type { CommunityResponse, CommunityTab, CommunityKnowledgeItem, CommunityPerson, CommunityOpportunity, PilotKnowledgeRecord } from '../../shared/types';

export type PilotModule = 'today' | 'community' | 'work' | 'records';

interface TodayItem {
  id: string;
  kind: string;
  title: string;
  detail: string;
  undertakingId: string;
  undertakingCode: string;
  dueDate: string | null;
  severity: 'critical' | 'attention' | 'info';
  action: string;
}
interface TodayResponse {
  items: TodayItem[];
  counts: { critical: number; attention: number; info: number };
}

interface Props {
  module: PilotModule;
  onToast: (message: string, tone?: 'ok' | 'error') => void;
  /** Navigate the user to a specific module (e.g. from Today to My work). */
  onNavigate: (module: PilotModule) => void;
}

function SeverityTag({ severity }: { severity: TodayItem['severity'] }) {
  const label = severity === 'critical' ? 'Critical' : severity === 'attention' ? 'Attention' : 'Info';
  return <span className={`pilot-sev pilot-sev--${severity}`}>{label}</span>;
}

function EmptyState({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="pilot-empty" role="status">
      <p className="pilot-empty-title">{title}</p>
      <p className="pilot-empty-hint">{hint}</p>
    </div>
  );
}

function EvidenceLabel() {
  return (
    <span className="sublime-chip sublime-chip-gold" title="Prototype data — not a verified record">
      <CircleDot size={11} aria-hidden="true" /> PROTOTYPE
    </span>
  );
}

/* ------------------------------ TODAY ------------------------------ */

function TodayModule({ onNavigate }: { onNavigate: (m: PilotModule) => void; onToast: (m: string, tone?: 'ok' | 'error') => void }) {
  const [state, setState] = useState<{ data: TodayResponse | null; error: string | null; loading: boolean }>(
    { data: null, error: null, loading: true }
  );

  const load = useCallback(async () => {
    setState({ data: null, error: null, loading: true });
    try {
      const data = await pilot.today();
      setState({ data, error: null, loading: false });
    } catch (e: any) {
      setState({ data: null, error: e?.message || 'Unable to load today’s queue.', loading: false });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (state.loading) return <p className="pilot-loading">Loading today’s queue…</p>;
  if (state.error) return <p className="pilot-error" role="alert">{state.error}</p>;

  const { items, counts } = state.data!;
  return (
    <div className="sublime-shell-scroll">
      <main className="today-exceptions">
        <header className="today-exceptions-header">
          <div>
            <h1>Today</h1>
            <p>What needs your attention right now. Everything is scoped to your organisations.</p>
          </div>
          <button className="btn btn-primary btn-new-undertaking" onClick={() => onNavigate('work')}>
            <Plus size={13} aria-hidden="true" /> New Undertaking
          </button>
        </header>

        <div className="pilot-today-counts" aria-label="Severity counts">
          <button className="pilot-count" onClick={() => onNavigate('work')} aria-label={`${counts.critical} critical items in My work`}>
            <span className="pilot-count-val">{counts.critical}</span>
            <span className="pilot-count-label">Critical</span>
          </button>
          <button className="pilot-count" onClick={() => onNavigate('work')} aria-label={`${counts.attention} items needing attention`}>
            <span className="pilot-count-val">{counts.attention}</span>
            <span className="pilot-count-label">Attention</span>
          </button>
          <button className="pilot-count" onClick={() => onNavigate('work')} aria-label={`${counts.info} informational items`}>
            <span className="pilot-count-val">{counts.info}</span>
            <span className="pilot-count-label">Info</span>
          </button>
        </div>

        {items.length > 0 ? (
          <section className="today-exception-list" aria-label="Today’s queue">
            {items.map((item) => (
              <button
                key={item.id}
                className="today-exception-row"
                onClick={() => onNavigate(item.kind.startsWith('work') || item.kind.startsWith('com') ? 'work' : 'records')}
                aria-label={`${item.title}. ${item.action}`}
              >
                <span className="today-exception-copy">
                  <span className="today-exception-flow">
                    <SeverityTag severity={item.severity} />
                    {item.undertakingCode}
                  </span>
                  <span className="today-exception-title">{item.title}</span>
                  <span className="today-exception-detail">{item.detail}</span>
                </span>
                <span className="today-exception-action">
                  <span className="today-exception-open">
                    {item.action}
                    <ArrowRight size={13} />
                  </span>
                </span>
              </button>
            ))}
          </section>
        ) : (
          <EmptyState
            title="Nothing needs your attention"
            hint="No critical or overdue items across your organisations. Check back when work moves."
          />
        )}
      </main>
    </div>
  );
}

/* --------------------------- COMMUNITY --------------------------- */

function CommunityModule() {
  const [tab, setTab] = useState<CommunityTab>('opportunities');
  const [state, setState] = useState<{ data: CommunityResponse | null; error: string | null; loading: boolean }>(
    { data: null, error: null, loading: true }
  );

  const load = useCallback(async (next: CommunityTab) => {
    setState({ data: null, error: null, loading: true });
    try {
      const data = await pilot.community(next);
      setState({ data, error: null, loading: false });
    } catch (e: any) {
      setState({ data: null, error: e?.message || 'Unable to load community feed.', loading: false });
    }
  }, []);

  useEffect(() => {
    load(tab);
  }, [tab, load]);

  const items = state.data?.items ?? [];

  return (
    <div className="sublime-shell-scroll">
      <main>
        <header className="today-exceptions-header">
          <div>
            <h1>Community</h1>
            <p>Open work, people, and knowledge across your organisations.</p>
          </div>
          <EvidenceLabel />
        </header>

        <div className="pilot-tabs" role="tablist" aria-label="Community views">
          {(['opportunities', 'people', 'knowledge'] as CommunityTab[]).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={`pilot-tab ${tab === t ? 'is-active' : ''}`}
              onClick={() => setTab(t)}
            >
              {t === 'opportunities' ? 'Opportunities' : t === 'people' ? 'People' : 'Knowledge'}
            </button>
          ))}
        </div>

        {state.loading && <p className="pilot-loading">Loading…</p>}
        {state.error && <p className="pilot-error" role="alert">{state.error}</p>}
        {!state.loading && !state.error && items.length === 0 && (
          <EmptyState
            title={tab === 'opportunities' ? 'No open work' : tab === 'people' ? 'No members yet' : 'No knowledge yet'}
            hint="Nothing matches this view for your organisations yet."
          />
        )}
        {!state.loading && !state.error && items.length > 0 && (
          <ul className="pilot-list">
            {items.map((raw) => {
              const item = raw as unknown as Record<string, unknown>;
              const name = String(item.id ?? item.personId ?? item.code ?? Math.random());
              const title = String(item.title ?? item.name ?? item.code ?? 'Untitled');
              const sub =
                item.kind === 'knowledge'
                  ? String(item.organisation ?? '')
                  : item.kind === 'people'
                    ? `${String(item.role ?? '')} · ${String(item.organisation ?? '')}`
                    : `${String(item.code ?? '')} · ${String(item.lifecycle ?? '')} · ${String(item.leadOrganisation ?? '')}`;
              return (
                <li key={name} className="pilot-list-item">
                  <span className="pilot-list-title">{String(title)}</span>
                  <span className="pilot-list-sub">{sub}</span>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}

/* ------------------------------ MY WORK ------------------------------ */

function WorkModule() {
  const [state, setState] = useState<{ data: any[] | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: true
  });

  const load = useCallback(async () => {
    setState({ data: null, error: null, loading: true });
    try {
      const data = await pilot.undertakings();
      setState({ data, error: null, loading: false });
    } catch (e: any) {
      setState({ data: null, error: e?.message || 'Unable to load your work.', loading: false });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (state.loading) return <div className="sublime-shell-scroll"><p className="pilot-loading">Loading your work…</p></div>;
  if (state.error) return <div className="sublime-shell-scroll"><p className="pilot-error" role="alert">{state.error}</p></div>;

  const items = state.data ?? [];
  return (
    <div className="sublime-shell-scroll">
      <main>
        <header className="today-exceptions-header">
          <div>
            <h1>My work</h1>
            <p>Undertakings your organisations lead or take part in.</p>
          </div>
          <EvidenceLabel />
        </header>
        {items.length === 0 ? (
          <EmptyState title="No undertakings yet" hint="Create one in your organisation, or join one through an invitation." />
        ) : (
          <ul className="pilot-list">
            {items.map((u: any) => (
              <li key={u.id} className="pilot-list-item">
                <span className="pilot-list-title">
                  <Wrench size={13} aria-hidden="true" /> {u.code} · {u.title}
                </span>
                <span className="pilot-list-sub">
                  {u.domain} · {u.lifecycle}
                  {u.expectedOutcome ? ` · ${u.expectedOutcome}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}

/* ------------------------------ RECORDS ------------------------------ */

function RecordsModule() {
  const [state, setState] = useState<{ data: PilotKnowledgeRecord[] | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: true
  });

  const load = useCallback(async () => {
    setState({ data: null, error: null, loading: true });
    try {
      const data = await pilot.knowledge();
      setState({ data, error: null, loading: false });
    } catch (e: any) {
      setState({ data: null, error: e?.message || 'Unable to load records.', loading: false });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (state.loading) return <div className="sublime-shell-scroll"><p className="pilot-loading">Loading records…</p></div>;
  if (state.error) return <div className="sublime-shell-scroll"><p className="pilot-error" role="alert">{state.error}</p></div>;

  const items = state.data ?? [];
  return (
    <div className="sublime-shell-scroll">
      <main>
        <header className="today-exceptions-header">
          <div>
            <h1>Records</h1>
            <p>Knowledge and lessons captured by your organisations.</p>
          </div>
          <EvidenceLabel />
        </header>
        {items.length === 0 ? (
          <EmptyState title="No records yet" hint="Knowledge you and your organisations capture will appear here." />
        ) : (
          <ul className="pilot-list">
            {items.map((k) => (
              <li key={k.id} className="pilot-list-item">
                <span className="pilot-list-title">
                  <FileCheck size={13} aria-hidden="true" /> {k.code} · {k.title}
                </span>
                <span className="pilot-list-sub">
                  {k.kind} · {k.status}
                  {k.organisation ? ` · ${k.organisation}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}

/* ---------------------------- DISPATCHER ---------------------------- */

export function PilotModules({ module, onNavigate, onToast: _onToast }: Props) {
  switch (module) {
    case 'today':
      return <TodayModule onNavigate={onNavigate} onToast={_onToast} />;
    case 'community':
      return <CommunityModule />;
    case 'work':
      return <WorkModule />;
    case 'records':
      return <RecordsModule />;
    default:
      return <TodayModule onNavigate={onNavigate} />;
  }
}
