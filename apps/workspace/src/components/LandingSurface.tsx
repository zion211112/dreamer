import '../styles/landing.css';
import { BenbenSystemsLogo, KemetCommonsLogo } from './PartnerLogos';

/**
 * The outer door of the workspace.
 *
 * One screen, no explanation: the claim, the paint, the mark, the door. The page
 * offers exactly one destination because exactly one exists — the session-bound
 * access step. A nav of rooms we have not built would be a set of dead links.
 */

export function LandingSurface({ onEnter }: { onEnter: () => void }) {
  return (
    <div className="lp">
      <div className="atmos" aria-hidden="true">
        <div className="spot" />
        <div className="grain" />
      </div>

      <header className="nav">
        <button className="mark" type="button" onClick={onEnter} aria-label="APT-LABS — start building">
          <img src="/aptlabs-mark.svg" alt="" width={24} height={24} />
          <span className="mark-word">
            APT<span className="mark-dash">—</span>LABS
          </span>
        </button>

        <button className="enter" type="button" onClick={onEnter}>
          Start building
        </button>
      </header>

      <main className="stage">
        <div className="hero">
          <p className="eyebrow">05.6°S · 37.4°E · 2026</p>
          <h1>
            Build what we <em>need</em>.
          </h1>
          <p className="lede">
            <strong>Keep the proof.</strong>
          </p>
          <p className="hero-note">Claims without evidence do not settle</p>
          <div className="actions">
            <button className="pill pill-solid" type="button" onClick={onEnter}>
              Build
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
        </div>
      </main>

      <footer className="floor">
        <span className="floor-place">
          <span className="floor-dot" aria-hidden="true" />
          Kirinyaga, Kenya
        </span>
        <div className="floor-marks" aria-label="Partners">
          <BenbenSystemsLogo solo />
          <span className="floor-divider" aria-hidden="true" />
          <KemetCommonsLogo />
        </div>
        <span className="floor-meta">local-first · Ed25519</span>
      </footer>
    </div>
  );
}