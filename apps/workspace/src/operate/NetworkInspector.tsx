import type { GEdge, GNode, RelationshipState } from './network-model';
import { EPISTEMIC_LABEL, RELATIONSHIP_LABEL } from './network-model';
import type { Epistemic } from './network-model';
import { Chip, ActionLink } from './ui';
import { toneForState, type EpistemicTone } from '../components/EpistemicUI';
import {
  ArrowRight,
  Building2,
  Check,
  Clock,
  Fingerprint,
  GitBranch,
  Network,
  ShieldCheck,
  Users,
  Wrench,
  X,
} from '../components/icons';

/* ==========================================================================
   The inspector. One entity, read completely, on the right of the graph.

   The order is deliberate and matches the question a reader actually has:
   what is this, what is its standing, what does it connect to, what work is
   it part of, where is that written down, and what may I do about it.
   ========================================================================== */

/** The standing of a fact, drawn with the same vocabulary as the rest of Operate. */
const STANDING_TONE: Record<Epistemic, EpistemicTone> = {
  confirmed: 'verified',
  self_reported: 'neutral',
  stale: 'federated',
  unknown: 'neutral',
  disputed: 'contested',
};

const KIND_TONE: Record<string, EpistemicTone> = {
  actor: 'authority',
  institution: 'authority',
  collective: 'authority',
  resource: 'federated',
  asset: 'federated',
  undertaking: 'verified',
  commitment: 'verified',
  claim: 'contested',
  knowledge: 'neutral',
  intention: 'contested',
  activity: 'neutral',
};

