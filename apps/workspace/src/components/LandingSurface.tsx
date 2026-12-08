import '../styles/landing.css';
import { AptLabsMark } from './AptLabsMark';

/**
 * The footer's columns — the shape of the product, named at the bottom of the
 * door. These are placeholders: the rooms are listed so the page reads as a
 * product with an edge to it. They are quiet text rather than anchors because
 * none of them has a page to go to yet — a band of dead links would be worse
 * than no band at all.
 */
const LP_FLOOR: { title: string; items: string[] }[] = [
  { title: 'Platform', items: ['Overview', 'Operate', 'Connect', 'Studio', 'Intelligence'] },
  { title: 'Developers', items: ['Documentation', 'API reference', 'SDKs', 'Integrations', 'Changelog'] },
  { title: 'Resources', items: ['Research', 'Journal', 'Case studies', 'Newsroom', 'Events'] },
  { title: 'Company', items: ['About', 'Careers', 'Partners', 'Contact'] },
  { title: 'Trust', items: ['Security', 'Governance', 'Privacy', 'Terms', 'Status'] },
];

/** The door's arrow, drawn once and reused by both actions. */
function DoorArrow() {
  return (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
      <path
        d="M2 7.5h10M8.4 3.6l3.9 3.9-3.9 3.9"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="square"
      />
    </svg>
  );
}

/**
 * The outer door of the workspace.
 *
 * One screen, no explanation. The claim, the product shown as a live artifact,
 * one main action, and the door — closed below by the directory: the rooms the
 * product has, the documents it keeps, the people behind it.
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
          <span className="mark-word">
            APT<span className="mark-dash">—</span>LABS
          </span>
        </button>

        <div className="nav-actions">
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

          <div className="actions">
            <button className="pill pill-solid" type="button" onClick={onEnter}>
              Enter the workspace
              <DoorArrow />
            </button>
            <button className="pill pill-ghost" type="button" onClick={onUnlocked}>
              Benben 1.0
            </button>
          </div>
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
              {/* Cloaked by default: the surface shows structure, never
                  someone's figures. A steady pointer lifts the veil for a
                  beat — inspection is deliberate, not incidental. */}
              <div className="artifact-card">
                <span className="artifact-card-tag">Open work</span>
                <span className="artifact-card-title">BenbenOS 1.0 — the network, measured</span>
                <span className="artifact-card-meta">
                  BenbenOS · <span data-cloak="value">KES 120,000</span>
                </span>
              </div>
              <div className="artifact-card">
                <span className="artifact-card-tag">Visions</span>
                <span className="artifact-card-title">Visionaries raise what they believe in</span>
                <span className="artifact-card-meta">
                  Backed by <span data-cloak="value">12 builders</span>
                </span>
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

      {/* The directory on the inverse ground: the page's one inverted band, at
          the end, closing the door rather than trailing off. */}
      <footer className="floor">
        <div className="floor-dir">
          <div className="floor-cols">
            {LP_FLOOR.map((group) => (
              <div className="floor-col" key={group.title}>
                <h3 className="floor-title">{group.title}</h3>
                <ul className="floor-list">
                  {group.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="floor-base">
            <span className="floor-place">
              <span className="floor-dot" aria-hidden="true" />
              Kenya
            </span>
            <span className="floor-meta">Operated by BenbenOS</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
