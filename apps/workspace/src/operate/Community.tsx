import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { BootstrapPayload } from '../../shared/types';
import { ChevronRight } from '../components/icons';
import type { EpistemicTone } from '../components/EpistemicUI';
import { Chip, Empty, Flash, SearchField, Surface, money, shortDate } from './ui';

type Lens = 'opportunities' | 'people' | 'knowledge' | 'ideas';

const KINDS = ['lesson', 'method', 'standard', 'preventive_trigger'] as const;
const SCOPES = [
  { value: 'public_commons', label: 'Public commons' },
  { value: 'undertaking_scoped', label: 'Undertaking scoped' },
  { value: 'institutional_private', label: 'Institution private' },
] as const;

/**
 * What each visibility choice actually does to the record. A scope decides
 * who is withheld from by the kernel; the form says so at the moment of the
 * choice instead of leaving three labels to guess.
 */
const SCOPE_CONSEQUENCE: Record<string, string> = {
  public_commons:
    'Every reader on the network can see this record. Choose it when the lesson outlives the undertaking.',
  undertaking_scoped:
    'Only participants of the linked undertaking can see this record. Everyone else is withheld from it.',
  institutional_private:
    'Withheld from every reader outside your institution. Choose it for anything an outsider must not see.',
};

const LENS_LABEL: Record<Lens, string> = {
  opportunities: 'Work',
  people: 'People',
  knowledge: 'Knowledge',
  ideas: 'Ideas',
};

const LENS_OPTIONS: Array<{ value: Lens; label: string }> = [
  { value: 'opportunities', label: 'Work' },
  { value: 'people', label: 'People' },
  { value: 'knowledge', label: 'Knowledge' },
  { value: 'ideas', label: 'Ideas' },
];

/**
 * The filters a reader can apply inside one lens. The values are the facts the
 * loaded records already carry; nothing here is a separate taxonomy.
 */
const FILTERS: Record<Lens, Array<{ value: string; label: string }>> = {
  opportunities: [
    { value: 'all', label: 'All work' },
    { value: 'open', label: 'Open' },
    { value: 'claimed', label: 'Claimed' },
    { value: 'completed', label: 'Completed' },
  ],
  people: [
    { value: 'all', label: 'All people' },
    { value: 'human', label: 'People' },
    { value: 'crew', label: 'Crews' },
    { value: 'institution', label: 'Institutions' },
    { value: 'verifier', label: 'Verifiers' },
    { value: 'ai_agent', label: 'Agents' },
  ],
  knowledge: [
    { value: 'all', label: 'All knowledge' },
    { value: 'lesson', label: 'Lessons' },
    { value: 'method', label: 'Methods' },
    { value: 'standard', label: 'Standards' },
    { value: 'asset_history', label: 'Asset history' },
    { value: 'preventive_trigger', label: 'Preventive triggers' },
  ],
  ideas: [
    { value: 'all', label: 'All ideas' },
    { value: 'open', label: 'Open ideas' },
    { value: 'seeking', label: 'Seeking collaborators' },
  ],
};

/**
 * One normalised entry per card. The list, the counts and the inspector all
 * read this shape, so a filter cannot count one thing and show another.
 */
interface CommunityEntry {
  id: string;
  lens: Lens;
  title: string;
  summary: string;
  meta: string;
  statusLabel: string;
  statusTone: EpistemicTone;
  filter: string;
  search: string;
  details: Array<{ label: string; value: string }>;
  tags: string[];
  code?: string;
}

function actorTone(actorType: BootstrapPayload['actors'][number]['actorType']): EpistemicTone {
  if (actorType === 'institution') return 'authority';
  if (actorType === 'crew') return 'federated';
  if (actorType === 'verifier') return 'verified';
  if (actorType === 'ai_agent') return 'contested';
  return 'neutral';
}

