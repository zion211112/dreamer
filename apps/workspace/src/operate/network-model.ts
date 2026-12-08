import type {
  Actor,
  BootstrapPayload,
  Claim,
  Commitment,
  ProvenanceEntry,
  VisibilityScope,
} from '../../shared/types';

/* ==========================================================================
   NETWORK — the relationship and capacity lens.

   This module is pure: it reads the bootstrap payload and returns a graph.
   No React, no DOM, no cytoscape. The surface decides how to draw it.

   Three rules this file exists to keep:

   1. One set of records, five projections. Explore, Actors, Capacity,
      Dependencies and Relationships are the same operational records read
      five ways. Nothing here opens a second database or a second truth.

   2. A capability match means "possibly relevant". Nothing in this file
      ranks a person, scores a trust, or infers reliability from how close
      two nodes happen to sit in the graph. Every fact carries the standing
      of its own evidence — unknown, stale, self-reported or confirmed —
      and that standing is read off the record, never guessed.

   3. Proximity is not permission. An entity only enters the graph when the
      session actor is allowed to see it, decided by visibility scope here
      and by the server's redaction upstream.
   ========================================================================== */

/** The five projections of the same records. Explore is the landing view. */
export type NetworkView = 'explore' | 'actors' | 'capacity' | 'dependencies' | 'relationships';

export const NETWORK_VIEWS: Array<{ id: NetworkView; label: string; question: string }> = [
  { id: 'explore', label: 'Explore', question: 'How is everything connected?' },
  { id: 'actors', label: 'Actors', question: 'Who participates and what can they contribute?' },
  { id: 'capacity', label: 'Capacity', question: 'Which resources and capabilities exist?' },
  { id: 'dependencies', label: 'Dependencies', question: 'What is needed, constrained or unconnected?' },
  { id: 'relationships', label: 'Relationships', question: 'Which connections are established, proposed, expired or disputed?' },
];

/** Where an entity sits in the ontology's six structures. */
export type Structure = 'actors' | 'resources' | 'intentions' | 'commitments' | 'activity' | 'knowledge';

export type EntityKind =
  | 'actor'
  | 'institution'
  | 'collective'
  | 'resource'
  | 'asset'
  | 'undertaking'
  | 'commitment'
  | 'claim'
  | 'knowledge'
  | 'intention'
  | 'activity';

/**
 * The standing of a fact, read off the record that carries it.
 * `disputed` is kept separate because a challenged claim is not merely
 * unconfirmed — the network holds two accounts and says so.
 */
export type Epistemic = 'confirmed' | 'self_reported' | 'stale' | 'unknown' | 'disputed';

export const EPISTEMIC_LABEL: Record<Epistemic, string> = {
  confirmed: 'Confirmed',
  self_reported: 'Self-reported',
  stale: 'Stale',
  unknown: 'Unknown',
  disputed: 'Disputed',
};

/** One declared or recorded fact, with the standing of its evidence. */
export interface Fact {
  label: string;
  value: string;
  epistemic: Epistemic;
  /** Where the standing came from, in plain words. */
  basis: string;
}

export interface ProvenanceSummary {
  count: number;
  lastCommand: string | null;
  lastAt: string | null;
  /** A verification command sealed against this entity in the hash chain. */
  verified: boolean;
  entryHash: string | null;
  seq: number | null;
}

/** An action the session actor may take on this entity, or why they may not. */
export interface PermittedAction {
  id: string;
  label: string;
  available: boolean;
  /** Named permission the actor does not hold, when the action is refused. */
  reason?: string;
  detail: string;
}

export interface UndertakingRef {
  id: string;
  code: string;
  title: string;
}

export interface GNode {
  /** Graph-unique id: `kind:refId`. */
  id: string;
  kind: EntityKind;
  refId: string;
  structure: Structure;
  label: string;
  sublabel: string;
  status: string;
  /** The short line the inspector leads with. */
  summary: string;
  facts: Fact[];
  undertakings: UndertakingRef[];
  provenance: ProvenanceSummary;
  permittedActions: PermittedAction[];
  /** Set on the node the graph was opened from. */
  root?: boolean;
}

export type RelationshipState = 'established' | 'proposed' | 'expired' | 'disputed';

export const RELATIONSHIP_LABEL: Record<RelationshipState, string> = {
  established: 'Established',
  proposed: 'Proposed',
  expired: 'Expired',
  disputed: 'Disputed',
};

/** Where a relationship is written down — the evidence or the authorisation. */
export interface RecordedIn {
  label: string;
  ref: string;
  /** Kernel command or record code that put it there. */
  href?: string;
}

export interface GEdge {
  id: string;
  source: string;
  target: string;
  /** Relationship kind, typed and attributable. */
  kind: string;
  label: string;
  state: RelationshipState;
  /** Why this relationship exists, in one sentence read off the record. */
  why: string;
  recordedIn: RecordedIn[];
  provenanceSeq: number | null;
}

export interface GraphModel {
  nodes: Map<string, GNode>;
  edges: GEdge[];
  /** Adjacency for the immediate-neighbourhood read. */
  neighbours: Map<string, Array<{ edge: GEdge; other: string }>>;
  rootId: string | null;
}

/** How long an unrefreshed record may sit before it is called stale. */
const STALE_AFTER_DAYS = 90;

/** Commands that constitute an independent verification in the hash chain. */
const VERIFICATION_COMMANDS = new Set([
  'verify_claim',
  'adjudicate_dispute',
  'challenge_claim',
  'submit_contradictory_claim',
  'resolve_sync_conflict',
]);

/* -------------------------------------------------------------------------- */
/* Reading the standing of a fact                                              */
/* -------------------------------------------------------------------------- */

const DAY_MS = 86_400_000;

