import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Core } from 'cytoscape';
import type { BootstrapPayload } from '../../shared/types';
import { api } from '../api';
import {
  buildGraph,
  neighbourhood,
  projectActors,
  projectCapacity,
  projectDependencies,
  projectRelationships,
  radialLayout,
  NETWORK_VIEWS,
  RELATIONSHIP_LABEL,
  EPISTEMIC_LABEL,
  type GEdge,
  type GNode,
  type NetworkView,
} from './network-model';
import {
  createGraph,
  readPalette,
  restyle,
  stateColour,
  structureColour,
  toEdgeElement,
  toElement,
  type GraphHandlers,
} from './cytoscape-config';
import { EdgeInspector, NodeInspector } from './NetworkInspector';
import { Chip, Empty, SearchField, Segmented, Section } from './ui';
import { toneForState, type EpistemicTone } from '../components/EpistemicUI';
import { X } from '../components/icons';
import './network.css';

/* ==========================================================================
   NETWORK — the relationship and capacity lens.

   Not a project manager and not a feed. It answers four questions about the
   records the reader is already allowed to see: how things connect, who can
   contribute what, what capacity exists, and what is needed but unconnected.

   The graph starts at one entity and its immediate connections. The reader
   expands outward by hand. Nothing is ranked, nothing is scored for trust, and
   a capability match is labelled "possibly relevant" and nothing stronger.
   ========================================================================== */

const STANDING_TONE: Record<string, EpistemicTone> = {
  confirmed: 'verified',
  self_reported: 'neutral',
  stale: 'federated',
  unknown: 'neutral',
  disputed: 'contested',
};

const KIND_TONE: Record<string, EpistemicTone> = {
  actor: 'authority',
  institution: 'authority',
  collective: 'authority',
  resource: 'federated',
  asset: 'federated',
  undertaking: 'verified',
  commitment: 'verified',
  claim: 'contested',
  knowledge: 'neutral',
  intention: 'contested',
  activity: 'neutral',
};

/** What each permitted action will actually write, named plainly in the draft. */
const ACTION_COPY: Record<string, { title: string; command: string; explain: string; placeholder: string }> = {
  offer: {
    title: 'Offer to contribute',
    command: 'submit_offer',
    explain:
      'Files a proposed commitment against this work. It stays proposed until the lead institution accepts it — an offer is not an assignment.',
    placeholder: 'What you would deliver, and by when',
  },
  connect: {
    title: 'Propose a connection',
    command: 'submit_intention',
    explain:
      'Files an intention asking that these two be linked. Nothing is bound, assigned or authorised by proposing it.',
    placeholder: 'Why these two should be connected, and what it would unlock',
  },
  record: {
    title: 'Record what you learned',
    command: 'publish_knowledge_record',
    explain: 'Publishes a knowledge record attributed to you and sealed to the hash chain.',
    placeholder: 'What you observed, and what it means for the next person',
  },
};

