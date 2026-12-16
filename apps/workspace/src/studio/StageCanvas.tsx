import { useMemo, useRef } from 'react';
import type { WorkflowStageDef, WorkflowTransitionDef } from '../../shared/types';

/* ==========================================================================
   The canvas is the stage machine itself, not a picture of one.

   Nodes are stages with the authority, evidence and SLA the kernel enforces.
   Wires are transitions named by the command that fires them. Positions are
   authoring state only; the definition is what saves, validates and publishes.
   ========================================================================== */

// Node geometry is tuned so a typical 5-stage machine fits a standard desktop
// canvas at a legible scale instead of shrinking to 40%. Width is the only
// lever that matters: height follows the content.
export const NODE_W = 188;
export const NODE_H = 116;

const PAD = 40;
const COL_GAP = 48;
const ROW_GAP = 44;

export interface Point {
  x: number;
  y: number;
}

export interface CanvasSelection {
  kind: 'stage' | 'transition';
  id: string;
}

export function defaultPositions(stages: WorkflowStageDef[]): Record<string, Point> {
  const byPhase = new Map<number, WorkflowStageDef[]>();
  for (const stage of stages) {
    const list = byPhase.get(stage.phase) ?? [];
    list.push(stage);
    byPhase.set(stage.phase, list);
  }
  const positions: Record<string, Point> = {};
  const phases = [...byPhase.keys()].sort((a, b) => a - b);
  phases.forEach((phase, column) => {
    (byPhase.get(phase) ?? []).forEach((stage, row) => {
      positions[stage.id] = {
        x: PAD + column * (NODE_W + COL_GAP),
        y: PAD + row * (NODE_H + ROW_GAP),
      };
    });
  });
  return positions;
}

export function worldSize(positions: Record<string, Point>) {
  let width = NODE_W + PAD * 2;
  let height = NODE_H + PAD * 2;
  for (const point of Object.values(positions)) {
    width = Math.max(width, point.x + NODE_W + PAD * 2);
    height = Math.max(height, point.y + NODE_H + PAD * 2);
  }
  return { width, height };
}

