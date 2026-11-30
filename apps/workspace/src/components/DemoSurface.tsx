import { ArrowRight, CheckCircle2, CircleDot } from './icons';

type Target = 'today' | 'community' | 'workbench' | 'records' | 'studio' | 'connect';

type Arc = {
  id: string;
  index: string;
  title: string;
  thesis: string;
  start: Target;
  startLabel: string;
  checked: boolean;
  steps: Array<{ where: string; do: string }>;
};

const ARCS: Arc[] = [
  {
    id: 'mandate',
    index: '01',
    title: 'A need becomes a mandate',
    thesis:
      'Intake is not a conversation. A structured need is qualified, then an institution authorises it into an undertaking pinned to a published workflow.',
    start: 'community',
    startLabel: 'Open Community',
    checked: true,
    steps: [
      { where: 'Community', do: 'Brief a need — title, condition, urgency, domain pack.' },
      { where: 'Community · brief table', do: 'Enter a budget, then Authorise → Workbench.' },
      { where: 'My work', do: 'The new undertaking exists, carrying that mandate and envelope.' },
    ],
  },
  {
    id: 'settlement',
    index: '02',
    title: 'Evidence gates settlement',
    thesis:
      'A commitment settles only when a claim is verified by someone with authority. The gate is the product.',
    start: 'workbench',
    startLabel: 'Open My work',
    checked: true,
    steps: [
      { where: 'My work · Commitments', do: 'Bind Commitment on an unbound commitment.' },
      { where: 'My work · Evidence & Assurance', do: 'Submit Completion Claim with three hashed artefacts — the pinned workflow refuses fewer.' },
      { where: 'Persona switch', do: 'Become the verifier, Eng. Amina Odhiambo (EAQA). Same institution cannot verify its own claim.' },
      { where: 'My work · Claims', do: 'Verify the claim — state moves to independently_verified, not settled by default.' },
    ],
  },
  {
    id: 'contradiction',
    index: '03',
    title: 'Contradiction is first-class',
    thesis:
      'The most interesting state in the system is disagreement. A contradictory account freezes settlement and forces adjudication.',
    start: 'workbench',
    startLabel: 'Open My work',
    checked: true,
    steps: [
      { where: 'My work · Evidence & Assurance', do: 'Submit Contradictory Claim against an active undertaking.' },
      { where: 'My work · Claims', do: 'As EAQA, Challenge the claim — assurance flips to contested and settlement freezes.' },
      { where: 'My work · Mandate & Decisions', do: 'As the Director, Adjudicate: the ruling is Ed25519-signed and needs a rationale over 12 characters.' },
    ],
  },
  {
    id: 'provenance',
    index: '04',
    title: 'Proof leaves the building',
    thesis:
      'A verified claim exports as a W3C verifiable credential and verifies offline. This is what an employer, bank or court can check without trusting us.',
    start: 'records',
    startLabel: 'Open Records',
    checked: true,
    steps: [
      { where: 'Records', do: 'Export VC bundle on a verified claim.' },
      { where: 'Connect · W3C VC Verifier', do: 'Paste the bundle and verify the signature.' },
      { where: 'Connect · W3C VC Verifier', do: 'Tamper one field, verify again — it fails. That is the point.' },
    ],
  },
  {
    id: 'build',
    index: '05',
    title: 'Work mints claim on output',
    thesis:
      'A verified commit increments the asset version, mints units to the builder, and writes a production-rights ledger entry with the commit hash.',
    start: 'today',
    startLabel: 'Open Today',
    checked: true,
    steps: [
      { where: 'Today · asset panel', do: 'Push & mint with a commit message.' },
      { where: 'Today · ledger', do: 'Version patch bumps, units mint, hash is sealed.' },
      { where: 'My work / Records', do: 'The same act appears in the rights ledger.' },
    ],
  },
  {
    id: 'capital',
    index: '06',
    title: 'Capital follows evidence',
    thesis:
      'Backing an asset allocates units, moves the wallet, and settles into the monetary ledger — the circular rail from work to capital to work.',
    start: 'today',
    startLabel: 'Open Today',
    checked: true,
    steps: [
      { where: 'Today', do: 'Add funds to the wallet (M-Pesa rail simulation).' },
      { where: 'Today · asset', do: 'Back the asset with an amount.' },
      { where: 'Community', do: 'The investment appears on the asset and in the ledger.' },
    ],
  },
];

export function DemoSurface({ onGo }: { onGo: (target: Target) => void }) {
  const verified = ARCS.filter((a) => a.checked).length;

  return (
    <div className="demo-surface">
      <header className="demo-head">
        <p className="eyebrow mono">DEMONSTRABLE TODAY</p>
        <h1 className="demo-title">Six arcs that run against the kernel</h1>
        <p className="demo-lede">
          Each step below executes a real command, writes a provenance entry and changes durable
          state. Nothing here is a mock: if it says settled, a claim was verified.
        </p>
        <p className="demo-meta mono">
          {verified} of {ARCS.length} arcs executed end to end against the running kernel · the
          command results are in the commit that shipped this page
        </p>
      </header>

      <ol className="demo-arcs">
        {ARCS.map((arc) => (
          <li key={arc.id} className="demo-arc">
            <div className="demo-arc-top">
              <span className="demo-arc-index mono">{arc.index}</span>
              <div className="demo-arc-heading">
                <h2 className="demo-arc-title">{arc.title}</h2>
                <p className="demo-arc-thesis">{arc.thesis}</p>
              </div>
              <button className="demo-arc-go" onClick={() => onGo(arc.start)}>
                {arc.startLabel}
                <ArrowRight size={13} strokeWidth={2} />
              </button>
            </div>

            <ol className="demo-steps">
              {arc.steps.map((step, i) => (
                <li key={`${arc.id}-${i}`}>
                  <span className="demo-step-mark" aria-hidden="true">
                    {arc.checked ? (
                      <CheckCircle2 size={12} strokeWidth={2} />
                    ) : (
                      <CircleDot size={12} strokeWidth={2} />
                    )}
                  </span>
                  <span className="demo-step-where mono">{step.where}</span>
                  <span className="demo-step-do">{step.do}</span>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ol>

      <footer className="demo-foot">
        <p>
          <strong>Say this out loud:</strong> identity is not yet verified — the browser supplies
          the actor id, and the kernel trusts it. Everything downstream of that (authority checks,
          evidence gates, provenance chain) is real. Better Auth + PostgreSQL is the next brick.
        </p>
      </footer>
    </div>
  );
}
