import { useState } from 'react';
import type { BootstrapPayload } from '../../shared/types';
import { Chip, Empty, Flash, SearchField, Section, Surface, Tabs, initials, money, shortDate } from './ui';

type Lens = 'opportunities' | 'people' | 'knowledge' | 'ideas';

const KINDS = ['lesson', 'method', 'standard', 'preventive_trigger'] as const;
const SCOPES = [
  { value: 'public_commons', label: 'Public commons' },
  { value: 'undertaking_scoped', label: 'Undertaking scoped' },
  { value: 'institutional_private', label: 'Institution private' },
] as const;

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
  const [query, setQuery] = useState('');
  const [composing, setComposing] = useState(false);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [kind, setKind] = useState<string>('lesson');
  const [scope, setScope] = useState<string>('public_commons');
  const [tags, setTags] = useState('');

  const canPublish = data.currentActor.permissions.includes('publish_knowledge');
  const needle = query.trim().toLowerCase();
  const opportunities = data.human.opportunities.filter((item) =>
    needle ? (item.title + ' ' + item.community + ' ' + (item.assetName ?? '')).toLowerCase().includes(needle) : true
  );
  const people = data.actors.filter((person) =>
    needle ? (person.name + ' ' + person.role + ' ' + person.capabilities.join(' ')).toLowerCase().includes(needle) : true
  );
  const knowledge = data.knowledge
    .filter((record) =>
      needle
        ? (record.title + ' ' + record.summary + ' ' + record.reusableTags.join(' ')).toLowerCase().includes(needle)
        : true
    )
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const ideas = data.human.ideas.filter((idea) =>
    needle ? (idea.title + ' ' + idea.body + ' ' + idea.community).toLowerCase().includes(needle) : true
  );
  const open = data.human.opportunities.filter((item) => item.status === 'open').length;

  function submitLesson() {
    if (!title.trim() || !summary.trim()) return;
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
    setTitle('');
    setSummary('');
    setTags('');
    setComposing(false);
  }

  return (
    <Surface
      eyebrow={<span>{data.currentInstitution.name}</span>}
      title="Community"
      lead={
        open +
        ' pieces of paid work are open to the network, ' +
        data.actors.length +
        ' people are visible to you, and ' +
        data.knowledge.length +
        ' lessons are in the commons. Nothing here is a feed for its own sake.'
      }
      aside={
        <>
          <span className="op-aside-line">{open} open opportunities</span>
          <span className="op-aside-line">{data.currentActor.permissions.length} authorities held</span>
        </>
      }
    >
      <div className="op-toolbar" style={{ marginTop: 24 }}>
        <SearchField label="Search community" value={query} onChange={setQuery} placeholder="Search work, people, knowledge" />
        {!composing && canPublish ? (
          <button className="op-btn" type="button" onClick={() => setComposing(true)}>
            Publish a lesson
          </button>
        ) : null}
      </div>

      {flash ? <Flash message={flash} tone={flashTone} /> : null}

      <Tabs
        label="Community lens"
        value={lens}
        onChange={setLens}
        tabs={[
          { value: 'opportunities', label: 'Work', count: opportunities.length },
          { value: 'people', label: 'People', count: people.length },
          { value: 'knowledge', label: 'Knowledge', count: knowledge.length },
          { value: 'ideas', label: 'Ideas', count: ideas.length },
        ]}
      />

      {composing ? (
        <form
          className="op-form"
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
          <div className="op-form-actions">
            <button className="op-btn" data-variant="primary" type="submit" disabled={publishing}>
              {publishing ? 'Recording…' : 'Publish as knowledge'}
            </button>
            <span className="op-section-meta">Appends an entry to the provenance ledger</span>
          </div>
        </form>
      ) : null}


      {lens === 'opportunities' ? (
        opportunities.length === 0 ? (
          <Empty
            title="No open work matches."
            hint="Opportunities appear when an institution posts a scoped task with a stated reward."
            action={
              needle ? (
                <button className="op-btn" type="button" onClick={() => setQuery('')}>
                  Clear search
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="op-entries">
            {opportunities.map((item) => (
              <div className="op-entry" key={item.id}>
                <span className="op-entry-label">{item.code}</span>
                <div className="op-entry-body">
                  <p className="op-entry-title">{item.title}</p>
                  <p className="op-entry-text">{item.description}</p>
                  <div className="op-entry-chips">
                    <Chip label={item.community} tone="neutral" />
                    <Chip label={item.commitmentType.replace(/_/g, ' ')} tone="neutral" />
                    <Chip
                      label={item.status}
                      tone={item.status === 'open' ? 'verified' : item.status === 'claimed' ? 'contested' : 'neutral'}
                    />
                  </div>
                  <p className="op-entry-meta">
                    {money(item.rewardKes)} · posted {shortDate(item.createdAt)}
                    {item.claimedByName ? ' · claimed by ' + item.claimedByName : ''}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )
      ) : null}

      {lens === 'people' ? (
        people.length === 0 ? (
          <Empty
            title="Nobody matches."
            hint="Search by name, role, or capability."
            action={
              needle ? (
                <button className="op-btn" type="button" onClick={() => setQuery('')}>
                  Clear search
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="op-entries">
            {people.map((person) => (
              <div className="op-entry" key={person.id}>
                <span className="op-entry-label op-person-initials" aria-hidden="true">
                  {initials(person.name)}
                </span>
                <div className="op-entry-body">
                  <p className="op-entry-title">{person.name}</p>
                  <p className="op-entry-text">{person.role} · {person.summary}</p>
                  <div className="op-entry-chips">
                    <Chip label={person.institutionName ?? person.institutionId} tone="federated" />
                    {person.capabilities.slice(0, 3).map((capability) => (
                      <Chip key={capability} label={capability.replace(/_/g, ' ')} tone="neutral" />
                    ))}
                  </div>
                  <p className="op-entry-meta">
                    {person.actorType.replace(/_/g, ' ')} · {person.certifications.length} certifications · holds{' '}
                    {person.permissions.length} authorities
                  </p>
                </div>
              </div>
            ))}
          </div>
        )
      ) : null}

      {lens === 'knowledge' ? (
        knowledge.length === 0 ? (
          <Empty
            title="No published lessons yet."
            hint="A lesson is written by the people who did the work, and stays readable after the undertaking closes."
            action={
              needle ? (
                <button className="op-btn" type="button" onClick={() => setQuery('')}>
                  Clear search
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="op-entries">
            {knowledge.map((record) => (
              <div className="op-entry" key={record.id}>
                <span className="op-entry-label">{record.code}</span>
                <div className="op-entry-body">
                  <p className="op-entry-title">{record.title}</p>
                  <p className="op-entry-text">{record.summary}</p>
                  <div className="op-entry-chips">
                    <Chip label={record.kind.replace(/_/g, ' ')} tone="neutral" />
                    {record.reusableTags.slice(0, 4).map((tag) => (
                      <Chip key={tag} label={tag} tone="neutral" />
                    ))}
                    <Chip label={record.visibilityScope.replace(/_/g, ' ')} tone="federated" />
                  </div>
                  <p className="op-entry-meta">
                    {record.authorId} · reused {record.reuseCount}× · {shortDate(record.createdAt)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )
      ) : null}

      {lens === 'ideas' ? (
        ideas.length === 0 ? (
          <Empty title="No open ideas." hint="Ideas are the only place here where nobody has promised anything yet." />
        ) : (
          <div className="op-entries">
            {ideas.map((idea) => (
              <div className="op-entry" key={idea.id}>
                <span className="op-entry-label">{idea.votes} votes</span>
                <div className="op-entry-body">
                  <p className="op-entry-title">{idea.title}</p>
                  <p className="op-entry-text">{idea.body}</p>
                  <div className="op-entry-chips">
                    <Chip label={idea.community} tone="neutral" />
                    <Chip label={idea.authorRole} tone="federated" />
                    {idea.seekingCollaborators ? <Chip label="seeking collaborators" tone="contested" /> : null}
                  </div>
                  <p className="op-entry-meta">
                    {idea.authorName} · {shortDate(idea.createdAt)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )
      ) : null}

      <Section title="What you hold" meta="authorities on this account">
        <div className="op-entry-chips" style={{ marginTop: 14 }}>
          {data.currentActor.permissions.map((permission) => (
            <Chip key={permission} label={permission.replace(/_/g, ' ')} tone="authority" plain />
          ))}
        </div>
        <p className="op-note">
          Authority is per action, not per rank. Holding one does not imply another, and no single
          party may both submit and verify the same claim.
        </p>
      </Section>
    </Surface>
  );
}