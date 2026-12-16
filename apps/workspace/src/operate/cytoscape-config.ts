import type { Core } from 'cytoscape';
import type { EntityKind, GEdge, GNode, RelationshipState, Structure } from './network-model';

/* ==========================================================================
   The graph canvas.

   Cytoscape draws and handles the interaction; this file decides how it looks
   and what it is allowed to do on its own. Two rules shape every choice here:

   - Nothing moves unless the reader moves it. There is no force simulation,
     no idle animation, no automatic layout running after the first fit. A
     graph that drifts destroys the reader's bearings, and bearings are the
     whole point of a relationship lens.
   - Colour carries the ontology's structure and the state of a relationship,
     never a ranking. Two nodes are the same size whatever their degree; a
     busy node is not a more important node.
   ========================================================================== */

export interface GraphPalette {
  canvas: string;
  panel: string;
  hairline: string;
  inkPrimary: string;
  inkSecondary: string;
  inkTertiary: string;
  authority: string;
  verified: string;
  contested: string;
  breach: string;
  neutral: string;
  forest: string;
  selected: string;
}

/** Reads the live theme off the document so the graph re-skins with the app. */
export function readPalette(): GraphPalette {
  const styles = getComputedStyle(document.documentElement);
  const token = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
  return {
    canvas: token('--bg-canvas', '#f7f6f3'),
    panel: token('--bg-panel', '#ffffff'),
    hairline: token('--border-hairline', '#eaeaea'),
    inkPrimary: token('--ink-primary', '#111111'),
    inkSecondary: token('--ink-secondary', '#5f5d58'),
    inkTertiary: token('--ink-tertiary', '#6d6b66'),
    authority: token('--ep-authority', '#1f6c9f'),
    verified: token('--ep-verified', '#346538'),
    contested: token('--ep-contested', '#956400'),
    breach: token('--ep-breach', '#9f2f2d'),
    neutral: token('--ep-neutral', '#6d6b66'),
    forest: token('--forest', '#23482f'),
    selected: token('--bg-selected', 'rgba(31,108,159,0.07)'),
  };
}

/** The six structures, each with the one colour it owns. */
const STRUCTURE_COLOUR: Record<Structure, keyof GraphPalette> = {
  actors: 'authority',
  resources: 'forest',
  intentions: 'contested',
  commitments: 'verified',
  activity: 'neutral',
  knowledge: 'breach',
};

export function structureColour(structure: Structure, palette: GraphPalette): string {
  return palette[STRUCTURE_COLOUR[structure]];
}

/** The state of a relationship, each with the one colour it owns. */
const STATE_COLOUR: Record<RelationshipState, keyof GraphPalette> = {
  established: 'verified',
  proposed: 'contested',
  expired: 'neutral',
  disputed: 'breach',
};

export function stateColour(state: RelationshipState, palette: GraphPalette): string {
  return palette[STATE_COLOUR[state]];
}

/** Node diameter is constant by kind, never by degree. */
const KIND_SIZE: Record<EntityKind, number> = {
  actor: 34,
  institution: 40,
  collective: 36,
  resource: 30,
  asset: 30,
  undertaking: 44,
  commitment: 26,
  claim: 26,
  knowledge: 24,
  intention: 24,
  activity: 22,
};

export function kindSize(kind: EntityKind): number {
  return KIND_SIZE[kind];
}

function stylesheet(palette: GraphPalette) {
  return [
    {
      selector: 'node',
      style: {
        'background-color': 'data(fill)',
        'border-width': 1,
        'border-color': palette.hairline,
        'border-style': 'solid',
        width: 'data(size)',
        height: 'data(size)',
        label: 'data(label)',
        // Cytoscape validates font-family against its own parser and rejects a
        // quoted multi-family stack, so the label face is left to the canvas
        // default rather than warning on every render.
        'font-size': 9,
        'line-height': 12,
        color: palette.inkSecondary,
        'text-valign': 'bottom',
        'text-halign': 'center',
        'text-margin-y': 5,
        'text-wrap': 'wrap',
        'text-max-width': 132,
        'text-background-color': palette.canvas,
        'text-background-opacity': 0.86,
        'text-background-padding': 2,
        shape: 'data(shape)',
      },
    },
    {
      selector: 'node[?root]',
      style: {
        'border-width': 2,
        'border-color': palette.inkPrimary,
        'z-index': 12,
      },
    },
    {
      selector: 'node:selected',
      style: {
        'border-width': 2,
        'border-color': palette.inkPrimary,
        'background-color': 'data(fillSelected)',
        'z-index': 14,
      },
    },
    {
      selector: 'edge',
      style: {
        width: 1,
        'line-color': 'data(stroke)',
        'curve-style': 'bezier',
        'control-point-step-size': 22,
        'target-arrow-color': 'data(stroke)',
        'target-arrow-shape': 'triangle',
        'arrow-scale': 0.7,
        label: '',
        'font-size': 8,
        color: palette.inkTertiary,
        'text-rotation': 'autorotate',
        'text-background-color': palette.canvas,
        'text-background-opacity': 0.9,
        'text-background-padding': 2,
        'overlay-padding': 4,
      },
    },
    {
      selector: 'edge[state = "proposed"]',
      style: { 'line-style': 'dashed' },
    },
    {
      selector: 'edge[state = "disputed"]',
      style: { 'line-style': 'dotted' },
    },
    {
      selector: 'edge[state = "expired"]',
      style: { opacity: 0.45 },
    },
    {
      selector: 'edge:selected',
      style: {
        width: 2,
        'line-color': palette.inkPrimary,
        'target-arrow-color': palette.inkPrimary,
        label: 'data(label)',
        'z-index': 16,
      },
    },
    {
      selector: 'edge:active',
      style: { width: 2 },
    },
  ] as any;
}

