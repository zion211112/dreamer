import { useState, useEffect, useRef } from 'react';
import type { BootstrapPayload } from '../../shared/types';
import { User, Gear, Moon, Sun, Lock, SignOut, Globe, Medal, Keyboard } from '@phosphor-icons/react';
import { api, type SbTToken } from '../api';
import '../styles/profile.css';

type Tab = 'account' | 'settings';
type ThemeChoice = 'light' | 'slate';
type TokenState = 'loading' | 'ready' | 'error';

interface ProfilePanelProps {
  data: BootstrapPayload | null;
  name: string;
  actorId: string;
  theme: ThemeChoice;
  onClose: () => void;
  onSetTheme: (theme: ThemeChoice) => void;
}

const TABS: { id: Tab; label: string; Icon: typeof User }[] = [
  { id: 'account', label: 'Account', Icon: User },
  { id: 'settings', label: 'Settings', Icon: Gear },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function humanLabel(value: string): string {
  return value.replace(/_/g, ' ');
}

function shortHash(hash: string): string {
  if (!hash) return '—';
  return hash.length > 16 ? `${hash.slice(0, 12)}…${hash.slice(-4)}` : hash;
}

const THEMES: { id: ThemeChoice; name: string; note: string }[] = [
  { id: 'light', name: 'Daylight mineral', note: 'Warm paper, dark ink. The default workspace theme.' },
  { id: 'slate', name: 'Dark instrument', note: 'Matte obsidian for long sessions.' },
];

export function ProfilePanel({
  data,
  name,
  actorId,
  theme,
  onClose,
  onSetTheme,
}: ProfilePanelProps) {
  const [tab, setTab] = useState<Tab>('account');
  const [sbts, setSbts] = useState<SbTToken[]>([]);
  const [tokenState, setTokenState] = useState<TokenState>('loading');
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    setTokenState('loading');
    api
      .sbts()
      .then((r) => {
        if (!alive) return;
        setSbts(r.tokens);
        setTokenState('ready');
      })
      .catch(() => {
        if (!alive) return;
        setSbts([]);
        setTokenState('error');
      });
    return () => {
      alive = false;
    };
  }, [actorId]);

  // Close on outside click. The rail trigger is ignored here because it toggles
  // the panel itself: closing on mousedown and letting the click reopen it
  // would make the avatar impossible to close the panel with.
  useEffect(() => {
    function handler(e: MouseEvent) {
      const target = e.target as Element | null;
      if (target?.closest?.('.profile-trigger')) return;
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose]);

  // Move focus into the panel on open, so Tab continues through its rows
  // instead of walking into the canvas behind it.
  useEffect(() => {
    const selected = panelRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    selected?.focus({ preventScroll: true });
  }, []);

  // Close on Escape, and keep Tab inside the panel while it is open.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
        document.querySelector<HTMLElement>('.profile-trigger')?.focus();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled])'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const actor = data?.currentActor ?? null;
  const institution = data?.currentInstitution ?? null;
  const actorName = name || actor?.name || 'Signed in as you';
  const initials = actorName
    ? actorName.split(' ').filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
    : actorId.slice(0, 2).toUpperCase();
  const permissions = actor?.permissions ?? [];
  const capabilities = actor?.capabilities ?? [];

  return (
    <div className="profile-panel" ref={panelRef} role="dialog" aria-label="Account and settings">
      {/* Identity column: who this record belongs to, plus the tab rail */}
      <div className="profile-rail">
        <div className="profile-rail-id">
          <span className="profile-plate" aria-hidden="true">{initials}</span>
          <div className="profile-rail-id-text">
            <p className="profile-name">{actorName}</p>
            <p className="profile-role">{actor?.role ?? 'No role recorded'}</p>
            <p className="profile-inst">{institution?.name ?? 'Demo workspace'}</p>
          </div>
        </div>

        <div className="profile-rail-tabs" role="tablist" aria-label="Account sections">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              id={`profile-tab-${id}`}
              role="tab"
              data-tab={id}
              aria-selected={tab === id}
              aria-controls="profile-tabpanel"
              tabIndex={tab === id ? 0 : -1}
              className={`profile-tab ${tab === id ? 'active' : ''}`}
              onClick={() => setTab(id)}
              onKeyDown={(e) => {
                const index = TABS.findIndex((t) => t.id === tab);
                const last = TABS.length - 1;
                const next =
                  e.key === 'ArrowDown' || e.key === 'ArrowRight'
                    ? TABS[(index + 1) % TABS.length]
                    : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
                      ? TABS[(index - 1 + TABS.length) % TABS.length]
                      : e.key === 'Home'
                        ? TABS[0]
                        : e.key === 'End'
                          ? TABS[last]
                          : undefined;
                if (!next) return;
                e.preventDefault();
                setTab(next.id);
                panelRef.current
                  ?.querySelector<HTMLElement>(`[role="tab"][data-tab="${next.id}"]`)
                  ?.focus();
              }}
            >
              <Icon size={15} weight={tab === id ? 'fill' : 'regular'} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="profile-rail-foot">
          <span className="profile-rail-foot-label">Actor record</span>
          <span className="profile-rail-foot-id mono" title={actorId}>{actorId || '—'}</span>
        </div>
      </div>

      {/* Record column */}
      <div className="profile-main">
        <header className="profile-head">
          <h2 className="profile-title">{tab === 'account' ? 'Account' : 'Settings'}</h2>
          <p className="profile-lede">
            {tab === 'account'
              ? 'The record this session holds for you, and the tokens minted to it.'
              : 'Appearance and keys for this browser.'}
          </p>
        </header>

        <div
          className="profile-body"
          id="profile-tabpanel"
          role="tabpanel"
          aria-labelledby={`profile-tab-${tab}`}
        >
          {tab === 'account' && (
            <>
              <section className="profile-block" aria-label="Identity">
                <dl className="profile-facts">
                  <div className="profile-fact">
                    <dt>Institution</dt>
                    <dd>
                      {institution?.name ?? 'Demo workspace'}
                      {institution && (
                        <span className="profile-fact-sub">
                          {humanLabel(institution.kind)} · {institution.code}
                        </span>
                      )}
                    </dd>
                  </div>
                  <div className="profile-fact">
                    <dt>Jurisdiction</dt>
                    <dd>{institution?.jurisdiction ?? '—'}</dd>
                  </div>
                  <div className="profile-fact">
                    <dt>Role</dt>
                    <dd>
                      {actor?.role ?? '—'}
                      {actor && <span className="profile-fact-sub">{humanLabel(actor.actorType)}</span>}
                    </dd>
                  </div>
                  <div className="profile-fact">
                    <dt>Actor record</dt>
                    <dd className="mono">{actorId || '—'}</dd>
                  </div>
                  <div className="profile-fact wide">
                    <dt>Institution public key fingerprint</dt>
                    <dd
                      className="mono"
                      title={institution?.publicKeyFingerprint ?? ''}
                    >
                      {institution?.publicKeyFingerprint
                        ? shortHash(institution.publicKeyFingerprint)
                        : '—'}
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="profile-block" aria-label="Authority">
                <h3 className="profile-h">Authority</h3>
                {permissions.length === 0 ? (
                  <p className="profile-note">No permissions are recorded for this actor.</p>
                ) : (
                  <ul className="profile-chips">
                    {permissions.map((p) => (
                      <li key={p} className="profile-chip mono">{p}</li>
                    ))}
                  </ul>
                )}
              </section>

              {capabilities.length > 0 && (
                <section className="profile-block" aria-label="Capabilities">
                  <h3 className="profile-h">Capabilities</h3>
                  <ul className="profile-chips">
                    {capabilities.map((c) => (
                      <li key={c} className="profile-chip mono">{c}</li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="profile-block" aria-label="Soulbound tokens">
                <div className="profile-h-row">
                  <h3 className="profile-h">Soulbound tokens</h3>
                  {tokenState === 'ready' && sbts.length > 0 && (
                    <span className="profile-h-count mono">{sbts.length} held</span>
                  )}
                </div>

                {tokenState === 'loading' && (
                  <p className="profile-note">Reading tokens from the kernel…</p>
                )}

                {tokenState === 'error' && (
                  <p className="profile-note">
                    The kernel did not answer the token list. Reopen this panel to try again.
                  </p>
                )}

                {tokenState === 'ready' && sbts.length === 0 && (
                  <p className="profile-note">
                    No tokens yet. A verified skill or completed piece of work is minted here,
                    bound to you and non-transferable.
                  </p>
                )}

                {tokenState === 'ready' && sbts.length > 0 && (
                  <ul className="profile-tokens">
                    {sbts.map((t) => {
                      const revoked = t.status === 'revoked';
                      return (
                        <li key={t.id} className={`profile-token ${revoked ? 'revoked' : ''}`}>
                          <div className="profile-token-top">
                            <span className="profile-token-kind mono">{humanLabel(t.kind)}</span>
                            <span className={`profile-tag ${revoked ? 'revoked' : 'minted'}`}>
                              {revoked ? 'Revoked' : 'Minted'}
                            </span>
                          </div>
                          <p className="profile-token-title">{t.title}</p>
                          <p className="profile-token-meta mono">
                            {t.tokenCode} · {t.issuerName || t.issuer} · {formatDate(t.mintedAt)}
                          </p>
                          <p
                            className="profile-token-hash mono"
                            title={`Evidence hash ${t.evidenceHash}`}
                          >
                            evidence {shortHash(t.evidenceHash)}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </>
          )}

          {tab === 'settings' && (
            <>
              <section className="profile-block" aria-label="Appearance">
                <h3 className="profile-h">Appearance</h3>
                <div className="profile-options" role="group" aria-label="Workspace theme">
                  {THEMES.map((option) => {
                    const active = theme === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        className={`profile-option ${active ? 'is-active' : ''}`}
                        aria-pressed={active}
                        onClick={() => onSetTheme(option.id)}
                      >
                        <span className={`profile-swatch ${option.id}`} aria-hidden="true">
                          <span />
                          <span />
                          <span />
                        </span>
                        <span className="profile-option-text">
                          <span className="profile-option-name">
                            {option.name}
                            {active && <span className="profile-option-mark" aria-hidden="true" />}
                          </span>
                          <span className="profile-option-note">{option.note}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="profile-block" aria-label="Keyboard">
                <h3 className="profile-h">
                  <Keyboard size={13} />
                  <span>Keyboard</span>
                </h3>
                <ul className="profile-keys">
                  <li>
                    <span>Command palette</span>
                    <span className="profile-keys-combo">
                      <kbd>⌘</kbd>
                      <kbd>K</kbd>
                      <span className="profile-keys-or">or</span>
                      <kbd>Ctrl</kbd>
                      <kbd>K</kbd>
                    </span>
                  </li>
                  <li>
                    <span>Toggle navigation pane</span>
                    <span className="profile-keys-combo">
                      <kbd>[</kbd>
                    </span>
                  </li>
                  <li>
                    <span>Close this panel</span>
                    <span className="profile-keys-combo">
                      <kbd>Esc</kbd>
                    </span>
                  </li>
                </ul>
              </section>
            </>
          )}
        </div>

        <footer className="profile-foot">
          <span className="profile-foot-note mono">{institution?.code ?? 'LOCAL'} · {theme === 'slate' ? 'dark' : 'light'}</span>
          <button
            type="button"
            className="profile-signout"
            onClick={async () => {
              // One call for both doors: it drops the bearer session or the
              // session cookie, whichever this reader holds.
              await api.logout().catch(() => undefined);
              window.location.href = '/';
            }}
          >
            <SignOut size={14} />
            <span>Sign out</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