function ageInDays(iso: string | null | undefined, now: number): number {
  if (!iso) return Number.POSITIVE_INFINITY;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return Number.POSITIVE_INFINITY;
  return (now - t) / DAY_MS;
}

function shortHash(hash: string | null | undefined): string {
  if (!hash) return '—';
  return hash.slice(0, 10);
}

/**
 * An index of the hash chain by the entity it was sealed against. The chain
 * is append-only and every entry names the command, the actor and the hash
 * it links to, so it is the only honest source for "where did this come from".
 */
export function indexProvenance(entries: ProvenanceEntry[]): Map<string, ProvenanceEntry[]> {
  const byEntity = new Map<string, ProvenanceEntry[]>();
  for (const entry of entries) {
    const key = entry.entityId;
    const list = byEntity.get(key);
    if (list) list.push(entry);
    else byEntity.set(key, [entry]);
  }
  for (const list of byEntity.values()) list.sort((a, b) => a.seq - b.seq);
  return byEntity;
}

function summariseProvenance(
  entries: ProvenanceEntry[] | undefined,
  now: number
): ProvenanceSummary {
  if (!entries || entries.length === 0) {
    return { count: 0, lastCommand: null, lastAt: null, verified: false, entryHash: null, seq: null };
  }
  const last = entries[entries.length - 1];
  return {
    count: entries.length,
    lastCommand: last.commandName,
    lastAt: last.createdAt,
    verified: entries.some((e) => VERIFICATION_COMMANDS.has(e.commandName)),
    entryHash: last.entryHash,
    seq: last.seq,
  };
}

/**
 * The standing of a capability, certification or attribute.
 *
 * confirmed   — an independent verification command is sealed against the
 *               entity, or a claim about it was accepted on review.
 * disputed    — the network holds a challenged claim or a contradictory
 *               account about it. Two accounts, both kept.
 * self_reported — the entity says so about itself and nobody has checked.
 * stale       — the last entry in the chain is older than the window.
 * unknown     — there is no record at all.
 */
function standingOf(
  refId: string,
  provenance: Map<string, ProvenanceEntry[]>,
  claims: Claim[],
  now: number
): { epistemic: Epistemic; basis: string } {
  const entries = provenance.get(refId);
  const aboutIt = claims.filter((c) => c.undertakingId === refId || c.commitmentId === refId);
  const challenged = aboutIt.some(
    (c) => c.reviewDisposition === 'challenged' || c.claimType === 'contradictory_account'
  );
  if (challenged) {
    return { epistemic: 'disputed', basis: 'A claim about this record is under challenge.' };
  }
  if (aboutIt.some((c) => c.reviewDisposition === 'accepted')) {
    return { epistemic: 'confirmed', basis: 'An accepted claim was sealed against this record.' };
  }
  if (entries && entries.some((e) => VERIFICATION_COMMANDS.has(e.commandName))) {
    return { epistemic: 'confirmed', basis: 'A verification command is sealed in the hash chain.' };
  }
  if (!entries || entries.length === 0) {
    return { epistemic: 'unknown', basis: 'No entry in the ledger names this record.' };
  }
  const last = entries[entries.length - 1];
  if (ageInDays(last.createdAt, now) > STALE_AFTER_DAYS) {
    return {
      epistemic: 'stale',
      basis: `Last sealed ${Math.round(ageInDays(last.createdAt, now))} days ago by ${last.commandName}.`,
    };
  }
  return { epistemic: 'self_reported', basis: 'Declared by its own holder; not independently checked.' };
}

function fact(
  label: string,
  value: string | null | undefined,
  standing: { epistemic: Epistemic; basis: string }
): Fact | null {
  if (value === null || value === undefined || value === '' || value === '—') return null;
  return { label, value: String(value), epistemic: standing.epistemic, basis: standing.basis };
}

/** Whether the session actor is allowed to see a scoped record at all. */
export function isVisible(
  scope: VisibilityScope | undefined,
  actor: Actor,
  ownerId: string | null | undefined
): boolean {
  if (!scope) return true;
  if (scope === 'public_commons') return true;
  if (scope === 'institutional_private') {
    return ownerId === actor.institutionId || ownerId === actor.id;
  }
  // bilateral and undertaking_scoped records belong to work the actor is party
  // to; the graph only carries those it can already name an actor for.
  return true;
}

/* -------------------------------------------------------------------------- */
/* Permitted actions                                                            */
/* -------------------------------------------------------------------------- */

/**
 * What the session actor may do from here, named with the permission the
 * kernel will ask for. A refused action is stated, not hidden: the graph is
 * honest about the edges of the reader's own authority.
 */
function actionsFor(
  kind: EntityKind,
  actor: Actor
): PermittedAction[] {
  const holds = (permission: string) => actor.permissions.includes(permission);
  const all: Array<PermittedAction & { kinds: EntityKind[] }> = [
    {
      id: 'offer',
      label: 'Offer to contribute',
      kinds: ['undertaking'],
      available: holds('submit_offer'),
      reason: holds('submit_offer') ? undefined : 'submit_offer',
      detail: 'Records a proposed commitment against this work. It appears here as proposed until the lead accepts it.',
    },
    {
      id: 'connect',
      label: 'Propose a connection',
      kinds: ['actor', 'institution', 'collective', 'resource', 'asset'],
      available: holds('report_need'),
      reason: holds('report_need') ? undefined : 'report_need',
      detail: 'Files an intention asking that these two be linked. Nothing is bound until someone with authority accepts.',
    },
    {
      id: 'record',
      label: 'Record what you learned',
      kinds: ['undertaking', 'commitment', 'claim', 'activity', 'resource', 'knowledge'],
      available: holds('publish_knowledge'),
      reason: holds('publish_knowledge') ? undefined : 'publish_knowledge',
      detail: 'Publishes a knowledge record sealed to the ledger, attributed to you.',
    },
    {
      id: 'verify',
      label: 'Ask for verification',
      kinds: ['claim'],
      available: holds('verify_claim'),
      reason: holds('verify_claim') ? undefined : 'verify_claim',
      detail: 'Routes the claim to an independent verifier. Separation of duties is enforced by the kernel.',
    },
    {
      id: 'log',
      label: 'Log field activity',
      kinds: ['undertaking', 'commitment', 'resource'],
      available: holds('log_field_activity'),
      reason: holds('log_field_activity') ? undefined : 'log_field_activity',
      detail: 'Writes an activity record against this work, with its own evidence attachments.',
    },
  ];
  return all
    .filter((a) => a.kinds.includes(kind))
    .map(({ kinds: _kinds, ...action }) => action);
}

