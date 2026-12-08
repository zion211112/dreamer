import { useEffect, useRef, useState } from 'react';
import type {
  Actor,
  CommandGate,
  Commitment,
  Claim,
  UndertakingDossier,
} from '../../shared/types';
import { personalWorkTemplate } from '../../shared/types';
import { ArrowRight, ChevronRight, Clock, ShieldCheck } from '../components/icons';
import {
  Chip,
  Empty,
  ErrorNote,
  Loading,
  money,
  shortDate,
  distanceTo,
  Tabs,
} from './ui';
import { deriveHandover } from './handover';

export type Strata =
  | 'commitments'
  | 'claims'
  | 'work'
  | 'evidence'
  | 'authority'
  | 'ledger'
  | 'handover';

/**
 * The undertaking dossier reads like a case file: what was authorised, who
 * promised what, what was claimed, what can be checked, and who may act next.
 */

function Gate({ gate }: { gate: CommandGate }) {
  return (
    <div className="op-entry" data-allowed={gate.allowed ? 'true' : 'false'}>
      <span className="op-entry-label">{gate.allowed ? 'Available' : 'Blocked'}</span>
      <div className="op-entry-body">
        <p className="op-entry-title">
          {gate.label}
          {gate.sodStatus === 'blocked_conflict' ? ' · separation of duties' : ''}
        </p>
        <p className="op-entry-text">
          {gate.allowed ? gate.consequence : gate.reasonIfBlocked ?? 'Not available to you.'}
        </p>
        <p className="op-entry-meta">
          Requires {gate.requiredAuthority}
          {gate.targetId ? ' · ' + gate.targetId : ''}
        </p>
      </div>
    </div>
  );
}

