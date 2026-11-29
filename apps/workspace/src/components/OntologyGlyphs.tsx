import React, { useState } from 'react';
import {
  Activity,
  BookOpen,
  Briefcase,
  Building2,
  Coins,
  Compass,
  FileCheck2,
  Fingerprint,
  GitBranch,
  Handshake,
  type LucideIcon,
  Maximize2,
  Minus,
  Plus,
  Scale,
  ShieldAlert,
  Users,
  Wrench,
} from 'lucide-react';

export type EmblemKind =
  | 'undertaking'
  | 'intention'
  | 'decision'
  | 'commitment'
  | 'activity'
  | 'resource'
  | 'claim'
  | 'value'
  | 'knowledge'
  | 'workflow'
  | 'institution'
  | 'actor'
  | 'credential'
  | 'exception';

interface EmblemSpec {
  bg: string;
  fg: string;
  swatch: string;
  Icon: LucideIcon;
}

/**
 * Deterministic mineral-glaze semantic palette for ontological primitives.
 * Calibrated for high legibility across both Daylight Mineral and Precision Slate.
 */
export const EMBLEM_SPECS: Record<EmblemKind, EmblemSpec> = {
  undertaking: { bg: '#1B496F', fg: '#FCFBF8', swatch: '#1B496F', Icon: Briefcase },
  intention:   { bg: '#9A6316', fg: '#FCFBF8', swatch: '#9A6316', Icon: Compass },
  decision:    { bg: '#3E4C73', fg: '#FCFBF8', swatch: '#3E4C73', Icon: Scale },
  commitment:  { bg: '#A64B38', fg: '#FCFBF8', swatch: '#A64B38', Icon: Handshake },
  activity:    { bg: '#2C6B74', fg: '#FCFBF8', swatch: '#2C6B74', Icon: Activity },
  resource:    { bg: '#684C3A', fg: '#FCFBF8', swatch: '#684C3A', Icon: Wrench },
  claim:       { bg: '#1D5F4A', fg: '#FCFBF8', swatch: '#1D5F4A', Icon: FileCheck2 },
  value:       { bg: '#4E6B48', fg: '#FCFBF8', swatch: '#4E6B48', Icon: Coins },
  knowledge:   { bg: '#5B4B73', fg: '#FCFBF8', swatch: '#5B4B73', Icon: BookOpen },
  workflow:    { bg: '#385468', fg: '#FCFBF8', swatch: '#385468', Icon: GitBranch },
  institution: { bg: '#4F5A62', fg: '#FCFBF8', swatch: '#4F5A62', Icon: Building2 },
  actor:       { bg: '#6A5B4B', fg: '#FCFBF8', swatch: '#6A5B4B', Icon: Users },
  credential:  { bg: '#235B52', fg: '#FCFBF8', swatch: '#235B52', Icon: Fingerprint },
  exception:   { bg: '#992A2B', fg: '#FCFBF8', swatch: '#992A2B', Icon: ShieldAlert },
};

export function EntityEmblem({
  kind,
  size = 26,
}: {
  kind: EmblemKind;
  size?: number;
}) {
  const spec = EMBLEM_SPECS[kind] ?? EMBLEM_SPECS.undertaking;
  const Icon = spec.Icon;
  const iconSize = Math.round(size * 0.56);
  return (
    <span
      className="entity-emblem"
      style={{
        width: size,
        height: size,
        background: spec.bg,
        color: spec.fg,
      }}
      aria-hidden="true"
    >
      <Icon size={iconSize} strokeWidth={1.85} />
    </span>
  );
}

/**
 * Deterministic 2x2 composite mosaic reflecting a domain constellation's constituent primitives.
 */
export function DomainMosaic({
  kinds,
  size = 16,
}: {
  kinds: EmblemKind[];
  size?: number;
}) {
  const padded: EmblemKind[] = [
    kinds[0] ?? 'undertaking',
    kinds[1] ?? 'decision',
    kinds[2] ?? 'claim',
    kinds[3] ?? 'resource',
  ];
  const gap = size >= 22 ? 2 : 1.5;
  return (
    <span
      className="domain-mosaic"
      style={{
        width: size,
        height: size,
        gap,
      }}
      aria-hidden="true"
    >
      {padded.map((k, idx) => (
        <span
          key={`${k}-${idx}`}
          className="mosaic-tile"
          style={{ background: EMBLEM_SPECS[k]?.swatch ?? '#5A5850' }}
        />
      ))}
    </span>
  );
}

/* ---------- Embedded Live Mini-Ontology Graph with Working Camera Controls ---------- */