function emptyProvenance(): ProvenanceSummary {
  return { count: 0, lastCommand: null, lastAt: null, verified: false, entryHash: null, seq: null };
}

function nodeId(kind: EntityKind, refId: string): string {
  return `${kind}:${refId}`;
}

/* -------------------------------------------------------------------------- */
/* Building the graph                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Reads the bootstrap payload into one graph. Every node names the records it
 * is allowed to carry and the standing of each of them; every edge says why it
 * exists and where it is written down.
 */
export function buildGraph(payload: BootstrapPayload, now = Date.now()): GraphModel {
  const actor = payload.currentActor;
  const prov = indexProvenance(payload.provenance);
  const nodes = new Map<string, GNode>();
  const edges: GEdge[] = [];

  const standing = (refId: string) => standingOf(refId, prov, payload.claims, now);

  const add = (node: GNode) => {
    nodes.set(node.id, node);
  };

  const ref = (id: string): UndertakingRef | null => {
    const u = payload.undertakings.find((x) => x.id === id);
    return u ? { id: u.id, code: u.code, title: u.title } : null;
  };

  /* -- Institutions -------------------------------------------------------- */
  for (const inst of payload.institutions) {
    const s = standing(inst.id);
    add({
      id: nodeId('institution', inst.id),
      kind: 'institution',
      refId: inst.id,
      structure: 'actors',
      label: inst.name,
      sublabel: inst.code,
      status: inst.jurisdiction,
      summary: `${inst.kind.replace(/_/g, ' ')} · ${inst.jurisdiction}`,
      facts: [
        fact('Kind', inst.kind.replace(/_/g, ' '), s)!,
        fact('Jurisdiction', inst.jurisdiction, s)!,
        fact('Key fingerprint', shortHash(inst.publicKeyFingerprint), s)!,
      ].filter(Boolean) as Fact[],
      undertakings: payload.undertakings
        .filter((u) => u.leadInstitutionId === inst.id)
        .map((u) => ({ id: u.id, code: u.code, title: u.title })),
      provenance: summariseProvenance(prov.get(inst.id), now),
      permittedActions: actionsFor('institution', actor),
    });
  }

  /* -- People, crews, verifiers -------------------------------------------- */
  for (const person of payload.actors) {
    const s = standing(person.id);
    const facts: Fact[] = [];
    for (const capability of person.capabilities) {
      facts.push({
        label: 'Capability',
        value: capability,
        epistemic: s.epistemic === 'unknown' ? 'self_reported' : s.epistemic,
        basis:
          s.epistemic === 'confirmed'
            ? 'Confirmed by a sealed verification against this actor.'
            : 'Listed by the actor. A match here means possibly relevant, nothing more.',
      });
    }
    for (const certification of person.certifications) {
      facts.push({
        label: 'Certification',
        value: certification,
        epistemic: s.epistemic === 'confirmed' ? 'confirmed' : 'self_reported',
        basis:
          s.epistemic === 'confirmed'
            ? 'A claim about this certification was accepted on review.'
            : 'Held on the actor\u2019s own record; not independently checked.',
      });
    }
    facts.push({
      label: 'Role',
      value: person.role,
      epistemic: 'self_reported',
      basis: 'Set by the institution that authorised the actor.',
    });
    add({
      id: nodeId('actor', person.id),
      kind: 'actor',
      refId: person.id,
      structure: 'actors',
      label: person.name,
      sublabel: person.monogram,
      status: person.actorType === 'human' ? 'Participant' : person.actorType.replace(/_/g, ' '),
      summary: person.summary,
      facts,
      undertakings: payload.undertakings
        .filter((u) => u.accountableActorId === person.id)
        .map((u) => ({ id: u.id, code: u.code, title: u.title })),
      provenance: summariseProvenance(prov.get(person.id), now),
      permittedActions: actionsFor('actor', actor),
    });
  }

  /* -- Collectives ---------------------------------------------------------- */
  for (const collective of payload.human.collectives) {
    const s = standing(collective.id);
    add({
      id: nodeId('collective', collective.id),
      kind: 'collective',
      refId: collective.id,
      structure: 'actors',
      label: collective.name,
      sublabel: collective.code,
      status: collective.openToJoin ? 'Open to join' : 'Closed',
      summary: `${collective.kind} · ${collective.region} · ${collective.memberCount} members`,
      facts: [
        fact('Purpose', collective.purpose, s)!,
        fact('Members', String(collective.memberCount), s)!,
        fact('Region', collective.region, s)!,
      ].filter(Boolean) as Fact[],
      undertakings: [],
      provenance: summariseProvenance(prov.get(collective.id), now),
      permittedActions: actionsFor('collective', actor),
    });
  }

  /* -- Resources and assets -------------------------------------------------- */
  for (const resource of payload.resources) {
    const s = standing(resource.id);
    add({
      id: nodeId('resource', resource.id),
      kind: 'resource',
      refId: resource.id,
      structure: 'resources',
      label: resource.name,
      sublabel: resource.code,
      status: resource.conditionState.replace(/_/g, ' '),
      summary: `${resource.resourceType.replace(/_/g, ' ')} · ${resource.location}`,
      facts: [
        fact('Condition', resource.conditionState.replace(/_/g, ' '), s)!,
        fact('Available', `${resource.availableQty} ${resource.unit}`, s)!,
        fact('Location', resource.location, s)!,
        ...resource.capabilityTags.map((tag) => ({
          label: 'Capability tag',
          value: tag,
          epistemic: s.epistemic === 'confirmed' ? ('confirmed' as Epistemic) : ('self_reported' as Epistemic),
          basis: 'Recorded against the resource. A tag match means possibly relevant, nothing more.',
        })),
      ].filter(Boolean) as Fact[],
      undertakings: payload.encumbrances
        .filter((e) => e.resourceId === resource.id)
        .map((e) => ref(e.undertakingId))
        .filter(Boolean) as UndertakingRef[],
      provenance: summariseProvenance(prov.get(resource.id), now),
      permittedActions: actionsFor('resource', actor),
    });
  }

  for (const asset of payload.human.assets) {
    const s = standing(asset.id);
    add({
      id: nodeId('asset', asset.id),
      kind: 'asset',
      refId: asset.id,
      structure: 'resources',
      label: asset.name,
      sublabel: asset.code,
      status: `${asset.progressPct}% built`,
      summary: `${asset.category.replace(/_/g, ' ')} · owned by ${asset.ownerName}`,
      facts: [
        fact('Tagline', asset.tagline, s)!,
        fact('Progress', `${asset.progressPct}%`, s)!,
        fact('Funding raised', `KES ${asset.fundingRaisedKes.toLocaleString()} of ${asset.fundingGoalKes.toLocaleString()}`, s)!,
        fact('Open roles', asset.openRoles.join(', '), {
          epistemic: 'self_reported',
          basis: 'Roles the owner is recruiting for. Stated by the owner.',
        }),
      ].filter(Boolean) as Fact[],
      undertakings: [],
      provenance: summariseProvenance(prov.get(asset.id), now),
      permittedActions: actionsFor('asset', actor),
    });
  }

  /* -- Undertakings ---------------------------------------------------------- */
  for (const undertaking of payload.undertakings) {
    if (!isVisible('undertaking_scoped', actor, undertaking.leadInstitutionId)) continue;
    const s = standing(undertaking.id);
    add({
      id: nodeId('undertaking', undertaking.id),
      kind: 'undertaking',
      refId: undertaking.id,
      structure: 'intentions',
      label: undertaking.title,
      sublabel: undertaking.code,
      status: `${undertaking.currentStage.replace(/_/g, ' ')} · ${undertaking.lifecycleState}`,
      summary: undertaking.purpose,
      facts: [
        fact('Stage', undertaking.currentStage.replace(/_/g, ' '), s)!,
        fact('Mandate', undertaking.mandateText, s)!,
        fact(
          'Budget envelope',
          undertaking.budgetRedacted ? 'Redacted for your scope' : `KES ${(undertaking.budgetEnvelopeKes ?? 0).toLocaleString()}`,
          undertaking.budgetRedacted
            ? { epistemic: 'unknown', basis: 'The kernel redacted this figure at your scope.' }
            : s
        )!,
        fact('Participating institutions', String(undertaking.participatingInstitutionIds.length), s)!,
      ].filter(Boolean) as Fact[],
      undertakings: [{ id: undertaking.id, code: undertaking.code, title: undertaking.title }],
      provenance: summariseProvenance(prov.get(undertaking.id), now),
      permittedActions: actionsFor('undertaking', actor),
    });
  }

  /* -- Commitments ------------------------------------------------------------ */
  for (const commitment of payload.commitments) {
    if (!isVisible(commitment.visibilityScope, actor, commitment.promisorInstitutionId)) continue;
    const s = standing(commitment.id);
    const overdue = ageInDays(commitment.dueDate, now) > 0;
    const settled = /fulfil|complete|accept|deliver/i.test(commitment.obligationState);
    add({
      id: nodeId('commitment', commitment.id),
      kind: 'commitment',
      refId: commitment.id,
      structure: 'commitments',
      label: commitment.title,
      sublabel: commitment.code,
      status: commitment.obligationState.replace(/_/g, ' '),
      summary: commitment.deliverableSummary,
      facts: [
        fact('Obligation', commitment.obligationState.replace(/_/g, ' '), s)!,
        fact('Due', commitment.dueDate, s)!,
        fact('Scope', commitment.visibilityScope.replace(/_/g, ' '), s)!,
        fact(
          'Amount',
          commitment.amountKes === null ? 'Unpriced' : `KES ${commitment.amountKes.toLocaleString()}`,
          s
        )!,
      ].filter(Boolean) as Fact[],
      undertakings: [ref(commitment.undertakingId)].filter(Boolean) as UndertakingRef[],
      provenance: summariseProvenance(prov.get(commitment.id), now),
      permittedActions: actionsFor('commitment', actor),
    });
    void overdue;
    void settled;
  }

  /* -- Claims ------------------------------------------------------------------ */
  for (const claim of payload.claims) {
    if (!isVisible(claim.visibilityScope, actor, claim.institutionId)) continue;
    const s = standing(claim.id);
    add({
      id: nodeId('claim', claim.id),
      kind: 'claim',
      refId: claim.id,
      structure: 'knowledge',
      label: claim.title,
      sublabel: claim.code,
      status: `${claim.claimType.replace(/_/g, ' ')} · ${claim.reviewDisposition}`,
      summary: claim.assertionText,
      facts: [
        fact('Assertion', claim.assertionText, s)!,
        fact('Disposition', claim.reviewDisposition, s)!,
        fact('Evidence artefacts', String(claim.evidenceArtifacts.length), s)!,
        fact('Payload hash', shortHash(claim.payloadHash), s)!,
      ].filter(Boolean) as Fact[],
      undertakings: [ref(claim.undertakingId)].filter(Boolean) as UndertakingRef[],
      provenance: summariseProvenance(prov.get(claim.id), now),
      permittedActions: actionsFor('claim', actor),
    });
  }

  /* -- Knowledge, intentions, activity ---------------------------------------- */
  for (const record of payload.knowledge) {
    if (!isVisible(record.visibilityScope, actor, record.institutionId)) continue;
    const s = standing(record.id);
    add({
      id: nodeId('knowledge', record.id),
      kind: 'knowledge',
      refId: record.id,
      structure: 'knowledge',
      label: record.title,
      sublabel: record.code,
      status: `${record.kind.replace(/_/g, ' ')} · reused ${record.reuseCount}×`,
      summary: record.summary,
      facts: [
        fact('Summary', record.summary, s)!,
        fact('Tags', record.reusableTags.join(', '), s)!,
        fact('Scope', record.visibilityScope.replace(/_/g, ' '), s)!,
      ].filter(Boolean) as Fact[],
      undertakings: record.undertakingId ? ([ref(record.undertakingId)].filter(Boolean) as UndertakingRef[]) : [],
      provenance: summariseProvenance(prov.get(record.id), now),
      permittedActions: actionsFor('knowledge', actor),
    });
  }

  for (const intention of payload.intentions) {
    if (!isVisible(intention.visibilityScope, actor, intention.originInstitutionId)) continue;
    const s = standing(intention.id);
    add({
      id: nodeId('intention', intention.id),
      kind: 'intention',
      refId: intention.id,
      structure: 'intentions',
      label: intention.title,
      sublabel: intention.code,
      status: intention.lifecycleState,
      summary: intention.description,
      facts: [
        fact('Location', intention.location, s)!,
        fact('Feasibility', String(intention.feasibilityScore), s)!,
        fact('Recorded', intention.recordedAt, s)!,
      ].filter(Boolean) as Fact[],
      undertakings: intention.undertakingId ? ([ref(intention.undertakingId)].filter(Boolean) as UndertakingRef[]) : [],
      provenance: summariseProvenance(prov.get(intention.id), now),
      permittedActions: actionsFor('intention', actor),
    });
  }

  for (const activity of payload.activities) {
    const s = standing(activity.id);
    add({
      id: nodeId('activity', activity.id),
      kind: 'activity',
      refId: activity.id,
      structure: 'activity',
      label: activity.workPackageTitle,
      sublabel: activity.code,
      status: activity.executionState.replace(/_/g, ' '),
      summary: activity.summary,
      facts: [
        fact('Type', activity.activityType.replace(/_/g, ' '), s)!,
        fact('Observed', activity.observedAt, s)!,
      ].filter(Boolean) as Fact[],
      undertakings: [ref(activity.undertakingId)].filter(Boolean) as UndertakingRef[],
      provenance: summariseProvenance(prov.get(activity.id), now),
      permittedActions: actionsFor('activity', actor),
    });
  }

  /* -- Relationships ---------------------------------------------------------- */
  let edgeSeq = 0;
  const link = (
    sourceId: string,
    targetId: string,
    kind: string,
    label: string,
    state: RelationshipState,
    why: string,
    recordedIn: RecordedIn[],
    provenanceSeq: number | null = null
  ) => {
    if (!nodes.has(sourceId) || !nodes.has(targetId)) return;
    edges.push({ id: `e${edgeSeq++}`, source: sourceId, target: targetId, kind, label, state, why, recordedIn, provenanceSeq });
  };

  const commitmentState = (c: Commitment): RelationshipState => {
    const challenged = payload.claims.some(
      (claim) => claim.commitmentId === c.id && (claim.reviewDisposition === 'challenged' || claim.claimType === 'contradictory_account')
    );
    if (challenged) return 'disputed';
    if (/proposed|pending|draft/i.test(c.obligationState)) return 'proposed';
    if (ageInDays(c.dueDate, now) > 0 && !/fulfil|complete|accept|deliver/i.test(c.obligationState)) return 'expired';
    return 'established';
  };

  const claimState = (claim: Claim): RelationshipState => {
    if (claim.reviewDisposition === 'challenged' || claim.claimType === 'contradictory_account') return 'disputed';
    if (claim.reviewDisposition === 'pending') return 'proposed';
    return 'established';
  };

  for (const person of payload.actors) {
    const institutionId = nodeId('institution', person.institutionId);
    if (nodes.has(institutionId)) {
      link(nodeId('actor', person.id), institutionId, 'member_of', 'Authorised by', 'established',
        `${person.name} acts under the authority of ${payload.institutions.find((i) => i.id === person.institutionId)?.name ?? 'an institution'}.`,
        [{ label: 'Actor record', ref: person.id }, { label: 'Institution record', ref: person.institutionId }],
        prov.get(person.id)?.slice(-1)[0]?.seq ?? null);
    }
  }

  for (const membership of payload.human.collectiveMembers) {
    link(nodeId('actor', membership.actorId), nodeId('collective', membership.collectiveId),
      'member_of', `Member · ${membership.role}`, 'established',
      `${membership.actorName} joined this collective as ${membership.role}.`,
      [{ label: 'Collective membership', ref: membership.collectiveId }]);
  }

  for (const resource of payload.resources) {
    const owner = nodeId('institution', resource.ownerInstitutionId);
    if (nodes.has(owner)) {
      link(nodeId('resource', resource.id), owner, 'custody', 'Owned by', 'established',
        `Custody of this resource is held by its owning institution.`,
        [{ label: 'Resource record', ref: resource.id }, { label: 'Owner institution', ref: resource.ownerInstitutionId }],
        prov.get(resource.id)?.slice(-1)[0]?.seq ?? null);
    }
    if (resource.custodianInstitutionId !== resource.ownerInstitutionId) {
      const custodian = nodeId('institution', resource.custodianInstitutionId);
      if (nodes.has(custodian)) {
        link(nodeId('resource', resource.id), custodian, 'custody', 'Custodian', 'established',
          'Day-to-day custody sits with a different institution than ownership.',
          [{ label: 'Resource record', ref: resource.id }]);
      }
    }
  }

  for (const asset of payload.human.assets) {
    if (asset.ownerActorId) {
      link(nodeId('asset', asset.id), nodeId('actor', asset.ownerActorId), 'owned_by', 'Owned by', 'established',
        `${asset.ownerName} owns this asset on the commons ledger.`,
        [{ label: 'Asset record', ref: asset.id }]);
    }
  }

  for (const undertaking of payload.undertakings) {
    const ledBy = nodeId('institution', undertaking.leadInstitutionId);
    if (nodes.has(ledBy)) {
      link(nodeId('undertaking', undertaking.id), ledBy, 'led_by', 'Led by', 'established',
        'The lead institution authorised this work and holds its mandate.',
        [{ label: 'Mandate', ref: undertaking.mandateText.slice(0, 60) }, { label: 'Undertaking record', ref: undertaking.id }],
        prov.get(undertaking.id)?.slice(-1)[0]?.seq ?? null);
    }
    const accountable = nodeId('actor', undertaking.accountableActorId);
    if (nodes.has(accountable)) {
      link(nodeId('undertaking', undertaking.id), accountable, 'accountable', 'Accountable', 'established',
        'This actor answers for the outcome of the work.',
        [{ label: 'Undertaking record', ref: undertaking.id }]);
    }
    for (const institutionId of undertaking.participatingInstitutionIds) {
      const participant = nodeId('institution', institutionId);
      if (nodes.has(participant) && institutionId !== undertaking.leadInstitutionId) {
        link(participant, nodeId('undertaking', undertaking.id), 'participates', 'Participates', 'established',
          'Listed as a participating institution on the undertaking.',
          [{ label: 'Undertaking record', ref: undertaking.id }]);
      }
    }
    if (undertaking.originIntentionId) {
      const origin = nodeId('intention', undertaking.originIntentionId);
      if (nodes.has(origin)) {
        link(nodeId('undertaking', undertaking.id), origin, 'originates_from', 'Originated from', 'established',
          'The work was opened to answer this stated need.',
          [{ label: 'Intention record', ref: undertaking.originIntentionId }]);
      }
    }
  }

  for (const commitment of payload.commitments) {
    const state = commitmentState(commitment);
    const promisor = nodeId('actor', commitment.promisorActorId);
    if (nodes.has(promisor)) {
      link(promisor, nodeId('commitment', commitment.id), 'promises', 'Promises', state,
        `${commitment.title} — ${commitment.deliverableSummary}`,
        [{ label: 'Commitment record', ref: commitment.id }, { label: 'Terms', ref: commitment.terms.join('; ').slice(0, 80) }],
        prov.get(commitment.id)?.slice(-1)[0]?.seq ?? null);
    }
    const promisee = nodeId('institution', commitment.promiseeInstitutionId);
    if (nodes.has(promisee)) {
      link(nodeId('commitment', commitment.id), promisee, 'owed_to', 'Owed to', state,
        'The promise runs to this institution.',
        [{ label: 'Commitment record', ref: commitment.id }]);
    }
    const attached = nodeId('undertaking', commitment.undertakingId);
    if (nodes.has(attached)) {
      link(nodeId('commitment', commitment.id), attached, 'attached_to', 'Attached to', state,
        'This commitment discharges part of the undertaking.',
        [{ label: 'Undertaking record', ref: commitment.undertakingId }]);
    }
  }

  for (const claim of payload.claims) {
    const state = claimState(claim);
    const submittedBy = nodeId('actor', claim.submittedBy);
    if (nodes.has(submittedBy)) {
      link(submittedBy, nodeId('claim', claim.id), 'submitted', 'Submitted by', state,
        `${claim.title} was asserted by this actor and carries its own payload hash.`,
        [{ label: 'Claim record', ref: claim.id }, { label: 'Payload hash', ref: shortHash(claim.payloadHash) }],
        prov.get(claim.id)?.slice(-1)[0]?.seq ?? null);
    }
    if (claim.reviewerId) {
      const reviewer = nodeId('actor', claim.reviewerId);
      if (nodes.has(reviewer)) {
        link(nodeId('claim', claim.id), reviewer, 'reviewed_by', `Reviewed · ${claim.reviewDisposition}`, state,
          claim.reviewNotes ?? 'The review disposition is recorded on the claim.',
          [{ label: 'Claim record', ref: claim.id }]);
      }
    }
    const onCommitment = claim.commitmentId ? nodeId('commitment', claim.commitmentId) : null;
    if (onCommitment && nodes.has(onCommitment)) {
      link(nodeId('claim', claim.id), onCommitment, 'claims', 'Claims on', state,
        'The claim is made against this commitment.',
        [{ label: 'Commitment record', ref: claim.commitmentId! }]);
    } else {
      const onUndertaking = nodeId('undertaking', claim.undertakingId);
      if (nodes.has(onUndertaking)) {
        link(nodeId('claim', claim.id), onUndertaking, 'claims', 'Claims on', state,
          'The claim is made against this work.',
          [{ label: 'Undertaking record', ref: claim.undertakingId }]);
      }
    }
  }

  for (const record of payload.knowledge) {
    const author = nodeId('actor', record.authorId);
    if (nodes.has(author)) {
      link(author, nodeId('knowledge', record.id), 'authored', 'Authored by', 'established',
        'The record is attributed to its author and sealed to the ledger.',
        [{ label: 'Knowledge record', ref: record.id }],
        prov.get(record.id)?.slice(-1)[0]?.seq ?? null);
    }
    if (record.undertakingId) {
      const about = nodeId('undertaking', record.undertakingId);
      if (nodes.has(about)) {
        link(nodeId('knowledge', record.id), about, 'about', 'About', 'established',
          'The record was captured against this work.',
          [{ label: 'Undertaking record', ref: record.undertakingId }]);
      }
    }
    if (record.resourceId) {
      const about = nodeId('resource', record.resourceId);
      if (nodes.has(about)) {
        link(nodeId('knowledge', record.id), about, 'about', 'About', 'established',
          'The record describes this resource.',
          [{ label: 'Resource record', ref: record.resourceId }]);
      }
    }
  }

  for (const encumbrance of payload.encumbrances) {
    const resource = nodeId('resource', encumbrance.resourceId);
    const undertaking = nodeId('undertaking', encumbrance.undertakingId);
    if (nodes.has(resource) && nodes.has(undertaking)) {
      link(resource, undertaking, 'encumbers', 'Encumbered by', 'established',
        `${encumbrance.qty} reserved by ${encumbrance.reservedBy} from ${encumbrance.startDate}.`,
        [{ label: 'Encumbrance record', ref: encumbrance.id }]);
    }
  }

  for (const activity of payload.activities) {
    const performer = nodeId('actor', activity.actorId);
    if (nodes.has(performer)) {
      link(performer, nodeId('activity', activity.id), 'performed', 'Performed by', 'established',
        'The activity is attributed to the actor who carried it out.',
        [{ label: 'Activity record', ref: activity.id }]);
    }
    const on = nodeId('undertaking', activity.undertakingId);
    if (nodes.has(on)) {
      link(nodeId('activity', activity.id), on, 'performed_on', 'Performed on', 'established',
        'The activity was carried out against this work.',
        [{ label: 'Undertaking record', ref: activity.undertakingId }]);
    }
  }

  const neighbours = new Map<string, Array<{ edge: GEdge; other: string }>>();
  for (const edge of edges) {
    const from = neighbours.get(edge.source) ?? [];
    from.push({ edge, other: edge.target });
    neighbours.set(edge.source, from);
    const to = neighbours.get(edge.target) ?? [];
    to.push({ edge, other: edge.source });
    neighbours.set(edge.target, to);
  }

  return { nodes, edges, neighbours, rootId: null };
}

