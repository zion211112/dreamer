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

/** The transformation chain, stated as procedure rather than metaphor. */
const CHAIN = [
  {
    n: '01',
    title: 'Register the need',
    body: 'A condition is recorded with location, urgency and exposure, and routed to the institution that owns it.',
  },
  {
    n: '02',
    title: 'Authorise the mandate',
    body: 'A named official constitutes an undertaking, bounded by a budget envelope and a pinned workflow version.',
  },
  {
    n: '03',
    title: 'Bind and execute',
    body: 'Commitments are bound to specific parties, with dates, resources and custody recorded as they change.',
  },
  {
    n: '04',
    title: 'Verify the claim',
    body: 'Settlement is blocked until the required evidence is filed and an independent party signs the claim.',
  },
  {
    n: '05',
    title: 'Keep the record',
    body: 'Every action is hash-sealed to a provenance chain and can be exported as a verifiable credential.',
  },
];

const AUDIENCES = [
  ['County governments and ministries', 'Mandates, procurement and project assurance in one auditable record.'],
  ['Contractors and suppliers', 'Claims that settle on filed evidence rather than on relationship.'],
  ['Independent verifiers', 'Scoped authority to certify, with separation of duties enforced by the kernel.'],
  ['Development partners and lenders', 'Portfolio evidence that can be audited outside the system that produced it.'],
];

const ASSURANCE = [
  'Separation of duties is enforced: a submitting institution cannot verify its own claim.',
  'Records are append-only and Ed25519-signed. No distributed ledger or token is required.',
  'Access is institution-scoped: private ceilings and internal notes are excluded by policy, not hidden in the interface.',
];

const TRUST = [
  'Evidence-gated settlement',
  'Ed25519-signed records',
  'Institution-scoped access',
  'Portable W3C credentials',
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
        <a className="entry-skip" href="#entry-main">Skip to main content</a>
        <header className="entry-bar">
          <AptLabsMark size={26} title="APT-LABS" />
          <span className="entry-wordmark mono">APT-LABS</span>
          <span className="entry-bar-right mono">Prototype environment</span>
        </header>

        <main className="entry-main entry-main-wide" id="entry-main">
          <p className="entry-eyebrow mono">INSTITUTIONAL WORKING RECORD</p>
          <h1 className="entry-display">
            Mandates, commitments and claims, recorded so they can be proven.
          </h1>
          <p className="entry-lede">
            APT-LABS is an operating system for public and institutional work. It registers needs,
            authorises mandates, binds commitments, gates settlement on evidence and keeps a
            tamper-evident record that survives staff changes, audits and handovers.
          </p>

          <div className="entry-actions">
            <button className="entry-cta" onClick={() => onStage('access')}>
              Enter the workspace
              <ArrowRight size={15} strokeWidth={2} />
            </button>
            <span className="entry-note mono">
              Prototype · sample institutional data · no account required
            </span>
          </div>

          <ul className="entry-trust">
            {TRUST.map((item) => (
              <li key={item} className="mono">
                <CheckCircle2 size={12} strokeWidth={2} />
                {item}
              </li>
            ))}
          </ul>

          <section className="entry-section">
            <h2 className="entry-section-label mono">HOW WORK MOVES</h2>
            <ol className="entry-chain">
              {CHAIN.map((step) => (
                <li key={step.n}>
                  <span className="entry-step-num mono">{step.n}</span>
                  <h3 className="entry-step-title">{step.title}</h3>
                  <p className="entry-step-body">{step.body}</p>
                </li>
              ))}
            </ol>
          </section>

          <section className="entry-section entry-two-col">
            <div>
              <h2 className="entry-section-label mono">WHO IT IS FOR</h2>
              <dl className="entry-list">
                {AUDIENCES.map(([who, what]) => (
                  <div key={who}>
                    <dt>{who}</dt>
                    <dd>{what}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div>
              <h2 className="entry-section-label mono">WHAT IT GUARANTEES</h2>
              <ul className="entry-list entry-list-ruled">
                {ASSURANCE.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p className="entry-status mono">
                Status: prototype. Identity is not yet verified and this environment holds sample
                data. Better Auth and PostgreSQL are required before production use.
              </p>
            </div>
          </section>

          <div className="entry-partners">
            <span className="entry-partners-label mono">PILOT INSTITUTIONS &amp; PARTNERS</span>
            <div className="entry-partners-row">
              <BenbenSystemsLogo solo />
            </div>
          </div>
        </main>

        <footer className="entry-foot">
          <span className="mono">
            APT-LABS · prototype kernel · not a production deployment · sample data only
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
