import { useEffect, useState } from 'react';
import { api } from '../api';
import { AptLabsMark } from './AptLabsMark';
import { BenbenSystemsLogo } from './PartnerLogos';
import { ArrowRight, CheckCircle2, Fingerprint, ShieldCheck, Users } from './icons';

type DemoActor = {
  id: string;
  name: string;
  role?: string;
  institutionName?: string;
  actorType?: string;
};

type Props = {
  stage: 'landing' | 'access';
  onStage: (stage: 'landing' | 'access') => void;
  onEnter: (actorId: string) => void;
};

const CYCLE = [
  {
    n: '01',
    title: 'Capture the leak',
    body: 'Institutional needs, recurring maintenance failures, and high-import bottlenecks are logged with real cost, volume, and location.',
  },
  {
    n: '02',
    title: 'Form a production cell',
    body: 'Local fabricators, engineers, workshops, and cooperatives bind around a concrete specification, delivery schedule, and clear unit economics.',
  },
  {
    n: '03',
    title: 'Push verifiable output',
    body: 'Work moves forward in plain steps on the floor — every fabricated part, field repair, or software milestone logged and time-stamped without bureaucratic paperwork.',
  },
  {
    n: '04',
    title: 'Certify independently',
    body: 'Settlement and capital tranches unlock only when an independent inspector or testing standard verifies the physical output.',
  },
  {
    n: '05',
    title: 'Compound ownership and memory',
    body: 'Money settles, output is metered, and creator blueprints retain royalty rights — so every completed build strengthens the next one across counties.',
  },
];

