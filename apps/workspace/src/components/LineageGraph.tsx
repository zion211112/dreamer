import React, { useMemo } from 'react';
import type { Institution, LineageEdge, LineageNode } from '../../shared/types';

interface Props {
  nodes: LineageNode[];
  edges: LineageEdge[];
  institutions: Institution[];
  selectedNodeId: string | null;
  onSelectNode: (node: LineageNode) => void;
}

const COL_LABELS = [
  '01 INTENT',
  '02 DECISION',
  '03 UNDERTAKING',
  '04 COMMITMENT',
  '05 ACTIVITY',
  '06 ASSURANCE',
  '07 VALUE & MEMORY',
];

const NODE_W = 166;
const NODE_H = 66;
const COL_GAP = 36;
const ROW_GAP = 26;
const PAD_X = 24;
const PAD_Y = 48;

export function LineageGraph({
  nodes,
  edges,
  institutions,
  selectedNodeId,
  onSelectNode,
}: Props) {
  const instMap = useMemo(
    () => new Map(institutions.map((i) => [i.id, i])),
    [institutions]
  );

  const positions = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    for (const n of nodes) {
      const x = PAD_X + n.column * (NODE_W + COL_GAP);
      const y = PAD_Y + n.row * (NODE_H + ROW_GAP);
      map.set(n.id, { x, y });
    }
    return map;
  }, [nodes]);

  const maxCol = Math.max(6, ...nodes.map((n) => n.column));
  const maxRow = Math.max(2, ...nodes.map((n) => n.row));
  const svgWidth = PAD_X * 2 + (maxCol + 1) * NODE_W + maxCol * COL_GAP;
  const svgHeight = PAD_Y + (maxRow + 1) * NODE_H + maxRow * ROW_GAP + 44;

  // Group custody halos by institution where multiple nodes share proximity or distinct sovereignty
  const custodyHalos = useMemo(() => {
    const groups = new Map<string, LineageNode[]>();
    for (const n of nodes) {
      if (!groups.has(n.institutionId)) groups.set(n.institutionId, []);
      groups.get(n.institutionId)!.push(n);
    }
    return Array.from(groups.entries()).map(([instId, list]) => {
      const inst = instMap.get(instId);
      return { instId, code: inst?.code ?? instId, accentRole: inst?.accentRole ?? 'institution', count: list.length };
    });
  }, [nodes, instMap]);

  const strokeForTone = (tone: LineageNode['epistemicColor']) => {
    switch (tone) {
      case 'authority': return 'var(--ep-authority)';
      case 'verified': return 'var(--ep-verified)';
      case 'contested': return 'var(--ep-contested)';
      case 'breach': return 'var(--ep-breach)';
      case 'federated': return 'var(--ep-federated)';
      default: return 'var(--border-strong)';
    }
  };

  const fillTintForTone = (tone: LineageNode['epistemicColor']) => {
    switch (tone) {
      case 'authority': return 'var(--ep-authority-bg)';
      case 'verified': return 'var(--ep-verified-bg)';
      case 'contested': return 'var(--ep-contested-bg)';
      case 'breach': return 'var(--ep-breach-bg)';
      case 'federated': return 'var(--ep-federated-bg)';
      default: return 'var(--bg-surface)';
    }
  };

  return (
    <div className="lineage-container">
      <div
        style={{
          padding: '10px 16px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
          background: 'transparent',
        }}
      >
        <span className="section-head-title">
          CAUSAL LINEAGE &amp; SOVEREIGN CUSTODY GRAPH · CLICK ANY NODE
        </span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {custodyHalos.map((h) => (
            <span
              key={h.instId}
              className={`ep-pill ${
                h.accentRole === 'federated'
                  ? 'federated'
                  : h.accentRole === 'verifier'
                  ? 'verified'
                  : 'authority'
              }`}
              style={{ borderStyle: 'dashed' }}
            >
              {h.code} ({h.count})
            </span>
          ))}
        </div>
      </div>

      <svg
        width={svgWidth}
        height={svgHeight}
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        style={{ display: 'block', minWidth: svgWidth }}
      >
        <defs>
          <pattern id="draft-grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="0.65" fill="var(--border-strong)" opacity="0.55" />
          </pattern>
          <marker id="arrow-normal" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
            <path d="M0,0.5 L6,3.5 L0,6.5" fill="none" stroke="var(--ink-tertiary)" strokeWidth="1.15" />
          </marker>
          <marker id="arrow-contested" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
            <path d="M0,0.5 L6,3.5 L0,6.5" fill="none" stroke="var(--ep-breach)" strokeWidth="1.25" />
          </marker>
        </defs>
        <rect x="0" y="0" width={svgWidth} height={svgHeight} fill="url(#draft-grid)" />

        {/* Subtle vertical column tracks & headers */}
        {COL_LABELS.map((lbl, idx) => {
          const x = PAD_X + idx * (NODE_W + COL_GAP);
          return (
            <g key={lbl}>
              <line
                x1={x}
                y1={28}
                x2={x}
                y2={svgHeight - 12}
                stroke="var(--border-subtle)"
                strokeWidth="1"
                strokeDasharray="2 3"
              />
              <text
                x={x + 2}
                y={22}
                fill="var(--ink-tertiary)"
                fontFamily="var(--font-mono)"
                fontSize="9.5"
                fontWeight="600"
                letterSpacing="0.08em"
              >
                {lbl}
              </text>
            </g>
          );
        })}

        {/* Curved causal edges */}
        {edges.map((e) => {
          const p1 = positions.get(e.from);
          const p2 = positions.get(e.to);
          if (!p1 || !p2) return null;
          const x1 = p1.x + NODE_W;
          const y1 = p1.y + NODE_H / 2;
          const x2 = p2.x;
          const y2 = p2.y + NODE_H / 2;
          const mx = (x1 + x2) / 2;
          const path = `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
          return (
            <g key={e.id}>
              <path
                d={path}
                fill="none"
                stroke={e.contested ? 'var(--ep-breach)' : 'var(--ink-tertiary)'}
                strokeWidth={e.contested ? 1.5 : 1.15}
                strokeDasharray={e.contested ? '4 3' : undefined}
                markerEnd={e.contested ? 'url(#arrow-contested)' : 'url(#arrow-normal)'}
              />
            </g>
          );
        })}

        {/* Interactive Nodes with Sovereign Custody Halo */}
        {nodes.map((n) => {
          const pos = positions.get(n.id);
          if (!pos) return null;
          const isSelected = selectedNodeId === n.id;
          const inst = instMap.get(n.institutionId);
          const stroke = strokeForTone(n.epistemicColor);
          const isExternal = inst?.accentRole === 'federated' || inst?.accentRole === 'verifier';

          return (
            <g
              key={n.id}
              transform={`translate(${pos.x}, ${pos.y})`}
              onClick={() => onSelectNode(n)}
              style={{ cursor: 'pointer' }}
            >
              {/* Sovereign Institutional Custody Halo */}
              <rect
                x={-4}
                y={-4}
                width={NODE_W + 8}
                height={NODE_H + 8}
                rx={4}
                fill="none"
                stroke={isExternal ? 'var(--ep-federated)' : 'var(--ep-authority)'}
                strokeOpacity={isSelected ? 0.9 : 0.32}
                strokeWidth={isSelected ? 1.6 : 1}
                strokeDasharray={isExternal ? '3 2' : undefined}
              />

              {/* Main architectural node card */}
              <rect
                x={0}
                y={0}
                width={NODE_W}
                height={NODE_H}
                rx={2}
                fill="var(--bg-elevated)"
                stroke={isSelected ? stroke : 'var(--border-strong)'}
                strokeWidth={isSelected ? 1.6 : 1}
              />

              {/* Left epistemic bar */}
              <rect x={0} y={0} width={3.5} height={NODE_H} fill={stroke} />

              {/* Top metadata strip */}
              <rect
                x={3.5}
                y={0}
                width={NODE_W - 3.5}
                height={19}
                fill={fillTintForTone(n.epistemicColor)}
              />
              <text
                x={9}
                y={13}
                fill={stroke}
                fontFamily="var(--font-mono)"
                fontSize="9"
                fontWeight="600"
              >
                {n.code}
              </text>
              <text
                x={NODE_W - 6}
                y={13}
                textAnchor="end"
                fill="var(--ink-tertiary)"
                fontFamily="var(--font-mono)"
                fontSize="8.5"
              >
                {inst?.code ?? ''}
              </text>

              {/* Node title */}
              <text
                x={9}
                y={35}
                fill="var(--ink-primary)"
                fontFamily="var(--font-sans)"
                fontSize="10.5"
                fontWeight="500"
              >
                {n.label.length > 24 ? n.label.slice(0, 24) + '…' : n.label}
              </text>

              {/* Status tag */}
              <text
                x={9}
                y={54}
                fill="var(--ink-secondary)"
                fontFamily="var(--font-mono)"
                fontSize="8.5"
              >
                {n.statusTag.toUpperCase().slice(0, 26)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
