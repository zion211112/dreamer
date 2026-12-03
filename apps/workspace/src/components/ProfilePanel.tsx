import type { BootstrapPayload } from '../shared/types';

interface ProfilePanelProps {
  data: BootstrapPayload | null;
  name: string;
  actorId: string;
  advancedMode: boolean;
  onClose: () => void;
  onToggleTheme: () => void;
  onToggleAdvanced: () => void;
}

export function ProfilePanel({ data, name, actorId, advancedMode, onClose, onToggleTheme, onToggleAdvanced }: ProfilePanelProps) {
  const initials = name
    ? name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()
    : actorId.slice(0, 2).toUpperCase();
  return (
    <section className="profile-panel" aria-label="Account and settings">
      <div className="profile-head">
        <span className="profile-mini-avatar mono">{initials}</span>
        <div>
          <p className="profile-name">{name || 'Signed in as you'}</p>
          <p className="profile-sub">{advancedMode ? 'Unlocked' : 'Operate user'}</p>
        </div>
      </div>



              <div className="profile-settings">
          <button
            className="profile-setting"
            onClick={() => {
              onClose();
              onToggleTheme();
            }}
          >
            <div>
              <div className="profile-setting-label">Light / dark</div>
              <div className="profile-setting-desc">Instrument / light module</div>
            </div>
            <span className="profile-toggle" aria-pressed={false} tabIndex={0} />
          </button>
          <button
            className="profile-setting"
            onClick={() => {
              onClose();
              onToggleAdvanced();
            }}
          >
            <div>
              <div className="profile-setting-label">{advancedMode ? 'Unlocked' : 'Locked'}</div>
              <div className="profile-setting-desc">{advancedMode ? 'Studio, Network, Intelligence, Onboard' : 'Operate only'}</div>
            </div>
            <span className="profile-toggle" aria-pressed={advancedMode} tabIndex={0} />
          </button>
        </div>

      <div className="profile-foot">
        <button className="profile-foot-btn" onClick={() => onClose()}>
          Sovereign jurisdictions
        </button>
        <button className="profile-foot-btn danger" onClick={async () => {
          await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
          window.location.href = '/';
        }}>
          Sign out
        </button>
      </div>
    </section>
  );
}