export function NetworkSurface({
  data,
  theme,
  onOpenUndertaking,
  onOpenRecords,
  notify,
}: {
  data: BootstrapPayload;
  theme: 'slate' | 'mineral';
  onOpenUndertaking: (undertakingId: string) => void;
  onOpenRecords: () => void;
  notify: (message: string, tone?: 'ok' | 'error') => void;
}) {
  const [view, setView] = useState<NetworkView>('explore');
  const [query, setQuery] = useState('');
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [rootId, setRootId] = useState<string | null>(null);
  const [composer, setComposer] = useState<{ node: GNode; actionId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [graphReady, setGraphReady] = useState(0);

  const model = useMemo(() => buildGraph(data), [data]);

  // Open on the reader's own actor if the graph knows them, otherwise on the
  // first undertaking — a lens that opens on nothing teaches nothing.
  useEffect(() => {
    if (rootId && model.nodes.has(rootId)) return;
    const self = `actor:${data.currentActor.id}`;
    if (model.nodes.has(self)) {
      setRootId(self);
      setSelectedNode(self);
      return;
    }
    const first = [...model.nodes.values()].find((node) => node.kind === 'undertaking');
    if (first) {
      setRootId(first.id);
      setSelectedNode(first.id);
    }
  }, [model, rootId, data.currentActor.id]);

  const scope = useMemo(() => {
    if (!rootId) return null;
    return neighbourhood(model, rootId, expanded);
  }, [model, rootId, expanded]);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return [...model.nodes.values()]
      .filter(
        (node) =>
          node.label.toLowerCase().includes(needle) ||
          node.sublabel.toLowerCase().includes(needle) ||
          node.refId.toLowerCase().includes(needle) ||
          node.facts.some((fact) => fact.value.toLowerCase().includes(needle))
      )
      .slice(0, 24);
  }, [model, query]);

  /* -- The canvas ---------------------------------------------------------- */
  const containerRef = useRef<HTMLDivElement | null>(null);
  const graphRef = useRef<Core | null>(null);
  const handlers = useRef<GraphHandlers>({
    onNodeTap: () => {},
    onEdgeTap: () => {},
    onBackgroundTap: () => {},
  });

  handlers.current = {
    onNodeTap: (id) => {
      setSelectedNode(id);
      setSelectedEdge(null);
    },
    onEdgeTap: (id) => {
      setSelectedEdge(id);
      setSelectedNode(null);
    },
    onBackgroundTap: () => {
      setSelectedNode(null);
      setSelectedEdge(null);
    },
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const controller = new AbortController();
    let graph: Core | null = null;
    void createGraph(container, handlers, { signal: controller.signal }).then((created) => {
      if (!created) return;
      graph = created;
      graphRef.current = created;
      setGraphReady((n) => n + 1);
    });
    return () => {
      controller.abort();
      if (graph) graph.destroy();
      graphRef.current = null;
    };
  }, []);

  useEffect(() => {
    const graph = graphRef.current;
    if (!graph || !scope || !rootId) return;
    const palette = readPalette();

    const nodes = [...scope.nodeIds]
      .map((id) => model.nodes.get(id))
      .filter((node): node is GNode => Boolean(node))
      .map((node) => toElement({ ...node, root: node.id === rootId }, palette));
    const edges = model.edges
      .filter((edge) => scope.edgeIds.has(edge.id))
      .map((edge) => toEdgeElement(edge, palette));

    graph.elements().remove();
    graph.add(nodes);
    graph.add(edges);

    const positions = radialLayout(model, rootId, scope);
    graph.batch(() => {
      graph.nodes().forEach((node) => {
        const point = positions.get(node.id());
        if (point) node.position(point);
      });
      graph.edges().forEach((edge) => {
        const colour = stateColour(edge.data('state') as any, palette);
        edge.style('line-color', colour);
        edge.style('target-arrow-color', colour);
      });
    });
    graph.fit(undefined, 56);
  }, [model, scope, rootId, theme, graphReady]);

  // Re-skin in place when the theme flips, without rebuilding the graph.
  useEffect(() => {
    if (graphRef.current) restyle(graphRef.current, readPalette());
  }, [theme]);

  const expandNode = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const focusEntity = useCallback(
    (id: string) => {
      setRootId(id);
      setSelectedNode(id);
      setSelectedEdge(null);
      setExpanded(new Set());
    },
    []
  );

  /* -- Taking the next step -------------------------------------------------- */
  const runAction = useCallback(
    async (node: GNode, actionId: string) => {
      if (actionId === 'verify') {
        onOpenRecords();
        return;
      }
      if (actionId === 'log') {
        const target = node.undertakings[0];
        if (target) onOpenUndertaking(target.id);
        else notify('There is no undertaking attached to this record to log against.', 'error');
        return;
      }
      setComposer({ node, actionId });
    },
    [notify, onOpenRecords, onOpenUndertaking]
  );

  const sendConnection = useCallback(
    async (draft: { title: string; note: string }) => {
      if (!composer) return;
      const { node, actionId } = composer;
      setBusy(true);
      try {
        if (actionId === 'offer') {
          const undertaking = node.undertakings[0];
          if (!undertaking) throw new Error('No undertaking is attached to this work.');
          await api.executeCommand('submit_offer', {
            undertakingId: undertaking.id,
            title: draft.title,
            deliverableSummary: draft.note,
          });
          notify('Offer recorded. It appears here as proposed until the lead accepts it.', 'ok');
        } else if (actionId === 'connect') {
          await api.executeCommand('submit_intention', {
            title: draft.title,
            description: draft.note,
            affectedResourceId: node.kind === 'resource' || node.kind === 'asset' ? node.refId : undefined,
            visibilityScope: 'undertaking_scoped',
          });
          notify('Connection proposed. Nothing is bound until someone with authority accepts.', 'ok');
        } else if (actionId === 'record') {
          await api.executeCommand('publish_knowledge_record', {
            title: draft.title,
            summary: draft.note,
            body: draft.note,
            kind: 'lesson',
            undertakingId: node.undertakings[0]?.id ?? null,
            resourceId: node.kind === 'resource' ? node.refId : null,
            reusableTags: [],
          });
          notify('Record published and sealed to the ledger.', 'ok');
        }
        setComposer(null);
      } catch (error) {
        notify(error instanceof Error ? error.message : 'The kernel refused the write.', 'error');
      } finally {
        setBusy(false);
      }
    },
    [composer, notify]
  );

  /* -- Projections ----------------------------------------------------------- */
  const actorRows = useMemo(() => (view === 'actors' ? projectActors(model) : []), [model, view]);
  const capacityRows = useMemo(() => (view === 'capacity' ? projectCapacity(model) : []), [model, view]);
  const dependencyRows = useMemo(() => (view === 'dependencies' ? projectDependencies(model) : []), [model, view]);
  const relationshipRows = useMemo(() => (view === 'relationships' ? projectRelationships(model) : []), [model, view]);

  const node = selectedNode ? model.nodes.get(selectedNode) ?? null : null;
  const edge = selectedEdge ? model.edges.find((item) => item.id === selectedEdge) ?? null : null;
  const nodeEdges = node ? model.edges.filter((item) => item.source === node.id || item.target === node.id) : [];
  const rootNode = rootId ? model.nodes.get(rootId) ?? null : null;
  const activeView = NETWORK_VIEWS.find((item) => item.id === view)!;

  return (
    <div className="net">
      <header className="net-head">
        <div className="net-head-copy">
          <p className="net-eyebrow">Operate · Network</p>
          <h1 className="net-title">Network</h1>
          <p className="net-lead">{activeView.question}</p>
        </div>
        <div className="net-head-tools">
          <SearchField
            label="Search the network"
            placeholder="Find a person, institution, team or resource…"
            value={query}
            onChange={setQuery}
          />
        </div>
      </header>

      <div className="net-controls">
        <Segmented
          label="Network view"
          value={view}
          options={NETWORK_VIEWS.map((item) => ({ value: item.id, label: item.label }))}
          onChange={(next) => {
            setView(next);
            setQuery('');
          }}
        />
        <span className="net-control-note">
          {view === 'explore'
            ? 'Five projections of the same records. Explore opens on one entity and its immediate connections.'
            : 'The same operational records, read a different way. Select a row to inspect it.'}
        </span>
      </div>

      {matches.length > 0 ? (
        <ul className="net-results" aria-label="Search results">
          {matches.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => {
                  focusEntity(item.id);
                  setView('explore');
                  setQuery('');
                }}
              >
                <span className="net-result-label">{item.label}</span>
                <span className="net-result-sub mono">{item.sublabel}</span>
                <Chip label={item.kind.replace(/_/g, ' ')} tone={KIND_TONE[item.kind]} plain />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {query.trim() && matches.length === 0 ? (
        <p className="net-noresult">Nothing you are allowed to see matches “{query.trim()}”.</p>
      ) : null}

      <div className="net-body" data-view={view}>
        {view === 'explore' ? (
          <>
            <div className="net-canvas-wrap">
              <div className="net-canvas" ref={containerRef} role="application" aria-label="Relationship graph" />
              <div className="net-canvas-foot">
                {rootNode ? (
                  <>
                    <span className="net-root">
                      Centred on <strong>{rootNode.label}</strong>
                    </span>
                    <button type="button" className="net-expand" onClick={() => expandNode(rootNode.id)} disabled={busy}>
                      Expand its connections
                    </button>
                    {scope && scope.withheld > 0 ? (
                      <span className="net-withheld">
                        {scope.withheld} further connection{scope.withheld === 1 ? '' : 's'} held back — expand to draw them in.
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span className="net-withheld">Pick an entity to open the graph on it.</span>
                )}
                <span className="net-legend" aria-label="Legend">
                  {(['actors', 'resources', 'intentions', 'commitments', 'knowledge'] as const).map((structure) => (
                    <span key={structure} className="net-legend-item">
                      <span
                        className="net-legend-dot"
                        style={{ background: structureColour(structure, readPalette()) }}
                        aria-hidden="true"
                      />
                      {structure}
                    </span>
                  ))}
                </span>
              </div>
            </div>
            {node ? (
              <NodeInspector
                node={node}
                edges={nodeEdges}
                onSelectNode={(id) => {
                  setSelectedNode(id);
                  setSelectedEdge(null);
                }}
                onSelectEdge={(id) => {
                  setSelectedEdge(id);
                  setSelectedNode(null);
                }}
                onOpenUndertaking={onOpenUndertaking}
                onOpenRecords={onOpenRecords}
                onAction={(target, actionId) => void runAction(target, actionId)}
                busy={busy}
                onClose={() => setSelectedNode(null)}
              />
            ) : edge ? (
              <EdgeInspector
                edge={edge}
                sourceLabel={model.nodes.get(edge.source)?.label ?? edge.source}
                targetLabel={model.nodes.get(edge.target)?.label ?? edge.target}
                onSelectNode={(id) => {
                  setSelectedNode(id);
                  setSelectedEdge(null);
                }}
                onClose={() => setSelectedEdge(null)}
              />
            ) : (
              <aside className="ni ni-empty" aria-label="Inspector">
                <p className="ni-empty-title">Nothing selected</p>
                <p className="ni-empty-hint">
                  Choose a node to read its identity, its standing, its connections and what you may do next.
                  Choose an edge to read why the relationship exists and where it is recorded.
                </p>
              </aside>
            )}
          </>
        ) : (
          <Section title={activeView.label} meta={`${relationshipRows.length || actorRows.length || capacityRows.length || dependencyRows.length} records`}>
            {view === 'relationships' ? (
              relationshipRows.length === 0 ? (
                <Empty title="No relationships recorded" hint="Once commitments, claims and memberships are sealed, they appear here." />
              ) : (
                <ul className="net-list">
                  {relationshipRows.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        className="net-list-row"
                        onClick={() => {
                          setView('explore');
                          setSelectedEdge(item.id);
                          setSelectedNode(null);
                        }}
                      >
                        <span className="net-list-main">
                          <span className="net-list-title">{item.label}</span>
                          <span className="net-list-note">
                            {model.nodes.get(item.source)?.label} → {model.nodes.get(item.target)?.label}
                          </span>
                        </span>
                        <Chip label={RELATIONSHIP_LABEL[item.state]} tone={toneForState(item.state)} />
                      </button>
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <ProjectionTable
                rows={view === 'actors' ? actorRows : view === 'capacity' ? capacityRows : dependencyRows}
                onInspect={(id) => {
                  setView('explore');
                  focusEntity(id);
                }}
              />
            )}
          </Section>
        )}
      </div>

      {composer ? (
        <ConnectionComposer
          node={composer.node}
          actionId={composer.actionId}
          busy={busy}
          onCancel={() => setComposer(null)}
          onSend={(draft) => void sendConnection(draft)}
        />
      ) : null}
    </div>
  );
}

/** A projection read as rows: what it is, what it answers, and its standing. */
function ProjectionTable({
  rows,
  onInspect,
}: {
  rows: Array<import('./network-model').ViewRow>;
  onInspect: (nodeId: string) => void;
}) {
  if (rows.length === 0) {
    return (
      <Empty
        title="Nothing in this projection yet"
        hint="These rows are read off the same records the graph draws. Seal a commitment, a claim or a membership and it appears here."
      />
    );
  }
  return (
    <ul className="net-list">
      {rows.map((row) => (
        <li key={row.nodeId}>
          <button type="button" className="net-list-row" onClick={() => onInspect(row.nodeId)}>
            <span className="net-list-main">
              <span className="net-list-title">{row.label}</span>
              <span className="net-list-note">{row.headline}</span>
              <span className="net-list-basis">{row.basis}</span>
            </span>
            <span className="net-list-tail">
              <span className="net-list-status">{row.status}</span>
              <Chip label={EPISTEMIC_LABEL[row.standing]} tone={STANDING_TONE[row.standing]} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The draft the reader confirms before anything is written. Nothing here is a
 * silent write: the command is named, its effect is stated, and the kernel
 * still decides whether the reader holds the permission to send it.
 */
function ConnectionComposer({
  node,
  actionId,
  busy,
  onCancel,
  onSend,
}: {
  node: GNode;
  actionId: string;
  busy: boolean;
  onCancel: () => void;
  onSend: (draft: { title: string; note: string }) => void;
}) {
  const copy = ACTION_COPY[actionId];
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  if (!copy) return null;

  const canSend = title.trim().length > 2 && note.trim().length > 8 && !busy;

  return (
    <div className="net-composer-scrim" role="presentation" onClick={onCancel}>
      <div
        className="net-composer"
        role="dialog"
        aria-modal="true"
        aria-label={copy.title}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="net-composer-head">
          <h2>{copy.title}</h2>
          <button type="button" className="ni-close" onClick={onCancel} aria-label="Discard draft">
            <X size={13} />
          </button>
        </header>
        <p className="net-composer-about">
          Against <strong>{node.label}</strong> <span className="mono">{node.sublabel}</span>
        </p>
        <p className="net-composer-explain">{copy.explain}</p>
        <label className="net-composer-field">
          <span>Title</span>
          <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder={copy.placeholder} />
        </label>
        <label className="net-composer-field">
          <span>Detail</span>
          <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={4} />
        </label>
        <p className="net-composer-command">
          <span className="mono">{copy.command}</span> — the kernel will refuse it if you do not hold the
          permission, and the refusal will be shown rather than swallowed.
        </p>
        <footer className="net-composer-foot">
          <button type="button" className="op-btn" data-variant="quiet" onClick={onCancel} disabled={busy}>
            Discard
          </button>
          <button type="button" className="op-btn" data-variant="primary" onClick={() => onSend({ title, note })} disabled={!canSend}>
            {busy ? 'Sending…' : 'Confirm and send'}
          </button>
        </footer>
      </div>
    </div>
  );
}