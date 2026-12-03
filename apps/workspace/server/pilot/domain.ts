import type {
  CommitmentState,
  UndertakingLifecycle,
  WorkItemState,
} from './access.js';

export class ServiceError extends Error {
  statusCode: number;
  code: string;
  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function fail(statusCode: number, code: string, message: string): never {
  throw new ServiceError(statusCode, code, message);
}

export interface TransitionResult {
  ok: boolean;
  problems: string[];
}

export interface UndertakingFacts {
  lifecycle: UndertakingLifecycle;
  title: string;
  description: string;
  domain: string;
  expectedOutcome: string;
  acceptanceConditions: string;
  leadOrganisationId: string;
  plannedStart: string | null;
  plannedEnd: string | null;
  participatingOrganisations: number;
  acceptedCommitments: number;
  totalCommitments: number;
  unsettledCommitments: number;
  workItems: number;
  assignedWorkItems: number;
  acceptedOrCancelledWorkItems: number;
  blockedWorkItems: number;
}

const UNDERTAKING_TRANSITIONS: Record<string, UndertakingLifecycle[]> = {
  draft: ['forming', 'cancelled'],
  forming: ['ready', 'blocked', 'cancelled'],
  ready: ['active', 'forming', 'blocked', 'cancelled'],
  active: ['completed', 'blocked', 'cancelled'],
  blocked: ['forming', 'ready', 'active', 'cancelled'],
  completed: ['archived'],
  archived: [],
  cancelled: [],
};

export function allowedUndertakingTransitions(lifecycle: UndertakingLifecycle): UndertakingLifecycle[] {
  return UNDERTAKING_TRANSITIONS[lifecycle] ?? [];
}

/**
 * A transition is only permitted when the record already contains what the
 * target state claims. These are the minimums; a DRAFT may be incomplete.
 */
export function checkUndertakingTransition(
  facts: UndertakingFacts,
  to: UndertakingLifecycle
): TransitionResult {
  const problems: string[] = [];
  if (!allowedUndertakingTransitions(facts.lifecycle).includes(to)) {
    return { ok: false, problems: [`${facts.lifecycle} cannot move to ${to}.`] };
  }

  const requireBase = () => {
    if (!facts.title.trim()) problems.push('Title is required.');
    if (!facts.description.trim()) problems.push('Description is required.');
    if (!facts.domain.trim()) problems.push('Domain is required.');
    if (!facts.leadOrganisationId) problems.push('A lead organisation is required.');
    if (!facts.expectedOutcome.trim()) problems.push('An expected outcome is required.');
  };

  switch (to) {
    case 'forming':
      requireBase();
      break;
    case 'ready':
      requireBase();
      if (!facts.acceptanceConditions.trim()) problems.push('Acceptance conditions are required.');
      if (!facts.plannedStart || !facts.plannedEnd) problems.push('Planned start and end dates are required.');
      if (facts.participatingOrganisations < 2) {
        problems.push('At least one participating organisation beyond the lead is required.');
      }
      if (facts.acceptedCommitments < 1) problems.push('At least one accepted commitment is required.');
      if (facts.assignedWorkItems < 1) problems.push('At least one work item must have an assignee.');
      if (facts.blockedWorkItems > 0) {
        problems.push('Blocked work items must be resolved or explicitly reassigned before READY.');
      }
      break;
    case 'active':
      requireBase();
      if (facts.acceptedCommitments < 1) problems.push('An ACTIVE undertaking needs accepted commitments.');
      if (facts.assignedWorkItems < 1) problems.push('An ACTIVE undertaking needs executable work with an assignee.');
      if (facts.blockedWorkItems > 0) problems.push('Resolve blocked work before activation.');
      break;
    case 'completed':
      if (facts.unsettledCommitments > 0) {
        problems.push(
          `${facts.unsettledCommitments} commitment(s) are not fulfilled or withdrawn. Record an explicit exception to close with outstanding obligations.`
        );
      }
      if (facts.workItems > 0 && facts.acceptedOrCancelledWorkItems < facts.workItems) {
        problems.push('Every work item must be accepted or cancelled before completion.');
      }
      if (facts.totalCommitments === 0) problems.push('An undertaking cannot complete with no commitments.');
      break;
    case 'blocked':
      break;
    case 'archived':
      break;
    case 'cancelled':
      break;
    default:
      break;
  }

  return { ok: problems.length === 0, problems };
}

const COMMITMENT_TRANSITIONS: Record<CommitmentState, CommitmentState[]> = {
  proposed: ['accepted', 'withdrawn'],
  accepted: ['in_progress', 'failed', 'withdrawn'],
  in_progress: ['fulfilled', 'failed', 'withdrawn'],
  fulfilled: [],
  failed: [],
  withdrawn: [],
};

export function allowedCommitmentTransitions(state: CommitmentState): CommitmentState[] {
  return COMMITMENT_TRANSITIONS[state] ?? [];
}

export function checkCommitmentTransition(
  state: CommitmentState,
  to: CommitmentState,
  ctx: { verifiedEvidence: number; dueDate: string; now?: Date }
): TransitionResult {
  const problems: string[] = [];
  if (!allowedCommitmentTransitions(state).includes(to)) {
    return { ok: false, problems: [`${state} cannot move to ${to}.`] };
  }
  if (to === 'fulfilled') {
    if (ctx.verifiedEvidence < 1) {
      problems.push('A commitment can only be fulfilled against at least one verified evidence record.');
    }
  }
  if (to === 'failed') {
    const now = ctx.now ?? new Date();
    if (Date.parse(ctx.dueDate) > now.getTime()) {
      problems.push('A commitment can only be marked failed after its due date, or withdrawn before it.');
    }
  }
  return { ok: problems.length === 0, problems };
}

const WORK_TRANSITIONS: Record<WorkItemState, WorkItemState[]> = {
  todo: ['in_progress', 'blocked', 'cancelled'],
  in_progress: ['submitted', 'blocked', 'cancelled'],
  blocked: ['in_progress', 'cancelled'],
  submitted: ['accepted', 'in_progress', 'cancelled'],
  accepted: [],
  cancelled: [],
};

export function allowedWorkTransitions(state: WorkItemState): WorkItemState[] {
  return WORK_TRANSITIONS[state] ?? [];
}

export function checkWorkTransition(
  state: WorkItemState,
  to: WorkItemState,
  ctx: { unresolvedDependencies: number; blockedReason?: string | null }
): TransitionResult {
  const problems: string[] = [];
  if (!allowedWorkTransitions(state).includes(to)) {
    return { ok: false, problems: [`${state} cannot move to ${to}.`] };
  }
  if (to === 'submitted' && ctx.unresolvedDependencies > 0) {
    problems.push(
      `${ctx.unresolvedDependencies} dependency(ies) are not accepted or cancelled. Work cannot advance past an open dependency.`
    );
  }
  if (to === 'accepted' && ctx.unresolvedDependencies > 0) {
    problems.push(`${ctx.unresolvedDependencies} dependency(ies) must be accepted before this work is accepted.`);
  }
  if (to === 'blocked' && !ctx.blockedReason?.trim()) {
    problems.push('A blocked work item needs a reason.');
  }
  return { ok: problems.length === 0, problems };
}

export function checkEvidenceReview(
  evidence: { state: string; submittedByPersonId: string },
  reviewerPersonId: string,
  decision: 'verified' | 'rejected'
): TransitionResult {
  const problems: string[] = [];
  if (evidence.state !== 'submitted') {
    problems.push(`Evidence is already ${evidence.state}; only submitted evidence can be reviewed.`);
  }
  if (evidence.submittedByPersonId === reviewerPersonId) {
    problems.push('A submitter cannot review their own evidence.');
  }
  if (decision !== 'verified' && decision !== 'rejected') {
    problems.push('Review decision must be verified or rejected.');
  }
  return { ok: problems.length === 0, problems };
}

export function isTerminalLifecycle(lifecycle: UndertakingLifecycle): boolean {
  return lifecycle === 'archived' || lifecycle === 'cancelled';
}

export function lifecycleBlocksNewWork(lifecycle: UndertakingLifecycle): boolean {
  return isTerminalLifecycle(lifecycle) || lifecycle === 'completed';
}

/** Percentages never round a non-zero remainder down to zero. */
export function ratioPercent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

export function daysBetween(from: string | null, to: string | null): number | null {
  if (!from || !to) return null;
  const start = Date.parse(from);
  const end = Date.parse(to);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, Math.round(((end - start) / 86400000) * 10) / 10);
}

