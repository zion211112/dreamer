import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import cytoscape from 'cytoscape';
import { pilot } from '../api';
import type { CommunityGraphKind, CommunityGraphNode, CommunityGraphResponse } from '../../shared/types';
import { RefreshCw, Search } from './icons';

const KINDS: Array<{ key: CommunityGraphKind; label: string; size: number }> = [
  { key: 'organisation', label: 'Organisations', size: 26 },
  { key: 'person', label: 'People', size: 15 },
  { key: 'undertaking', label: 'Undertakings', size: 20 },
  { key: 'knowledge', label: 'Knowledge', size: 13 },
];

/** Palette read from the live theme so the graph follows the active tokens. */
function themeTokens() {
  const style = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    organisation: v('--gold', '#b08d3f'),
    person: v('--ink-secondary', '#6f6a63'),
    undertaking: v('--ep-verified', '#3f7a5b'),
    knowledge: v('--ink-tertiary', '#9c968c'),
    line: v('--border-subtle', '#e2ddd4'),
    paper: v('--bg-surface', '#ffffff'),
    text: v('--ink-primary', '#1a1815'),
  };
}

/**
 * Community graph, drawn with Cytoscape.
 *
 * The browser is never handed the whole network: the server returns a capped,
 * deterministic slice of the actor's authorised scope plus true totals, and this
 * view lays out only that slice. Raising the cap is a server decision, not a
 * client one.
 */