/* -------------------------------------------------------------------------- */
/* The neighbourhood read                                                       */
/* -------------------------------------------------------------------------- */

/** How many immediate connections are drawn before the reader asks for more. */
const RING_LIMIT = 18;

export interface Neighbourhood {
  nodeIds: Set<string>;
  edgeIds: Set<string>;
  /** Neighbours held back because the ring is full, in a stable order. */
  withheld: number;
  depth: Map<string, number>;
}

/**
 * The selected entity and its immediate connections, and nothing else. The
 * graph starts small on purpose: a hairball answers no question, and the
 * reader expands a node only when they want to see further out.
 */
export function neighbourhood(model: GraphModel, rootId: string, expand: Set<string>): Neighbourhood {
  const depth = new Map<string, number>();
  const nodeIds = new Set<string>([rootId]);
  const edgeIds = new Set<string>();
  depth.set(rootId, 0);

  let frontier = [rootId];
  let level = 0;
  let withheld = 0;

  while (frontier.length > 0 && level < 2) {
    const next: string[] = [];
    for (const current of frontier) {
      // Only nodes the reader explicitly expanded reach the second ring.
      if (level > 0 && !expand.has(current)) continue;
      const links = model.neighbours.get(current) ?? [];
      const ordered = [...links].sort((a, b) => {
        const an = model.nodes.get(a.other);
        const bn = model.nodes.get(b.other);
        return (an?.label ?? '').localeCompare(bn?.label ?? '');
      });
      for (const { edge, other } of ordered) {
        if (nodeIds.has(other)) {
          edgeIds.add(edge.id);
          continue;
        }
        if (nodeIds.size >= 1 + RING_LIMIT * (level + 1)) {
          withheld += 1;
          continue;
        }
        nodeIds.add(other);
        edgeIds.add(edge.id);
        depth.set(other, level + 1);
        next.push(other);
      }
    }
    frontier = next;
    level += 1;
  }

  return { nodeIds, edgeIds, withheld, depth };
}