function buildEntries(data: BootstrapPayload): CommunityEntry[] {
  const opportunities: CommunityEntry[] = data.human.opportunities.map((item) => ({
    id: item.id,
    lens: 'opportunities',
    title: item.title,
    summary: item.description,
    meta:
      money(item.rewardKes) +
      ' · posted ' +
      shortDate(item.createdAt) +
      (item.claimedByName ? ' · claimed by ' + item.claimedByName : ''),
    statusLabel: item.status,
    statusTone: item.status === 'open' ? 'verified' : item.status === 'claimed' ? 'contested' : 'neutral',
    filter: item.status,
    search: (item.title + ' ' + item.community + ' ' + (item.assetName ?? '') + ' ' + item.description).toLowerCase(),
    details: [
      { label: 'Reference', value: item.code },
      { label: 'Reward', value: money(item.rewardKes) },
      { label: 'Community', value: item.community },
      { label: 'Commitment', value: item.commitmentType.replace(/_/g, ' ') },
      { label: 'Posted', value: shortDate(item.createdAt) },
      { label: 'Claimed by', value: item.claimedByName ?? 'Not claimed' },
    ],
    tags: [item.community, item.commitmentType.replace(/_/g, ' ')],
    code: item.code,
  }));

  const people: CommunityEntry[] = data.actors.map((person) => ({
    id: person.id,
    lens: 'people',
    title: person.name,
    summary: person.summary,
    meta: person.role + ' · ' + (person.institutionName ?? person.institutionId),
    statusLabel: person.actorType.replace(/_/g, ' '),
    statusTone: actorTone(person.actorType),
    filter: person.actorType,
    search: (person.name + ' ' + person.role + ' ' + person.capabilities.join(' ') + ' ' + person.summary).toLowerCase(),
    details: [
      { label: 'Role', value: person.role },
      { label: 'Institution', value: person.institutionName ?? person.institutionId },
      { label: 'Actor type', value: person.actorType.replace(/_/g, ' ') },
      { label: 'Certifications', value: String(person.certifications.length) },
      { label: 'Authorities', value: String(person.permissions.length) },
      { label: 'Capabilities', value: person.capabilities.join(' · ') || 'None recorded' },
    ],
    tags: person.capabilities,
  }));

  const knowledge: CommunityEntry[] = data.knowledge
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((record) => ({
      id: record.id,
      lens: 'knowledge',
      title: record.title,
      summary: record.summary,
      meta:
        record.kind.replace(/_/g, ' ') +
        ' · ' +
        shortDate(record.createdAt) +
        ' · reused ' +
        record.reuseCount +
        '×',
      statusLabel: record.visibilityScope.replace(/_/g, ' '),
      statusTone: record.visibilityScope === 'public_commons' ? 'federated' : 'neutral',
      filter: record.kind,
      search: (record.title + ' ' + record.summary + ' ' + record.reusableTags.join(' ')).toLowerCase(),
      details: [
        { label: 'Reference', value: record.code },
        { label: 'Kind', value: record.kind.replace(/_/g, ' ') },
        { label: 'Visibility', value: record.visibilityScope.replace(/_/g, ' ') },
        { label: 'Author', value: record.authorId },
        { label: 'Reused', value: record.reuseCount + '×' },
        { label: 'Published', value: shortDate(record.createdAt) },
      ],
      tags: record.reusableTags,
      code: record.code,
    }));

  const ideas: CommunityEntry[] = data.human.ideas.map((idea) => ({
    id: idea.id,
    lens: 'ideas',
    title: idea.title,
    summary: idea.body,
    meta: idea.votes + ' votes · ' + idea.authorName + ' · ' + shortDate(idea.createdAt),
    statusLabel: idea.seekingCollaborators ? 'seeking collaborators' : 'open idea',
    statusTone: idea.seekingCollaborators ? 'contested' : 'neutral',
    filter: idea.seekingCollaborators ? 'seeking' : 'open',
    search: (idea.title + ' ' + idea.body + ' ' + idea.community + ' ' + idea.authorName).toLowerCase(),
    details: [
      { label: 'Community', value: idea.community },
      { label: 'Author', value: idea.authorName },
      { label: 'Role', value: idea.authorRole },
      { label: 'Votes', value: String(idea.votes) },
      { label: 'Posted', value: shortDate(idea.createdAt) },
      { label: 'Linked asset', value: idea.linkedAssetId ?? 'None' },
    ],
    tags: [idea.community, idea.authorRole],
  }));

  return [...opportunities, ...people, ...knowledge, ...ideas];
}

