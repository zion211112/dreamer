import { useId, type ReactNode } from 'react';
import { toneForState, type EpistemicTone } from '../components/EpistemicUI';
import { AlertTriangle, ArrowRight, ChevronRight, Search, X } from '../components/icons';

/* ==========================================================================
   Form vocabulary. The workspace writes in sentences, so its forms ask for
   sentences: a quiet question, a plain-language hint, the control, and a
   footer that says what the write will do before it is done. Nothing here
   is a new surface — the same hairline, the same two faces, the same ink.
   ========================================================================== */

/**
 * One question in a plain-language form. The label is a sentence rather than
 * a field name; the hint says what a good answer looks like; "optional" is
 * stated rather than implied. The label wraps the control, so the whole
 * question is the click target and the accessible name.
 */
export function FieldFrame({
  label,
  hint,
  optional,
  children,
}: {
  label: string;
  hint?: string;
  optional?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="op-field">
      <span className="op-field-q">
        {label}
        {optional ? <span className="op-field-optional">Optional</span> : null}
      </span>
      {children}
      {hint ? <span className="op-field-hint">{hint}</span> : null}
    </label>
  );
}

/**
 * The footnote under a long field: how far the answer is toward the length
 * the form asks for, counted, so the reader is never guessing.
 */
export function FieldMeter({
  value,
  min,
  unit = 'characters',
}: {
  value: string;
  min: number;
  unit?: string;
}) {
  const length = value.trim().length;
  const remaining = Math.max(0, min - length);
  return (
    <span className="op-field-meter" data-met={remaining === 0 ? 'true' : 'false'} aria-live="polite">
      {remaining === 0 ? 'Long enough to record' : remaining + ' more ' + unit + ' to go'}
    </span>
  );
}

/* ==========================================================================
   The small vocabulary every Operate surface shares. Nothing here is a card:
   a surface is a heading, a sentence, and then rules between rows.
   ========================================================================== */

