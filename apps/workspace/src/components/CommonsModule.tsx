import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  Columns,
  Compass,
  FileCheck2,
  GitFork,
  Heart,
  Layers,
  MessageSquarePlus,
  Plus,
  Sparkles,
  Table2,
  Users,
  X,
} from 'lucide-react';
import type { BootstrapPayload, Claim, Intention, KnowledgeRecord } from '../../shared/types';
import { EpistemicPill, HashBadge, ScopeBadge, formatKes, formatShortTime } from './EpistemicUI';
import { DomainMosaic, EntityEmblem, type EmblemKind } from './OntologyGlyphs';
import type { UndertakingStratum } from './UndertakingWorkspace';
import { BenbenosPilotSurface } from './BenbenosPilotSurface';

type CommonsView = 'pilot' | 'stream' | 'blueprints' | 'board' | 'matrix' | 'panes' | 'briefs';

interface SlidingPaneItem {
  id: string;
  kind: 'knowledge' | 'claim' | 'intention';
  code: string;
  title: string;
  maturity: string;
  standing: string;
  body: string;
  summary: string;
  authorName: string;
  institutionName: string;
  timestamp: string;
  scope: KnowledgeRecord['visibilityScope'];
  tags: string[];
  hash?: string;
  undertakingId?: string | null;
  linkedIds: string[];
}

interface CommonsEdge {
  from: string;
  to: string;
  relation: 'SUPPORTS' | 'CONTRASTS' | 'REPLICATES' | 'TRIGGERS';
}

interface Props {
  data: BootstrapPayload;
  onExecuteCommand: (command: string, payload: Record<string, unknown>) => Promise<any>;
  onOpenUndertaking: (undertakingId: string, stratum?: UndertakingStratum) => void;
  onOpenWorkbench: () => void;
  onOpenIntelligencePpe?: () => void;
}

function deriveMaturity(k: KnowledgeRecord): { label: string; horizon: string } {
  if (k.kind === 'standard') return { label: 'STANDARD', horizon: 'Valid → Nov 2027' };
  if (k.kind === 'method') return { label: 'FIELD PRACTICE', horizon: 'Valid → Jun 2027' };
  if (k.kind === 'preventive_trigger') return { label: 'TRIGGER RULE', horizon: 'Active Monitor' };
  if (k.reuseCount >= 3) return { label: 'VERIFIED LESSON', horizon: 'Valid → Dec 2027' };
  return { label: 'PROTOTYPE', horizon: 'Review in 90d' };
}

