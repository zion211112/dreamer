import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type ActiveContext, type OrganisationContext } from '../api';

/**
 * Institutional context (B23): where a person is acting from, and why they may.
 *
 * A signed-in person is not the same thing as the organisation they act for. The
 * workspace used to leave that distinction invisible, so a record written "for the
 * group" was indistinguishable from one written as an individual. This strip is the
 * visible half; the mandate it shows is resolved on the server and cannot be set
 * from here.
 *
 * It stays quiet on purpose: the office is a fact about the work, not a badge,
 * and a group with one member does not need a chronicle of authority.
 */
export interface ContextStripProps {
  onContextChange?: (context: ActiveContext) => void;
}

export function ContextStrip({ onContextChange }: ContextStripProps) {
  const [contexts, setContexts] = useState<OrganisationContext[]>([]);
  const [active, setActive] = useState<ActiveContext>({ kind: 'personal' });
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.contexts();
      setContexts(res.contexts);
      setError(null);
    } catch {
      /* The strip is an adornment on a working page: stay silent if it cannot load. */
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const choose = async (organisationId: string | null) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.switchContext(organisationId);
      setActive(res.context);
      onContextChange?.(res.context);
      setOpen(false);
    } catch (err) {
      // A refusal here is ordinary: the person simply holds no live mandate.
      setError(err instanceof Error ? err.message : 'That context is not available.');
    } finally {
      setBusy(false);
    }
  };

  const label = useMemo(() => {
    if (active.kind !== 'organisation') return 'Acting as yourself';
    const role = active.mandate?.role?.replace(/_/g, ' ') ?? 'member';
    return `Acting for ${active.organisationName ?? 'this organisation'} · ${role}`;
  }, [active]);

  // Someone who belongs to nothing gets nothing: an empty switcher is noise.
  if (contexts.length === 0 && active.kind === 'personal') return null;

  const activeId = active.kind === 'organisation' ? active.organisationId ?? null : null;

  return (
    <div className="ctx-root" ref={rootRef}>
      <button
        type="button"
        className={`ctx-trigger${active.kind === 'organisation' ? ' is-practice' : ''}`}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((v) => !v)}
        title="Change the authority your next action carries"
      >
        <span className="ctx-dot" aria-hidden="true" />
        <span className="ctx-label">{label}</span>
        <span className="ctx-caret" aria-hidden="true">
          {open ? '▾' : '▸'}
        </span>
      </button>

      {open && (
        <div className="ctx-menu" role="listbox" aria-label="Acting context">
          <p className="ctx-menu-title">Act from</p>
          <button
            type="button"
            role="option"
            aria-selected={activeId === null}
            className={`ctx-option${activeId === null ? ' is-active' : ''}`}
            disabled={busy}
            onClick={() => void choose(null)}
          >
            <span className="ctx-option-name">Yourself</span>
            <span className="ctx-option-meta">Personal · no organisation authority</span>
          </button>
          {contexts.map((context) => (
            <button
              key={context.organisationId}
              type="button"
              role="option"
              aria-selected={activeId === context.organisationId}
              className={`ctx-option${activeId === context.organisationId ? ' is-active' : ''}`}
              disabled={busy}
              onClick={() => void choose(context.organisationId)}
            >
              <span className="ctx-option-name">{context.organisationName}</span>
              <span className="ctx-option-meta">
                {context.role.replace(/_/g, ' ')}
                {context.expiresAt ? ' · term ends ' + new Date(context.expiresAt).toLocaleDateString() : ' · open term'}
              </span>
            </button>
          ))}
          {error && <p className="ctx-error" role="alert">{error}</p>}
          <p className="ctx-menu-foot">
            Authority is the mandate you hold. Signing in is not the same as acting for the group.
          </p>
        </div>
      )}
    </div>
  );
}