export function Surface({
  eyebrow,
  title,
  lead,
  aside,
  wide,
  children,
}: {
  eyebrow: ReactNode;
  title: string;
  lead?: ReactNode;
  aside?: ReactNode;
  /** Configuration surfaces carry tables and rails; they take the wider column. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="op" data-width={wide ? 'wide' : undefined}>
      <header className="op-head">
        <div className="op-head-kicker">
          <p className="op-eyebrow">{eyebrow}</p>
          {aside ? <div className="op-head-aside">{aside}</div> : null}
        </div>
        <h1 className="op-title">{title}</h1>
        {lead ? <p className="op-lead">{lead}</p> : null}
      </header>
      {children}
    </div>
  );
}

/** Three numbers, separated by hairlines. No boxes, no sparklines. */
export function Stats({
  items,
}: {
  items: { label: string; value: ReactNode; hint?: string; tone?: 'critical' | 'attention' | 'info' | 'neutral' }[];
}) {
  return (
    <div className="op-stats">
      {items.map((item) => (
        <div className="op-stat" data-tone={item.tone ?? 'neutral'} key={item.label}>
          <span className="op-stat-value">{item.value}</span>
          <span className="op-stat-label">{item.label}</span>
          {item.hint ? <span className="op-stat-hint">{item.hint}</span> : null}
        </div>
      ))}
    </div>
  );
}

export function Section({
  title,
  meta,
  action,
  children,
}: {
  title: string;
  meta?: ReactNode;
  /** A small action that belongs to the section as a whole, e.g. Export. */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="op-section">
      <div className="op-section-head">
        <h2 className="op-section-title">{title}</h2>
        {meta || action ? (
          <div className="op-section-tail">
            {meta ? <span className="op-section-meta">{meta}</span> : null}
            {action}
          </div>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export function Chip({
  state,
  label,
  tone,
  plain,
}: {
  state?: string;
  label?: string;
  tone?: EpistemicTone;
  plain?: boolean;
}) {
  const resolved = tone ?? (state ? toneForState(state) : 'neutral');
  const text = label ?? (state ? state.replace(/_/g, ' ') : '');
  return (
    <span className="op-chip" data-tone={resolved} data-plain={plain ? 'true' : undefined}>
      {text}
    </span>
  );
}

export function Row({
  severity,
  title,
  note,
  meta,
  action = 'Open',
  onClick,
}: {
  severity?: 'critical' | 'attention' | 'info';
  title: string;
  note?: string;
  meta?: ReactNode;
  action?: string;
  onClick: () => void;
}) {
  const marker = severity === 'critical' ? 'Critical' : severity === 'attention' ? 'Attention' : 'Context';
  return (
    <button className="op-row" data-severity={severity ?? 'info'} type="button" onClick={onClick}>
      <span className="op-row-marker">
        <span className="op-dot" aria-hidden="true" />
        {marker}
      </span>
      <span className="op-row-body">
        <span className="op-row-title">{title}</span>
        {note ? <span className="op-row-note">{note}</span> : null}
        {meta ? <span className="op-row-meta">{meta}</span> : null}
      </span>
      <span className="op-row-action">
        {action}
        <ChevronRight size={12} aria-hidden="true" />
      </span>
    </button>
  );
}

export function Empty({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="op-empty">
      <p className="op-empty-title">{title}</p>
      {hint ? <p className="op-empty-hint">{hint}</p> : null}
      {action ? <div className="op-actions" style={{ justifyContent: 'center' }}>{action}</div> : null}
    </div>
  );
}

export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div className="op-skeleton" aria-hidden="true">
      {Array.from({ length: rows }).map((_, index) => (
        <div className="op-skeleton-line" key={index} />
      ))}
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="op-error" role="alert">
      <span style={{ display: 'inline-flex', gap: 8, alignItems: 'baseline' }}>
        <AlertTriangle size={14} aria-hidden="true" />
        {message}
      </span>
      {onRetry ? (
        <button className="op-btn" data-variant="quiet" type="button" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function Flash({ message, tone }: { message: string; tone?: 'ok' | 'error' }) {
  return (
    <p className="op-flash" data-tone={tone === 'error' ? 'error' : undefined} role="status">
      {message}
    </p>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <div className="op-segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          className="op-seg"
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function SearchField({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  label: string;
}) {
  const id = useId();
  return (
    <div className="op-search">
      <Search size={13} aria-hidden="true" />
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) {
            event.preventDefault();
            onChange('');
          }
        }}
      />
      {value ? (
        <button
          type="button"
          className="op-search-clear"
          onClick={() => onChange('')}
          aria-label="Clear search"
        >
          <X size={12} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

export function Tabs<T extends string>({
  label,
  value,
  tabs,
  onChange,
  panelId,
}: {
  label: string;
  value: T;
  tabs: { value: T; label: string; count?: number }[];
  onChange: (next: T) => void;
  panelId?: string;
}) {
  const base = useId();

  // Selection and focus travel together: a roving tab stop that stays behind on
  // the tab the reader just left strands them two presses from where they are.
  function select(next: { value: T } | undefined) {
    if (!next) return;
    onChange(next.value);
    document.getElementById(base + '-tab-' + next.value)?.focus();
  }

  function step(delta: number) {
    const index = tabs.findIndex((tab) => tab.value === value);
    select(tabs[(index + delta + tabs.length) % tabs.length]);
  }

  return (
    <div className="op-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => {
        const selected = tab.value === value;
        return (
          <button
            key={tab.value}
            id={base + '-tab-' + tab.value}
            className="op-tab"
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={panelId}
            tabIndex={selected ? 0 : -1}
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight') {
                event.preventDefault();
                step(1);
              } else if (event.key === 'ArrowLeft') {
                event.preventDefault();
                step(-1);
              } else if (event.key === 'Home') {
                event.preventDefault();
                select(tabs[0]);
              } else if (event.key === 'End') {
                event.preventDefault();
                select(tabs[tabs.length - 1]);
              }
            }}
            onClick={() => onChange(tab.value)}
          >
            {tab.label}
            {typeof tab.count === 'number' ? <span className="op-tab-count">{tab.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function ActionLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button className="op-btn" data-variant="quiet" type="button" onClick={onClick}>
      {children}
      <ArrowRight size={12} aria-hidden="true" />
    </button>
  );
}

/* ---------- formatting ---------- */

const KES = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 0 });

export function money(amount: number | null | undefined, redacted?: boolean): string {
  if (redacted) return 'Withheld';
  if (amount === null || amount === undefined) return '—';
  return 'KSh ' + KES.format(amount);
}

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function clockTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

/** "in 14 days" / "9 days overdue" — the reader needs the distance, not the date. */
export function distanceTo(iso: string, now: Date = new Date()): string {
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return '—';
  const days = Math.round((target.getTime() - now.getTime()) / 86_400_000);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  if (days > 0) return 'in ' + days + ' days';
  return Math.abs(days) + ' days ago';
}

/** "Due in 13 days" / "Overdue 6 days" — a due date should not be phrased forward when it has passed. */
export function dueLabel(iso: string, now: Date = new Date()): string {
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return 'No due date';
  const days = Math.round((target.getTime() - now.getTime()) / 86_400_000);
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  if (days === -1) return 'Overdue 1 day';
  if (days > 0) return 'Due in ' + days + ' days';
  return 'Overdue ' + Math.abs(days) + ' days';
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}
