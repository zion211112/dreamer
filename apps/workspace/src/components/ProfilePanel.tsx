import { useState, useEffect, useRef } from 'react';
import type { BootstrapPayload } from '../../shared/types';
import { User, Gear, Moon, Sun, Lock, SignOut, Globe, Medal } from '@phosphor-icons/react';
import { api, type SbTToken } from '../api';

type Tab = 'account' | 'settings';

interface ProfilePanelProps {
  data: BootstrapPayload | null;
  name: string;
  actorId: string;
  theme: 'light' | 'slate';
  onClose: () => void;
  onToggleTheme: () => void;
}

const TABS: { id: Tab; label: string; Icon: typeof User }[] = [
  { id: 'account', label: 'Account', Icon: User },
  { id: 'settings', label: 'Settings', Icon: Gear },
];

export function ProfilePanel({
  data,
  name,
  actorId,
  theme,
  onClose,
  onToggleTheme,
}: ProfilePanelProps) {
  const [tab, setTab] = useState<Tab>('account');
  const [sbts, setSbTs] = useState<SbTToken[]>([]);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.sbts().then((r) => setSbTs(r.tokens)).catch(() => setSbTs([]));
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

  const initials = name
    ? name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()
    : actorId.slice(0, 2).toUpperCase();

  return (
    <div className="profile-panel" ref={panelRef} role="dialog" aria-label="Account and settings">
      {/* Tab rail */}
      <div className="profile-tab-rail" role="tablist" aria-label="Account sections">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            role="tab"
            data-tab={id}
            aria-selected={tab === id}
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
            <Icon size={16} weight={tab === id ? 'fill' : 'regular'} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="profile-tab-content" role="tabpanel">
        {tab === 'account' && (
          <div className="profile-section">
            <div className="profile-identity">
              <span className="profile-avatar">{initials}</span>
              <div>
                <p className="profile-name">{name || 'Signed in as you'}</p>
                <p className="profile-sub">{data ? data.currentInstitution?.jurisdiction ?? 'Demo workspace' : '—'}</p>
              </div>
            </div>
            <div className="profile-rows">
              <div className="profile-row">
                <span className="profile-row-icon"><Globe size={13} /></span>
                <span className="profile-row-label">Jurisdiction</span>
                <span className="profile-row-val mono" title={data?.currentInstitution?.jurisdiction ?? ''}>
                  {data?.currentInstitution?.jurisdiction ?? '—'}
                </span>
              </div>
              <div className="profile-row">
                <span className="profile-row-icon"><Lock size={13} /></span>
                <span className="profile-row-label">Role</span>
                <span className="profile-row-val">{data?.currentActor?.role ?? '—'}</span>
              </div>
            </div>

            <div className="profile-section">
              <div className="profile-subhead">
                <Medal size={14} />
                <span>SBTS — soulbound tokens</span>
              </div>
              {sbts.length === 0 ? (
                <p className="profile-note">
                  No SBTS yet. Verified skills and work are minted here, non-transferable, bound to you.
                </p>
              ) : (
                <div className="profile-rows">
                  {sbts.map((t) => (
                    <div key={t.id} className="profile-row">
                      <span className="profile-row-icon"><Medal size={13} /></span>
                      <span className="profile-row-label">
                        {t.title}
                        <span className="profile-sub">{t.tokenCode} · {t.kind}</span>
                      </span>
                      <span className={`profile-row-val mono ${t.status === 'revoked' ? 'struck' : ''}`}>
                        {t.status === 'revoked' ? 'Revoked' : 'Minted'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="profile-section">
            <div className="profile-rows">
              <button className="profile-row clickable" onClick={onToggleTheme}>
                <span className="profile-row-icon">
                  {theme === 'slate' ? <Sun size={13} /> : <Moon size={13} />}
                </span>
                <span className="profile-row-label">Appearance</span>
                <span className="profile-row-val">{theme === 'slate' ? 'Instrument' : 'Light'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Shared footer */}
        <button
          className="profile-action danger"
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
      </div>
    </div>
  );
}
