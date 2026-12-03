import { describe, expect, it } from 'vitest';
import {
  allowedCommitmentTransitions,
  allowedWorkTransitions,
  checkCommitmentTransition,
  checkEvidenceReview,
  checkUndertakingTransition,
  checkWorkTransition,
  daysBetween,
  isOverdue,
  ratioPercent,
  validatePassword,
  type UndertakingFacts,
} from './domain.js';

const baseFacts: UndertakingFacts = {
  lifecycle: 'forming',
  title: 'Deliver graded produce',
  description: 'A bounded intention',
  domain: 'agriculture',
  expectedOutcome: 'Accepted delivery',
  acceptanceConditions: 'Moisture at or below 13%',
  leadOrganisationId: 'org_lead',
  plannedStart: '2026-12-01',
  plannedEnd: '2026-12-20',
  participatingOrganisations: 2,
  acceptedCommitments: 1,
  totalCommitments: 1,
  unsettledCommitments: 0,
  workItems: 1,
  assignedWorkItems: 1,
  acceptedOrCancelledWorkItems: 0,
  blockedWorkItems: 0,
};

describe('undertaking lifecycle guard', () => {
  it('allows a bare draft to start forming and denies illegal jumps', () => {
    expect(checkUndertakingTransition({ ...baseFacts, lifecycle: 'draft' }, 'forming').ok).toBe(true);
    expect(checkUndertakingTransition({ ...baseFacts, lifecycle: 'draft' }, 'active').ok).toBe(false);
  });

  it('refuses READY without acceptance conditions, dates, a second organisation, commitments and assigned work', () => {
    const result = checkUndertakingTransition(
      {
        ...baseFacts,
        acceptanceConditions: '',
        plannedStart: null,
        plannedEnd: null,
        participatingOrganisations: 1,
        acceptedCommitments: 0,
        assignedWorkItems: 0,
      },
      'ready'
    );
    expect(result.ok).toBe(false);
    expect(result.problems).toHaveLength(5);
  });

  it('refuses READY while work is blocked', () => {
    const result = checkUndertakingTransition({ ...baseFacts, blockedWorkItems: 1 }, 'ready');
    expect(result.ok).toBe(false);
    expect(result.problems.join(' ')).toMatch(/blocked/i);
  });

  it('refuses COMPLETED with unsettled commitments or unaccepted work', () => {
    const result = checkUndertakingTransition(
      { ...baseFacts, lifecycle: 'active', unsettledCommitments: 2, acceptedOrCancelledWorkItems: 0 },
      'completed'
    );
    expect(result.ok).toBe(false);
    expect(result.problems).toHaveLength(2);
  });

  it('allows COMPLETED when everything is settled and accepted', () => {
    const result = checkUndertakingTransition(
      {
        ...baseFacts,
        lifecycle: 'active',
        unsettledCommitments: 0,
        acceptedOrCancelledWorkItems: 1,
      },
      'completed'
    );
    expect(result.ok).toBe(true);
  });

  it('does not allow archived work to restart', () => {
    const result = checkUndertakingTransition({ ...baseFacts, lifecycle: 'archived' }, 'active');
    expect(result.ok).toBe(false);
  });
});

describe('commitment and work guards', () => {
  it('requires verified evidence before fulfilment', () => {
    expect(
      checkCommitmentTransition('in_progress', 'fulfilled', { verifiedEvidence: 0, dueDate: '2026-12-01' }).ok
    ).toBe(false);
    expect(
      checkCommitmentTransition('in_progress', 'fulfilled', { verifiedEvidence: 1, dueDate: '2026-12-01' }).ok
    ).toBe(true);
  });

  it('only allows failure after the due date', () => {
    const future = '2099-01-01';
    expect(checkCommitmentTransition('accepted', 'failed', { verifiedEvidence: 0, dueDate: future }).ok).toBe(false);
    const past = '2000-01-01';
    expect(checkCommitmentTransition('accepted', 'failed', { verifiedEvidence: 0, dueDate: past }).ok).toBe(true);
  });

  it('does not advance work past an open dependency', () => {
    const result = checkWorkTransition('in_progress', 'submitted', { unresolvedDependencies: 2 });
    expect(result.ok).toBe(false);
    expect(result.problems[0]).toMatch(/dependency/i);
  });

  it('requires a reason to block work and forbids self-acceptance at the guard level', () => {
    expect(checkWorkTransition('in_progress', 'blocked', { unresolvedDependencies: 0 }).ok).toBe(false);
    expect(checkWorkTransition('in_progress', 'blocked', { unresolvedDependencies: 0, blockedReason: 'No crane' }).ok).toBe(true);
    expect(allowedWorkTransitions('submitted')).toEqual(['accepted', 'in_progress', 'cancelled']);
    expect(allowedCommitmentTransitions('fulfilled')).toEqual([]);
  });

  it('blocks a submitter from reviewing their own evidence', () => {
    const result = checkEvidenceReview(
      { state: 'submitted', submittedByPersonId: 'per_1' },
      'per_1',
      'verified'
    );
    expect(result.ok).toBe(false);
    expect(result.problems.join(' ')).toMatch(/cannot review their own/i);
  });

  it('blocks reviewing evidence that is no longer submitted', () => {
    const result = checkEvidenceReview(
      { state: 'verified', submittedByPersonId: 'per_1' },
      'per_2',
      'rejected'
    );
    expect(result.ok).toBe(false);
  });
});

describe('derived measures', () => {
  it('computes percentages without rounding real progress to zero', () => {
    expect(ratioPercent(1, 3)).toBe(33.3);
    expect(ratioPercent(0, 0)).toBe(0);
  });

  it('measures cycle time in days and flags overdue records', () => {
    expect(daysBetween('2026-10-05T08:00:00.000Z', '2026-11-14T16:30:00.000Z')).toBe(40.4);
    expect(daysBetween(null, '2026-11-14')).toBeNull();
    expect(isOverdue('2000-01-01', false)).toBe(true);
    expect(isOverdue('2000-01-01', true)).toBe(false);
  });

  it('enforces a minimum password standard', () => {
    expect(validatePassword('short')).not.toHaveLength(0);
    expect(validatePassword('LongEnoughPassword1')).toHaveLength(0);
  });
});