/**
 * A deterministic radial layout: the root at the centre, each ring of
 * connections on its own circle, ordered by label. Computed here rather than
 * left to a force simulation so the graph never moves on its own and the
 * reader's bearings survive a re-render.
 */
export function radialLayout(
  model: GraphModel,
  rootId: string,
  scope: Neighbourhood
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  if (!model.nodes.has(rootId)) return positions;
  positions.set(rootId, { x: 0, y: 0 });

  const rings = new Map<number, string[]>();
  for (const [id, depth] of scope.depth) {
    if (depth === 0) continue;
    const ring = rings.get(depth) ?? [];
    ring.push(id);
    rings.set(depth, ring);
  }

  const ringGap = 168;
  for (const [depth, ids] of rings) {
    const sorted = [...ids].sort((a, b) => {
      const an = model.nodes.get(a);
      const bn = model.nodes.get(b);
      return (an?.label ?? '').localeCompare(bn?.label ?? '');
    });
    const radius = ringGap * depth;
    const start = -Math.PI / 2;
    sorted.forEach((id, index) => {
      const angle = start + (index / sorted.length) * Math.PI * 2;
      positions.set(id, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
    });
  }
  return positions;
}

/* -------------------------------------------------------------------------- */
/* The four projections                                                         */
/* -------------------------------------------------------------------------- */

export interface ViewRow {
  nodeId: string;
  kind: EntityKind;
  label: string;
  sublabel: string;
  /** The line that answers the view's question. */
  headline: string;
  status: string;
  standing: Epistemic;
  basis: string;
  undertakings: UndertakingRef[];
}

function worstStanding(facts: Fact[]): { epistemic: Epistemic; basis: string } {
  if (facts.some((f) => f.epistemic === 'disputed')) {
    return { epistemic: 'disputed', basis: facts.find((f) => f.epistemic === 'disputed')!.basis };
  }
  if (facts.some((f) => f.epistemic === 'confirmed')) {
    return { epistemic: 'confirmed', basis: facts.find((f) => f.epistemic === 'confirmed')!.basis };
  }
  if (facts.some((f) => f.epistemic === 'stale')) {
    return { epistemic: 'stale', basis: facts.find((f) => f.epistemic === 'stale')!.basis };
  }
  if (facts.some((f) => f.epistemic === 'self_reported')) {
    return { epistemic: 'self_reported', basis: facts.find((f) => f.epistemic === 'self_reported')!.basis };
  }
  return { epistemic: 'unknown', basis: 'No entry in the ledger names this record.' };
}

function row(node: GNode, headline: string): ViewRow {
  const standing = worstStanding(node.facts);
  return {
    nodeId: node.id,
    kind: node.kind,
    label: node.label,
    sublabel: node.sublabel,
    headline,
    status: node.status,
    standing: standing.epistemic,
    basis: standing.basis,
    undertakings: node.undertakings,
  };
}

/** Actors: who participates, and what their own records say they can contribute. */
export function projectActors(model: GraphModel): ViewRow[] {
  const out: ViewRow[] = [];
  for (const node of model.nodes.values()) {
    if (node.kind === 'actor') {
      const capabilities = node.facts.filter((f) => f.label === 'Capability').length;
      const certifications = node.facts.filter((f) => f.label === 'Certification').length;
      out.push(row(node, `${capabilities} capabilities, ${certifications} certifications on record`));
    } else if (node.kind === 'institution') {
      const led = node.undertakings.length;
      out.push(row(node, led === 0 ? 'No undertakings led' : `${led} undertaking${led === 1 ? '' : 's'} led`));
    } else if (node.kind === 'collective') {
      out.push(row(node, node.summary));
    }
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/** Capacity: what exists, who holds it, and in what condition. */
export function projectCapacity(model: GraphModel): ViewRow[] {
  const out: ViewRow[] = [];
  for (const node of model.nodes.values()) {
    if (node.kind !== 'resource' && node.kind !== 'asset') continue;
    const tags = node.facts.filter((f) => f.label === 'Capability tag').map((f) => f.value);
    const headline =
      node.kind === 'resource'
        ? `${tags.length} capability tags · ${node.status}`
        : `${node.status} · ${node.facts.find((f) => f.label === 'Open roles')?.value ?? 'no open roles stated'}`;
    out.push(row(node, headline));
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Dependencies: what the records show as needed, constrained or unconnected.
 * These are gaps read off the graph, not opinions about them.
 */
export function projectDependencies(model: GraphModel): ViewRow[] {
  const out: ViewRow[] = [];
  const edgesFrom = (id: string, kind?: string) =>
    (model.neighbours.get(id) ?? []).filter((n) => !kind || n.edge.kind === kind);

  for (const node of model.nodes.values()) {
    if (node.kind === 'undertaking') {
      const commitments = edgesFrom(node.id, 'attached_to');
      if (commitments.length === 0) {
        out.push({ ...row(node, 'No commitment is attached to this work yet'), standing: 'unknown', basis: 'The graph holds no commitment edge for this undertaking.' });
      }
      const pendingClaims = edgesFrom(node.id, 'claims').filter((n) => n.edge.state !== 'established');
      if (pendingClaims.length > 0) {
        out.push({ ...row(node, `${pendingClaims.length} claim(s) not yet settled`), standing: 'disputed', basis: 'A claim against this work is proposed or disputed.' });
      }
    }
    if (node.kind === 'commitment') {
      const claims = edgesFrom(node.id, 'claims');
      if (claims.length === 0) {
        out.push({ ...row(node, 'Nothing has been claimed against this commitment'), standing: 'unknown', basis: 'No claim edge reaches this commitment.' });
      }
      if (node.status === 'overdue') {
        out.push({ ...row(node, 'Past its due date with no settled obligation'), standing: 'stale', basis: 'The commitment record is past due and unresolved.' });
      }
    }
    if (node.kind === 'resource' && /degraded|under_repair|restricted/i.test(node.status)) {
      out.push({ ...row(node, `Condition recorded as ${node.status}`), standing: 'self_reported', basis: 'Condition is recorded against the resource by its holder.' });
    }
    if (node.kind === 'claim' && node.status.endsWith('pending')) {
      out.push({ ...row(node, 'Awaiting an independent verifier'), standing: 'self_reported', basis: 'The claim carries its own payload hash but no review disposition yet.' });
    }
  }
  return out;
}

/** Relationships: every connection, classified by the state of its record. */
export function projectRelationships(model: GraphModel): Array<GEdge & { sourceLabel: string; targetLabel: string }> {
  return model.edges
    .map((edge) => ({
      ...edge,
      sourceLabel: model.nodes.get(edge.source)?.label ?? edge.source,
      targetLabel: model.nodes.get(edge.target)?.label ?? edge.target,
    }))
    .sort((a, b) => a.state.localeCompare(b.state) || a.sourceLabel.localeCompare(b.sourceLabel));
}