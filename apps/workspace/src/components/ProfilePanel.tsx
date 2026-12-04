import { useState, useEffect, useRef } from 'react';
import type { BootstrapPayload } from '../../shared/types';
import {
  User,
  Gear,
  Bell,
  BellSlash,
  Moon,
  Sun,
  Lock,
  LockOpen,
  SignOut,
  Globe,
  Sliders,
} from '@phosphor-icons/react';

type Tab = 'account' | 'settings' | 'notifications';

interface ProfilePanelProps {
  data: BootstrapPayload | null;
  name: string;
  actorId: string;
  advancedMode: boolean;
  theme: 'light' | 'slate';
  onClose: () => void;
  onToggleTheme: () => void;
  onToggleAdvanced: () => void;
}

const TABS: { id: Tab; label: string; Icon: typeof User }[] = [
  { id: 'account', label: 'Account', Icon: User },
  { id: 'settings', label: 'Settings', Icon: Gear },
  { id: 'notifications', label: 'Notifications', Icon: Bell },
];

export function ProfilePanel({
  data,
  name,
  actorId,
  advancedMode,
  theme,
  onClose,
  onToggleTheme,
  onToggleAdvanced,
}: ProfilePanelProps) {
  const [tab, setTab] = useState<Tab>('account');
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Close on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (
        panelRef.current &&
        !panelRef.current.contains(e.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node)
      ) {
        onClose();
      }
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose]);

  // Close on Escape
  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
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
            aria-selected={tab === id}
            className={`profile-tab ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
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
                <span className="profile-row-val mono">{data?.currentInstitution?.jurisdiction ?? 'Demo'}</span>
              </div>
              <div className="profile-row">
                <span className="profile-row-icon"><Lock size={13} /></span>
                <span className="profile-row-label">Mode</span>
                <span className="profile-row-val">{advancedMode ? 'Unlocked' : 'Operate user'}</span>
              </div>
            </div>
            <button className="profile-action" onClick={onClose}>
              <Globe size={14} />
              <span>Sovereign jurisdictions</span>
            </button>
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
              <button
                className={`profile-row clickable ${advancedMode ? 'active' : ''}`}
                onClick={onToggleAdvanced}
              >
                <span className="profile-row-icon">
                  {advancedMode ? <LockOpen size={13} /> : <Lock size={13} />}
                </span>
                <span className="profile-row-label">Advanced mode</span>
                <span className="profile-row-val">{advancedMode ? 'On' : 'Off'}</span>
              </button>
              <button className="profile-row clickable">
                <span className="profile-row-icon"><Sliders size={13} /></span>
                <span className="profile-row-label">Preferences</span>
              </button>
            </div>
          </div>
        )}

        {tab === 'notifications' && (
          <div className="profile-section">
            <div className="profile-rows">
              <div className="profile-row">
                <span className="profile-row-icon"><Bell size={13} /></span>
                <span className="profile-row-label">Mentions</span>
                <span className="profile-row-val">On</span>
              </div>
              <div className="profile-row">
                <span className="profile-row-icon"><Bell size={13} /></span>
                <span className="profile-row-label">Activity digests</span>
                <span className="profile-row-val">Daily</span>
              </div>
              <div className="profile-row">
                <span className="profile-row-icon"><BellSlash size={13} /></span>
                <span className="profile-row-label">Sound</span>
                <span className="profile-row-val">Off</span>
              </div>
            </div>
          </div>
        )}

        {/* Shared footer */}
        <button
          className="profile-action danger"
          onClick={async () => {
            await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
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