export function EntrySurface({ stage, onStage, onEnter }: Props) {
  const [actors, setActors] = useState<DemoActor[]>([]);
  const [selected, setSelected] = useState<string>('ACT-KEMOLY');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [briefed, setBriefed] = useState(false);

  // Briefing overlay: Escape to close, and no scrolling behind it.
  useEffect(() => {
    if (!briefed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBriefed(false);
    };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    const frame = requestAnimationFrame(() => {
      document.querySelector<HTMLButtonElement>('.brief-close')?.focus();
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, [briefed]);

  useEffect(() => {
    if (stage !== 'access' || actors.length) return;
    api
      .bootstrap('ACT-KEMOLY')
      .then((boot) => {
        const list = (boot.actors ?? [])
          .filter((a) => a.actorType !== 'ai_agent')
          // Kemoly is the default person: he builds the platform, so he opens it.
          .sort((a, b) => (a.id === 'ACT-KEMOLY' ? -1 : b.id === 'ACT-KEMOLY' ? 1 : 0))
          .map((a) => ({
            id: a.id,
            name: a.name,
            role: a.role,
            institutionName: a.institutionName,
            actorType: a.actorType,
          }));
        setActors(list);
        if (list.length && !list.some((a) => a.id === selected)) setSelected(list[0].id);
      })
      .catch((e) => setError(e.message || 'Could not reach the kernel.'));
  }, [stage, actors.length, selected]);

  const enter = () => {
    setBusy(true);
    onEnter(selected);
  };

  if (stage === 'landing') {
    return (
      <div className="entry">
        <a className="entry-skip" href="#entry-main">Skip to main content</a>
        <header className="entry-bar">
          <AptLabsMark size={26} title="APT-LABS" />
          <span className="entry-wordmark mono">APT-LABS</span>
          <span className="entry-bar-right mono">Prototype environment</span>
        </header>

        <main className="entry-main entry-main-wide" id="entry-main">
          <div className="entry-hero">
            <p className="entry-eyebrow mono">PRODUCTIVE INFRASTRUCTURE</p>
            <h1 className="entry-display entry-hero-title">
              Turn productive work into national capacity.
            </h1>
            <p className="entry-hero-sub">
              Nations do not industrialize on speeches or imports. They industrialize when
              institutional demand, skilled hands, independent verification, and capital move on
              the same trusted rail.
            </p>
            <p className="entry-hero-body">
              Apt-Labs is an operating system that connects institutional needs, local production
              cells, independent standards verification, and direct settlement — so every shilling
              spent builds permanent domestic capability and a permanent public record.
            </p>
            <div className="entry-actions entry-actions-center">
              <button className="entry-cta" onClick={() => onStage('access')}>
                Enter the workspace
                <ArrowRight size={15} strokeWidth={2} />
              </button>
              <button className="entry-cta entry-cta-ghost" onClick={() => setBriefed(true)}>
                Get briefed
              </button>
              <span className="entry-note mono">Prototype · sample institutional data</span>
            </div>
          </div>

          <section className="cycle">
            <div className="cycle-head">
              <h2 className="mono">THE PRODUCTIVE CYCLE</h2>
              <span className="mono">FIVE STATIONS · ONE RAIL</span>
            </div>
            <ol className="cycle-rail">
              {CYCLE.map((step, i) => (
                <li key={step.n} style={{ ['--i' as string]: i }}>
                  <span className="cycle-num mono">{step.n}</span>
                  <h3 className="cycle-title">{step.title}</h3>
                  <p className="cycle-body">{step.body}</p>
                </li>
              ))}
            </ol>
          </section>

          <div className="entry-partners">
            <span className="entry-partners-label mono">PILOT INSTITUTIONS &amp; PARTNERS</span>
            <div className="entry-partners-row">
              <BenbenSystemsLogo solo />
            </div>
          </div>
        </main>

        {briefed && (
          <div className="brief-backdrop" onClick={() => setBriefed(false)}>
            <div
              className="brief-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby="brief-title"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="brief-head">
                <span className="mono">BRIEFING · ILLUSTRATIVE SCENE</span>
                <button
                  className="brief-close mono"
                  onClick={() => setBriefed(false)}
                  aria-label="Close briefing"
                >
                  Close
                </button>
              </div>
              <h2 className="brief-title" id="brief-title">
                Where the cycle happens.
              </h2>
              <p className="brief-caption">
                Illustrative scene: a micro-hydro plant, the production cell that maintains it, and
                the workshop terrace where parts are fabricated and signed off.
              </p>
              <img
                className="brief-image"
                src="/briefing.webp"
                width={1040}
                height={693}
                alt="Three technicians in work aprons examining a brass-fitted generator on a timber bench, with a micro-hydro weir, workshops and a mountain ridge behind them."
              />
            </div>
          </div>
        )}

        <footer className="entry-foot">
          <span className="mono">
            APT-LABS · prototype kernel · sample data · identity is not verified on this
            environment
          </span>
        </footer>
      </div>
    );
  }

  return (
    <div className="entry entry-access">
      <header className="entry-bar">
        <button className="entry-back mono" onClick={() => onStage('landing')}>
          ← Back
        </button>
        <span className="entry-bar-right mono">Demo access</span>
      </header>

      <main className="entry-access-main">
        <div className="entry-access-card">
          <p className="entry-eyebrow mono">IDENTITY</p>
          <h1 className="entry-access-title">Enter as</h1>
          <p className="entry-access-lede">
            Choose a seeded identity. This is a prototype gate, not authentication — the browser
            supplies the actor id, and the kernel does not verify it.
          </p>

          <div className="entry-actors" role="radiogroup" aria-label="Demo identity">
            {actors.length === 0 && !error && (
              <p className="entry-actor-empty mono">Reading identities from the kernel…</p>
            )}
            {error && <p className="entry-actor-empty mono">{error}</p>}
            {actors.map((actor) => (
              <button
                key={actor.id}
                role="radio"
                aria-checked={selected === actor.id}
                className={`entry-actor ${selected === actor.id ? 'active' : ''}`}
                onClick={() => setSelected(actor.id)}
              >
                <span className="entry-actor-monogram mono">
                  {(actor.name || '?')
                    .split(' ')
                    .map((part) => part[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase()}
                </span>
                <span className="entry-actor-body">
                  <span className="entry-actor-name">{actor.name}</span>
                  <span className="entry-actor-meta">
                    {actor.role}
                    {actor.institutionName ? ` · ${actor.institutionName}` : ''}
                  </span>
                </span>
                {selected === actor.id && <CheckCircle2 size={15} strokeWidth={2} />}
              </button>
            ))}
          </div>

          <button className="entry-cta entry-cta-wide" onClick={enter} disabled={busy || !actors.length}>
            {busy ? 'Opening workspace…' : 'Continue'}
            <ArrowRight size={15} strokeWidth={2} />
          </button>

          <div className="entry-assurances">
            <span className="mono">
              <Fingerprint size={12} strokeWidth={2} /> no session is signed
            </span>
            <span className="mono">
              <ShieldCheck size={12} strokeWidth={2} /> nothing is stored locally
            </span>
            <span className="mono">
              <Users size={12} strokeWidth={2} /> {actors.length || '—'} seeded actors
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