export function CommunityGraph({ onToast }: { onToast?: (message: string, tone?: 'ok' | 'error') => void }) {
  const [state, setState] = useState<{
    data: CommunityGraphResponse | null;
    error: string | null;
    loading: boolean;
  }>({ data: null, error: null, loading: true });
  const [visible, setVisible] = useState<Record<CommunityGraphKind, boolean>>({
    organisation: true,
    person: true,
    undertaking: true,
    knowledge: true,
  });
  const [selected, setSelected] = useState<CommunityGraphNode | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);

  const load = useCallback(async () => {
    setState({ data: null, error: null, loading: true });
    try {
      const data = await pilot.communityGraph();
      setState({ data, error: null, loading: false });
    } catch (e: any) {
      setState({ data: null, error: e?.message || 'Unable to load the community graph.', loading: false });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const degrees = useMemo(() => {
    const map = new Map<string, number>();
    for (const edge of state.data?.edges ?? []) {
      map.set(edge.source, (map.get(edge.source) ?? 0) + 1);
      map.set(edge.target, (map.get(edge.target) ?? 0) + 1);
    }
    return map;
  }, [state.data]);

  const elements = useMemo(() => {
    const data = state.data;
    if (!data) return [];
    const colors = themeTokens();
    const keep = new Set(
      data.nodes.filter((n) => visible[n.kind]).map((n) => n.id)
    );
    const nodeEls = data.nodes
      .filter((n) => keep.has(n.id))
      .map((n) => ({
        group: 'nodes' as const,
        data: {
          id: n.id,
          label: n.label,
          kind: n.kind,
          sublabel: n.sublabel,
          color: colors[n.kind],
          size: KINDS.find((k) => k.key === n.kind)?.size ?? 14,
        },
      }));
    const edgeEls = data.edges
      .filter((e) => keep.has(e.source) && keep.has(e.target))
      .map((e) => ({
        group: 'edges' as const,
        data: { id: e.id, source: e.source, target: e.target, kind: e.kind },
      }));
    return [...nodeEls, ...edgeEls];
  }, [state.data, visible]);

  // Create/refresh the Cytoscape instance for the current slice.
  useEffect(() => {
    const container = containerRef.current;
    if (!container || elements.length === 0) return;
    const colors = themeTokens();

    const rootIds = (state.data?.nodes ?? [])
      .filter((n) => n.kind === 'organisation')
      .map((n) => n.id);

    const cy = cytoscape({
      container,
      elements: elements as cytoscape.ElementDefinition[],
      layout: {
        name: 'breadthfirst',
        roots: rootIds,
        directed: true,
        animate: false,
        padding: 24,
        spacingFactor: 1.1,
      },
      minZoom: 0.12,
      maxZoom: 3,
      wheelSensitivity: 0.2,
      boxSelectionEnabled: false,
      textureOnViewport: true,
      hideEdgesOnViewport: true,
      pixelRatio: 'auto',
      style: [
        {
          selector: 'node',
          style: {
            width: 'data(size)',
            height: 'data(size)',
            'background-color': 'data(color)',
            'background-opacity': 0.9,
            'border-width': 1.5,
            'border-color': colors.paper,
            label: 'data(label)',
            'font-size': 8,
            color: colors.text,
            'text-valign': 'bottom',
            'text-halign': 'center',
            'text-margin-y': 4,
            'text-max-width': '120px',
            'text-wrap': 'ellipsis',
            'text-outline-width': 2,
            'text-outline-color': colors.paper,
            'overlay-opacity': 0,
          },
        },
        {
          selector: 'node[kind = "organisation"]',
          style: { 'font-size': 11, 'font-weight': 600 },
        },
        {
          selector: 'edge',
          style: {
            width: 1,
            'line-color': colors.line,
            'curve-style': 'haystack',
            'haystack-radius': 0,
            opacity: 0.65,
          },
        },
        {
          selector: 'node.is-selected',
          style: { 'border-width': 3, 'border-color': colors.organisation },
        },
      ],
    });

    cy.on('tap', 'node', (event) => {
      const node = event.target as cytoscape.NodeSingular;
      cy.elements().removeClass('is-selected');
      node.addClass('is-selected');
      const original = state.data?.nodes.find((n) => n.id === node.id()) ?? null;
      setSelected(original);
    });
    cy.on('tap', (event) => {
      if (event.target === cy) {
        cy.elements().removeClass('is-selected');
        setSelected(null);
      }
    });

    cyRef.current = cy;

    const observer = new ResizeObserver(() => {
      cy.resize();
      cy.fit(undefined, 24);
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      cy.destroy();
      cyRef.current = null;
    };
  }, [elements, state.data]);

  const fit = useCallback(() => {
    cyRef.current?.fit(undefined, 24);
  }, []);

  const relayout = useCallback(() => {
    const cy = cyRef.current;
    if (!cy) return;
    const roots = cy
      .nodes('[kind = "organisation"]')
      .map((node) => node.id());
    cy
      .layout({
        name: 'breadthfirst',
        roots,
        directed: true,
        animate: false,
        padding: 24,
        spacingFactor: 1.1,
      } as cytoscape.LayoutOptions)
      .run();
    cy.fit(undefined, 24);
  }, []);

  const toggleKind = useCallback((kind: CommunityGraphKind) => {
    setVisible((prev) => ({ ...prev, [kind]: !prev[kind] }));
    setSelected(null);
  }, []);

  if (state.loading) return <p className="pilot-loading">Loading the community graph…</p>;
  if (state.error) return <p className="pilot-error" role="alert">{state.error}</p>;

  const data = state.data;
  const totals = data?.totals;
  const empty = !data || data.nodes.length === 0;

  return (
    <section className="community-graph" aria-label="Community graph">
      <div className="cg-toolbar">
        <div className="cg-legend" role="group" aria-label="Show or hide entity types">
          {KINDS.map((k) => (
            <button
              key={k.key}
              type="button"
              className={`cg-chip ${visible[k.key] ? 'is-on' : 'is-off'}`}
              aria-pressed={visible[k.key]}
              onClick={() => toggleKind(k.key)}
            >
              <span className={`cg-dot cg-dot--${k.key}`} aria-hidden="true" />
              {k.label}
            </button>
          ))}
        </div>
        <div className="cg-actions">
          <button type="button" className="cg-btn" onClick={fit} disabled={empty}>
            Fit
          </button>
          <button type="button" className="cg-btn" onClick={relayout} disabled={empty}>
            Re-layout
          </button>
          <button type="button" className="cg-btn" onClick={refresh} disabled={refreshing}>
            <RefreshCw size={12} className={refreshing ? 'today-refresh-spin' : undefined} aria-hidden="true" />
            <span>{refreshing ? 'Refreshing' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {empty ? (
        <div className="pilot-empty" role="status">
          <p className="pilot-empty-title">Nothing to graph yet</p>
          <p className="pilot-empty-hint">
            People, undertakings and knowledge in your organisations appear here as a network.
          </p>
        </div>
      ) : (
        <div className="cg-frame">
          <div ref={containerRef} className="cg-canvas" aria-hidden="true" />
          {selected && (
            <div className="cg-detail" role="status">
              <span className={`cg-detail-kind cg-detail-kind--${selected.kind}`}>
                {KINDS.find((k) => k.key === selected.kind)?.label ?? selected.kind}
              </span>
              <p className="cg-detail-title">{selected.label}</p>
              <p className="cg-detail-sub">{selected.sublabel}</p>
              <p className="cg-detail-meta">{degrees.get(selected.id) ?? 0} direct connections</p>
            </div>
          )}
        </div>
      )}

      <p className="cg-note">
        {totals && totals.returned > 0 ? (
          <>
            Showing {totals.returned} of {totals.people + totals.undertakings + totals.knowledge + totals.organisations}{' '}
            nodes in scope
            {totals.truncated
              ? ` — newest-first slice, ${data?.caps.perOrganisation ?? 0} per organisation per type.`
              : ' — the complete authorised scope.'}
          </>
        ) : (
          'Graph scope follows your active organisation memberships.'
        )}
      </p>

      <details className="cg-list">
        <summary>
          <Search size={12} aria-hidden="true" /> Read the graph as a list
        </summary>
        <ul>
          {(data?.nodes ?? []).map((n) => (
            <li key={n.id}>
              <span className="cg-list-kind">{n.kind}</span>
              <span className="cg-list-label">{n.label}</span>
              <span className="cg-list-sub">{n.sublabel}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