export interface MiniGraphNode {
  id: string;
  label: string;
  kind: EmblemKind;
  x: number;
  y: number;
}

export interface MiniGraphEdge {
  from: string;
  to: string;
  cardinality: string;
  contested?: boolean;
}

export function MiniConstellationGraph({
  nodes,
  edges,
  onClickCanvas,
}: {
  nodes: MiniGraphNode[];
  edges: MiniGraphEdge[];
  onClickCanvas?: () => void;
}) {
  const [zoom, setZoom] = useState(1);

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const baseW = 340;
  const baseH = 152;
  const viewW = baseW / zoom;
  const viewH = baseH / zoom;
  const viewX = (baseW - viewW) / 2;
  const viewY = (baseH - viewH) / 2;

  return (
    <div className="mini-graph-stage">
      <svg
        width="100%"
        height="100%"
        viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
        className="mini-graph-svg"
        onClick={onClickCanvas}
      >
        <defs>
          <pattern id="mini-dot-grid" width="14" height="14" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="0.65" fill="var(--border-strong)" opacity="0.55" />
          </pattern>
        </defs>
        <rect x={viewX - 100} y={viewY - 100} width={viewW + 200} height={viewH + 200} fill="url(#mini-dot-grid)" />

        {/* Edges + Cardinality Capsules */}
        {edges.map((e, i) => {
          const a = nodeMap.get(e.from);
          const b = nodeMap.get(e.to);
          if (!a || !b) return null;
          const x1 = a.x;
          const y1 = a.y;
          const x2 = b.x;
          const y2 = b.y;
          const midX = (x1 + x2) / 2;
          const midY = (y1 + y2) / 2;
          const d = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;

          return (
            <g key={`${e.from}-${e.to}-${i}`}>
              <path
                d={d}
                fill="none"
                stroke={e.contested ? 'var(--ep-breach)' : 'var(--border-strong)'}
                strokeWidth={1.15}
                strokeDasharray={e.contested ? '3 2.5' : undefined}
              />
              <g transform={`translate(${midX - 14}, ${midY - 8})`}>
                <rect
                  width={28}
                  height={15}
                  rx={7.5}
                  fill="var(--bg-surface)"
                  stroke={e.contested ? 'var(--ep-breach-border)' : 'var(--border-strong)'}
                  strokeWidth={0.85}
                />
                <text
                  x={14}
                  y={10.5}
                  textAnchor="middle"
                  fill={e.contested ? 'var(--ep-breach)' : 'var(--ink-secondary)'}
                  fontSize="7.8"
                  fontFamily="var(--font-mono)"
                  fontWeight="500"
                >
                  {e.cardinality}
                </text>
              </g>
            </g>
          );
        })}

        {/* Node Pills with Embedded Color Swatches */}
        {nodes.map((n) => {
          const spec = EMBLEM_SPECS[n.kind] ?? EMBLEM_SPECS.undertaking;
          const w = Math.max(76, Math.min(126, n.label.length * 5.6 + 26));
          const h = 22;
          return (
            <g key={n.id} transform={`translate(${n.x - w / 2}, ${n.y - h / 2})`}>
              <rect
                width={w}
                height={h}
                rx={3}
                fill="var(--bg-elevated)"
                stroke="var(--border-strong)"
                strokeWidth={0.9}
              />
              <rect x={4} y={4} width={14} height={14} rx={2} fill={spec.bg} />
              <circle cx={11} cy={11} r={2.3} fill={spec.fg} opacity={0.9} />
              <text
                x={22}
                y={13.5}
                fill="var(--ink-primary)"
                fontSize="8.3"
                fontFamily="var(--font-sans)"
                fontWeight="500"
              >
                {n.label.length > 17 ? `${n.label.slice(0, 16)}…` : n.label}
              </text>
            </g>
          );
        })}
      </svg>

      {/* Authentic Floating Miniature Camera Controls (+ / - / fit) */}
      <div
        className="mini-graph-controls"
        onClick={(e) => e.stopPropagation()}
        aria-label="Graph viewport controls"
      >
        <button
          className="mini-ctrl-btn"
          title="Zoom in"
          onClick={() => setZoom((z) => Math.min(1.65, Number((z + 0.2).toFixed(2))))}
        >
          <Plus size={11} />
        </button>
        <button
          className="mini-ctrl-btn"
          title="Zoom out"
          onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.2).toFixed(2))))}
        >
          <Minus size={11} />
        </button>
        <button
          className="mini-ctrl-btn"
          title="Fit graph"
          onClick={() => setZoom(1)}
        >
          <Maximize2 size={10} />
        </button>
      </div>
    </div>
  );
}
