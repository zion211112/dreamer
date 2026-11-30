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

const SURFACES = [
  { name: 'Today', line: 'What needs your signature, and what is owed to you.' },
  { name: 'My work', line: 'Undertakings, commitments, evidence standing.' },
  { name: 'Community', line: 'Needs, offers and openings, with their source.' },
  { name: 'Records', line: 'Canon, annals and roll — the durable trace.' },
];

const PILLARS = [
  {
    title: 'Six structures',
    line: 'Actor, undertaking, commitment, claim, evidence, record. Nothing else holds state.',
  },
  {
    title: 'Evidence gates settlement',
    line: 'A claim without standing does not settle. That is the whole rule.',
  },
  {
    title: 'Records outlive sessions',
    line: 'Append-only, hash-sealed, portable. The work stays provable in a year.',
  },
];

export function EntrySurface({ stage, onStage, onEnter }: Props) {
  const [actors, setActors] = useState<DemoActor[]>([]);
  const [selected, setSelected] = useState<string>('ACT-KEMOLY');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        <header className="entry-bar">
          <AptLabsMark size={26} title="APT-LABS" />
          <span className="entry-wordmark mono">APT-LABS</span>
          <span className="entry-bar-right mono">Demo · prototype kernel</span>
        </header>

        <main className="entry-main">
          <p className="entry-eyebrow mono">PRODUCTIVE INFRASTRUCTURE</p>
          <h1 className="entry-display">
            Capacity already exists.
            <br />
            It is wasted because it is invisible.
          </h1>
          <p className="entry-lede">
            APT-LABS makes work legible and its outcomes durable: undertakings, commitments, claims
            and the evidence behind them, recorded so a person who did the work can still prove it.
          </p>

          <div className="entry-actions">
            <button className="entry-cta" onClick={() => onStage('access')}>
              Enter the workspace
              <ArrowRight size={15} strokeWidth={2} />
            </button>
            <span className="entry-note mono">Takes a moment. No account needed.</span>
          </div>

          <ul className="entry-pillars">
            {PILLARS.map((pillar) => (
              <li key={pillar.title}>
                <h2 className="entry-pillar-title">{pillar.title}</h2>
                <p className="entry-pillar-line">{pillar.line}</p>
              </li>
            ))}
          </ul>

          <div className="entry-surfaces">
            <span className="entry-surfaces-label mono">WHERE IT SHOWS UP</span>
            <div className="entry-surfaces-row">
              {SURFACES.map((surface) => (
                <div key={surface.name} className="entry-surface">
                  <span className="entry-surface-name">{surface.name}</span>
                  <span className="entry-surface-line">{surface.line}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="entry-partners">
            <span className="entry-partners-label mono">PILOT INSTITUTIONS &amp; PARTNERS</span>
            <div className="entry-partners-row">
              <BenbenSystemsLogo />
              {Array.from({ length: 4 }).map((_, i) => (
                <span key={i} className="entry-partner-slot" aria-hidden="true">
                  Partner logo
                </span>
              ))}
            </div>
          </div>
        </main>

        <footer className="entry-foot">
          <span className="mono">SQLite prototype · seeded actor records · not a production deployment</span>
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
