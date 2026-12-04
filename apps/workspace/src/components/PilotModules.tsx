import { Fragment, useCallback, useEffect, useState } from 'react';
import { motion, MotionConfig } from 'motion/react';
import { pilot } from '../api';
import { ArrowRight, ChevronRight, CircleDot, FileCheck, LayoutGrid, Plus, RefreshCw, Search, Sliders } from './icons';
import '../styles/pilot-modules.css';
import { CommunityGraph } from './CommunityGraph';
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

type CommunityView = CommunityTab | 'graph';

const COMMUNITY_VIEWS: Array<{ key: CommunityView; label: string }> = [
  { key: 'opportunities', label: 'Opportunities' },
  { key: 'people', label: 'People' },
  { key: 'knowledge', label: 'Knowledge' },
  { key: 'graph', label: 'Graph' },
];

function CommunityModule({ onToast }: { onToast?: (message: string, tone?: 'ok' | 'error') => void }) {
  const [tab, setTab] = useState<CommunityView>('opportunities');
  const [state, setState] = useState<{ data: CommunityResponse | null; error: string | null; loading: boolean }>(
    { data: null, error: null, loading: true }
  );

  const load = useCallback(async (next: CommunityView) => {
    if (next === 'graph') {
      setState({ data: null, error: null, loading: false });
      return;
    }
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
          {COMMUNITY_VIEWS.map((view) => (
            <button
              key={view.key}
              role="tab"
              aria-selected={tab === view.key}
              className={`pilot-tab ${tab === view.key ? 'is-active' : ''}`}
              onClick={() => setTab(view.key)}
            >
              {view.label}
            </button>
          ))}
        </div>

        {tab === 'graph' ? (
          <CommunityGraph onToast={onToast} />
        ) : (
        <>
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
        </>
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

const LIFECYCLES = ['draft', 'forming', 'ready', 'active', 'blocked', 'completed'] as const;

interface WorkTemplateCommitment { title: string; dueInDays: number; evidence: string }
type WorkTemplateGroup = 'field' | 'operator' | 'family';
interface WorkTemplateStep {
  key: string;
  verb: string;
  title: string;
  domain: string;
  brief: string;
  purpose: string;
  roles: string[];
  expectedOutcome: string;
  acceptance: string;
  commitments: WorkTemplateCommitment[];
  n8nWorkflow: string;
  evidenceType: string;
}
interface WorkTemplate {
  id: string;
  group: WorkTemplateGroup;
  verb: string;
  title: string;
  meta: string[];
  spine: string[];
  agent: string;
  domain: string;
  brief: string;
  purpose: string;
  roles: string[];
  expectedOutcome: string;
  acceptance: string;
  commitments: WorkTemplateCommitment[];
  steps?: WorkTemplateStep[];
  n8nWorkflow?: string;
}

const TEMPLATE_GROUPS: { key: WorkTemplateGroup; label: string; note: string }[] = [
  { key: 'field', label: 'Fields', note: 'Start something with a draft' },
  { key: 'operator', label: 'Operator', note: 'Run what already exists' },
  { key: 'family', label: 'Build', note: 'Ship a product end to end — multi-actor, n8n-orchestrated' },
];

/** Ten patterns: five fields a person opens, five operator moves an agent runs. Each is the same
 *  natively provisioned thing — an undertaking, its participants, evidence-gated commitments — so a
 *  pattern never becomes a separate product. Orchestration stays external; the record is the truth. */
const WORK_TEMPLATES: WorkTemplate[] = [
  /* ---- Fields: the five a person starts from ---- */
  {
    id: 'study',
    group: 'field',
    verb: 'Study',
    title: 'Research a real question',
    meta: ['Course project', 'dissertation', 'field study'],
    spine: ['question', 'sources', 'finding'],
    agent: 'finds sources, keeps the citations honest',
    domain: 'study',
    brief:
      'A question worth answering, answered against sources someone else can inspect. The draft holds the question, the source trail and the claim that survives it.',
    purpose:
      'A question, a source trail and a finding that can be defended in front of someone who disagrees.',
    roles: ['Lead', 'Reviewer'],
    expectedOutcome:
      'A written finding with its sources attached, defensible without the author in the room.',
    acceptance:
      'Question stated, sources cited, competing explanations addressed, and a reviewer accepts the finding.',
    commitments: [
      { title: 'Question and scope written down', dueInDays: 3, evidence: 'Research brief' },
      { title: 'Source trail assembled and cited', dueInDays: 14, evidence: 'Annotated source list' },
      { title: 'Finding defended to a reviewer', dueInDays: 30, evidence: 'Reviewed draft' },
    ],
  },
  {
    id: 'make',
    group: 'field',
    verb: 'Make',
    title: 'Build or repair something',
    meta: ['Capstone', 'prototype', 'workshop task'],
    spine: ['brief', 'build', 'proof'],
    agent: 'drafts the build plan, tracks parts and hours',
    domain: 'make',
    brief:
      'Something physical or engineered has to exist at the end. The draft locks the brief, the parts and the test that proves it works — not the enthusiasm.',
    purpose:
      'A thing that did not exist before, built to a brief and proven by a test rather than by a description.',
    roles: ['Lead', 'Contributor'],
    expectedOutcome: 'A working artefact that meets its brief and survives its own test.',
    acceptance: 'Brief agreed, artefact built, test performed and recorded with its result.',
    commitments: [
      { title: 'Brief, constraints and test defined', dueInDays: 4, evidence: 'Build brief' },
      { title: 'Artefact built to the brief', dueInDays: 21, evidence: 'Build log with parts' },
      { title: 'Test performed and recorded', dueInDays: 28, evidence: 'Test result' },
    ],
  },
  {
    id: 'serve',
    group: 'field',
    verb: 'Serve',
    title: 'Improve something local',
    meta: ['Campus', 'school', 'community project'],
    spine: ['need', 'project', 'outcome'],
    agent: 'scopes the partner, drafts the brief',
    domain: 'serve',
    brief:
      'A real place has a real problem and someone there has to want the fix. The draft names the partner, the need and the outcome they will judge.',
    purpose:
      'A local need met by work the people affected actually asked for, judged by them at the end.',
    roles: ['Lead', 'Contributor', 'Reviewer'],
    expectedOutcome: 'A partner-confirmed improvement in place, with the outcome they asked for.',
    acceptance: 'Need confirmed by the partner, work delivered, outcome accepted by them in writing.',
    commitments: [
      { title: 'Partner and need confirmed', dueInDays: 5, evidence: 'Partner note' },
      { title: 'Project delivered on site', dueInDays: 25, evidence: 'Delivery record' },
      { title: 'Outcome accepted by the partner', dueInDays: 35, evidence: 'Partner acceptance' },
    ],
  },
  {
    id: 'practice',
    group: 'field',
    verb: 'Practice',
    title: 'Turn a skill into proof',
    meta: ['Attachment', 'portfolio', 'first client'],
    spine: ['skill', 'artifact', 'reference'],
    agent: 'assembles the portfolio evidence',
    domain: 'practice',
    brief:
      'A skill is claimed and has to be shown. The draft converts the claim into artefacts and a reference who saw the work happen.',
    purpose:
      'One skill, proven by artefacts and a reference rather than by a certificate or a self-description.',
    roles: ['Lead', 'Reviewer'],
    expectedOutcome: 'A portfolio entry with the artefacts and a reference who can vouch for the work.',
    acceptance: 'Artefacts collected, a reference recorded, and the skill claim matched to the evidence.',
    commitments: [
      { title: 'Skill claim and evidence standard set', dueInDays: 2, evidence: 'Skill statement' },
      { title: 'Artefacts produced under real conditions', dueInDays: 20, evidence: 'Portfolio artefacts' },
      { title: 'Reference recorded from someone who saw it', dueInDays: 30, evidence: 'Reference record' },
    ],
  },
  {
    id: 'test',
    group: 'field',
    verb: 'Test',
    title: 'Test a small business idea',
    meta: ['Customer problem', 'cost', 'first sale'],
    spine: ['problem', 'cost', 'sale'],
    agent: 'sizes the market, prices the test',
    domain: 'test',
    brief:
      'An idea is cheap to hold and expensive to believe. The draft forces a customer, a cost and a sale attempt before anything is built.',
    purpose:
      'One customer problem tested with real money at stake — a price quoted and a sale attempted, not a survey.',
    roles: ['Lead', 'Reviewer'],
    expectedOutcome: 'Evidence of willingness to pay: a quoted price and an attempted first sale.',
    acceptance: 'Customer problem evidenced, unit cost calculated, and a sale attempt recorded with its result.',
    commitments: [
      { title: 'Customer problem evidenced by interviews', dueInDays: 7, evidence: 'Interview notes' },
      { title: 'Unit cost and price calculated', dueInDays: 12, evidence: 'Cost sheet' },
      { title: 'First sale attempted and recorded', dueInDays: 25, evidence: 'Sale attempt record' },
    ],
  },

  /* ---- Operator: the five an agent runs against live state ---- */
  {
    id: 'triage',
    group: 'operator',
    verb: 'Triage',
    title: 'Decide what needs attention now',
    meta: ['Signal', 'severity', 'queue'],
    spine: ['signal', 'severity', 'owner'],
    agent: 'ranks the queue, names the owner',
    domain: 'triage',
    brief:
      'Everything arrives at once and nothing says what matters. The draft turns the pile into a ranked queue where each item has a severity, an owner and a deadline.',
    purpose:
      'A ranked queue where every item has a severity, an owner and a deadline — and the ones that do not are explicitly dropped.',
    roles: ['Lead', 'Reviewer'],
    expectedOutcome: 'A queue in which the next action is never ambiguous and no item is ownerless.',
    acceptance: 'Every item carries severity and owner, or a recorded decision to drop it.',
    commitments: [
      { title: 'Signals collected and de-duplicated', dueInDays: 1, evidence: 'Signal set' },
      { title: 'Severity applied against stated criteria', dueInDays: 2, evidence: 'Severity record' },
      { title: 'Owners assigned for the top of the queue', dueInDays: 3, evidence: 'Assignment trail' },
    ],
  },
  {
    id: 'investigate',
    group: 'operator',
    verb: 'Investigate',
    title: 'Follow a thread to its source',
    meta: ['Source', 'chain', 'finding'],
    spine: ['lead', 'chain', 'finding'],
    agent: 'follows the chain, cites each hop',
    domain: 'investigate',
    brief:
      'A lead exists and the source is unknown. The draft records each hop in the chain with its evidence, so the conclusion can be re-walked by someone else.',
    purpose:
      'A trail from a lead to a named source, where every hop is evidenced and the finding can be re-walked independently.',
    roles: ['Lead', 'Contributor'],
    expectedOutcome: 'A finding traceable hop by hop back to its origin, with the dead ends recorded.',
    acceptance: 'Each hop evidenced, the origin named, and a reviewer can re-walk the chain unaided.',
    commitments: [
      { title: 'Lead recorded with what is already known', dueInDays: 1, evidence: 'Lead note' },
      { title: 'Chain of evidence assembled hop by hop', dueInDays: 6, evidence: 'Chain record' },
      { title: 'Finding stated with its confidence', dueInDays: 9, evidence: 'Finding record' },
    ],
  },
  {
    id: 'simulate',
    group: 'operator',
    verb: 'Simulate',
    title: 'Model the outcome before committing',
    meta: ['Model', 'run', 'forecast'],
    spine: ['model', 'run', 'forecast'],
    agent: 'runs the model, reports the spread',
    domain: 'simulate',
    brief:
      'A decision is about to be made on intuition. The draft pins the model, its assumptions and the run, so the forecast can be compared with what happens.',
    purpose:
      'A forecast with its assumptions exposed, run before the decision and kept afterwards to be judged against reality.',
    roles: ['Lead', 'Reviewer'],
    expectedOutcome: 'A recorded forecast whose assumptions are explicit and whose error can be scored later.',
    acceptance: 'Assumptions listed, run recorded with its inputs, and the forecast kept for later scoring.',
    commitments: [
      { title: 'Model and assumptions stated', dueInDays: 2, evidence: 'Model note' },
      { title: 'Run executed with recorded inputs', dueInDays: 4, evidence: 'Run record' },
      { title: 'Forecast filed against the decision it informs', dueInDays: 5, evidence: 'Linked decision' },
    ],
  },
  {
    id: 'reconcile',
    group: 'operator',
    verb: 'Reconcile',
    title: 'Resolve two records that disagree',
    meta: ['Conflict', 'authority', 'merge'],
    spine: ['conflict', 'authority', 'merge'],
    agent: 'differs the records, proposes the merge',
    domain: 'reconcile',
    brief:
      'Two records claim the same fact and differ. The draft forces the conflict into the open, names which source has authority, and writes the merge.',
    purpose:
      'One surviving record, with the conflict, the authority rule and the merge all written down rather than resolved by whoever shouted last.',
    roles: ['Lead', 'Reviewer'],
    expectedOutcome: 'A single authoritative record and a rule that prevents the same disagreement recurring.',
    acceptance: 'Conflict documented, source of authority cited, merge applied and acknowledged by both sides.',
    commitments: [
      { title: 'Both records captured with their provenance', dueInDays: 1, evidence: 'Conflict record' },
      { title: 'Authority rule applied and cited', dueInDays: 3, evidence: 'Authority note' },
      { title: 'Merge applied and acknowledged', dueInDays: 5, evidence: 'Merge trail' },
    ],
  },
  {
    id: 'monitor',
    group: 'operator',
    verb: 'Monitor',
    title: 'Watch a condition and escalate',
    meta: ['Threshold', 'watch', 'alert'],
    spine: ['threshold', 'watch', 'escalation'],
    agent: 'watches the threshold, drafts the escalation',
    domain: 'monitor',
    brief:
      'A condition can drift without anyone noticing. The draft sets the threshold, the watching cadence and the escalation that fires when it is crossed — before it is crossed.',
    purpose:
      'A standing watch with a stated threshold and a named escalation, so a drift becomes a decision instead of a surprise.',
    roles: ['Lead', 'Reviewer'],
    expectedOutcome: 'A watch that fires on a stated threshold and routes to a named owner with context attached.',
    acceptance: 'Threshold and cadence agreed, watch recorded, escalation named and tested once.',
    commitments: [
      { title: 'Threshold and cadence agreed', dueInDays: 2, evidence: 'Watch definition' },
      { title: 'Watch running against live state', dueInDays: 4, evidence: 'Watch record' },
      { title: 'Escalation tested with its owner', dueInDays: 10, evidence: 'Escalation trail' },
    ],
  },

  /* ---- Family: a product built across a network of organisations ---- */
  {
    id: 'build',
    group: 'family',
    verb: 'Build',
    title: 'Build a product end to end',
    meta: ['Research', 'fabrication', 'labour', 'delivery', 'backing'],
    spine: ['research', 'actualize', 'hire', 'deliver', 'back'],
    agent: 'orchestrates the chain across organisations',
    domain: 'make',
    brief:
      'A graduate suggests the research, the rig actualizes it, a dropout seeks and takes a job in the rig, the rig delivers the product, and users back the build. One parent undertaking, one chain of evidence, many organisations.',
    purpose:
      'A product that did not exist before, built across a network of organisations, with every handoff evidenced and every actor credited.',
    roles: ['Lead', 'Contributor', 'Reviewer'],
    expectedOutcome: 'A delivered product with research, build, labour, delivery and backing all recorded and settled.',
    acceptance:
      'Research finding accepted, artefact built and tested, labour recorded, product delivered, and at least one backing pledge recorded.',
    commitments: [
      { title: 'Parent build undertaking opened', dueInDays: 1, evidence: 'Build brief' },
    ],
    n8nWorkflow: 'w8-back',
    steps: [
      {
        key: 'research',
        verb: 'Research',
        title: 'Graduate suggests the research',
        domain: 'study',
        brief: 'A graduate proposes the question and the source trail the product will rest on.',
        purpose: 'A defensible finding that the rig can build from.',
        roles: ['Lead', 'Reviewer'],
        expectedOutcome: 'A written finding with sources attached.',
        acceptance: 'Question stated, sources cited, finding accepted by the rig.',
        commitments: [
          { title: 'Research question and scope written', dueInDays: 3, evidence: 'Research brief' },
          { title: 'Source trail assembled and cited', dueInDays: 14, evidence: 'Annotated source list' },
          { title: 'Finding defended to the rig', dueInDays: 21, evidence: 'Reviewed finding' },
        ],
        n8nWorkflow: 'w6-suggest',
        evidenceType: 'Research finding',
      },
      {
        key: 'actualize',
        verb: 'Actualize',
        title: 'Rig actualizes the research',
        domain: 'make',
        brief: 'The fabrication rig turns the finding into a build brief, parts list and test.',
        purpose: 'A buildable artefact specification grounded in the research.',
        roles: ['Lead', 'Contributor'],
        expectedOutcome: 'A build brief and parts list the rig can execute.',
        acceptance: 'Brief agreed, parts sourced, test defined.',
        commitments: [
          { title: 'Build brief and test defined', dueInDays: 4, evidence: 'Build brief' },
          { title: 'Parts sourced and logged', dueInDays: 10, evidence: 'Parts list' },
        ],
        n8nWorkflow: 'w1-commit',
        evidenceType: 'Build log',
      },
      {
        key: 'hire',
        verb: 'Hire',
        title: 'Dropout seeks and takes a job in the rig',
        domain: 'practice',
        brief: 'A dropout applies, is matched to a role in the rig, and records the engagement.',
        purpose: 'Labour capacity attached to the build with a verifiable engagement.',
        roles: ['Lead', 'Contributor'],
        expectedOutcome: 'An engagement record linking the dropout to a role in the rig.',
        acceptance: 'Application received, role assigned, engagement recorded.',
        commitments: [
          { title: 'Application and skill claim recorded', dueInDays: 2, evidence: 'Application record' },
          { title: 'Role assigned in the rig', dueInDays: 5, evidence: 'Assignment trail' },
          { title: 'Engagement recorded with a reference', dueInDays: 7, evidence: 'Engagement record' },
        ],
        n8nWorkflow: 'w7-hire',
        evidenceType: 'Labor record',
      },
      {
        key: 'deliver',
        verb: 'Deliver',
        title: 'Rig delivers the product',
        domain: 'make',
        brief: 'The rig builds, tests and delivers the product against the brief.',
        purpose: 'A delivered product that survives its own test.',
        roles: ['Lead', 'Contributor', 'Reviewer'],
        expectedOutcome: 'A working artefact delivered and accepted.',
        acceptance: 'Artefact built, test performed and recorded, delivery accepted.',
        commitments: [
          { title: 'Artefact built to the brief', dueInDays: 21, evidence: 'Build log with parts' },
          { title: 'Test performed and recorded', dueInDays: 28, evidence: 'Test result' },
          { title: 'Delivery accepted by the backer', dueInDays: 35, evidence: 'Delivery acceptance' },
        ],
        n8nWorkflow: 'w5-produce',
        evidenceType: 'Delivery proof',
      },
      {
        key: 'back',
        verb: 'Back',
        title: 'Users back the build',
        domain: 'test',
        brief: 'Users pledge backing to the delivered product; money settles externally.',
        purpose: 'Evidence of willingness to pay, recorded as a pledge.',
        roles: ['Lead', 'Reviewer'],
        expectedOutcome: 'At least one backing pledge recorded against the product.',
        acceptance: 'Backing pledge recorded with amount and backer.',
        commitments: [
          { title: 'Backing pledge recorded', dueInDays: 10, evidence: 'Backing pledge' },
          { title: 'Settlement reference linked', dueInDays: 14, evidence: 'Settlement reference' },
        ],
        n8nWorkflow: 'w8-back',
        evidenceType: 'Backing receipt',
      },
    ],
  },
];

/** A due date N days out, in the YYYY-MM-DD form the commitment endpoint validates. */
function isoInDays(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

function WorkModule({ onToast }: { onToast?: (message: string, tone?: 'ok' | 'error') => void }) {
  const [state, setState] = useState<{ data: any[] | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: true
  });
  const [spaces, setSpaces] = useState<Array<{ id: string; name: string; myRole: string }>>([]);
  const [filter, setFilter] = useState<WorkFilter>('all');
  const [query, setQuery] = useState('');
  const [refineOpen, setRefineOpen] = useState(false);
  const [lifeFocus, setLifeFocus] = useState<string | null>(null);
  const [overviewOpen, setOverviewOpen] = useState(false);
  // Templates is a view of this module, rendered in the same content area the work cards use.
  const [view, setView] = useState<'work' | 'templates'>('work');
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [provision, setProvision] = useState<{
    title: string;
    brief: string;
    spaceId: string;
    busy: boolean;
    error: string | null;
  }>({ title: '', brief: '', spaceId: '', busy: false, error: null });

  const activeTemplate = templateId ? WORK_TEMPLATES.find((t) => t.id === templateId) ?? null : null;

  // One easing curve and one stagger for every entrance in this module.
  const listVariants = { hidden: {}, show: { transition: { staggerChildren: 0.035 } } };
  const cardVariants = {
    hidden: { opacity: 0, y: 10 },
    show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: [0.16, 1, 0.3, 1] as const } },
  };

  const showTemplates = (id: string | null = null) => {
    setView('templates');
    setTemplateId(id);
    setOverviewOpen(false);
    setProvision({ title: '', brief: '', spaceId: '', busy: false, error: null });
  };

  const showWork = () => {
    setView('work');
    setTemplateId(null);
  };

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

  useEffect(() => {
    let live = true;
    pilot
      .organisations()
      .then((orgs) => {
        if (live) setSpaces((orgs ?? []).filter((o) => o.myRole === 'org_admin' || o.myRole === 'undertaking_lead'));
      })
      .catch(() => { if (live) setSpaces([]); });
    return () => { live = false; };
  }, []);

  const provisionTemplate = useCallback(async () => {
    const template = activeTemplate;
    if (!template || provision.busy) return;
    const spaceId = provision.spaceId || spaces[0]?.id || '';
    if (!spaceId) {
      setProvision((p) => ({ ...p, error: 'Choose a space where you can lead work.' }));
      return;
    }
    const title = provision.title.trim() || template.title;
    setProvision((p) => ({ ...p, busy: true, error: null }));
    try {
      const steps = template.steps ?? [];
      const isFamily = steps.length > 0;
      const parent: any = await pilot.createUndertaking({
        title,
        domain: template.domain,
        leadOrganisationId: spaceId,
        description: `${provision.brief.trim() || template.purpose}\n\nDrafted from the ${template.verb} pattern. Roles: ${template.roles.join(', ')}.`,
        expectedOutcome: template.expectedOutcome,
        acceptanceConditions: template.acceptance,
        templateKey: template.id,
      });
      const parentId = parent?.id ?? parent?.undertaking?.id;
      if (!parentId) throw new Error('Undertaking created, but the response carried no id.');
      for (const c of template.commitments) {
        await pilot.createCommitment(parentId, {
          title: c.title,
          dueDate: isoInDays(c.dueInDays),
          evidenceRequired: c.evidence,
          acceptanceCriteria: template.acceptance,
          committingOrganisationId: spaceId,
        });
      }
      let totalCommitments = template.commitments.length;
      if (isFamily) {
        for (const step of steps) {
          const sub: any = await pilot.createUndertaking({
            title: `${title} — ${step.verb}`,
            domain: step.domain,
            leadOrganisationId: spaceId,
            description: `${step.brief}\n\nStep of the ${template.verb} family. n8n workflow: ${step.n8nWorkflow}.`,
            expectedOutcome: step.expectedOutcome,
            acceptanceConditions: step.acceptance,
            parentUndertakingId: parentId,
            templateKey: `${template.id}.${step.key}`,
          });
          const subId = sub?.id ?? sub?.undertaking?.id;
          if (!subId) throw new Error('Sub-undertaking created, but the response carried no id.');
          for (const c of step.commitments) {
            await pilot.createCommitment(subId, {
              title: c.title,
              dueDate: isoInDays(c.dueInDays),
              evidenceRequired: `${step.evidenceType} — ${c.evidence}`,
              acceptanceCriteria: step.acceptance,
              committingOrganisationId: spaceId,
            });
          }
          totalCommitments += step.commitments.length;
        }
      }
      await load();
      showWork();
      onToast?.(
        `${parent?.code ?? title} drafted — ${totalCommitments} commitments proposed${isFamily ? ` across 1 parent + ${steps.length} steps` : ''}.`,
        'ok'
      );
    } catch (e: any) {
      setProvision((p) => ({ ...p, busy: false, error: e?.message || 'The draft could not be written.' }));
    }
  }, [activeTemplate, provision.busy, provision.spaceId, provision.title, provision.brief, spaces, load, onToast]);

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
  const filtered = all.filter(
    (u: any) => matchesFilter(u, filter) && matchesQuery(u) && (!lifeFocus || u.lifecycle === lifeFocus)
  );

  const templates = WORK_TEMPLATES.filter(
    (t) =>
      !q ||
      t.title.toLowerCase().includes(q) ||
      t.verb.toLowerCase().includes(q) ||
      t.meta.join(' ').toLowerCase().includes(q) ||
      t.spine.join(' ').toLowerCase().includes(q)
  );

  const leadingCount = all.filter((u: any) => u.participantRole === 'lead').length;
  const contributingCount = all.filter((u: any) => u.participantRole === 'contributor').length;
  const reviewingCount = all.filter((u: any) => u.participantRole === 'reviewer').length;
  const lifecycleCounts = LIFECYCLES.map((l) => ({ l, n: all.filter((u: any) => u.lifecycle === l).length })).filter(
    (x) => x.n > 0
  );
  const templateIndex = (id: string) => String(WORK_TEMPLATES.findIndex((x) => x.id === id) + 1).padStart(2, '0');

  return (
    <MotionConfig reducedMotion="user">
      <div className="sublime-shell-scroll">
        <main>
          <header className="work-header">
            <div>
              <h1>My work</h1>
              <p>Work you lead, contribute to, or carry responsibility in — across your spaces.</p>
            </div>
            <div className="work-header-actions">
              <button
                className="work-overview-pill"
                aria-expanded={overviewOpen}
                aria-controls="work-overview-panel"
                onClick={() => { if (view === 'templates') showWork(); setOverviewOpen((v) => !v); }}
              >
                <span className="work-overview-dot" aria-hidden="true" />
                Work overview
                <ArrowRight size={12} className="work-overview-arrow" aria-hidden="true" />
              </button>
              <button className="work-new-btn" onClick={() => showTemplates()}>
                <Plus size={13} aria-hidden="true" /> New undertaking
              </button>
            </div>
          </header>

          {/* KPI strip: three counts + scope */}
          <div className="work-kpi-strip" role="group" aria-label="Work counts">
            <button
              className="work-kpi"
              onClick={() => { showWork(); setFilter('all'); }}
              aria-pressed={filter === 'all' && view === 'work'}
            >
              <span className="work-kpi-value">{activeCount}</span>
              <span className="work-kpi-label">Active</span>
            </button>
            <button
              className="work-kpi work-kpi--action"
              onClick={() => { showWork(); setFilter('awaiting-me'); }}
              aria-pressed={filter === 'awaiting-me' && view === 'work'}
            >
              <span className="work-kpi-value">{needsActionCount}</span>
              <span className="work-kpi-label">Needs action</span>
            </button>
            <button
              className="work-kpi"
              onClick={() => { showWork(); setFilter('completed'); }}
              aria-pressed={filter === 'completed' && view === 'work'}
            >
              <span className="work-kpi-value">{completedCount}</span>
              <span className="work-kpi-label">Completed</span>
            </button>
            <span className="work-kpi-scope">Scope · All spaces</span>
          </div>

          {overviewOpen && view === 'work' && (
            <div className="work-overview" id="work-overview-panel" role="group" aria-label="Work overview">
              <button className="work-overview-cell" onClick={() => { setFilter('leading'); setOverviewOpen(false); }}>
                <span className="work-overview-value">{leadingCount}</span>
                <span className="work-overview-label">Leading</span>
              </button>
              <button className="work-overview-cell" onClick={() => { setFilter('contributing'); setOverviewOpen(false); }}>
                <span className="work-overview-value">{contributingCount}</span>
                <span className="work-overview-label">Contributing</span>
              </button>
              <button className="work-overview-cell" onClick={() => { setFilter('contributing'); setOverviewOpen(false); }}>
                <span className="work-overview-value">{reviewingCount}</span>
                <span className="work-overview-label">Reviewing</span>
              </button>
              <span className="work-overview-note">
                {spaces.length} {spaces.length === 1 ? 'space' : 'spaces'} you can provision in
              </span>
            </div>
          )}

          {/* Search — filters whichever set the row below is showing */}
          <div className="work-search-row">
            <label className="work-search" htmlFor="work-search-input">
              <Search size={13} aria-hidden="true" />
              <input
                id="work-search-input"
                type="search"
                placeholder={view === 'templates' ? 'Search patterns…' : 'Search undertakings…'}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={view === 'templates' ? 'Search patterns' : 'Search undertakings'}
              />
            </label>
          </div>

          <div className="work-filter-row">
            <div className="work-filter-tabs" role="tablist" aria-label="Work filters">
              {WORK_FILTERS.map(({ key, label }) => (
                <button
                  key={key}
                  role="tab"
                  aria-selected={filter === key && view === 'work'}
                  className={`work-filter ${filter === key && view === 'work' ? 'is-active' : ''}`}
                  onClick={() => { showWork(); setFilter(key); }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="work-tools">
              <button
                className={`work-templates-btn ${view === 'templates' ? 'is-active' : ''}`}
                aria-pressed={view === 'templates'}
                onClick={() => (view === 'templates' ? showWork() : showTemplates())}
              >
                <LayoutGrid size={12} aria-hidden="true" />
                Templates
                <span className="work-templates-count">{String(WORK_TEMPLATES.length).padStart(2, '0')}</span>
              </button>
              <button
                className={`work-filter-btn ${refineOpen ? 'is-open' : ''}`}
                aria-label="Refine by lifecycle"
                aria-expanded={refineOpen}
                onClick={() => setRefineOpen((v) => !v)}
              >
                <Sliders size={13} aria-hidden="true" />
              </button>
            </div>
          </div>

          {refineOpen && view === 'work' && (
            <div className="work-refine-row">
              <span className="work-refine-label">Lifecycle</span>
              {lifecycleCounts.map(({ l, n }) => (
                <button
                  key={l}
                  className={`work-refine-chip ${lifeFocus === l ? 'is-active' : ''}`}
                  aria-pressed={lifeFocus === l}
                  onClick={() => setLifeFocus(lifeFocus === l ? null : l)}
                >
                  {l}
                  <span className="work-refine-count">{n}</span>
                </button>
              ))}
              {lifeFocus && (
                <button className="work-refine-clear" onClick={() => setLifeFocus(null)}>Clear</button>
              )}
            </div>
          )}

          {/* The content area: undertaking cards, the pattern grid, or one draft — same place */}
          {view === 'templates' ? (
            activeTemplate ? (
              <section className="work-draft" aria-label={`Draft from the ${activeTemplate.verb} pattern`}>
                <button className="work-library-back" onClick={() => showTemplates()}>
                  <span aria-hidden="true">←</span> Templates
                </button>

                <div className="work-library-detail">
                  <motion.div
                    className="work-draft-sheet"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <header className="work-library-head">
                      <span className="work-library-eyebrow">
                        Draft · {templateIndex(activeTemplate.id)} / {activeTemplate.verb}
                      </span>
                      <h2 className="work-library-title">{activeTemplate.title}</h2>
                      <p className="work-library-lede">{activeTemplate.purpose}</p>
                      <div className="work-tpl-spine work-tpl-spine--detail">
                        {activeTemplate.spine.map((step, i) => (
                          <Fragment key={step}>
                            {i > 0 && <i aria-hidden="true">→</i>}
                            <span>{step}</span>
                          </Fragment>
                        ))}
                      </div>
                    </header>

                    <div className="work-draft-fields">
                      <label className="work-field work-field--wide">
                        <span className="work-field-label">Title</span>
                        <input
                          className="work-field-input"
                          value={provision.title}
                          placeholder={activeTemplate.title}
                          onChange={(e) => setProvision((p) => ({ ...p, title: e.target.value }))}
                        />
                      </label>
                      <label className="work-field work-field--wide">
                        <span className="work-field-label">Brief</span>
                        <textarea
                          className="work-field-input work-field-textarea"
                          value={provision.brief}
                          placeholder={activeTemplate.brief}
                          onChange={(e) => setProvision((p) => ({ ...p, brief: e.target.value }))}
                        />
                      </label>
                    </div>

                    <div className="work-draft-rail-head">
                      <h3 className="work-section-label">
                        Commitments drafted
                        <span className="work-section-count">
                          {String(activeTemplate.commitments.length).padStart(2, '0')}
                        </span>
                      </h3>
                      <span className="work-draft-rail-note">Evidence gate on each</span>
                    </div>
                    <ol className="work-draft-rail">
                      {activeTemplate.commitments.map((c, i) => (
                        <li key={c.title} className="work-draft-step">
                          <span className="work-draft-step-n">{String(i + 1).padStart(2, '0')}</span>
                          <span className="work-draft-step-body">
                            <span className="work-draft-step-title">{c.title}</span>
                            <span className="work-draft-step-meta">
                              due in {c.dueInDays}d · evidence: {c.evidence}
                            </span>
                          </span>
                          <span className="work-draft-step-gate" aria-hidden="true" />
                        </li>
                      ))}
                    </ol>

                    <div className="work-library-spec">
                      <div className="work-library-spec-cell">
                        <span className="work-template-spec-label">Participant roles</span>
                        <span className="work-template-spec-value">{activeTemplate.roles.join(' · ')}</span>
                      </div>
                      <div className="work-library-spec-cell">
                        <span className="work-template-spec-label">Expected outcome</span>
                        <span className="work-template-spec-value">{activeTemplate.expectedOutcome}</span>
                      </div>
                      <div className="work-library-spec-cell work-library-spec-cell--wide">
                        <span className="work-template-spec-label">Acceptance</span>
                        <span className="work-template-spec-value">{activeTemplate.acceptance}</span>
                      </div>
                    </div>
                  </motion.div>

                  <aside className="work-library-aside" aria-label="Write this draft">
                    <span className="work-template-spec-label">Draft target</span>

                    {spaces.length > 0 ? (
                      <label className="work-field">
                        <span className="work-field-label">Lead space</span>
                        <select
                          className="work-field-input"
                          value={provision.spaceId || spaces[0]?.id}
                          onChange={(e) => setProvision((p) => ({ ...p, spaceId: e.target.value }))}
                        >
                          {spaces.map((s) => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <p className="work-library-note">
                        You need a space where you are an administrator or undertaking lead to draft work.
                      </p>
                    )}

                    <dl className="work-draft-summary">
                      <div>
                        <dt>Undertaking</dt>
                        <dd>01 draft</dd>
                      </div>
                      <div>
                        <dt>Commitments</dt>
                        <dd>{String(activeTemplate.commitments.length).padStart(2, '0')} proposed</dd>
                      </div>
                      <div>
                        <dt>Participants</dt>
                        <dd>{String(activeTemplate.roles.length).padStart(2, '0')} roles</dd>
                      </div>
                    </dl>

                    {provision.error && (
                      <p className="work-library-error" role="alert">{provision.error}</p>
                    )}

                    <button
                      className="work-provision-btn"
                      onClick={provisionTemplate}
                      disabled={provision.busy || spaces.length === 0}
                    >
                      {provision.busy ? 'Writing draft…' : 'Draft undertaking'}
                    </button>
                    <p className="work-library-note">
                      {activeTemplate.agent.charAt(0).toUpperCase() + activeTemplate.agent.slice(1)} — the record is
                      written through the APT-LABS API, not by the orchestrator.
                    </p>
                  </aside>
                </div>
              </section>
            ) : templates.length === 0 ? (
              <EmptyState
                title="No patterns match your search"
                hint="Try a different term, or clear the search."
              />
            ) : (
              <section aria-label="Templates">
                {TEMPLATE_GROUPS.map((group) => {
                  const items = templates.filter((t) => t.group === group.key);
                  if (items.length === 0) return null;
                  return (
                    <div key={group.key} className="work-tpl-group">
                      <div className="work-tpl-group-head">
                        <h2 className="work-section-label">
                          {group.label}
                          <span className="work-section-count">{String(items.length).padStart(2, '0')}</span>
                        </h2>
                        <span className="work-tpl-group-note">{group.note}</span>
                      </div>
                      <motion.div
                        className="work-library-grid"
                        initial="hidden"
                        animate="show"
                        variants={listVariants}
                      >
                        {items.map((t) => (
                          <motion.button
                            key={t.id}
                            className="work-tpl"
                            variants={cardVariants}
                            onClick={() => showTemplates(t.id)}
                            aria-label={`Start a draft from the ${t.verb} pattern`}
                          >
                            <span className="work-tpl-top">
                              <span className="work-tpl-id">
                                {templateIndex(t.id)} / <b>{t.verb}</b>
                              </span>
                              <span className="work-tpl-gates">
                                {String(t.commitments.length).padStart(2, '0')} gates
                              </span>
                            </span>
                            <span className="work-tpl-title">{t.title}</span>
                            <span className="work-tpl-meta">{t.meta.join(' · ')}</span>
                            <span className="work-tpl-spine" aria-hidden="true">
                              {t.spine.map((step, i) => (
                                <Fragment key={step}>
                                  {i > 0 && <i>→</i>}
                                  <span>{step}</span>
                                </Fragment>
                              ))}
                            </span>
                            <span className="work-tpl-foot">
                              <span className="work-tpl-agent">KEMET {t.agent}</span>
                              <span className="work-tpl-open">Start a draft <i aria-hidden="true">↗</i></span>
                            </span>
                          </motion.button>
                        ))}
                      </motion.div>
                    </div>
                  );
                })}
              </section>
            )
          ) : filtered.length === 0 ? (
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
    </MotionConfig>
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
      return <CommunityModule onToast={_onToast} />;
    case 'work':
      return <WorkModule onToast={_onToast} />;
    case 'records':
      return <RecordsModule />;
          default:
        return <TodayModule onNavigate={onNavigate} onToast={_onToast} />;
  }
}
