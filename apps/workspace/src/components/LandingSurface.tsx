import '../styles/landing.css';
import { AptLabsMark } from './AptLabsMark';

/**
 * The outer door of the workspace.
 *
 * One screen, no explanation. The claim, the product shown as a live artifact,
 * one main action, and the door. A nav of rooms we have not built would be a
 * set of dead links.
 */
export function LandingSurface({
  onEnter,
  onUnlocked,
}: {
  onEnter: () => void;
  onUnlocked: () => void;
}) {
  return (
    <div className="lp">
      <div className="atmos" aria-hidden="true">
        <div className="spot" />
        <div className="grain" />
      </div>

      <header className="nav">
        <button className="mark" type="button" aria-label="APT-LABS — start building">
          <AptLabsMark size={24} />
          <span className="mark-word">APT—LABS</span>
        </button>

        <div className="nav-actions">
          <button className="enter-ghost" type="button" onClick={onUnlocked}>
            Browse open work
          </button>
          <button className="enter" type="button" onClick={onEnter}>
            Sign in
            <svg width="14" height="14" viewBox="0 0 15 15" fill="none" aria-hidden="true">
              <path
                d="M2 7.5h10M8.4 3.6l3.9 3.9-3.9 3.9"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="square"
              />
            </svg>
          </button>
        </div>
      </header>

      <main className="stage">
        <div className="hero">
          <p className="eyebrow">Productive capacity · African sovereignty</p>
          <h1>
            Build what <em>we need</em>.
          </h1>
          <p className="lede">
            APT-LABS turns fragmented work into a shared, governed record.
            <strong> Needs in, work out, proof kept.</strong>
          </p>

          <div className="actions">
            <button className="pill pill-solid" type="button" onClick={onEnter}>
              Enter the workspace
              <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
                <path
                  d="M2 7.5h10M8.4 3.6l3.9 3.9-3.9 3.9"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="square"
                />
              </svg>
            </button>
            <button className="pill pill-ghost" type="button" onClick={onUnlocked}>
              Browse open work
            </button>
          </div>

          <p className="hero-note">Sign-in is required for work you own. Open work is free.</p>
        </div>

        <div className="artifact" aria-label="A live view of the workspace">
          <div className="artifact-bar">
            <span className="artifact-dot" aria-hidden="true" />
            <span className="artifact-dot" aria-hidden="true" />
            <span className="artifact-dot" aria-hidden="true" />
            <span className="artifact-url">aptlabs.work</span>
          </div>
          <div className="artifact-body">
            <div className="artifact-side">
              <div className="artifact-brand">
                <AptLabsMark size={16} />
              </div>
              <div className="artifact-nav active">Today</div>
              <div className="artifact-nav">My work</div>
              <div className="artifact-nav">Community</div>
              <div className="artifact-nav">Records</div>
            </div>
            <div className="artifact-main">
              <div className="artifact-row-head">
                <div>
                  <p className="artifact-eyebrow">Today</p>
                  <h3 className="artifact-title">What needs you next</h3>
                </div>
                <div className="artifact-chip">1 open</div>
              </div>
              <div className="artifact-card">
                <span className="artifact-card-tag">Open work</span>
                <span className="artifact-card-title">BenbenOS Learning Shell — scheduling core</span>
                <span className="artifact-card-meta">BenbenOS · KES 120,000</span>
              </div>
              <div className="artifact-card">
                <span className="artifact-card-tag">Visions</span>
                <span className="artifact-card-title">Visionaries raise what they believe in</span>
                <span className="artifact-card-meta">Backed by the community</span>
              </div>
              <div className="artifact-card">
                <span className="artifact-card-tag">Skills</span>
                <span className="artifact-card-title">Verify a skill to mint SBTS</span>
                <span className="artifact-card-meta">Non-transferable · bound to you</span>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="floor">
        <span className="floor-place">
          <span className="floor-dot" aria-hidden="true" />
          Kenya
        </span>
        <span className="floor-meta">Open work is public · work you own is yours</span>
      </footer>
    </div>
  );
}
