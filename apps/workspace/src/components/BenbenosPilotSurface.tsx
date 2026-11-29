import { ArrowRight, Check, CircleDot, FileUp, LockKeyhole, ShieldCheck, UserRoundCheck } from 'lucide-react';
import '../styles/benbenos-pilot.css';

type PilotMode = 'commons' | 'workbench';

interface Props {
  mode: PilotMode;
  onOpenWorkbench?: () => void;
  onOpenCommons?: () => void;
}

const WORKFLOW = [
  { label: 'Claim', detail: 'One animator reserves each brief.' },
  { label: 'Create', detail: 'Work in your chosen tools.' },
  { label: 'Submit', detail: 'Keep each delivery version.' },
  { label: 'Review', detail: 'A different person checks it.' },
  { label: 'Accept', detail: 'Benbenos confirms completion.' },
];

export function BenbenosPilotSurface({ mode, onOpenWorkbench, onOpenCommons }: Props) {
  const isCommons = mode === 'commons';

  return (
    <div className={`pilot-surface pilot-surface--${mode}`}>
      <header className="pilot-hero">
        <div className="pilot-hero-copy">
          <div className="pilot-eyebrow">
            <span>BENBENOS · ANIMATION PILOT</span>
            <span className="pilot-status"><CircleDot size={11} aria-hidden="true" /> PREPARING</span>
          </div>
          <h1 className="pilot-title">
            {isCommons ? 'Biology animations for every grade.' : 'Your workroom.'}
          </h1>
          <p className="pilot-lede">
            {isCommons
              ? 'A planned set of 50 independently scoped animations. Each brief will define the work, delivery criteria and review path before anyone can claim it.'
              : 'One clear brief at a time, with versions and review decisions kept together. The workroom will open after briefs and participant access are verified.'}
          </p>
        </div>

        <aside className="pilot-target" aria-label="Pilot scope">
          <span className="pilot-overline">PLANNED SCOPE</span>
          <div className="pilot-target-number">50</div>
          <p>independent animation briefs</p>
          <div className="pilot-target-state">
            <LockKeyhole size={13} aria-hidden="true" />
            <span>Briefs not yet published</span>
          </div>
        </aside>
      </header>

      <section className="pilot-steps-section" aria-labelledby="pilot-steps-title">
        <div className="pilot-section-heading">
          <div>
            <span className="pilot-overline">HOW WORK MOVES</span>
            <h2 id="pilot-steps-title">A clear path from brief to acceptance</h2>
          </div>
        </div>
        <ol className="pilot-steps" aria-label="Pilot work stages">
          {WORKFLOW.map((step, index) => (
            <li className="pilot-step" key={step.label}>
              <span className="pilot-step-number">0{index + 1}</span>
              <span className="pilot-step-label">{step.label}</span>
              <span className="pilot-step-detail">{step.detail}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="pilot-terms" aria-label="Participation terms">
        <div className="pilot-term">
          <UserRoundCheck size={17} aria-hidden="true" />
          <div>
            <h3>Adults claim in v1</h3>
            <p>Learners stay off-platform.</p>
          </div>
        </div>
        <div className="pilot-term">
          <FileUp size={17} aria-hidden="true" />
          <div>
            <h3>Use your own tools</h3>
            <p>Share an accessible export when work opens.</p>
          </div>
        </div>
        <div className="pilot-term">
          <ShieldCheck size={17} aria-hidden="true" />
          <div>
            <h3>Review stays independent</h3>
            <p>Your reviewer and final approver are separate.</p>
          </div>
        </div>
        <div className="pilot-term">
          <Check size={17} aria-hidden="true" />
          <div>
            <h3>Rewards are not payments</h3>
            <p>Any reward display is a local, non-cash prototype.</p>
          </div>
        </div>
      </section>

      {isCommons ? (
        <section className="pilot-preparation" aria-labelledby="pilot-preparation-title">
          <div className="pilot-preparation-mark"><LockKeyhole size={17} aria-hidden="true" /></div>
          <div className="pilot-preparation-copy">
            <span className="pilot-overline">WORK IS NOT OPEN YET</span>
            <h2 id="pilot-preparation-title">No validated item briefs are published in this workspace.</h2>
            <p>The 50-item target is planned scope, not available jobs. Work opens only after briefs and participant permissions are verified.</p>
          </div>
          {onOpenWorkbench && (
            <button className="pilot-action" type="button" onClick={onOpenWorkbench}>
              Open Workbench <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}
        </section>
      ) : (
        <section className="pilot-preparation pilot-preparation--workbench" aria-labelledby="pilot-preparation-title">
          <div className="pilot-preparation-mark"><LockKeyhole size={17} aria-hidden="true" /></div>
          <div className="pilot-preparation-copy">
            <span className="pilot-overline">NOTHING TO CLAIM</span>
            <h2 id="pilot-preparation-title">This workroom is waiting for published briefs.</h2>
            <p>No briefs or verified participant access are connected yet. Claim, delivery, review and acceptance actions stay disabled until both are ready.</p>
          </div>
          {onOpenCommons && (
            <button className="pilot-action" type="button" onClick={onOpenCommons}>
              Project context <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}
        </section>
      )}

      <footer className="pilot-footer">
        <UserRoundCheck size={13} aria-hidden="true" />
        <span>Designed for adult contributors, with accessible instructions and a visible next step.</span>
      </footer>
    </div>
  );
}