export function StageCanvas({
  stages,
  transitions,
  positions,
  selection,
  issuesByStage,
  linkFrom,
  zoom,
  onSelectStage,
  onSelectTransition,
  onMoveStage,
}: {
  stages: WorkflowStageDef[];
  transitions: WorkflowTransitionDef[];
  positions: Record<string, Point>;
  selection: CanvasSelection | null;
  issuesByStage: Record<string, 'error' | 'warning'>;
  linkFrom: string | null;
  zoom: number;
  onSelectStage: (id: string) => void;
  onSelectTransition: (id: string) => void;
  onMoveStage: (id: string, point: Point) => void;
}) {
  const drag = useRef<{ id: string; startX: number; startY: number; origin: Point } | null>(null);
  const size = useMemo(() => worldSize(positions), [positions]);

  const edges = useMemo(
    () =>
      transitions
        .map((transition) => {
          const from = positions[transition.from];
          const to = positions[transition.to];
          if (!from || !to) return null;
          const sx = from.x + NODE_W;
          const sy = from.y + NODE_H / 2;
          const tx = to.x;
          const ty = to.y + NODE_H / 2;
          const bend = Math.max(56, Math.abs(tx - sx) * 0.4);
          const d = `M ${sx} ${sy} C ${sx + bend} ${sy}, ${tx - bend} ${ty}, ${tx} ${ty}`;
          return {
            transition,
            d,
            midX: (sx + tx) / 2,
            midY: (sy + ty) / 2,
            selected: selection?.kind === 'transition' && selection.id === transition.id,
          };
        })
        .filter((edge): edge is NonNullable<typeof edge> => Boolean(edge)),
    [transitions, positions, selection]
  );

  const markerFor = (id: string) => {
    const index = transitions.findIndex((transition) => transition.id === id);
    return `T${String(index + 1).padStart(2, '0')}`;
  };

  function startDrag(event: React.PointerEvent<HTMLButtonElement>, stage: WorkflowStageDef) {
    if (linkFrom) return;
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id: stage.id,
      startX: event.clientX,
      startY: event.clientY,
      origin: positions[stage.id] ?? { x: PAD, y: PAD },
    };
    onSelectStage(stage.id);
  }

  function moveDrag(event: React.PointerEvent<HTMLButtonElement>) {
    const state = drag.current;
    if (!state) return;
    const dx = (event.clientX - state.startX) / zoom;
    const dy = (event.clientY - state.startY) / zoom;
    if (Math.abs(dx) + Math.abs(dy) < 2) return;
    onMoveStage(state.id, { x: Math.max(8, state.origin.x + dx), y: Math.max(8, state.origin.y + dy) });
  }

  function endDrag(event: React.PointerEvent<HTMLButtonElement>) {
    if (!drag.current) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function moveWithKeys(event: React.KeyboardEvent<HTMLButtonElement>, stage: WorkflowStageDef) {
    const step = event.shiftKey ? 32 : 8;
    const origin = positions[stage.id] ?? { x: PAD, y: PAD };
    const deltas: Record<string, Point> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const delta = deltas[event.key];
    if (!delta) return;
    event.preventDefault();
    onMoveStage(stage.id, { x: Math.max(8, origin.x + delta.x), y: Math.max(8, origin.y + delta.y) });
  }

  return (
    <div
      className="st-canvas"
      role="group"
      aria-label="Stage machine canvas"
      tabIndex={0}
      onKeyDown={(event) => {
        // Pan the viewport when the canvas itself has focus. Nodes keep their
        // own arrow-key nudging; this only fires when no node is focused.
        if (event.target !== event.currentTarget) return;
        const step = event.shiftKey ? 240 : 80;
        const moves: Record<string, [number, number]> = {
          ArrowLeft: [-step, 0],
          ArrowRight: [step, 0],
          ArrowUp: [0, -step],
          ArrowDown: [0, step],
        };
        const move = moves[event.key];
        if (!move) return;
        event.preventDefault();
        const el = event.currentTarget.querySelector<HTMLElement>('.st-canvas') ?? event.currentTarget;
        el.scrollBy({ left: move[0], top: move[1] });
      }}
    >
      <div className="st-canvas-origin mono" aria-hidden="true">
        ORIGIN 000/000 · NODES {String(stages.length).padStart(2, '0')} · WIRES{' '}
        {String(transitions.length).padStart(2, '0')}
      </div>

      <div className="st-world" style={{ width: size.width * zoom, height: size.height * zoom }}>
        <div
          className="st-plane"
          style={{ width: size.width, height: size.height, transform: `scale(${zoom})` }}
        >
          <svg
            className="st-edges"
            width={size.width}
            height={size.height}
            viewBox={`0 0 ${size.width} ${size.height}`}
            aria-hidden="true"
          >
            <defs>
              <marker id="st-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto">
                <path d="M0,0 L8,4 L0,8 Z" className="st-arrow-head" />
              </marker>
            </defs>
            {edges.map(({ transition, d, midX, midY, selected }) => (
              <g key={transition.id} className="st-edge-group" data-selected={selected}>
                <path
                  d={d}
                  className="st-edge-hit"
                  onClick={() => onSelectTransition(transition.id)}
                >
                  <title>{`${markerFor(transition.id)} · ${transition.command}`}</title>
                </path>
                <path d={d} className="st-edge" markerEnd="url(#st-arrow)" />
                <foreignObject
                  x={midX - 15}
                  y={midY - 22}
                  width={30}
                  height={14}
                  className="st-edge-tagbox"
                >
                  <div className="st-edge-tag">{markerFor(transition.id)}</div>
                </foreignObject>
              </g>
            ))}
          </svg>

          {stages.map((stage) => {
            const point = positions[stage.id] ?? { x: PAD, y: PAD };
            const active = selection?.kind === 'stage' && selection.id === stage.id;
            const issue = issuesByStage[stage.id];
            return (
              <button
                key={stage.id}
                type="button"
                className="st-node"
                data-selected={active}
                data-issue={issue ?? 'none'}
                data-link={linkFrom ? 'true' : 'false'}
                data-link-source={linkFrom === stage.id}
                style={{ left: point.x, top: point.y, width: NODE_W, height: NODE_H }}
                onPointerDown={(event) => startDrag(event, stage)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onClick={() => (linkFrom ? onSelectStage(stage.id) : undefined)}
                onKeyDown={(event) => moveWithKeys(event, stage)}
                aria-label={`Stage ${stage.label}, phase ${stage.phase}, ${stage.requiredAuthority}`}
                aria-pressed={active}
              >
                <span className="st-node-top">
                  <span>PH.{String(stage.phase).padStart(2, '0')}</span>
                  <span className="st-node-id">{stage.id}</span>
                  {issue ? (
                    <span className="st-node-flag" data-severity={issue}>
                      {issue === 'error' ? 'ERR' : 'WARN'}
                    </span>
                  ) : null}
                </span>
                <span className="st-node-label">{stage.label}</span>
                <span className="st-node-auth mono">{stage.requiredAuthority}</span>
                <span className="st-node-meta">
                  <span>EVID {stage.minEvidenceArtifacts}</span>
                  <span>SLA {stage.slaHours}H</span>
                  <span data-on={stage.enforceSeparationOfDuties}>SOD</span>
                  <span data-on={stage.reopenable}>REOPEN</span>
                </span>
                <span className="st-port st-port-in" aria-hidden="true" />
                <span className="st-port st-port-out" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
