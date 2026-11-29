import { describe, expect, it } from 'vitest';
import {
  canReviewReport,
  isManagingRole,
  statusAfterAcceptance,
  statusAfterClose,
  workActions,
  participantReflectionInputSchema,
  type OrganizationRole,
  type UndertakingStatus,
} from '@apt-labs/domain';

const base = { status: 'open' as UndertakingStatus, isParticipant: false, hasInterest: false, pendingOfferId: null };

describe('workbench authority', () => {
  it('treats only owner, administrator and manager as managing roles', () => {
    expect(isManagingRole('owner')).toBe(true);
    expect(isManagingRole('manager')).toBe(true);
    expect(isManagingRole('member')).toBe(false);
    expect(isManagingRole('viewer')).toBe(false);
    expect(isManagingRole(null)).toBe(false);
  });

  it('lets a manager publish, triage and close while open', () => {
    const actions = workActions({ ...base, role: 'manager' });
    expect([actions.canPostWork, actions.canTriageInterests, actions.canIssueOffer, actions.canClose].every((gate) => gate.allowed)).toBe(true);
    expect(actions.canRegisterInterest.allowed).toBe(false);
    expect(actions.canReport.allowed).toBe(false);
  });

  it('carries a terse reason on every blocked gate and none on allowed ones', () => {
    for (const role of ['viewer', 'member', 'manager'] as const) {
      for (const status of ['open', 'active', 'closed'] as const) {
        for (const gate of Object.values(workActions({ ...base, role, status }))) {
          if (gate.allowed) expect(gate.reason).toBeNull();
          else {
            expect(typeof gate.reason).toBe('string');
            expect(gate.reason!.length).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('stops new decisions on a closed undertaking but keeps the record readable', () => {
    const actions = workActions({ ...base, role: 'administrator', status: 'closed' });
    expect(actions.canClose.allowed).toBe(false);
    expect(actions.canIssueOffer.allowed).toBe(false);
    expect(actions.canReport.allowed).toBe(false);
    expect(actions.canReflect.allowed).toBe(false);
    expect(actions.canRegisterInterest.allowed).toBe(false);
  });

  it('lets an outsider express interest only while the undertaking is open', () => {
    expect(workActions({ ...base, role: null }).canRegisterInterest.allowed).toBe(true);
    expect(workActions({ ...base, role: null, status: 'active' }).canRegisterInterest.allowed).toBe(false);
    expect(workActions({ ...base, role: null, hasInterest: true }).canRegisterInterest.reason).toBe('Interest already recorded');
    expect(workActions({ ...base, role: null, isParticipant: true }).canRegisterInterest.reason).toBe('Already a participant');
  });

  it('lets an invited participant accept a pending offer and report once accepted', () => {
    const invited = workActions({ ...base, role: null, pendingOfferId: 'offer-1' });
    expect(invited.canAcceptPendingOffer.allowed).toBe(true);
    expect(invited.canReport.allowed).toBe(false);
    const participant = workActions({ ...base, role: null, status: 'active', isParticipant: true });
    expect(participant.canReport.allowed).toBe(true);
    expect(participant.canReflect.allowed).toBe(false);
    expect(workActions({ ...base, role: null, status: 'closed', isParticipant: true }).canReflect.allowed).toBe(true);
    expect(participant.canRegisterInterest.reason).toBe('Already a participant');
  });

  it('does not let a recipient accept an offer on a closed undertaking, and reports the real reason', () => {
    const closed = workActions({ ...base, role: null, status: 'closed', pendingOfferId: 'offer-1' });
    expect(closed.canAcceptPendingOffer.allowed).toBe(false);
    expect(closed.canAcceptPendingOffer.reason).toBe('Work is closed');
  });
});

describe('review separation of duties', () => {
  const reviewer = { reviewerPersonId: 'reviewer', authorPersonId: 'author', reviewerRole: 'manager' as OrganizationRole, undertakingStatus: 'active' as UndertakingStatus, alreadyReviewed: false };

  it('requires a managing role in the owning organization', () => {
    expect(canReviewReport(reviewer)).toBe(true);
    expect(canReviewReport({ ...reviewer, reviewerRole: 'member' })).toBe(false);
    expect(canReviewReport({ ...reviewer, reviewerRole: null })).toBe(false);
  });

  it('never lets an author review their own report', () => {
    expect(canReviewReport({ ...reviewer, reviewerPersonId: 'author' })).toBe(false);
  });

  it('is one review per report', () => {
    expect(canReviewReport({ ...reviewer, alreadyReviewed: true })).toBe(false);
  });

  it('accepts no review on a closed undertaking', () => {
    expect(canReviewReport({ ...reviewer, undertakingStatus: 'closed' })).toBe(false);
  });
});

describe('participant reflection contract', () => {
  const reflection = {
    learning: 'I learned to test alignment before printing.',
    localValue: 'Local notices can now be printed nearby.',
    financialRecordAssessment: 'uncertain',
    financialRecordRationale: 'No separate record was established by this undertaking.',
    expectedVersion: 0,
  };

  it('accepts a narrative-only financial assessment', () => {
    expect(participantReflectionInputSchema.safeParse(reflection).success).toBe(true);
  });

  it.each(['The amount was 250.', 'Use bank account details.', 'The payment is owed.', 'Card PIN is 1234.'])(
    'rejects financial instructions or identifiers: %s',
    (financialRecordRationale) => {
      expect(participantReflectionInputSchema.safeParse({ ...reflection, financialRecordRationale }).success).toBe(false);
    },
  );

  it('rejects client-supplied identity, undertaking, or extra fields', () => {
    expect(participantReflectionInputSchema.safeParse({ ...reflection, authorPersonId: 'forged' }).success).toBe(false);
    expect(participantReflectionInputSchema.safeParse({ ...reflection, undertakingId: 'forged' }).success).toBe(false);
  });
});

describe('undertaking lifecycle', () => {
  it('activates delivery on acceptance and keeps a closed record closed', () => {
    expect(statusAfterAcceptance('open')).toBe('active');
    expect(statusAfterAcceptance('active')).toBe('active');
    expect(statusAfterAcceptance('closed')).toBe('closed');
  });

  it('closes once and cannot be closed twice', () => {
    expect(statusAfterClose('open')).toBe('closed');
    expect(statusAfterClose('active')).toBe('closed');
    expect(statusAfterClose('closed')).toBeNull();
  });
});
