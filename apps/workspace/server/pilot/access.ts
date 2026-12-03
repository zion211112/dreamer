export const ORG_ROLES = ['org_admin', 'undertaking_lead', 'contributor', 'reviewer', 'observer'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const PARTICIPANT_ROLES = ['lead', 'contributor', 'reviewer', 'observer'] as const;
export type ParticipantRole = (typeof PARTICIPANT_ROLES)[number];

export const UNDERTAKING_LIFECYCLES = [
  'draft',
  'forming',
  'ready',
  'active',
  'blocked',
  'completed',
  'archived',
  'cancelled',
] as const;
export type UndertakingLifecycle = (typeof UNDERTAKING_LIFECYCLES)[number];

export const COMMITMENT_STATES = [
  'proposed',
  'accepted',
  'in_progress',
  'fulfilled',
  'failed',
  'withdrawn',
] as const;
export type CommitmentState = (typeof COMMITMENT_STATES)[number];

export const WORK_ITEM_STATES = [
  'todo',
  'in_progress',
  'blocked',
  'submitted',
  'accepted',
  'cancelled',
] as const;
export type WorkItemState = (typeof WORK_ITEM_STATES)[number];

export const EVIDENCE_STATES = ['submitted', 'verified', 'rejected', 'superseded'] as const;
export type EvidenceState = (typeof EVIDENCE_STATES)[number];

export function isOrgRole(value: unknown): value is OrgRole {
  return typeof value === 'string' && (ORG_ROLES as readonly string[]).includes(value);
}

export function isParticipantRole(value: unknown): value is ParticipantRole {
  return typeof value === 'string' && (PARTICIPANT_ROLES as readonly string[]).includes(value);
}

/** Broad capability set. Undertaking-scoped decisions are made in `access.ts`. */
export function capabilitiesFor(role: OrgRole): string[] {
  switch (role) {
    case 'org_admin':
      return [
        'org.manage',
        'org.invite',
        'org.member.read',
        'undertaking.create',
        'commitment.create',
        'work.create',
        'evidence.submit',
        'evidence.review',
        'knowledge.write',
      ];
    case 'undertaking_lead':
      return [
        'org.invite',
        'org.member.read',
        'undertaking.create',
        'undertaking.manage',
        'commitment.create',
        'commitment.accept',
        'work.create',
        'work.manage',
        'evidence.submit',
        'evidence.review',
        'knowledge.write',
      ];
    case 'contributor':
      return [
        'org.member.read',
        'commitment.create',
        'work.create',
        'work.update_own',
        'evidence.submit',
        'knowledge.write',
      ];
    case 'reviewer':
      return ['org.member.read', 'evidence.review'];
    case 'observer':
      return ['org.member.read'];
  }
}
