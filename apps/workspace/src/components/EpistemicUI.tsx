import React from 'react';
import { Lock, Globe, Shield, Users, Fingerprint } from 'lucide-react';
import type {
  AssuranceState,
  ExecutionState,
  LifecycleState,
  ObligationState,
  VisibilityScope,
} from '../../shared/types';

export type EpistemicTone = 'authority' | 'verified' | 'contested' | 'breach' | 'federated' | 'neutral';

export function TectonicMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.25" y="2.25" width="19.5" height="19.5" stroke="currentColor" strokeWidth="1.25" />
      <line x1="2.25" y1="9.25" x2="21.75" y2="9.25" stroke="currentColor" strokeWidth="1.1" />
      <line x1="9.25" y1="9.25" x2="9.25" y2="21.75" stroke="currentColor" strokeWidth="1.1" />
      <rect x="13.25" y="13.25" width="5.25" height="5.25" fill="var(--ep-authority)" />
      <circle cx="5.75" cy="5.75" r="1.2" fill="currentColor" />
    </svg>
  );
}

export function toneForState(state: string): EpistemicTone {
  switch (state) {
    case 'independently_verified':
    case 'fulfilled':
    case 'delivered':
    case 'accepted':
    case 'operational':
    case 'published':
      return 'verified';
    case 'contested':
    case 'partial':
    case 'challenged':
    case 'pending':
    case 'corroborated':
    case 'degraded':
    case 'draft':
    case 'mobilising':
      return 'contested';
    case 'breached':
    case 'obstructed':
    case 'rejected':
    case 'revoked':
    case 'conflict':
    case 'reopened':
      return 'breach';
    case 'active':
    case 'bound':
    case 'in_progress':
    case 'submitted':
      return 'authority';
    case 'proposed':
    case 'under_repair':
      return 'federated';
    default:
      return 'neutral';
  }
}

export function EpistemicPill({
  label,
  tone,
  dot = true,
}: {
  label: string;
  tone?: EpistemicTone;
  dot?: boolean;
}) {
  const resolved = tone ?? toneForState(label);
  return (
    <span className={`ep-pill ${resolved}`}>
      {dot && <span className="ep-dot" />}
      {label.replace(/_/g, ' ')}
    </span>
  );
}

/**
 * Whisper-lean 4-pip epistemic signature for recursive navigator lists.
 * Encodes Lifecycle · Obligation · Execution · Assurance in 4 precision mineral squares.
 */
export function FourAxisPips({
  lifecycle,
  obligation,
  execution,
  assurance,
}: {
  lifecycle: LifecycleState;
  obligation: ObligationState;
  execution: ExecutionState;
  assurance: AssuranceState;
}) {
  return (
    <span
      className="four-axis-pips"
      title={`L: ${lifecycle} · O: ${obligation} · E: ${execution} · A: ${assurance}`}
      aria-label={`Lifecycle ${lifecycle}, Obligation ${obligation}, Execution ${execution}, Assurance ${assurance}`}
    >
      <span className={`ep-pip ${toneForState(lifecycle)}`} />
      <span className={`ep-pip ${toneForState(obligation)}`} />
      <span className={`ep-pip ${toneForState(execution)}`} />
      <span className={`ep-pip ${toneForState(assurance)}`} />
    </span>
  );
}

export function FourAxisStrip({
  lifecycle,
  obligation,
  execution,
  assurance,
  compact = false,
}: {
  lifecycle: LifecycleState;
  obligation: ObligationState;
  execution: ExecutionState;
  assurance: AssuranceState;
  compact?: boolean;
}) {
  const abbr = (s: string) => {
    const map: Record<string, string> = {
      independently_verified: 'VERIFIED',
      unverified: 'UNVER',
      corroborated: 'CORROB',
      contested: 'CONTESTED',
      in_progress: 'EXEC',
      unscheduled: 'UNSCHED',
      mobilising: 'MOBIL',
      obstructed: 'OBSTR',
      delivered: 'DELIV',
      reopened: 'REOPEN',
      proposed: 'PROP',
      bound: 'BOUND',
      partial: 'PARTIAL',
      fulfilled: 'FULFILL',
      breached: 'BREACH',
      discharged: 'DISCH',
      active: 'ACTIVE',
      submitted: 'SUBM',
      draft: 'DRAFT',
      archived: 'ARCH',
    };
    return compact ? map[s] ?? s.slice(0, 6).toUpperCase() : s.replace(/_/g, ' ').toUpperCase();
  };

  return (
    <span
      className="four-axis-bar"
      title={`Lifecycle: ${lifecycle} | Obligation: ${obligation} | Execution: ${execution} | Assurance: ${assurance}`}
    >
      <span className="axis-cell">
        <span className="axis-key">L</span>
        <span className={`axis-val ${toneForState(lifecycle)}`}>{abbr(lifecycle)}</span>
      </span>
      <span className="axis-cell">
        <span className="axis-key">O</span>
        <span className={`axis-val ${toneForState(obligation)}`}>{abbr(obligation)}</span>
      </span>
      <span className="axis-cell">
        <span className="axis-key">E</span>
        <span className={`axis-val ${toneForState(execution)}`}>{abbr(execution)}</span>
      </span>
      <span className="axis-cell">
        <span className="axis-key">A</span>
        <span className={`axis-val ${toneForState(assurance)}`}>{abbr(assurance)}</span>
      </span>
    </span>
  );
}

export function ScopeBadge({ scope }: { scope: VisibilityScope }) {
  const meta: Record<VisibilityScope, { label: string; tone: EpistemicTone; Icon: any }> = {
    institutional_private: { label: 'INST. PRIVATE', tone: 'breach', Icon: Lock },
    bilateral: { label: 'BILATERAL', tone: 'federated', Icon: Shield },
    undertaking_scoped: { label: 'UNDERTAKING', tone: 'authority', Icon: Users },
    public_commons: { label: 'COMMONS', tone: 'verified', Icon: Globe },
  };
  const m = meta[scope] ?? meta.undertaking_scoped;
  const Icon = m.Icon;
  return (
    <span className={`ep-pill ${m.tone}`}>
      <Icon size={9.5} />
      {m.label}
    </span>
  );
}

export function HashBadge({ hash, prefix = 'SHA256' }: { hash: string; prefix?: string }) {
  return (
    <span className="hash-chip" title={hash}>
      <Fingerprint size={9.5} />
      {prefix}:{hash.slice(0, 10)}
    </span>
  );
}

export function MonogramAvatar({
  monogram,
  tone = 'authority',
  size = 'md',
}: {
  monogram: string;
  tone?: EpistemicTone;
  size?: 'sm' | 'md';
}) {
  return <span className={`avatar ${tone} ${size === 'sm' ? 'avatar-sm' : ''}`}>{monogram}</span>;
}

export function formatKes(amount: number | null | undefined, redacted?: boolean): string {
  if (redacted) return 'REDACTED (PRIVATE)';
  if (amount == null) return '—';
  return `KES ${amount.toLocaleString('en-KE')}`;
}

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return iso.replace('T', ' ').slice(0, 16) + 'Z';
}