export function isOverdue(dueDate: string | null, settled: boolean, now = new Date()): boolean {
  if (!dueDate || settled) return false;
  const due = Date.parse(dueDate);
  return Number.isFinite(due) && due < now.getTime();
}

export function validatePassword(password: string): string[] {
  const problems: string[] = [];
  if (password.length < 12) problems.push('Password must be at least 12 characters.');
  if (!/[a-zA-Z]/.test(password)) problems.push('Password must include a letter.');
  if (!/[0-9]/.test(password)) problems.push('Password must include a number.');
  if (password.length > 512) problems.push('Password is too long.');
  return problems;
}

export function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 320;
}

export function requireText(value: unknown, field: string, max = 4000): string {
  if (typeof value !== 'string' || !value.trim()) fail(400, 'VALIDATION_ERROR', `${field} is required.`);
  const text = value.trim();
  if (text.length > max) fail(400, 'VALIDATION_ERROR', `${field} must be ${max} characters or fewer.`);
  return text;
}

export function optionalText(value: unknown, field: string, max = 4000): string {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') fail(400, 'VALIDATION_ERROR', `${field} must be text.`);
  const text = value.trim();
  if (text.length > max) fail(400, 'VALIDATION_ERROR', `${field} must be ${max} characters or fewer.`);
  return text;
}

export function optionalDate(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    fail(400, 'VALIDATION_ERROR', `${field} must be a date in YYYY-MM-DD form.`);
  }
  const parsed = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(parsed)) fail(400, 'VALIDATION_ERROR', `${field} is not a real date.`);
  return value;
}

export function optionalNumber(value: unknown, field: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) fail(400, 'VALIDATION_ERROR', `${field} must be a positive number.`);
  return n;
}