export function CommonsModule({ data, onExecuteCommand, onOpenUndertaking, onOpenWorkbench, onOpenIntelligencePpe }: Props) {
  const [view, setView] = useState<CommonsView>('pilot');
  const [communityFilter, setCommunityFilter] = useState<'All' | 'Sociology' | 'Builders' | 'Industrial' | 'Open Ideas'>('All');
  const [ideaTitle, setIdeaTitle] = useState('');
  const [ideaBody, setIdeaBody] = useState('');
  const [ideaCommunity, setIdeaCommunity] = useState<'Builders' | 'Sociology' | 'Industrial' | 'Open Ideas'>(
    data.currentActor.id === 'ACT-CHRISTINE' ? 'Sociology' : 'Builders'
  );
  const [seekingCollab, setSeekingCollab] = useState(true);
  const [postingIdea, setPostingIdea] = useState(false);

  const [activeChannel, setActiveChannel] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [paneStack, setPaneStack] = useState<string[]>([]);

  // Inline Crystallize Opportunity Brief form
  const [showBriefForm, setShowBriefForm] = useState(false);
  const [briefTitle, setBriefTitle] = useState('');
  const [briefProblem, setBriefProblem] = useState('');
  const [briefLocation, setBriefLocation] = useState('Kirinyaga Central — Kerugoya Cluster');
  const [briefBudget, setBriefBudget] = useState('1450000');
  const [briefUrgency, setBriefUrgency] = useState<'routine' | 'priority' | 'urgent' | 'critical'>('priority');
  const [briefPack, setBriefPack] = useState('pack/fac-maint');

  // Inline Anchored Epistemic Contribution (replaces Discourse forum replies)
  const [contribTargetId, setContribTargetId] = useState<string | null>(null);
  const [contribKind, setContribKind] = useState<'method' | 'lesson' | 'preventive_trigger'>('lesson');
  const [contribPolarity, setContribPolarity] = useState<'SUPPORTS' | 'CONTRASTS' | 'REPLICATES'>('REPLICATES');
  const [contribText, setContribText] = useState('');

  const actorMap = useMemo(() => new Map(data.actors.map((a) => [a.id, a])), [data.actors]);
  const instMap = useMemo(() => new Map(data.institutions.map((i) => [i.id, i])), [data.institutions]);

  const channels = useMemo(
    () => [
      { id: 'all', label: 'All Commons', mosaic: ['knowledge', 'claim', 'intention', 'undertaking'] as EmblemKind[] },
      { id: 'roofing', label: 'Roofing & Envelope', mosaic: ['knowledge', 'claim', 'exception', 'undertaking'] as EmblemKind[] },
      { id: 'fleet', label: 'Custody & Fleet', mosaic: ['resource', 'activity', 'knowledge', 'decision'] as EmblemKind[] },
      { id: 'coop', label: 'Mwea Cooperative', mosaic: ['intention', 'value', 'claim', 'knowledge'] as EmblemKind[] },
    ],
    []
  );

  // Build unified Evidentiary Atoms + Typed Claims graph from live SQLite records
  const allItems: SlidingPaneItem[] = useMemo(() => {
    const items: SlidingPaneItem[] = [];

    for (const k of data.knowledge) {
      const m = deriveMaturity(k);
      const linkedClaim = data.claims.find((c) => c.undertakingId === k.undertakingId);
      items.push({
        id: k.id,
        kind: 'knowledge',
        code: k.code,
        title: k.title,
        maturity: m.label,
        standing: k.reuseCount >= 2 ? 'independently_verified' : 'corroborated',
        summary: k.summary,
        body: k.body,
        authorName: actorMap.get(k.authorId)?.name ?? k.authorId,
        institutionName: instMap.get(k.institutionId)?.name ?? k.institutionId,
        timestamp: k.createdAt,
        scope: k.visibilityScope,
        tags: k.reusableTags,
        undertakingId: k.undertakingId,
        linkedIds: linkedClaim ? [linkedClaim.id] : [],
      });
    }

    for (const c of data.claims) {
      const relatedKnw = data.knowledge.find((k) => k.undertakingId === c.undertakingId);
      items.push({
        id: c.id,
        kind: 'claim',
        code: c.code,
        title: c.title,
        maturity: c.claimType === 'contradictory_account' ? 'FIELD ACCOUNT' : 'EVIDENCE CLAIM',
        standing: c.assuranceState,
        summary: c.assertionText,
        body: `${c.assertionText}\n\nSealed Artifacts (${c.evidenceArtifacts.length}):\n${c.evidenceArtifacts
          .map((a) => `• ${a.label} [${a.sha256.slice(0, 12)}] — ${a.summary}`)
          .join('\n')}`,
        authorName: actorMap.get(c.submittedBy)?.name ?? c.submittedBy,
        institutionName: instMap.get(c.institutionId)?.name ?? c.institutionId,
        timestamp: c.observedAt,
        scope: c.visibilityScope,
        tags: [c.claimType, c.undertakingId],
        hash: c.payloadHash,
        undertakingId: c.undertakingId,
        linkedIds: relatedKnw ? [relatedKnw.id] : [],
      });
    }

    return items;
  }, [actorMap, data.claims, data.knowledge, instMap]);

  // Typed Semantic Edges between Commons records
  const typedEdges: CommonsEdge[] = useMemo(() => {
    const edges: CommonsEdge[] = [];
    const claimsByUnd = new Map<string, Claim[]>();
    for (const c of data.claims) {
      if (!claimsByUnd.has(c.undertakingId)) claimsByUnd.set(c.undertakingId, []);
      claimsByUnd.get(c.undertakingId)!.push(c);
    }
    for (const list of claimsByUnd.values()) {
      const completion = list.find((c) => c.claimType === 'completion');
      const contra = list.find((c) => c.claimType === 'contradictory_account');
      if (completion && contra) {
        edges.push({ from: contra.id, to: completion.id, relation: 'CONTRASTS' });
      }
    }
    for (const k of data.knowledge) {
      if (k.undertakingId) {
        const linked = claimsByUnd.get(k.undertakingId)?.[0];
        if (linked) {
          edges.push({
            from: k.id,
            to: linked.id,
            relation: k.kind === 'preventive_trigger' ? 'TRIGGERS' : 'SUPPORTS',
          });
        }
      }
    }
    if (data.knowledge.length >= 2) {
      edges.push({ from: data.knowledge[0].id, to: data.knowledge[1].id, relation: 'REPLICATES' });
    }
    return edges;
  }, [data.claims, data.knowledge]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      const blob = `${item.code} ${item.title} ${item.summary} ${item.tags.join(' ')}`.toLowerCase();
      if (q && !blob.includes(q)) return false;
      if (activeChannel === 'roofing') {
        return blob.includes('roof') || blob.includes('flashing') || blob.includes('seepage') || blob.includes('storm') || blob.includes('truss');
      }
      if (activeChannel === 'fleet') {
        return blob.includes('crane') || blob.includes('borehole') || blob.includes('pump') || blob.includes('equipment') || blob.includes('custod');
      }
      if (activeChannel === 'coop') {
        return blob.includes('mwea') || blob.includes('paddy') || blob.includes('rice') || blob.includes('moisture') || blob.includes('preventive');
      }
      return true;
    });
  }, [activeChannel, allItems, searchQuery]);

  const itemMap = useMemo(() => new Map(allItems.map((i) => [i.id, i])), [allItems]);

  const citationStats = (id: string) => {
    let supports = 0;
    let contrasts = 0;
    let replicates = 0;
    for (const e of typedEdges) {
      if (e.to === id || e.from === id) {
        if (e.relation === 'SUPPORTS') supports++;
        else if (e.relation === 'CONTRASTS') contrasts++;
        else replicates++;
      }
    }
    return { supports, contrasts, replicates };
  };

  const openInSlidingPane = (id: string) => {
    setPaneStack((prev) => (prev.includes(id) ? prev : [...prev.slice(-2), id]));
    setView('panes');
  };

  const toggleSelectForBrief = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const crystallizeSelectedToBrief = () => {
    const chosen = selectedIds.map((id) => itemMap.get(id)).filter(Boolean) as SlidingPaneItem[];
    if (chosen.length > 0) {
      setBriefTitle(`Opportunity Brief: ${chosen[0].title.slice(0, 56)}`);
      setBriefProblem(
        `Crystallized from ${chosen.length} Commons evidence record(s):\n${chosen
          .map((c) => `• [${c.code}] ${c.title} (${c.standing}) — ${c.summary.slice(0, 110)}`)
          .join('\n')}`
      );
    }
    setView('briefs');
    setShowBriefForm(true);
  };

  const duplicateWarning = useMemo(() => {
    const t = briefTitle.trim().toLowerCase();
    if (t.length < 5) return null;
    const words = t.split(/\s+/).filter((w) => w.length > 3);
    return data.intentions.find((i) =>
      words.some((w) => i.title.toLowerCase().includes(w))
    );
  }, [briefTitle, data.intentions]);

  const activePanes = useMemo(() => {
    const ids = paneStack.length > 0 ? paneStack : filteredItems.slice(0, 2).map((i) => i.id);
    return ids.map((id) => itemMap.get(id)).filter(Boolean) as SlidingPaneItem[];
  }, [filteredItems, itemMap, paneStack]);

  // Spatial board coordinates for deterministic clean layout
  const boardCoords = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    filteredItems.forEach((item, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      map.set(item.id, { x: 24 + col * 308, y: 24 + row * 184 });
    });
    return map;
  }, [filteredItems]);

  const boardHeight = Math.max(390, Math.ceil(filteredItems.length / 3) * 184 + 48);

  return (
    <div className="canvas-scroll">
      {/* Header */}
      {view !== 'pilot' && (
        <div className="oma-page-head">
          <div>
            <div className="mono" style={{ fontSize: 10, letterSpacing: '0.1em', color: 'var(--ink-tertiary)', marginBottom: 4 }}>
              01 · LIVING EVIDENTIARY COMMONS · TYPED CITATIONS &amp; BRIEF COMPILER
            </div>
            <h1 className="constitutional-title">Commons &amp; Institutional Memory</h1>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {selectedIds.length > 0 && (
              <button className="btn btn-sm btn-verified" onClick={crystallizeSelectedToBrief}>
                <Sparkles size={12} /> Crystallize {selectedIds.length} → Opportunity Brief
              </button>
            )}
            <button
              className="btn btn-sm btn-authority"
              onClick={() => {
                setView('briefs');
                setShowBriefForm(true);
              }}
            >
              <Plus size={12} /> New Opportunity Brief
            </button>
          </div>
        </div>
      )}

      {/* Curated Channels + Mode Switcher Bar */}
      <div className={`module-toolbar ${view === 'pilot' ? 'pilot-module-toolbar' : ''}`}>
        {view !== 'pilot' && (
          <div className="channel-strip">
            {channels.map((ch) => (
              <button
                key={ch.id}
                className={`channel-pill ${activeChannel === ch.id ? 'active' : ''}`}
                onClick={() => setActiveChannel(ch.id)}
              >
                <DomainMosaic kinds={ch.mosaic} size={13} />
                <span>{ch.label}</span>
              </button>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {view !== 'pilot' && (
            <input
              className="input"
              style={{ width: 210, padding: '5px 9px', fontSize: 12 }}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter evidence, methods, claims…"
            />
          )}

          <div className="view-switch" role="group" aria-label="Commons views">
            <button
              className={`view-switch-btn ${view === 'pilot' ? 'active' : ''}`}
              onClick={() => setView('pilot')}
              title="Benbenos biology animation pilot"
            >
              <BookOpen size={12} /> Animation pilot
            </button>
            <button
              className={`view-switch-btn ${view === 'stream' ? 'active' : ''}`}
              onClick={() => setView('stream')}
              title="Sociology, Builders & Ideas Community Stream"
            >
              <Sparkles size={12} /> Community ({data.human.ideas.length})
            </button>
            <button
              className={`view-switch-btn ${view === 'blueprints' ? 'active' : ''}`}
              onClick={() => setView('blueprints')}
              title="Validated Engineering BOMs, Blueprints & Protected Creator Licensing"
            >
              <GitFork size={12} /> Blueprints
            </button>
            <button
              className={`view-switch-btn ${view === 'board' ? 'active' : ''}`}
              onClick={() => setView('board')}
              title="Spatial Synthesis Board"
            >
              <Layers size={12} /> Board
            </button>
            <button
              className={`view-switch-btn ${view === 'matrix' ? 'active' : ''}`}
              onClick={() => setView('matrix')}
              title="Evidence Comparison Matrix"
            >
              <Table2 size={12} /> Matrix
            </button>
            <button
              className={`view-switch-btn ${view === 'panes' ? 'active' : ''}`}
              onClick={() => setView('panes')}
              title="Stacked Sliding Panes"
            >
              <Columns size={12} /> Panes
            </button>
            <button
              className={`view-switch-btn ${view === 'briefs' ? 'active' : ''}`}
              onClick={() => setView('briefs')}
              title="Opportunity Briefs & Mandate Intake"
            >
              <Compass size={12} /> Briefs ({data.intentions.filter((i) => !i.undertakingId).length})
            </button>
          </div>
        </div>
      </div>

      {view === 'pilot' && <BenbenosPilotSurface mode="commons" onOpenWorkbench={onOpenWorkbench} />}

      {/* ====================================================================
          DEFAULT SUBLIME VIEW: COMMUNITY IDEAS & SOCIOLOGY COMMONS
          ==================================================================== */}
      {view === 'stream' && (() => {
        const visibleIdeas = data.human.ideas.filter(
          (i) => communityFilter === 'All' || i.community === communityFilter
        );
        const submitIdea = async () => {
          if (!ideaTitle.trim()) return;
          setPostingIdea(true);
          try {
            await onExecuteCommand('post_commons_idea', {
              community: ideaCommunity,
              title: ideaTitle.trim(),
              body: ideaBody.trim() || ideaTitle.trim(),
              seekingCollaborators: seekingCollab,
            });
            setIdeaTitle('');
            setIdeaBody('');
          } finally {
            setPostingIdea(false);
          }
        };

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 980 }}>
            {/* Calm Community Filter Pills */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {(['All', 'Sociology', 'Builders', 'Industrial', 'Open Ideas'] as const).map((cat) => (
                <button
                  key={cat}
                  className={`persona-pill-btn ${communityFilter === cat ? 'active' : ''}`}
                  style={{
                    border:
                      communityFilter === cat
                        ? '1px solid var(--gold-border)'
                        : '1px solid var(--border-subtle)',
                  }}
                  onClick={() => setCommunityFilter(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Effortless 1-Tap Post Composer */}
            <div className="sublime-card" style={{ padding: '20px 24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
                <span className="sublime-eyebrow sublime-sage-text">
                  SHARE AN IDEA, SOCIOLOGY REFLECTION, OR COLLABORATION CALL
                </span>
                <select
                  className="sublime-input"
                  style={{ width: 165, padding: '6px 10px', fontSize: 12 }}
                  value={ideaCommunity}
                  onChange={(e) => setIdeaCommunity(e.target.value as any)}
                >
                  <option value="Sociology">Sociology</option>
                  <option value="Builders">Builders</option>
                  <option value="Industrial">Industrial</option>
                  <option value="Open Ideas">Open Ideas</option>
                </select>
              </div>
              <input
                className="sublime-input"
                style={{ marginBottom: 10 }}
                value={ideaTitle}
                onChange={(e) => setIdeaTitle(e.target.value)}
                placeholder="Headline your idea, field study, or project pitch…"
              />
              <textarea
                className="sublime-input"
                style={{ minHeight: 72, resize: 'vertical', marginBottom: 12 }}
                value={ideaBody}
                onChange={(e) => setIdeaBody(e.target.value)}
                placeholder="Write plainly — agents will tag related assets & notify collaborators quietly…"
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: 'var(--ink-secondary)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={seekingCollab}
                    onChange={(e) => setSeekingCollab(e.target.checked)}
                  />
                  Seeking collaborators
                </label>
                <button
                  className="btn-sublime-gold"
                  disabled={!ideaTitle.trim() || postingIdea}
                  onClick={submitIdea}
                >
                  <Sparkles size={14} /> {postingIdea ? 'Publishing…' : `Publish to ${ideaCommunity}`}
                </button>
              </div>
            </div>

            {/* Serene Editorial Idea Cards */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {visibleIdeas.map((idea) => {
                const linkedAsset = idea.linkedAssetId
                  ? data.human.assets.find((a) => a.id === idea.linkedAssetId)
                  : undefined;
                return (
                  <article key={idea.id} className="sublime-card" style={{ padding: '22px 26px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className={`sublime-chip ${idea.community === 'Sociology' ? 'sublime-chip-sage' : 'sublime-chip-gold'}`}>
                          {idea.community}
                        </span>
                        <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                          <strong>{idea.authorName}</strong> · {idea.authorRole}
                        </span>
                      </div>
                      <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
                        {formatShortTime(idea.createdAt)}
                      </span>
                    </div>

                    <h3 style={{ fontFamily: 'var(--font-serif)', fontSize: 22, fontWeight: 400, margin: '0 0 8px', lineHeight: 1.25 }}>
                      {idea.title}
                    </h3>
                    <p style={{ margin: '0 0 16px', fontSize: 14, color: 'var(--ink-secondary)', lineHeight: 1.6 }}>
                      {idea.body}
                    </p>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <button
                          className="btn-sublime-ghost"
                          onClick={() => onExecuteCommand('vote_commons_idea', { ideaId: idea.id })}
                        >
                          <Heart size={13} className="sublime-gold-text" /> {idea.votes}
                        </button>
                        {idea.seekingCollaborators && (
                          <span className="sublime-chip sublime-chip-sage">
                            <Users size={11} /> Open to collaborators
                          </span>
                        )}
                      </div>

                      {linkedAsset && (
                        <button
                          className="btn-sublime-sage"
                          style={{ padding: '7px 14px', fontSize: 12 }}
                          onClick={() =>
                            onExecuteCommand('join_asset_collaborator', { assetId: linkedAsset.id })
                          }
                        >
                          Collaborate on {linkedAsset.name} <ArrowRight size={12} />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* ====================================================================
          MODE 0: ENGINEERING BLUEPRINTS, BOMs & NON-EXTRACTIVE LICENSING
          ==================================================================== */}
      {view === 'blueprints' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="section-block" style={{ marginBottom: 0 }}>
            <div className="section-head">
              <span className="section-head-title">
                <GitFork size={12} /> VALIDATED ENGINEERING BOMs &amp; PROTECTED DOMESTIC IP LIBRARY
              </span>
              <span className="mono" style={{ fontSize: 10, color: 'var(--ep-verified)' }}>
                SEALED IN PRODUCTION &amp; RIGHTS LEDGER · ANTI-EXTRACTION ROYALTY PROTECTION
              </span>
            </div>
            <div className="section-body">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 12 }}>
                {data.ppe.signals.map((sig) => {
                  const rightsEntries = data.ppe.ledgers.filter(
                    (l) => l.ledgerType === 'production_rights' && l.cellId === sig.formedCellId
                  );
                  return (
                    <div
                      key={sig.id}
                      style={{
                        padding: 14,
                        borderRadius: 8,
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-elevated)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span className="mono" style={{ fontSize: 10, color: 'var(--ep-verified)' }}>
                          BOM · {sig.code} · {sig.sector}
                        </span>
                        <EpistemicPill
                          label={`${sig.domesticValueCapturePct}% DOMESTIC CAPTURE`}
                          tone={sig.formedCellId ? 'verified' : 'contested'}
                          dot={false}
                        />
                      </div>
                      <strong style={{ fontSize: 14 }}>{sig.title}</strong>
                      <div style={{ fontSize: 12, color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
                        {sig.problemEvidence}
                      </div>

                      <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                        <span>Subsystems: {sig.subsystems.length}</span>
                        <span>Local Target: {formatKes(sig.targetCellUnitPriceKes)}</span>
                        <span>Import Parity: {formatKes(sig.importedUnitPriceKes)}</span>
                      </div>

                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        {sig.subsystems.map((sub) => (
                          <span key={sub.id} className={`sourcing-pill ${sub.sourcingMode}`}>
                            {sub.category}: {sub.localValueCapturePct}%
                          </span>
                        ))}
                      </div>

                      <div
                        style={{
                          marginTop: 'auto',
                          paddingTop: 8,
                          borderTop: '1px solid var(--border-subtle)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <span className="mono" style={{ fontSize: 10, color: 'var(--ep-verified)' }}>
                          {rightsEntries.length > 0
                            ? `Royalty: ${rightsEntries[0].royaltyPct ?? 2.5}% sealed (${rightsEntries[0].code})`
                            : 'Licensing: 2.5% Creator Royalty on Cell Formation'}
                        </span>
                        {onOpenIntelligencePpe && (
                          <button className="btn btn-sm btn-verified" onClick={onOpenIntelligencePpe}>
                            {sig.formedCellId ? 'View in PPE' : 'Fork BOM → Production Cell'}{' '}
                            <ArrowRight size={11} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODE 1: SPATIAL SYNTHESIS BOARD (Are.na + Heptabase + Typed Edges)
          ==================================================================== */}
      {view === 'board' && (
        <div className="section-block" style={{ overflow: 'hidden' }}>
          <div className="section-head">
            <span className="section-head-title">
              SYNTHESIS CANVAS
            </span>
            <div style={{ display: 'flex', gap: 10, fontSize: 10.5 }} className="mono">
              <span style={{ color: 'var(--ep-verified)' }}>━ SUPPORTS</span>
              <span style={{ color: 'var(--ep-breach)' }}>┄ CONTRASTS</span>
              <span style={{ color: 'var(--ep-authority)' }}>━ REPLICATES</span>
            </div>
          </div>

          <div className="spatial-board-wrap" style={{ minHeight: boardHeight }}>
            <svg
              className="spatial-board-svg"
              width={960}
              height={boardHeight}
              viewBox={`0 0 960 ${boardHeight}`}
            >
              <defs>
                <pattern id="commons-grid" width="20" height="20" patternUnits="userSpaceOnUse">
                  <circle cx="1" cy="1" r="0.65" fill="var(--border-strong)" opacity="0.5" />
                </pattern>
              </defs>
              <rect width={960} height={boardHeight} fill="url(#commons-grid)" />

              {typedEdges.map((edge, idx) => {
                const a = boardCoords.get(edge.from);
                const b = boardCoords.get(edge.to);
                if (!a || !b) return null;
                const x1 = a.x + 142;
                const y1 = a.y + 78;
                const x2 = b.x + 142;
                const y2 = b.y + 78;
                const midX = (x1 + x2) / 2;
                const midY = (y1 + y2) / 2 - 22;
                const color =
                  edge.relation === 'CONTRASTS'
                    ? 'var(--ep-breach)'
                    : edge.relation === 'SUPPORTS'
                    ? 'var(--ep-verified)'
                    : 'var(--ep-authority)';
                return (
                  <g key={`${edge.from}-${edge.to}-${idx}`}>
                    <path
                      d={`M ${x1} ${y1} Q ${midX} ${midY} ${x2} ${y2}`}
                      fill="none"
                      stroke={color}
                      strokeWidth={1.3}
                      strokeDasharray={edge.relation === 'CONTRASTS' ? '4 3' : undefined}
                      opacity={0.78}
                    />
                    <rect
                      x={midX - 34}
                      y={midY - 8}
                      width={68}
                      height={15}
                      rx={2}
                      fill="var(--bg-elevated)"
                      stroke={color}
                      strokeWidth={0.8}
                    />
                    <text
                      x={midX}
                      y={midY + 2.5}
                      textAnchor="middle"
                      fontSize="8"
                      fontFamily="var(--font-mono)"
                      fill={color}
                      fontWeight="600"
                    >
                      {edge.relation}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* Interactive Evidence & Claim Cards */}
            {filteredItems.map((item) => {
              const pos = boardCoords.get(item.id) ?? { x: 24, y: 24 };
              const isSelected = selectedIds.includes(item.id);
              const stats = citationStats(item.id);
              return (
                <div
                  key={item.id}
                  className={`spatial-card ${isSelected ? 'selected' : ''}`}
                  style={{ left: pos.x, top: pos.y }}
                >
                  <div className="spatial-card-top">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                      <EntityEmblem
                        kind={item.kind === 'claim' ? 'claim' : 'knowledge'}
                        size={22}
                      />
                      <span className="code-id">{item.code}</span>
                    </div>
                    <button
                      className={`select-check ${isSelected ? 'checked' : ''}`}
                      onClick={() => toggleSelectForBrief(item.id)}
                      title="Select for Opportunity Brief"
                    >
                      {isSelected && <Check size={10} />}
                    </button>
                  </div>

                  <button
                    className="spatial-card-title-btn"
                    onClick={() => openInSlidingPane(item.id)}
                  >
                    {item.title}
                  </button>

                  <div className="spatial-card-summary">{item.summary}</div>

                  <div className="spatial-card-foot">
                    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                      <EpistemicPill label={item.standing} />
                    </div>
                    <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-tertiary)' }}>
                      <span style={{ color: 'var(--ep-verified)' }}>+{stats.supports}</span>
                      {' · '}
                      <span style={{ color: 'var(--ep-breach)' }}>−{stats.contrasts}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ====================================================================
          MODE 2: EVIDENCE COMPARISON MATRIX (Elicit + Scite.ai Polarity)
          ==================================================================== */}
      {view === 'matrix' && (
        <div className="section-block">
          <div className="section-head">
            <span className="section-head-title">
              EVIDENCE MATRIX
            </span>
            <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
              Click any row to inspect source in sliding panes
            </span>
          </div>
          <table className="ledger-table">
            <thead>
              <tr>
                <th style={{ width: 32 }} />
                <th>Record &amp; Source Traceability</th>
                <th style={{ width: 132 }}>Practice Maturity</th>
                <th style={{ width: 152 }}>Epistemic Standing</th>
                <th style={{ width: 146 }}>Smart Citations</th>
                <th style={{ width: 120 }}>Scope</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map((item) => {
                const stats = citationStats(item.id);
                const isSelected = selectedIds.includes(item.id);
                return (
                  <tr
                    key={item.id}
                    className="clickable"
                    onClick={() => openInSlidingPane(item.id)}
                  >
                    <td onClick={(e) => e.stopPropagation()}>
                      <button
                        className={`select-check ${isSelected ? 'checked' : ''}`}
                        onClick={() => toggleSelectForBrief(item.id)}
                        title="Select for Opportunity Brief"
                      >
                        {isSelected && <Check size={10} />}
                      </button>
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <EntityEmblem
                          kind={item.kind === 'claim' ? 'claim' : 'knowledge'}
                          size={20}
                        />
                        <span className="code-id">{item.code}</span>
                        <strong style={{ fontSize: 12.5 }}>{item.title}</strong>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 4 }}>
                        {item.summary.slice(0, 140)}
                        {item.summary.length > 140 ? '…' : ''}
                      </div>
                      <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)', marginTop: 4 }}>
                        {item.authorName} · {item.institutionName} · {formatShortTime(item.timestamp)}
                      </div>
                    </td>
                    <td>
                      <span className="mono" style={{ fontSize: 10.5, fontWeight: 600 }}>
                        {item.maturity}
                      </span>
                      <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-tertiary)', marginTop: 2 }}>
                        Re-validate: 2027
                      </div>
                    </td>
                    <td>
                      <EpistemicPill label={item.standing} />
                    </td>
                    <td>
                      <div className="mono" style={{ fontSize: 10.5, display: 'flex', gap: 8 }}>
                        <span style={{ color: 'var(--ep-verified)' }}>+{stats.supports} sup</span>
                        <span style={{ color: 'var(--ep-breach)' }}>−{stats.contrasts} con</span>
                        <span style={{ color: 'var(--ep-authority)' }}>↻{stats.replicates}</span>
                      </div>
                    </td>
                    <td>
                      <ScopeBadge scope={item.scope} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ====================================================================
          MODE 3: STACKED SLIDING PANES (Andy Matuschak + Anchored Contestation)
          ==================================================================== */}
      {view === 'panes' && (
        <div className="sliding-panes-strip">
          {activePanes.map((pane, idx) => (
            <article key={pane.id} className="sliding-pane-card">
              <div className="sliding-pane-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                    0{idx + 1}
                  </span>
                  <span className="code-id" style={{ color: 'var(--ep-authority)' }}>
                    {pane.code}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                  <EpistemicPill label={pane.standing} />
                  {activePanes.length > 1 && (
                    <button
                      className="btn btn-sm btn-ghost"
                      style={{ padding: 3 }}
                      onClick={() => setPaneStack((prev) => prev.filter((x) => x !== pane.id))}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>

              <div className="sliding-pane-body">
                <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-tertiary)', marginBottom: 6 }}>
                  {pane.maturity} · {pane.institutionName}
                </div>
                <h2 className="serif" style={{ margin: '0 0 10px', fontSize: 20, fontWeight: 400, lineHeight: 1.24 }}>
                  {pane.title}
                </h2>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
                  <ScopeBadge scope={pane.scope} />
                  {pane.hash && <HashBadge hash={pane.hash} />}
                </div>

                <p style={{ margin: '0 0 12px', fontSize: 12.5, lineHeight: 1.58, whiteSpace: 'pre-wrap', color: 'var(--ink-primary)' }}>
                  {pane.body}
                </p>

                {/* Linked Evidence & Operational Exit */}
                <div style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: 12, marginTop: 14 }}>
                  <div className="field-label" style={{ marginBottom: 8 }}>
                    Connected Records &amp; Operational Links
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {pane.linkedIds.map((lid) => {
                      const target = itemMap.get(lid);
                      if (!target) return null;
                      return (
                        <button
                          key={lid}
                          className="btn btn-sm"
                          onClick={() => openInSlidingPane(lid)}
                        >
                          <GitFork size={11} /> Slide open {target.code}
                        </button>
                      );
                    })}
                    {pane.undertakingId && (
                      <button
                        className="btn btn-sm btn-authority"
                        onClick={() => onOpenUndertaking(pane.undertakingId!, 'assurance')}
                      >
                        Open {pane.undertakingId} in Workbench <ArrowRight size={11} />
                      </button>
                    )}
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        setContribTargetId(contribTargetId === pane.id ? null : pane.id);
                      }}
                    >
                      <MessageSquarePlus size={11} /> Attach Epistemic Note
                    </button>
                  </div>
                </div>

                {/* Anchored Epistemic Contribution (Replaces Discourse forum threads) */}
                {contribTargetId === pane.id && (
                  <div
                    style={{
                      marginTop: 12,
                      padding: 12,
                      background: 'var(--bg-recessed)',
                      border: '1px solid var(--border-hairline)',
                      borderRadius: 3,
                    }}
                  >
                    <div className="field-label" style={{ marginBottom: 8 }}>
                      Anchored Contribution to {pane.code} (Persisted to Commons)
                    </div>
                    <div className="split-grid" style={{ marginBottom: 8 }}>
                      <select
                        className="select"
                        value={contribPolarity}
                        onChange={(e) => setContribPolarity(e.target.value as any)}
                      >
                        <option value="REPLICATES">REPLICATES (Field Confirmation)</option>
                        <option value="SUPPORTS">SUPPORTS (Additional Evidence)</option>
                        <option value="CONTRASTS">CONTRASTS (Dissenting Account)</option>
                      </select>
                      <select
                        className="select"
                        value={contribKind}
                        onChange={(e) => setContribKind(e.target.value as any)}
                      >
                        <option value="lesson">Field Lesson</option>
                        <option value="method">Technical Method</option>
                        <option value="preventive_trigger">Preventive Trigger</option>
                      </select>
                    </div>
                    <textarea
                      className="textarea"
                      value={contribText}
                      onChange={(e) => setContribText(e.target.value)}
                      placeholder="Record your field replication, contrasting site measurement, or scope qualification…"
                    />
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 8 }}>
                      <button className="btn btn-sm" onClick={() => setContribTargetId(null)}>
                        Cancel
                      </button>
                      <button
                        className="btn btn-sm btn-verified"
                        disabled={!contribText.trim()}
                        onClick={async () => {
                          await onExecuteCommand('create_knowledge', {
                            undertakingId: pane.undertakingId ?? null,
                            kind: contribKind,
                            title: `[${contribPolarity} ${pane.code}] ${contribText.slice(0, 56)}`,
                            summary: contribText,
                            body: `${contribPolarity} note anchored to ${pane.code} (${pane.title}).\n\n${contribText}`,
                            reusableTags: [contribPolarity.toLowerCase(), pane.code.toLowerCase()],
                            visibilityScope: 'public_commons',
                          });
                          setContribText('');
                          setContribTargetId(null);
                        }}
                      >
                        Seal Contribution
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* ====================================================================
          OPPORTUNITY BRIEFS
          ==================================================================== */}
      {view === 'briefs' && (
        <>
          {showBriefForm && (
            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">
                  OPPORTUNITY BRIEF
                </span>
                <button className="btn btn-sm btn-ghost" onClick={() => setShowBriefForm(false)}>
                  <X size={12} />
                </button>
              </div>
              <div className="section-body">
                {duplicateWarning && (
                  <div className="notice contested">
                    <div style={{ display: 'flex', gap: 8 }}>
                      <AlertTriangle size={14} />
                      <div style={{ fontSize: 12 }}>
                        <strong>Duplicate Institutional Need Detected:</strong> Similar brief already exists —{' '}
                        <span className="code-id">{duplicateWarning.code}</span> ({duplicateWarning.title}). Consolidate rather than duplicating mandates.
                      </div>
                    </div>
                  </div>
                )}

                <div className="split-grid">
                  <div className="field-group">
                    <label className="field-label">Opportunity Brief Title</label>
                    <input
                      className="input"
                      value={briefTitle}
                      onChange={(e) => setBriefTitle(e.target.value)}
                      placeholder="e.g., Baricho Primary Drainage Culvert Stabilisation"
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">Site / Jurisdiction</label>
                    <input
                      className="input"
                      value={briefLocation}
                      onChange={(e) => setBriefLocation(e.target.value)}
                    />
                  </div>
                </div>

                <div className="field-group">
                  <label className="field-label">Evidentiary Justification &amp; Problem Statement</label>
                  <textarea
                    className="textarea"
                    value={briefProblem}
                    onChange={(e) => setBriefProblem(e.target.value)}
                    placeholder="Ground this Opportunity Brief in field evidence, Commons standards, and prior failure lessons…"
                  />
                </div>

                <div className="tri-grid">
                  <div className="field-group">
                    <label className="field-label">Estimated Envelope (KES)</label>
                    <input
                      className="input mono"
                      type="number"
                      value={briefBudget}
                      onChange={(e) => setBriefBudget(e.target.value)}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">Urgency</label>
                    <select
                      className="select"
                      value={briefUrgency}
                      onChange={(e) => setBriefUrgency(e.target.value as any)}
                    >
                      <option value="routine">Routine</option>
                      <option value="priority">Priority</option>
                      <option value="urgent">Urgent</option>
                      <option value="critical">Critical</option>
                    </select>
                  </div>
                  <div className="field-group">
                    <label className="field-label">Target Domain Pack</label>
                    <select
                      className="select"
                      value={briefPack}
                      onChange={(e) => setBriefPack(e.target.value)}
                    >
                      <option value="pack/fac-maint">Facilities Maintenance</option>
                      <option value="pack/agri-coop">Mwea Agricultural Cooperative</option>
                      <option value="pack/pub-works">County Public Works</option>
                    </select>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button className="btn btn-sm" onClick={() => setShowBriefForm(false)}>
                    Cancel
                  </button>
                  <button
                    className="btn btn-sm btn-authority"
                    disabled={!briefTitle.trim() || !briefProblem.trim()}
                    onClick={async () => {
                      await onExecuteCommand('create_intention', {
                        title: briefTitle,
                        description: briefProblem,
                        location: briefLocation,
                        urgencyScore:
                          briefUrgency === 'critical'
                            ? 10
                            : briefUrgency === 'urgent'
                            ? 8
                            : briefUrgency === 'priority'
                            ? 6
                            : 4,
                        domainPackId: briefPack,
                      });
                      setBriefTitle('');
                      setBriefProblem('');
                      setSelectedIds([]);
                      setShowBriefForm(false);
                    }}
                  >
                    Submit Opportunity Brief
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="section-block">
            <div className="section-head">
              <span className="section-head-title">
                BRIEFS TO AUTHORISE ({data.intentions.length})
              </span>
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
                Authorising a brief creates an undertaking in Workbench.
              </span>
            </div>
            <table className="ledger-table">
              <thead>
                <tr>
                  <th style={{ width: 124 }}>Brief Code</th>
                  <th>Opportunity Brief &amp; Evidence</th>
                  <th style={{ width: 100 }}>Urgency</th>
                  <th style={{ width: 130 }}>Standing</th>
                  <th style={{ width: 190, textAlign: 'right' }}>Operational Exit</th>
                </tr>
              </thead>
              <tbody>
                {data.intentions.map((intent: Intention) => {
                  const canAuth = data.currentActor.permissions.includes('authorise_undertaking');
                  const urgencyTone =
                    intent.urgencyScore >= 9
                      ? 'breach'
                      : intent.urgencyScore >= 7
                      ? 'contested'
                      : 'neutral';
                  return (
                    <tr key={intent.id}>
                      <td className="code-id">{intent.code}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{intent.title}</div>
                        <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                          {intent.description}
                        </div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)', marginTop: 4 }}>
                          {intent.location} · Pack: {intent.domainPackId}
                          {intent.duplicateOf && (
                            <span style={{ color: 'var(--ep-contested)', marginLeft: 8 }}>
                              ⚠ Potential duplicate of {intent.duplicateOf}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <EpistemicPill
                          label={`U${intent.urgencyScore}/10`}
                          tone={urgencyTone}
                        />
                      </td>
                      <td>
                        <EpistemicPill label={intent.lifecycleState} />
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {intent.undertakingId ? (
                          <button
                            className="btn btn-sm"
                            onClick={() => onOpenUndertaking(intent.undertakingId!, 'brief')}
                          >
                            Open {intent.undertakingId} <ArrowRight size={11} />
                          </button>
                        ) : (
                          <button
                            className="btn btn-sm btn-verified"
                            disabled={!canAuth}
                            title={
                              canAuth
                                ? 'Authorise mandate into an active Undertaking pinned to latest published workflow'
                                : 'Switch to Dr. Wanjiku Njoroge (Director) to authorise'
                            }
                            onClick={() =>
                              onExecuteCommand('authorise_undertaking', {
                                intentionId: intent.id,
                                mandateText: `Authorised from Commons Opportunity Brief ${intent.code}: ${intent.title}`,
                                budgetEnvelopeKes: 1450000,
                              })
                            }
                          >
                            Authorise → Workbench
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