/**
 * The one predicate. Both the visible list and every count call it, so the
 * rail can never advertise a number the list does not honour.
 */
function matchesEntry(entry: CommunityEntry, lens: Lens, filter: string, needle: string): boolean {
  if (entry.lens !== lens) return false;
  if (filter !== 'all' && entry.filter !== filter) return false;
  if (needle && !entry.search.includes(needle)) return false;
  return true;
}

/**
 * Community is the open edge of the workspace: paid work the network has
 * posted, the people who can hold it, and the lessons that outlive a single
 * undertaking. Contributing a lesson is a real governed write.
 */
export function CommunitySurface({
  data,
  onPublish,
  publishing,
  flash,
  flashTone,
}: {
  data: BootstrapPayload;
  onPublish: (payload: Record<string, unknown>) => void;
  publishing: boolean;
  flash: string | null;
  flashTone?: 'ok' | 'error';
}) {
  const [lens, setLens] = useState<Lens>('opportunities');
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [composing, setComposing] = useState(false);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [kind, setKind] = useState<string>('lesson');
  const [scope, setScope] = useState<string>('public_commons');
  const [tags, setTags] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSnapshot, setSelectedSnapshot] = useState<CommunityEntry | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [awaitingPublish, setAwaitingPublish] = useState(false);
  // The refusal that came back for the last submit. A new attempt clears it, so
  // a stale error never sits under a form that is being retried.
  const [publishRefusal, setPublishRefusal] = useState<string | null>(null);

  const inspectorRef = useRef<HTMLElement>(null);
  const flashAtSubmit = useRef<string | null>(null);

  const canPublish = data.currentActor.permissions.includes('publish_knowledge');
  const needle = query.trim().toLowerCase();
  const allEntries = useMemo(() => buildEntries(data), [data]);
  const visible = allEntries.filter((entry) => matchesEntry(entry, lens, filter, needle));
  const selected = selectedSnapshot && selectedSnapshot.id === selectedId ? selectedSnapshot : null;
  const activeId = selectedId && visible.some((entry) => entry.id === selectedId) ? selectedId : visible[0]?.id ?? null;

  useEffect(() => {
    if (!selectedId) {
      setSelectedSnapshot(null);
      return;
    }
    setSelectedSnapshot(allEntries.find((entry) => entry.id === selectedId) ?? null);
  }, [allEntries, selectedId]);

  // A publish is only finished when the API answers. The form stays open on a
  // refusal so the reader does not lose the sentence they wrote.
  useEffect(() => {
    if (!awaitingPublish || publishing) return;
    if (!flash || flash === flashAtSubmit.current) return;
    if (flashTone === 'ok') {
      setTitle('');
      setSummary('');
      setTags('');
      setComposing(false);
      setPublishRefusal(null);
    } else {
      setPublishRefusal(flash);
    }
    setAwaitingPublish(false);
  }, [awaitingPublish, publishing, flash, flashTone]);

  function chooseLens(next: Lens) {
    setLens(next);
    setFilter('all');
    setCopied(null);
    if (selectedId && !allEntries.some((entry) => entry.id === selectedId && entry.lens === next)) {
      setSelectedId(null);
      setSelectedSnapshot(null);
    }
  }

  function chooseFilter(next: string) {
    setFilter(next);
    setCopied(null);
    if (selectedId && !allEntries.some((entry) => entry.id === selectedId && matchesEntry(entry, lens, next, needle))) {
      setSelectedId(null);
      setSelectedSnapshot(null);
    }
  }

  function clearFilters() {
    setQuery('');
    setFilter('all');
    setCopied(null);
  }

  function focusCard(id: string | null) {
    if (!id) return;
    document.getElementById('community-card-' + id)?.focus();
  }

  function selectEntry(entry: CommunityEntry) {
    setSelectedId(entry.id);
    setSelectedSnapshot(entry);
    setCopied(null);
  }

  function onCardKeyDown(event: KeyboardEvent<HTMLButtonElement>, entry: CommunityEntry, index: number) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      let nextIndex = index;
      if (event.key === 'ArrowDown') nextIndex = Math.min(visible.length - 1, index + 1);
      if (event.key === 'ArrowUp') nextIndex = Math.max(0, index - 1);
      if (event.key === 'Home') nextIndex = 0;
      if (event.key === 'End') nextIndex = visible.length - 1;
      const next = visible[nextIndex];
      if (next) {
        selectEntry(next);
        focusCard(next.id);
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      selectEntry(entry);
      inspectorRef.current?.focus();
    }
  }

  function onInspectorKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    focusCard(selectedId ?? activeId);
  }

  async function copyReference() {
    if (!selected) return;
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(selected.id);
      setCopied('Reference copied.');
    } catch {
      setCopied('The browser refused clipboard access. The reference is ' + selected.id + '.');
    }
  }

  function submitLesson() {
    if (!title.trim() || !summary.trim()) return;
    flashAtSubmit.current = flash;
    setPublishRefusal(null);
    setAwaitingPublish(true);
    onPublish({
      kind,
      title: title.trim(),
      summary: summary.trim(),
      body: summary.trim(),
      visibilityScope: scope,
      reusableTags: tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
    });
  }

  const lensCounts = LENS_OPTIONS.map((option) => ({
    ...option,
    count: allEntries.filter((entry) => matchesEntry(entry, option.value, 'all', needle)).length,
  }));
  const filterCounts = FILTERS[lens].map((option) => ({
    ...option,
    count: allEntries.filter((entry) => matchesEntry(entry, lens, option.value, needle)).length,
  }));

  const emptyState = (() => {
    const clear = (
      <button className="op-btn" type="button" onClick={clearFilters}>
        Clear search and filters
      </button>
    );
    if (needle) {
      return {
        title: 'No entries match.',
        hint: 'Clear the search or choose another filter. The loaded records are still here.',
        action: clear,
      };
    }
    if (filter !== 'all') {
      return {
        title: 'No entries in this filter.',
        hint: 'Show all entries in this lens, or choose another filter.',
        action: clear,
      };
    }
    if (lens === 'knowledge') {
      return {
        title: 'No published lessons yet.',
        hint: canPublish
          ? 'Publish the first lesson so the next undertaking can reuse it.'
          : 'A person with publish authority can add the first lesson. This account does not hold that authority.',
        action: canPublish ? (
          <button className="op-btn" type="button" onClick={() => setComposing(true)}>
            Publish a lesson
          </button>
        ) : undefined,
      };
    }
    if (lens === 'people') {
      return {
        title: 'No people are visible.',
        hint: 'Ask an operator to widen the network view, or clear the search.',
        action: undefined,
      };
    }
    if (lens === 'ideas') {
      return {
        title: 'No ideas are open.',
        hint: 'Ideas appear when someone names a possibility before anyone has promised anything.',
        action: undefined,
      };
    }
    return {
      title: 'No paid work is open.',
      hint: 'When an institution posts a scoped task with a stated reward, it appears here.',
      action: undefined,
    };
  })();

  const openWork = data.human.opportunities.filter((item) => item.status === 'open').length;

  return (
    <Surface
      eyebrow={<span>{data.currentInstitution.name}</span>}
      title="Community"
      lead={
        openWork +
        (openWork === 1 ? ' piece of paid work is' : ' pieces of paid work are') +
        ' open to the network; ' +
        data.actors.length +
        (data.actors.length === 1 ? ' person' : ' people') +
        ' and ' +
        data.knowledge.length +
        (data.knowledge.length === 1 ? ' lesson' : ' lessons') +
        ' are in scope.'
      }
      aside={
        <>
          <span className="op-aside-line">
            {openWork} open {openWork === 1 ? 'opportunity' : 'opportunities'}
          </span>
          <span className="op-aside-line">{data.currentActor.permissions.length} authorities held</span>
        </>
      }
    >
      <div className="op-toolbar" style={{ marginTop: 24 }}>
        <SearchField
          label="Search community"
          value={query}
          onChange={(next) => {
            setQuery(next);
            setCopied(null);
            if (selectedId && !allEntries.some((entry) => entry.id === selectedId && matchesEntry(entry, lens, filter, next.trim().toLowerCase()))) {
              setSelectedId(null);
              setSelectedSnapshot(null);
            }
          }}
          placeholder="Search work, people, knowledge"
        />
        {!composing && canPublish ? (
          <button className="op-btn" type="button" onClick={() => setComposing(true)}>
            Publish a lesson
          </button>
        ) : null}
      </div>

      {flash ? <Flash message={flash} tone={flashTone} /> : null}

      {!canPublish ? (
        <p className="op-note op-community-refusal" role="status">
          Read-only: this account lacks <code>publish_knowledge</code>.
        </p>
      ) : null}

      {composing ? (
        <form
          className="op-form"
          aria-busy={publishing}
          onSubmit={(event) => {
            event.preventDefault();
            submitLesson();
          }}
        >
          <div className="op-form-head">
            <h2 className="op-section-title">Publish to institutional memory</h2>
            <button className="op-btn" data-variant="quiet" type="button" onClick={() => setComposing(false)}>
              Cancel
            </button>
          </div>
          <label className="op-field">
            <span>Title</span>
            <input
              className="op-input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="What did this undertaking teach that the next one needs?"
              required
            />
          </label>
          <label className="op-field">
            <span>Finding</span>
            <textarea
              className="op-input op-textarea"
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              rows={4}
              placeholder="The specific, reusable claim — with the condition under which it holds."
              required
            />
          </label>
          <div className="op-form-row">
            <label className="op-field">
              <span>Kind</span>
              <select className="op-input" value={kind} onChange={(event) => setKind(event.target.value)}>
                {KINDS.map((option) => (
                  <option key={option} value={option}>
                    {option.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </label>
            <label className="op-field">
              <span>Visibility</span>
              <select className="op-input" value={scope} onChange={(event) => setScope(event.target.value)}>
                {SCOPES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="op-field">
              <span>Tags</span>
              <input
                className="op-input"
                value={tags}
                onChange={(event) => setTags(event.target.value)}
                placeholder="curing, waterproofing, drainage"
              />
            </label>
          </div>
          <p className="op-section-meta op-scope-consequence" role="note">
            {SCOPE_CONSEQUENCE[scope]}
          </p>
          <div className="op-form-actions">
            <button className="op-btn" data-variant="primary" type="submit" disabled={publishing}>
              {publishing ? 'Recording…' : 'Publish as knowledge'}
            </button>
            <span className="op-section-meta">Appends an entry to the provenance ledger</span>
          </div>
          <p className="op-form-status" role="status" aria-live="polite">
            {publishing ? 'Recording the lesson. Waiting for the kernel to answer.' : ''}
          </p>
          {publishRefusal ? (
            <p className="op-form-error" role="alert">
              Not published: {publishRefusal} Your draft is still in the form.
            </p>
          ) : null}
        </form>
      ) : null}

      <div className="op-community-layout">
        <nav className="op-community-rail" aria-label="Community filters">
          <div className="op-filter-group">
            <h2 className="op-filter-heading">Lens</h2>
            <div className="op-filter-buttons">
              {lensCounts.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="op-filter-button"
                  aria-pressed={lens === option.value}
                  onClick={() => chooseLens(option.value)}
                >
                  <span>{option.label}</span>
                  <span className="op-filter-count">{option.count}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="op-filter-group">
            <h2 className="op-filter-heading">{LENS_LABEL[lens]}</h2>
            <div className="op-filter-buttons">
              {filterCounts.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="op-filter-button"
                  aria-pressed={filter === option.value}
                  onClick={() => chooseFilter(option.value)}
                >
                  <span>{option.label}</span>
                  <span className="op-filter-count">{option.count}</span>
                </button>
              ))}
            </div>
          </div>
        </nav>

        <div className="op-community-main">
          <div className="op-community-list-head">
            <div>
              <h2 className="op-section-title">{LENS_LABEL[lens]}</h2>
              <p className="op-section-meta">
                {visible.length} shown · {allEntries.filter((entry) => entry.lens === lens).length} loaded
              </p>
            </div>
            {query || filter !== 'all' ? (
              <button className="op-btn" data-variant="quiet" type="button" onClick={clearFilters}>
                Clear filters
              </button>
            ) : null}
          </div>

          {visible.length === 0 ? (
            <Empty title={emptyState.title} hint={emptyState.hint} action={emptyState.action} />
          ) : (
            <ul className="op-community-list" aria-label="Community results">
              {visible.map((entry, index) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    id={'community-card-' + entry.id}
                    className="op-community-card"
                    data-community-card
                    data-community-id={entry.id}
                    aria-current={selectedId === entry.id ? 'true' : undefined}
                    tabIndex={entry.id === activeId ? 0 : -1}
                    onClick={() => selectEntry(entry)}
                    onKeyDown={(event) => onCardKeyDown(event, entry, index)}
                  >
                    <span className="op-community-card-main">
                      <span className="op-community-card-code">{entry.code ?? LENS_LABEL[entry.lens]}</span>
                      <span className="op-community-card-title">{entry.title}</span>
                      <span className="op-community-card-summary">{entry.summary}</span>
                      <span className="op-community-card-meta">{entry.meta}</span>
                    </span>
                    <span className="op-community-card-side">
                      <Chip label={entry.statusLabel} tone={entry.statusTone} />
                      <span className="op-community-card-action" data-community-action>
                        Inspect
                        <ChevronRight size={12} aria-hidden="true" />
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <aside
          className="op-community-inspector"
          ref={inspectorRef}
          tabIndex={-1}
          aria-label="Community inspector"
          onKeyDown={onInspectorKeyDown}
        >
          {selected ? (
            <>
              <p className="op-inspector-kicker">{LENS_LABEL[selected.lens]}</p>
              <h2 className="op-inspector-title">{selected.title}</h2>
              <p className="op-inspector-summary">{selected.summary}</p>
              <div className="op-inspector-status">
                <Chip label={selected.statusLabel} tone={selected.statusTone} />
              </div>
              <dl className="op-inspector-fields">
                {selected.details.map((detail) => (
                  <div key={detail.label}>
                    <dt>{detail.label}</dt>
                    <dd>{detail.value}</dd>
                  </div>
                ))}
              </dl>
              {selected.tags.length ? (
                <div className="op-inspector-tags" aria-label="Tags">
                  {selected.tags.map((tag) => (
                    <span key={tag} className="op-inspector-tag">
                      {tag}
                    </span>
                  ))}
                </div>
              ) : null}
              <div className="op-inspector-actions">
                <button className="op-btn" data-variant="quiet" type="button" onClick={() => void copyReference()}>
                  Copy reference
                </button>
              </div>
              {copied ? (
                <p className="op-inspector-copied" role="status">
                  {copied}
                </p>
              ) : null}
            </>
          ) : selectedId ? (
            <div className="op-inspector-empty">
              <p className="op-inspector-empty-title">This entry is no longer available.</p>
              <p className="op-inspector-empty-hint">The loaded data changed. Choose another card, or clear the selection.</p>
              <button
                className="op-btn"
                type="button"
                onClick={() => {
                  setSelectedId(null);
                  setSelectedSnapshot(null);
                }}
              >
                Clear selection
              </button>
            </div>
          ) : (
            <div className="op-inspector-empty">
              <p className="op-inspector-empty-title">No entry selected</p>
              <p className="op-inspector-empty-hint">Choose a card to read its record.</p>
            </div>
          )}
        </aside>
      </div>

    </Surface>
  );
}
