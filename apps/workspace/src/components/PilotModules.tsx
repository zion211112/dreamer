import { useCallback, useEffect, useState } from 'react';
import { pilot } from '../api';
import { ArrowRight, CircleDot, FileCheck, Plus, RefreshCw, Search, Sliders } from './icons';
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
  const [today, setToday] = useState<{ data: TodayResponse | null; error: string | null; loading: boolean }>(
    { data: null, error: null, loading: true }
  );
  const [recentRecords, setRecentRecords] = useState<PilotKnowledgeRecord[]>([]);
  const [openings, setOpenings] = useState<CommunityOpportunity[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setToday({ data: null, error: null, loading: true });
    try {
      const [todayData, records, comm] = await Promise.allSettled([
        pilot.today() as Promise<TodayResponse>,
        pilot.knowledge(),
        pilot.community('opportunities'),
      ]);
      if (todayData.status === 'fulfilled') {
        setToday({ data: todayData.value, error: null, loading: false });
      } else {
        setToday({ data: null, error: (todayData.reason as Error)?.message || 'Unable to load today’s queue.', loading: false });
      }
      if (records.status === 'fulfilled') setRecentRecords(records.value.slice(0, 4));
      if (comm.status === 'fulfilled') setOpenings((comm.value.items ?? []) as CommunityOpportunity[]);
    } catch (e: any) {
      setToday({ data: null, error: e?.message || 'Unable to load today’s queue.', loading: false });
    }
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  useEffect(() => { load(); }, [load]);

  if (today.loading) return <p className="pilot-loading">Loading today’s queue…</p>;
  if (today.error) return <p className="pilot-error" role="alert">{today.error}</p>;

  const { items } = today.data!;
  const topItem = items[0];
  const topLinked = topItem ? `${topItem.undertakingCode} · ${topItem.title}` : 'No active undertaking';
  return (
    <div className="sublime-shell-scroll">
      <main className="today-bento">
        <header className="today-bento-header">
          <div>
            <h1>Today</h1>
            <p>What needs your attention right now. Everything is scoped to your organisations.</p>
          </div>
          <div className="today-header-actions">
            <button
              className="today-refresh-btn"
              onClick={refresh}
              disabled={refreshing}
              aria-label="Refresh today’s data"
            >
              <RefreshCw size={13} className={refreshing ? 'today-refresh-spin' : undefined} aria-hidden="true" />
              <span>{refreshing ? 'Refreshing' : 'Refresh'}</span>
            </button>
            <button className="btn btn-primary today-new-und-btn" onClick={() => onNavigate('work')}>
              <Plus size={13} aria-hidden="true" /> New Undertaking
            </button>
          </div>
        </header>

        {/* Suggested action hero */}
        <article className="today-hero">
          <div className="today-hero-top">
            <span className="today-hero-eyebrow">Your next move</span>
            <span className="today-hero-tag">{topItem ? 'Needs focus' : 'Ready to advance'}</span>
          </div>
          <h2 className="today-hero-title">
            {topItem ? topItem.title : 'No active suggestions yet'}
          </h2>
          <p className="today-hero-copy">
            {topItem
              ? topItem.detail
              : 'Once you start an undertaking, your next highest-value step will appear here.'}
          </p>

          {topItem && (
            <div className="today-hero-action">
              <div className="today-hero-action-row">
                <div>
                  <span className="today-hero-action-label">Suggested action</span>
                  <span className="today-hero-action-name">{topItem.action}</span>
                </div>
                <span className="today-hero-action-tag">Needs focus</span>
              </div>
              <div className="today-hero-action-desc">
                Expected output: {topItem.detail}
              </div>
              <div className="today-hero-action-meta">
                <div className="today-hero-progress">
                  <span />
                </div>
                <span className="today-hero-progress-label">Scoping progress</span>
                <button className="today-hero-continue" onClick={() => onNavigate('work')}>
                  Continue <ArrowRight size={11} />
                </button>
              </div>
            </div>
          )}

          <div className="today-hero-foot">
            <span>{topLinked}</span>
            {topItem && <span>{topItem.undertakingCode}</span>}
          </div>
        </article>

        <div className="today-bento-grid">
          {/* Attention queue */}
          <section className="today-panel today-panel--attention" aria-label="Attention queue">
            <div className="today-panel-head">
              <span className="today-panel-eyebrow">Attention</span>
            </div>
            {items.length > 0 ? (
              <div className="today-panel-body">
                {items.map((item) => (
                  <button
                    key={item.id}
                    className="today-queue-row"
                    onClick={() => onNavigate(item.kind.startsWith('work') || item.kind.startsWith('com') ? 'work' : 'records')}
                    aria-label={`${item.title}. ${item.action}`}
                  >
                    <span className="today-queue-copy">
                      <span className="today-queue-flow">
                        <SeverityTag severity={item.severity} />
                        <span className="today-queue-code">{item.undertakingCode}</span>
                      </span>
                      <span className="today-queue-title">{item.title}</span>
                      <span className="today-queue-detail">{item.detail}</span>
                    </span>
                    <span className="today-queue-action">
                      {item.action}
                      <ArrowRight size={12} />
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="today-panel-empty">Clear queue. Nothing blocked or overdue.</div>
            )}
          </section>

          {/* Recent record activity */}
          <section className="today-panel today-panel--records" aria-label="Recent record activity">
            <div className="today-panel-head">
              <span className="today-panel-eyebrow">Recent records</span>
              <button className="today-panel-link" onClick={() => onNavigate('records')}>All records →</button>
            </div>
            {recentRecords.length > 0 ? (
              <div className="today-panel-body">
                {recentRecords.map((r) => (
                  <button key={r.id} className="today-record-row" onClick={() => onNavigate('records')}>
                    <span className="today-record-copy">
                      <span className="today-record-code">{r.code}</span>
                      <span className="today-record-title">{r.title}</span>
                    </span>
                    <span className="today-record-meta">{r.kind}{r.status ? ` · ${r.status}` : ''}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="today-panel-empty">No records yet. Knowledge you capture will appear here.</div>
            )}
          </section>

          {/* Relevant openings */}
          <section className="today-panel today-panel--openings" aria-label="Relevant openings">
            <div className="today-panel-head">
              <span className="today-panel-eyebrow">Relevant openings</span>
              <button className="today-panel-link" onClick={() => onNavigate('community')}>Community →</button>
            </div>
            {openings.length > 0 ? (
              <div className="today-panel-body">
                {openings.map((o) => (
                  <button key={o.id} className="today-opening-row" onClick={() => onNavigate('community')}>
                    <span className="today-opening-copy">
                      <span className="today-opening-code">{o.code}</span>
                      <span className="today-opening-title">{o.title}</span>
                    </span>
                    <span className="today-opening-meta">{o.lifecycle}{o.leadOrganisation ? ` · ${o.leadOrganisation}` : ''}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="today-panel-empty">No open opportunities yet. Check Community for live openings.</div>
            )}
          </section>

        </div>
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

type WorkFilter = 'all' | 'leading' | 'contributing' | 'awaiting-me' | 'completed';
const WORK_FILTERS: { key: WorkFilter; label: string }[] = [
  { key: 'all', label: 'All work' },
  { key: 'leading', label: 'Leading' },
  { key: 'contributing', label: 'Contributing' },
  { key: 'awaiting-me', label: 'Needs my action' },
  { key: 'completed', label: 'Completed' },
];

/** Map the session person's participant role to a human, action-ready label. */
function roleLabel(role: string | null | undefined): string | null {
  if (role === 'lead') return 'Lead';
  if (role === 'contributor') return 'Contributor';
  if (role === 'reviewer') return 'Reviewer';
  return null;
}

function lifePillClass(lifecycle: string): string {
  switch (lifecycle) {
    case 'active': return 'work-pill--active';
    case 'forming': return 'work-pill--forming';
    case 'ready': return 'work-pill--ready';
    case 'blocked': return 'work-pill--blocked';
    case 'draft': return 'work-pill--draft';
    case 'completed': return 'work-pill--completed';
    case 'archived': return 'work-pill--archived';
    default: return 'work-pill--neutral';
  }
}

function WorkModule() {
  const [state, setState] = useState<{ data: any[] | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: true
  });
  const [filter, setFilter] = useState<WorkFilter>('all');
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setState({ data: null, error: null, loading: true });
    try {
      const data = await pilot.undertakings();
      setState({ data, error: null, loading: false });
    } catch (e: any) {
      setState({ data: null, error: e?.message || 'Unable to load your work.', loading: false });
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (state.loading) return <div className="sublime-shell-scroll"><p className="pilot-loading">Loading your work…</p></div>;
  if (state.error) return <div className="sublime-shell-scroll"><p className="pilot-error" role="alert">{state.error}</p></div>;

  const all = state.data ?? [];

  // KPI strip: ACTIVE = non-terminal lifecycles, NEEDS ACTION = anything with a nextAction
  // (blocked or pending), COMPLETED = terminal lifecycles. Mirrors the reference layout.
  const activeCount = all.filter((u: any) => !['completed', 'archived'].includes(u.lifecycle)).length;
  const needsActionCount = all.filter((u: any) => u.nextAction).length;
  const completedCount = all.filter((u: any) => ['completed', 'archived'].includes(u.lifecycle)).length;

  const q = query.trim().toLowerCase();
  const matchesQuery = (u: any) =>
    !q ||
    u.title.toLowerCase().includes(q) ||
    (u.code ?? '').toLowerCase().includes(q) ||
    (u.domain ?? '').toLowerCase().includes(q);
  const matchesFilter = (u: any, f: WorkFilter): boolean => {
    switch (f) {
      case 'all': return true;
      case 'leading': return u.participantRole === 'lead';
      case 'contributing': return u.participantRole === 'contributor' || u.participantRole === 'reviewer';
      case 'awaiting-me': return Boolean(u.nextAction);
      case 'completed': return ['completed', 'archived'].includes(u.lifecycle);
    }
  };
  const filtered = all.filter((u: any) => matchesFilter(u, filter) && matchesQuery(u));

  return (
    <div className="sublime-shell-scroll">
      <main>
        <header className="work-header">
          <div>
            <h1>My work</h1>
            <p>Work you lead, contribute to, or carry responsibility in — across your spaces.</p>
          </div>
          <div className="work-header-actions">
            <button className="work-new-btn" onClick={() => {}}>
              <Plus size={13} aria-hidden="true" /> New undertaking
            </button>
            <button className="work-overview-link">
              Work overview <ArrowRight size={12} />
            </button>
          </div>
        </header>

        {/* KPI strip: three counts + scope */}
        <div className="work-kpi-strip" role="group" aria-label="Work counts">
          <button className="work-kpi" onClick={() => setFilter('all')} aria-pressed={filter === 'all'}>
            <span className="work-kpi-value">{activeCount}</span>
            <span className="work-kpi-label">Active</span>
          </button>
          <button className="work-kpi work-kpi--action" onClick={() => setFilter('awaiting-me')} aria-pressed={filter === 'awaiting-me'}>
            <span className="work-kpi-value">{needsActionCount}</span>
            <span className="work-kpi-label">Needs action</span>
          </button>
          <button className="work-kpi" onClick={() => setFilter('completed')} aria-pressed={filter === 'completed'}>
            <span className="work-kpi-value">{completedCount}</span>
            <span className="work-kpi-label">Completed</span>
          </button>
          <span className="work-kpi-scope">Scope · All spaces</span>
        </div>

        {/* Search */}
        <div className="work-search-row">
          <label className="work-search" htmlFor="work-search-input">
            <Search size={13} aria-hidden="true" />
            <input
              id="work-search-input"
              type="search"
              placeholder="Search undertakings…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search undertakings"
            />
          </label>
        </div>

        <div className="work-filter-row" role="tablist" aria-label="Work filters">
          {WORK_FILTERS.map(({ key, label }) => (
            <button
              key={key}
              role="tab"
              aria-selected={filter === key}
              className={`work-filter ${filter === key ? 'is-active' : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
          <span className="work-filter-spacer" />
          <button className="work-templates-link">Templates</button>
          <button className="work-filters-toggle" aria-label="More filters">
            <Sliders size={13} aria-hidden="true" />
          </button>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            title={q ? 'No undertakings match your search' : 'No undertakings here'}
            hint={q
              ? 'Try a different term, or clear the search.'
              : 'Create one in your organisation, or join one through an invitation.'}
          />
        ) : (
          <section aria-label="Your undertakings">
            <h2 className="work-section-label">Your undertakings</h2>
            <div className="work-card-grid">
              {filtered.map((u: any) => {
                const role = roleLabel(u.participantRole);
                const next = u.nextAction as string | null | undefined;
                const sub = `${u.domain ?? ''}${u.domain ? ' · ' : ''}${u.leadOrganisationName ?? 'Individual undertaking'}`;
                return (
                  <article key={u.id} className="work-card" data-lifecycle={u.lifecycle}>
                    <div className="work-card-top">
                      <span className={`work-pill ${lifePillClass(u.lifecycle)}`}>{u.lifecycle}</span>
                      {role && <span className="work-role-tag">{role}</span>}
                    </div>
                    <h3 className="work-card-title">{u.title}</h3>
                    <p className="work-card-sub">{sub}</p>
                    {next && (
                      <div className="work-card-next">
                        <span className="work-card-next-label">Next</span>
                        <span className="work-card-next-text">{next}</span>
                      </div>
                    )}
                    <div className="work-card-foot">
                      <span className="work-card-code">{u.code}</span>
                      {u.counts?.openWorkItems > 0 && (
                        <span className="work-card-meta">{u.counts.openWorkItems} open</span>
                      )}
                      {u.counts?.blockedWork > 0 && (
                        <span className="work-card-meta work-card-meta--blocked">{u.counts.blockedWork} blocked</span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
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
        return <TodayModule onNavigate={onNavigate} onToast={_onToast} />;
  }
}