function ClaimEntry({ claim, actor }: { claim: Claim; actor: Actor }) {
  const own = claim.submittedBy === actor.id || claim.institutionId === actor.institutionId;
  return (
    <div className="op-entry">
      <span className="op-entry-label">{claim.code}</span>
      <div className="op-entry-body">
        <p className="op-entry-title">{claim.title}</p>
        <p className="op-entry-text">{claim.assertionText}</p>
        <div className="op-entry-chips">
          <Chip state={claim.assuranceState} />
          <Chip label={claim.claimType.replace(/_/g, ' ')} tone="neutral" />
          <Chip label={claim.reviewDisposition.replace(/_/g, ' ')} tone="neutral" />
          {own ? <Chip label="your institution" tone="federated" /> : null}
        </div>
        {claim.evidenceArtifacts.length > 0 ? (
          <ul className="op-artifacts">
            {claim.evidenceArtifacts.map((artifact) => (
              <li key={artifact.id}>
                <span className="op-mono">{artifact.kind.replace(/_/g, ' ')}</span>
                <span>{artifact.label}</span>
                <span className="op-mono op-hash">{artifact.sha256.slice(0, 12)}</span>
                {artifact.challenged ? <Chip label="challenged" tone="breach" /> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="op-entry-meta">No artifacts attached. A claim without evidence does not settle.</p>
        )}
        {claim.reviewNotes ? <p className="op-entry-meta">Review: {claim.reviewNotes}</p> : null}
        <p className="op-entry-meta">
          Observed {shortDate(claim.observedAt)} · recorded {shortDate(claim.recordedAt)} ·{' '}
          <span className="op-hash">payload {claim.payloadHash.slice(0, 16)}</span>
        </p>
      </div>
    </div>
  );
}

/**
 * The one form a new baseline actually needs: three answers in the person's own
 * words. Submitting writes them to the record and moves the undertaking on.
 */
function DeclareForm({
  onSubmit,
}: {
  onSubmit: (input: { capability: string; asset: string; need: string }) => Promise<void>;
}) {
  const [capability, setCapability] = useState('');
  const [asset, setAsset] = useState('');
  const [need, setNeed] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready =
    capability.trim().length > 1 && asset.trim().length > 1 && need.trim().length > 1;

  return (
    <form
      className="op-form op-declare"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!ready || busy) return;
        setBusy(true);
        setError(null);
        try {
          await onSubmit({
            capability: capability.trim(),
            asset: asset.trim(),
            need: need.trim(),
          });
          setCapability('');
          setAsset('');
          setNeed('');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'The kernel refused the declaration.');
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="op-form-head">
        <h2 className="op-section-title">Declare the three answers</h2>
        <span className="op-section-meta">This records what you have, not a promise to anyone</span>
      </div>
      <label className="op-field">
        <span>Capability</span>
        <input
          className="op-input"
          value={capability}
          onChange={(event) => setCapability(event.target.value)}
          placeholder="One thing you can do that someone would pay for"
          required
        />
      </label>
      <label className="op-field">
        <span>Asset</span>
        <input
          className="op-input"
          value={asset}
          onChange={(event) => setAsset(event.target.value)}
          placeholder="What you practise it on, and where it is"
          required
        />
      </label>
      <label className="op-field">
        <span>Need</span>
        <input
          className="op-input"
          value={need}
          onChange={(event) => setNeed(event.target.value)}
          placeholder="The one thing you need from the network"
          required
        />
      </label>
      {error ? <p className="op-form-error">{error}</p> : null}
      <div className="op-form-actions">
        <button className="op-btn" data-variant="primary" type="submit" disabled={!ready || busy}>
          {busy ? 'Declaring…' : 'Declare and move to Mobilise'}
        </button>
        <span className="op-section-meta">Marks the three criteria above satisfied</span>
      </div>
    </form>
  );
}

export function UndertakingDetail({
  dossier,
  loading,
  error,
  onBack,
  backLabel = 'My work',
  onRetry,
  actor,
  initialStrata,
  onDeclare,
  templateId,
}: {
  dossier: UndertakingDossier | null;
  loading: boolean;
  error: string | null;
  onBack: () => void;
  backLabel?: string;
  onRetry: () => void;
  actor: Actor;
  initialStrata?: Strata;
  onDeclare?: (input: { capability: string; asset: string; need: string }) => Promise<void>;
  /** The starting template this undertaking was opened from, when personal. */
  templateId?: string | null;
}) {
  // The template's suggested first step is the very next thing to do at the
  // declare stage. It is a suggestion, not a record: nothing is written until
  // the baseline is actually declared.
  const template = templateId ? personalWorkTemplate(templateId) : undefined;
  const [strata, setStrata] = useState<Strata>(initialStrata ?? 'commitments');
  const undertaking = dossier?.undertaking ?? null;
  const rootRef = useRef<HTMLDivElement | null>(null);

  // A reader arriving from Today should land on the stratum that needs them.
  useEffect(() => {
    setStrata(initialStrata ?? 'commitments');
    if (!initialStrata || !dossier) return;
    const timer = window.setTimeout(() => {
      rootRef.current?.querySelector<HTMLElement>('.op-tabs')?.scrollIntoView({ block: 'start' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [initialStrata, dossier?.undertaking.id]);

  return (
    <div className="op" ref={rootRef}>
      <button className="op-back" type="button" onClick={onBack}>
        <ChevronRight size={11} style={{ transform: 'rotate(180deg)' }} aria-hidden="true" />
        {backLabel}
      </button>

      {loading && !dossier ? <Loading rows={6} /> : null}
      {error ? <ErrorNote message={error} onRetry={onRetry} /> : null}

      {undertaking && dossier ? (
        <>
          <header className="op-detail-head">
            <p className="op-eyebrow">
              <span>{undertaking.code}</span>
              <span className="op-eyebrow-sep" aria-hidden="true">/</span>
              <span>{undertaking.currentStage.replace(/_/g, ' ')}</span>
            </p>
            <h1 className="op-detail-title">{undertaking.title}</h1>
            <p className="op-detail-purpose">{undertaking.purpose}</p>
            <div className="op-und-chips">
              <Chip state={undertaking.lifecycleState} />
              <Chip state={undertaking.obligationState} />
              <Chip state={undertaking.executionState} />
              <Chip state={undertaking.assuranceState} />
              {dossier.redactedCount > 0 ? (
                <Chip
                  label={dossier.redactedCount + (dossier.redactedCount === 1 ? ' record withheld' : ' records withheld')}
                  tone="neutral"
                />
              ) : null}
            </div>
          </header>

          <dl className="op-facts">
            <div className="op-fact">
              <dt>Lead</dt>
              <dd>{undertaking.leadInstitutionId}</dd>
            </div>
            <div className="op-fact">
              <dt>Accountable</dt>
              <dd>{dossier.undertaking.accountableActorId}</dd>
            </div>
            <div className="op-fact">
              <dt>Envelope</dt>
              <dd>{money(undertaking.budgetEnvelopeKes, undertaking.budgetRedacted)}</dd>
            </div>
            <div className="op-fact">
              <dt>ERP reference</dt>
              <dd>{undertaking.externalErpRef ?? 'Not linked'}</dd>
            </div>
          </dl>

          <blockquote className="op-quote" style={{ marginTop: 22 }}>
            {undertaking.mandateText}
          </blockquote>

          {undertaking.acceptanceCriteria.length > 0 ? (
            <ul className="op-criteria">
              {undertaking.acceptanceCriteria.map((criterion) => (
                <li key={criterion.id} data-met={criterion.satisfied ? 'true' : 'false'}>
                  <span className="op-criteria-mark" aria-hidden="true">{criterion.satisfied ? '✓' : '·'}</span>
                  <span>
                    {criterion.label}
                    {criterion.standardRef ? <span className="op-meta"> {criterion.standardRef}</span> : null}
                    {criterion.statement ? (
                      <span className="op-criteria-statement">{criterion.statement}</span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}

          {onDeclare && undertaking.currentStage === 'declare' && undertaking.accountableActorId === actor.id ? (
            <>
              {template ? (
                <div className="op-first-action" data-template={template.id}>
                  <span className="op-first-action-label">Next step · {template.name}</span>
                  <p className="op-first-action-text">{template.firstAction}</p>
                  <p className="op-entry-meta">
                    A suggestion, not a record. Nothing is written until you declare the baseline below.
                  </p>
                </div>
              ) : null}
              <DeclareForm onSubmit={onDeclare} />
            </>
          ) : null}

          <Tabs
            label="Undertaking strata"
            value={strata}
            onChange={setStrata}
            panelId="strata-panel"
            tabs={[
              { value: 'commitments', label: 'Commitments', count: dossier.commitments.length },
              { value: 'claims', label: 'Claims', count: dossier.claims.length },
              { value: 'work', label: 'Work log', count: dossier.activities.length },
              {
                value: 'evidence',
                label: 'Evidence',
                count: dossier.claims.reduce((total, claim) => total + claim.evidenceArtifacts.length, 0),
              },
              { value: 'authority', label: 'Authority', count: dossier.availableCommands.length },
              { value: 'ledger', label: 'Ledger', count: dossier.provenance.length },
              {
                value: 'handover',
                label: 'Handover',
                count: 1,
              },
            ]}
          />

          <div id="strata-panel" role="tabpanel" aria-label="Undertaking strata">

          {strata === 'commitments' ? (
            dossier.commitments.length === 0 ? (
              <Empty title="No commitments bound yet." hint="An undertaking without a promise is only an intention." />
            ) : (
              <div className="op-entries">
                {dossier.commitments.map((commitment: Commitment) => (
                  <div className="op-entry" key={commitment.id}>
                    <span className="op-entry-label">{commitment.code}</span>
                    <div className="op-entry-body">
                      <p className="op-entry-title">{commitment.title}</p>
                      <p className="op-entry-text">{commitment.deliverableSummary}</p>
                      <div className="op-entry-chips">
                        <Chip state={commitment.obligationState} />
                        <Chip label={money(commitment.amountKes)} tone="neutral" />
                      </div>
                      <p className="op-entry-meta">
                        {commitment.promisorInstitutionId} → {commitment.promiseeInstitutionId} · due{' '}
                        {shortDate(commitment.dueDate)} ({distanceTo(commitment.dueDate)})
                      </p>
                      {commitment.terms.length > 0 ? (
                        <ul className="op-terms">
                          {commitment.terms.map((term) => (
                            <li key={term}>{term}</li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : null}

          {strata === 'claims' ? (
            dossier.claims.length === 0 ? (
              <Empty title="Nothing has been claimed here." hint="The work is still in progress, or nobody has asserted completion." />
            ) : (
              <div className="op-entries">
                {dossier.claims.map((claim) => (
                  <ClaimEntry claim={claim} actor={actor} key={claim.id} />
                ))}
              </div>
            )
          ) : null}

          {strata === 'work' ? (
            dossier.activities.length === 0 ? (
              <Empty title="No field activity recorded." hint="Field logs, inspections and handovers appear here as they are synced." />
            ) : (
              <div className="op-entries">
                {dossier.activities.map((activity) => (
                  <div className="op-entry" key={activity.id}>
                    <span className="op-entry-label">{activity.code}</span>
                    <div className="op-entry-body">
                      <p className="op-entry-title">{activity.workPackageTitle}</p>
                      <p className="op-entry-text">{activity.summary}</p>
                      <div className="op-entry-chips">
                        <Chip state={activity.executionState} />
                        <Chip label={activity.activityType.replace(/_/g, ' ')} tone="neutral" />
                        {activity.syncConflict && !activity.syncConflict.resolved ? (
                          <Chip label="sync conflict" tone="contested" />
                        ) : null}
                      </div>
                      <p className="op-entry-meta">
                        <Clock size={10} aria-hidden="true" /> {shortDate(activity.observedAt)} ·{' '}
                        {activity.locationCoords || 'location not recorded'}
                        {activity.attachments.length > 0
                          ? ' · ' + activity.attachments.length + ' attachments'
                          : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : null}

          {strata === 'evidence' ? (
            <div className="op-entries">
              {dossier.claims.flatMap((claim) =>
                claim.evidenceArtifacts.map((artifact) => (
                  <div className="op-entry" key={artifact.id}>
                    <span className="op-entry-label">{artifact.kind.replace(/_/g, ' ')}</span>
                    <div className="op-entry-body">
                      <p className="op-entry-title">{artifact.label}</p>
                      {artifact.summary && artifact.summary !== artifact.label ? (
                        <p className="op-entry-text">{artifact.summary}</p>
                      ) : null}
                      <p className="op-entry-meta op-hash" title={artifact.sha256}>
                        sha256 {artifact.sha256.slice(0, 16)}…
                      </p>
                      <div className="op-entry-chips">
                        <Chip label={claim.code} tone="neutral" />
                        <Chip state={claim.assuranceState} />
                        {artifact.challenged ? <Chip label="challenged" tone="breach" /> : null}
                      </div>
                    </div>
                  </div>
                ))
              )}
              {dossier.claims.every((claim) => claim.evidenceArtifacts.length === 0) ? (
                <Empty title="No evidence attached to any claim." hint="That is not a bug in the view: it means nothing here can settle yet." />
              ) : null}
            </div>
          ) : null}

          {strata === 'authority' ? (
            <>
              <div className="op-entries">
                {dossier.availableCommands.map((gate) => (
                  <Gate gate={gate} key={gate.command + (gate.targetId ?? '')} />
                ))}
              </div>
              {dossier.availableCommands.length === 0 ? (
                <Empty
                  title="Nothing for you to sign here."
                  hint="Authority is recorded per actor, not per role title. When the stage turns, the gates you hold appear here."
                />
              ) : null}
              <p className="op-note">
                <ShieldCheck size={12} aria-hidden="true" /> Blocked gates are shown on purpose. A
                workspace that hides what you cannot do invites people to look for a way around it.
              </p>
            </>
          ) : null}

          {strata === 'ledger' ? (
            <div className="op-entries">
              {dossier.provenance.map((entry) => (
                <div className="op-entry" key={entry.id}>
                  <span className="op-entry-label">
                    {String(entry.seq).padStart(4, '0')} · {shortDate(entry.createdAt)}
                  </span>
                  <div className="op-entry-body">
                    <p className="op-entry-title">{entry.rationale}</p>
                    <p className="op-entry-meta op-hash">
                      {entry.commandName} · {entry.actorId} · {entry.entryHash.slice(0, 16)}
                    </p>
                  </div>
                </div>
              ))}
              {dossier.provenance.length === 0 ? (
                <Empty title="No entries yet." hint="Every governed action appends here, in sequence." />
              ) : null}
            </div>
          ) : null}

          {strata === 'handover' ? (
            <HandoverPanel
              dossier={dossier}
              templateId={templateId}
            />
          ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

/**
 * The handover is a derived summary of the record, not a new stratum: what
 * cleared, what remains, the evidence that stands, and who picks it up next
 * (only when that is recorded). Copying it puts a portable brief on the
 * clipboard. Nothing is invented — gaps say "not recorded".
 */
function HandoverPanel({ dossier, templateId }: { dossier: UndertakingDossier; templateId?: string | null }) {
  const [copied, setCopied] = useState(false);
  // The dossier does not carry the institution/actor label set, so resolve a
  // recorded owner id to a legible, id-free label by cleaning the prefix.
  const nameOf = (id: string) => {
    const cleaned = id.replace(/^INST-/, '').replace(/-$/, '');
    if (!cleaned) return id;
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  };
  // The dossier's own record recovers the template; the passed templateId is
  // only a hint for an undertaking opened this session.
  const handover = deriveHandover(dossier, nameOf, templateId);
  const template = handover.template;

  async function copy() {
    if (!navigator?.clipboard) return;
    try {
      await navigator.clipboard.writeText(handover.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable — the text is visible in the view */
    }
  }

  return (
    <div className="op-handover">
      <div className="op-handover-actions">
        <button className="op-btn" data-variant="quiet" type="button" onClick={copy}>
          {copied ? 'Copied' : 'Copy handover summary'}
        </button>
        {template ? <span className="op-section-meta">{template.name} format</span> : null}
      </div>

      <div className="op-handover-line">
        <span className="op-handover-key">Accomplished</span>
        <span className="op-handover-value">
          {handover.accomplished.length ? handover.accomplished.join(' · ') : 'Nothing recorded yet.'}
        </span>
      </div>

      <div className="op-handover-line">
        <span className="op-handover-key">Remains</span>
        <span className="op-handover-value">
          {handover.remains.length ? handover.remains.join(' · ') : 'Nothing open.'}
        </span>
      </div>

      <div className="op-handover-line">
        <span className="op-handover-key">Evidence</span>
        <span className="op-handover-value">
          {handover.evidence.length ? handover.evidence.join(' · ') : 'None attached yet.'}
        </span>
      </div>

      <div className="op-handover-next" data-has-owner={handover.nextOwner ? 'true' : 'false'}>
        <span className="op-handover-key">Next</span>
        <p className="op-handover-value">
          <span className="op-handover-owner">{handover.nextOwner ?? 'The accountable holder'}</span>{' '}
          {handover.nextAction ? '· ' + handover.nextAction : ''}
        </p>
      </div>

      <p className="op-note">
        A derived brief from the governed record: it names what is evidenced and leaves every gap
        explicit. It is not a new record and it cannot settle a claim by itself.
      </p>
    </div>
  );
}

export function DossierLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button className="op-btn" data-variant="quiet" type="button" onClick={onClick}>
      {label}
      <ArrowRight size={12} aria-hidden="true" />
    </button>
  );
}