function KindIcon({ kind }: { kind: GNode['kind'] }) {
  if (kind === 'actor') return <Users size={13} aria-hidden="true" />;
  if (kind === 'institution' || kind === 'collective') return <Building2 size={13} aria-hidden="true" />;
  if (kind === 'resource' || kind === 'asset') return <Wrench size={13} aria-hidden="true" />;
  if (kind === 'undertaking' || kind === 'commitment') return <GitBranch size={13} aria-hidden="true" />;
  if (kind === 'claim' || kind === 'knowledge' || kind === 'intention' || kind === 'activity') {
    return <Network size={13} aria-hidden="true" />;
  }
  return <Network size={13} aria-hidden="true" />;
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="ni-field">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export function NodeInspector({
  node,
  edges,
  onSelectNode,
  onSelectEdge,
  onOpenUndertaking,
  onOpenRecords,
  onAction,
  busy,
  onClose,
}: {
  node: GNode;
  edges: GEdge[];
  onSelectNode: (id: string) => void;
  onSelectEdge: (id: string) => void;
  onOpenUndertaking: (undertakingId: string) => void;
  onOpenRecords: () => void;
  onAction: (node: GNode, actionId: string) => void;
  busy: boolean;
  onClose: () => void;
}) {
  return (
    <aside className="ni" aria-label={`Inspector — ${node.label}`}>
      <header className="ni-head">
        <span className="ni-kind" data-tone={KIND_TONE[node.kind] ?? 'neutral'}>
          <KindIcon kind={node.kind} />
          {node.kind}
        </span>
        <button className="ni-close" type="button" onClick={onClose} aria-label="Close inspector">
          <X size={13} />
        </button>
      </header>

      <div className="ni-title">
        <h2>{node.label}</h2>
        <p className="ni-sub">{node.sublabel}</p>
        {node.summary ? <p className="ni-summary">{node.summary}</p> : null}
      </div>

      {/* Identity and type — current status. */}
      <section className="ni-block">
        <h3>Identity and status</h3>
        <dl className="ni-fields">
          <Field label="Type" value={node.kind.replace(/_/g, ' ')} />
          <Field label="Structure" value={node.structure} />
          <Field label="Reference" value={node.refId} />
          <Field label="Current status" value={node.status} />
        </dl>
      </section>

      {/* Known capabilities or attributes, each with the standing of its evidence. */}
      <section className="ni-block">
        <h3>
          Known capabilities and attributes
          <span className="ni-count">{node.facts.length}</span>
        </h3>
        {node.facts.length === 0 ? (
          <p className="ni-none">
            Nothing is recorded about this entity. Its capabilities are <strong>unknown</strong>, not absent.
          </p>
        ) : (
          <ul className="ni-facts">
            {node.facts.map((item, index) => (
              <li key={`${item.label}-${index}`}>
                <span className="ni-fact-label">{item.label}</span>
                <span className="ni-fact-value">{item.value}</span>
                <Chip label={EPISTEMIC_LABEL[item.epistemic]} tone={STANDING_TONE[item.epistemic]} />
                <span className="ni-fact-basis">{item.basis}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="ni-caveat">
          A match here means <strong>possibly relevant</strong>. It is not availability, not trust, and not a
          recommendation. Nothing in this lens ranks a person or reads reliability from graph proximity.
        </p>
      </section>

      {/* Connected relationships. */}
      <section className="ni-block">
        <h3>
          Connected relationships
          <span className="ni-count">{edges.length}</span>
        </h3>
        {edges.length === 0 ? (
          <p className="ni-none">No relationship is recorded for this entity.</p>
        ) : (
          <ul className="ni-links">
            {edges.map((edge) => {
              const otherId = edge.source === node.id ? edge.target : edge.source;
              return (
                <li key={edge.id}>
                  <button type="button" className="ni-link" onClick={() => onSelectEdge(edge.id)}>
                    <span className="ni-link-rel">{edge.label}</span>
                    <Chip label={RELATIONSHIP_LABEL[edge.state]} tone={toneForState(edge.state)} />
                  </button>
                  <button type="button" className="ni-link-target" onClick={() => onSelectNode(otherId)}>
                    {edge.source === node.id ? 'to' : 'from'} ·{' '}
                    <span className="mono">{otherId.split(':')[1]}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Relevant undertakings. */}
      {node.undertakings.length > 0 ? (
        <section className="ni-block">
          <h3>
            Relevant undertakings
            <span className="ni-count">{node.undertakings.length}</span>
          </h3>
          <ul className="ni-links">
            {node.undertakings.map((undertaking) => (
              <li key={undertaking.id}>
                <button type="button" className="ni-link" onClick={() => onOpenUndertaking(undertaking.id)}>
                  <span className="ni-link-rel">{undertaking.title}</span>
                  <span className="ni-link-code mono">{undertaking.code}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Provenance and verification — where this came from. */}
      <section className="ni-block">
        <h3>Provenance and verification</h3>
        {node.provenance.count === 0 ? (
          <p className="ni-none">
            No entry in the hash chain names this record. It has not been sealed, so nothing about it is
            <strong> confirmed</strong>.
          </p>
        ) : (
          <dl className="ni-fields">
            <Field label="Ledger entries" value={String(node.provenance.count)} />
            <Field label="Last command" value={node.provenance.lastCommand ?? '—'} />
            <Field label="Last sealed" value={node.provenance.lastAt ?? '—'} />
            <Field
              label="Verification"
              value={node.provenance.verified ? 'A verification command is sealed against it' : 'Not independently verified'}
            />
            {node.provenance.seq !== null ? <Field label="Chain position" value={`seq ${node.provenance.seq}`} /> : null}
            {node.provenance.entryHash ? (
              <Field label="Entry hash" value={node.provenance.entryHash.slice(0, 16)} />
            ) : null}
          </dl>
        )}
        <div className="ni-prov-actions">
          <ActionLink onClick={onOpenRecords}>
            <Fingerprint size={12} aria-hidden="true" />
            Open the ledger
          </ActionLink>
        </div>
      </section>

      {/* Permitted actions — what the reader may do, and what the kernel will refuse. */}
      <section className="ni-block">
        <h3>Permitted actions</h3>
        {node.permittedActions.length === 0 ? (
          <p className="ni-none">You hold no permission that acts on this kind of record.</p>
        ) : (
          <ul className="ni-actions">
            {node.permittedActions.map((action) => (
              <li key={action.id}>
                <button
                  type="button"
                  className="ni-action"
                  disabled={!action.available || busy}
                  onClick={() => onAction(node, action.id)}
                  title={action.available ? action.detail : `Requires ${action.reason}`}
                >
                  <span className="ni-action-label">
                    {action.available ? <ArrowRight size={12} aria-hidden="true" /> : <Clock size={12} aria-hidden="true" />}
                    {action.label}
                  </span>
                  {action.available ? (
                    <span className="ni-action-detail">{action.detail}</span>
                  ) : (
                    <span className="ni-action-refused">Refused — requires {action.reason}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="ni-foot">
        <span className="ni-foot-mark" aria-hidden="true">
          <ShieldCheck size={12} />
        </span>
        Every fact above is read off a record. Where a record does not exist, this lens says so.
      </footer>
    </aside>
  );
}

/** An edge, explained: why it exists and where it is written down. */
export function EdgeInspector({
  edge,
  sourceLabel,
  targetLabel,
  onSelectNode,
  onClose,
}: {
  edge: GEdge;
  sourceLabel: string;
  targetLabel: string;
  onSelectNode: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <aside className="ni" aria-label="Relationship inspector">
      <header className="ni-head">
        <span className="ni-kind" data-tone={toneForState(edge.state)}>
          <GitBranch size={13} aria-hidden="true" />
          {edge.kind.replace(/_/g, ' ')}
        </span>
        <button className="ni-close" type="button" onClick={onClose} aria-label="Close inspector">
          <X size={13} />
        </button>
      </header>

      <div className="ni-title">
        <h2>{edge.label}</h2>
        <p className="ni-sub">
          <button type="button" className="ni-endpoint" onClick={() => onSelectNode(edge.source)}>
            {sourceLabel}
          </button>
          {' → '}
          <button type="button" className="ni-endpoint" onClick={() => onSelectNode(edge.target)}>
            {targetLabel}
          </button>
        </p>
      </div>

      <section className="ni-block">
        <h3>Why this relationship exists</h3>
        <p className="ni-why">{edge.why}</p>
        <dl className="ni-fields">
          <Field label="Relationship kind" value={edge.kind.replace(/_/g, ' ')} />
          <Field label="State" value={RELATIONSHIP_LABEL[edge.state as RelationshipState]} />
        </dl>
      </section>

      <section className="ni-block">
        <h3>Where it is recorded</h3>
        {edge.recordedIn.length === 0 ? (
          <p className="ni-none">
            This relationship is inferred from adjacent records. No single document authorises it.
          </p>
        ) : (
          <ul className="ni-recorded">
            {edge.recordedIn.map((item, index) => (
              <li key={`${item.label}-${index}`}>
                <span className="ni-recorded-label">{item.label}</span>
                <span className="ni-recorded-ref mono">{item.ref}</span>
              </li>
            ))}
          </ul>
        )}
        {edge.provenanceSeq !== null ? (
          <p className="ni-prov-line">
            <Check size={12} aria-hidden="true" />
            Sealed to the hash chain at seq {edge.provenanceSeq}.
          </p>
        ) : (
          <p className="ni-prov-line ni-prov-absent">
            <Clock size={12} aria-hidden="true" />
            Not sealed to the chain — the relationship is held, but not verified.
          </p>
        )}
      </section>

      <footer className="ni-foot">
        <span className="ni-foot-mark" aria-hidden="true">
          <ShieldCheck size={12} />
        </span>
        An edge is a claim about a record, not a judgement about a person.
      </footer>
    </aside>
  );
}