export interface GraphHandlers {
  onNodeTap: (id: string) => void;
  onEdgeTap: (id: string) => void;
  onBackgroundTap: () => void;
}

/**
 * Creates the graph in a container. Handlers are bound once and read the
 * latest callbacks through a ref, so re-rendering the surface never rebuilds
 * the canvas or loses the reader's viewport.
 */
export async function createGraph(
  container: HTMLElement,
  handlers: { current: GraphHandlers },
  options: { signal?: AbortSignal } = {}
): Promise<Core | null> {
  // The graph library is large and used on one surface, so it loads on demand.
  const { default: cytoscape } = await import('cytoscape');
  // A remount can cancel this load before the library arrives. Check after the
  // await so a cancelled mount never creates a second graph on the container,
  // which would destroy the live one.
  if (options.signal?.aborted) return null;
  const graph = cytoscape({
    container,
    elements: [],
    style: stylesheet(readPalette()),
    // Interaction the reader asked for: pan, zoom, select. Nothing automatic.
    boxSelectionEnabled: false,
    selectionType: 'single',
    userPanningEnabled: true,
    userZoomingEnabled: true,
    zoomingEnabled: true,
    motionBlur: false,
    hideEdgesOnViewport: true,
    textureOnViewport: false,
    pixelRatio: 1,
  });

  graph.on('tap', 'node', (event) => handlers.current.onNodeTap(event.target.id()));
  graph.on('tap', 'edge', (event) => handlers.current.onEdgeTap(event.target.id()));
  graph.on('tap', (event) => {
    if (event.target === graph) handlers.current.onBackgroundTap();
  });

  return graph;
}

/** Restyles an existing graph in place when the theme changes. */
export function restyle(graph: Core, palette: GraphPalette): void {
  graph.style().selector('node').style({
    'text-background-color': palette.canvas,
    color: palette.inkSecondary,
  } as any);
  graph.style().selector('edge').style({
    'text-background-color': palette.canvas,
    color: palette.inkTertiary,
  } as any);
  graph.style().selector('node:selected').style({
    'border-color': palette.inkPrimary,
    'background-color': 'data(fillSelected)',
  } as any);
  graph.style().selector('edge:selected').style({
    'line-color': palette.inkPrimary,
    'target-arrow-color': palette.inkPrimary,
  } as any);
}

/** Maps a model node onto the elements cytoscape expects. */
export function toElement(node: GNode, palette: GraphPalette) {
  const fill = structureColour(node.structure, palette);
  return {
    group: 'nodes' as const,
    data: {
      id: node.id,
      // A graph label is an identifier, not a paragraph: two wrapped lines at
      // text-max-width is the whole budget. A long institution name used to
      // overflow its node box and clip mid-word. Truncating at a word boundary
      // with an ellipsis keeps the node legible; the full name is one click
      // away in the inspector, which reads the record, not the label.
      label: graphLabel(node.label),
      size: kindSize(node.kind),
      shape: node.kind === 'institution' || node.kind === 'collective' ? 'round-rectangle' : 'ellipse',
      fill,
      fillSelected: palette.selected,
      root: Boolean(node.root),
      kind: node.kind,
    },
    selectable: true,
    locked: false,
  };
}

/**
 * Fits a node label into a bounded few-line budget. These are identifier
 * labels, not prose: an institution name gets its first two or three words and
 * an ellipsis, never a character-level cut.
 */
export function graphLabel(name: string, limit = 34): string {
  const text = name.replace(/\s+/g, ' ').trim();
  if (text.length <= limit) return text;
  const words = text.split(' ');
  const kept: string[] = [];
  let length = 0;
  for (const word of words) {
    const next = length + word.length + (kept.length ? 1 : 0);
    if (next > limit - 1) break;
    kept.push(word);
    length = next;
  }
  if (kept.length === 0) return text.slice(0, limit - 1) + '…';
  return kept.join(' ') + '…';
}

export function toEdgeElement(edge: GEdge, palette: GraphPalette) {
  return {
    group: 'edges' as const,
    data: {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      label: edge.label,
      state: edge.state,
      stroke: stateColour(edge.state, palette),
      kind: edge.kind,
    },
    selectable: true,
  };
}